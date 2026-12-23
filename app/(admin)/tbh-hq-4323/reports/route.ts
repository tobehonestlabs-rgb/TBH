import { NextResponse, type NextRequest } from 'next/server'
import { ADMIN_BASE, getAdminSession } from '@/lib/adminAuth'
import { markReportReviewed } from '@/lib/adminReports'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  // No session: the page shows the login form.
  if (!getAdminSession()) return NextResponse.redirect(new URL(ADMIN_BASE, request.url), 303)

  const form = await request.formData()
  const id = Number(form.get('id'))
  try {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('invalid report id')
    await markReportReviewed(id)
  } catch (e) {
    console.error('[admin-reports] mark reviewed failed:', e)
    return NextResponse.redirect(new URL(`${ADMIN_BASE}?report=failed`, request.url), 303)
  }
  return NextResponse.redirect(new URL(ADMIN_BASE, request.url), 303)
}
