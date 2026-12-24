/** The currencies passes are sold in (backend: schemas/billing.py). */
export type Currency = 'usd' | 'mxn'

/**
 * Off: everyone sees and pays dollars. Turn it on only once the live Polar products and founding
 * discounts have peso amounts (docs/deploying.md, step 10): without them Polar refuses the checkout.
 */
export const PESOS_ON_SALE: boolean = false

/**
 * What to show and charge, from Cloudflare's trace page: plain text with a line like "loc=MX".
 * Cloudflare serves it on every site it hosts, so no other company learns who is visiting.
 * Anything else (another country, a self-hosted copy without the page) means dollars.
 */
export function currencyFromTrace(trace: string): Currency {
  return /^loc=MX$/m.test(trace) ? 'mxn' : 'usd'
}

/** The line under a price list. Tax is added on top only where buyers expect it. */
export const PRICE_NOTE: Record<Currency, string> = {
  usd: 'Prices are in US dollars, tax included; in the US, Canada and India, tax is added at checkout.',
  mxn: 'Prices are in Mexican pesos, tax included.',
}
