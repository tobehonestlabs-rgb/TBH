import type { Metadata } from 'next'
import ChildSafetyStandards from '@/app/components/ChildSafetyStandards'
import { CHILD_SAFETY } from '@/lib/childSafety'

export const metadata: Metadata = {
  title: CHILD_SAFETY.fr.metaTitle,
  description: CHILD_SAFETY.fr.metaDescription,
  alternates: {
    canonical: 'https://tbht.link/safety/fr',
    languages: { en: 'https://tbht.link/safety', fr: 'https://tbht.link/safety/fr' },
  },
}

export default function SafetyPageFr() {
  return <ChildSafetyStandards locale="fr" />
}
