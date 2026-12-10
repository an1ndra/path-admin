export function usd(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = typeof value === "string" ? Number(value) : value;
  if (Number.isNaN(n)) return "—";
  if (n === 0) return "$0";
  if (Math.abs(n) < 0.01) return `$${n.toFixed(6)}`;
  return `$${n.toFixed(2)}`;
}

export function num(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat().format(value);
}

export function ms(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${Math.round(value)}ms`;
}

/** Relative-time phrases per language; format.ts has no hook access, so read the stored choice. */
const RELATIVE: Record<string, { now: string; minutes: string; hours: string }> = {
  en: { now: "just now", minutes: "{n}m ago", hours: "{n}h ago" },
  hi: { now: "अभी-अभी", minutes: "{n} मिनट पहले", hours: "{n} घंटे पहले" },
  zh: { now: "刚刚", minutes: "{n} 分钟前", hours: "{n} 小时前" },
  ko: { now: "방금", minutes: "{n}분 전", hours: "{n}시간 전" },
  ja: { now: "たった今", minutes: "{n}分前", hours: "{n}時間前" },
};

function relativeLang(): string {
  try {
    return (typeof localStorage !== "undefined" && localStorage.getItem("path.admin.lang")) || "en";
  } catch {
    return "en";
  }
}

export function when(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  const diff = Date.now() - then;
  if (Number.isNaN(diff)) return "—";
  const phrases = RELATIVE[relativeLang()] ?? RELATIVE.en;
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return phrases.now;
  if (minutes < 60) return phrases.minutes.replace("{n}", String(minutes));
  const hours = Math.round(minutes / 60);
  if (hours < 48) return phrases.hours.replace("{n}", String(hours));
  return new Date(iso).toLocaleDateString();
}

/** Wall-clock time of a timestamp, for a "data is from 14:32:05" stamp. */
export function clock(ts: number | null | undefined): string {
  if (!ts) return "";
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
