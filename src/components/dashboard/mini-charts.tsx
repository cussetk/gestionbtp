/**
 * Petits graphiques des tuiles du tableau de bord, dessinés côté serveur et animés en CSS
 * (tracé de la courbe, remplissage des barres et des anneaux). Décoratifs : les chiffres
 * exacts sont écrits dans la tuile, les graphiques sont donc masqués aux lecteurs d'écran.
 */
import { cx } from "../ui";

const W = 240;

/** Courbe lissée d'une série (ex. 12 derniers mois), tracée à l'affichage. */
export function Sparkline({ values, height = 40, dashed = false, className }: { values: number[]; height?: number; dashed?: boolean; className?: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pad = 4;
  const pts = values.map((v, i) => [(i * W) / (values.length - 1), max === min ? height - pad : pad + (height - pad * 2) * (1 - (v - min) / span)] as const);
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2;
    d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }
  const last = pts[pts.length - 1];
  const id = `sp${Math.abs(values.reduce((h, v) => (h * 31 + v) | 0, values.length))}`;
  return (
    // Courbe révélée de gauche à droite (découpe animée) : fiable quelle que soit la largeur affichée.
    <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className={cx("anim-reveal mt-3 block h-10 w-full overflow-visible", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}l`} x1="0" x2="1">
          <stop offset="0" stopColor="#35c2f0" />
          <stop offset="1" stopColor="#0b74a8" />
        </linearGradient>
        <linearGradient id={`${id}a`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#35c2f0" stopOpacity="0.22" />
          <stop offset="1" stopColor="#35c2f0" stopOpacity="0" />
        </linearGradient>
      </defs>
      {!dashed && <path d={`${d} L${W},${height} L0,${height} Z`} fill={`url(#${id}a)`} />}
      <path
        d={d}
        fill="none"
        stroke={`url(#${id}l)`}
        strokeWidth="2.2"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        strokeDasharray={dashed ? "4 4" : undefined}
      />
      <circle cx={last[0]} cy={last[1]} r="3.5" fill="#0b74a8" stroke="#fff" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Barre de répartition (ex. à échéance / en retard), qui se remplit de gauche à droite. */
export function SplitBar({ parts }: { parts: { value: number; color: string; label: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (total <= 0) return null;
  return (
    <div aria-hidden="true" className="mt-3">
      <div className="flex h-2 overflow-hidden rounded-full bg-slate-200/70">
        <div className="anim-width flex h-full w-full gap-0.5">
          {parts
            .filter((p) => p.value > 0)
            .map((p) => (
              <span key={p.label} className="h-full rounded-full" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
            ))}
        </div>
      </div>
      <div className="mt-1.5 flex gap-3 text-xs text-slate-500">
        {parts
          .filter((p) => p.value > 0)
          .map((p) => (
            <span key={p.label} className="flex items-center gap-1.5">
              <span className="size-2 rounded-sm" style={{ background: p.color }} />
              {p.label}
            </span>
          ))}
      </div>
    </div>
  );
}

/** Anneau de pourcentage, tracé à l'affichage. */
export function Ring({ pct, size = 52 }: { pct: number; size?: number }) {
  const r = size / 2 - 5;
  const arc = Math.max(0, Math.min(pct, 100)) / 100;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90" aria-hidden="true">
      <defs>
        <linearGradient id="ring-g" x1="0" x2="1">
          <stop offset="0" stopColor="#35c2f0" />
          <stop offset="1" stopColor="#0b74a8" />
        </linearGradient>
      </defs>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(15 60 110 / 0.08)" strokeWidth="6" />
      {arc > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#ring-g)"
          strokeWidth="6"
          strokeLinecap="round"
          pathLength={1}
          className="anim-draw"
          style={{ strokeDasharray: `${arc} 1`, "--len": arc } as React.CSSProperties}
        />
      )}
    </svg>
  );
}
