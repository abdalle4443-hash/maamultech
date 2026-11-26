/**
 * Phase 8 — hand-rolled SVG charts for the visual report. No chart library:
 * plain SVG with a viewBox, so the charts scale to any screen width.
 * All labels and colours come from the caller; this file has no data of its own.
 */

const W = 640;
const PAD_L = 52;
const PAD_R = 12;
const PAD_T = 14;
const PAD_B = 30;

export const CHART_COLORS = {
  blue: "#2563eb",
  green: "#16a34a",
  amber: "#d97706",
  rose: "#e11d48",
  violet: "#7c3aed",
  cyan: "#0891b2",
  pink: "#db2777",
} as const;

function niceMax(max: number): number {
  if (max <= 0) return 1;
  return max * 1.1;
}

function gridTicks(max: number): number[] {
  return [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);
}

function ChartShell({
  height,
  title,
  children,
}: {
  height: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <svg
      viewBox={`0 0 ${W} ${height}`}
      className="h-auto w-full text-muted-foreground"
      role="img"
      aria-label={title}
    >
      <title>{title}</title>
      {children}
    </svg>
  );
}

function GridLines({
  height,
  yMax,
  formatValue,
}: {
  height: number;
  yMax: number;
  formatValue: (n: number) => string;
}) {
  const plotH = height - PAD_T - PAD_B;
  return (
    <>
      {gridTicks(yMax).map((v) => {
        const y = PAD_T + (1 - v / yMax) * plotH;
        return (
          <g key={v}>
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={y}
              y2={y}
              stroke="currentColor"
              strokeOpacity={0.18}
            />
            <text x={PAD_L - 6} y={y + 3} textAnchor="end" fontSize={10} fill="currentColor">
              {formatValue(v)}
            </text>
          </g>
        );
      })}
    </>
  );
}

function XLabels({ labels, height }: { labels: string[]; height: number }) {
  if (labels.length === 0) return null;
  const step = labels.length === 1 ? 0 : (W - PAD_L - PAD_R) / (labels.length - 1);
  const x = (i: number) => (labels.length === 1 ? W / 2 : PAD_L + i * step);
  // With many labels, show every other one so they do not overlap.
  const showEvery = labels.length > 8 ? 2 : 1;
  return (
    <>
      {labels.map((label, i) =>
        i % showEvery === 0 ? (
          <text
            key={label}
            x={x(i)}
            y={height - 8}
            textAnchor="middle"
            fontSize={10}
            fill="currentColor"
          >
            {label}
          </text>
        ) : null,
      )}
    </>
  );
}

/* ------------------------------- LineChart ------------------------------- */

export interface LineSeries {
  name: string;
  color: string;
  /** null = no value that month; the line breaks there. */
  values: (number | null)[];
}

export function LineChart({
  labels,
  series,
  height = 260,
  formatValue = (n: number) => String(Math.round(n)),
  title,
}: {
  labels: string[];
  series: LineSeries[];
  height?: number;
  formatValue?: (n: number) => string;
  title: string;
}) {
  const allValues = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const yMax = niceMax(Math.max(0, ...allValues));
  const plotH = height - PAD_T - PAD_B;
  const step = labels.length <= 1 ? 0 : (W - PAD_L - PAD_R) / (labels.length - 1);
  const x = (i: number) => (labels.length <= 1 ? W / 2 : PAD_L + i * step);
  const y = (v: number) => PAD_T + (1 - v / yMax) * plotH;

  /** Line segments of one series, split wherever a value is null. */
  const segments = (values: (number | null)[]) => {
    const out: { i: number; v: number }[][] = [];
    let cur: { i: number; v: number }[] = [];
    values.forEach((v, i) => {
      if (v === null) {
        if (cur.length > 0) out.push(cur);
        cur = [];
      } else {
        cur.push({ i, v });
      }
    });
    if (cur.length > 0) out.push(cur);
    return out;
  };

  const first = series[0];
  const areaPath =
    first && first.values.every((v) => v !== null) && first.values.length > 1
      ? `M ${x(0)} ${y(first.values[0]!)} ` +
        first.values.map((v, i) => `L ${x(i)} ${y(v!)}`).join(" ") +
        ` L ${x(first.values.length - 1)} ${PAD_T + plotH} L ${x(0)} ${PAD_T + plotH} Z`
      : null;

  return (
    <div>
      <ChartShell height={height} title={title}>
        <GridLines height={height} yMax={yMax} formatValue={formatValue} />
        {areaPath && first && (
          <path d={areaPath} fill={first.color} fillOpacity={0.12} stroke="none" />
        )}
        {series.map((s) => (
          <g key={s.name}>
            {segments(s.values).map((seg, si) => (
              <polyline
                key={si}
                points={seg.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {s.values.map((v, i) =>
              v === null ? null : (
                <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={s.color} />
              ),
            )}
          </g>
        ))}
        <XLabels labels={labels} height={height} />
      </ChartShell>
      <div className="mt-1 flex flex-wrap gap-4 text-xs font-semibold">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block size-3 rounded-full"
              style={{ backgroundColor: s.color }}
            />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------- DonutChart ------------------------------ */

export interface DonutSegment {
  label: string;
  color: string;
  value: number;
}

export function DonutChart({
  segments,
  centerLabel,
  centerValue,
  title,
}: {
  segments: DonutSegment[];
  centerLabel: string;
  centerValue: string;
  title: string;
}) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  const r = 70;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg
        viewBox="0 0 200 200"
        className="h-44 w-44 shrink-0 text-muted-foreground"
        role="img"
        aria-label={title}
      >
        <title>{title}</title>
        {total <= 0 ? (
          <circle
            cx={100}
            cy={100}
            r={r}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.2}
            strokeWidth={26}
          />
        ) : (
          segments.map((s) => {
            const len = total === 0 ? 0 : (s.value / total) * c;
            const el = (
              <circle
                key={s.label}
                cx={100}
                cy={100}
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth={26}
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 100 100)"
              />
            );
            offset += len;
            return el;
          })
        )}
        <text x={100} y={96} textAnchor="middle" fontSize={26} fontWeight={800} fill="currentColor">
          {centerValue}
        </text>
        <text x={100} y={118} textAnchor="middle" fontSize={12} fill="currentColor">
          {centerLabel}
        </text>
      </svg>
      <ul className="space-y-1 text-sm">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            <span
              className="inline-block size-3 shrink-0 rounded-full"
              style={{ backgroundColor: s.color }}
            />
            <span className="font-semibold">{s.label}</span>
            <span className="text-muted-foreground">
              {s.value} ({total === 0 ? 0 : Math.round((s.value / total) * 100)}%)
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------- BarChart -------------------------------- */

export interface BarDatum {
  label: string;
  /** null = no value; the bar is empty and shows "—". */
  value: number | null;
}

export function BarChart({
  data,
  color = CHART_COLORS.blue,
  height = 260,
  formatValue = (n: number) => `${n}%`,
  title,
}: {
  data: BarDatum[];
  color?: string;
  height?: number;
  formatValue?: (n: number) => string;
  title: string;
}) {
  const values = data.map((d) => d.value ?? 0);
  const yMax = niceMax(Math.max(0, ...values));
  const plotH = height - PAD_T - PAD_B;
  const step = data.length === 0 ? 0 : (W - PAD_L - PAD_R) / data.length;
  const barW = Math.min(56, step * 0.6);
  const y = (v: number) => PAD_T + (1 - v / yMax) * plotH;
  return (
    <ChartShell height={height} title={title}>
      <GridLines height={height} yMax={yMax} formatValue={formatValue} />
      {data.map((d, i) => {
        const cx = PAD_L + step * i + step / 2;
        const v = d.value ?? 0;
        return (
          <g key={d.label}>
            {d.value !== null && (
              <rect
                x={cx - barW / 2}
                y={y(v)}
                width={barW}
                height={PAD_T + plotH - y(v)}
                rx={3}
                fill={color}
              />
            )}
            <text
              x={cx}
              y={d.value === null ? PAD_T + plotH - 4 : y(v) - 5}
              textAnchor="middle"
              fontSize={11}
              fontWeight={700}
              fill="currentColor"
            >
              {d.value === null ? "—" : formatValue(d.value)}
            </text>
            <text
              x={cx}
              y={PAD_T + plotH + 18}
              textAnchor="middle"
              fontSize={10}
              fill="currentColor"
            >
              {d.label}
            </text>
          </g>
        );
      })}
    </ChartShell>
  );
}
