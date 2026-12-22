/** Doop's UI icon set: Lucide (ISC), drawn on a 24 grid with round caps and
 *  joins at a 1.15 stroke — the hairline weight of the white system, so a
 *  glyph sits as quietly as the 1px rings around it.
 *
 *  Every icon is re-exported under the name the app already uses, wrapped to
 *  default to 16px, the size inside a button. `size` picks a named step from
 *  ICON_SIZE (`size="rail"` for the 14px rail rows, menus and the editor
 *  chrome) or takes a pixel count, and holds inside a Button or a tab, whose
 *  own svg rule would otherwise make it 16px. Without `size`, width/height
 *  or a `size-*` class override the default; a caller's own `strokeWidth`
 *  always wins. */

import type { ComponentType, SVGProps } from 'react'
import {
  Bold,
  Eraser,
  Mic,
  PenLine,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Activity,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  FlipHorizontal2,
  FlipVertical2,
  Droplet,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AppWindow,
  Bell,
  Blocks,
  Component as LucideComponent,
  Calendar,
  BookOpen,
  Library,
  Brain,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Box,
  CircleAlert,
  Columns2,
  Columns3,
  Rows3,
  Crosshair,
  ChevronsDownUp,
  Circle,
  CircleHelp,
  CirclePlus,
  Clipboard,
  CodeXml,
  Clock,
  Hourglass,
  House,
  Timer,
  Copy,
  CreditCard,
  Ellipsis,
  Plug,
  Eye,
  EyeOff,
  Folder,
  FolderPlus,
  File,
  FileText,
  Frame,
  Globe,
  Hand,
  Image,
  Key,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Link2,
  Lock,
  LockOpen,
  Menu,
  Minus,
  MousePointer2,
  MessageCircle,
  MessageSquare,
  Monitor,
  Moon,
  PanelLeft,
  PanelsLeftRight,
  PictureInPicture2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  Paperclip,
  Pencil,
  PencilRuler,
  PenTool,
  Play,
  Pause,
  SkipBack,
  Clapperboard,
  Plus,
  Puzzle,
  RadioTower,
  Route,
  Search,
  Settings,
  Share2,
  SlidersHorizontal,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  GapHorizontal,
  GapVertical,
  SquareDashed,
  Shield,
  Sparkles,
  Star,
  Square,
  Sun,
  Trash2,
  Type,
  Unlink,
  Unplug,
  User,
  Users,
  Workflow,
  Server,
  Flag,
  MousePointerClick,
  SquareMousePointer,
  X,
  Braces,
  Blend,
  Palette,
  Ruler,
  Space,
  ZoomIn,
  StepBack,
  StepForward,
  Keyboard,
  Info,
  FilePlus2,
  Images,
  DoorOpen,
  ImagePlus,
  LoaderCircle,
  Package,
  Proportions,
  Save,
} from 'lucide-react'

type SvgProps = Omit<SVGProps<SVGSVGElement>, 'ref'>

/** The stroke every chrome glyph is drawn at, in the icon's 24-unit grid. */
export const ICON_STROKE = 1.15

/** The sizes a glyph is drawn at, by where it sits: 14px beside a rail row's,
 *  a menu item's or a tab's 12.5px label (a hair under its cap height), 16px
 *  inside a button. One table, so a page cannot mix them by accident. */
export const ICON_SIZE = { rail: 14, button: 16 } as const

export type IconSize = keyof typeof ICON_SIZE | number

export type IconProps = SvgProps & { size?: IconSize }

function px(size: IconSize = 'button') {
  return typeof size === 'number' ? size : ICON_SIZE[size]
}

/* An asked-for size goes inline as well as into the attributes: Button and
   TabsTrigger size any descendant svg without a `size-*` class to 16px, and
   a stylesheet rule beats an attribute but not an inline style. Unasked, the
   attributes alone keep the 16px default overridable by those parents. */
function sized({ size, style, ...props }: IconProps): SvgProps {
  const side = px(size)
  return {
    width: side,
    height: side,
    style: size === undefined ? style : { width: side, height: side, ...style },
    ...props,
  }
}

function icon(Base: ComponentType<SvgProps>) {
  return function Icon(props: IconProps) {
    return <Base strokeWidth={ICON_STROKE} aria-hidden {...sized(props)} />
  }
}

export const BoldIcon = icon(Bold)
export const ItalicIcon = icon(Italic)
export const UnderlineIcon = icon(Underline)
export const StrikethroughIcon = icon(Strikethrough)
export const BulletListIcon = icon(List)
export const OrderedListIcon = icon(ListOrdered)

export const XIcon = icon(X)
export const HorizontalPaddingIcon = icon(AlignHorizontalSpaceAround)
export const VerticalPaddingIcon = icon(AlignVerticalSpaceAround)
/** the space between columns (`column-gap`) */
export const ColumnGapIcon = icon(GapHorizontal)
/** the space between rows (`row-gap`) */
export const RowGapIcon = icon(GapVertical)
/** Flex wrap: a line running out and turning down onto the next one. Lucide's
 *  wrap-text ends in an arrowhead; this one stops at the turn (Abyss rule 4). */
export function WrapTextIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...sized(props)}
    >
      <path d="M3 6h18" />
      <path d="M3 12h15a3 3 0 0 1 0 6h-4" />
      <path d="M3 18h6" />
    </svg>
  )
}
export const SquareDashedIcon = icon(SquareDashed)
export const MoreHorizontalIcon = icon(Ellipsis)
export const PlugIcon = icon(Plug)
export const ShareIcon = icon(Share2)
export const CopyIcon = icon(Copy)
export const ClipboardIcon = icon(Clipboard)
export const TrashIcon = icon(Trash2)
export const CheckIcon = icon(Check)
export const ChevronRightIcon = icon(ChevronRight)
export const ChevronDownIcon = icon(ChevronDown)
export const AlignStartVerticalIcon = icon(AlignStartVertical)
export const AlignCenterVerticalIcon = icon(AlignCenterVertical)
export const AlignEndVerticalIcon = icon(AlignEndVertical)
export const AlignStartHorizontalIcon = icon(AlignStartHorizontal)
export const AlignCenterHorizontalIcon = icon(AlignCenterHorizontal)
export const AlignEndHorizontalIcon = icon(AlignEndHorizontal)
export const FlipHorizontal2Icon = icon(FlipHorizontal2)
export const FlipVertical2Icon = icon(FlipVertical2)
/** Rotation as an angle: two rays from a corner and the arc between them. */
export function RotationIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...sized(props)}
    >
      <path d="M20 19H4l11-14" />
      <path d="M11 19a7 7 0 0 0-2.67-5.5" />
    </svg>
  )
}
export const DropletIcon = icon(Droplet)
/** Stroke width as three rules, thin to thick. */
export function StrokeWidthIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden {...sized(props)}>
      <path d="M4 6h16" strokeWidth={ICON_STROKE} />
      <path d="M4 12h16" strokeWidth={ICON_STROKE * 2} />
      <path d="M4 18h16" strokeWidth={ICON_STROKE * 3} />
    </svg>
  )
}
export const BracesIcon = icon(Braces)
export const PaletteIcon = icon(Palette)
export const BlendIcon = icon(Blend)
export const RulerIcon = icon(Ruler)
export const TextSizeIcon = icon(Type)
export const SpaceIcon = icon(Space)
/** Corner radius as one rounded corner, a stroke running up and turning right. */
export function RadiusIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...sized(props)}
    >
      <path d="M5 19v-7a7 7 0 0 1 7-7h7" />
    </svg>
  )
}
export const AlignLeftIcon = icon(AlignLeft)
export const AlignCenterIcon = icon(AlignCenter)
export const AlignRightIcon = icon(AlignRight)
export const AlignJustifyIcon = icon(AlignJustify)
export const LinkIcon = icon(Link2)
export const UnlinkIcon = icon(Unlink)
export const UnplugIcon = icon(Unplug)
/** Lucide dropped its brand marks; this is its last GitHub outline, kept on
 *  the same grid and stroke as the rest of the set. */
export function GithubIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...sized(props)}
    >
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  )
}
/** Reload: the open ring a reload turns through, which spins while it runs
 *  (no arrowhead on it, Abyss rule 4). */
export const ReloadIcon = icon(LoaderCircle)
/** A page opened in its own window or tab (no arrow: Abyss rule 4). */
export const NewWindowIcon = icon(AppWindow)
export const PulseIcon = icon(Activity)
/** Reply to a message: a speech bubble, not the curved arrow (Abyss rule 4). */
export const ReplyIcon = icon(MessageCircle)
export const BellIcon = icon(Bell)
export const SparkIcon = icon(Sparkles)
/** Something failed, always beside the words that say what. */
export const AlertIcon = icon(CircleAlert)
/** Two models side by side: a duel. */
export const DuelIcon = icon(Columns2)
/** A model, whoever makes it: the composer's chip. */
export const ModelIcon = icon(Box)
/** A favourite: outlined, filled (`fill-current`) once it is one. */
export const StarIcon = icon(Star)
export const SearchIcon = icon(Search)
export const PlusIcon = icon(Plus)
export const CollapseAllIcon = icon(ChevronsDownUp)
export const PanelLeftIcon = icon(PanelLeft)
export const PanelCollapseIcon = icon(PanelLeftClose)
export const PanelExpandIcon = icon(PanelLeftOpen)
export const PanelCollapseRightIcon = icon(PanelRightClose)
/** the canvas panels' two layouts (Settings → Appearance) */
export const PanelsFloatingIcon = icon(PictureInPicture2)
export const PanelsDockedIcon = icon(PanelsLeftRight)
export const LayersIcon = icon(Layers)
export const FrameIcon = icon(Frame)
/** a page of the canvas, in the Layers panel's Pages list */
export const PageIcon = icon(File)
/** a PDF document, the Export modal's PDF destination */
export const PdfIcon = icon(FileText)
export const BoxIcon = icon(Square)
export const TextIcon = icon(Type)
export const ImageIcon = icon(Image)
export const VectorIcon = icon(PenTool)
/** the Mark tool: review ink drawn over screens (the pencil of the Abyss bar) */
export const MarkIcon = icon(PenLine)
/** Review Ink's eraser: takes back the last mark */
export const EraserIcon = icon(Eraser)
/** Talk: dictation into the Ask composer */
export const MicIcon = icon(Mic)
export const PlayIcon = icon(Play)
export const PauseIcon = icon(Pause)
export const SkipBackIcon = icon(SkipBack)
export const ClapperboardIcon = icon(Clapperboard)
export const ChevronLeftIcon = icon(ChevronLeft)
export const ChevronUpIcon = icon(ChevronUp)
/** Flex direction: children side by side, or stacked */
export const RowDirectionIcon = icon(Columns3)
export const ColumnDirectionIcon = icon(Rows3)
/** a place on the page to go to (scroll-to in a prototype) */
export const TargetIcon = icon(Crosshair)
export const GridIcon = icon(LayoutGrid)
export const HomeIcon = icon(House)
export const ListIcon = icon(Menu)
export const UserIcon = icon(User)
export const UsersIcon = icon(Users)
export const ClockIcon = icon(Clock)
/** a prototype interaction's delay */
export const DelayIcon = icon(Hourglass)
/** a prototype transition's duration */
export const DurationIcon = icon(Timer)
export const GearIcon = icon(Settings)
export const ShieldIcon = icon(Shield)
export const HelpIcon = icon(CircleHelp)
export const KeyIcon = icon(Key)
/** Log out: the open door, without the arrow leaving it (Abyss rule 4). */
export const LogOutIcon = icon(DoorOpen)
export const AttachmentIcon = icon(Paperclip)
export const BrainIcon = icon(Brain)
/** a shared workspace — the org's building */
export const BuildingIcon = icon(Building2)
export const CreditCardIcon = icon(CreditCard)
export const LockIcon = icon(Lock)
export const LockOpenIcon = icon(LockOpen)
export const DesktopIcon = icon(Monitor)
/** Save a file to disk: every export and download (no arrow into a tray,
 *  Abyss rule 4). */
export const SaveIcon = icon(Save)
/** A new version of the app or the server, ready to install. */
export const UpdateIcon = icon(Package)
export const PuzzleIcon = icon(Puzzle)
/* the theme switch: sun for light, moon for dark */
export const SunIcon = icon(Sun)
export const MoonIcon = icon(Moon)

/* the editor chrome's own glyphs */
export const FolderIcon = icon(Folder)
export const BookOpenIcon = icon(BookOpen)
/** Design libraries: the rail row and the gallery. */
export const LibraryIcon = icon(Library)
export const SlidersIcon = icon(SlidersHorizontal)
/** How a prototype screen is scaled to the viewer (the player's scaling menu):
 *  a screen and a smaller one inside it, no resize arrow (Abyss rule 4). */
export const ScalingIcon = icon(Proportions)
export const PointerIcon = icon(MousePointer2)
export const HandIcon = icon(Hand)
export const ZoomInIcon = icon(ZoomIn)
/** the select tool's arrow — the same glyph as PointerIcon */
export const CursorIcon = icon(MousePointer2)
/** comments: the round bubble, as on the side panel's Comments tab in the design */
export const CommentIcon = icon(MessageCircle)
export const CodeIcon = icon(CodeXml)
export const EditIcon = icon(Pencil)
export const EyeIcon = icon(Eye)
export const EyeClosedIcon = icon(EyeOff)
export const CircleIcon = icon(Circle)
/** a web page — the import-a-site tool, and the community gallery */
export const WebIcon = icon(Globe)
/** a live app broadcasting its screens — the design-sync import */
export const RadioTowerIcon = icon(RadioTower)
export const MinusIcon = icon(Minus)

/* the signed-in home: its rail, suggestion chips and composer */
/** a new workspace — a folder with a plus */
export const FolderPlusIcon = icon(FolderPlus)
/** automations: two linked steps */
export const WorkflowIcon = icon(Workflow)
export const ServerIcon = icon(Server)
/** integrations: building blocks */
export const BlocksIcon = icon(Blocks)
/* a component's main and its instances, the one glyph that marks them */
export const ComponentIcon = icon(LucideComponent)
/** connect an agent: a plus in a ring */
export const CirclePlusIcon = icon(CirclePlus)
/** add an image from disk: the picture with a plus (no upload arrow) */
export const ImagePlusIcon = icon(ImagePlus)
export const CalendarIcon = icon(Calendar)
/* prototypes: the editor's Prototype mode, a flow's start, the player's hotspot hint */
export const PrototypeIcon = icon(MousePointerClick)
/** the tool rail's mode switch: drawing and editing, or wiring up the flow */
export const EditModeIcon = icon(PencilRuler)
export const PrototypeModeIcon = icon(Route)
export const FlowStartIcon = icon(Flag)
export const HotspotIcon = icon(SquareMousePointer)
/** review comments: the square bubble */
export const MessageSquareIcon = icon(MessageSquare)
/** draft a page: a page skeleton */
export const LayoutTemplateIcon = icon(LayoutTemplate)
/** the ⌘ key, in shortcut hints */

/* The editor's "…" and Diazo mark menus lead every row with a glyph, and
   rule 4 keeps arrows out of the chrome: undo and redo are a step back and a
   step forward, import a page joining the canvas, export a stack of images. */
export const UndoStepIcon = icon(StepBack)
export const RedoStepIcon = icon(StepForward)
export const KeyboardIcon = icon(Keyboard)
export const InfoIcon = icon(Info)
export const AddFileIcon = icon(FilePlus2)
export const ImagesIcon = icon(Images)
