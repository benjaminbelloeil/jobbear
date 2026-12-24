import { useQuery } from '@tanstack/react-query'

import { currencyFromTrace, PESOS_ON_SALE, type Currency } from '../lib/currency'
import { isDemo } from '../mode'

/**
 * Pesos for visitors in Mexico, dollars for everyone else and until the answer is in.
 * The checkout is opened in this same currency, so the price shown is the price charged.
 */
export function useCurrency(): Currency {
  const { data } = useQuery({
    queryKey: ['currency'],
    queryFn: async ({ signal }) => {
      const response = await fetch(new URL('/cdn-cgi/trace', window.location.origin), { signal })
      return currencyFromTrace(await response.text())
    },
    enabled: PESOS_ON_SALE && !isDemo(), // the demo's sample purchases are in dollars
    staleTime: Infinity,
    retry: false,
  })
  return data ?? 'usd'
}
