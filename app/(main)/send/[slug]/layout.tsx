import type { Metadata } from 'next'
import { headers } from 'next/headers'

export async function generateMetadata({
  params,
}: {
  params: { slug: string } | Promise<{ slug: string }>
}): Promise<Metadata> {
  const resolved = await Promise.resolve(params)
  const slug = resolved?.slug || 'anonyme'

  let lang: 'fr' | 'es' | 'id' | 'en' = 'en'
  try {
    const headerList = await headers()
    const acceptLang = headerList.get('accept-language')?.toLowerCase() || ''
    const has = (code: string) => acceptLang.startsWith(code) || acceptLang.includes(`,${code}`)
    if (has('fr')) lang = 'fr'
    else if (has('es')) lang = 'es'
    else if (has('id')) lang = 'id'
  } catch {}

  const PREVIEW = {
    fr: {
      title: `Envoie un message anonyme à @${slug} sur TBH`,
      description: `Écris un message anonyme à @${slug}. 100% anonyme, sans inscription requise.`,
    },
    es: {
      title: `Envía un mensaje anónimo a @${slug} en TBH`,
      description: `Escribe un mensaje anónimo a @${slug}. 100% anónimo, sin necesidad de registro.`,
    },
    id: {
      title: `Kirim pesan anonim ke @${slug} di TBH`,
      description: `Tulis pesan anonim untuk @${slug}. 100% anonim, tanpa perlu daftar.`,
    },
    en: {
      title: `Send an anonymous message to @${slug} on TBH`,
      description: `Send an anonymous message to @${slug}. 100% anonymous, no signup required.`,
    },
  } as const

  const { title, description } = PREVIEW[lang]
  const url = `https://tbht.link/send/${slug}`
  const iconUrl = 'https://tbht.link/icons/icon-512.png'

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url,
      siteName: 'TBH',
      images: [
        {
          url: iconUrl,
          width: 512,
          height: 512,
          alt: `TBH @${slug}`,
        },
      ],
      type: 'website',
    },
    twitter: {
      card: 'summary',
      title,
      description,
      images: [iconUrl],
    },
    // Safari's Smart App Banner: "Open" when TBH is installed, "Get" otherwise.
    itunes: {
      appId: '6845147401',
      appArgument: url,
    },
    other: {
      'snapchat:sticker': iconUrl,
      'snapchat:sticker:width': '512',
      'snapchat:sticker:height': '512',
    },
  }
}

export default function SendLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
