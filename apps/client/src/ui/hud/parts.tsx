import type { ComponentChildren } from "preact";

// Adapted from docs/design/reskin/reference-components.tsx (Account A). Positions come from design-tokens.json.
const hexPts = (cx: number, cy: number, r: number) =>
  [0, 60, 120, 180, 240, 300]
    .map(
      (a) =>
        `${(cx + r * Math.cos((a * Math.PI) / 180)).toFixed(1)},${(cy + r * Math.sin((a * Math.PI) / 180)).toFixed(1)}`,
    )
    .join(" ");

/** Chamfered panel frame drawn as SVG (no clip-path, so the border stays visible). */
/**
 * Edge-anchored, --k-scaled box (Account A's hud-fullscreen fix). `h`: anchor to the left edge, right edge or centre;
 * `v`: top, bottom or middle. x / y are the design offsets (844 x 390 tokens) from that edge, in design px.
 * --k = screen height / 390 (set in Hud.tsx), so parts keep their size and hug the real screen edges on any phone shape.
 */
export const Anchor = ({
  h,
  v = "t",
  x = 0,
  y = 0,
  w,
  hgt,
  children,
}: {
  h: "l" | "r" | "c";
  v?: "t" | "b" | "m";
  x?: number;
  y?: number;
  w: number;
  hgt: number;
  children: ComponentChildren;
}) => (
  <div class={`pa pa-${h}${v}`} style={`--x:${x}px;--y:${y}px;width:${w}px;height:${hgt}px`}>
    {children}
  </div>
);

export const Frame = ({
  w,
  hgt,
  c = 8,
  stroke = "rgba(56,214,255,.6)",
  fill = "rgba(3,14,28,.66)",
}: {
  w: number;
  hgt: number;
  c?: number;
  stroke?: string;
  fill?: string;
}) => (
  <svg
    width={w}
    height={hgt}
    viewBox={`0 0 ${w} ${hgt}`}
    style="position:absolute;left:0;top:0"
    aria-hidden="true"
  >
    <path
      d={`M${c} .5H${w - c}L${w - 0.5} ${c}V${hgt - c}L${w - c} ${hgt - 0.5}H${c}L.5 ${hgt - c}V${c}Z`}
      fill={fill}
      stroke={stroke}
    />
  </svg>
);

type Handlers = {
  onPointerDown?: (e: PointerEvent) => void;
  onPointerMove?: (e: PointerEvent) => void;
  onPointerUp?: (e: PointerEvent) => void;
  onPointerCancel?: (e: PointerEvent) => void;
};

/** Round icon button with ring (Scope 86, Medic 54, Reload 46). `fill` (0..1) draws a transform-only progress disc. */
export const RingButton = ({
  size,
  label,
  aria,
  active,
  badge,
  children,
  handlers,
}: {
  size: number;
  label?: string;
  aria: string;
  active?: boolean;
  badge?: number | string;
  children: ComponentChildren;
  handlers: Handlers;
}) => {
  const r = size / 2;
  return (
    <button
      type="button"
      class={`cb ring ${active ? "on" : ""}`}
      aria-label={aria}
      aria-pressed={active}
      style={`left:0;top:0;width:${size}px;height:${size}px`}
      {...handlers}
    >
      <i class="pfill" style={`left:9px;top:9px;width:${size - 18}px;height:${size - 18}px`} />
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        style="left:0;top:0"
        aria-hidden="true"
      >
        <circle
          cx={r}
          cy={r}
          r={r - 1}
          fill="rgba(3,14,28,.7)"
          stroke="#38D6FF"
          stroke-opacity=".8"
        />
        <circle
          cx={r}
          cy={r}
          r={r - 4}
          fill="none"
          stroke="#38D6FF"
          stroke-opacity=".5"
          stroke-dasharray="1.5 4.5"
        />
        <circle cx={r} cy={r} r={r - 9} fill="none" stroke="#38D6FF" stroke-opacity=".3" />
      </svg>
      <svg
        class="ic"
        width={size * 0.37}
        height={size * 0.37}
        viewBox="-14 -14 28 28"
        style={`left:${size * 0.315}px;top:${size * 0.21}px`}
        aria-hidden="true"
      >
        {children}
      </svg>
      {label && (
        <span
          class="mi"
          style={`left:0;right:0;top:${size * 0.65}px;text-align:center;font-size:${size > 70 ? 10 : 8}px;color:#CFF6FF`}
        >
          {label}
        </span>
      )}
      {badge !== undefined && (
        <span class="o badge" style="right:-4px;top:-4px">
          {badge}
        </span>
      )}
    </button>
  );
};

/** Squad strip: hex avatars with a tiny HP bar each. hp 0..1; below .35 turns magenta. */
export const Squad = ({ members }: { members: { ch: string; hp: number }[] }) => (
  <svg
    width="154"
    height="46"
    viewBox="0 0 154 46"
    role="img"
    aria-label="Squad health"
    style="position:absolute;left:0;top:0"
  >
    {members.slice(0, 4).map((m, i) => {
      const cx = 17 + i * 40,
        col = m.hp < 0.35 ? "#FF3D81" : "#38D6FF";
      return (
        <g key={i}>
          <polygon
            points={hexPts(cx, 15, 17)}
            fill="rgba(56,214,255,.08)"
            stroke={col}
            stroke-width="1.3"
          />
          <text
            x={cx}
            y="19"
            text-anchor="middle"
            fill="#fff"
            font-family="Orbitron, system-ui, sans-serif"
            font-weight="700"
            font-size="11"
          >
            {m.ch}
          </text>
          <rect x={cx - 12} y="38" width="24" height="3" fill="rgba(56,214,255,.2)" />
          <rect
            x={cx - 12}
            y="38"
            width={24 * Math.max(0, Math.min(1, m.hp))}
            height="3"
            fill={col}
          />
        </g>
      );
    })}
  </svg>
);

/** One-button weapon swap (left middle). Tap = SWAP_WEAPON. The 48 px hit area comes from .cb::before. */
export const WeaponSwap = ({
  name,
  mag,
  reserve,
  slot,
  onSwap,
}: {
  name: string;
  mag: number;
  reserve: number;
  slot: 1 | 2;
  onSwap: () => void;
}) => (
  <button
    type="button"
    class="cb"
    onPointerDown={(e) => {
      e.preventDefault();
      onSwap();
    }}
    style="left:0;top:0;width:140px;height:38px"
    aria-label={`Switch weapon. Now ${name}, ${mag} of ${reserve}`}
  >
    <Frame w={140} hgt={38} c={7} stroke="rgba(56,214,255,.75)" fill="rgba(8,40,70,.7)" />
    <svg
      class="ic"
      width="22"
      height="22"
      viewBox="-14 -14 28 28"
      style="left:9px;top:8px"
      aria-hidden="true"
    >
      <polygon points={hexPts(0, 0, 13)} stroke-opacity=".6" stroke-width="1.2" />
      <path d="M-6-2H5M2-5L5-2L2 1M6 3H-5M-2 0L-5 3L-2 6" stroke-width="1.6" />
    </svg>
    <span style="left:38px;top:6px;font-weight:700;font-size:14px;letter-spacing:.08em;line-height:1;text-transform:uppercase">
      {name}
    </span>
    <span
      style={`left:38px;top:26px;width:10px;height:3px;background:${slot === 1 ? "#38D6FF" : "rgba(56,214,255,.25)"}`}
    />
    <span
      style={`left:51px;top:26px;width:10px;height:3px;background:${slot === 2 ? "#38D6FF" : "rgba(56,214,255,.25)"}`}
    />
    <span style="right:12px;top:9px;line-height:1">
      <b class="o" style={`font-size:15px;color:${mag === 0 ? "#FF3D81" : "inherit"}`}>
        {mag}
      </b>
      <span class="o" style="font-size:9px;color:#7FC4DE">
        {" "}
        /{reserve}
      </span>
    </span>
  </button>
);

/** Health: ring badge + striped slanted bar. hp 0..100; below 35 turns magenta. The bar fill uses scaleX (transform only). */
export const HealthBar = ({ hp }: { hp: number }) => {
  const p = Math.max(0, Math.min(100, hp)),
    low = p < 35;
  return (
    <div
      role="meter"
      aria-label="Health"
      aria-valuenow={Math.round(p)}
      aria-valuemin={0}
      aria-valuemax={100}
      style="position:absolute;left:0;top:0;width:250px;height:38px"
    >
      <svg
        width="38"
        height="38"
        viewBox="-19 -19 38 38"
        style="position:absolute;left:0;top:0"
        aria-hidden="true"
      >
        <circle
          r="16"
          fill="rgba(3,14,28,.75)"
          stroke="#38D6FF"
          stroke-opacity=".25"
          stroke-width="2"
        />
        <circle
          r="16"
          fill="none"
          stroke={low ? "#FF3D81" : "#38D6FF"}
          stroke-width="2.4"
          stroke-dasharray={`${p * 1.005} 100.5`}
          transform="rotate(-90)"
        />
      </svg>
      <b
        class="o"
        style="position:absolute;left:0;top:0;width:38px;height:38px;display:grid;place-items:center;font-size:12px"
      >
        {Math.round(p)}
      </b>
      <span class="mi" style="position:absolute;left:46px;top:2px;color:#CFF6FF">
        Health
      </span>
      <div style="position:absolute;left:44px;top:15px;width:190px;height:16px;border:1px solid rgba(56,214,255,.75);clip-path:polygon(0 0,100% 0,calc(100% - 10px) 100%,0 100%);background:rgba(3,14,28,.75)">
        <div class="hbar" style="position:absolute;left:3px;top:3px;right:3px;height:8px">
          <div
            class={`hfill${low ? " low" : ""}`}
            style={`width:100%;height:100%;transform:scaleX(${p / 100});transform-origin:left center`}
          />
        </div>
      </div>
    </div>
  );
};

export type ReticleState = "idle" | "spotted" | "locked" | "teammate";
/** Reticle (rules R-H3). Static: no spin. Centre of the 844 x 390 stage = centre of the camera. */
export const Reticle = ({
  state,
  label,
  dist,
}: {
  state: ReticleState;
  label?: string;
  dist?: number | null;
}) => {
  const col = state === "teammate" ? "#38D6FF" : "#FF3D81",
    brackets = state !== "idle";
  return (
    <svg
      width="240"
      height="240"
      viewBox="302 75 240 240"
      style="position:absolute;left:0;top:0;pointer-events:none"
      aria-hidden="true"
    >
      {brackets && (
        <path
          d="M386 150V132H404M440 132H458V150M458 238V254H440M404 254H386V238"
          fill="none"
          stroke={col}
          stroke-width="2"
          stroke-opacity={state === "spotted" ? 0.5 : 1}
        />
      )}
      {(state === "locked" || state === "teammate") && (
        <text
          x="422"
          y="122"
          text-anchor="middle"
          fill={col}
          font-family="Orbitron, system-ui, sans-serif"
          font-weight="700"
          font-size="10"
          letter-spacing="2"
        >
          {label}
        </text>
      )}
      {dist != null && state !== "idle" && (
        <text
          x="472"
          y="198"
          fill="#7FC4DE"
          font-family="Orbitron, system-ui, sans-serif"
          font-size="9"
        >
          {Math.round(dist)} M
        </text>
      )}
      <g transform="translate(422 195)" fill="none" stroke="#DFF7FF" stroke-opacity=".8">
        <circle r="48" stroke-width="1.1" />
        <circle r="10" />
        <path d="M0-60V-16M0 16V60M-60 0H-16M16 0H60" stroke-width="1.1" />
      </g>
      <circle cx="422" cy="195" r="1.8" fill={state === "locked" ? "#FF3D81" : "#DFF7FF"} />
    </svg>
  );
};

export const Icons = {
  scope: (
    <>
      <circle r="7" />
      <path d="M0-12V-4M0 4V12M-12 0H-4M4 0H12" />
    </>
  ),
  medic: <path d="M-3-10H3V-3H10V3H3V10H-3V3H-10V-3H-3Z" />,
  reload: (
    <>
      <path d="M8-3A8 8 0 1 0 7 6" />
      <path d="M9-9V-2H2" />
    </>
  ),
};
