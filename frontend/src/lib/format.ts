const TZ = "Europe/Paris";

function parts(iso: string, opts: Intl.DateTimeFormatOptions): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, ...opts }).formatToParts(new Date(iso))) {
    out[p.type] = p.value;
  }
  return out;
}

const HM = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;

/** "21:00" (heure de Paris). */
export function formatTime(iso: string): string {
  const p = parts(iso, HM);
  return `${p.hour}:${p.minute}`;
}

/** "sam. 29/11 · 21:00" */
export function formatKickoff(iso: string): string {
  const p = parts(iso, { weekday: "short", day: "2-digit", month: "2-digit", ...HM });
  const wd = p.weekday!.endsWith(".") ? p.weekday! : p.weekday! + ".";
  return `${wd} ${p.day}/${p.month} · ${p.hour}:${p.minute}`;
}

/** Rang ordinal : "1er", "2e", "11e". */
export function rankLabel(n: number): string {
  return n === 1 ? "1er" : `${n}e`;
}

/** "VENDREDI 28 NOVEMBRE" */
export function formatDayHeader(iso: string): string {
  const p = parts(iso, { weekday: "long", day: "numeric", month: "long" });
  return `${p.weekday} ${p.day} ${p.month}`.toLocaleUpperCase("fr-FR");
}

/** "2026-11-28" : jour civil à Paris. */
export function dayKey(iso: string): string {
  const p = parts(iso, { year: "numeric", month: "2-digit", day: "2-digit" });
  return `${p.year}-${p.month}-${p.day}`;
}

/** "+33612345678" → "+33 6 •• •• 56 78" */
export function maskPhone(e164: string): string {
  const fr = /^\+33(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(e164);
  if (fr) return `+33 ${fr[1]} •• •• ${fr[4]} ${fr[5]}`;
  const digits = e164.replace(/\D/g, "");
  return `${e164.startsWith("+") ? "+" : ""}•• •• ${digits.slice(-4, -2)} ${digits.slice(-2)}`;
}

/** Entier avec séparateur de milliers (espace fine insécable). */
export function formatPoints(n: number): string {
  return new Intl.NumberFormat("fr-FR").format(n).replace(/ /g, " ");
}

/** Initiales de l'avatar : les deux premières lettres (ou chiffres) du pseudo, en majuscules. */
export function initials(pseudo: string | null | undefined): string {
  const chars = Array.from(pseudo ?? "").filter((c) => /[\p{L}\p{N}]/u.test(c));
  return chars.length ? chars.slice(0, 2).join("").toLocaleUpperCase("fr-FR") : "?";
}
