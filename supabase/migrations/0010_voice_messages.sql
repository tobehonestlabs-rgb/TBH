-- 0010: Voice messages in conversations.
--
-- Only the account owner (conversations.participant_1, the person answering anonymous
-- senders) may send a voice message. The anonymous side (participant_2) never can, because
-- their voice would identify them. The API enforces this, and the trigger below enforces it
-- again in the database so no client path can get around it.
--
-- Audio files live in a PRIVATE bucket. The table stores only the object path; the API hands
-- out short-lived signed URLs to the two participants.

alter table public.conversation_messages
  add column if not exists audio_path        text,
  add column if not exists audio_duration_ms integer,
  add column if not exists audio_mime        text;

alter table public.conversation_messages
  drop constraint if exists conversation_messages_audio_duration_check;
alter table public.conversation_messages
  add constraint conversation_messages_audio_duration_check
  check (audio_path is null or (audio_duration_ms is not null and audio_duration_ms between 0 and 61000));

create or replace function public.enforce_voice_message_sender()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_id uuid;
begin
  if new.audio_path is null then
    return new;
  end if;

  select c.participant_1 into owner_id
    from public.conversations c
   where c.id = new.conversation_id;

  if owner_id is null or new.sender_id is distinct from owner_id then
    raise exception 'voice messages can only be sent by the account owner'
      using errcode = '42501';
  end if;

  -- The file must sit under the sender's own folder: <sender_id>/<conversation_id>/...
  if new.audio_path not like (new.sender_id::text || '/' || new.conversation_id::text || '/%') then
    raise exception 'invalid audio path' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke execute on function public.enforce_voice_message_sender() from public, anon, authenticated;

drop trigger if exists trg_enforce_voice_message_sender on public.conversation_messages;
create trigger trg_enforce_voice_message_sender
  before insert or update of audio_path on public.conversation_messages
  for each row execute function public.enforce_voice_message_sender();

-- Private bucket: 2 MB max (60 s of AAC/Opus is ~0.5 MB), audio types only.
-- Uploads go through the web API (service role). The only client policy is read access for the
-- two participants, so the Android app can create a signed URL to play a voice note.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat_voice', 'chat_voice', false, 2097152,
  array['audio/mp4', 'audio/aac', 'audio/x-m4a', 'audio/webm', 'audio/ogg', 'audio/mpeg']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Path layout: <sender_id>/<conversation_id>/<file>. A participant of that conversation may read.
drop policy if exists "chat_voice participants read" on storage.objects;
create policy "chat_voice participants read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'chat_voice'
    and exists (
      select 1 from public.conversations c
       where c.id::text = (storage.foldername(name))[2]
         and auth.uid() in (c.participant_1, c.participant_2)
    )
  );
