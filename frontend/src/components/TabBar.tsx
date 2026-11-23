import { leagueShort } from "../lib/leagues";
import { useRoute } from "../lib/router";
import { useSelectedSession } from "../lib/session";

export function TabBar() {
  const { path: current } = useRoute();
  const path = current.startsWith("/club/") ? "/club" : current;
  const { session } = useSelectedSession();
  const tabs = [
    { path: "/pronos", icon: "⚽", label: "Pronos" },
    { path: "/ranking", icon: "🏆", label: "Classement" },
    { path: "/stats", icon: "📊", label: "Stats" },
    { path: "/competition", icon: "📅", label: session ? leagueShort(session.competitionCode) : "Ligue" },
    { path: "/club", icon: "⭐", label: "Club" },
  ];
  return (
    <nav class="tabbar" aria-label="Navigation principale">
      {tabs.map((t) => (
        <a key={t.path} href={`#${t.path}`} class={`tab${path === t.path ? " active" : ""}`} aria-current={path === t.path ? "page" : undefined}>
          <span aria-hidden="true">{t.icon}</span>
          <span class="tab-label">{t.label}</span>
        </a>
      ))}
    </nav>
  );
}
