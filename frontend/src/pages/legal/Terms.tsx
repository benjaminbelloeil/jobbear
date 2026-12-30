import { Link } from 'react-router-dom'

import { REPO_URL } from '../../components/landing/siteLinks'
import Fact from '../../components/legal/Fact'
import LegalPage, { type LegalSection } from '../../components/legal/LegalPage'
import { LEGAL } from './legal'

/**
 * Keep the pass rules true to backend/app/services/billing.py (trial, stacking, refunds,
 * automatic renewal), services/renewal_reminders.py and api/deps.py (what still works once
 * access ends). TermsEs.tsx is the same page in Spanish: change both together.
 */

const contact = <a href={`mailto:${LEGAL.contact}`}>{LEGAL.contact}</a>

const SECTIONS: LegalSection[] = [
  {
    id: 'agreement',
    title: 'The agreement',
    body: (
      <>
        <p>
          These terms are between you and <Fact value={LEGAL.operator} missing="legal name" />{' '}
          (“we”), who runs JobBear at jobbear.org. By making an account you agree to them. If you
          don’t, please don’t use the hosted service.
        </p>
        <p>
          Running your own copy is different: that is covered by the{' '}
          <a href={`${REPO_URL}/blob/main/LICENSE`}>AGPL-3.0 license</a>, not by these terms.
        </p>
      </>
    ),
  },
  {
    id: 'account',
    title: 'Your account',
    body: (
      <ul>
        <li>You must be 18 or over.</li>
        <li>
          You sign in with a link sent to your email, so keep that inbox safe: whoever can open it
          can open your account.
        </li>
        <li>
          Keep your forwarding address private. Anyone who knows it can send email into your
          account.
        </li>
        <li>One account is for one person, and each person gets one free trial.</li>
      </ul>
    ),
  },
  {
    id: 'passes',
    title: 'Free plan, trial and passes',
    body: (
      <ul>
        <li>
          A free account can track applications by hand, with no time limit. Having JobBear read
          your email, or send email from your own Gmail, needs a pass.
        </li>
        <li>
          You can try that free for 7 days, once. The days start when you press the button, and no
          card is needed.
        </li>
        <li>
          A pass gives you 30 or 90 days for one payment. Buying early adds the new days after the
          ones you have.
        </li>
        <li>
          A founding price, while it’s offered, is for a person’s first pass only. Later passes and
          renewals are full price.
        </li>
        <li>A pass ends on its own, unless you turn on automatic renewal.</li>
        <li>
          Once you have no active trial or pass, JobBear stops reading your email and sending from
          your Gmail. You keep your data and can go on tracking by hand.
        </li>
        <li>
          You can pause a Season Pass twice. While it’s paused, JobBear doesn’t read or send email
          and your days don’t run. To pause, automatic renewal must be off.
        </li>
        <li>
          Polar is the seller. It shows the price and any tax before you pay, takes the payment and
          sends the invoice, under its own terms.
        </li>
      </ul>
    ),
  },
  {
    id: 'renewal',
    title: 'Automatic renewal',
    body: (
      <>
        <p>
          Automatic renewal is off unless you turn it on in Settings, under Billing. Buying a pass
          never turns it on.
        </p>
        <ul>
          <li>
            The first charge comes when your current days run out. If you have none left, it comes
            straight away. After that, you’re charged every 30 or 90 days, whichever you chose.
          </li>
          <li>
            We email you a week before each charge with the date, the amount and how to cancel. If
            you turn it on with less than a week to go, we email you soon after that.
          </li>
          <li>
            You can cancel in the same place at any time, effective immediately and at no cost. You
            keep the days you’ve paid for, and nothing more is charged.
          </li>
          <li>If a charge fails, no new days are added until a payment goes through.</li>
          <li>
            If the price is going to change, we’ll tell you before you’re charged the new one.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'refunds',
    title: 'Refunds',
    body: (
      <>
        <p>
          If a pass isn’t for you, write to {contact} within{' '}
          <strong>{LEGAL.refundDays} days of the charge</strong> and you’ll get all of it back, for
          any reason. Each person can do this once.
        </p>
        <p>After that, we still refund a charge within {LEGAL.refundDays} days if:</p>
        <ul>
          <li>it was an automatic renewal you didn’t want, and you haven’t used JobBear since;</li>
          <li>you were charged twice or by mistake; or</li>
          <li>JobBear didn’t work as described and we couldn’t fix it.</li>
        </ul>
        <p>
          The refunded days are taken off your pass. Opening more accounts to get more refunds, free
          trials or founding prices isn’t allowed, and we may refuse those refunds. None of this
          limits the refund or cancellation rights your local law gives you.
        </p>
      </>
    ),
  },
  {
    id: 'fair-use',
    title: 'Fair use',
    body: (
      <>
        <p>Please don’t:</p>
        <ul>
          <li>forward email you have no right to share, or anything illegal;</li>
          <li>
            try to break in, reach other people’s data, or overload the service (testing your own
            copy is welcome);
          </li>
          <li>resell access to the hosted service or share your account.</li>
        </ul>
        <p>
          We may pause or close an account that does this. Unless it’s urgent, we’ll write to you
          first so you can put it right.
        </p>
      </>
    ),
  },
  {
    id: 'your-data',
    title: 'Your data stays yours',
    body: (
      <p>
        You own what you put into JobBear. You allow us to store and process it only to run the
        service for you, as the <Link to="/privacy">privacy policy</Link> describes.
      </p>
    ),
  },
  {
    id: 'ai',
    title: 'The AI can be wrong',
    body: (
      <p>
        JobBear uses AI to sort emails, and it will sometimes mislabel one or miss it. Always read
        the original email before you act on it, above all for interview times, deadlines and
        offers. JobBear doesn’t apply for jobs for you and can’t promise replies, interviews or a
        job.
      </p>
    ),
  },
  {
    id: 'availability',
    title: 'Changes and downtime',
    body: (
      <p>
        We work to keep JobBear running, but it can be down or change. If we ever close the hosted
        service, we’ll give you at least 30 days to export your data and refund the unused days of
        your pass.
      </p>
    ),
  },
  {
    id: 'leaving',
    title: 'Leaving',
    body: (
      <p>
        You can delete your account at any time in <Link to="/settings?tab=account">Settings</Link>.
        It takes effect right away, stops automatic renewal and can’t be undone. Unused days aren’t
        refunded automatically, so ask for a refund first if you’re owed one.
      </p>
    ),
  },
  {
    id: 'liability',
    title: 'What we’re responsible for',
    body: (
      <>
        <p>
          <strong>If you’re a consumer in Mexico,</strong> we’re responsible as the law says, and
          the limit below doesn’t apply to you.
        </p>
        <p>
          Elsewhere, as far as the law allows, we aren’t responsible for indirect losses, such as a
          missed interview or a lost job offer, and the most we would owe you is what you paid us in
          the 12 months before the problem.
        </p>
      </>
    ),
  },
  {
    id: 'law',
    title: 'Changes to these terms, and the law',
    body: (
      <>
        <p>
          If we change something important, we’ll email you at least {LEGAL.noticeDays} days before.
          A pass you’ve already bought keeps the terms you bought it under until it ends, unless the
          law requires the change. If you don’t agree, you can leave and we’ll refund your unused
          days.
        </p>
        <p>
          These terms follow the law of <Fact value={LEGAL.country} missing="country" />. If you
          live elsewhere and are a consumer, you also keep the protections of your country. In
          Mexico, you can take a complaint we don’t resolve to the consumer agency,{' '}
          <a href="https://www.gob.mx/profeco">PROFECO</a>.
        </p>
        <p>
          There is also a <Link to="/terminos">Spanish version</Link>. For contracts made in Mexico,
          the Spanish one counts.
        </p>
        <p>
          Questions or complaints? Write to {contact}, call{' '}
          <a href={`tel:${LEGAL.phone?.replaceAll(' ', '')}`}>
            <Fact value={LEGAL.phone} missing="phone number" />
          </a>
          , or write to <Fact value={LEGAL.address} missing="postal address" />.
        </p>
      </>
    ),
  },
]

export default function Terms() {
  return (
    <LegalPage
      title="Terms of service"
      updated={LEGAL.termsUpdated}
      summary={
        <>
          <p>
            Try JobBear free for 7 days, then buy a pass if you want to keep going. Nothing renews
            unless you turn that on, and if your first pass isn’t for you, you can get your money
            back within {LEGAL.refundDays} days.
          </p>
          <p>Your data is yours. The AI makes mistakes, so check the original email.</p>
        </>
      }
      sections={SECTIONS}
    />
  )
}
