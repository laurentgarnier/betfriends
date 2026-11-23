import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/hooks";
import { leagueShort } from "../lib/leagues";
import { useRoute } from "../lib/router";
import { useSelectedSession } from "../lib/session";
import type { ResetRequests } from "../lib/types";

/** Pastille de l'onglet Admin : demandes de nouveau mot de passe en attente. */
function AdminBadge() {
  const reqs = useAsync(() => api<ResetRequests>("GET", "/admin/reset-requests").catch(() => null), []);
  const n = reqs.data?.requests.length ?? 0;
  if (n === 0) return null;
  return (
    <span class="tab-badge" aria-label={`${n} demande${n > 1 ? "s" : ""}`}>
      {n}
    </span>
  );
}

export function TabBar() {
  const { path: current } = useRoute();
  const path = current.startsWith("/club/") ? "/club" : current.startsWith("/admin") ? "/admin" : current;
  const { me } = useAuth();
  const { session } = useSelectedSession();
  const isAdmin = me?.role === "admin";
  const tabs = [
    { path: "/pronos", icon: "⚽", label: "Pronos" },
    { path: "/ranking", icon: "🏆", label: "Classement" },
    { path: "/stats", icon: "📊", label: "Stats" },
    { path: "/competition", icon: "📅", label: session ? leagueShort(session.competitionCode) : "Ligue" },
    { path: "/club", icon: "⭐", label: "Club" },
    ...(isAdmin ? [{ path: "/admin", icon: "⚙️", label: "Admin" }] : []),
  ];
  return (
    <nav class="tabbar" aria-label="Navigation principale">
      {tabs.map((t) => (
        <a
          key={t.path}
          href={`#${t.path}`}
          class={`tab${path === t.path ? " active" : ""}`}
          aria-current={path === t.path ? "page" : undefined}
        >
          <span class="tab-icon" aria-hidden="true">
            {t.icon}
            {t.path === "/admin" && <AdminBadge />}
          </span>
          <span class="tab-label">{t.label}</span>
        </a>
      ))}
    </nav>
  );
}
