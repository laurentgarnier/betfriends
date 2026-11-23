import { Hono } from "hono";
import { cors } from "hono/cors";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AuthUser, Env } from "./env";
import { ApiError, errorBody } from "./lib/http";
import { authRoutes, bootstrapRoutes } from "./routes/auth";
import { adminRoutes } from "./routes/admin";
import { competitionRoutes, teamRoutes } from "./routes/competitions";
import { liveRoutes } from "./routes/live";
import { meRoutes } from "./routes/me";
import { predictionRoutes } from "./routes/predictions";
import { pushRoutes } from "./routes/push";
import { runCron } from "./sync/scheduler";
import { joinRoutes, sessionRoutes } from "./routes/sessions";

export const app = new Hono<{ Bindings: Env; Variables: { user: AuthUser } }>();

app.use("*", (c, next) =>
  cors({
    origin: c.env.ALLOWED_ORIGIN,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Authorization", "Content-Type"],
  })(c, next),
);

app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json(errorBody(err.code, err.message), err.status as ContentfulStatusCode);
  }
  console.error(err);
  return c.json(errorBody("internal", "Erreur interne"), 500);
});

app.notFound((c) => c.json(errorBody("not_found", "Route introuvable"), 404));

app.get("/health", (c) => c.json({ ok: true }));

// bootstrap public, monté avant tout futur routeur /admin protégé
app.route("/admin/bootstrap", bootstrapRoutes);
app.route("/auth", authRoutes);
app.route("/admin", adminRoutes);
app.route("/join", joinRoutes);
app.route("/sessions", sessionRoutes);
app.route("/me", meRoutes);
app.route("/predictions", predictionRoutes);
app.route("/live", liveRoutes);
app.route("/competitions", competitionRoutes);
app.route("/teams", teamRoutes);
app.route("/push", pushRoutes);

export default {
  fetch: app.fetch,
  scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runCron(event.cron, env, new Date()));
  },
};
