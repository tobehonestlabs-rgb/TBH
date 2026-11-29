import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

// Server-only. Uses the service role key; never import this from a 'use client' file.

const DAY = 24 * 60 * 60 * 1000
export const CHART_DAYS = 30

type Row = Record<string, any>

async function fetchAll(table: string, columns: string): Promise<Row[]> {
  const admin = getSupabaseAdmin()
  const pageSize = 1000
  const rows: Row[] = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin.from(table).select(columns).range(from, from + pageSize - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...((data ?? []) as unknown as Row[]))
    if (!data || data.length < pageSize) break
  }
  return rows
}

async function fetchAuthUsers() {
  const admin = getSupabaseAdmin()
  const users: { created_at: string; last_sign_in_at?: string | null; is_anonymous?: boolean }[] = []
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw new Error(`auth.users: ${error.message}`)
    users.push(...data.users)
    if (data.users.length < 1000) break
  }
  return users
}

// messages.created_at is "timestamp without time zone": treat it as UTC.
function toMs(value: unknown): number {
  if (!value) return NaN
  const s = String(value)
  const hasTz = /[zZ]|[+-]\d\d:?\d\d$/.test(s)
  return Date.parse(hasTz ? s : s.replace(' ', 'T') + 'Z')
}

function dayKey(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

export type DailyPoint = { day: string; count: number }

function daily(timestamps: number[], now: number): DailyPoint[] {
  const start = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate()) - (CHART_DAYS - 1) * DAY
  const buckets = new Map<string, number>()
  for (let i = 0; i < CHART_DAYS; i++) buckets.set(dayKey(start + i * DAY), 0)
  for (const t of timestamps) {
    if (!Number.isFinite(t) || t < start) continue
    const k = dayKey(t)
    if (buckets.has(k)) buckets.set(k, (buckets.get(k) ?? 0) + 1)
  }
  return Array.from(buckets, ([day, count]) => ({ day, count }))
}

function within(timestamps: number[], now: number, days: number) {
  return timestamps.filter((t) => Number.isFinite(t) && t >= now - days * DAY).length
}

export async function getDashboardStats() {
  const now = Date.now()
  const [users, messages, conversations, chatMessages, authUsers] = await Promise.all([
    fetchAll('users_table', 'created_at, username, slug, active_subscription, subscription_end, subscription_provider, is_sharing, is_sharing_activated_at, is_profile_complete'),
    fetchAll('messages', 'created_at, country, contains_media, isOpened, content, from_user'),
    fetchAll('conversations', 'created_at, original_message_id'),
    fetchAll('conversation_messages', 'created_at'),
    fetchAuthUsers(),
  ])

  // Users (profiles in users_table)
  const complete = users.filter((u) => u.is_profile_complete !== false)
  const ghosts = users.length - complete.length
  const completeTs = complete.map((u) => toMs(u.created_at))

  // TBH Plus: same rule as the free-conversation-limit trigger
  const plus = users.filter((u) => u.active_subscription && (!u.subscription_end || toMs(u.subscription_end) > now))
  const plusByProvider: Record<string, number> = {}
  for (const u of plus) {
    const p = u.subscription_provider || 'unknown'
    plusByProvider[p] = (plusByProvider[p] ?? 0) + 1
  }

  // Sharing
  const sharing = users.filter((u) => u.is_sharing)
  const sharingTs = sharing.map((u) => toMs(u.is_sharing_activated_at))

  // Anonymous messages. The automatic welcome message every new user gets is not a real message.
  const isWelcome = (m: Row) => !m.from_user && /^\s*welcome to tbh, share your link/i.test(String(m.content ?? ''))
  const welcomeCount = messages.filter(isWelcome).length
  const messageStats = (list: Row[]) => {
    const ts = list.map((m) => toMs(m.created_at))
    const opened = list.filter((m) => m.isOpened).length
    const countries = new Map<string, number>()
    for (const m of list) {
      const c = (m.country || '').trim() || 'Unknown'
      countries.set(c, (countries.get(c) ?? 0) + 1)
    }
    return {
      total: list.length,
      last24h: within(ts, now, 1),
      last7d: within(ts, now, 7),
      openedRate: list.length ? opened / list.length : 0,
      withMedia: list.filter((m) => m.contains_media).length,
      daily: daily(ts, now),
      topCountries: Array.from(countries, ([country, count]) => ({ country, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      welcomeCount,
    }
  }

  // Conversations
  const convTs = conversations.map((c) => toMs(c.created_at))
  const fromAnon = conversations.filter((c) => c.original_message_id).length
  const chatTs = chatMessages.map((c) => toMs(c.created_at))

  // Auth accounts (includes ghost / unfinished sign-ups)
  const activeAuth7d = authUsers.filter((u) => u.last_sign_in_at && toMs(u.last_sign_in_at) >= now - 7 * DAY).length

  const recentSignups = [...complete]
    .sort((a, b) => toMs(b.created_at) - toMs(a.created_at))
    .slice(0, 10)
    .map((u) => ({ username: u.username || '(no username)', slug: u.slug || null, createdAt: new Date(toMs(u.created_at)).toISOString() }))

  return {
    generatedAt: new Date(now).toISOString(),
    users: {
      total: complete.length,
      ghosts,
      authAccounts: authUsers.length,
      signedIn7d: activeAuth7d,
      new24h: within(completeTs, now, 1),
      new7d: within(completeTs, now, 7),
      new30d: within(completeTs, now, 30),
      daily: daily(completeTs, now),
      recent: recentSignups,
    },
    messages: messageStats(messages.filter((m) => !isWelcome(m))),
    messagesAll: messageStats(messages),
    conversations: {
      total: conversations.length,
      last7d: within(convTs, now, 7),
      fromAnon,
      chatMessages: chatMessages.length,
      chatMessages7d: within(chatTs, now, 7),
      daily: daily(convTs, now),
    },
    plus: {
      active: plus.length,
      byProvider: Object.entries(plusByProvider).sort((a, b) => b[1] - a[1]),
      conversion: complete.length ? plus.length / complete.length : 0,
    },
    sharing: {
      active: sharing.length,
      rate: complete.length ? sharing.length / complete.length : 0,
      activated7d: within(sharingTs, now, 7),
      daily: daily(sharingTs, now),
    },
  }
}

export type DashboardStats = Awaited<ReturnType<typeof getDashboardStats>>
