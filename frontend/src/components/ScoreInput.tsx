const VALID = /^\d{1,2}$/;

/**
 * Après la saisie d'un premier chiffre, le curseur passe à la case de score suivante de la page
 * (extérieur, puis domicile du match suivant). Pour un score à deux chiffres, on revient sur la case :
 * le second chiffre n'avance plus. Sur la dernière case, le clavier se ferme et la ligne s'enregistre.
 */
function advance(from: HTMLInputElement) {
  const boxes = Array.from(document.querySelectorAll<HTMLInputElement>("input.score-input:not(:disabled)"));
  const next = boxes[boxes.indexOf(from) + 1];
  if (next) {
    next.focus();
    next.select();
  } else from.blur();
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
