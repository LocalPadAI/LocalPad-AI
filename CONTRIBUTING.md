# Contributing

You need Node 22 or newer.

```bash
npm ci
```

```bash
npm run dev
```

Before you open a pull request:

```bash
npm run check
```

```bash
npm run build:test && npm run test:e2e
```

## Two kinds of test

- **Interface tests** (`tests/e2e`) use a simulated engine that repeats lines from the notes. They say nothing about the model.
- **Real tests** (`tests/real`) load the actual model. They download 353 MB and need a browser with WebGPU.

Never record an answer or a time from the simulated engine as a result.

## Some rules

- A question, an answer or a private document must never be part of a request. If your change adds a request, add a test that searches it.
- Numbers on the site come from a run. Put the run in `QA.md` first, then change `src/lib/checks.ts`.
- If something isn't built or tested, the site says so.
- Model files are pinned by commit and hash in `src/lib/engine/model-lock.json`. `npm run measure:model` measures them again.

A run on your own laptop or phone is the most useful thing you can send. Use the "Real device" issue form.
