import type { ApiError } from "@lcdc/shared";
import { Hono } from "hono";
import { requireToken } from "./auth";
import { cards } from "./cards";
import { HttpError, type Env } from "./http";
import { cardPhotos, photos } from "./photos";

const app = new Hono<{ Bindings: Env }>();

app.use("/cards", requireToken);
app.use("/cards/*", requireToken);
app.route("/cards", cards);
app.route("/cards", cardPhotos);
app.route("/photos", photos);

const errorBody = (code: string, message: string): ApiError => ({ error: { code, message } });

app.notFound((c) => c.json(errorBody("not_found", "Percorso inesistente"), 404));

app.onError((error, c) => {
  if (error instanceof HttpError) {
    return c.json(errorBody(error.code, error.message), error.status);
  }
  console.error(error);
  return c.json(errorBody("internal_error", "Errore interno"), 500);
});

export default app;
