// No longer used: the dashboard no longer uses Google sign-in. Safe to delete this folder.
import { NextResponse } from 'next/server'

export function GET() {
  return new NextResponse('Not found', { status: 404 })
}
