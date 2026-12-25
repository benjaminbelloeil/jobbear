import {
  Activity,
  ArrowRight,
  ArrowRightLeft,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ChartColumn,
  ChartPie,
  Check,
  ChevronDown,
  ClipboardPaste,
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  Clock,
  CodeXml,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FileUser,
  Flag,
  Funnel,
  Globe,
  Hourglass,
  House,
  Inbox,
  KeyRound,
  Laptop,
  LayoutDashboard,
  Link2,
  List,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  type LucideIcon,
  Mail,
  MapPin,
  MessagesSquare,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Minus,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  SquareKanban,
  Target,
  TriangleAlert,
  Undo2,
  Upload,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react'
import { siGithub } from 'simple-icons'

/**
 * One icon system: Lucide (https://lucide.dev), drawn at a 1.75 stroke to match the type.
 * Pages pick icons by name so the set stays small and consistent; add a name here when a
 * new meaning needs one, and choose the icon for what the thing *is*, not how it looks.
 * Brand marks (GitHub) come from Simple Icons, because Lucide ships no logos.
 */
const ICONS = {
  // Navigation and actions
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  chevronDown: ChevronDown,
  arrowRight: ArrowRight,
  minus: Minus,
  plus: Plus,
  refresh: RefreshCw,
  check: Check,
  x: X,
  external: ExternalLink,
  link: Link2,
  pencil: Pencil,
  download: Download,
  upload: Upload,
  search: Search,
  paste: ClipboardPaste,
  send: Send,
  swap: ArrowRightLeft,
  undo: Undo2,
  logout: LogOut,
  panelClose: PanelLeftClose,
  panelOpen: PanelLeftOpen,
  eye: Eye,
  eyeOff: EyeOff,
  loader: LoaderCircle,
  // App sections
  dashboard: LayoutDashboard,
  applications: BriefcaseBusiness,
  calendar: CalendarDays,
  resume: FileUser,
  inbox: Inbox,
  profile: CircleUserRound,
  settings: Settings,
  extension: Puzzle,
  // Things
  mail: Mail,
  list: List,
  board: SquareKanban,
  key: KeyRound,
  lock: LockKeyhole,
  clock: Clock,
  shield: ShieldCheck,
  briefcase: BriefcaseBusiness,
  pin: MapPin,
  building: Building2,
  home: House,
  globe: Globe,
  note: NotebookPen,
  user: CircleUserRound,
  file: FileText,
  code: CodeXml,
  interview: MessagesSquare,
  flag: Flag,
  sparkle: Sparkles,
  target: Target,
  hourglass: Hourglass,
  alert: TriangleAlert,
  offline: WifiOff,
  laptop: Laptop,
  userPlus: UserPlus,
  // Data
  chart: ChartColumn,
  pie: ChartPie,
  funnel: Funnel,
  activity: Activity,
} satisfies Record<string, LucideIcon>

export type IconName = keyof typeof ICONS | 'github'

interface IconProps {
  name: IconName
  size?: number
  className?: string
  /** Pass a label only when the icon stands alone without visible text. */
  label?: string
}

export default function Icon({ name, size = 18, className = '', label }: IconProps) {
  const a11y = label
    ? ({ role: 'img', 'aria-label': label } as const)
    : ({ 'aria-hidden': true } as const)

  if (name === 'github') {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="currentColor"
        className={`shrink-0 ${className}`}
        {...a11y}
      >
        <path d={siGithub.path} />
      </svg>
    )
  }

  const Glyph = ICONS[name]
  return <Glyph size={size} strokeWidth={1.75} className={`shrink-0 ${className}`} {...a11y} />
}
