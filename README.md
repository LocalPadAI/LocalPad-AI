# LocalPad

An AI agent for a Solana token that runs in the visitor's own browser. It answers from the project's public notes with a small open model. No chat text is sent to a server.

| Works today | Not open yet |
| --- | --- |
| Four example agents, answered by the real model | Launching a token: written and rehearsed on our own computer, switched off |
| Writing, testing and exporting an agent in Studio | |
| Publishing an agent for a Pump token you created, not yet tried with real wallet apps | |
| Answers with the network off | |
| Answers on the processor, slower, where there is no graphics chip | |

LocalPad has no token of its own.

**[Open LocalPad](https://www.localpadai.fun)**

![Offline, Lyra answers “Who can read this chat?” with “Only you can read this chat.”](docs/real-run/2026-12-31-token-questions/lyra-offline.jpg)

The real model, with the network blocked. [The log of that run](docs/real-run/2026-12-31-token-questions/proof.json) and [what else we tested](QA.md).

GitHub runs the real model [every Monday](https://github.com/LocalPadAI/LocalPad-AI/actions/workflows/real-model.yml), on a machine without a graphics chip.

## What runs it

| Part | What it does |
| --- | --- |
| [Qwen3 0.6B](https://huggingface.co/Qwen/Qwen3-0.6B) by Alibaba Cloud, Apache 2.0 | The open model that writes the answers |
| [WebLLM](https://github.com/mlc-ai/web-llm) by MLC AI | Loads the model and runs it in the browser tab |
| WebGPU and WebAssembly | Let the page use the visitor's own graphics chip and processor |
| [wllama](https://github.com/ngxson/wllama), with [llama.cpp](https://github.com/ggml-org/llama.cpp) inside, both MIT | Runs the model on the processor when the browser offers no graphics chip |
| [Hugging Face](https://huggingface.co/mlc-ai/Qwen3-0.6B-q4f32_1-MLC) | Hosts the model files, downloaded once at a pinned commit |
| [PDF.js](https://github.com/mozilla/pdf.js) by Mozilla, Apache 2.0 | Reads the text of a PDF in the browser |
| Solana and Pump | Hold the tokens and the record of who created each one |
| Next.js and PostgreSQL | Serve the pages and the list of published agents. Neither receives a question. |

The page [/technology](https://www.localpadai.fun/technology) follows one question through these parts.

### Models

| Model | Download | Needs | Run by us |
| --- | --- | --- | --- |
| Qwen3 0.6B, `Qwen3-0.6B-q4f32_1-MLC` (default) | 353 MB | WebGPU | Yes, see `QA.md` |
| Qwen3 0.6B in 16-bit, `Qwen3-0.6B-q4f16_1-MLC` | 353 MB | WebGPU with `shader-f16` | Not yet |
| Qwen3 1.7B, `Qwen3-1.7B-q4f32_1-MLC` | 986 MB | WebGPU | Yes, see `QA.md` |
| Qwen3 0.6B for processors, [`Qwen3-0.6B-Q4_K_M.gguf`](https://huggingface.co/unsloth/Qwen3-0.6B-GGUF) by Unsloth | 407 MB, or 414 MB in older browsers | WebAssembly SIMD, and about 802 MB of memory | Yes, see `QA.md` |

The app compares each model with what the browser reports and gives the reason when one can't run. Browsers don't reveal how much graphics memory a device has, so the app shows only what the model needs.

The last one is picked by itself, and only when the browser has no WebGPU or finds no graphics adapter. It is slower. The app doesn't start it on a device that reports less than 4 GB of memory.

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

A visitor needs a current browser and about 430 MB of free storage. With WebGPU the model runs on the graphics chip, and without it on the processor. Where neither works, the notes, Discover and Studio still do.

## Check it

| Command | What it covers |
| --- | --- |
| `npm run check` | Lint, types, unit tests, production build |
| `npm run test:e2e` | Every page and flow in Chromium, with a stand-in engine that only repeats notes. Build with `npm run build:test` first. |
| `npm run test:publish` | Publishing with a pretend wallet and a pretend Solana. Stop other dev servers in this folder first. |
| `npm run test:real` | The real model on WebGPU, with all outbound traffic blocked after loading. Build first. |
| `npm run test:real:cpu` | The real model on the processor, the same way. Needs no graphics hardware. Build first. |
| `npm run test:rehearsal` | A launch, a published agent and a second revision in a production build, with a real Postgres and the real Pump program. See `docs/release.md`. |
| `node scripts/qa-shots.mjs` | Retakes the pictures in `docs/qa` |
| `npm run measure:model` | Re-measures the pinned models: download sizes, file hashes, what they need and their structure |

### The simulated engine is a test tool

Interface tests can't download a 353 MB model for every click, so they use a stand-in that repeats lines from the notes (`src/lib/engine/simulated.ts`). It is left out of the live build, and the checks on GitHub fail if it gets in. Every screen that uses it says so. No answer it gives is recorded as a result.

`QA.md` records what was tested and how. `STATUS.md` lists what is finished, what is switched off and what a release still needs.

## How it fits together

- `src/lib/engine` loads WebLLM in a worker, or wllama where there is no graphics adapter (`wllama.ts`, `processor-worker.ts`). `host.ts` picks one. `profiles.ts` pins each model's revision, sizes and file hashes, `compat.ts` checks them against the browser, and `inspect.ts` turns measurements into the figures under a chat.
- `src/lib/retrieval.ts` picks the note excerpts. When nothing matches, the app says so and never asks the model.
- `src/lib/documents.ts` cuts a visitor's text or Markdown file into passages. They stay in their own browser database and never enter a manifest.
- `public/sw.js` and `src/lib/offline.ts` keep opened agent pages, so they load again without a connection. No conversation goes into those caches.
- `src/lib/chat` builds the prompt within the model's context and keeps one session per agent and revision.
- `src/lib/store/db.ts` keeps drafts, saved agents and saved chats in IndexedDB.
- `src/server` holds the registry: wallet sign-in, creator proof, signed revisions and launches. It has no route that accepts a conversation.
- `src/lib/pump` builds and inspects Pump `create_v2` transactions.

## Publishing

Publishing is open on the live site for Pump tokens that already exist. Launching is off, and your own copy starts with both off. `LOCALPAD_PUBLISH_ENABLED` and `LOCALPAD_LAUNCH_ENABLED` take effect only when the database, storage, RPC, session secret and origin are also set. Sending a launch needs `LOCALPAD_BROADCAST_ENABLED` too, and mainnet has to be named separately. `docs/release.md` has the steps to open it, `docs/threat-model.md` is for reviewers, and `docs/publication-proof.md` explains how anyone can verify a published agent.

## License

The code is MIT licensed, see `LICENSE`. The LocalPad name and logo in `public/brand` are not part of that licence. The bundled model library and the model have their own, listed in `public/models/NOTICE.txt`.
