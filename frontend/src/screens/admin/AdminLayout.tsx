import type { ComponentChildren } from "preact";
import { navigate } from "../../lib/router";
import { OfflineBanner } from "../../components/OfflineBanner";

export function AdminLayout({ title, back, children }: { title: string; back: string; children: ComponentChildren }) {
  return (
    <div class="admin">
      <header class="admin-header">
        <button type="button" class="admin-back" aria-label="Retour" onClick={() => navigate(back)}>
          ←
        </button>
        <h1>{title}</h1>
      </header>
      <OfflineBanner />
      <main class="admin-content">{children}</main>
    </div>
  );
}
