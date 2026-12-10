# KoreAI

**A fast, private AI chat workspace.** Live models from NVIDIA, plus your own OpenAI, Anthropic, OpenRouter or Groq keys. Artifacts with live preview, projects, branching chats and web search with citations. Chats never leave your browser.

[![CI](https://github.com/Overclocked1999/KoreAI/actions/workflows/ci.yml/badge.svg)](https://github.com/Overclocked1999/KoreAI/actions/workflows/ci.yml)

**Live:** https://kore-ai-lake.vercel.app

![KoreAI writing a Python script, with the code open in the artifact panel](docs/screenshots/artifact.png)

## Features

**Models that work**
- The model list comes live from each provider's `/models` endpoint, so retired models disappear on their own.
- Every NVIDIA model gets a health check. Models that fail are hidden from the picker and from Auto until they recover.
- Tags on every model: reasoning, vision, code, fast, long context.
- **Auto** picks a model per message (fast ones for quick questions, reasoning ones for deep work, a vision model when you attach an image) and falls through to the next one if a model is down.
- **Bring your own key** for OpenAI, Anthropic, OpenRouter and Groq. Keys stay in your browser and are sent only with your own requests.

**Chat**
- **Artifacts:** code, HTML, SVG and Mermaid open in a side panel with Code and Preview tabs, copy and download. Previews run in a sandboxed frame.
- **Branching:** edit any message or regenerate any answer; every version is kept and you can flip between them (`< 2 / 3 >`), or branch a conversation into a new chat.
- **Thinking:** reasoning models show their thinking in a collapsible section.
- **Images and files:** paste, drop or attach images (for vision models) and text or code files.
- **Web search** with Tavily or Brave: answers cite numbered sources.
- **Projects** with their own instructions and files, shared by every chat inside them.
- **Custom instructions** that every model receives.
- Search across all chats, pin, rename, move, export to Markdown or JSON.
- **Share links** that need no server: the chat is compressed into the link itself.
- Command palette (`Ctrl K`), keyboard shortcuts, light and dark themes, and a phone layout.

**Private and safe to host**
- Chats, projects and keys live in the browser (IndexedDB). Full backup and restore as JSON.
- Provider URLs are fixed on the server, so a key can only ever go to its own provider.
- Without a personal key, visitors share the server's NVIDIA key under a per-IP limit.

| Model picker | Live preview | Light theme | Phone |
|---|---|---|---|
| ![Model picker with tags and health](docs/screenshots/models.png) | ![HTML artifact preview](docs/screenshots/preview.png) | ![Light theme](docs/screenshots/light.png) | ![Phone layout](docs/screenshots/mobile.png) |

## Quick start

Requirements: Node.js 20.9+ and a free NVIDIA key from [build.nvidia.com](https://build.nvidia.com) (or any of the other providers' keys, added in Settings).

```bash
git clone https://github.com/Overclocked1999/KoreAI.git
cd KoreAI
npm install
cp .env.example .env.local   # add NVIDIA_API_KEY, or leave it empty and add keys in the app
npm run dev
```

Open http://localhost:3000.

## Deploying to Vercel

1. Import the repository in Vercel (framework: Next.js, no build settings to change).
2. Add `NVIDIA_API_KEY` under **Settings → Environment Variables** if you want visitors to be able to chat without a key. Optional: `KORE_RATE_LIMIT`, `KORE_RATE_WINDOW_SECONDS`, `TAVILY_API_KEY` or `BRAVE_API_KEY`.
3. Every push to `main` deploys.

## How it works

```
browser (IndexedDB)  ──POST /api/chat──▶  Next.js route  ──▶  NVIDIA / OpenAI / Anthropic / OpenRouter / Groq
        ▲                                     │
        └──── one small event stream ◀────────┘  (text, reasoning, sources, usage, errors)
```

- `lib/catalog.ts`: known models, tags, and Auto's preferences.
- `lib/server/models.ts`: live model lists with a short cache and the background health probe.
- `lib/server/providers.ts`: request builders for OpenAI-style APIs and Anthropic's Messages API.
- `lib/stream.ts`: turns every provider's stream into one event format, including `<think>` blocks.
- `lib/tree.ts`: conversations as trees, which is what makes edits and regenerations branch.
- `components/`: the UI.

| Script | |
|---|---|
| `npm run dev` | development server |
| `npm run check` | lint, type check and tests |
| `npm run build` | production build |
| `npm run check-models` | test every NVIDIA model against your key |

## License

MIT
