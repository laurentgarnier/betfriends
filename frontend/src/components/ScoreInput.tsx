const VALID = /^\d{1,2}$/;

/**
 * Après la saisie d'un premier chiffre, le curseur passe à la case de score suivante de la page
 * (extérieur, puis domicile du match suivant). Pour un score à deux chiffres, on revient sur la case et on la
 * touche une 2e fois (la 1re sélectionne la valeur) : le second chiffre s'ajoute et n'avance plus. Sur la dernière case, le clavier se ferme et la ligne s'enregistre.
 */
function advance(from: HTMLInputElement) {
  const boxes = Array.from(document.querySelectorAll<HTMLInputElement>("input.score-input:not(:disabled)"));
  const next = boxes[boxes.indexOf(from) + 1];
  if (next) {
    next.focus(); // onFocus sélectionne une valeur déjà saisie
  } else from.blur();
}

/** Instant où chaque case a reçu le focus : distingue le toucher qui l'active d'un 2e toucher. */
const focusedAt = new WeakMap<HTMLInputElement, number>();

/** Sélectionne toute la valeur (setSelectionRange : select() est ignoré par Safari iOS). */
function selectAll(el: HTMLInputElement) {
  if (el.value === "") return;
  try {
    el.setSelectionRange(0, el.value.length);
  } catch {
    el.select();
  }
}

/** Case de score : clavier numérique, entier 0–20 ou vide ; toute autre saisie est ignorée. */
export function ScoreInput({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (v: string) => void;
}) {
  return (
    <input
      class={`score-input${value !== "" ? " filled" : ""}`}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={2}
      autoComplete="off"
      placeholder="–"
      aria-label={label}
      value={value}
      onFocus={(e) => {
        // Valeur déjà saisie : sélectionnée à l'entrée dans la case, une frappe la remplace.
        // Le toucher qui donne le focus place ensuite le curseur (iOS) : la sélection est refaite au clic
        // qui suit (voir onClick). Un 2e toucher, case déjà active, place le curseur pour ajouter un chiffre.
        const el = e.currentTarget;
        focusedAt.set(el, Date.now());
        selectAll(el);
        setTimeout(() => document.activeElement === el && selectAll(el), 0);
      }}
      onClick={(e) => {
        const el = e.currentTarget;
        const t = focusedAt.get(el);
        focusedAt.delete(el);
        if (t !== undefined && Date.now() - t < 800) selectAll(el);
      }}
      onInput={(e) => {
        const el = e.currentTarget;
        const v = el.value.trim();
        if (v === "") onChange("");
        else if (VALID.test(v) && Number(v) <= 20) {
          onChange(String(Number(v)));
          // un seul chiffre tapé : case suivante (après onChange, pour que la ligne connaisse la valeur)
          const typed = (e as unknown as InputEvent).inputType;
          if (v.length === 1 && (!typed || typed.startsWith("insert"))) advance(el);
        } else el.value = value; // saisie refusée : on rétablit la valeur précédente
      }}
    />
  );
}
