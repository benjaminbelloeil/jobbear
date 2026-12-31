import { useState } from 'react'

import { useCopy } from '../hooks/useCopy'
import Icon from './Icon'
import ProviderLogo from './ProviderLogo'

/** Where it can be pasted. The message after copying names them. */
const AIS = ['openai', 'anthropic', 'google']

/** Copies a question for the user's own AI, and says where to paste it. */
export default function CopyPrompt({
  prompt,
  finds,
}: {
  prompt: string
  /** What the AI looks for, such as "their email". The button says it, so nobody pastes blind. */
  finds: string
}) {
  const { copied, copy } = useCopy()
  const [result, setResult] = useState<'copied' | 'blocked'>()
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void copy('prompt', prompt).then((ok) => setResult(ok ? 'copied' : 'blocked'))
        }
        className="btn-ai"
      >
        <span aria-hidden className="flex shrink-0">
          {copied ? (
            <span className="ai-logo">
              <Icon name="check" size={16} />
            </span>
          ) : (
            AIS.map((id) => (
              <span key={id} className="ai-logo">
                <ProviderLogo id={id} size={16} />
              </span>
            ))
          )}
        </span>
        {copied ? 'Copied' : `Copy AI prompt to find ${finds}`}
      </button>
      {/* On a line of its own, wherever the button sits in its row. */}
      <p role="status" className="order-last basis-full text-sm text-bark-700 empty:hidden">
        {result === 'copied'
          ? `Copied. It asks your AI to find ${finds}. Paste it into ChatGPT, Claude, Gemini or any AI that can search the web, then bring the answer back here.`
          : result === 'blocked'
            ? 'Your browser didn’t allow copying. Allow the clipboard for this site, then try again.'
            : ''}
      </p>
    </>
  )
}
