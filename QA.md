# QA record, 31 December 2026

Two kinds of test, never mixed. **Simulated** tests use a stand-in engine that repeats lines from the notes. It exists to test the interface. **Real** tests run the actual model, on WebGPU or on the processor.

## Real model on WebGPU

| | |
| --- | --- |
| Device | Cloud Linux machine without a graphics card. WebGPU ran on the processor, so every time below is far slower than on real hardware. |
| Browser | Chrome for Testing 159 |
| Model | Qwen3 0.6B, `Qwen3-0.6B-q4f32_1-MLC`, at the commit pinned in `src/lib/engine/model-lock.json` |
| First download | 353 MB with real progress, ready in about 10 s on a data-centre connection |
| Start from the browser's store | Under 10 s, no model file fetched again |
| Answer with all network access blocked | Passed. "Who can read this chat?" gave "Only you can read this chat.", with the note This chat as its source, in 689 s on this machine. A run the same day with an older version of Lyra's notes also passed. An earlier run with a random word added to the question failed: the model wrote "The notes don't say." about 30 times until its length limit. The prompt has changed since, and the app now stops a repeating answer and shows the closest line of the notes (`tests/unit/session.test.ts`). Unusual wording can still make this small model refuse a question it could answer. |
| Opening an agent again with no connection | Passed, in a separate run. The page was reloaded with the network off, and the model started from the browser's store in 2.4 s. It answered "When are office hours?", from the notes Lyra had then, by repeating the question, then "Office hours are on Thursdays at 17:00 UTC, and you should bring a draft of fewer than 200 words." after 691 s. The inspector reported 465 s to the first token, then 0.16 tokens a second, on two processor cores shared with other work. |
| Switching to a second agent while offline | Passed in the same run. Tide was asked "How much does the dev hold?", which only Lyra's notes cover, and said that its notes don't cover it. Its own question, "Can two tokens share a ticker?", gave "Yes." in 508 s, with no model file fetched again. |
| The question never leaves the device | Passed in the same run. The addresses and contents of all requests were searched for the words of both questions, and none held them. |

**Qwen3 1.7B, Balanced** (`Qwen3-1.7B-q4f32_1-MLC`), ran on 1 January 2027 on the same machine: 986 MB downloaded and ready in 11 s. With the network blocked, "How much does the dev hold?" gave "The dev holds 5% of the supply.", with the right line from the right note, in 1155 s on this machine without a graphics card. One question is all it has answered in a browser so far.

The raw logs of these runs, with pictures of the first two, with the network blocked are in [docs/real-run](docs/real-run).

## Real model on the processor

The way for browsers without a graphics adapter. `npm run test:real:cpu` runs all of it against a production build.

| | |
| --- | --- |
| Device | Cloud Linux machine, four cores at 2.3 GHz shared with other work, load 2.4 at the start. The model used two threads. |
| Browser | Headless Chromium 159, which offers no WebGPU adapter |
| Model | `Qwen3-0.6B-Q4_K_M` through wllama 4.1.0, at the commit pinned in `src/lib/engine/processor-lock.json` |
| First download | 407 MB, stopped part way and resumed from byte 58,720,256, ready 7.8 s after the first press on a data-centre connection |
| Start from the browser's store | 3.4 s, no model file fetched |
| Lyra, all outside addresses blocked | "Who can read this chat?" gave "Only you can read this chat, because it stays on your device." It was asked the moment the model was ready, so little had been read ahead. First words after 5.4 s, whole answer after 6.2 s. The inspector showed 42.8 tokens a second for reading the prompt and 13.0 for writing. |
| Tide, still blocked | "How much does the dev hold?" was answered with "Tide's notes don't cover that." "Can two tokens share a ticker?" gave "Yes, two tokens can share a ticker." after 9.1 s, with no model file fetched. |
| Stop during an answer | The interface stopped in 0.1 s |
| The question never leaves the device | The addresses and contents of all requests were searched. None held a question. |
| Removing the files | No model file was left in the browser |

The same day, on the same machine, the built app also gave real answers in two other engines. These are Playwright's own Linux builds, not the browsers people install.

| Engine | Ready, download included | "Who can read this chat?" | "How much does the dev hold?" | Start from the store |
| --- | --- | --- | --- | --- |
| Playwright's Firefox 155.0 on Linux | 11.8 s | Right, 8.0 s | Right, 8.9 s | 5.1 s |
| Playwright's WebKit 26.6 on Linux | 13.4 s | Right, 8.6 s | Right, 8.7 s | 17.7 s |

The same test also passed on a machine of GitHub's, where everyone can see it: [run 52911645662](https://github.com/LocalPadAI/LocalPad-AI/actions/runs/52911645662), 31 December 2026, when the model still used one thread and read nothing ahead. "Who can read this chat?" took 13.2 s with the network blocked, and Tide's question 14.7 s. `.github/workflows/real-model.yml` repeats it every Monday.

wllama's second build, for older browsers, was tried in Chromium with stack switching taken away. It answered the first question rightly in 11.3 s, with two threads. No old browser has run it.

### Reading ahead, and several threads

The model reads the agent's rules and the notes that match while a question is being typed, on up to four threads. Measured in Chromium on the same machine, with two threads, from sending a question to its first words:

| | One thread, nothing read ahead | Now |
| --- | --- | --- |
| "How much does the dev hold?", typed | 10.9 s | 3.3 s |
| "Who can mint more tokens?", typed | 10.8 s | 1.8 s |
| The first suggested question, some seconds after the start | not timed | 0.2 s |

The 24 questions below were asked again this way, and all 24 answers were word for word the same. Memory stayed at about 930 MB over nine answers.

The raw log and pictures are in [docs/real-run/2026-12-31-processor-threads](docs/real-run/2026-12-31-processor-threads). The run from before is in [docs/real-run/2026-12-31-processor](docs/real-run/2026-12-31-processor).

## How often it is right

`node scripts/answer-test.mjs` asks the four example agents 24 fixed questions and keeps every answer in `src/lib/answer-test.json`. The Proof page shows all of them. This run used the model for processors, on the machine above. The model for graphics chips hasn't been through it.

| | |
| --- | --- |
| The notes have the answer, 16 questions | 12 right, 2 missed, 2 wrong |
| The notes don't cover it, 8 questions | 8 of 8 declined |

- **Wrong:** "Is Korean open?" gave "Korean is open." The notes say Korean is full until March. Asked how to tell two tokens with the same ticker apart, Tide said only that two tokens can share a ticker, and not that you check the mint address.
- **Missed:** "Can I approve my own page?" and "What resolution are the scans?"

These numbers come from a second run. In the first, "Can anyone else read this chat?" found no note, because the search took "anyone" and "else" for topics. The search now skips such words. The marking script also took "found no clear answer" for an answer, and didn't accept "nobody" as a no. Both were fixed, and all 24 questions were asked again. We wrote the questions, so this isn't an independent test.

On 1 January 2027 all 24 were asked again, because Lyra had ten notes by then and agents had begun to answer ordinary questions. The counts came out the same: 12 right, 2 missed, 2 wrong, 8 of 8 declined.

### Ordinary questions

The same day Lyra was asked 22 questions in one chat with Qwen3 0.6B on the processor. Nothing about the token was invented. General answers by this model are often weak: its jokes made no sense, it explained the blue sky with "a mixture of water and air", and it said that running a validator takes no significant investment, which is wrong. That term has a fixed answer now. Qwen3 1.7B answered the same kind of question clearly better in a comparison outside the browser (llama.cpp, 4-bit), but named a former president as the current one. Questions about current events now get a fixed answer.

## Not tested

| What | Status |
| --- | --- |
| The real model on a physical graphics card, laptop or phone | Untested |
| Speed on real hardware: first word, words per second, 60 frames per second | Untested |
| Safari, Firefox, Edge, Android, iPhone | Untested as people install them. Only the two Playwright builds above have run. |
| A device with little memory | Untested. The gate at 4 GB and the messages are only simulated. |
| Qwen3 0.6B in 16-bit | Never run. This machine has no 16-bit shaders. The app says so where you choose a model. |
| A real wallet extension (Phantom, Solflare, Backpack) | Untested |
| Publishing against a real Solana RPC and HTTP storage | Untested |
| Sending a token launch | Not written |
| A real graphics driver reset or a full disk | Untested. The simulated engine covers how the interface reacts. |
| Screen readers | Untested by ear. Names, roles, focus and announcements are checked in the browser tests. |

## Simulated and automated

| Suite | Result |
| --- | --- |
| Lint, types, production build | Clean |
| Unit and server tests, `npm test` | 395 of 395 pass. The registry tests also passed on PostgreSQL 16. |
| Browser tests against the production build, `npm run test:e2e` | 166 of 166 pass in Chromium 153. One of them failed in the full run, because this machine was busy and the click came before the page was ready. The test now waits for the page, and then passed 5 times out of 5. |
| Publishing with a pretend wallet and a pretend Solana, `npm run test:publish` | 8 of 8 pass |

The browser tests cover consent before any download, stop and resume, a lost graphics device, no WebGPU, no graphics adapter, too little memory, a full browser store, sources, missing notes, switching projects, saved chats, focus and Back, keyboard use, long names, reduced motion, and sideways scroll from 320 to 1920 pixels. They also check that neither a question, draft text nor a document appears in any request.

The newer ones cover the choice of model with the reason for each one that can't run, a remembered model that no longer fits, the inspector, files turned into notes, private documents, and agent pages that load with the network switched off. The offline tests use the real service worker, and look through its caches for a question. The simulated engine shows no speed anywhere, so the tests also check that none appears.

The server tests cover wrong domains, reused and expired nonces, other signers, changed signatures, unknown models and abilities, stale revisions, duplicate and interrupted publications, and recovery when the token exists but publishing failed.

## Pictures

Taken from a test build with the simulated engine. The dashed notice in them appears only with that engine. `node scripts/qa-shots.mjs` retakes them.

| State | 1440 | 390 |
| --- | --- | --- |
| Home, first screen | [home](docs/qa/home-1440.jpg) | [home](docs/qa/home-390.jpg) |
| Home, whole page | [home-full](docs/qa/home-full-1440.jpg) | [home-full](docs/qa/home-full-390.jpg) |
| Discover | [discover](docs/qa/discover-1440.jpg) | [discover](docs/qa/discover-390.jpg) |
| Technology, whole page | [technology](docs/qa/technology-1440.jpg) | [technology](docs/qa/technology-390.jpg) |
| Device settings, whole page | [device](docs/qa/device-1440.jpg) | [device](docs/qa/device-390.jpg) |
| Consent | [consent](docs/qa/consent-1440.jpg) | [consent](docs/qa/consent-390.jpg) |
| Conversation | [conversation](docs/qa/conversation-1440.jpg) | [conversation](docs/qa/conversation-390.jpg) |
| Studio, agent step | [studio](docs/qa/studio-1440.jpg) | [studio](docs/qa/studio-390.jpg) |
| Studio, review step | [studio-review](docs/qa/studio-review-1440.jpg) | [studio-review](docs/qa/studio-review-390.jpg) |
| Longest name allowed | [studio-long-name](docs/qa/studio-long-name-1440.jpg) | [studio-long-name](docs/qa/studio-long-name-390.jpg) |

Also at 320, 768 and 1280: `home-full` and `conversation`. At 1440: [reduced motion](docs/qa/home-reduced-motion-1440.jpg), [no graphics chip](docs/qa/no-gpu-1440.jpg) and [a browser that can't run a model](docs/qa/cannot-run-1440.jpg). The first screen was compared side by side with the supplied design.
