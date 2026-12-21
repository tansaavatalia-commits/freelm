import type { ApiError } from "@lcdc/shared";
import { Hono } from "hono";
import { requireToken } from "./auth";
import { cards } from "./cards";
import { HttpError, type Env } from "./http";
import { cardListings, listings } from "./listings";
import { cardPhotos, photos } from "./photos";
import { sales, todo } from "./sales";

const app = new Hono<{ Bindings: Env }>();

for (const path of ["/cards", "/cards/*", "/listings/*", "/todo"]) app.use(path, requireToken);
app.route("/cards", cards);
app.route("/cards", cardPhotos);
app.route("/cards", cardListings);
app.route("/cards", sales);
app.route("/listings", listings);
app.route("/photos", photos);
app.route("/todo", todo);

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
