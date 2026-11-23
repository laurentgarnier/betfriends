import type { Form } from "../lib/types";

/** Pastilles V / N / D, la plus récente à droite (ordre de l'API : de la plus ancienne à la plus récente). */
export function FormDots({ form }: { form: Form[] }) {
  return (
    <span class="form-dots" role="img" aria-label={form.length ? `Forme : ${form.join(" ")}` : "Forme : aucun match"}>
      {form.map((f, i) => (
        <span key={i} class={`form-dot form-${f}`} title={f} />
      ))}
    </span>
  );
}
