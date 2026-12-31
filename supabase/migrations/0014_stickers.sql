-- 0014: Stickers made by the users themselves.
--
-- A sticker is one 512px WebP in the public bucket chat_stickers, named by a random id. Neither
-- the file name nor anything a client can read says who made it: anonymous senders use them too.
--
-- Clients never touch the two tables. The web API (service role) creates stickers and manages
-- collections. The apps only write conversation_messages.sticker_id, and the trigger below checks
-- that the sticker is in the sender's collection.
--
-- PREREQUISITE: 0013. Apply BEFORE deploying the website and app versions that use sticker_id.

create table if not exists public.stickers (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- For moderation and account deletion only. Never send it to a client.
  creator_id uuid references public.users_table(user_id) on delete set null,
  url        text not null
);
create index if not exists stickers_creator_idx on public.stickers (creator_id);

create table if not exists public.user_stickers (
  user_id    uuid not null references public.users_table(user_id) on delete cascade,
  sticker_id uuid not null references public.stickers(id) on delete cascade,
  added_at   timestamptz not null default now(),
  primary key (user_id, sticker_id)
);
create index if not exists user_stickers_sticker_idx on public.user_stickers (sticker_id);

alter table public.stickers enable row level security;
alter table public.user_stickers enable row level security;
revoke all on public.stickers, public.user_stickers from anon, authenticated;
grant all on public.stickers, public.user_stickers to service_role;

alter table public.conversation_messages
  add column if not exists sticker_id uuid references public.stickers(id) on delete set null;
create index if not exists conversation_messages_sticker_idx
  on public.conversation_messages (sticker_id) where sticker_id is not null;

-- The server decides which image a sticker message shows. The image also goes in gif_url, so app
-- versions that do not know sticker_id still show it, as a GIF, and reports keep a link to it.
create or replace function public.prepare_sticker_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    -- A deleted message (0013) keeps nothing, so its sticker goes too.
    if new.deleted_at is not null then new.sticker_id := null; end if;
    return new;
  end if;

  if new.sticker_id is null then return new; end if;

  select s.url into new.gif_url
    from public.stickers s
    join public.user_stickers u on u.sticker_id = s.id
   where s.id = new.sticker_id and u.user_id = new.sender_id;
  if not found then
    raise exception 'sticker_not_owned' using errcode = '42501';
  end if;

  new.content := '';
  new.image_url := null;
  new.photos := null;
  return new;
end;
$$;
revoke execute on function public.prepare_sticker_message() from public, anon, authenticated;

drop trigger if exists trg_prepare_sticker_message on public.conversation_messages;
create trigger trg_prepare_sticker_message
  before insert or update of deleted_at on public.conversation_messages
  for each row execute function public.prepare_sticker_message();

-- Deleting a sticker (moderation, or its maker deleted their account) must not leave broken images
-- behind: the messages that show it become deleted messages.
create or replace function public.delete_messages_of_sticker()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversation_messages
     set deleted_at = now(), content = '🚫', gif_url = null
   where sticker_id = old.id;
  return old;
end;
$$;
revoke execute on function public.delete_messages_of_sticker() from public, anon, authenticated;

drop trigger if exists trg_delete_messages_of_sticker on public.stickers;
create trigger trg_delete_messages_of_sticker
  before delete on public.stickers
  for each row execute function public.delete_messages_of_sticker();

-- Same words as the web API and the apps.
create or replace function public.chat_message_preview(m public.conversation_messages)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when btrim(coalesce(m.content, '')) <> '' then m.content
    when m.sticker_id is not null then 'Sticker'
    when coalesce(m.gif_url, '') <> '' then 'GIF'
    when coalesce(m.audio_path, '') <> '' then 'Voice message'
    else 'Photo'
  end;
$$;
revoke all on function public.chat_message_preview(public.conversation_messages) from public, anon, authenticated;

-- Removing a sticker from a collection. The sticker itself disappears once nobody has it and no
-- message shows it; its URL is then returned so the API can remove the file.
create or replace function public.remove_user_sticker(p_user uuid, p_sticker uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  gone text;
begin
  -- Locks out a send or a save of the same sticker until this is decided.
  perform 1 from public.stickers where id = p_sticker for update;
  delete from public.user_stickers where user_id = p_user and sticker_id = p_sticker;
  if not found then return null; end if;
  delete from public.stickers s
   where s.id = p_sticker
     and not exists (select 1 from public.user_stickers u where u.sticker_id = s.id)
     and not exists (select 1 from public.conversation_messages m where m.sticker_id = s.id)
  returning s.url into gone;
  return gone;
end;
$$;
revoke execute on function public.remove_user_sticker(uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_user_sticker(uuid, uuid) to service_role;

-- Uploads go through the web API only, which re-encodes every image. No storage policy is needed.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat_stickers', 'chat_stickers', true, 524288, array['image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
