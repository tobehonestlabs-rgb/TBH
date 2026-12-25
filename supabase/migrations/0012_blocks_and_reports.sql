-- Real blocking and reporting, enforced by the database for the website and both apps.
--
-- Before this migration:
--   * "Block sender" only hid messages on the phone. The server kept delivering them.
--   * messages.reported was set, but nobody could see the reports.
--   * Conversations could be neither blocked nor reported.
--   * The apps wrote conversations.last_sender_id and conversations.original_message_content,
--     which did not exist, so PostgREST refused the whole write.

-- ── Conversations: the two columns the apps already write ───────────────────
alter table public.conversations
  add column if not exists last_sender_id uuid,
  add column if not exists original_message_content text;

grant update (last_sender_id, original_message_content) on public.conversations to authenticated;

-- Bring the list preview up to date where the apps' writes were refused.
with latest as (
  select distinct on (conversation_id)
         conversation_id, sender_id, created_at, content, gif_url, audio_path
    from public.conversation_messages
   where conversation_id is not null
   order by conversation_id, created_at desc
)
update public.conversations c
   set last_sender_id  = l.sender_id,
       last_message    = case when l.created_at > coalesce(c.last_message_at, '-infinity') + interval '5 seconds'
                              then coalesce(nullif(btrim(l.content), ''),
                                            case when l.gif_url is not null then 'GIF'
                                                 when l.audio_path is not null then 'Voice message'
                                                 else 'Photo' end)
                              else c.last_message end,
       last_message_at = greatest(c.last_message_at, l.created_at)
  from latest l
 where l.conversation_id = c.id;

-- ── Blocks ──────────────────────────────────────────────────────────────────
-- One row per blocked thing. Clients never touch the table: only the functions below.
create table if not exists public.sender_blocks (
  id                 bigint generated always as identity primary key,
  created_at         timestamptz not null default now(),
  blocker_id         uuid not null references public.users_table(user_id) on delete cascade,
  device_fingerprint text,
  ip_address         text,
  blocked_user_id    uuid references public.users_table(user_id) on delete cascade,
  conversation_id    uuid references public.conversations(id) on delete cascade,
  constraint sender_blocks_one_target
    check (num_nonnulls(device_fingerprint, ip_address, blocked_user_id, conversation_id) = 1),
  constraint sender_blocks_unique unique nulls not distinct
    (blocker_id, device_fingerprint, ip_address, blocked_user_id, conversation_id)
);

alter table public.sender_blocks enable row level security;
revoke all on public.sender_blocks from anon, authenticated;

create or replace function public.anonymous_sender_is_blocked(p_owner uuid, p_fingerprint text, p_ip text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.sender_blocks b
     where b.blocker_id = p_owner
       and (b.device_fingerprint = nullif(btrim(p_fingerprint), '')
            or b.ip_address = nullif(btrim(p_ip), '')));
$$;

create or replace function public.conversation_is_blocked_by(p_user uuid, p_conversation uuid, p_other uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.sender_blocks b
     where b.blocker_id = p_user
       and (b.conversation_id = p_conversation or b.blocked_user_id = p_other));
$$;

-- The row security policies call these two. They only answer about the caller's own blocks.
create or replace function public.i_blocked_sender(p_fingerprint text, p_ip text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.anonymous_sender_is_blocked(auth.uid(), p_fingerprint, p_ip);
$$;

create or replace function public.i_blocked_conversation(p_conversation uuid, p_participant_1 uuid, p_participant_2 uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.conversation_is_blocked_by(
    auth.uid(), p_conversation,
    case when p_participant_1 = auth.uid() then p_participant_2 else p_participant_1 end);
$$;

-- A blocked sender's message is dropped without an error, so they cannot tell they are blocked.
-- No row means no push, no e-mail and nothing in the inbox, whichever client sent it.
create or replace function public.drop_blocked_message()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if public.anonymous_sender_is_blocked(new.to_user, new.device_fingerprint, new.ip_address) then
    return null;
  end if;
  return new;
end $$;

drop trigger if exists trg_drop_blocked_message on public.messages;
create trigger trg_drop_blocked_message before insert on public.messages
  for each row execute function public.drop_blocked_message();

-- Chat: neither side can write once one of them has blocked the other.
create or replace function public.refuse_blocked_chat_message()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  c record;
begin
  select id, participant_1, participant_2 into c from public.conversations where id = new.conversation_id;
  if found and (public.conversation_is_blocked_by(c.participant_1, c.id, c.participant_2)
             or public.conversation_is_blocked_by(c.participant_2, c.id, c.participant_1)) then
    raise exception 'conversation_blocked' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_refuse_blocked_chat_message on public.conversation_messages;
create trigger trg_refuse_blocked_chat_message before insert on public.conversation_messages
  for each row execute function public.refuse_blocked_chat_message();

create or replace function public.refuse_blocked_conversation()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if public.conversation_is_blocked_by(new.participant_1, new.id, new.participant_2)
     or public.conversation_is_blocked_by(new.participant_2, new.id, new.participant_1) then
    raise exception 'conversation_blocked' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_refuse_blocked_conversation on public.conversations;
create trigger trg_refuse_blocked_conversation before insert on public.conversations
  for each row execute function public.refuse_blocked_conversation();

create or replace function public.set_conversation_last_sender()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  update public.conversations set last_sender_id = new.sender_id where id = new.conversation_id;
  return new;
end $$;

drop trigger if exists trg_set_conversation_last_sender on public.conversation_messages;
create trigger trg_set_conversation_last_sender after insert on public.conversation_messages
  for each row execute function public.set_conversation_last_sender();

-- What the blocker already received from that person disappears for them too.
alter policy "recipient or chat participant can read message" on public.messages
  using (
    (to_user = (select auth.uid()) and not public.i_blocked_sender(device_fingerprint, ip_address))
    or exists (
      select 1 from public.conversations c
       where c.original_message_id = messages.message_id
         and ((select auth.uid()) = c.participant_1 or (select auth.uid()) = c.participant_2)));

alter policy "participants can view" on public.conversations
  using ((participant_1 = auth.uid() or participant_2 = auth.uid())
         and not public.i_blocked_conversation(id, participant_1, participant_2));

-- Blocks the anonymous sender of a message the caller received. Their device is blocked when
-- it is known. The IP address is only used without one, because phones on the same mobile
-- network often share an address.
create or replace function public.block_message_sender(p_message_id text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  uid uuid := auth.uid();
  fp text; ip text; mid text; c record;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  select nullif(btrim(m.device_fingerprint), ''), nullif(btrim(m.ip_address), ''), m.message_id
    into fp, ip, mid
    from public.messages m
   where (m.message_id = p_message_id or m.id::text = p_message_id) and m.to_user = uid
   limit 1;
  if not found then raise exception 'message_not_found' using errcode = 'P0002'; end if;
  if fp is null and ip is null then raise exception 'sender_unknown' using errcode = 'P0002'; end if;

  insert into public.sender_blocks (blocker_id, device_fingerprint, ip_address)
  values (uid, fp, case when fp is null then ip end)
  on conflict do nothing;

  -- Same person in the chat opened from this message.
  for c in select id, participant_2 from public.conversations
            where original_message_id = mid and participant_1 = uid loop
    insert into public.sender_blocks (blocker_id, conversation_id) values (uid, c.id) on conflict do nothing;
    if c.participant_2 is not null and c.participant_2 <> uid then
      insert into public.sender_blocks (blocker_id, blocked_user_id) values (uid, c.participant_2) on conflict do nothing;
    end if;
  end loop;
end $$;

-- Blocks the other person of a conversation, and the anonymous message it started from.
create or replace function public.block_conversation(p_conversation_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  uid uuid := auth.uid();
  c record; other uuid; fp text; ip text;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select id, participant_1, participant_2, original_message_id into c
    from public.conversations where id = p_conversation_id and uid in (participant_1, participant_2);
  if not found then raise exception 'conversation_not_found' using errcode = 'P0002'; end if;

  other := case when c.participant_1 = uid then c.participant_2 else c.participant_1 end;
  insert into public.sender_blocks (blocker_id, conversation_id) values (uid, c.id) on conflict do nothing;
  if other is not null and other <> uid then
    insert into public.sender_blocks (blocker_id, blocked_user_id) values (uid, other) on conflict do nothing;
  end if;

  select nullif(btrim(m.device_fingerprint), ''), nullif(btrim(m.ip_address), '') into fp, ip
    from public.messages m where m.message_id = c.original_message_id and m.to_user = uid limit 1;
  if fp is not null or ip is not null then
    insert into public.sender_blocks (blocker_id, device_fingerprint, ip_address)
    values (uid, fp, case when fp is null then ip end) on conflict do nothing;
  end if;
end $$;

-- ── Reports ─────────────────────────────────────────────────────────────────
-- The content is copied, so deleting the message or the chat does not erase the evidence.
-- Read on the admin page only (service role).
create table if not exists public.content_reports (
  id               bigint generated always as identity primary key,
  created_at       timestamptz not null default now(),
  reporter_id      uuid references public.users_table(user_id) on delete set null,
  message_id       uuid unique,
  conversation_id  uuid,
  reported_user_id uuid,
  content          jsonb not null,
  reviewed_at      timestamptz,
  constraint content_reports_one_target check (num_nonnulls(message_id, conversation_id) = 1)
);
create index if not exists content_reports_open_idx on public.content_reports (created_at desc) where reviewed_at is null;

alter table public.content_reports enable row level security;
revoke all on public.content_reports from anon, authenticated;

-- The apps and the website set messages.reported. That now also files a report.
create or replace function public.file_message_report()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.content_reports (reporter_id, message_id, content)
  values (new.to_user, new.id, jsonb_build_array(jsonb_build_object(
    'content', new.content, 'media_url', new.media_url, 'created_at', new.created_at,
    'ip_address', new.ip_address, 'device_fingerprint', new.device_fingerprint)))
  on conflict (message_id) do nothing;
  return new;
end $$;

drop trigger if exists trg_file_message_report on public.messages;
create trigger trg_file_message_report after update of reported on public.messages
  for each row when (new.reported and not old.reported) execute function public.file_message_report();

create or replace function public.report_conversation(p_conversation_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  uid uuid := auth.uid();
  c record; other uuid; snapshot jsonb;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select id, participant_1, participant_2 into c
    from public.conversations where id = p_conversation_id and uid in (participant_1, participant_2);
  if not found then raise exception 'conversation_not_found' using errcode = 'P0002'; end if;
  other := case when c.participant_1 = uid then c.participant_2 else c.participant_1 end;

  select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at), '[]'::jsonb) into snapshot from (
    select sender_id, content, image_url, photos, gif_url, audio_path, created_at
      from public.conversation_messages where conversation_id = c.id
     order by created_at desc limit 50) m;

  -- Reporting the same chat again refreshes the open report.
  update public.content_reports set content = snapshot, created_at = now()
   where reporter_id = uid and conversation_id = c.id and reviewed_at is null;
  if not found then
    insert into public.content_reports (reporter_id, conversation_id, reported_user_id, content)
    values (uid, c.id, other, snapshot);
  end if;
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────
revoke execute on function
  public.anonymous_sender_is_blocked(uuid, text, text),
  public.conversation_is_blocked_by(uuid, uuid, uuid),
  public.i_blocked_sender(text, text),
  public.i_blocked_conversation(uuid, uuid, uuid),
  public.drop_blocked_message(),
  public.refuse_blocked_chat_message(),
  public.refuse_blocked_conversation(),
  public.set_conversation_last_sender(),
  public.file_message_report(),
  public.block_message_sender(text),
  public.block_conversation(uuid),
  public.report_conversation(uuid)
from public, anon, authenticated;

grant execute on function
  public.i_blocked_sender(text, text),
  public.i_blocked_conversation(uuid, uuid, uuid),
  public.block_message_sender(text),
  public.block_conversation(uuid),
  public.report_conversation(uuid)
to authenticated;
-- "participants can view" applies to every role, so anon evaluates it too.
grant execute on function public.i_blocked_conversation(uuid, uuid, uuid) to anon;

-- The website's server (service role) filters the conversation list with this one.
grant execute on function public.conversation_is_blocked_by(uuid, uuid, uuid) to service_role;
