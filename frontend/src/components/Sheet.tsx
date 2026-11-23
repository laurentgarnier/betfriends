import type { ComponentChildren } from "preact";

/** dismissible = false : toucher le fond ne ferme pas le volet (fermeture par un bouton seulement). */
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
  return (
    <div class="sheet-backdrop" onClick={dismissible ? onClose : undefined}>
      <div class="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
