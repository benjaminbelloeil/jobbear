/**
 * The facts in the privacy policy and terms that the code can't know: who runs jobbear.org
 * and what they decided. A null shows as a highlighted blank on the page.
 *
 * In force since December 22, 2026. To change something important: update the text and both
 * dates, and email everyone with an account `noticeDays` before it applies. Setting `draft`
 * to true brings back the "Draft" notice.
 *
 * The pages promise that customers' email only goes through paid AI plans. The API enforces
 * that: it refuses to open sign-up on Gemini without GEMINI_PAID_PLAN (production_checks.py).
 */
export const LEGAL: {
  draft: boolean
  updated: string
  updatedEs: string
  operator: string | null
  address: string | null
  country: string | null
  phone: string | null
  contact: string
  googleAiTerms: string
  anthropicTerms: string
  refundDays: number
  noticeDays: number
} = {
  draft: false,
  updated: 'December 22, 2026',
  updatedEs: '22 de diciembre de 2026',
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
  anthropicTerms: 'https://www.anthropic.com/legal/commercial-terms',
  /** Days after a charge in which a refund can be asked for (Terms, "Refunds"). */
  refundDays: 14,
  /** Proposed: how long before an important change people hear about it. */
  noticeDays: 14,
}
