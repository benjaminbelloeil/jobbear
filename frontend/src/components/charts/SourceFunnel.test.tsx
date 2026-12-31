import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'

import SourceFunnel, { type SourceFunnelRow } from './SourceFunnel'

const row = (source: SourceFunnelRow['source'], applications: number, response_rate: number) => ({
  source,
  applications,
  response_rate,
  interview_rate: 0,
})

it('puts the clear winner first and says so', () => {
  render(
    <SourceFunnel rows={[row('ATS', 3, 1), row('LINKEDIN', 40, 0.05), row('REFERRAL', 20, 0.8)]} />,
  )
  const rows = screen.getAllByRole('row').slice(1)
  expect(within(rows[0]!).getByText('Referral')).toBeInTheDocument()
  expect(within(rows[0]!).getByText('Best reply rate')).toBeInTheDocument()
  // 3 of 3 is luck so far, so it goes below the ones that can be compared.
  expect(within(rows[2]!).getByText('Too few to compare yet')).toBeInTheDocument()
})

it('names no winner while the difference may be luck', () => {
  render(<SourceFunnel rows={[row('LINKEDIN', 12, 0.25), row('REFERRAL', 12, 0.33)]} />)
  expect(screen.queryByText('Best reply rate')).toBeNull()
})

it('names no winner when two channels share the lead', () => {
  render(
    <SourceFunnel
      rows={[row('REFERRAL', 20, 0.8), row('COMPANY_SITE', 20, 0.8), row('LINKEDIN', 40, 0.05)]}
    />,
  )
  expect(screen.queryByText('Best reply rate')).toBeNull()
})

it('never names "Other", which is a mix and not a channel', () => {
  render(<SourceFunnel rows={[row('OTHER', 20, 0.8), row('REFERRAL', 40, 0.05)]} />)
  expect(screen.getByText('Other')).toBeInTheDocument()
  expect(screen.queryByText('Best reply rate')).toBeNull()
})
