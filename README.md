# KoreAI

**A real-time streaming AI workspace with automatic model routing on the NVIDIA Inference API.**

KoreAI picks a model for each message (fast models for quick questions, larger ones for code and deep work), streams the answer token by token, and keeps your chats, projects, memory and files organised in the browser. Built with Next.js 16, React 19 and TypeScript.

![KoreAI answering a coding question with syntax-highlighted code, a table and per-reply stats](docs/screenshots/answer.png)

[![CI](https://github.com/Overclocked1999/KoreAI-0.3.1/actions/workflows/ci.yml/badge.svg)](https://github.com/Overclocked1999/KoreAI-0.3.1/actions/workflows/ci.yml)

---

## Features

**Routing and streaming**
- **Auto routing:** each message is classified into a Light, Medium or Heavy tier. The chosen tier and the reason (code block, deep task, short question…) are shown on every reply.
- **Model fallback:** retired, overloaded or rate-limited models are skipped automatically; the last working model is cached per tier and per API key.
- **Live reasoning:** with Thinking mode on, a reasoning model's chain of thought streams into a collapsible panel before the answer.
- **Reply stats:** model name, time to first token and tokens per second on every answer.

**Workspace**
- Full Markdown with syntax-highlighted code blocks, tables and task lists, each code block with a Copy button
- Copy, Regenerate, Stop (button or Esc), and Retry on errors
- **Projects** with their own instructions that KoreAI follows in every chat inside them
- **Memory:** facts and preferences sent as context with every chat; add them by hand or with ◇ Remember on any message
- **File attachments:** drop text or code files onto the message box (up to 8 per message, 200 KB each); a Files library tracks where each one is used
- Pin, rename, archive and restore chats; export any chat as Markdown
- **Command palette** (Ctrl+K) and keyboard shortcuts
- Full backup and restore as JSON, with a storage meter
- Responsive layout down to phone width

**Safe to deploy publicly**
- **Bring your own key:** visitors can paste their own free NVIDIA key. It stays in their browser and is sent only with their own requests.
- **Rate-limited demo key:** without a personal key, visitors share your server key under a per-IP limit (20 messages per 10 minutes by default).
- Server-side validation of message count, size, roles and parameters; the server key never reaches the browser.

## Screenshots

| Reasoning streaming in | Command palette | Settings |
|---|---|---|
| ![Thinking panel](docs/screenshots/thinking.png) | ![Command palette](docs/screenshots/palette.png) | ![Settings](docs/screenshots/settings.png) |

## Quick start

Requirements: Node.js 20.9+ and an NVIDIA API key (free at [build.nvidia.com](https://build.nvidia.com)).

```bash
git clone https://github.com/Overclocked1999/KoreAI-0.3.1.git koreai
cd koreai
npm install
cp .env.example .env.local     # then set NVIDIA_API_KEY=nvapi-...
npm run dev
```

Open <http://localhost:3000>. You can also leave `NVIDIA_API_KEY` empty and paste a key in **Settings → API key** instead.

## Deploying to Netlify

1. Push the repository to GitHub.
2. On [app.netlify.com](https://app.netlify.com) choose **Add new project → Import an existing project → GitHub** and pick the repository. Netlify detects Next.js; leave the build settings as they are.
3. Before deploying, open **Environment variables** and add `NVIDIA_API_KEY`. Optionally add `KORE_RATE_LIMIT` and `KORE_RATE_WINDOW_SECONDS`.
4. Deploy, then open the site and send a message. The sidebar status shows **Demo key · N left** when the server key is in use.

Every push to `main` redeploys automatically. Large reasoning models can be slow to start; if Heavy-tier requests time out on the free plan, use Light or Medium or a plan with longer function limits.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `NVIDIA_API_KEY` | – | Server key for visitors without their own. `QWEN_API_KEY` is accepted for older setups. |
| `KORE_RATE_LIMIT` | `20` | Messages per window, per IP, on the server key |
| `KORE_RATE_WINDOW_SECONDS` | `600` | Length of the rate-limit window |
| `NVIDIA_API_URL` | NVIDIA Inference API | Any OpenAI-compatible chat completions endpoint |
| `KORE_LIGHT_MODELS` / `KORE_MEDIUM_MODELS` / `KORE_HEAVY_MODELS` | built-in lists | Comma-separated model IDs, tried in order |

`npm run check-models` tests which models your key can use, ranks them by speed and prints ready-to-paste `KORE_*_MODELS` lines.

## How it works

```
Browser (React)                         Next.js route handlers              NVIDIA API
───────────────                         ──────────────────────              ──────────
App ─ streamChat() ── POST /api/chat ─▶ validate → key + rate limit
                                          → classify (Auto)
                                          → routeChat(): try tier models ─▶ /v1/chat/completions (SSE)
     ◀── SSE stream + X-Kore-* headers ─── pass the stream straight through ◀─┘
parseSSE() → content + reasoning
useWorkspace() → localStorage (debounced)
```

| Path | Role |
|---|---|
| `lib/classify.ts` | Auto-routing classifier: last user message only, keywords matched on word boundaries |
| `lib/router.ts` | Model candidates, first-byte timeouts, fallback, per-key working-model cache, discovery |
| `lib/validate.ts` | Request validation and limits |
| `lib/ratelimit.ts` | Sliding-window limiter for the shared key |
| `lib/sse.ts` | Incremental SSE parser (content, reasoning, usage, errors) |
| `lib/client.ts` | System prompt, attachment expansion, streaming client, reply stats |
| `lib/useWorkspace.ts`, `lib/storage.ts` | Workspace state, debounced persistence, migration, backup |
| `components/` | UI: sidebar, messages, composer, panels, command palette |
| `app/api/chat`, `app/api/status` | Route handlers |

The rate limiter is in memory, so on serverless hosts each warm instance counts separately. It stops casual abuse of a demo; it is not a billing guarantee.

## Development

```bash
npm run check      # lint + typecheck + unit tests
npm run build
```

Unit tests (Vitest) cover the classifier, the SSE parser, validation, the rate limiter, model fallback and data migration. GitHub Actions runs lint, typecheck, tests and a production build on every push.

## Changelog

**0.4.0**
- Rewrote the app as typed components; added Markdown rendering, reasoning panel, reply stats, command palette, projects with instructions, file attachments, backups and working Settings
- Added bring-your-own-key, a rate-limited demo key, request validation and a status endpoint
- Fixed Auto routing: keywords now match whole words (e.g. "capital" no longer counts as "api"), and only the latest message is classified, so long chats don't drift to Heavy
- Fixed streaming: auto-scroll follows the reply; storage writes are batched instead of on every token; stopping before the first token no longer leaves a blank message
- Fixed `check-models` printing a variable the app never read
- Added unit tests and CI; self-hosted fonts so builds work offline

**0.3.1** – Model defaults, thinking control, faster Light tier.
**0.1.0** – Initial release.

## License

MIT, see [LICENSE](LICENSE).
