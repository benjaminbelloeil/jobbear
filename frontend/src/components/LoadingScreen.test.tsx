import { act, render } from '@testing-library/react'
import { useState } from 'react'

import LoadingScreen, { RouteLoading } from './LoadingScreen'

/** Mounts the screen next to a fallback we can switch on and off. */
function Harness({ initiallyLoading }: { initiallyLoading: boolean }) {
  const [loading, setLoading] = useState(initiallyLoading)
  return (
    <>
      <button type="button" onClick={() => setLoading((was) => !was)}>
        toggle
      </button>
      {loading && <RouteLoading />}
      <LoadingScreen />
    </>
  )
}

const screenEl = () => document.querySelector('.ls')

/** Let time pass in 50 ms steps, so each timer's state change renders before the next. */
function wait(ms: number) {
  for (let t = 0; t < ms; t += 50) act(() => vi.advanceTimersByTime(50))
}

describe('LoadingScreen', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('starts shown (taking over the HTML splash), then fades out and unmounts', () => {
    render(<Harness initiallyLoading={false} />)
    expect(screenEl()).toBeInTheDocument()

    // The splash has been up since the page started, so it can leave right away.
    wait(100)
    expect(screenEl()).toHaveClass('is-leaving')

    // Honey tops up, then the sheet lifts away.
    wait(1300)
    expect(screenEl()).not.toBeInTheDocument()
  })

  it('stays up while a page is still loading', () => {
    render(<Harness initiallyLoading />)
    wait(2000)
    expect(screenEl()).toBeInTheDocument()
    expect(screenEl()).not.toHaveClass('is-leaving')
  })

  it('does not flash for a quick in-app load', () => {
    const { getByText } = render(<Harness initiallyLoading={false} />)
    wait(1500)
    expect(screenEl()).not.toBeInTheDocument()

    act(() => getByText('toggle').click()) // a page starts loading
    wait(100)
    act(() => getByText('toggle').click()) // ...and finishes within 200 ms
    wait(1500)
    expect(screenEl()).not.toBeInTheDocument()
  })

  it('shows for a slow in-app load', () => {
    const { getByText } = render(<Harness initiallyLoading={false} />)
    wait(1500)

    act(() => getByText('toggle').click())
    wait(250)
    expect(screenEl()).toBeInTheDocument()
  })
})
