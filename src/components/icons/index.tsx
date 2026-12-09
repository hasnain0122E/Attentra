/*
 * Attentra icon set.
 *
 * Drawn for Attentra on a 24px grid: 1.7px rounded strokes, squircle containers and a
 * solid "routing node" on the icons where a request starts or lands (arrow tails,
 * gauge pivots, notification dots). The node colour is `--icon-node` (defaults to the
 * text colour), so a section can light it in the accent colour.
 *
 * Same call signature as the previous icon package (`size`, `weight`, `color`,
 * `mirrored`, any SVG prop), so call sites only change their import.
 * Server-safe: no hooks, no client directive.
 */
import type { ReactNode, SVGProps } from "react";

export type IconWeight = "thin" | "light" | "regular" | "bold" | "fill" | "duotone";

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "ref" | "color"> {
  size?: number | string;
  weight?: IconWeight;
  color?: string;
  mirrored?: boolean;
}

type Def = {
  /** Outline: drawn in every weight; filled in "fill", tinted in "duotone" when `closed`. */
  o?: ReactNode;
  /** Detail strokes: drawn over the plate (knocked out in "fill"). */
  d?: ReactNode;
  /** Explicit plate shape for duotone/fill when it differs from the outline. */
  plate?: ReactNode;
  closed?: boolean;
  /** Solid routing node [cx, cy, r]. */
  node?: [number, number, number?];
};

const SQ = <rect x="3.5" y="3.5" width="17" height="17" rx="6" />;

function make(name: string, def: Def) {
  function AttentraIcon({
    size = 24,
    weight = "regular",
    color = "currentColor",
    mirrored = false,
    style,
    ...rest
  }: IconProps) {
    const strokeWidth = weight === "bold" ? 2.2 : weight === "thin" || weight === "light" ? 1.35 : 1.7;
    const plate = def.plate ?? (def.closed ? def.o : null);
    const filled = weight === "fill" && plate != null;
    const tinted = weight === "duotone" && plate != null;
    const knock = "var(--icon-knock, #ffffff)";
    const labelled = rest["aria-label"] != null || rest["aria-labelledby"] != null;
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden={labelled ? undefined : true}
        focusable="false"
        data-icon={name}
        style={mirrored ? { transform: "scaleX(-1)", ...style } : style}
        {...rest}
      >
        {(filled || tinted) && (
          <g fill={color} stroke="none" opacity={filled ? 1 : 0.16}>
            {plate}
          </g>
        )}
        <g stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
          {def.o}
        </g>
        {def.d && (
          <g
            stroke={filled ? knock : color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {def.d}
          </g>
        )}
        {def.node && (
          <circle
            cx={def.node[0]}
            cy={def.node[1]}
            r={def.node[2] ?? 1.6}
            fill={filled ? knock : `var(--icon-node, ${color})`}
          />
        )}
      </svg>
    );
  }
  AttentraIcon.displayName = name;
  return AttentraIcon;
}

/* ---------- Direction ---------- */
export const ArrowRight = make("ArrowRight", { o: <path d="M7 12h12M13.5 6.5 19 12l-5.5 5.5" />, node: [4, 12] });
export const ArrowLeft = make("ArrowLeft", { o: <path d="M17 12H5m5.5-5.5L5 12l5.5 5.5" />, node: [20, 12] });
export const ArrowUp = make("ArrowUp", { o: <path d="M12 17V5M6.5 10.5 12 5l5.5 5.5" />, node: [12, 20] });
export const ArrowDown = make("ArrowDown", { o: <path d="M12 7v12m-5.5-5.5L12 19l5.5-5.5" />, node: [12, 4] });
export const ArrowUpRight = make("ArrowUpRight", { o: <path d="M8 16 17.5 6.5M9.5 6.5h8V14.5" />, node: [5.6, 18.4] });
export const CaretDown = make("CaretDown", { o: <path d="M6.5 9.5 12 15l5.5-5.5" /> });
export const CaretRight = make("CaretRight", { o: <path d="M9.5 6.5 15 12l-5.5 5.5" /> });
export const ArrowsClockwise = make("ArrowsClockwise", {
  o: (
    <path d="M19.5 12a7.5 7.5 0 0 1-12.6 5.5M4.5 12a7.5 7.5 0 0 1 12.6-5.5M17.4 3.4v3.4H14M6.6 20.6v-3.4H10" />
  ),
});
export const ClockCounterClockwise = make("ClockCounterClockwise", {
  o: <path d="M4.6 12.5A7.5 7.5 0 1 0 6.8 6.6M4.4 4.2v3.4h3.4" />,
  d: <path d="M12 8.2V12l2.8 1.9" />,
  node: [12, 12, 1.3],
});
export const SignOut = make("SignOut", {
  o: <path d="M10 4.5H7a2.5 2.5 0 0 0-2.5 2.5v10A2.5 2.5 0 0 0 7 19.5h3" />,
  d: <path d="M11 12h9m-4.5-4.5L20 12l-4.5 4.5" />,
});

/* ---------- Status ---------- */
export const Check = make("Check", { o: <path d="m5 12.5 4.5 4.5L19 7.5" /> });
export const CheckCircle = make("CheckCircle", { o: SQ, closed: true, d: <path d="m8.2 12.3 2.6 2.6 5-5.4" /> });
export const X = make("X", { o: <path d="m6.5 6.5 11 11m0-11-11 11" /> });
export const Plus = make("Plus", { o: <path d="M12 5v14M5 12h14" /> });
export const WarningCircle = make("WarningCircle", { o: SQ, closed: true, d: <path d="M12 7.6v5.2" />, node: [12, 16.2, 1.2] });
export const Info = make("Info", { o: SQ, closed: true, d: <path d="M12 11v5.4" />, node: [12, 7.9, 1.2] });
export const Warning = make("Warning", {
  o: <path d="M10.3 4.6a2 2 0 0 1 3.4 0l7.1 12.4a2 2 0 0 1-1.7 3H4.9a2 2 0 0 1-1.7-3z" />,
  closed: true,
  d: <path d="M12 9.6v4.2" />,
  node: [12, 16.8, 1.15],
});
export const Prohibit = make("Prohibit", { o: <circle cx="12" cy="12" r="8.5" />, closed: true, d: <path d="m6.2 17.8 11.6-11.6" /> });
export const ShieldCheck = make("ShieldCheck", {
  o: <path d="m12 3.5 7.5 2.8v5.3c0 4.4-3 7.7-7.5 8.9-4.5-1.2-7.5-4.5-7.5-8.9V6.3z" />,
  closed: true,
  d: <path d="m8.8 12 2.2 2.2 4.3-4.5" />,
});

/* ---------- Brand & routing ---------- */
/** The Attentra mark: three routes crossing at one node. */
export const Sparkle = make("Sparkle", {
  o: <path d="M12 4v16M5.1 8l13.8 8M5.1 16l13.8-8" />,
  node: [12, 12, 2.2],
});
export const Brain = make("Brain", {
  o: (
    <>
      <circle cx="6" cy="7.5" r="2.3" />
      <circle cx="18" cy="7" r="2.3" />
      <circle cx="12" cy="18.5" r="2.3" />
    </>
  ),
  plate: (
    <>
      <circle cx="6" cy="7.5" r="2.3" />
      <circle cx="18" cy="7" r="2.3" />
      <circle cx="12" cy="18.5" r="2.3" />
    </>
  ),
  d: <path d="M8 8.6 10.6 11M15.9 8.2l-2.5 2.8M12 13.5v2.7" />,
  node: [12, 12, 1.9],
});
export const Gauge = make("Gauge", {
  o: <path d="M4.5 17a7.5 7.5 0 1 1 15 0" />,
  plate: <path d="M4.5 17a7.5 7.5 0 1 1 15 0z" />,
  d: <path d="m12 17 3.8-5M7.2 12.3l.9.6M12 9.5v1M16.8 12.3l-.4.3" />,
  node: [12, 17, 1.7],
});
export const Lightning = make("Lightning", { o: <path d="M13.5 3 5.5 13.5h6l-1 7.5 8-10.5h-6z" />, closed: true });
export const Target = make("Target", {
  o: <circle cx="12" cy="12" r="8.5" />,
  closed: true,
  d: <circle cx="12" cy="12" r="4.7" />,
  node: [12, 12, 1.8],
});
export const Funnel = make("Funnel", { o: <path d="M3.5 5h17l-6.5 7.5v6l-4 2v-8z" />, closed: true });
export const Scan = make("Scan", {
  o: <path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5" />,
  d: <path d="M7.5 12h9" />,
  node: [12, 12, 1.4],
});
export const Sliders = make("Sliders", {
  o: <path d="M4 7h8.5M17.5 7H20M4 17h2.5M11.5 17H20" />,
  d: (
    <>
      <circle cx="15" cy="7" r="2.3" />
      <circle cx="9" cy="17" r="2.3" />
    </>
  ),
  plate: (
    <>
      <circle cx="15" cy="7" r="2.3" />
      <circle cx="9" cy="17" r="2.3" />
    </>
  ),
});
export const PaperPlaneTilt = make("PaperPlaneTilt", {
  o: <path d="M20.5 3.5 3.5 10l7 3 3 7z" />,
  closed: true,
  d: <path d="m10.5 13 4-4" />,
});
export const ListMagnifyingGlass = make("ListMagnifyingGlass", {
  o: <path d="M3.5 6.5h13M3.5 11.5h6M3.5 16.5h5" />,
  d: <path d="m18.3 17.3 2.2 2.2" />,
  plate: <circle cx="15.5" cy="14.5" r="3.6" />,
  node: [15.5, 14.5, 1.2],
});
export const Stack = make("Stack", {
  o: <path d="M12 4 20.5 8.5 12 13 3.5 8.5z" />,
  closed: true,
  d: <path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5" />,
});
export const CirclesThreePlus = make("CirclesThreePlus", {
  o: (
    <>
      <circle cx="7.5" cy="7.5" r="3.5" />
      <circle cx="16.5" cy="7.5" r="3.5" />
      <circle cx="7.5" cy="16.5" r="3.5" />
    </>
  ),
  closed: true,
  d: <path d="M16.5 13.5v6m-3-3h6" />,
});
export const CloudSlash = make("CloudSlash", {
  o: <path d="M7.2 18.5h9.3a4 4 0 0 0 1.3-7.8 6 6 0 0 0-10.4-2.1 4.9 4.9 0 0 0-.2 9.9z" />,
  closed: true,
  d: <path d="m4 4 16 16" />,
});
export const Plug = make("Plug", {
  o: <path d="M6.5 7.5h11v3a5.5 5.5 0 0 1-11 0z" />,
  closed: true,
  d: <path d="M9 3.5v4M15 3.5v4M12 16v4.5" />,
});

/* ---------- Money & data ---------- */
export const CurrencyDollar = make("CurrencyDollar", {
  o: <path d="M16.4 7.6c-.8-1.4-2.4-2.1-4.4-2.1-2.6 0-4.3 1.2-4.3 3.1 0 4.4 9 2.2 9 6.6 0 2-1.9 3.3-4.7 3.3-2.2 0-4-.8-4.8-2.4M12 3.5v17" />,
});
export const Coins = make("Coins", {
  o: (
    <path d="M3.5 7c0 1.4 2.9 2.5 6.5 2.5S16.5 8.4 16.5 7 13.6 4.5 10 4.5 3.5 5.6 3.5 7zm0 0v5c0 1.4 2.9 2.5 6.5 2.5m-6.5-2.5v5c0 1.4 2.9 2.5 6.5 2.5M16.5 7v3.5" />
  ),
  d: <circle cx="16.8" cy="16" r="3.7" />,
  plate: <circle cx="16.8" cy="16" r="3.7" />,
});
export const Receipt = make("Receipt", {
  o: <path d="M6 3.5h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z" />,
  closed: true,
  d: <path d="M9 8.5h6M9 12h6M9 15.5h3.5" />,
});
export const Percent = make("Percent", {
  o: <path d="m18.5 5.5-13 13" />,
  d: (
    <>
      <circle cx="7" cy="7" r="2.4" />
      <circle cx="17" cy="17" r="2.4" />
    </>
  ),
  plate: (
    <>
      <circle cx="7" cy="7" r="2.4" />
      <circle cx="17" cy="17" r="2.4" />
    </>
  ),
});
export const ChartBar = make("ChartBar", {
  o: (
    <>
      <path d="M3.5 20.5h17" />
      <rect x="5.5" y="11" width="3" height="6.5" rx="1" />
      <rect x="10.5" y="6" width="3" height="11.5" rx="1" />
      <rect x="15.5" y="13" width="3" height="4.5" rx="1" />
    </>
  ),
  plate: (
    <>
      <rect x="5.5" y="11" width="3" height="6.5" rx="1" />
      <rect x="10.5" y="6" width="3" height="11.5" rx="1" />
      <rect x="15.5" y="13" width="3" height="4.5" rx="1" />
    </>
  ),
});
export const ChartLineUp = make("ChartLineUp", {
  o: <path d="M3.5 20.5h17" />,
  d: <path d="m4.5 16 5-5 3.5 3 5-5.5" />,
  node: [19.5, 7.4, 1.7],
});
export const ChartLineDown = make("ChartLineDown", {
  o: <path d="M3.5 20.5h17" />,
  d: <path d="m4.5 6.5 5 5 3.5-3 5 5.5" />,
  node: [19.5, 15.4, 1.7],
});
export const Database = make("Database", {
  o: (
    <path d="M4.5 6c0 1.5 3.4 2.7 7.5 2.7s7.5-1.2 7.5-2.7S16.1 3.3 12 3.3 4.5 4.5 4.5 6zm0 0v12c0 1.5 3.4 2.7 7.5 2.7s7.5-1.2 7.5-2.7V6" />
  ),
  d: <path d="M4.5 12c0 1.5 3.4 2.7 7.5 2.7s7.5-1.2 7.5-2.7" />,
  plate: <ellipse cx="12" cy="6" rx="7.5" ry="2.7" />,
});
export const Hash = make("Hash", { o: <path d="m9.5 4-2 16m9-16-2 16M4.5 9h16m-17 6h16" /> });

/* ---------- Objects ---------- */
export const Key = make("Key", {
  o: <circle cx="8" cy="15.5" r="4" />,
  closed: true,
  d: <path d="M10.9 12.6 19 4.5M16 7.5l2.5 2.5M13.8 9.7l1.9 1.9" />,
  node: [8, 15.5, 1.2],
});
export const Copy = make("Copy", {
  o: <rect x="8" y="8" width="12.5" height="12.5" rx="3" />,
  closed: true,
  d: <path d="M16 8V6.2a2.7 2.7 0 0 0-2.7-2.7H6.2a2.7 2.7 0 0 0-2.7 2.7v7.1A2.7 2.7 0 0 0 6.2 16H8" />,
});
export const MagnifyingGlass = make("MagnifyingGlass", {
  o: <circle cx="10.5" cy="10.5" r="6.2" />,
  closed: true,
  d: <path d="m15.2 15.2 5 5" />,
});
export const Buildings = make("Buildings", {
  o: <path d="M4 20.5v-14L12 3.5v17m0-11 8 2.5v8.5M3 20.5h18" />,
  d: <path d="M7.5 9v.01M7.5 12.5v.01M7.5 16v.01M15.5 14v.01M15.5 17v.01" />,
});
export const UsersThree = make("UsersThree", {
  o: (
    <>
      <circle cx="12" cy="8.5" r="3" />
      <path d="M6.5 19.5c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8" />
    </>
  ),
  d: (
    <>
      <circle cx="5.5" cy="10.5" r="2.1" />
      <circle cx="18.5" cy="10.5" r="2.1" />
      <path d="M2.5 17.5c.3-1.8 1.4-3 3-3.3m16 3.3c-.3-1.8-1.4-3-3-3.3" />
    </>
  ),
  plate: <circle cx="12" cy="8.5" r="3" />,
});
export const UserCircle = make("UserCircle", {
  o: <circle cx="12" cy="12" r="8.5" />,
  closed: true,
  d: (
    <>
      <circle cx="12" cy="10" r="3" />
      <path d="M6.8 18.2c1.2-2 3-3 5.2-3s4 1 5.2 3" />
    </>
  ),
});
export const Clock = make("Clock", {
  o: <circle cx="12" cy="12" r="8.5" />,
  closed: true,
  d: <path d="M12 7.5V12l3 2" />,
  node: [12, 12, 1.2],
});
export const Bell = make("Bell", {
  o: <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />,
  closed: true,
  d: <path d="M10 21h4" />,
  node: [18, 5.2, 2],
});
export const GearSix = make("GearSix", {
  o: <path d="m12 3.2 7.6 4.4v8.8L12 20.8l-7.6-4.4V7.6z" />,
  closed: true,
  d: <circle cx="12" cy="12" r="3" />,
});
export const GridFour = make("GridFour", {
  o: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="2" />
      <rect x="13" y="4" width="7" height="7" rx="2" />
      <rect x="4" y="13" width="7" height="7" rx="2" />
      <rect x="13" y="13" width="7" height="7" rx="2" />
    </>
  ),
  plate: <rect x="13" y="4" width="7" height="7" rx="2" />,
});
export const List = make("List", { o: <path d="M4 7h16M4 12h10M4 17h16" />, node: [18.6, 12, 1.5] });
export const Trash = make("Trash", {
  o: <path d="M4 6.5h16M9.5 6.5v-2h5v2M6 6.5l1 13.5h10l1-13.5" />,
  plate: <path d="M6 6.5h12L17 20H7z" />,
  d: <path d="M10 10.5v6M14 10.5v6" />,
});
export const TerminalWindow = make("TerminalWindow", {
  o: <rect x="3" y="4.5" width="18" height="15" rx="3.5" />,
  closed: true,
  d: <path d="m7 10 3 2.5L7 15m5.5 0H17" />,
});
export const Play = make("Play", { o: <path d="M8 5.6v12.8a.8.8 0 0 0 1.2.7l9.6-6.4a.8.8 0 0 0 0-1.4L9.2 4.9A.8.8 0 0 0 8 5.6z" />, closed: true });
export const Pause = make("Pause", {
  o: (
    <>
      <rect x="6.5" y="5" width="3.6" height="14" rx="1.3" />
      <rect x="13.9" y="5" width="3.6" height="14" rx="1.3" />
    </>
  ),
  closed: true,
});
export const BracketsCurly = make("BracketsCurly", {
  o: (
    <path d="M8.5 4.5H8A2.5 2.5 0 0 0 5.5 7v2.5c0 1.4-.9 2.5-2 2.5 1.1 0 2 1.1 2 2.5V17A2.5 2.5 0 0 0 8 19.5h.5m7-15h.5A2.5 2.5 0 0 1 18.5 7v2.5c0 1.4.9 2.5 2 2.5-1.1 0-2 1.1-2 2.5V17a2.5 2.5 0 0 1-2.5 2.5h-.5" />
  ),
  node: [12, 12, 1.6],
});
export const Code = make("Code", { o: <path d="M8.5 7 3.5 12l5 5m7-10 5 5-5 5" />, d: <path d="m13.5 5-3 14" /> });
export const EnvelopeSimple = make("EnvelopeSimple", {
  o: <rect x="3" y="5.5" width="18" height="13" rx="3" />,
  closed: true,
  d: <path d="m4.2 7.6 7.8 5.4 7.8-5.4" />,
});
export const FloppyDisk = make("FloppyDisk", {
  o: <path d="M5 3.5h11l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5z" />,
  closed: true,
  d: <path d="M7.5 3.5v5h8v-5M7.5 20.5v-6h9v6" />,
});
export const BookOpen = make("BookOpen", {
  o: <path d="M12 6.5c-2-1.6-4.8-2.2-8.5-2v13c3.7-.2 6.5.4 8.5 2 2-1.6 4.8-2.2 8.5-2v-13c-3.7-.2-6.5.4-8.5 2z" />,
  closed: true,
  d: <path d="M12 6.5v13" />,
});
export const Robot = make("Robot", {
  o: <rect x="4.5" y="8" width="15" height="11" rx="4" />,
  closed: true,
  d: <path d="M12 8V5.2M9.5 13v.6M14.5 13v.6M2.5 12.5v3m19-3v3" />,
  node: [12, 4, 1.4],
});
export const Trophy = make("Trophy", {
  o: <path d="M7.5 4.5h9V9a4.5 4.5 0 0 1-9 0z" />,
  closed: true,
  d: <path d="M7.5 6.5H5a2.5 2.5 0 0 0 2.5 4m9-4H19a2.5 2.5 0 0 1-2.5 4M12 13.5V17m-3.5 3h7m-5-3h3" />,
});
export const Command = make("Command", {
  o: (
    <path d="M9 9V6.5A2.5 2.5 0 1 0 6.5 9zm0 0h6M9 9v6m6-6V6.5A2.5 2.5 0 1 1 17.5 9zm0 0v6m0 0H9m6 0v2.5a2.5 2.5 0 1 0 2.5-2.5zm-6 0v2.5A2.5 2.5 0 1 1 6.5 15z" />
  ),
});
export const ThumbsUp = make("ThumbsUp", {
  o: <path d="M7.5 10.5 11.3 4.3c1.6 0 2.7 1.3 2.4 2.9l-.6 2.8h5.1a2 2 0 0 1 2 2.4l-1.3 6a2 2 0 0 1-2 1.6H7.5z" />,
  closed: true,
  d: <path d="M7.5 10.5V20H4.5v-9.5z" />,
});
export const ThumbsDown = make("ThumbsDown", {
  o: (
    <g transform="rotate(180 12 12)">
      <path d="M7.5 10.5 11.3 4.3c1.6 0 2.7 1.3 2.4 2.9l-.6 2.8h5.1a2 2 0 0 1 2 2.4l-1.3 6a2 2 0 0 1-2 1.6H7.5z" />
    </g>
  ),
  closed: true,
  d: (
    <g transform="rotate(180 12 12)">
      <path d="M7.5 10.5V20H4.5v-9.5z" />
    </g>
  ),
});
export const Lightbulb = make("Lightbulb", {
  o: <path d="M12 3.5a6 6 0 0 0-3.5 10.9c.4.3.5.7.5 1.2v1.9h6v-1.9c0-.5.2-.9.5-1.2A6 6 0 0 0 12 3.5z" />,
  closed: true,
  d: <path d="M10 20.5h4" />,
  node: [12, 9.5, 1.4],
});

/* ---------- Real brand marks (full colour, never redrawn) ---------- */
/** Google "G", official four-colour mark. */
export function GoogleLogo({ size = 24, weight: _weight, color: _color, mirrored: _m, ...rest }: IconProps) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 48 48" aria-hidden focusable="false" data-icon="GoogleLogo" {...rest}>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
