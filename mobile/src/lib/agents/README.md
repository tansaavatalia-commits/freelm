# Rivendo agents

A small, dependency-free multi-agent engine (MIT, like the rest of this repo) and the
team that runs a second-hand shop with it.

| File | What it is |
|------|------------|
| `runtime.ts` | The engine, generic and reusable: JSON tool-calling loop, multi-agent delegation, approvals, proposals, dry-run guardrails, memory, step budget, abort, event stream. No I/O. |
| `tools.ts` | Shop tools on an injected `AgentContext` (search, details, stats, stale items, removals, net proceeds, offer evaluation, price changes, listing rewrites, sales, memory). Business rules are enforced here, in code. |
| `team.ts` | The team: Director (plans and delegates), Analyst, Pricing strategist, Copywriter, Negotiator, Sales manager. Also the daily routine and proposal execution. |

## How a run works

1. The Director gets the goal and the list of tools (one is `delega`, which runs a
   specialist with its own prompt and tools and returns its answer).
2. Each turn the model returns one JSON object: a tool call or a final answer. Bad
   JSON, unknown tools and tool errors are fed back so the model corrects itself.
3. A tool that changes data is `risky`. It is first **dry-run** on a copy of the
   context where writes do nothing, so a call the rules would reject (a price under
   the minimum, an unknown platform…) goes back to the model and never reaches you.
4. A valid risky call is then **approved** (interactive: the app asks you),
   **denied**, or turned into a **proposal** (the daily routine: you approve it later).
5. A step budget shared by all agents bounds every run.
6. `delega_in_parallelo` runs several specialists at once on independent tasks; they
   share the same budget and approvals.
7. Autonomy: `withAutonomy('smart', ask)` approves calls a tool marks `safe` (for
   example a price change of at most 15%, a listing rewrite) and asks for the rest.
   `'ask'` asks every time.

The same team also runs in the Cloudflare Worker (`worker/index.ts`) on a daily cron:
there `saveItem` throws and every change becomes a proposal stored in the user's cloud
inbox, which the app collects. `AgentContext.market` gives the pricing agent live
Wallapop prices (`../market.ts`).

The protocol is plain JSON instead of provider-specific function calling, so it works
with every model in the free chain (Workers AI, Gemini, OpenRouter, Groq).

## Reusing the engine

```ts
import { delegateTool, run, type AgentSpec } from './runtime';

const helper: AgentSpec<MyCtx> = { id: 'helper', name: 'Helper', role: '…', tools: [myTool] };
const boss: AgentSpec<MyCtx> = { id: 'boss', name: 'Boss', role: '…', tools: [delegateTool([helper])] };

const out = await run(boss, 'do something', {
  llm: (messages) => callYourModel(messages), // returns the answer text
  ctx,                                        // your data access
  approve: async (call) => 'approve',         // or 'deny' / 'propose'
  dryRun: (ctx) => readOnlyCopy(ctx),         // optional guardrail pass
  onEvent: (e) => console.log(e),
});
```

Tests: `test/agents.test.ts` (scripted model, no network).
