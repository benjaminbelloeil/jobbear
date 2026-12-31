import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import WeekJar from './WeekJar'

const weeks = (...counts: number[]) =>
  counts.map((applications, i) => ({ week_start: `2026-12-0${i + 1}`, applications, goal: 8 }))

it('counts what is left this week, and how the others went', () => {
  render(<WeekJar weeks={weeks(9, 2, 7)} goal={8} />)
  expect(screen.getByText('1 more application fills it.')).toBeInTheDocument()
  expect(screen.getByText('1 of 3 weeks')).toBeInTheDocument()
  expect(screen.getByText('9 sent')).toBeInTheDocument()
})

it('is full once the goal is met', () => {
  render(<WeekJar weeks={weeks(12)} goal={8} />)
  expect(screen.getByText('Full. You met your goal.')).toBeInTheDocument()
})
