# Runs of the real model

Each folder holds the unedited log and pictures of one run of `npm run test:real` ([the script](../../tests/real/proof.spec.ts)).

**2026-12-31.** Qwen3 0.6B on WebGPU, on a cloud machine without a graphics card, so the times are far slower than on real hardware. The network was blocked after the page loaded. `requestsAfterBlocking` lists what the page then tried to fetch: its own pages, which are loaded ahead of a click. None held a question.

- `lyra-offline.jpg`: Lyra answers from its notes.
- `tide-offline.jpg`: a second agent answers its own question. The model repeated the question first. LocalPad has left such a repeat out since.
- `proof.json`: questions, answers, times and requests.
