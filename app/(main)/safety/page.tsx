import type { Metadata } from 'next'
import ChildSafetyStandards from '@/app/components/ChildSafetyStandards'
import { CHILD_SAFETY } from '@/lib/childSafety'

export const metadata: Metadata = {
  title: CHILD_SAFETY.en.metaTitle,
  description: CHILD_SAFETY.en.metaDescription,
  alternates: {
    canonical: 'https://tbht.link/safety',
    languages: { en: 'https://tbht.link/safety', fr: 'https://tbht.link/safety/fr' },
  },
}

export default function SafetyPage() {
  return <ChildSafetyStandards locale="en" />
}
