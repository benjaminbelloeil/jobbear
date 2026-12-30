import type { ComponentType } from 'react'

import { useInView } from '../../hooks/useInView'
import { useLandingCopy } from './copy/context'
import { FollowUpScene, InboxScene, InsightScene, SortScene, TrackScene } from './Scenes'

/** One scene per step of copy.how.steps, in the same order. */
const SCENES: ComponentType[] = [TrackScene, InboxScene, SortScene, FollowUpScene, InsightScene]

/**
 * One step: its text, and right beside it the illustration of that step. The scene's motion
 * waits (paused at its first frame) until the scene is on screen, then plays once.
 */
function StepRow({ title, body, index }: { title: string; body: string; index: number }) {
  const { how } = useLandingCopy()
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.35, once: true })
  const Scene = SCENES[index]!

  return (
    <li className="grid items-center gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
      <div className="max-w-md">
        <p className="font-display text-sm font-bold text-honey-800">{how.step(index + 1)}</p>
        <h3 className="mt-2 text-3xl leading-tight font-extrabold tracking-tight sm:text-4xl">
          {title}
        </h3>
        <p className="mt-4 text-lg leading-relaxed text-bark-700">{body}</p>
      </div>
      <div
        ref={ref}
        className="rounded-[1.75rem] border border-birch-200 bg-birch-50 p-5 shadow-[0_30px_60px_-40px_rgba(42,31,25,0.5)] sm:p-8"
      >
        <div className={`scene play lg:h-96 ${inView ? '' : 'scene-wait'}`}>
          <Scene />
        </div>
      </div>
    </li>
  )
}

/** Five steps, each paired with its own scene, so the picture always matches the words. */
export default function HowItWorks() {
  const { how } = useLandingCopy()
  return (
    <ol className="space-y-24 lg:space-y-32">
      {how.steps.map(([title, body], index) => (
        <StepRow key={title} title={title} body={body} index={index} />
      ))}
    </ol>
  )
}
