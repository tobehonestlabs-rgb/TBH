-- 0013: Edit and delete your own messages in conversations.
--
-- Both go through security-definer functions that check auth.uid(), so clients never get a
-- general UPDATE right on conversation_messages (they can only flip is_read, as before).
--
-- Delete is a tombstone: the text, media links and quotes are wiped from the database and the
-- row stays with deleted_at set, so both sides see "message deleted" and realtime (which only
-- sends the primary key on a real DELETE) can tell the other person right away.
-- The web API removes the photo or voice file from storage after calling the function.
--
-- PREREQUISITE: 0012 (conversations.last_sender_id, conversation_is_blocked_by).
-- Apply BEFORE deploying the website and app versions that read these columns.

alter table public.conversation_messages
  add column if not exists edited_at  timestamptz,
  add column if not exists deleted_at timestamptz;

-- Any participant could delete the other person's messages. Now only their own.
-- Deleting a whole conversation still works: its messages go through ON DELETE CASCADE.
drop policy if exists "participants can delete chat messages" on public.conversation_messages;
drop policy if exists "senders can delete their own chat messages" on public.conversation_messages;
create policy "senders can delete their own chat messages"
  on public.conversation_messages for delete
  to authenticated
  using (sender_id = (select auth.uid()));

-- Text shown in the conversation list. Same words as the web API and the apps.
create or replace function public.chat_message_preview(m public.conversation_messages)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when btrim(coalesce(m.content, '')) <> '' then m.content
    when coalesce(m.gif_url, '') <> '' then 'GIF'
    when coalesce(m.audio_path, '') <> '' then 'Voice message'
    else 'Photo'
  end;
$$;
revoke all on function public.chat_message_preview(public.conversation_messages) from public, anon, authenticated;

-- Edit the text of a message you sent, up to 15 minutes after sending it.
create or replace function public.edit_chat_message(p_message_id uuid, p_content text)
returns public.conversation_messages
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  body text := btrim(coalesce(p_content, ''), E' \t\r\n');
  m public.conversation_messages;
  c public.conversations;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into m from public.conversation_messages
   where id = p_message_id and sender_id = uid
     for update;
  if not found then
    raise exception 'message_not_found' using errcode = 'P0002';
  end if;
  if m.deleted_at is not null then
    raise exception 'message_deleted' using errcode = 'P0001';
  end if;
  if btrim(coalesce(m.content, '')) = '' then
    raise exception 'message_not_editable' using errcode = 'P0001';
  end if;
  if body = '' then
    raise exception 'empty_message' using errcode = 'P0001';
  end if;
  if length(body) > 1000 then
    raise exception 'message_too_long' using errcode = 'P0001';
  end if;
  if m.created_at is null or m.created_at < now() - interval '15 minutes' then
    raise exception 'edit_window_expired' using errcode = 'P0001';
  end if;

  -- A blocked person must not reach the other one by rewriting an old message.
  select * into c from public.conversations where id = m.conversation_id;
  if public.conversation_is_blocked_by(c.participant_1, c.id, c.participant_2)
     or public.conversation_is_blocked_by(c.participant_2, c.id, c.participant_1) then
    raise exception 'conversation_blocked' using errcode = '42501';
  end if;

  if body = m.content then
    return m;
  end if;

  update public.conversation_messages
     set content = body, edited_at = now()
   where id = m.id
  returning * into m;

  -- Replies carry a copy of the text they quote.
  update public.conversation_messages
     set reply_to_content = body
   where conversation_id = m.conversation_id and reply_to_id = m.id and deleted_at is null;

  if not exists (
    select 1 from public.conversation_messages n
     where n.conversation_id = m.conversation_id and n.deleted_at is null
       and (n.created_at, n.id) > (m.created_at, m.id)
  ) then
    update public.conversations set last_message = body where id = m.conversation_id;
  end if;

  return m;
end;
$$;

-- Delete a message you sent, at any time. Calling it twice is harmless.
create or replace function public.delete_chat_message(p_message_id uuid)
returns public.conversation_messages
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  m public.conversation_messages;
  newest public.conversation_messages;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into m from public.conversation_messages
   where id = p_message_id and sender_id = uid
     for update;
  if not found then
    raise exception 'message_not_found' using errcode = 'P0002';
  end if;
  if m.deleted_at is not null then
    return m;
  end if;

  -- The sign is only seen by app versions that do not know deleted_at: without it they would
  -- draw an empty bubble. Newer versions show their own translated text instead.
  update public.conversation_messages
     set deleted_at = now(), edited_at = null, content = '🚫',
         gif_url = null, photos = null, image_url = null,
         audio_path = null, audio_duration_ms = null, audio_mime = null,
         reply_to_id = null, reply_to_content = null
   where id = m.id
  returning * into m;

  update public.conversation_messages
     set reply_to_content = null, reply_to_id = null
   where conversation_id = m.conversation_id and reply_to_id = m.id;

  -- If it was the latest message, the list goes back to the one before it.
  if not exists (
    select 1 from public.conversation_messages n
     where n.conversation_id = m.conversation_id and n.deleted_at is null
       and (n.created_at, n.id) > (m.created_at, m.id)
  ) then
    select * into newest from public.conversation_messages n
     where n.conversation_id = m.conversation_id and n.deleted_at is null
     order by n.created_at desc, n.id desc
     limit 1;
    update public.conversations c
       set last_message    = case when newest.id is null then null else public.chat_message_preview(newest) end,
           last_sender_id  = newest.sender_id,
           last_message_at = coalesce(newest.created_at, c.created_at)
     where c.id = m.conversation_id;
  end if;

  return m;
end;
$$;

revoke all on function public.edit_chat_message(uuid, text) from public, anon;
revoke all on function public.delete_chat_message(uuid) from public, anon;
grant execute on function public.edit_chat_message(uuid, text) to authenticated;
grant execute on function public.delete_chat_message(uuid) to authenticated;
