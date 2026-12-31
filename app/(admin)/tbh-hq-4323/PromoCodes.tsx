import { ADMIN_BASE } from '@/lib/adminAuth'
import { getPromoCodes, type PromoCode } from '@/lib/adminPromo'

const day = (value: string) => value.slice(0, 10)

function status(c: PromoCode) {
  if (c.disabled_at) return 'Disabled'
  if (c.expires_at && Date.parse(c.expires_at) <= Date.now()) return 'Expired'
  if (c.max_uses !== null && c.used_count >= c.max_uses) return 'Used up'
  return 'Active'
}

export default async function PromoCodes({ message }: { message?: string }) {
  let data
  try {
    data = await getPromoCodes()
  } catch (e: any) {
    return (
      <section id="promo">
        <h2>Promo codes</h2>
        <p className="hq-error">Could not load promo codes: {String(e?.message ?? e)}</p>
      </section>
    )
  }

  return (
    <section id="promo">
      <h2>Promo codes ({data.total})</h2>
      {message ? <p className="hq-error" role="alert">{message}</p> : null}

      <form className="hq-card hq-form" action={`${ADMIN_BASE}/promo`} method="post">
        <input type="hidden" name="action" value="create" />
        <label>Code<input name="code" placeholder="Empty = random" maxLength={40} autoComplete="off" /></label>
        <label>Days of Pro<input name="days" type="number" min={1} max={3650} defaultValue={30} required /></label>
        <label>Max uses per code<input name="max_uses" type="number" min={1} defaultValue={1} placeholder="No limit" /></label>
        <label>Last day (UTC)<input name="expires_on" type="date" /></label>
        <label>How many codes<input name="quantity" type="number" min={1} max={500} defaultValue={1} required /></label>
        <button className="hq-btn" type="submit">Create</button>
        <p className="hq-muted">
          Redeemed at tbht.link/promo, once per account. For several codes, the code becomes the start of each one.
          Leave “Max uses” empty for no limit.
        </p>
      </form>

      {data.codes.length ? (
        <div className="hq-card hq-scroll">
          {data.total > data.codes.length ? <p className="hq-muted">Showing the {data.codes.length} newest.</p> : null}
          <table className="hq-table">
            <thead>
              <tr><th>Code</th><th className="num">Days</th><th className="num">Uses</th><th>Last day</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {data.codes.map((c) => (
                <tr key={c.id}>
                  <td>{c.code}</td>
                  <td className="num">{c.days}</td>
                  <td className="num">{c.used_count} / {c.max_uses ?? '∞'}</td>
                  <td>{c.expires_at ? day(c.expires_at) : '—'}</td>
                  <td>{status(c)}</td>
                  <td className="num">
                    <form action={`${ADMIN_BASE}/promo`} method="post">
                      <input type="hidden" name="id" value={c.id} />
                      <button className="hq-btn" type="submit" name="action" value={c.disabled_at ? 'enable' : 'disable'}>
                        {c.disabled_at ? 'Enable' : 'Disable'}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="hq-muted">No promo codes yet.</p>}

      {data.redemptions.length ? (
        <div className="hq-card hq-scroll">
          <h3>Latest uses</h3>
          <table className="hq-table">
            <thead><tr><th>User</th><th>Code</th><th className="num">Days</th><th className="num">Used (UTC)</th></tr></thead>
            <tbody>
              {data.redemptions.map((r, i) => (
                <tr key={i}>
                  <td>{r.username}</td>
                  <td>{r.code}</td>
                  <td className="num">{r.days}</td>
                  <td className="num">{r.redeemed_at.slice(0, 16).replace('T', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  )
}
