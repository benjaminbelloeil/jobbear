/*
 * What to call someone: the name they gave, or a first name found in their email address.
 * An address often has none (jobs@..., xk42@...), and greeting someone by a wrong name is
 * worse than by no name, so it answers null unless it recognises one.
 */

// Common first names in English, Spanish, French, German, Italian and Portuguese, plus some
// from further afield. Only used to find a name inside an address like "benjaminsmith03".
// prettier-ignore
const NAMES = new Set(`
aaron abigail adam adrian adriana ahmed aisha alan albert alberto alejandra alejandro alex alexander
alexandra alexis alfredo ali alice alicia alison amanda amelia amir amy ana andre andrea andreas
andres andrew angel angela anita anna anne anthony antoine antonio anya ariana arjun arthur arturo
ashley astrid audrey aurora barbara beatriz ben benjamin benoit bernardo bianca brandon brenda brian
bruno bryan camila camille carla carlos carmen carolina caroline catherine cecilia charles charlie
charlotte chloe chris christian christina christine christopher claire clara claudia connor
cristian cristina daniel daniela danielle david deborah dennis diana diego dmitri dominic dylan
eduardo edward elena eleanor elias elisa elizabeth ella emilia emiliano emilio emily emma eric erik
erika esteban ethan eva evelyn fabian fatima felipe felix fernanda fernando florian frances
francesca francesco francisco francois frank frederic gabriel gabriela gael george gerardo giulia
gonzalo grace guillaume guillermo gustavo hannah harry hassan hector helena henry hugo ibrahim
ignacio ines irene isaac isabel isabella ivan jack jacob james jamie jan jane jason javier jean
jeffrey jennifer jeremy jessica joan joaquin joel john jonathan jordan jorge jose joseph joshua juan
julia julian juliana julie julien justin karen karina karl kate katherine kevin khalid kim kyle
laura lauren lea leo leon leonardo leticia liam lina linda lisa logan lorena lorenzo louis louise
lucas lucia luis luisa lukas luke madison manuel marc marcel marco marcos margaret maria mariana marie
marina mario mark marta martin martina mary mateo matthew matthias mauricio max maxime megan melissa
mia michael michelle miguel mohamed mohammed monica nadia natalia natalie nathan nicholas nicolas
nicole nina noah noemi nora olga oliver olivia omar oscar pablo pamela paola patricia patrick paul
paula pedro peter philip philippe pierre priya rachel rafael raj ramon raul rebecca renata ricardo
richard robert roberto rodrigo roger romain rosa ryan sam samantha samuel sandra santiago sara sarah
scott sean sebastian sergio simon sofia sonia sophia sophie stefan stephanie stephen steven susan
sylvia tatiana teresa theo thomas tim timothy tom tomas valentina valeria vanessa veronica victor
victoria vincent virginia william xavier ximena yasmin yusuf zoe
`.trim().split(/\s+/))

/** Shorter names are too often just the start of another word ("alibaba", "maxwell"). */
const MIN_PREFIX = 5

const capitalize = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

function fromEmail(email: string): string | null {
  // "jane.doe+jobs@..." → ["jane", "doe"]: what follows a + is a label, never a name.
  const local = (email.split('@')[0] ?? '').split('+')[0] ?? ''
  const parts = local
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
  const whole = parts.find((part) => NAMES.has(part))
  if (whole) return capitalize(whole)
  // "benjaminsmith": the longest known name the address starts with.
  const joined = parts[0] ?? ''
  for (let end = joined.length - 1; end >= MIN_PREFIX; end--) {
    if (NAMES.has(joined.slice(0, end))) return capitalize(joined.slice(0, end))
  }
  return null
}

export function firstNameOf(account: { name: string | null; email: string }): string | null {
  const given = account.name?.trim().split(/\s+/)[0]
  return given || fromEmail(account.email)
}
