import {
  Home,
  Fingerprint,
  Award,
  Users,
  Building2,
  CalendarOff,
  CreditCard,
  ListChecks,
  Briefcase,
  BarChart3,
  Star,
  Settings,
  ChevronRight,
  Search,
  Bell,
  MessageCircle,
  Menu,
  Calendar,
  Video,
  Filter,
  Upload,
  TrendingUp,
  TrendingDown,
  Info,
  LayoutGrid,
  Clock,
  Wallet,
  BookOpen,
  IdCard,
  FileText,
  CheckCircle2,
  UserCircle2,
  ShieldCheck,
  SlidersHorizontal,
  X,
  Grid3x3,
  UserRound,
  Pencil,
  Trash2,
  ChevronsRight,
  CircleAlert,
  Package,
  ArrowUp,
  ArrowDown,
  Minus,
  RefreshCw,
  ArrowLeftRight,
  ListTree,
  Rows3,
  Eye,
  Check,
  Download,
  ChevronDown,
  Mail,
  Phone,
  MapPin,
  Hash,
  IndianRupee,
  Paperclip,
  Link2,
  type LucideIcon,
} from 'lucide-react';

export type IconName =
  | "home"
  | "attendance"
  | "award"
  | "employee"
  | "department"
  | "leave"
  | "loan"
  | "project"
  | "recruitment"
  | "reports"
  | "reward"
  | "settings"
  | "chevron"
  | "search"
  | "bell"
  | "message"
  | "menu"
  | "calendar"
  | "video"
  | "star"
  | "filter"
  | "export"
  | "trend-up"
  | "trend-down"
  | "info"
  | "masters"
  | "workforce"
  | "payroll"
  | "learning"
  | "visitor"
  | "document"
  | "approval"
  | "ess"
  | "compliance"
  | "admin"
  | "close"
  | "services"
  | "profile"
  | "edit"
  | "delete"
  | "chevron-double"
  | "alert-circle"
  | "package"
  | "arrow-up"
  | "arrow-down"
  | "minus"
  | "refresh"
  | "swap"
  | "tree"
  | "table"
  | "view"
  | "check"
  | "clock"
  | "download"
  | "chevron-down"
  | "upload"
  | "mail"
  | "phone"
  | "map-pin"
  | "hash"
  | "currency"
  | "attachment"
  | "link";

// Backed by lucide-react — picked for the closest conceptual match to the
// hand-drawn glyphs this replaced, not a pixel match. attendance/leave/payroll
// were reviewed and chosen deliberately (Fingerprint/CalendarOff read more
// clearly than the originals; Wallet was judged close enough to keep).
const ICONS: Record<IconName, LucideIcon> = {
  home: Home,
  attendance: Fingerprint,
  award: Award,
  employee: Users,
  department: Building2,
  leave: CalendarOff,
  loan: CreditCard,
  project: ListChecks,
  recruitment: Briefcase,
  reports: BarChart3,
  reward: Star,
  settings: Settings,
  chevron: ChevronRight,
  search: Search,
  bell: Bell,
  message: MessageCircle,
  menu: Menu,
  calendar: Calendar,
  video: Video,
  star: Star,
  filter: Filter,
  export: Download,
  "trend-up": TrendingUp,
  "trend-down": TrendingDown,
  info: Info,
  masters: LayoutGrid,
  workforce: Clock,
  payroll: Wallet,
  learning: BookOpen,
  visitor: IdCard,
  document: FileText,
  approval: CheckCircle2,
  ess: UserCircle2,
  compliance: ShieldCheck,
  admin: SlidersHorizontal,
  close: X,
  services: Grid3x3,
  profile: UserRound,
  edit: Pencil,
  delete: Trash2,
  "chevron-double": ChevronsRight,
  "alert-circle": CircleAlert,
  package: Package,
  "arrow-up": ArrowUp,
  "arrow-down": ArrowDown,
  minus: Minus,
  refresh: RefreshCw,
  swap: ArrowLeftRight,
  tree: ListTree,
  table: Rows3,
  view: Eye,
  check: Check,
  clock: Clock,
  download: Download,
  mail: Mail,
  phone: Phone,
  "map-pin": MapPin,
  hash: Hash,
  currency: IndianRupee,
  attachment: Paperclip,
  link: Link2,
  "chevron-down": ChevronDown,
  upload: Upload,
};

export default function Icon({
  name,
  size = 18,
  strokeWidth = 1.7,
  className,
  style,
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const LucideComponent = ICONS[name];
  return <LucideComponent size={size} strokeWidth={strokeWidth} className={className} style={style} aria-hidden />;
}
