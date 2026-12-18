/* REFERENCE ONLY (Account A -> Account D). Preact + TypeScript sketches of the HUD parts, matching the design canvas.
   Copy into apps/client/src/ui/hud/, adapt to your state, keep positions from docs/design/design-tokens.json.
   Colours: cyan = us, magenta = enemy/lock/FIRE. Effects: transform/opacity only. */
import { h } from 'preact';

const hexPts = (cx: number, cy: number, r: number) =>
  [0, 60, 120, 180, 240, 300].map(a => `${(cx + r * Math.cos(a * Math.PI / 180)).toFixed(1)},${(cy + r * Math.sin(a * Math.PI / 180)).toFixed(1)}`).join(' ');

/** Chamfered panel frame drawn as SVG (no clip-path, so the border stays visible). */
export const Frame = ({ w, hgt, c = 8, stroke = 'rgba(56,214,255,.6)', fill = 'rgba(3,14,28,.66)' }: { w: number; hgt: number; c?: number; stroke?: string; fill?: string }) => (
  <svg width={w} height={hgt} viewBox={`0 0 ${w} ${hgt}`} style="position:absolute;left:0;top:0" aria-hidden="true">
    <path d={`M${c} .5H${w - c}L${w - .5} ${c}V${hgt - c}L${w - c} ${hgt - .5}H${c}L.5 ${hgt - c}V${c}Z`} fill={fill} stroke={stroke} />
  </svg>
);

/** Round icon button with ring (Scope, Medic, Reload). size: 86 / 54 / 46 */
export const RingButton = ({ size, label, aria, onClick, children }: { size: number; label?: string; aria: string; onClick: () => void; children: any }) => {
  const r = size / 2;
  return (
    <button type="button" class="cb" aria-label={aria} onClick={onClick} style={`width:${size}px;height:${size}px`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style="left:0;top:0" aria-hidden="true">
        <circle cx={r} cy={r} r={r - 1} fill="rgba(3,14,28,.7)" stroke="#38D6FF" stroke-opacity=".8" />
        <circle cx={r} cy={r} r={r - 4} fill="none" stroke="#38D6FF" stroke-opacity=".5" stroke-dasharray="1.5 4.5" />
        <circle cx={r} cy={r} r={r - 9} fill="none" stroke="#38D6FF" stroke-opacity=".3" />
      </svg>
      <svg class="ic" width={size * .37} height={size * .37} viewBox="-14 -14 28 28" style={`left:${size * .315}px;top:${size * .21}px`} aria-hidden="true">{children}</svg>
      {label && <span class="mi" style={`left:0;right:0;top:${size * .65}px;text-align:center;font-size:${size > 70 ? 10 : 8}px;color:#CFF6FF`}>{label}</span>}
    </button>
  );
};

/** Squad strip: hex avatars with a tiny HP bar each. hp 0..1; low (<.35) turns magenta. */
export const Squad = ({ members }: { members: { ch: string; hp: number }[] }) => (
  <svg width="154" height="46" viewBox="0 0 154 46" role="img" aria-label="Squad health">
    {members.map((m, i) => { const cx = 17 + i * 40, col = m.hp < .35 ? '#FF3D81' : '#38D6FF'; return (
      <g key={i}>
        <polygon points={hexPts(cx, 15, 17)} fill="rgba(56,214,255,.08)" stroke={col} stroke-width="1.3" />
        <text x={cx} y="19" text-anchor="middle" fill="#fff" font-family="Orbitron" font-weight="700" font-size="11">{m.ch}</text>
        <rect x={cx - 12} y="38" width="24" height="3" fill="rgba(56,214,255,.2)" /><rect x={cx - 12} y="38" width={24 * m.hp} height="3" fill={col} />
      </g>); })}
  </svg>
);

/** One-button weapon swap (left middle). Tap = SWAP_WEAPON. Hit area is enlarged by .cb::before. */
export const WeaponSwap = ({ name, mag, reserve, slot, onSwap }: { name: string; mag: number; reserve: number; slot: 1 | 2; onSwap: () => void }) => (
  <button type="button" class="cb" onClick={onSwap} style="left:18px;top:176px;width:140px;height:38px" aria-label={`Switch weapon. Now ${name}, ${mag} of ${reserve}`}>
    <Frame w={140} hgt={38} c={7} stroke="rgba(56,214,255,.75)" fill="rgba(8,40,70,.7)" />
    <svg class="ic" width="22" height="22" viewBox="-14 -14 28 28" style="left:9px;top:8px" aria-hidden="true"><polygon points={hexPts(0, 0, 13)} stroke-opacity=".6" stroke-width="1.2" /><path d="M-6-2H5M2-5L5-2L2 1M6 3H-5M-2 0L-5 3L-2 6" stroke-width="1.6" /></svg>
    <span style="left:38px;top:6px;font-weight:700;font-size:14px;letter-spacing:.08em;line-height:1;text-transform:uppercase">{name}</span>
    <span style={`left:38px;top:26px;width:10px;height:3px;background:${slot === 1 ? '#38D6FF' : 'rgba(56,214,255,.25)'}`} />
    <span style={`left:51px;top:26px;width:10px;height:3px;background:${slot === 2 ? '#38D6FF' : 'rgba(56,214,255,.25)'}`} />
    <span style="right:12px;top:9px;line-height:1"><b class="o" style="font-size:15px">{mag}</b><span class="o" style="font-size:9px;color:#7FC4DE"> /{reserve}</span></span>
  </button>
);

/** Health: ring badge + striped slanted bar. hp 0..100. */
export const HealthBar = ({ hp }: { hp: number }) => {
  const p = Math.max(0, Math.min(100, hp)); const low = p < 35;
  return (
    <div role="meter" aria-label="Health" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} style="position:absolute;left:297px;top:340px;width:250px;height:38px">
      <svg width="38" height="38" viewBox="-19 -19 38 38" style="position:absolute;left:0;top:0" aria-hidden="true">
        <circle r="16" fill="rgba(3,14,28,.75)" stroke="#38D6FF" stroke-opacity=".25" stroke-width="2" />
        <circle r="16" fill="none" stroke={low ? '#FF3D81' : '#38D6FF'} stroke-width="2.4" stroke-dasharray={`${p * 1.005} 100.5`} transform="rotate(-90)" />
      </svg>
      <b class="o" style="position:absolute;left:0;top:0;width:38px;height:38px;display:grid;place-items:center;font-size:12px">{Math.round(p)}</b>
      <span class="mi" style="position:absolute;left:46px;top:2px;color:#CFF6FF">Health</span>
      <div style="position:absolute;left:44px;top:15px;width:190px;height:16px;border:1px solid rgba(56,214,255,.75);clip-path:polygon(0 0,100% 0,calc(100% - 10px) 100%,0 100%);background:rgba(3,14,28,.75)">
        <div class="hbar" style="position:absolute;left:3px;top:3px;right:3px;height:8px"><div class={`hfill${low ? ' low' : ''}`} style={`width:${p}%;height:100%`} /></div>
      </div>
    </div>
  );
};

/** Reticle: state = idle | spotted | locked | teammate (rules R-H3). Keep it static (no spin). */
export const Reticle = ({ state, label, dist }: { state: 'idle' | 'spotted' | 'locked' | 'teammate'; label?: string; dist?: number }) => {
  const col = state === 'teammate' ? '#38D6FF' : '#FF3D81', brackets = state !== 'idle';
  return (
    <svg width="844" height="390" viewBox="0 0 844 390" style="position:absolute;left:0;top:0;pointer-events:none" aria-hidden="true">
      {brackets && <path d="M386 150V132H404M440 132H458V150M458 238V254H440M404 254H386V238" fill="none" stroke={col} stroke-width="2" stroke-opacity={state === 'spotted' ? .5 : 1} />}
      {state === 'locked' && <text x="422" y="122" text-anchor="middle" fill={col} font-family="Orbitron" font-weight="700" font-size="10" letter-spacing="2">{label}</text>}
      {state === 'teammate' && <text x="422" y="122" text-anchor="middle" fill={col} font-family="Orbitron" font-size="10" letter-spacing="2">{label}</text>}
      {dist != null && state !== 'idle' && <text x="472" y="198" fill="#7FC4DE" font-family="Orbitron" font-size="9">{Math.round(dist)} M</text>}
      <g transform="translate(422 195)" fill="none" stroke="#DFF7FF" stroke-opacity=".8"><circle r="48" stroke-width="1.1" /><circle r="10" /><path d="M0-60V-16M0 16V60M-60 0H-16M16 0H60" stroke-width="1.1" /></g>
      <circle cx="422" cy="195" r="1.8" fill={state === 'locked' ? '#FF3D81' : '#DFF7FF'} />
    </svg>
  );
};

/* Gun: inline docs/design/assets/gun-rifle.svg at left 272, top 252 (class "rc" for recoil). Sidearm: smaller variant TODO (Account A).
   Muzzle flash layer: element with class "fl" containing the star/glow from the Firing board; toggle `go` on .hud-stage ~160 ms per FIRE.
   FIRE button: size 104 container; inner 84 px button, magenta radial gradient (#D12F72 -> #8E1B52 -> #3E0C33), hexagon outline, bullet icon,
   pulse ring ".fire-pulse" ONLY while the reticle state is "locked". FIRE is never disabled (rules R-46a). */
