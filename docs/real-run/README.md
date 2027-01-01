# Runs of the real model

Each folder holds the unedited log and pictures of one run. The first two are runs of `npm run test:real` ([the script](../../tests/real/proof.spec.ts)). Both used Qwen3 0.6B on WebGPU, on a cloud machine without a graphics card, so the times are far slower than on real hardware. The network was blocked after the page loaded. `requestsAfterBlocking` lists what the page then tried to fetch: its own pages, which are loaded ahead of a click. None held a question.

**2026-12-31-token-questions.** The current notes. The site quotes this run.

- `lyra-offline.jpg`: Lyra answers "Who can read this chat?" from its notes.
- `tide-offline.jpg`: a second agent answers its own question.
- `proof.json`: questions, answers, times and requests.

**2027-01-01-balanced.** Qwen3 1.7B, started from the site's own model choice, with a small script instead of the test above. It answers one question with the network blocked.

**2026-12-31.** An earlier run, with the notes Lyra had then. In `tide-offline.jpg` the model repeated the question before its answer. LocalPad has left such a repeat out since.

**2026-12-31-processor.** A run of `npm run test:real:cpu` ([the script](../../tests/real/processor.spec.ts)), in a browser without a graphics adapter. The model ran through wllama on one processor core, and read nothing ahead.

**2026-12-31-processor-threads.** The same test after LocalPad began to use several threads and to read ahead. Here it used two. The site quotes this run.
