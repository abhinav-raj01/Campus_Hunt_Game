import { useEffect, useRef } from "preact/hooks";
import { MAP_RADIUS_M } from "../game/balance";
import { toMeters } from "../game/geo";
import { gps, heading, origin, reveals, team } from "../game/state";

/** Heading-up radar: you in the centre, teammates exact, orange circles = last reveal of hiders. */
export function MiniMap() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!,
      ctx = c.getContext("2d")!;
    const draw = () => {
      const d = window.devicePixelRatio || 1,
        S = c.clientWidth;
      if (!S) return;
      if (c.width !== Math.round(S * d)) {
        c.width = c.height = Math.round(S * d);
      }
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.clearRect(0, 0, S, S);
      const R = S / 2,
        k = (R - 6) / MAP_RADIUS_M,
        o = origin.value;
      const me = toMeters(gps.value ?? o, o),
        now = Date.now();
      ctx.save();
      ctx.beginPath();
      ctx.arc(R, R, R - 1, 0, 7);
      ctx.clip();
      ctx.fillStyle = "rgba(3,14,28,.72)";
      ctx.fillRect(0, 0, S, S);
      ctx.translate(R, R);
      ctx.rotate((-heading.value * Math.PI) / 180);
      ctx.strokeStyle = "rgba(255,255,255,.14)";
      ctx.lineWidth = 1;
      for (const r of [20, 40, 60]) {
        ctx.beginPath();
        ctx.arc(0, 0, r * k, 0, 7);
        ctx.stroke();
      }
      ctx.fillStyle = "#7FC4DE";
      ctx.font = "700 10px Orbitron, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("N", 0, -R + 14);
      const place = (dx: number, dy: number, pad: number) => {
        let x = dx * k,
          y = -dy * k;
        const m = Math.hypot(x, y),
          lim = R - pad;
        if (m > lim) {
          x *= lim / m;
          y *= lim / m;
        }
        return { x, y, clamped: m > lim };
      };
      for (const r of reveals.value) {
        // live circle, then grey "last seen" ghost
        const p = toMeters(r, o),
          pos = place(p.x - me.x, p.y - me.y, 4),
          live = now < r.expiresAt,
          radar = r.kind === "finder_radar";
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r.radiusM * k, 0, 7);
        ctx.fillStyle = live
          ? radar
            ? "rgba(56,214,255,.18)"
            : "rgba(255,61,129,.2)"
          : "rgba(185,196,212,.10)";
        ctx.fill();
        ctx.strokeStyle = live ? (radar ? "#38D6FF" : "#FF3D81") : "rgba(185,196,212,.45)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      for (const m of team.value) {
        if (!m.alive) continue;
        const p = toMeters(m, o),
          pos = place(p.x - me.x, p.y - me.y, 9);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 4, 0, 7);
        ctx.fillStyle = "#38D6FF";
        ctx.fill();
        ctx.strokeStyle = "#02060E";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
      ctx.save();
      ctx.translate(R, R); // you + view cone (always points up)
      ctx.fillStyle = "rgba(56,214,255,.2)";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R * 0.7, ((-90 - 32) * Math.PI) / 180, ((-90 + 32) * Math.PI) / 180);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#0B0F17";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(6, 7);
      ctx.lineTo(0, 3);
      ctx.lineTo(-6, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      if (!gps.value) {
        ctx.fillStyle = "#7FC4DE";
        ctx.font = "600 9px Rajdhani, system-ui";
        ctx.textAlign = "center";
        ctx.fillText("NO GPS", R, S - 16);
      }
    };
    draw();
    const id = window.setInterval(draw, 66);
    return () => clearInterval(id);
  }, []);
  return (
    <canvas
      ref={ref}
      class="minimap"
      role="img"
      aria-label="Radar"
      style="left:708px;top:12px;width:118px;height:118px"
    />
  );
}
