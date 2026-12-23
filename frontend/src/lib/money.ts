/** Cents (or the currency's smallest unit) as the payment provider charged them. */
export function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount / 100)
  } catch {
    return `${(amount / 100).toFixed(2)} ${currency.toUpperCase()}`
  }
}

/**
 * Where Polar adds tax on top of the listed price. Everywhere else the price already includes it
 * (Polar's "location based" tax setting; the email says the same in renewal_email.py).
 */
export const TAX_ADDED_IN = 'the US, Canada and India'
