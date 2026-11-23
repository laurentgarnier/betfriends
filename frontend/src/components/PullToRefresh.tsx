import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";

const THRESHOLD = 70;

export function PullToRefresh({ onRefresh, children }: { onRefresh: () => void; children: ComponentChildren }) {
  const startY = useRef<number | null>(null);
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);

  const onStart = (e: TouchEvent) => {
    startY.current = window.scrollY === 0 ? e.touches[0].clientY : null;
  };
  const onMove = (e: TouchEvent) => {
    if (startY.current === null) return;
    setPull(Math.max(0, e.touches[0].clientY - startY.current));
  };
  const onEnd = () => {
    const fire = startY.current !== null && pull >= THRESHOLD;
    startY.current = null;
    setPull(0);
    if (!fire) return;
    setBusy(true);
    onRefresh();
    setTimeout(() => setBusy(false), 800);
  };

  const label = busy ? "Actualisation…" : pull >= THRESHOLD ? "Relâcher pour actualiser" : "";
  return (
    <div class="ptr" onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      {label && (
        <div class="ptr-indicator" role="status">
          {label}
        </div>
      )}
      {children}
    </div>
  );
}
