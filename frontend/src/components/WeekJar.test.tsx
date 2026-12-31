import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import WeekJar from './WeekJar'

const weeks = (...counts: number[]) =>
  counts.map((applications, i) => ({ week_start: `2026-12-0${i + 1}`, applications, goal: 8 }))

it('counts what is left this week, and how the others went', () => {
  render(<WeekJar weeks={weeks(9, 2, 7)} goal={8} />)
  expect(screen.getByText('1 more application fills it.')).toBeInTheDocument()
  expect(screen.getByText('1 of 2 weeks')).toBeInTheDocument()
  expect(screen.getByText('9 sent')).toBeInTheDocument()
})

it('is full once the goal is met', () => {
  render(<WeekJar weeks={weeks(12)} goal={8} />)
  expect(screen.getByText('Full. You met your goal.')).toBeInTheDocument()
})

it('leaves out the weeks before the search began and the one still going', () => {
  render(<WeekJar weeks={weeks(0, 0, 9, 2)} goal={8} />)
  expect(screen.getByText('1 of 1 week')).toBeInTheDocument()
})

it('has no history in the first week', () => {
  render(<WeekJar weeks={weeks(0, 0, 3)} goal={8} />)
  expect(screen.getByText('No full week yet')).toBeInTheDocument()
  expect(screen.getByText('3 sent')).toBeInTheDocument()
})
