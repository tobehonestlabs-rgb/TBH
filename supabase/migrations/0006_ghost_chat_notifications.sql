-- Migration 0006: notify web-only ("ghost") chatters when they receive a chat message.
--
-- A ghost is a users_table row with is_profile_complete = false (or an empty username):
-- someone who started a chat from a /send link on the website without installing the app.
-- They have no FCM token, so the existing app push never reaches them.
--
-- On every conversation_messages insert whose recipient is a ghost, this calls the
-- `notify_ghost_chat_message` edge function, which sends a OneSignal web push and a
-- Resend email (email throttled per conversation, see claim_ghost_email_slot).
--
-- The Resend API key is read from Vault (secret name: resend_api_key) unless the edge
-- function has a RESEND_API_KEY secret. Create it once with:
--   select vault.create_secret('<key>', 'resend_api_key');

-- 1. Email cooldown bookkeeping -------------------------------------------------------
create table if not exists public.ghost_notification_state (
  user_id         uuid        not null,
  conversation_id uuid        not null,
  last_email_at   timestamptz not null default now(),
  primary key (user_id, conversation_id)
);
alter table public.ghost_notification_state enable row level security;
-- No policies: only the service role (edge function) touches it.

-- Returns true (and records the send) when no email went out for this conversation
-- in the last p_cooldown_minutes; false otherwise. Atomic, so parallel calls send once.
create or replace function public.claim_ghost_email_slot(
  p_user_id uuid,
  p_conversation_id uuid,
  p_cooldown_minutes int default 30
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed boolean := false;
begin
  insert into public.ghost_notification_state as s (user_id, conversation_id, last_email_at)
  values (p_user_id, p_conversation_id, now())
  on conflict (user_id, conversation_id) do update
    set last_email_at = now()
    where s.last_email_at < now() - make_interval(mins => p_cooldown_minutes)
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;
revoke all on function public.claim_ghost_email_slot(uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.claim_ghost_email_slot(uuid, uuid, int) to service_role;

-- Lets the edge function read the Resend key from Vault (service role only).
create or replace function public.get_resend_api_key()
returns text
language sql
security definer
set search_path = public, vault
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
$$;
revoke all on function public.get_resend_api_key() from public, anon, authenticated;
grant execute on function public.get_resend_api_key() to service_role;

-- 2. Trigger ----------------------------------------------------------------------------
create or replace function public.notify_ghost_conversation_message()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  recipient_user_id uuid;
  recipient_is_ghost boolean;
begin
  if new.conversation_id is null or new.sender_id is null then
    return new;
  end if;

  select case when c.participant_1 = new.sender_id then c.participant_2 else c.participant_1 end
    into recipient_user_id
    from public.conversations c
   where c.id = new.conversation_id;

  if recipient_user_id is null or recipient_user_id = new.sender_id then
    return new;
  end if;

  select (u.is_profile_complete = false or coalesce(u.username, '') = '')
    into recipient_is_ghost
    from public.users_table u
   where u.user_id = recipient_user_id;

  if coalesce(recipient_is_ghost, false) then
    perform net.http_post(
      url := 'https://xtbnfcxukzvvdhgkcuhz.supabase.co/functions/v1/notify_ghost_chat_message',
      body := jsonb_build_object('message_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json'),
      timeout_milliseconds := 8000
    );
  end if;

  return new;
exception when others then
  -- Never block the message insert because of a notification failure.
  raise warning 'notify_ghost_conversation_message failed: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists trg_notify_ghost_conversation_message on public.conversation_messages;
create trigger trg_notify_ghost_conversation_message
  after insert on public.conversation_messages
  for each row execute function public.notify_ghost_conversation_message();

-- 3. Stop the generic "New TBH Message" OneSignal push for ghosts (they now get the
--    chat-specific one above, which opens the right conversation on the website).
create or replace function public.notify_conversation_message_insert()
returns trigger
language plpgsql
as $$
declare
  recipient_user_id uuid;
begin
  if new.conversation_id is null or new.sender_id is null then
    return new;
  end if;

  select case when c.participant_1 = new.sender_id then c.participant_2 else c.participant_1 end
    into recipient_user_id
    from public.conversations c
   where c.id = new.conversation_id;

  if recipient_user_id is null then
    return new;
  end if;

  if exists (
    select 1 from public.users_table u
     where u.user_id = recipient_user_id
       and (u.is_profile_complete = false or coalesce(u.username, '') = '')
  ) then
    return new;
  end if;

  perform net.http_post(
    url := 'https://xtbnfcxukzvvdhgkcuhz.supabase.co/functions/v1/send_message_notifications',
    body := jsonb_build_object('record', jsonb_build_object('to_user', recipient_user_id)),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 2000
  );

  return new;
end;
$$;
