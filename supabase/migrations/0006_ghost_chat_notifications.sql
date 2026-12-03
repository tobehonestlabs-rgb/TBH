-- Migration 0006: email web-only ("ghost") chatters when they receive a chat message.
--
-- A ghost is a users_table row with is_profile_complete = false (or an empty username):
-- someone who started a chat from a /send link on the website without installing the app.
-- They have no FCM token, so the app push never reaches them; this emails them instead.
--
-- Everything runs inside Postgres (pg_net, async), so no edge function deploy is needed.
-- Emails are throttled to one per conversation every 30 minutes.
--
-- Needs the Resend API key in Vault, once (Supabase > Project Settings > Vault, or SQL):
--   select vault.create_secret('<new resend key>', 'resend_api_key');
-- Until that secret exists the trigger does nothing (messages are never blocked).
--
-- Safe to run more than once. Additive only: one new table, new functions, one new trigger.

-- 1. Email cooldown bookkeeping -------------------------------------------------------
create table if not exists public.ghost_notification_state (
  user_id         uuid        not null,
  conversation_id uuid        not null,
  last_email_at   timestamptz not null default now(),
  primary key (user_id, conversation_id)
);
alter table public.ghost_notification_state enable row level security;
-- No policies: only the trigger (security definer) touches it.

-- True (and records the send) when no email went out for this conversation in the
-- last p_cooldown_minutes; false otherwise. Atomic, so parallel inserts send once.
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

create or replace function public.tbh_html_escape(s text)
returns text
language sql
immutable
as $$
  select replace(replace(replace(replace(replace(coalesce(s, ''),
    '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;');
$$;

-- 2. Trigger ----------------------------------------------------------------------------
create or replace function public.notify_ghost_conversation_message()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  recipient_id    uuid;
  recipient_email text;
  is_ghost        boolean;
  sender_name     text;
  preview         text;
  chat_url        text;
  resend_key      text;
  html            text;
begin
  if new.conversation_id is null or new.sender_id is null then
    return new;
  end if;

  select case when c.participant_1 = new.sender_id then c.participant_2 else c.participant_1 end
    into recipient_id
    from public.conversations c
   where c.id = new.conversation_id;

  if recipient_id is null or recipient_id = new.sender_id then
    return new;
  end if;

  select u.email, (u.is_profile_complete = false or coalesce(u.username, '') = '')
    into recipient_email, is_ghost
    from public.users_table u
   where u.user_id = recipient_id;

  if not coalesce(is_ghost, false) or coalesce(btrim(recipient_email), '') = '' then
    return new;
  end if;

  select decrypted_secret into resend_key
    from vault.decrypted_secrets
   where name = 'resend_api_key'
   limit 1;
  if resend_key is null then
    return new;  -- not configured yet
  end if;

  -- One email per conversation every 30 minutes.
  if not public.claim_ghost_email_slot(recipient_id, new.conversation_id, 30) then
    return new;
  end if;

  select coalesce('@' || nullif(u.username, ''), 'Quelqu''un')
    into sender_name
    from public.users_table u
   where u.user_id = new.sender_id;
  sender_name := coalesce(sender_name, 'Quelqu''un');

  preview := nullif(btrim(coalesce(new.content, '')), '');
  if preview is null then
    preview := case when new.gif_url is not null then 'GIF'
                    when new.image_url is not null then '📷 Photo'
                    else 'Nouveau message' end;
  elsif length(preview) > 120 then
    preview := left(preview, 117) || '…';
  end if;

  chat_url := 'https://tbht.link/chat?c=' || new.conversation_id::text;

  html :=
    '<div style="background:#000;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,''Segoe UI'',Roboto,sans-serif;">'
    || '<div style="max-width:460px;margin:0 auto;background:#0d0d0f;border:1px solid #222;border-radius:24px;padding:32px 24px;color:#fff;">'
    || '<p style="text-align:center;font-size:28px;font-weight:800;letter-spacing:-0.03em;margin:0 0 4px;color:#fff;">TBH</p>'
    || '<p style="text-align:center;color:#888;font-size:13px;margin:0 0 28px;">Conversations anonymes</p>'
    || '<p style="font-size:17px;font-weight:700;margin:0 0 14px;text-align:center;color:#fff;">'
    || public.tbh_html_escape(sender_name) || ' t''a répondu 💬</p>'
    || '<div style="background:#1a1a1d;border-radius:16px;padding:18px;margin:0 0 24px;">'
    || '<p style="font-size:15px;color:#ddd;margin:0;line-height:1.5;">' || public.tbh_html_escape(preview) || '</p></div>'
    || '<div style="text-align:center;margin:0 0 24px;"><a href="' || chat_url
    || '" style="display:inline-block;background:#fff;color:#000;font-weight:800;font-size:15px;padding:14px 30px;border-radius:99px;text-decoration:none;">Lire et répondre</a></div>'
    || '<p style="font-size:12px;color:#777;text-align:center;margin:0;">Tu veux tes propres discussions anonymes ? '
    || '<a href="https://play.google.com/store/apps/details?id=com.tbhonest.app" style="color:#fff;">Télécharge TBH sur Android</a></p>'
    || '<p style="font-size:11px;color:#555;text-align:center;margin:16px 0 0;">'
    || public.tbh_html_escape(sender_name) || ' replied to your anonymous chat on TBH.</p>'
    || '</div></div>';

  perform net.http_post(
    url     := 'https://api.resend.com/emails',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || resend_key
    ),
    body    := jsonb_build_object(
      'from',    'TBH <no-reply@tbhonest.net>',
      'to',      jsonb_build_array(recipient_email),
      'subject', sender_name || ' t''a répondu sur TBH 💬',
      'html',    html
    ),
    timeout_milliseconds := 8000
  );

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
