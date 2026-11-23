import type { ComponentChildren } from "preact";
import { useSelectedSession } from "../lib/session";
import { EmptyState } from "./EmptyState";
import { Header } from "./Header";
import { OfflineBanner } from "./OfflineBanner";
import { TabBar } from "./TabBar";

export function Layout({
  children,
  requiresSession = true,
  headerExtra,
}: {
  children: ComponentChildren;
  requiresSession?: boolean;
  /** Contenu propre à l'écran, affiché dans l'en-tête juste avant l'avatar (ex. compteur X2 des Pronos). */
  headerExtra?: ComponentChildren;
}) {
  const { session } = useSelectedSession();
  return (
    <div class="layout">
      <Header extra={headerExtra} />
      <OfflineBanner />
      <main class="content">
        {!session && requiresSession ? <EmptyState text="Tu ne fais partie d'aucune session en cours" /> : children}
      </main>
      <TabBar />
    </div>
  );
}
