import { useEffect } from "preact/hooks";
import { ToastHost } from "./components/Toast";
import { AuthProvider, useAuth } from "./lib/auth";
import { matchPath, navigate, useRoute } from "./lib/router";
import { FirstLogin } from "./screens/FirstLogin";
import { Join } from "./screens/Join";
import { Login } from "./screens/Login";
import { ResetRequest } from "./screens/ResetRequest";

function Placeholder({ title }: { title: string }) {
  return (
    <main class="access">
      <h1>{title}</h1>
    </main>
  );
}

function Routes() {
  const { me, loading } = useAuth();
  const { path } = useRoute();
  const join = matchPath("/join/:code", path);
  const isPublic = path === "/login" || path === "/reset" || join !== null;
  const known = path === "/welcome" || path === "/pronos" || isPublic;

  let redirect: string | null = null;
  if (!loading) {
    if (!me) redirect = isPublic ? null : "/login";
    else if (me.mustChangePassword || !me.pseudo) redirect = path === "/welcome" ? null : "/welcome";
    else if (path === "/login" || path === "/welcome" || !known) redirect = "/pronos";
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
  return <Placeholder title="Pronos" />;
}

export function App() {
  return (
    <AuthProvider>
      <Routes />
      <ToastHost />
    </AuthProvider>
  );
}
