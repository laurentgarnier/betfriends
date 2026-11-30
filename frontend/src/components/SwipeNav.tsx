import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";

/** Déplacement minimal (px) et rapport largeur / hauteur pour qu'un geste compte comme un glissement horizontal. */
const MIN_DX = 60;
const RATIO = 2;

/**
 * Glisser vers la gauche → onNext (journée suivante), vers la droite → onPrev. Un geste nettement vertical
 * (défilement, tirer pour rafraîchir) ou commencé sur un champ de saisie est ignoré. Pendant le geste, le
 * contenu suit légèrement le doigt. onPrev / onNext absents : pas de journée de ce côté.
 */
export function SwipeNav({
  onPrev,
  onNext,
  children,
}: {
  onPrev?: () => void;
  onNext?: () => void;
  children: ComponentChildren;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const horizontal = useRef(false);
  const [dx, setDx] = useState(0);

  const reset = () => {
    start.current = null;
    horizontal.current = false;
    setDx(0);
  };

  const onStart = (e: TouchEvent) => {
    const t = e.target as Element | null;
    if (e.touches.length !== 1 || t?.closest("input, textarea, select")) return reset();
    start.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY };
    horizontal.current = false;
  };
  const onMove = (e: TouchEvent) => {
    const s = start.current;
    if (!s) return;
    const mx = e.touches[0]!.clientX - s.x;
    const my = e.touches[0]!.clientY - s.y;
    if (!horizontal.current) {
      if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) return reset(); // défilement vertical
      if (Math.abs(mx) > 12 && Math.abs(mx) > RATIO * Math.abs(my)) horizontal.current = true;
    }
    // côté sans journée : le contenu résiste un peu plus
    const blocked = (mx < 0 && !onNext) || (mx > 0 && !onPrev);
    if (horizontal.current) setDx(mx * (blocked ? 0.1 : 0.35));
  };
  const onEnd = (e: TouchEvent) => {
    const s = start.current;
    const wasHorizontal = horizontal.current;
    reset();
    if (!s || !wasHorizontal) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const mx = t.clientX - s.x;
    const my = t.clientY - s.y;
    if (Math.abs(mx) < MIN_DX || Math.abs(mx) < RATIO * Math.abs(my)) return;
    if (mx < 0) onNext?.();
    else onPrev?.();
  };

  return (
    <div
      class="swipe-nav"
      style={dx !== 0 ? { transform: `translateX(${dx}px)` } : undefined}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={reset}
    >
      {children}
    </div>
  );
}
