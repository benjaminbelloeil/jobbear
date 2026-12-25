import { postingBlocks } from './postingBlocks'

const shape = (text: string) =>
  postingBlocks(text).map((block) =>
    block.kind === 'list' ? ['list', ...block.items] : [block.kind, block.text],
  )

describe('postingBlocks', () => {
  it('reads headings, bullets and paragraphs, with or without blank lines between bullets', () => {
    expect(
      shape(
        'We build payments.\n\nWhat you’ll do\n\n - Build APIs\n\n - Write tests\n\nOur stack:\n• Python\n•\nPostgres',
      ),
    ).toEqual([
      ['paragraph', 'We build payments.'],
      ['heading', 'What you’ll do'],
      ['list', 'Build APIs', 'Write tests'],
      ['heading', 'Our stack'],
      ['list', 'Python', 'Postgres'],
    ])
  })

  it('finds the list in text that lost its bullets', () => {
    // A copied LinkedIn page: one line per item, no blank lines.
    expect(shape('Responsibilities\nBuild APIs\nWrite tests\nRequirements\nPython\nSQL')).toEqual([
      ['heading', 'Responsibilities'],
      ['list', 'Build APIs', 'Write tests'],
      ['heading', 'Requirements'],
      ['list', 'Python', 'SQL'],
    ])
    // Greenhouse, as saved before bullets were kept: a blank line between items.
    expect(
      shape(
        'You may be a good fit if you have:\n\n4+ years in sales\n\nA curious mind\n\nAbout us\n\nWe sell.\n\nWe ship.',
      ),
    ).toEqual([
      ['heading', 'You may be a good fit if you have'],
      ['list', '4+ years in sales', 'A curious mind'],
      ['heading', 'About us'],
      ['paragraph', 'We sell.'],
      ['paragraph', 'We ship.'],
    ])
  })

  it('keeps a short item in its list when the bullets were lost', () => {
    expect(
      shape(
        'What you’ll do\n\nBuild features end to end, from the model to the screen.\n\nAdd live editing to our content editor\n\nWatch over the service.\n\nOur tech\n\nWe like boring tools.',
      ),
    ).toEqual([
      ['heading', 'What you’ll do'],
      [
        'list',
        'Build features end to end, from the model to the screen.',
        'Add live editing to our content editor',
        'Watch over the service.',
      ],
      ['heading', 'Our tech'],
      ['paragraph', 'We like boring tools.'],
    ])
  })

  it('does not take facts, sentences or the last line for headings', () => {
    expect(shape('Location: Zürich\n\nWe are hiring.\n\nApply today')).toEqual([
      ['paragraph', 'Location: Zürich'],
      ['paragraph', 'We are hiring.'],
      ['paragraph', 'Apply today'],
    ])
  })

  it('joins a sentence that was cut across lines', () => {
    expect(
      shape('We build tools that people\nuse every day.\n- Write code\nand review it'),
    ).toEqual([
      ['paragraph', 'We build tools that people use every day.'],
      ['list', 'Write code and review it'],
    ])
  })

  it('never loses a word', () => {
    const text =
      'Who we are\n\nAbout Acme\n\nAcme makes things.\nBENEFITS\n* Lunch\n* 25 days off\n\nZürich\n\nHybrid\n\nFull-time\n\nEqual opportunity employer.'
    const words = (value: string) => value.match(/[\p{L}\p{N}]+/gu)
    expect(
      words(
        shape(text)
          .map((block) => block.slice(1).join(' '))
          .join(' '),
      ),
    ).toEqual(words(text))
  })
})
