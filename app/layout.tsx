import { Outfit } from 'next/font/google'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import { Analytics } from "@vercel/analytics/next"
import NotificationInitializer from './NotificationInitializer';

const outfit = Outfit({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-outfit',
})
export const metadata: Metadata = {
  title: 'TBH - Receive Anonymous Messages, Voices & Photos',
  description: 'TBH lets you receive anonymous messages, voices, and photos from peers with intuitive hints about the sender. Join over 100M users.',
  keywords: 'anonymous messages, social app, TBH, anonymous feedback',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'TBH',
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/apple-icon-180.png', sizes: '180x180', type: 'image/png' },
    ],
  },
}

export const viewport: Viewport = {
  themeColor: '#0D0D0D',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <head>
        {/* iOS standalone PWA */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="mobile-web-app-capable" content="yes" />
        {/* Outfit is self-hosted by next/font above, so no Google Fonts request here */}
        {/* Open the Supabase connection early: the send page reads the recipient from it */}
        {process.env.NEXT_PUBLIC_SUPABASE_URL && (
          <link rel="preconnect" href={process.env.NEXT_PUBLIC_SUPABASE_URL.trim()} crossOrigin="anonymous" />
        )}
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-icon-180.png" />
        {/* Snapchat sticker metadata */}
        <meta property="snapchat:sticker" content="https://tbht.link/icons/icon-512.png" />
      </head>
      <body className={`${outfit.variable} ${outfit.className} font-sans`}>
        {children}
        <NotificationInitializer /> 
        <Analytics />
      </body>
    </html>
  )
}
