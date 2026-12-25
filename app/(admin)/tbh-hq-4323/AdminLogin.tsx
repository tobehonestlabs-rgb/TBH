import { ADMIN_BASE } from '@/lib/adminAuth'

// Plain HTML form posted to the server: no client JS, no Google, no TBH account.
export default function AdminLogin({ error }: { error?: string }) {
  const input: React.CSSProperties = {
    width: '100%', boxSizing: 'border-box', background: '#191919', color: '#efefef', border: '1px solid #2a2a2a',
    borderRadius: 10, padding: '11px 12px', fontSize: 15, marginTop: 6,
  }
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0d0d0d', color: '#efefef', padding: 16 }}>
      <form action={`${ADMIN_BASE}/login`} method="post" style={{ width: '100%', maxWidth: 340 }}>
        <label style={{ fontSize: 13, color: '#9c9c9c' }}>
          Email
          <input name="email" type="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required style={input} />
        </label>
        <div style={{ height: 12 }} />
        <label style={{ fontSize: 13, color: '#9c9c9c' }}>
          Password
          <input name="password" type="password" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required style={input} />
        </label>
        {error === '1' ? <p style={{ color: '#ff8a80', fontSize: 13, margin: '12px 0 0' }}>Wrong email or password.</p> : null}
        {error === '2' ? (
          <p style={{ color: '#ff8a80', fontSize: 13, margin: '12px 0 0' }}>
            Login is right, but this deployment has no SUPABASE_SERVICE_ROLE_KEY. Add it in Vercel (Production) and redeploy.
          </p>
        ) : null}
        <button
          type="submit"
          style={{ width: '100%', marginTop: 16, background: '#efefef', color: '#0d0d0d', border: 0, borderRadius: 10, padding: '12px', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}
        >
          Log in
        </button>
      </form>
    </main>
  )
}
