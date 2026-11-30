import { useEffect } from "preact/hooks";
import { ToastHost } from "./components/Toast";
import { AuthProvider, useAuth } from "./lib/auth";
import { matchPath, navigate, useRoute } from "./lib/router";
import { Layout } from "./components/Layout";
import { SessionProvider } from "./lib/session";
import { FirstLogin } from "./screens/FirstLogin";
import { Club } from "./screens/Club";
import { Competition } from "./screens/Competition";
import { Join } from "./screens/Join";
import { Login } from "./screens/Login";
import { Profile } from "./screens/Profile";
import { Pronos } from "./screens/Pronos";
import { Ranking } from "./screens/Ranking";
import { ResetRequest } from "./screens/ResetRequest";
import { Stats } from "./screens/Stats";
import { Install } from "./screens/Install";
import { PushSync, ReminderOffer } from "./components/Reminders";
import { MatchFix } from "./screens/admin/MatchFix";
import { SyncLog } from "./screens/admin/SyncLog";
import { TeamMapping } from "./screens/admin/TeamMapping";
import { AdminHome } from "./screens/admin/AdminHome";
import { NewSession } from "./screens/admin/NewSession";
import { ResetRequests } from "./screens/admin/ResetRequests";
import { SessionMembers } from "./screens/admin/SessionMembers";
import { Users } from "./screens/admin/Users";

const TITLES: Record<string, string> = {
  "/pronos": "Pronos",
  "/ranking": "Classement",
  "/stats": "Stats",
  "/competition": "Ligue",
  "/club": "Club",
};

function Placeholder({ title }: { title: string }) {
  return (
    <Layout>
      <h1>{title}</h1>
    </Layout>
  );
}

function Routes() {
  const { me, loading } = useAuth();
  const { path, query } = useRoute();
  // Chaque changement d'écran (ou de journée, d'onglet) repart du haut de la page : en-tête, onglets et
  // barre de journée visibles sans avoir à remonter.
  const where = `${path}?${query.toString()}`;
  useEffect(() => {
    const el = document.scrollingElement ?? document.documentElement;
    el.scrollTop = 0;
  }, [where]);
  const join = matchPath("/join/:code", path);
  const isPublic = path === "/login" || path === "/reset" || join !== null;
  const stats = matchPath("/stats/:userId", path);
  const club = matchPath("/club/:teamId", path);
  const adminSession = matchPath("/admin/sessions/:id", path);
  const adminRoute =
    path === "/admin" ||
    path === "/admin/sessions/new" ||
    path === "/admin/users" ||
    path === "/admin/resets" ||
    path === "/admin/matches" ||
    path === "/admin/teams" ||
    path === "/admin/sync" ||
    (adminSession !== null && /^\d+$/.test(adminSession.id!));
  const known =
    path === "/welcome" || path === "/profile" || path in TITLES || stats !== null || club !== null || isPublic || adminRoute;

  let redirect: string | null = null;
  if (!loading) {
    if (!me) redirect = isPublic ? null : "/login";
    else if (me.mustChangePassword || !me.pseudo) redirect = path === "/welcome" ? null : "/welcome";
    else if (path === "/login" || path === "/welcome" || !known) redirect = "/pronos";
    else if (adminRoute && me.role !== "admin") redirect = "/pronos";
  }

  useEffect(() => {
    if (redirect) navigate(redirect);
  }, [redirect]);

  useEffect(() => {
    const on = () => navigate("/welcome");
    window.addEventListener("bf:must-change", on);
    return () => window.removeEventListener("bf:must-change", on);
  }, []);

  if (loading || redirect) return null;
  if (path === "/login") return <Login />;
  if (path === "/reset") return <ResetRequest />;
  if (join) return <Join code={join.code!} />;
  if (path === "/welcome") return <FirstLogin />;
  if (path === "/profile") return <Profile />;
  if (path === "/admin") return <AdminHome />;
  if (path === "/admin/sessions/new") return <NewSession />;
  if (adminSession) return <SessionMembers id={Number(adminSession.id)} />;
  if (path === "/admin/users") return <Users />;
  if (path === "/admin/resets") return <ResetRequests />;
  if (path === "/admin/matches") return <MatchFix />;
  if (path === "/admin/teams") return <TeamMapping />;
  if (path === "/admin/sync") return <SyncLog />;
  if (path === "/pronos") return <Pronos />;
  if (path === "/ranking") return <Ranking />;
  if (path === "/stats" || stats) return <Stats />;
  if (path === "/competition") return <Competition />;
  if (path === "/club") return <Club />;
  if (club) return <Club teamId={Number(club.teamId)} />;
  return <Placeholder title={TITLES[path] ?? "Pronos"} />;
}

/** Invitation d'installation : uniquement pour un utilisateur connecté et prêt, hors écrans d'administration. */
function InstallGate() {
  const { me } = useAuth();
  const { path } = useRoute();
  if (!me || me.mustChangePassword || !me.pseudo || path.startsWith("/admin") || path === "/welcome") return null;
  // l'aide à l'installation hors appli installée, la proposition de rappels dans l'appli installée
  return (
    <>
      <Install />
      <ReminderOffer />
      <PushSync />
    </>
  );
}

export function App() {
  return (
    <AuthProvider>
      <SessionProvider>
        <Routes />
        <InstallGate />
      </SessionProvider>
      <ToastHost />
    </AuthProvider>
  );
}
