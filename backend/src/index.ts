import { Hono } from "hono";
import { cors } from "hono/cors";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AuthUser, Env } from "./env";
import { ApiError, errorBody } from "./lib/http";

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

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, _env: Env, _ctx: ExecutionContext) {},
};
