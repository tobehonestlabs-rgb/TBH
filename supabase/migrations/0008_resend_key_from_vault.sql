-- Migration 0008: stop hardcoding the Resend API key in send_resend_email_on_message().
--
-- The anonymous-message email (trigger `send_email` on public.messages) had the Resend
-- key written inside the function. It now reads it from Vault, the same secret the
-- ghost chat email uses (0006). Same email, same behaviour otherwise.
--
-- Run AFTER creating the Vault secret:
--   select vault.create_secret('<new resend key>', 'resend_api_key');
-- Then revoke the old key in Resend.
create or replace function public.send_resend_email_on_message()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, vault
as $function$
declare
  recipient_email text;
  recipient_username text;
  resend_api_key text;
  resend_url text := 'https://api.resend.com/emails';
  payload jsonb;
  resp extensions.http_response;
begin
  select decrypted_secret into resend_api_key
    from vault.decrypted_secrets
   where name = 'resend_api_key'
   limit 1;
  if resend_api_key is null then
    raise warning 'Resend email skipped: vault secret resend_api_key is missing';
    return new;
  end if;

  -- message.to_user is the recipient user_id (messages table has that FK)
  select u.email, u.username
    into recipient_email, recipient_username
    from public.users_table u
   where u.user_id = new.to_user;

  if recipient_email is null or btrim(recipient_email) = '' then
    return new;
  end if;

  payload := jsonb_build_object(
    'from', 'TBH <no-reply@tbhonest.net>',
    'to', jsonb_build_array(recipient_email),
    'subject', 'You received an anonymous message 👀',
    'html', format(
      '<div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;">'
      || '<h2 style="color:#111;">Hey %s 👋</h2>'
      || '<p style="color:#444;font-size:16px;">Someone sent you an anonymous message on <strong>TBH</strong>.</p>'
      || '<a href="https://tbhonest.net" style="display:inline-block;margin-top:16px;padding:12px 24px;background:#007AFF;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;">'
      || 'Open TBH to read it'
      || '</a>'
      || '<p style="margin-top:32px;color:#999;font-size:12px;">You''re receiving this because someone sent you a message on TBH.</p>'
      || '</div>',
      coalesce(recipient_username, 'there')
    )
  );

  select * into resp
  from extensions.http((
    'POST',
    resend_url,
    array[
      extensions.http_header('Authorization', 'Bearer ' || resend_api_key),
      extensions.http_header('Content-Type', 'application/json')
    ],
    'application/json',
    payload::text
  )::extensions.http_request);

  if resp.status is not null and (resp.status < 200 or resp.status >= 300) then
    raise warning 'Resend email failed: status=% body=%', resp.status, resp.body;
  end if;

  return new;
exception
  when others then
    raise warning 'Resend email exception: %', sqlerrm;
    return new;
end;
$function$;
