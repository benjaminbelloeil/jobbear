import { createContext, useContext } from 'react'

import { en } from './en'

/** English unless a page says otherwise: other pages share the header and the footer. */
export const LandingCopyContext = createContext(en)

export const useLandingCopy = () => useContext(LandingCopyContext)
