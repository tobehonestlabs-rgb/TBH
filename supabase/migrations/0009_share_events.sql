-- Share tracking: one row per step of a share attempt.
--
-- What already exists and why it is not enough:
--   * share_links      : one row per user holding their profile link, written at signup.
--                        It records that a link exists, not that anything was shared.
--   * users_table.is_sharing / is_sharing_activated_at
--                      : a 24h "this user is sharing" flag. The cron job
--                        disable_is_sharing_24h turns it off and the timestamp is
--                        overwritten on every activation, so it keeps no history, no
--                        platform and no message. The web app only sets it from the
--                        profile-link page; Android sets it on every share path.
--   This table is the event history. It does not replace or change either of them.
--
-- Stages (one share attempt = one share_id, at most one row per stage):
--   intent    : the user tapped a share button / picked a platform in our UI.
--   opened    : we handed off without a confirmation: launched an app directly
--               (Instagram/Snapchat/WhatsApp intents, snapchat:// link), copied the link,
--               or downloaded the card because the browser has no share sheet.
--   completed : the OS share sheet told us a target was chosen
--               (web: navigator.share() resolved; Android: chooser callback).
--               This still does NOT prove a story/message was posted.
--   cancelled : the user dismissed the share sheet (web AbortError).
--   failed    : an error stopped the share.

create table if not exists public.share_events (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  share_id     uuid not null,
  content_type text not null check (content_type in ('message', 'reply', 'profile_link', 'chat', 'invite')),
  message_id   uuid references public.messages(id) on delete set null,
  platform     text not null check (platform in ('instagram', 'snapchat', 'whatsapp', 'sms', 'copy_link', 'system', 'other')),
  stage        text not null check (stage in ('intent', 'opened', 'completed', 'cancelled', 'failed')),
  target_app   text,
  client       text not null check (client in ('web', 'android', 'ios')),
  app_version  text,
  constraint share_events_share_stage_key unique (share_id, stage)
);

create index if not exists share_events_created_at_idx on public.share_events (created_at desc);
create index if not exists share_events_user_idx on public.share_events (user_id, created_at desc);
create index if not exists share_events_message_idx on public.share_events (message_id) where message_id is not null;

-- Clients never read or write the table directly: only through log_share_event().
alter table public.share_events enable row level security;
revoke all on public.share_events from anon, authenticated;

-- p_message_ref accepts either messages.message_id (web, Android) or messages.id
-- (some Android paths pass the uuid). It is only linked when the message was
-- received by the caller, so nobody can attach shares to someone else's message.
create or replace function public.log_share_event(
  p_share_id     uuid,
  p_content_type text,
  p_platform     text,
  p_stage        text,
  p_message_ref  text default null,
  p_client       text default 'web',
  p_app_version  text default null,
  p_target_app   text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_msg uuid;
begin
  if v_uid is null or p_share_id is null then
    return;
  end if;

  if p_message_ref is not null and p_message_ref <> '' then
    select m.id into v_msg
    from public.messages m
    where (m.message_id = p_message_ref or m.id::text = p_message_ref)
      and m.to_user = v_uid
    limit 1;
  end if;

  insert into public.share_events
    (user_id, share_id, content_type, message_id, platform, stage, target_app, client, app_version)
  values
    (v_uid, p_share_id, p_content_type, v_msg, p_platform, p_stage,
     left(p_target_app, 200), p_client, left(p_app_version, 40))
  on conflict (share_id, stage) do nothing;
end;
$$;

revoke all on function public.log_share_event(uuid, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.log_share_event(uuid, text, text, text, text, text, text, text) to authenticated;

-- One row per share attempt with its furthest stage. security_invoker keeps it
-- behind the table's RLS, so only the service role (admin dashboard, SQL) sees it.
create or replace view public.share_attempts
with (security_invoker = true) as
select
  share_id,
  min(created_at)                                   as started_at,
  (array_agg(user_id))[1]                           as user_id,
  (array_agg(content_type))[1]                      as content_type,
  max(message_id::text)::uuid                       as message_id,
  (array_agg(platform))[1]                          as platform,
  (array_agg(client))[1]                            as client,
  bool_or(stage = 'intent')                         as has_intent,
  bool_or(stage = 'opened')                         as opened,
  bool_or(stage = 'completed')                      as completed,
  bool_or(stage = 'cancelled')                      as cancelled,
  bool_or(stage = 'failed')                         as failed,
  max(target_app)                                   as target_app
from public.share_events
group by share_id;

revoke all on public.share_attempts from anon, authenticated;
