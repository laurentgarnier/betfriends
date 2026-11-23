import { useEffect, useState } from "preact/hooks";

export type ToastKind = "ok" | "error";
type ToastItem = { id: number; text: string; kind: ToastKind };

const listeners = new Set<(t: ToastItem) => void>();
let nextId = 1;

export function showToast(text: string, kind: ToastKind = "ok"): void {
  const item = { id: nextId++, text, kind };
  listeners.forEach((l) => l(item));
}

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const on = (t: ToastItem) => {
      setItems((l) => [...l, t]);
      timers.push(setTimeout(() => setItems((l) => l.filter((x) => x.id !== t.id)), 3000));
    };
    listeners.add(on);
    return () => {
      listeners.delete(on);
      timers.forEach(clearTimeout);
    };
  }, []);
  return (
    <div class="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} class={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
