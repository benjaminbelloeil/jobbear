import { currencyFromTrace } from './currency'
import { PASS_PRICES } from './passes'

describe('currencyFromTrace', () => {
  it('shows pesos in Mexico and dollars everywhere else', () => {
    expect(currencyFromTrace('ip=203.0.113.9\nloc=MX\ntls=TLSv1.3')).toBe('mxn')
    expect(currencyFromTrace('ip=203.0.113.9\nloc=US\ntls=TLSv1.3')).toBe('usd')
    // A self-hosted copy answers with the app's own page.
    expect(currencyFromTrace('<!doctype html><p>loc=MX</p>')).toBe('usd')
  })

  it('has a price for each pass in each currency', () => {
    expect(PASS_PRICES.mxn.pass_30).toEqual({ listed: 'MX$199', founding: 'MX$149' })
    expect(PASS_PRICES.usd.pass_90).toEqual({ listed: '$29', founding: '$19' })
  })
})
