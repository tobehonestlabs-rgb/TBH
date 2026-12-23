'use client'

import Image from 'next/image'
import Link from 'next/link'
import { PLAY_APP_NAME, PLAY_DEVELOPER_NAME } from '@/lib/childSafety'

export default function LegalPage() {
  return (
    <main className="legal-scroll h-full overflow-y-auto bg-white text-gray-900 px-6 py-12 flex flex-col items-center">
      {/* Logo */}
      <div className="mb-12">
        <Link href="/">
          <Image
            src="/assets/TBH_Title_Logo.svg"
            alt="TBH Logo"
            width={100}
            height={40}
            className="cursor-pointer"
          />
        </Link>
      </div>

      <div className="w-full max-w-2xl space-y-10" style={{ fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif" }}>
        
        {/* --- TERMS OF SERVICE --- */}
        <section>
          <h1 className="text-4xl font-black tracking-tighter mb-8 italic">Terms of Service</h1>
          <p className="text-xs text-gray-400 mb-8 font-semibold uppercase tracking-widest">Last Updated: December 23, 2026</p>
          
          <div className="space-y-8 text-[15px] leading-relaxed text-gray-600">
            <p>
              Welcome to <span className="font-bold text-black">TBH</span>, listed on Google Play as “{PLAY_APP_NAME}” and developed by {PLAY_DEVELOPER_NAME}. By accessing our platform, you agree to the following terms. We’ve kept this short and clear because we know you have better things to do.
            </p>

            <div>
              <h2 className="font-bold text-black mb-3 text-sm uppercase">1. User Responsibility</h2>
              <p>
                TBH is a medium for receiving messages and other media from other anonymous users. You acknowledge that <span className="font-bold text-black text-gray-800">you are solely responsible</span> for your interactions and any content sent to you by acquaintances or third parties. We provide the platform; you manage your link and your inbox.
              </p>
            </div>

            <div>
              <h2 className="font-bold text-black mb-3 text-sm uppercase">2. Prohibited Conduct</h2>
              <p>
                You are strictly <span className="font-bold text-black">prohibited from using TBH to harass, bully, or threaten</span> any other user. We maintain a zero-tolerance policy for targeted abuse. We reserve the right to terminate access for any account violating these community standards.
              </p>
            </div>

            <div>
              <h2 className="font-bold text-black mb-3 text-sm uppercase">3. Sensitive & Sexual Content</h2>
              <p>
                TBH is built for respectful connection. Adult, sexually suggestive, or explicit content sent without consent is strictly prohibited. We reserve the right to immediately suspend or ban accounts that transmit prohibited or unsolicited explicit material.
              </p>
            </div>

            {/* --- CHILD SAFETY STANDARDS (CSAE / CSAM) --- */}
            <div id="child-safety" className="bg-red-50 border border-red-200 rounded-2xl p-6 space-y-3 text-red-950">
              <h2 className="font-bold text-black mb-1 text-sm uppercase tracking-wide">
                4. Child Safety & Zero Tolerance for CSAE / CSAM
              </h2>
              <p className="text-[14px] leading-relaxed text-red-900">
                TBH maintains a <span className="font-bold text-black">strict Zero-Tolerance Policy</span> regarding Child Sexual Abuse Material (CSAM) and Child Sexual Exploitation and Abuse (CSAE). Producing, soliciting, storing, or sharing CSAM, and grooming, sextorting, or sexually exploiting anyone under 18, are explicitly prohibited. We remove this content, permanently delete or block the account responsible, and report confirmed CSAM to the <span className="font-bold text-black">National Center for Missing & Exploited Children (NCMEC)</span> or the competent regional authority.
              </p>
              <p className="text-[13px] pt-1 font-semibold">
                Read our full, dedicated standards: <Link href="/safety" className="underline font-bold text-black hover:text-red-700">TBH Child Safety Standards →</Link>{' · '}<Link href="/safety/fr" lang="fr" className="underline font-bold text-black hover:text-red-700">Français →</Link>
              </p>
            </div>

            <div>
              <h2 className="font-bold text-black mb-3 text-sm uppercase">5. Account Control & Deletion</h2>
              <p>
                You are <span className="font-bold text-black">free to log out</span> of your account at any time. To request the complete and permanent deletion of your account and all associated messages and data, visit our <Link href="/account-deletion" className="font-bold text-black underline">Account Deletion page</Link> or email tobehonestlabs@gmail.com.
              </p>
            </div>
          </div>
        </section>

        <hr className="border-gray-100" />

        {/* --- PRIVACY POLICY --- */}
        <section id="privacy">
          <h1 className="text-4xl font-black tracking-tighter mb-8 italic">Privacy Policy</h1>
          
          <div className="space-y-8 text-[15px] leading-relaxed text-gray-600">
            <div>
              <h2 className="font-bold text-black mb-3 text-sm uppercase">Data We Collect</h2>
              <p>
                To create your account, we collect your <span className="font-bold text-black">Google profile information</span> (Email, Name, Profile Picture). Additionally, we automatically collect <span className="font-bold text-black">IP addresses and device information</span> (such as browser type and operating system) to ensure platform security, prevent abuse, and optimize performance.
              </p>
            </div>

            <div>
              <h2 className="font-bold text-black mb-3 text-sm uppercase">Our Data Promise</h2>
              <p>
                We <span className="font-bold text-black">do not sell your data</span>. Your information is used strictly to operate TBH, protect against fraudulent activity, and provide your unique sharing link.
              </p>
            </div>

            <div>
              <h2 className="font-bold text-black mb-3 text-sm uppercase">Cookies</h2>
              <p>
                We use secure cookies to keep you authenticated. These are mandatory for the application to function.
              </p>
            </div>

            <p className="text-xs text-gray-400 font-medium">
              Questions? Reach out: tobehonestlabs@gmail.com
            </p>
          </div>
        </section>

        {/* Action Button */}
        <div className="pt-12 pb-24">
          <Link href="/" className="inline-block text-sm font-black text-white bg-black px-10 py-4 rounded-2xl active:scale-95 transition-transform shadow-lg">
            BACK TO TBH
          </Link>
        </div>
      </div>
    </main>
  )
}