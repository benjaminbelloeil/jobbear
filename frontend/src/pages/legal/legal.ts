/**
 * The facts in the privacy policy and terms that the code can't know: who runs jobbear.org
 * and what they decided. A null shows as a highlighted blank on the page.
 *
 * In force since December 22, 2026. To change something important: update the text and that
 * page's date, and email everyone with an account `noticeDays` before it applies. Setting `draft`
 * to true brings back the "Draft" notice.
 *
 * The pages promise that customers' email only goes through paid AI plans. The API enforces
 * that: it refuses to open sign-up on Gemini without GEMINI_PAID_PLAN (production_checks.py).
 */
export const LEGAL: {
  draft: boolean
  privacyUpdated: { en: string; es: string }
  termsUpdated: { en: string; es: string }
  operator: string | null
  address: string | null
  country: string | null
  phone: string | null
  contact: string
  googleAiTerms: string
  googleUserData: string
  anthropicTerms: string
  refundDays: number
  noticeDays: number
  aiReadsWholeEmail: boolean
  aiReadsWholeEmailFrom: { en: string; es: string } | null
} = {
  draft: false,
  privacyUpdated: { en: 'December 30, 2026', es: '30 de diciembre de 2026' },
  termsUpdated: { en: 'December 29, 2026', es: '29 de diciembre de 2026' },
  /** Full legal name of the person or company behind jobbear.org. */
  operator: 'Benjamin Raymond Belloeil',
  /** Postal address. Many countries require one on a site that sells something. */
  address:
    '477 Fuentes del Valle, Fuentes del Valle Sector 7, 66224 San Pedro Garza García, Nuevo León, Mexico',
  /** Country whose law applies: where the operator lives or is registered. */
  country: 'Mexico',
  /** Mexican law asks for one before a purchase (LFPC, article 76 Bis III). */
  phone: '+52 81 2640 9231',
  contact: 'support@jobbear.org',
  googleAiTerms: 'https://ai.google.dev/gemini-api/terms',
  /** Google requires a statement that JobBear follows this, for sending from Gmail. */
  googleUserData: 'https://developers.google.com/terms/api-services-user-data-policy',
  anthropicTerms: 'https://www.anthropic.com/legal/commercial-terms',
  /** Days after a charge in which a refund can be asked for (Terms, "Refunds"). */
  refundDays: 14,
  /** Proposed: how long before an important change people hear about it. */
  noticeDays: 14,
  /**
   * What the AI reads: the first 500 characters (false) or the whole email (true). Must match
   * AI_READS_FULL_EMAIL on the server. To change it: set the date below, publish, email
   * everyone, wait `noticeDays`; then set this to true, the date to null, and turn it on.
   */
  aiReadsWholeEmail: true,
  /** The day the whole email starts being read, once announced: { en: 'January 10, 2027', es: '10 de enero de 2027' }. */
  aiReadsWholeEmailFrom: null,
}

/** How much of an email the AI gets, as the legal pages and Settings say it. */
export const aiReads = () =>
  LEGAL.aiReadsWholeEmail
    ? { en: 'the subject and the text of each email', es: 'el asunto y el texto de cada correo' }
    : {
        en: 'the subject and first 500 characters of each email',
        es: 'el asunto y los primeros 500 caracteres de cada correo',
      }
