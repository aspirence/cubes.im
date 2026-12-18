/**
 * Probation ki tareekhein.
 *
 * Screen se alag rakha hai kyunki "kab khatam hogi" aur "kitne din baaki hain"
 * kisi ki naukri pakki hone ki tareekh hai — React ke bina check ho sake, aur
 * ek hi jagah se nikle.
 *
 * Koi dependency nahi: date sirf `YYYY-MM-DD` string hai, aur hisaab UTC me
 * hota hai, taaki machine ka timezone jawab na badal de.
 */

/** `YYYY-MM-DD` ko din-ke-number me badalta hai (UTC epoch days). */
function epochDay(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  const [, y, mo, d] = m;
  return Date.UTC(Number(y), Number(mo) - 1, Number(d)) / 86400000;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * `iso` me itne mahine jodta hai, mahine ke aakhiri din par rok kar.
 *
 * 31 January + 1 month = 28 February, 3 March nahi. JavaScript ka apna
 * `setMonth` agle mahine me chhalaang laga deta hai, aur tab kisi ka
 * probation ek-do din aage khisak jaata — isi liye yahan clamp kiya hai.
 */
export function addMonths(iso: string, months: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const day = Number(m[3]);
  const total = mo + Math.trunc(months);
  const ty = y + Math.floor(total / 12);
  const tm = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${ty}-${pad(tm + 1)}-${pad(Math.min(day, lastDay))}`;
}

/** `from` se `to` tak kitne din. Peeche ki tareekh par negative. */
export function daysBetween(from: string, to: string): number | null {
  const a = epochDay(from);
  const b = epochDay(to);
  if (a === null || b === null) return null;
  return b - a;
}

export type ProbationWindow = {
  /** Probation kis din khatam hogi, ya null jab DOJ hi nahi hai. */
  endsOn: string | null;
  /** Aaj se kitne din baaki. Khatam ho chuki ho to negative. */
  daysLeft: number | null;
};

/**
 * Joining date + period se probation ki aakhiri tareekh.
 *
 * DOJ khali ho to jawab `null` hai, "aaj" nahi: screen par us employee ke
 * aage "DOJ chahiye" likha jaata hai, warna aadhi list aaj ki tareekh par
 * khatam hoti dikhti.
 */
export function probationWindow(
  start: string | null | undefined,
  months: number | null | undefined,
  today: string,
): ProbationWindow {
  if (!start) return { endsOn: null, daysLeft: null };
  const endsOn = addMonths(start, Number(months ?? 0));
  if (!endsOn) return { endsOn: null, daysLeft: null };
  return { endsOn, daysLeft: daysBetween(today, endsOn) };
}

/** Kitne log kis status par hain — KPI tiles ke liye. */
export function countByStatus<T>(
  rows: T[],
  statusOf: (row: T) => string,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    const s = statusOf(row);
    out[s] = (out[s] ?? 0) + 1;
  }
  return out;
}
