import type { CSSProperties, ComponentType, SVGProps } from "react";
import {
  ArrowDownToLine,
  ArrowsRotateRight,
  ArrowRotateRight,
  ArrowRightFromSquare,
  Ban,
  Bell as GravityBell,
  Boxes3,
  Calendar as GravityCalendar,
  ChartColumn,
  Check as GravityCheck,
  ChevronDown as GravityChevronDown,
  ChevronRight,
  CircleDollar,
  CircleInfo,
  Copy as GravityCopy,
  Eye as GravityEye,
  EyeSlash,
  DisplayPulse,
  Ellipsis,
  FileText as GravityFileText,
  Gear,
  Globe as GravityGlobe,
  Key,
  LayoutCells,
  LayoutSideContentLeft,
  ListTimeline,
  Lock,
  LogoGithub,
  Magnifier,
  Moon,
  PaperPlane,
  Pencil as GravityPencil,
  Person,
  PersonPlus,
  Persons,
  Play as GravityPlay,
  Plus as GravityPlus,
  Power as GravityPower,
  Pulse,
  Route as GravityRoute,
  Server as GravityServer,
  ShieldCheck as GravityShieldCheck,
  Sliders,
  Sun,
  Terminal,
  TrashBin,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";

type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;

export interface IconProps {
  size?: number | string;
  className?: string;
  style?: CSSProperties;
  "aria-hidden"?: boolean | "true" | "false";
  color?: string;
}

function gravityIcon(Icon: IconComponent) {
  return function GravityIcon({ size = 16, ...rest }: IconProps) {
    const dimension = typeof size === "number" ? size : Number.parseInt(size, 10) || 16;
    return <Icon width={dimension} height={dimension} {...rest} />;
  };
}

export const Activity = gravityIcon(Pulse);
export const BanKey = gravityIcon(Ban);
export const BarChart3 = gravityIcon(ChartColumn);
export const Bell = gravityIcon(GravityBell);
export const Boxes = gravityIcon(Boxes3);
export const Calendar = gravityIcon(GravityCalendar);
export const Check = gravityIcon(GravityCheck);
export const ChevronDown = gravityIcon(GravityChevronDown);
export const ChevronRightIcon = gravityIcon(ChevronRight);
export const CircleAlert = gravityIcon(TriangleExclamation);
export const CircleDollarIcon = gravityIcon(CircleDollar);
export const Copy = gravityIcon(GravityCopy);
export const Download = gravityIcon(ArrowDownToLine);
export const EllipsisIcon = gravityIcon(Ellipsis);
export const Eye = gravityIcon(GravityEye);
export const EyeOff = gravityIcon(EyeSlash);
export const FileText = gravityIcon(GravityFileText);
export const Globe = gravityIcon(GravityGlobe);
export const Github = gravityIcon(LogoGithub);
export const Info = gravityIcon(CircleInfo);
export const KeyRound = gravityIcon(Key);
export const Languages = gravityIcon(GravityGlobe);
export const LayoutDashboard = gravityIcon(LayoutCells);
export const MoonIcon = gravityIcon(Moon);
export const SunIcon = gravityIcon(Sun);
export const LockKeyhole = gravityIcon(Lock);
export const LogOut = gravityIcon(ArrowRightFromSquare);
export const PanelLeft = gravityIcon(LayoutSideContentLeft);
export const Pencil = gravityIcon(GravityPencil);
export const Play = gravityIcon(GravityPlay);
export const Plus = gravityIcon(GravityPlus);
export const Probe = gravityIcon(DisplayPulse);
export const Power = gravityIcon(GravityPower);
export const RefreshCw = gravityIcon(ArrowsRotateRight);
export const RotateCw = gravityIcon(ArrowRotateRight);
export const Route = gravityIcon(GravityRoute);
export const ScrollText = gravityIcon(ListTimeline);
export const Search = gravityIcon(Magnifier);
export const Send = gravityIcon(PaperPlane);
export const Server = gravityIcon(GravityServer);
export const Settings = gravityIcon(Gear);
export const ShieldCheck = gravityIcon(GravityShieldCheck);
export const SlidersHorizontal = gravityIcon(Sliders);
export const TerminalIcon = gravityIcon(Terminal);
export const Trash2 = gravityIcon(TrashBin);
export const UserPlus = gravityIcon(PersonPlus);
export const UserRound = gravityIcon(Person);
export const Users = gravityIcon(Persons);
export const X = gravityIcon(Xmark);
