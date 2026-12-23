// Public child safety standards, declared in the Google Play Console.
// Google checks that this page names the app and the developer exactly as they
// appear on the Play Store listing: update both here if the listing changes.
export const PLAY_APP_NAME = 'TBH:Anonymous chat with friend'
export const PLAY_DEVELOPER_NAME = 'TBH Labs'
export const CHILD_SAFETY_EMAIL = 'tobehonestlabs@gmail.com'

export type ChildSafetyLocale = 'en' | 'fr'

type Item = { term: string; text: string }

export type ChildSafetyContent = {
  metaTitle: string
  metaDescription: string
  title: string
  updated: string
  intro: string
  zeroToleranceTitle: string
  zeroTolerance: string
  prohibitedTitle: string
  prohibitedIntro: string
  prohibited: Item[]
  reportTitle: string
  reportIntro: string
  reportInApp: Item
  reportEmail: Item
  reportEmailSubject: string
  reportNoForward: string
  moderationTitle: string
  moderation: string[]
  enforcementTitle: string
  enforcementIntro: string
  enforcement: string[]
  contactTitle: string
  contact: string
  resourcesTitle: string
  resourcesIntro: string
  terms: string
  back: string
}

export const CHILD_SAFETY: Record<ChildSafetyLocale, ChildSafetyContent> = {
  en: {
    metaTitle: 'Child Safety Standards (CSAE) | TBH',
    metaDescription: `Child safety standards of ${PLAY_APP_NAME}, by ${PLAY_DEVELOPER_NAME}. Child sexual abuse and exploitation (CSAE) is strictly prohibited.`,
    title: 'Child Safety Standards',
    updated: 'Policy against child sexual abuse and exploitation (CSAE) • Last updated: December 23, 2026',
    intro: `These standards apply to the TBH app, listed on Google Play as “${PLAY_APP_NAME}” and developed by ${PLAY_DEVELOPER_NAME}, and to the TBH website. They apply to every user, whether they have an account or send a message anonymously.`,
    zeroToleranceTitle: 'Zero tolerance',
    zeroTolerance: `TBH explicitly prohibits child sexual abuse and exploitation (CSAE) and child sexual abuse material (CSAM) in any form. A child is anyone under 18. Being anonymous to other users does not exempt anyone from these rules.`,
    prohibitedTitle: '1. What is prohibited',
    prohibitedIntro: 'It is strictly prohibited to use TBH to:',
    prohibited: [
      { term: 'Share or seek CSAM', text: 'create, send, request, store or link to any photo, video, voice message, drawing, text or AI-generated content that sexualizes a child or shows child sexual abuse.' },
      { term: 'Groom a child', text: 'build a relationship with a child, online or in person, for sexual purposes.' },
      { term: 'Solicit a child', text: 'ask a child for sexual messages, images, acts or meetings, or send sexual content to a child.' },
      { term: 'Sextort a child', text: 'threaten or blackmail a child using real or alleged intimate images or information.' },
      { term: 'Traffic or exploit a child', text: 'advertise, arrange or take part in the sexual exploitation of a child.' },
      { term: 'Promote abuse', text: 'encourage, normalize or glorify the sexual abuse of children, or sexualize a child in any way.' },
    ],
    reportTitle: '2. How to report',
    reportIntro: 'If you see anything on TBH that puts a child at risk, report it straight away. If a child is in immediate danger, contact your local emergency services first.',
    reportInApp: { term: 'In the app', text: 'Open a message you received and use the report option. For anything involving a child, always email us as well so that we can act as quickly as possible.' },
    reportEmail: { term: 'By email (priority channel)', text: 'Write to us with the username or link concerned and a description of what happened. You do not need an account:' },
    reportEmailSubject: 'URGENT: Child Safety Report',
    reportNoForward: 'Never forward or attach sexual images of a child, even to report them. Describe where the content is and we will find it.',
    moderationTitle: '3. How we handle reports',
    moderation: [
      'Child safety reports are reviewed by a person and take priority over all other reports.',
      'We may review the reported content, the related conversation and the technical data linked to the sender in order to identify the account responsible.',
    ],
    enforcementTitle: '4. What happens after a violation',
    enforcementIntro: 'When we become aware of CSAE or CSAM on TBH:',
    enforcement: [
      'We remove the content from TBH.',
      'We permanently delete or block the account responsible, without prior warning.',
      'We report confirmed CSAM to the National Center for Missing & Exploited Children (NCMEC) or to the competent regional authority.',
      'We preserve the information required by law and cooperate with law enforcement.',
    ],
    contactTitle: '5. Child safety contact',
    contact: `The ${PLAY_DEVELOPER_NAME} child safety contact answers questions from users, parents, authorities and Google Play about these standards and how we apply them:`,
    resourcesTitle: '6. Other places to report',
    resourcesIntro: 'You can also report child sexual abuse material directly to these organizations:',
    terms: 'Read the TBH Terms of Service',
    back: 'BACK TO TBH',
  },
  fr: {
    metaTitle: 'Normes de sécurité des enfants (CSAE) | TBH',
    metaDescription: `Normes de sécurité des enfants de ${PLAY_APP_NAME}, par ${PLAY_DEVELOPER_NAME}. Les abus sexuels sur des enfants et l’exploitation sexuelle d’enfants (CSAE) sont strictement interdits.`,
    title: 'Normes de sécurité des enfants',
    updated: 'Politique contre les abus sexuels sur des enfants et l’exploitation sexuelle d’enfants (CSAE) • Dernière mise à jour : 23 décembre 2026',
    intro: `Ces normes s’appliquent à l’application TBH, présente sur Google Play sous le nom « ${PLAY_APP_NAME} » et développée par ${PLAY_DEVELOPER_NAME}, ainsi qu’au site web TBH. Elles concernent tous les utilisateurs, qu’ils aient un compte ou qu’ils envoient un message anonymement.`,
    zeroToleranceTitle: 'Tolérance zéro',
    zeroTolerance: `TBH interdit explicitement les abus sexuels sur des enfants et l’exploitation sexuelle d’enfants (CSAE), ainsi que tout contenu d’abus sexuels sur des enfants (CSAM), sous toutes leurs formes. Un enfant est une personne de moins de 18 ans. Être anonyme auprès des autres utilisateurs ne dispense personne de respecter ces règles.`,
    prohibitedTitle: '1. Ce qui est interdit',
    prohibitedIntro: 'Il est strictement interdit d’utiliser TBH pour :',
    prohibited: [
      { term: 'Partager ou rechercher du CSAM', text: 'créer, envoyer, demander, conserver ou relayer par un lien toute photo, vidéo, note vocale, tout dessin, texte ou contenu généré par IA qui sexualise un enfant ou montre des abus sexuels sur un enfant.' },
      { term: 'Manipuler un enfant (grooming)', text: 'établir une relation avec un enfant, en ligne ou en personne, à des fins sexuelles.' },
      { term: 'Solliciter un enfant', text: 'demander à un enfant des messages, des images, des actes ou des rencontres à caractère sexuel, ou lui envoyer du contenu sexuel.' },
      { term: 'Faire du chantage à un enfant (sextorsion)', text: 'menacer ou faire chanter un enfant avec des images ou des informations intimes, réelles ou prétendues.' },
      { term: 'Exploiter un enfant ou participer à la traite', text: 'proposer, organiser ou prendre part à l’exploitation sexuelle d’un enfant.' },
      { term: 'Promouvoir les abus', text: 'encourager, banaliser ou glorifier les abus sexuels sur des enfants, ou sexualiser un enfant de quelque façon que ce soit.' },
    ],
    reportTitle: '2. Comment signaler',
    reportIntro: 'Si tu vois sur TBH quelque chose qui met un enfant en danger, signale-le tout de suite. Si un enfant est en danger immédiat, contacte d’abord les services d’urgence de ton pays.',
    reportInApp: { term: 'Dans l’application', text: 'Ouvre un message que tu as reçu et utilise l’option de signalement. Pour tout ce qui concerne un enfant, écris-nous aussi toujours par e-mail afin que nous puissions agir au plus vite.' },
    reportEmail: { term: 'Par e-mail (canal prioritaire)', text: 'Écris-nous en indiquant le nom d’utilisateur ou le lien concerné et ce qui s’est passé. Tu n’as pas besoin d’avoir un compte :' },
    reportEmailSubject: 'URGENT : signalement sécurité des enfants',
    reportNoForward: 'Ne transfère et ne joins jamais d’images sexuelles d’un enfant, même pour les signaler. Indique où se trouve le contenu et nous le retrouverons.',
    moderationTitle: '3. Comment nous traitons les signalements',
    moderation: [
      'Les signalements liés à la sécurité des enfants sont examinés par une personne et passent avant tous les autres.',
      'Nous pouvons examiner le contenu signalé, la conversation concernée et les données techniques liées à l’expéditeur afin d’identifier le compte responsable.',
    ],
    enforcementTitle: '4. Ce qui se passe après une infraction',
    enforcementIntro: 'Lorsque nous avons connaissance de CSAE ou de CSAM sur TBH :',
    enforcement: [
      'Nous retirons le contenu de TBH.',
      'Nous supprimons ou bloquons définitivement le compte responsable, sans avertissement préalable.',
      'Nous signalons le CSAM confirmé au National Center for Missing & Exploited Children (NCMEC) ou à l’autorité régionale compétente.',
      'Nous conservons les informations exigées par la loi et coopérons avec les forces de l’ordre.',
    ],
    contactTitle: '5. Contact pour la sécurité des enfants',
    contact: `La personne-ressource de ${PLAY_DEVELOPER_NAME} pour la sécurité des enfants répond aux questions des utilisateurs, des parents, des autorités et de Google Play sur ces normes et leur application :`,
    resourcesTitle: '6. Autres organismes de signalement',
    resourcesIntro: 'Tu peux aussi signaler des contenus d’abus sexuels sur des enfants directement à ces organismes :',
    terms: 'Lire les conditions d’utilisation de TBH (en anglais)',
    back: 'RETOUR À TBH',
  },
}
