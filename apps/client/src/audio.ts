// Tiny WebAudio synth so the game has feedback with zero asset files.
let ctx: AudioContext | null = null;
export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
  } catch {
    /* no audio */
  }
}
function tone(
  freq: number,
  end: number,
  ms: number,
  type: OscillatorType = "square",
  vol = 0.12,
  delay = 0,
) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay,
    o = ctx.createOscillator(),
    g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, end), t0 + ms / 1000);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + ms / 1000);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + ms / 1000 + 0.02);
}
export const sfx = {
  fire: () => {
    tone(1100, 180, 140, "sawtooth", 0.14);
    tone(300, 80, 120, "square", 0.08);
  },
  hit: () => tone(1500, 1500, 60, "triangle", 0.16),
  kill: () => {
    tone(900, 900, 70, "triangle", 0.16);
    tone(1350, 1350, 110, "triangle", 0.16, 0.08);
  },
  damage: () => {
    tone(160, 60, 260, "sawtooth", 0.2);
    tone(90, 50, 300, "square", 0.12);
  },
  reload: () => {
    tone(500, 400, 50, "square", 0.08);
    tone(700, 600, 60, "square", 0.08, 1.0);
  },
  empty: () => tone(240, 200, 50, "square", 0.1),
  heal: () => {
    tone(520, 780, 160, "sine", 0.12);
    tone(780, 1040, 180, "sine", 0.1, 0.15);
  },
  switch: () => tone(380, 520, 70, "square", 0.07),
};
export const buzz = (pattern: number | number[]) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* iOS: unsupported */
  }
};
