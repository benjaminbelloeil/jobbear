import { fitHeadline } from './reportImage'

// Every letter is half as wide as the font is tall, close to the real headline font.
const measure = (text: string, size: number) => text.length * size * 0.5

describe('fitHeadline', () => {
  it('keeps a short headline at full size', () => {
    expect(fitHeadline('No channel is a clear winner yet.', 1056, measure).size).toBe(72)
  })

  it('shrinks the longest headline to two lines, so it never reaches the chart', () => {
    const text = 'I hear back more from company sites than from job boards and referrals.'
    const { size, lines } = fitHeadline(text, 1056, measure)
    expect(lines).toHaveLength(2)
    expect(size).toBeLessThan(72)
    expect(lines.join(' ')).toBe(text)
  })
})
