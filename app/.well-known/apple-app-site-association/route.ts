// Lets iOS open https://tbht.link/send/<slug> links in the TBH app (universal links).
// appID = <Apple Team ID>.<bundle ID>. The App Store build uses com.tbhonest.app.H8S283P799;
// com.tbhonest.app is kept for builds signed with the plain identifier.
const TEAM_ID = 'H8S283P799'
const APP_IDS = [`${TEAM_ID}.com.tbhonest.app.${TEAM_ID}`, `${TEAM_ID}.com.tbhonest.app`]

export const dynamic = 'force-static'

export function GET() {
  const body = {
    applinks: {
      details: [
        {
          appIDs: APP_IDS,
          components: [{ '/': '/send/*', comment: 'Send an anonymous message to a profile' }],
        },
      ],
    },
    webcredentials: { apps: APP_IDS },
  }
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
  })
}
