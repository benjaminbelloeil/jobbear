import { firstNameOf } from './firstName'

const fromEmail = (email: string) => firstNameOf({ name: null, email })

describe('firstNameOf', () => {
  it('prefers the name the user gave, first word only', () => {
    expect(firstNameOf({ name: ' Zoë van Dam ', email: 'maria@x.example' })).toBe('Zoë')
    expect(firstNameOf({ name: '  ', email: 'maria@x.example' })).toBe('Maria')
  })

  it.each([
    ['benjaminsmith03@x.example', 'Benjamin'],
    ['jane.doe+jobs@x.example', 'Jane'],
    ['d.sofia_lopez@x.example', 'Sofia'],
    // The longest match wins: not "Maria" or "Alexa".
    ['marianagomez@x.example', 'Mariana'],
  ])('finds the name in %s', (email, name) => {
    expect(fromEmail(email)).toBe(name)
  })

  it.each(['jobs@x.example', 'xk42@x.example', 'alibaba@x.example', '1234@x.example', ''])(
    'says nothing rather than guess for "%s"',
    (email) => expect(fromEmail(email)).toBeNull(),
  )
})
