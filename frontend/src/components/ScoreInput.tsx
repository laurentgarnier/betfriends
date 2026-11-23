const VALID = /^\d{1,2}$/;

/** Case de score : clavier numérique, entier 0–20 ou vide ; toute autre saisie est ignorée. */
export function ScoreInput({
  value,
  label,
  onChange,
  onBlur,
}: {
  value: string;
  label: string;
  onChange: (v: string) => void;
  onBlur: () => void;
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
        const v = el.value.trim();        if (v === "") onChange("");
        else if (VALID.test(v) && Number(v) <= 20) onChange(String(Number(v)));
        else el.value = value; // saisie refusée : on rétablit la valeur précédente
      }}
      onBlur={onBlur}
    />
  );
}
