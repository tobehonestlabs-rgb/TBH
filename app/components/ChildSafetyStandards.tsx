import Image from 'next/image'
import Link from 'next/link'
import { CHILD_SAFETY, CHILD_SAFETY_EMAIL, type ChildSafetyLocale } from '@/lib/childSafety'

const RESOURCES = [
  { name: 'NCMEC CyberTipline', url: 'https://report.cybertip.org' },
  { name: 'Internet Watch Foundation (IWF)', url: 'https://report.iwf.org.uk' },
  { name: 'INHOPE', url: 'https://www.inhope.org' },
]

const H2 = 'font-bold text-black mb-3 text-sm uppercase tracking-wide'

export default function ChildSafetyStandards({ locale }: { locale: ChildSafetyLocale }) {
  const c = CHILD_SAFETY[locale]
  const mailto = `mailto:${CHILD_SAFETY_EMAIL}?subject=${encodeURIComponent(c.reportEmailSubject)}`

  return (
    <main lang={locale} className="legal-scroll h-full overflow-y-auto bg-white text-gray-900 px-6 py-12 flex flex-col items-center">
      <div className="mb-8">
        <Link href="/">
          <Image src="/assets/TBH_Title_Logo.svg" alt="TBH" width={100} height={40} />
        </Link>
      </div>

      <nav aria-label="Language" className="mb-10 flex gap-2 text-sm font-bold">
        {([['en', '/safety', 'English'], ['fr', '/safety/fr', 'Français']] as const).map(([code, href, label]) => (
          <Link
            key={code}
            href={href}
            hrefLang={code}
            lang={code}
            aria-current={code === locale ? 'page' : undefined}
            className={`px-4 py-2 rounded-full ${code === locale ? 'bg-black text-white' : 'bg-gray-100 text-gray-700'}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      <div className="w-full max-w-2xl" style={{ fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif" }}>
        <h1 className="text-4xl font-black tracking-tighter mb-4 italic">{c.title}</h1>
        <p className="text-xs text-gray-500 mb-8 font-semibold">{c.updated}</p>

        <div className="space-y-8 text-[15px] leading-relaxed text-gray-600">
          <p>{c.intro}</p>

          <section id="zero-tolerance" className="bg-red-50 border border-red-200 rounded-2xl p-6 space-y-2 text-red-900">
            <h2 className="font-bold text-sm uppercase tracking-wide">{c.zeroToleranceTitle}</h2>
            <p className="font-semibold">{c.zeroTolerance}</p>
          </section>

          <section id="prohibited">
            <h2 className={H2}>{c.prohibitedTitle}</h2>
            <p className="mb-3">{c.prohibitedIntro}</p>
            <ul className="list-disc pl-5 space-y-2 text-gray-700">
              {c.prohibited.map(({ term, text }) => (
                <li key={term}>
                  <span className="font-bold text-black">{term}{locale === 'fr' ? ' :' : ':'}</span> {text}
                </li>
              ))}
            </ul>
          </section>

          <section id="report">
            <h2 className={H2}>{c.reportTitle}</h2>
            <p className="mb-4">{c.reportIntro}</p>
            <div className="space-y-4">
              <div className="bg-gray-50 border border-gray-100 rounded-xl p-4">
                <h3 className="font-bold text-black">{c.reportEmail.term}</h3>
                <p className="mt-1">
                  {c.reportEmail.text}{' '}
                  <a href={mailto} className="font-bold text-black underline break-words">{CHILD_SAFETY_EMAIL}</a>
                </p>
              </div>
              <div className="bg-gray-50 border border-gray-100 rounded-xl p-4">
                <h3 className="font-bold text-black">{c.reportInApp.term}</h3>
                <p className="mt-1">{c.reportInApp.text}</p>
              </div>
            </div>
            <p className="mt-4 font-semibold text-gray-800">{c.reportNoForward}</p>
          </section>

          <section id="moderation">
            <h2 className={H2}>{c.moderationTitle}</h2>
            <ul className="list-disc pl-5 space-y-2 text-gray-700">
              {c.moderation.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </section>

          <section id="enforcement">
            <h2 className={H2}>{c.enforcementTitle}</h2>
            <p className="mb-3">{c.enforcementIntro}</p>
            <ul className="list-disc pl-5 space-y-2 text-gray-700">
              {c.enforcement.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </section>

          <section id="contact">
            <h2 className={H2}>{c.contactTitle}</h2>
            <p>
              {c.contact}{' '}
              <a href={`mailto:${CHILD_SAFETY_EMAIL}`} className="font-bold text-black underline break-words">{CHILD_SAFETY_EMAIL}</a>
            </p>
          </section>

          <section id="resources">
            <h2 className={H2}>{c.resourcesTitle}</h2>
            <p className="mb-3">{c.resourcesIntro}</p>
            <ul className="list-disc pl-5 space-y-2">
              {RESOURCES.map(({ name, url }) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noopener noreferrer" className="font-bold text-black underline">{name}</a>
                </li>
              ))}
            </ul>
          </section>

          <p>
            <Link href="/legal" className="font-bold text-black underline">{c.terms}</Link>
          </p>
        </div>

        <div className="pt-10 pb-24">
          <Link href="/" className="inline-block text-sm font-black text-white bg-black px-10 py-4 rounded-2xl active:scale-95 transition-transform shadow-lg">
            {c.back}
          </Link>
        </div>
      </div>
    </main>
  )
}
