import { rememberSignupSource, signupSource } from './signupSource'

describe('signupSource', () => {
  beforeEach(() => sessionStorage.clear())

  it.each([
    ['?from=reddit', 'reddit'],
    ['?from=%20LinkedIn%20', 'linkedin'],
    ['?ref=producthunt', 'producthunt'],
    ['?utm_source=news&utm_medium=email', 'news'],
    ['?utm_source=news&from=dm', 'dm'],
    ['?from=&ref=hn', 'hn'],
  ])('reads %s', (search, tag) => {
    rememberSignupSource(search)
    expect(signupSource()).toBe(tag)
  })

  it.each(['', '?new', '?from=', '?from=a%20b', '?from=%3Cscript%3E', `?from=${'x'.repeat(41)}`])(
    'keeps nothing for "%s"',
    (search) => {
      rememberSignupSource(search)
      expect(signupSource()).toBeUndefined()
    },
  )

  it('survives moving to a page without a tag', () => {
    rememberSignupSource('?from=uni')
    rememberSignupSource('?new')
    expect(signupSource()).toBe('uni')
  })

  it('never throws when storage is blocked', () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    rememberSignupSource('?from=uni')
    expect(signupSource()).toBeUndefined()
    vi.restoreAllMocks()
  })
})
