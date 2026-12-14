import type { CountItem } from '@dv/shared';

/**
 * Minimal, accessible charts for the admin dashboard.
 * Single hue (brand blue) for every magnitude chart: colour never carries identity,
 * so there is no categorical palette to validate. Values are also present as text.
 */

const BAR = '#2a7fc0';

/** Horizontal bar list: label, thin bar (4px rounded end), value. */
export function BarList({ items, emptyText = 'No data yet', note }: { items: CountItem[]; emptyText?: string; note?: string }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  if (!items.some((i) => i.count > 0)) return <p className="py-4 text-sm text-slate-500">{emptyText}</p>;
  return (
    <div>
      <ul className="space-y-2.5">
        {items.map((i) => (
          <li key={i.key} className="grid grid-cols-[minmax(0,10rem)_1fr_2.5rem] items-center gap-3 text-sm" title={`${i.label}: ${i.count}`}>
            <span className="truncate text-slate-600">{i.label}</span>
            <span className="h-2.5 rounded-r bg-slate-100" aria-hidden>
              <span className="block h-full rounded-r" style={{ width: `${(i.count / max) * 100}%`, background: BAR }} />
            </span>
            <span className="text-right font-semibold tabular-nums text-slate-800">{i.count}</span>
          </li>
        ))}
      </ul>
      {note && <p className="mt-3 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

/** Daily column chart (one series) with a recessive baseline, hover tooltips and first/last date labels. */
export function DailyColumns({ data, label }: { data: { date: string; count: number }[]; label: string }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const total = data.reduce((n, d) => n + d.count, 0);
  const W = 600;
  const H = 120;
  const gap = 2;
  const bw = W / data.length - gap;
  const fmt = (d: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${d}T00:00:00Z`));
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H + 18}`} className="h-36 w-full" role="img" aria-label={`${label}: ${total} in the last ${data.length} days`}>
        <line x1={0} x2={W} y1={H} y2={H} stroke="#e2e8f0" strokeWidth={1} />
        {data.map((d, i) => {
          const h = d.count === 0 ? 0 : Math.max(3, (d.count / max) * (H - 8));
          const x = i * (bw + gap);
          return (
            <g key={d.date}>
              <title>{`${fmt(d.date)}: ${d.count}`}</title>
              {/* Full-height transparent hit target, larger than the mark. */}
              <rect x={x} y={0} width={bw + gap} height={H} fill="transparent" />
              {h > 0 && <rect x={x} y={H - h} width={bw} height={h} rx={Math.min(4, bw / 2)} fill={BAR} />}
            </g>
          );
        })}
        <text x={0} y={H + 14} fontSize={11} fill="#64748b">{fmt(data[0]!.date)}</text>
        <text x={W} y={H + 14} fontSize={11} fill="#64748b" textAnchor="end">{fmt(data.at(-1)!.date)}</text>
      </svg>
      <figcaption className="mt-1 text-xs text-slate-500">
        {total} in the last {data.length} days · peak {max === 1 && total === 0 ? 0 : max} per day · hover a column for the exact count
      </figcaption>
    </figure>
  );
}

/** Proportion meter for a single headline ratio (e.g. slot utilisation). */
export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max ? Math.round((value / max) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-2xl font-bold text-brand-navy">{pct}%</span>
        <span className="text-sm text-slate-500">{value} of {max} seats</span>
      </div>
      <div className="mt-2 h-2.5 rounded bg-slate-100" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
        <div className="h-full rounded" style={{ width: `${pct}%`, background: BAR }} />
      </div>
    </div>
  );
}
