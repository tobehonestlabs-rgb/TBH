-- Share-rate queries over share_events (migration 0009). Run in the Supabase SQL editor.
-- Only rows written after the web deploy / the Android release that carries ShareTracker exist:
-- there is no history before that.

-- 1. Message share rate, last 30 days:
--    of the received messages that were opened, how many had at least one share attempt
--    (shared as-is or answered with a reply card), and how many got past the share sheet.
with opened as (
  select id from public.messages
  where "isOpened" and created_at >= now() - interval '30 days'
),
attempts as (
  select message_id, bool_or(stage in ('opened', 'completed')) as handed_off
  from public.share_events
  where content_type in ('message', 'reply') and message_id is not null
  group by message_id
)
select
  count(*)                                              as opened_messages,
  count(a.message_id)                                   as messages_with_share_tap,
  count(*) filter (where a.handed_off)                  as messages_handed_off,
  round(100.0 * count(a.message_id) / nullif(count(*), 0), 1)            as tap_rate_pct,
  round(100.0 * count(*) filter (where a.handed_off) / nullif(count(*), 0), 1) as handoff_rate_pct
from opened o
left join attempts a on a.message_id = o.id;

-- 2. Funnel by content type, platform and client, last 30 days.
select content_type, platform, client,
       count(*)                                   as attempts,
       count(*) filter (where opened or completed) as handed_off,
       count(*) filter (where completed)          as confirmed_by_share_sheet,
       count(*) filter (where cancelled)          as cancelled,
       count(*) filter (where failed)             as failed
from public.share_attempts
where started_at >= now() - interval '30 days'
group by 1, 2, 3
order by attempts desc;

-- 3. Which apps people actually pick in the system share sheet (Android chooser only).
select target_app, count(*)
from public.share_events
where stage = 'completed' and target_app is not null
  and created_at >= now() - interval '30 days'
group by 1 order by 2 desc;

-- 4. Sharer rate: of users who received a message in the last 30 days,
--    how many shared anything (message, reply, profile link, chat card, invite).
with receivers as (
  select distinct to_user as user_id from public.messages
  where created_at >= now() - interval '30 days'
)
select count(*) as receivers,
       count(*) filter (where exists (
         select 1 from public.share_events s
         where s.user_id = r.user_id and s.created_at >= now() - interval '30 days'
       )) as receivers_who_shared
from receivers r;
