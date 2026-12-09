This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Rivendo specifics

- `src/lib/` holds pure, unit-tested logic (vitest: `npm test`); screens stay thin.
- Agents (`src/lib/agents/`, see its README): the engine (`runtime.ts`) is generic and
  I/O-free. Business rules (minimum price, stale-only price drops in the routine, valid
  platforms, negotiation prices) belong in `tools.ts` as code, never only in prompts:
  risky tools are dry-run before approval, so a rule enforced there also blocks bad
  proposals. Every data-changing tool must be `risky`.
- Web build + Worker (key-less AI, market prices, cloud sync on D1, daily cloud agents):
  `npm run build:web`, then `scripts/deploy-worker.mjs` (creates the D1 database and the
  cron). The Worker's own code is `worker/index.ts`; its sync contract is mirrored in
  `test/sync-market.test.ts` (fake cloud), keep them in step.
- iPhone app without accounts: `scripts/publish-ios.mjs` exports the iOS bundle, stores it
  in the Worker's KV (`APP` binding) and writes an Expo Updates manifest (protocol 0,
  runtime `exposdk:<sdk>`); the Worker serves it at `/expo` for Expo Go and a landing page
  at `/app`. Re-run it after app changes.
- Sync (`src/lib/sync-core.ts` pure, `sync.ts` HTTP, wired in `store.tsx`): the random
  sync key is the only credential; last write wins per item, deletions are tombstones,
  photos are content-addressed, the pull cursor is server time. Never sync API keys.
