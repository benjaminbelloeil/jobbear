import { fireEvent, render, screen } from '@testing-library/react'

import Select from './Select'

const OPTIONS = ['Amazon', 'Sable', 'Stripe', 'Spotter AI', 'Société Générale'].map((label) => ({
  value: label,
  label,
}))
const box = () => screen.getByRole('combobox', { name: /Company/ })
const press = (...keys: string[]) => keys.forEach((key) => fireEvent.keyDown(box(), { key }))
const shown = () => screen.queryAllByRole('option').map((option) => option.textContent)

describe('Select', () => {
  afterEach(() => vi.useRealTimers())

  it('reads letters typed quickly as one word', () => {
    render(<Select label="Company" options={OPTIONS} />)
    press('s', 'p', 'o')
    expect(box()).toHaveTextContent('Spotter AI')
  })

  it('starts over after a pause, and the same letter again moves on', () => {
    vi.useFakeTimers()
    render(<Select label="Company" options={OPTIONS} />)
    press('s', 's')
    expect(box()).toHaveTextContent('Stripe')
    vi.advanceTimersByTime(2000)
    press('a')
    expect(box()).toHaveTextContent('Amazon')
  })

  describe('searchable', () => {
    it('shows only what matches, and Enter picks it', () => {
      const onChange = vi.fn()
      render(<Select searchable label="Company" options={OPTIONS} onChange={onChange} />)
      fireEvent.click(box())
      expect(shown()).toHaveLength(5)
      fireEvent.change(box(), { target: { value: 'ai spot' } })
      expect(shown()).toEqual(['Spotter AI'])
      press('Enter')
      expect(onChange).toHaveBeenCalledWith('Spotter AI')
      expect(box()).toHaveValue('Spotter AI')
      expect(shown()).toEqual([])
    })

    it('finds a name typed without its accents', () => {
      render(<Select searchable label="Company" options={OPTIONS} />)
      fireEvent.change(box(), { target: { value: 'societe' } })
      expect(shown()).toEqual(['Société Générale'])
    })

    it('puts names that start with the search first', () => {
      render(<Select searchable label="Company" options={OPTIONS} />)
      fireEvent.change(box(), { target: { value: 'a' } })
      expect(shown()).toEqual(['Amazon', 'Sable', 'Spotter AI', 'Société Générale'])
      fireEvent.change(box(), { target: { value: 'sp' } })
      expect(shown()[0]).toBe('Spotter AI')
    })

    it('starts a new search when typing over a choice', () => {
      render(<Select searchable label="Company" options={OPTIONS} defaultValue="Amazon" />)
      press('t')
      expect(box()).toHaveValue('t')
      expect(shown()).toEqual(['Stripe', 'Spotter AI', 'Société Générale'])
    })

    it('selects the shown choice, so pasting replaces it', () => {
      render(<Select searchable label="Company" options={OPTIONS} />)
      box().focus()
      fireEvent.change(box(), { target: { value: 'amaz' } })
      press('Enter')
      const input = box() as HTMLInputElement
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'Amazon'.length])
    })

    it('leaves Enter to the keyboard while it is composing a character', () => {
      const onChange = vi.fn()
      render(<Select searchable label="Company" options={OPTIONS} onChange={onChange} />)
      fireEvent.change(box(), { target: { value: 's' } })
      fireEvent.keyDown(box(), { key: 'Enter', isComposing: true })
      expect(onChange).not.toHaveBeenCalled()
    })

    it('keeps the current choice highlighted when the text is erased', () => {
      const onChange = vi.fn()
      render(
        <Select
          searchable
          label="Company"
          options={OPTIONS}
          defaultValue="Stripe"
          onChange={onChange}
        />,
      )
      press('Backspace', 'Enter')
      expect(onChange).toHaveBeenLastCalledWith('Stripe')
      fireEvent.click(box())
      press('ArrowDown', 'Tab')
      expect(onChange).toHaveBeenLastCalledWith('Spotter AI')
    })

    it('keeps the choice when nothing matches or you leave', () => {
      const onChange = vi.fn()
      render(
        <Select
          searchable
          label="Company"
          options={OPTIONS}
          defaultValue="Amazon"
          onChange={onChange}
        />,
      )
      fireEvent.change(box(), { target: { value: 'zzz' } })
      expect(screen.getByRole('status')).toHaveTextContent('Nothing matches “zzz”')
      press('Enter', 'Escape')
      expect(box()).toHaveValue('Amazon')
      fireEvent.click(box())
      press('Tab')
      fireEvent.blur(box())
      expect(box()).toHaveValue('Amazon')
      expect(onChange).not.toHaveBeenCalled()
    })
  })
})
