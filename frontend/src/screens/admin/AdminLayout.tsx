import type { ComponentChildren } from "preact";
import { navigate } from "../../lib/router";
import { OfflineBanner } from "../../components/OfflineBanner";
import { TabBar } from "../../components/TabBar";

/** Écrans admin : en-tête sombre, retour optionnel, et la barre d'onglets reste là pour revenir vite au jeu. */
export function AdminLayout({ title, back, children }: { title: string; back?: string; children: ComponentChildren }) {
  return (
    <div class="admin">
      <header class="admin-header">
        {back && (
          <button type="button" class="admin-back" aria-label="Retour" onClick={() => navigate(back)}>
            ←
          </button>
        )}
        <h1>{title}</h1>
      </header>
      <OfflineBanner />
      <main class="admin-content">{children}</main>
      <TabBar />
    </div>
  );
}
