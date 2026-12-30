import { es } from '../components/landing/copy/es'
import Landing from './Landing'

/** The landing page in Spanish, at /es. The app itself is in English. */
export default function LandingEs() {
  return <Landing copy={es} />
}
