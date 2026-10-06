import React, { memo } from 'react';
import * as Lucide from 'lucide-react-native';

import { palette } from '@theme/colors';
import { s } from '@theme/metrics';

/**
 * Single icon entry point for the app.
 *
 * `admin-mobile-app.html` renders every icon through Lucide
 * (`<i data-lucide="truck">` + `lucide.createIcons()`), so `lucide-react-native`
 * draws the exact same vector paths. The stylesheet's
 * `[data-lucide] { stroke-width:2 }` is mirrored by the default below.
 */
export type IconName = keyof typeof iconMap;

const iconMap = {
  activity: Lucide.Activity,
  'alert-circle': Lucide.AlertCircle,
  'alert-triangle': Lucide.AlertTriangle,
  'arrow-right': Lucide.ArrowRight,
  'arrow-up-down': Lucide.ArrowUpDown,
  'arrow-up-right': Lucide.ArrowUpRight,
  'badge-check': Lucide.BadgeCheck,
  ban: Lucide.Ban,
  'battery-full': Lucide.BatteryFull,
  bell: Lucide.Bell,
  'bell-off': Lucide.BellOff,
  'bell-ring': Lucide.BellRing,
  'building-2': Lucide.Building2,
  'calendar-days': Lucide.CalendarDays,
  camera: Lucide.Camera,
  check: Lucide.Check,
  'check-circle-2': Lucide.CheckCircle2,
  circle: Lucide.Circle,
  'chevron-down': Lucide.ChevronDown,
  'chevron-left': Lucide.ChevronLeft,
  'chevron-right': Lucide.ChevronRight,
  'clipboard-check': Lucide.ClipboardCheck,
  'clipboard-list': Lucide.ClipboardList,
  clock: Lucide.Clock,
  'credit-card': Lucide.CreditCard,
  crown: Lucide.Crown,
  download: Lucide.Download,
  'edit-3': Lucide.Edit3,
  'ellipsis-vertical': Lucide.EllipsisVertical,
  expand: Lucide.Expand,
  'external-link': Lucide.ExternalLink,
  eye: Lucide.Eye,
  'eye-off': Lucide.EyeOff,
  'file-check': Lucide.FileCheck,
  'file-pen': Lucide.FilePen,
  'file-plus': Lucide.FilePlus,
  'file-text': Lucide.FileText,
  'file-x-2': Lucide.FileX2,
  fingerprint: Lucide.Fingerprint,
  flag: Lucide.Flag,
  gauge: Lucide.Gauge,
  'folder-archive': Lucide.FolderArchive,
  headphones: Lucide.Headphones,
  history: Lucide.History,
  home: Lucide.Home,
  'id-card': Lucide.IdCard,
  'key-round': Lucide.KeyRound,
  image: Lucide.Image,
  'layout-dashboard': Lucide.LayoutDashboard,
  layers: Lucide.Layers,
  leaf: Lucide.Leaf,
  list: Lucide.List,
  'locate-fixed': Lucide.LocateFixed,
  lock: Lucide.Lock,
  'log-in': Lucide.LogIn,
  'log-out': Lucide.LogOut,
  mail: Lucide.Mail,
  map: Lucide.Map,
  'map-pin': Lucide.MapPin,
  'maximize-2': Lucide.Maximize2,
  menu: Lucide.Menu,
  'message-circle': Lucide.MessageCircle,
  'message-square-text': Lucide.MessageSquareText,
  navigation: Lucide.Navigation,
  'navigation-2': Lucide.Navigation2,
  'package-check': Lucide.PackageCheck,
  'package-plus': Lucide.PackagePlus,
  'package-search': Lucide.PackageSearch,
  'parking-circle': Lucide.ParkingCircle,
  pause: Lucide.Pause,
  pencil: Lucide.Pencil,
  phone: Lucide.Phone,
  play: Lucide.Play,
  plug: Lucide.Plug,
  minus: Lucide.Minus,
  plus: Lucide.Plus,
  'plus-circle': Lucide.PlusCircle,
  'qr-code': Lucide.QrCode,
  receipt: Lucide.Receipt,
  'refresh-cw': Lucide.RefreshCw,
  'rotate-ccw': Lucide.RotateCcw,
  route: Lucide.Route,
  'scroll-text': Lucide.ScrollText,
  search: Lucide.Search,
  send: Lucide.Send,
  'share-2': Lucide.Share2,
  shield: Lucide.Shield,
  'shield-alert': Lucide.ShieldAlert,
  'shield-check': Lucide.ShieldCheck,
  'shield-off': Lucide.ShieldOff,
  'shield-user': Lucide.ShieldUser,
  signal: Lucide.Signal,
  'skip-forward': Lucide.SkipForward,
  smartphone: Lucide.Smartphone,
  star: Lucide.Star,
  tag: Lucide.Tag,
  'trash-2': Lucide.Trash2,
  truck: Lucide.Truck,
  upload: Lucide.Upload,
  'upload-cloud': Lucide.UploadCloud,
  user: Lucide.User,
  'user-check': Lucide.UserCheck,
  'user-cog': Lucide.UserCog,
  'user-plus': Lucide.UserPlus,
  'user-pen': Lucide.UserPen,
  users: Lucide.Users,
  'user-x': Lucide.UserX,
  warehouse: Lucide.Warehouse,
  'wand-sparkles': Lucide.WandSparkles,
  wifi: Lucide.Wifi,
  'wifi-off': Lucide.WifiOff,
  x: Lucide.X,
} as const;

export type IconProps = {
  name: IconName;
  /** CSS px on the 310pt design canvas — scaled to the device automatically. */
  size?: number;
  color?: string;
  /** `stroke-width` from the HTML. Defaults to the global `2`. */
  strokeWidth?: number;
  /** Lucide's `fill` (only `star` uses it in the reference). */
  fill?: string;
};

const IconComponent: React.FC<IconProps> = ({
  name,
  size = 16,
  color = palette.navy,
  strokeWidth = 2,
  fill = 'none',
}) => {
  const Glyph = iconMap[name];
  if (!Glyph) {
    return null;
  }
  return <Glyph size={s(size)} color={color} strokeWidth={strokeWidth} fill={fill} />;
};

export const Icon = memo(IconComponent);
Icon.displayName = 'Icon';
