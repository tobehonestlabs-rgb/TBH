import type { Metadata } from 'next'
import { getAdminSession } from '@/lib/adminAuth'
import { getDashboardStats, CHART_DAYS } from '@/lib/adminStats'
import AdminLogin from './AdminLogin'
import DailyBars from './DailyBars'
import Reports from './Reports'
import PromoCodes from './PromoCodes'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata: Metadata = {
  title: 'TBH HQ',
  robots: { index: false, follow: false, nocache: true },
}

const nf = new Intl.NumberFormat('en-US')
const pct = (n: number) => `${(n * 100).toFixed(1)}%`

function Tile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="hq-tile">
      <div className="hq-tile-label">{label}</div>
      <div className="hq-tile-value">{typeof value === 'number' ? nf.format(value) : value}</div>
      {sub ? <div className="hq-tile-sub">{sub}</div> : null}
    </div>
  )
}

export default async function AdminDashboardPage({ searchParams }: { searchParams: { e?: string; msgs?: string; report?: string; promo?: string } }) {
  const session = getAdminSession()
  if (!session) return <AdminLogin error={searchParams?.e} />

  let stats
  try {
    stats = await getDashboardStats()
  } catch (e: any) {
    return (
      <main className="hq">
        <style>{CSS}</style>
        <h1>TBH HQ</h1>
        <p className="hq-error">Could not load stats: {String(e?.message ?? e)}</p>
        <Reports failed={searchParams?.report === 'failed'} />
        <PromoCodes message={searchParams?.promo} />
      </main>
    )
  }

  const { users, conversations, plus, sharing } = stats
  const showAll = searchParams?.msgs === 'all'
  const messages = showAll ? stats.messagesAll : stats.messages

  return (
    <main className="hq">
      <style>{CSS}</style>
      <header className="hq-header">
        <div>
          <h1>TBH HQ</h1>
          <p className="hq-muted">
            Signed in as {session.email} · updated {new Date(stats.generatedAt).toUTCString()}
          </p>
        </div>
        <div className="hq-actions">
          <a href="/tbh-hq-4323" className="hq-btn">Refresh</a>
          <form action="/tbh-hq-4323/signout" method="post">
            <button className="hq-btn" type="submit">Sign out</button>
          </form>
        </div>
      </header>

      <Reports failed={searchParams?.report === 'failed'} />

      <section>
        <h2>Users</h2>
        <div className="hq-grid">
          <Tile label="Users (complete profiles)" value={users.total} sub={`${nf.format(users.ghosts)} ghost / unfinished`} />
          <Tile label="New today (24h)" value={users.new24h} />
          <Tile label="New this week" value={users.new7d} sub={`${nf.format(users.new30d)} in 30 days`} />
          <Tile label="Signed in last 7 days" value={users.signedIn7d} sub={`of ${nf.format(users.authAccounts)} auth accounts`} />
        </div>
        <DailyBars title={`Sign-ups per day, last ${CHART_DAYS} days`} data={users.daily} unit="sign-ups" />
      </section>

      <section>
        <div className="hq-section-head">
          <h2>Anonymous messages</h2>
          <div className="hq-toggle" role="group" aria-label="Which messages to count">
            <a href="/tbh-hq-4323" className={showAll ? '' : 'on'}>Real messages</a>
            <a href="/tbh-hq-4323?msgs=all" className={showAll ? 'on' : ''}>All (incl. welcome)</a>
          </div>
        </div>
        <p className="hq-muted" style={{ margin: '0 0 12px' }}>
          {showAll
            ? `Includes ${nf.format(messages.welcomeCount)} automatic "Welcome to TBH" messages.`
            : `${nf.format(messages.welcomeCount)} automatic "Welcome to TBH" messages are left out.`}
        </p>
        <div className="hq-grid">
          <Tile label="Total messages" value={messages.total} />
          <Tile label="Last 24h" value={messages.last24h} sub={`${nf.format(messages.last7d)} in 7 days`} />
          <Tile label="Opened" value={pct(messages.openedRate)} sub="of all messages" />
          <Tile label="With photo / media" value={messages.withMedia} />
        </div>
        <DailyBars title={`Anonymous messages per day, last ${CHART_DAYS} days`} data={messages.daily} unit="messages" />
        <div className="hq-card">
          <h3>Where messages come from</h3>
          <table className="hq-table">
            <thead><tr><th>Country</th><th className="num">Messages</th><th className="num">Share</th></tr></thead>
            <tbody>
              {messages.topCountries.map((c) => (
                <tr key={c.country}>
                  <td>{c.country}</td>
                  <td className="num">{nf.format(c.count)}</td>
                  <td className="num">{pct(messages.total ? c.count / messages.total : 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Conversations</h2>
        <div className="hq-grid">
          <Tile label="Conversations" value={conversations.total} sub={`${nf.format(conversations.fromAnon)} started from an anonymous message`} />
          <Tile label="New this week" value={conversations.last7d} />
          <Tile label="Chat messages" value={conversations.chatMessages} sub={`${nf.format(conversations.chatMessages7d)} in 7 days`} />
        </div>
        <DailyBars title={`New conversations per day, last ${CHART_DAYS} days`} data={conversations.daily} unit="conversations" />
      </section>

      <section>
        <h2>TBH Plus &amp; sharing</h2>
        <div className="hq-grid">
          <Tile label="Active TBH Plus" value={plus.active} sub={`${pct(plus.conversion)} of users`} />
          <Tile
            label="Plus by provider"
            value={plus.byProvider.length ? plus.byProvider.map(([p, n]) => `${p}: ${n}`).join(' · ') : '—'}
          />
          <Tile label="Sharing on (is_sharing)" value={sharing.active} sub={`${pct(sharing.rate)} of users`} />
          <Tile label="Turned sharing on this week" value={sharing.activated7d} sub="and still sharing" />
        </div>
        <DailyBars title={`Sharing turned on per day (users still sharing), last ${CHART_DAYS} days`} data={sharing.daily} unit="users" />
      </section>

      <PromoCodes message={searchParams?.promo} />

      <section>
        <h2>Latest sign-ups</h2>
        <div className="hq-card">
          <table className="hq-table">
            <thead><tr><th>Username</th><th>Link</th><th className="num">Joined (UTC)</th></tr></thead>
            <tbody>
              {users.recent.map((u, i) => (
                <tr key={i}>
                  <td>{u.username}</td>
                  <td>{u.slug ? <a href={`/send/${u.slug}`} target="_blank" rel="noreferrer">/send/{u.slug}</a> : '—'}</td>
                  <td className="num">{u.createdAt.slice(0, 16).replace('T', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  )
}

const CSS = `
.hq{--surface-0:#0d0d0d;--surface-1:#191919;--border:#2a2a2a;--text-primary:#efefef;--text-secondary:#9c9c9c;--series-1:#338ced;
  color-scheme:dark;min-height:100vh;background:var(--surface-0);color:var(--text-primary);padding:24px clamp(16px,4vw,48px) 64px;max-width:1200px;margin:0 auto;font-variant-numeric:tabular-nums}
.hq h1{font-size:28px;font-weight:800;margin:0}
.hq h2{font-size:18px;font-weight:700;margin:36px 0 12px}
.hq h3{font-size:14px;font-weight:600;margin:0 0 12px;color:var(--text-primary)}
.hq-muted{color:var(--text-secondary);font-size:13px;margin:4px 0 0}
.hq-header{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap}
.hq-actions{display:flex;gap:8px}
.hq-btn{background:var(--surface-1);color:var(--text-primary);border:1px solid var(--border);border-radius:10px;padding:8px 14px;font-size:14px;cursor:pointer;text-decoration:none}
.hq-btn:hover{border-color:#444}
.hq-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin-bottom:12px}
.hq-tile,.hq-card{background:var(--surface-1);border:1px solid var(--border);border-radius:14px;padding:16px}
.hq-tile-label{font-size:13px;color:var(--text-secondary)}
.hq-tile-value{font-size:30px;font-weight:800;margin-top:6px;line-height:1.1;word-break:break-word}
.hq-tile-sub{font-size:12px;color:var(--text-secondary);margin-top:6px}
.hq-card{margin-bottom:12px}
.hq-table{width:100%;border-collapse:collapse;font-size:14px}
.hq-table th{text-align:left;color:var(--text-secondary);font-weight:500;padding:6px 8px;border-bottom:1px solid var(--border)}
.hq-table td{padding:8px;border-bottom:1px solid #222}
.hq-table .num{text-align:right}
.hq-table a{color:var(--series-1)}
.hq-section-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin:36px 0 6px}
.hq-section-head h2{margin:0}
.hq-toggle{display:flex;background:var(--surface-1);border:1px solid var(--border);border-radius:10px;padding:3px}
.hq-toggle a{color:var(--text-secondary);text-decoration:none;font-size:13px;padding:6px 12px;border-radius:8px}
.hq-toggle a.on{background:#2e2e2e;color:var(--text-primary)}
.hq-error{color:#ff8a80;margin-top:16px}
.hq-scroll{overflow-x:auto}
.hq-form{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;align-items:end}
.hq-form label{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--text-secondary)}
.hq-form input{background:var(--surface-0);color:var(--text-primary);border:1px solid var(--border);border-radius:10px;padding:8px 10px;font-size:14px;min-width:0}
.hq-form .hq-muted{grid-column:1/-1;margin:0}
.hq-report-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.hq-report-lines{list-style:none;margin:12px 0 0;padding:0;max-height:320px;overflow-y:auto}
.hq-report-lines li{border-top:1px solid #222;padding:8px 0;font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere}
.hq-report-lines a{color:var(--series-1)}
`
