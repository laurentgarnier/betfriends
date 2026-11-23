/** Normalise un numéro en E.164. Renvoie null si invalide (moins de 8 ou plus de 15 chiffres). */
export function normalizePhone(raw: string): string | null {
  const s = raw.trim();
  let digits = s.replace(/\D/g, "");
  if (s.startsWith("+")) {
    // déjà international
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.length === 10 && digits.startsWith("0")) {
    digits = "33" + digits.slice(1);
  }
  if (digits.length < 8 || digits.length > 15) return null;
  return "+" + digits;
}
