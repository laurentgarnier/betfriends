import type { ComponentChildren } from "preact";
import { createPortal } from "preact/compat";

/**
 * Volet du bas. Rendu dans <body> : ouvert depuis l'en-tête (contexte d'empilement propre), il passerait
 * sinon sous la barre d'onglets. dismissible = false : toucher le fond ne ferme pas le volet.
 */
export function Sheet({
  open,
  onClose,
  dismissible = true,
  children,
}: {
  open: boolean;
  onClose: () => void;
  dismissible?: boolean;
  children: ComponentChildren;
}) {
  if (!open) return null;
  return createPortal(
    <div class="sheet-backdrop" onClick={dismissible ? onClose : undefined}>
      <div class="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
