import { normalizeFilters, queryKeys } from './queryKeys'

describe('queryKeys', () => {
  it('gives the same key for the same filters, however they are written', () => {
    expect(queryKeys.applications.list({ status: ['OA', 'APPLIED'], page: undefined })).toEqual(
      queryKeys.applications.list({ status: ['APPLIED', 'OA'] }),
    )
  })

  it('drops unset values and empty status lists', () => {
    expect(normalizeFilters({ status: [], company_id: undefined, page: 2 })).toEqual({ page: 2 })
    expect(normalizeFilters({ needs_you: false })).toEqual({})
    expect(normalizeFilters({ needs_you: true })).toEqual({ needs_you: true })
  })

  it('nests details under "applications" so one invalidation covers them', () => {
    expect(queryKeys.applications.events(7).slice(0, 3)).toEqual(queryKeys.applications.detail(7))
    expect(queryKeys.applications.detail(7)[0]).toBe(queryKeys.applications.all[0])
  })
})
