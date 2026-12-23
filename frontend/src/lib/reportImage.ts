/*
 * Draws the search report as a picture (canvas 2D). The page shows this same canvas and the
 * download is made from it, so what you preview is exactly what you share.
 *
 * It only receives a SearchReport, which has totals and channel names and nothing else.
 */
import type { SearchReport } from './report'

export const REPORT_WIDTH = 1200
export const REPORT_HEIGHT = 900

// The same tokens as tailwind.config.ts; a canvas can't read utility classes.
const BARK = '#2A1F19'
const BIRCH = '#F3F4EF'
const QUIET = '#D3D4C9'
const HONEY = '#E9A825'
const PINE = '#9CC7B6'
const ASH = '#8A8A84'

const DISPLAY = '"Bricolage Grotesque", system-ui, sans-serif'
const BODY = 'Onest, system-ui, sans-serif'
const PAD = 72

/** Canvas text uses fallback fonts until the web fonts are loaded, so ask for them first. */
export async function loadReportFonts(): Promise<void> {
  if (!('fonts' in document)) return
  await Promise.allSettled([
    document.fonts.load(`800 72px ${DISPLAY}`),
    document.fonts.load(`500 28px ${BODY}`),
  ])
}

/** Split text into lines no wider than `maxWidth`, as measured by `width`. */
export function wrapText(
  text: string,
  maxWidth: number,
  width: (text: string) => number,
): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && width(next) > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  return line ? [...lines, line] : lines
}

/** The largest size (72px down to 48px) at which the headline fits on two lines. */
export function fitHeadline(
  text: string,
  maxWidth: number,
  width: (text: string, size: number) => number,
): { size: number; lines: string[] } {
  let size = 72
  let lines = wrapText(text, maxWidth, (t) => width(t, size))
  while (lines.length > 2 && size > 48) {
    size -= 4
    lines = wrapText(text, maxWidth, (t) => width(t, size))
  }
  return { size, lines }
}

function flow(
  ctx: CanvasRenderingContext2D,
  color: string,
  from: { x: number; y: number },
  to: { x: number; y: number },
  height: number,
) {
  const middle = (from.x + to.x) / 2
  ctx.globalAlpha = 0.28
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.bezierCurveTo(middle, from.y, middle, to.y, to.x, to.y)
  ctx.lineTo(to.x, to.y + height)
  ctx.bezierCurveTo(middle, to.y + height, middle, from.y + height, from.x, from.y + height)
  ctx.fill()
  ctx.globalAlpha = 1
}

function label(
  ctx: CanvasRenderingContext2D,
  count: number,
  text: string,
  x: number,
  centre: number,
  align: CanvasTextAlign,
) {
  ctx.textAlign = align
  ctx.fillStyle = BIRCH
  ctx.font = `800 48px ${DISPLAY}`
  ctx.fillText(String(count), x, centre + 4)
  ctx.fillStyle = QUIET
  ctx.font = `500 26px ${BODY}`
  ctx.fillText(text, x, centre + 38)
}

/** The bear mark (components/BearMark.tsx) on its birch disc, `size` px wide. */
function bear(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const dot = (cx: number, cy: number, rx: number, ry: number, color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 88, size / 88)
  dot(44, 44, 44, 44, BIRCH)
  ctx.translate(12, 11)
  dot(15, 16, 11, 11, BARK)
  dot(49, 16, 11, 11, BARK)
  dot(15, 16, 5, 5, HONEY)
  dot(49, 16, 5, 5, HONEY)
  dot(32, 36, 24, 24, BARK)
  dot(32, 45, 11, 8.5, HONEY)
  dot(32, 40.5, 4.2, 3, BARK)
  dot(23, 31, 2.6, 2.6, BIRCH)
  dot(41, 31, 2.6, 2.6, BIRCH)
  ctx.restore()
}

export function drawReport(ctx: CanvasRenderingContext2D, report: SearchReport) {
  ctx.fillStyle = BARK
  ctx.fillRect(0, 0, REPORT_WIDTH, REPORT_HEIGHT)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'

  // The finding, then the numbers behind it.
  ctx.fillStyle = BIRCH
  const { size, lines } = fitHeadline(report.headline, REPORT_WIDTH - PAD * 2, (text, px) => {
    ctx.font = `800 ${px}px ${DISPLAY}`
    return ctx.measureText(text).width
  })
  ctx.font = `800 ${size}px ${DISPLAY}`
  lines.forEach((line, i) => ctx.fillText(line, PAD, 132 + i * 76))
  ctx.fillStyle = QUIET
  ctx.font = `500 30px ${BODY}`
  ctx.fillText(report.detail, PAD, 132 + (lines.length - 1) * 76 + 62)

  // Applications flowing into replies, and replies into interviews, all on one scale.
  const { total, replied, interviewed } = report
  const top = 372
  const height = 300
  const gap = 64
  const bar = 18
  const scale = total > 0 ? height / total : 0
  const silent = total - replied
  const sent = { x: 300, y: top + gap / 2 }
  const heard = { x: 700, y: top }
  const quiet = { x: 700, y: top + replied * scale + gap }
  const met = { x: 940, y: top }

  if (replied > 0) {
    flow(ctx, PINE, { x: sent.x + bar, y: sent.y }, heard, replied * scale)
  }
  if (silent > 0) {
    const from = { x: sent.x + bar, y: sent.y + replied * scale }
    flow(ctx, ASH, from, quiet, silent * scale)
  }
  if (interviewed > 0) {
    flow(ctx, HONEY, { x: heard.x + bar, y: heard.y }, met, interviewed * scale)
  }
  const block = (at: { x: number; y: number }, count: number, color: string) => {
    ctx.fillStyle = color
    ctx.fillRect(at.x, at.y, bar, Math.max(count * scale, 3))
  }
  block(sent, total, BIRCH)
  block(heard, replied, PINE)
  block(quiet, silent, ASH)
  if (interviewed > 0) block(met, interviewed, HONEY)

  label(
    ctx,
    total,
    total === 1 ? 'application' : 'applications',
    sent.x - 24,
    sent.y + height / 2,
    'right',
  )
  label(ctx, replied, 'heard back', heard.x - 24, heard.y + (replied * scale) / 2, 'right')
  label(ctx, silent, 'no reply so far', quiet.x - 24, quiet.y + (silent * scale) / 2, 'right')
  if (interviewed > 0) {
    const text = interviewed === 1 ? 'interview' : 'interviews'
    label(ctx, interviewed, text, met.x + bar + 24, met.y + (interviewed * scale) / 2, 'left')
  }

  // Who made it.
  bear(ctx, PAD, REPORT_HEIGHT - PAD - 52, 60)
  ctx.textAlign = 'left'
  ctx.fillStyle = BIRCH
  ctx.font = `800 32px ${DISPLAY}`
  ctx.fillText('JobBear', PAD + 76, REPORT_HEIGHT - PAD - 11)
  ctx.textAlign = 'right'
  ctx.fillStyle = QUIET
  ctx.font = `500 26px ${BODY}`
  ctx.fillText('jobbear.org', REPORT_WIDTH - PAD, REPORT_HEIGHT - PAD - 11)
}
