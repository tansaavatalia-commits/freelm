// Worker del portale in modalità "embedded": API + file statici incorporati.
import { app } from "./index";
import type { Env } from "./env";
import { BUNDLE } from "./generated/portal-static";
import { serveStatic } from "./static-serve";

const API = /^\/(api|admin-api|r)(\/|$)/;

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const { pathname } = new URL(request.url);
    return API.test(pathname) ? app.fetch(request, env, ctx) : serveStatic(BUNDLE, request);
  },
} satisfies ExportedHandler<Env>;
