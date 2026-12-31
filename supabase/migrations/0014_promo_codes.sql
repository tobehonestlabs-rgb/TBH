-- Promo codes that give TBH Pro, and two fixes the codes depend on.
--
--   1. promo_codes / promo_redemptions / promo_failed_attempts, only reachable with the service
--      role. Codes are redeemed by redeem_promo_code(), which the website calls after checking
--      who is signed in.
--   2. Signed-in users could set their own active_subscription through the API. From now on the
--      subscription columns are owned by the server.
--   3. The apps only read active_subscription, never subscription_end, so Pro never ended there.
--      A job now switches it off once the end date has passed.

-- ── Tables ──────────────────────────────────────────────────────────────────
create table if not exists public.promo_codes (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  code        text not null unique check (code = upper(code) and code ~ '^[A-Z0-9_-]{4,40}$'),
  days        integer not null check (days between 1 and 3650),
  max_uses    integer check (max_uses > 0),            -- null = no limit
  used_count  integer not null default 0 check (used_count >= 0),
  expires_at  timestamptz,                             -- null = never
  disabled_at timestamptz,
  constraint promo_codes_within_limit check (max_uses is null or used_count <= max_uses)
);

-- user_id points at auth.users, not users_table: people may delete their own users_table row,
-- and that must not let them use the same code again.
create table if not exists public.promo_redemptions (
  id          bigint generated always as identity primary key,
  redeemed_at timestamptz not null default now(),
  code_id     bigint not null references public.promo_codes(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  days        integer not null,
  constraint promo_redemptions_once unique (code_id, user_id)
);
create index if not exists promo_redemptions_user_idx on public.promo_redemptions (user_id);

create table if not exists public.promo_failed_attempts (
  id           bigint generated always as identity primary key,
  attempted_at timestamptz not null default now(),
  user_id      uuid not null references auth.users(id) on delete cascade
);
create index if not exists promo_failed_attempts_user_idx
  on public.promo_failed_attempts (user_id, attempted_at);

alter table public.promo_codes           enable row level security;
alter table public.promo_redemptions     enable row level security;
alter table public.promo_failed_attempts enable row level security;
revoke all on public.promo_codes, public.promo_redemptions, public.promo_failed_attempts
  from anon, authenticated;
grant all on public.promo_codes, public.promo_redemptions, public.promo_failed_attempts
  to service_role;

-- ── Redeem ──────────────────────────────────────────────────────────────────
-- Returns {"status": ...}: ok (with days and subscription_end), invalid, expired, used_up,
-- already_used, already_unlimited, store_subscription, no_profile, too_many_attempts.
create or replace function public.redeem_promo_code(p_user_id uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code    promo_codes%rowtype;
  v_user    users_table%rowtype;
  v_active  boolean;
  v_end     timestamptz;
begin
  -- One attempt at a time per user, so parallel requests can't get around the attempt limit.
  perform pg_advisory_xact_lock(hashtextextended('promo:' || p_user_id::text, 0));

  if (select count(*) from promo_failed_attempts
       where user_id = p_user_id and attempted_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('status', 'too_many_attempts');
  end if;

  -- The row lock makes the last use of a code go to one person only.
  select * into v_code from promo_codes
   where code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'))
   for update;
  if not found then
    insert into promo_failed_attempts (user_id) values (p_user_id);
    return jsonb_build_object('status', 'invalid');
  end if;

  if exists (select 1 from promo_redemptions where code_id = v_code.id and user_id = p_user_id) then
    return jsonb_build_object('status', 'already_used');
  end if;
  if v_code.disabled_at is not null or v_code.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  if v_code.used_count >= v_code.max_uses then
    return jsonb_build_object('status', 'used_up');
  end if;

  select * into v_user from users_table where user_id = p_user_id for update;
  if not found then
    return jsonb_build_object('status', 'no_profile');
  end if;

  v_active := coalesce(v_user.active_subscription, false)
              and (v_user.subscription_end is null or v_user.subscription_end > now());
  if v_active and v_user.subscription_end is null then
    return jsonb_build_object('status', 'already_unlimited');
  end if;
  -- The store sets the end date of its own subscriptions and would erase the extra days.
  if v_active and v_user.subscription_provider in ('google_play', 'app_store') then
    return jsonb_build_object('status', 'store_subscription');
  end if;

  if v_active then
    -- Keep the provider and reference: the payment webhooks use them to spot repeats.
    v_end := v_user.subscription_end + make_interval(days => v_code.days);
    update users_table set subscription_end = v_end where user_id = p_user_id;
  else
    v_end := now() + make_interval(days => v_code.days);
    update users_table
       set active_subscription    = true,
           subscription_provider  = 'promo',
           subscription_code      = 'promo:' || v_code.code,
           subscription_reference = null,
           subscription_start     = now(),
           subscription_end       = v_end
     where user_id = p_user_id;
  end if;

  insert into promo_redemptions (code_id, user_id, days) values (v_code.id, p_user_id, v_code.days);
  update promo_codes set used_count = used_count + 1 where id = v_code.id;

  return jsonb_build_object('status', 'ok', 'days', v_code.days, 'subscription_end', v_end);
end;
$$;

revoke all on function public.redeem_promo_code(uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_promo_code(uuid, text) to service_role;

-- ── Only the server decides who has Pro ─────────────────────────────────────
-- A trigger rather than a revoke: the website and both apps send active_subscription = false
-- when they create a profile, and a revoke would refuse the whole insert.
create or replace function public.protect_subscription_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.active_subscription    := false;
    new.subscription_code      := null;
    new.subscription_start     := null;
    new.subscription_end       := null;
    new.subscription_provider  := null;
    new.subscription_reference := null;
  else
    new.active_subscription    := old.active_subscription;
    new.subscription_code      := old.subscription_code;
    new.subscription_start     := old.subscription_start;
    new.subscription_end       := old.subscription_end;
    new.subscription_provider  := old.subscription_provider;
    new.subscription_reference := old.subscription_reference;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_subscription_columns on public.users_table;
create trigger trg_protect_subscription_columns
  before insert or update on public.users_table
  for each row execute function public.protect_subscription_columns();

-- ── End Pro on time ─────────────────────────────────────────────────────────
-- Accounts without an end date (lifetime) are left alone. A store subscription that renewed
-- is switched back on when the app checks the purchase again at its next start.
select cron.schedule('expire-subscriptions', '*/15 * * * *', $job$
  update public.users_table set active_subscription = false
   where active_subscription and subscription_end <= now();
  delete from public.promo_failed_attempts where attempted_at < now() - interval '1 day';
$job$);
