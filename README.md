# LocalPad

Solana tokens with their own AI agent. The agent answers from its project's public notes, in the visitor's browser, on their own graphics hardware. No chat text is sent to a server.

**[Open LocalPad](https://localpad-psi.vercel.app)**

![The LocalPad home page](docs/qa/home-1440.jpg)

## What runs it

| Part | What it does |
| --- | --- |
| [Qwen3 0.6B](https://huggingface.co/Qwen/Qwen3-0.6B) by Alibaba Cloud, Apache 2.0 | The open model that writes the answers |
| [WebLLM](https://github.com/mlc-ai/web-llm) by MLC AI | Loads the model and runs it in the browser tab |
| WebGPU and WebAssembly | Give the page access to the visitor's own graphics chip |
| [Hugging Face](https://huggingface.co/mlc-ai/Qwen3-0.6B-q4f32_1-MLC) | Hosts the model files, downloaded once at a pinned commit |
| Solana and Pump | Hold the tokens and the record of who created each one |
| Next.js and PostgreSQL | Serve the pages and the list of published agents. Neither receives a question. |

## Check the privacy claim yourself

1. Open an agent, press **Download & run** and wait until you can type.
2. Turn off your wifi, then ask it something. The answer is written by your own device.
3. In the code, `src/app/api` holds every server route. None accepts a question.

## Run it

```bash
npm ci
```

```bash
npm run dev
```

Open http://localhost:3100. Examples, drafts and local inference work with no configuration. `.env.example` lists every optional setting.

A visitor needs a browser with WebGPU, and about 400 MB of free storage for one 353 MB download. Without WebGPU the notes, Discover and Studio still work.

## Check it

| Command | What it covers |
| --- | --- |
| `npm run check` | Lint, types, unit tests, production build |
| `npm run test:e2e` | Every page and flow in Chromium, with a simulated engine that only repeats notes. Build first. |
| `npm run test:publish` | Publishing with a pretend wallet and a pretend Solana. Stop other dev servers in this folder first. |
| `npm run test:real` | The real model on WebGPU, with all outbound traffic blocked after loading. Build first. |
| `node scripts/qa-shots.mjs` | Retakes the pictures in `docs/qa` |
| `npm run measure:model` | Re-measures the pinned model's download size and file hashes |

`QA.md` records what was tested and how. `STATUS.md` lists what is finished, what is switched off and what a release still needs.

## How it fits together

- `src/lib/engine` loads WebLLM in a worker. `profiles.ts` pins the model revision, sizes and file hashes.
- `src/lib/retrieval.ts` picks the note excerpts. When nothing matches, the app says so and never asks the model.
- `src/lib/chat` builds the prompt within the model's context and keeps one session per agent and revision.
- `src/lib/store/db.ts` keeps drafts, saved agents and saved chats in IndexedDB.
- `src/server` holds the registry: wallet sign-in, creator proof, signed revisions and launch preparation. It has no route that accepts a conversation.
- `src/lib/pump` builds and inspects Pump `create_v2` transactions.

## Publishing

Publishing and launching are off. `LOCALPAD_PUBLISH_ENABLED` and `LOCALPAD_LAUNCH_ENABLED` take effect only when the database, storage, RPC, session secret and origin are also set. There is no route that sends a transaction. `docs/publication-proof.md` explains how anyone can verify a published agent.

## License

The code is MIT licensed, see `LICENSE`. The LocalPad name and logo in `public/brand` are not part of that licence. The bundled model library and the model have their own, listed in `public/models/NOTICE.txt`.
