// Worker dei giochi in modalità "embedded": solo file statici, nessuna API, nessun dato.
import { BUNDLE } from "./generated/games-static";
import { serveStatic } from "./static-serve";

export default {
  fetch(request: Request) {
    return serveStatic(BUNDLE, request);
  },
} satisfies ExportedHandler;
