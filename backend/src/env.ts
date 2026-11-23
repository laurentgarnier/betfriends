export type Env = {
  DB: D1Database;
  ALLOWED_ORIGIN: string;
  FOOTBALL_DATA_TOKEN: string;
  SPORTAPI_KEY: string;
  ODDS_API_KEY: string;
  BOOTSTRAP_SECRET: string;
};

export type AuthUser = {
  id: number;
  role: "player" | "admin";
  mustChangePassword: boolean;
};
