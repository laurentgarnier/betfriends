import type { ComponentChildren } from "preact";
import { useSelectedSession } from "../lib/session";
import { EmptyState } from "./EmptyState";
import { Header } from "./Header";
import { OfflineBanner } from "./OfflineBanner";
import { TabBar } from "./TabBar";

export function Layout({ children, requiresSession = true }: { children: ComponentChildren; requiresSession?: boolean }) {
  const { session } = useSelectedSession();
  return (
    <div class="layout">
      <Header />
      <OfflineBanner />
      <main class="content">
        {!session && requiresSession ? <EmptyState text="Tu ne fais partie d'aucune session en cours" /> : children}
      </main>
      <TabBar />
    </div>
  );
}
