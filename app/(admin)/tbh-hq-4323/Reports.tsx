import { ADMIN_BASE } from '@/lib/adminAuth'
import { getOpenReports, type OpenReport } from '@/lib/adminReports'
import { extractPhotoUrls } from '@/lib/chatImages'

type Line = {
  content?: string | null
  created_at?: string | null
  sender_id?: string | null
  media_url?: string | null
  image_url?: string | null
  photos?: unknown
  gif_url?: string | null
  audio_path?: string | null
  ip_address?: string | null
  device_fingerprint?: string | null
}

const when = (value?: string | null) => (value ? value.slice(0, 16).replace('T', ' ') : '')

// The content was written by users: only ever link to http(s) addresses.
const isWebUrl = (url: string) => /^https?:\/\//i.test(url)

function ReportLine({ line, report }: { line: Line; report: OpenReport }) {
  const files = [...extractPhotoUrls(line.photos, line.image_url), line.media_url, line.gif_url]
    .filter((url): url is string => typeof url === 'string' && isWebUrl(url))
  const who = !report.conversation_id
    ? 'Anonymous sender'
    : line.sender_id && line.sender_id === report.reported_user_id
      ? 'Reported person'
      : 'Reporter'
  return (
    <li>
      <span className="hq-muted">{who} · {when(line.created_at)}</span>
      {line.content ? <div>{line.content}</div> : null}
      {line.audio_path ? <div className="hq-muted">Voice note: {line.audio_path}</div> : null}
      {files.map((url, i) => (
        <div key={url}><a href={url} target="_blank" rel="noreferrer noopener">Open attachment {i + 1}</a></div>
      ))}
      {!report.conversation_id ? (
        <div className="hq-muted">
          Device: {line.device_fingerprint || 'unknown'} · IP: {line.ip_address || 'unknown'}
        </div>
      ) : null}
    </li>
  )
}

export default async function Reports({ failed }: { failed: boolean }) {
  let open
  try {
    open = await getOpenReports()
  } catch (e: any) {
    return (
      <section>
        <h2>Reports to review</h2>
        <p className="hq-error">Could not load reports: {String(e?.message ?? e)}</p>
      </section>
    )
  }

  return (
    <section>
      <h2>Reports to review ({open.total})</h2>
      {failed ? <p className="hq-error">The report could not be marked as reviewed. Try again.</p> : null}
      {open.total > open.reports.length ? (
        <p className="hq-muted">Showing the {open.reports.length} oldest.</p>
      ) : null}
      {open.reports.length === 0 ? <p className="hq-muted">Nothing to review.</p> : null}
      {open.reports.map((report) => {
        const lines = Array.isArray(report.content) ? (report.content as Line[]) : []
        return (
          <div className="hq-card" key={report.id}>
            <div className="hq-report-head">
              <div>
                <h3 style={{ margin: 0 }}>{report.conversation_id ? 'Conversation' : 'Anonymous message'} #{report.id}</h3>
                <p className="hq-muted">Reported {when(report.created_at)} UTC by {report.reporter_id ?? 'a deleted account'}</p>
                {report.reported_user_id ? <p className="hq-muted">Reported account: {report.reported_user_id}</p> : null}
              </div>
              <form action={`${ADMIN_BASE}/reports`} method="post">
                <input type="hidden" name="id" value={report.id} />
                <button className="hq-btn" type="submit">Mark as reviewed</button>
              </form>
            </div>
            <ul className="hq-report-lines">
              {lines.map((line, i) => <ReportLine key={i} line={line} report={report} />)}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
