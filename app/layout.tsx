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
  metadataBase: new URL('https://tbht.link'),
  title: 'TBH - Receive Anonymous Messages & Photos',
  description: 'TBH lets you receive anonymous messages and photos from peers with intuitive hints about the sender. Join over 100M users.',
  keywords: 'anonymous messages, social app, TBH, anonymous feedback',
  manifest: '/manifest.json',
  openGraph: {
    title: 'TBH - Receive Anonymous Messages & Photos',
    description: 'Share your anonymous link, receive honest messages and turn a reply into a real conversation.',
    url: 'https://tbht.link',
    siteName: 'TBH',
    // ?v=2 makes WhatsApp, Instagram etc. fetch the new logo instead of their cached copy.
    images: [{ url: '/og-image.png?v=2', width: 1200, height: 630, alt: 'TBH' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'TBH - Receive Anonymous Messages & Photos',
    images: ['/og-image.png?v=2'],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'TBH',
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: '/icons/icon-192.png?v=2', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png?v=2', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/apple-icon-180.png?v=2', sizes: '180x180', type: 'image/png' },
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
        {/* Google Fonts: Outfit */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@100..900&display=swap" rel="stylesheet" />
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-icon-180.png?v=2" />
        {/* Snapchat Creative Kit SDK & Sticker Metadata */}
        <meta property="snapchat:sticker" content="https://tbht.link/icons/icon-512.png?v=2" />
        <script src="https://sdk.snapkit.com/js/v1/create.js" async></script>
      </head>
      <body className={`${outfit.variable} ${outfit.className} font-sans`}>
        {children}
        <NotificationInitializer /> 
        <Analytics />
      </body>
    </html>
  )
}
