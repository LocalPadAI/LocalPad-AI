# Status

Live at https://www.localpadai.fun.

## Finished

- **Running an agent:** consent, real download progress, stop and resume, streaming answers, quoted sources, drafts, saved chats, unload and delete. It works from the home page, Discover, agent pages and Studio.
- **Models:** a choice of three pinned Qwen3 builds, checked against what the browser reports, with the reason when one can't run. Two of them are marked untested.
- **Without a graphics chip:** the model runs on the processor through wllama, from its own pinned file. Every part of that file is checked before it is used. It is slower, so it uses up to four threads, at most half the cores, and reads the agent's rules and matching notes while the question is still being typed. A phone gets one thread.
- **Runtime inspector:** measured speed, sizes, storage and hardware facts under each chat and in Device settings. A figure that wasn't measured stays blank, with the reason.
- **Documents:** a visitor can give an agent a private text or Markdown file. Studio can turn a file into notes, after review.
- **Offline:** opened agent pages load again without a connection.
- **Technology:** the page /technology follows a question through the runtime, and the home page names the parts under the hero.
- **Home:** live threads, a note whose edits change the answer, marks drawn from any mint address, a look at Studio, and a live count of the page's requests.
- **Discover:** search by name, ticker or mint, command menu, saved and recent agents, unknown and invalid mints.
- **Studio:** token, agent and review steps, fresh tests after each edit, undo, image handling, import and export. Drafts stay in the browser.
- **Registry:** wallet sign-in, proof of the original creator, signed revisions, reports, and a script that verifies a published agent.
- **Token launch:** it builds, inspects and simulates the transaction, lists its costs, sends it once the creator has signed, and follows it until it is final. It recovers from closed pages and lost answers. It was run on this machine against copies of the real Pump programs from mainnet and devnet, and has never sent anything to a public network.

## Switched off

| What | What it needs |
| --- | --- |
| Publishing agents | A Postgres database with `npm run db:migrate` applied, `LOCALPAD_STORAGE=database`, `SESSION_SECRET`, a Solana RPC, `LOCALPAD_ORIGIN` and `LOCALPAD_PUBLISH_ENABLED=true` |
| Preparing a token launch | The same, plus `LOCALPAD_LAUNCH_ENABLED=true` |
| Sending a launch | Release approval, then `LOCALPAD_BROADCAST_ENABLED=true`. Mainnet also has to be named in `LOCALPAD_BROADCAST_NETWORKS`. |

`docs/release.md` has the steps in order, and `npm run release:check` tests the settings. `.env.example` describes each setting. Without them the live site says that publishing isn't open yet, and Discover shows only the examples.

## Before a release

1. When launching opens, change the sentence under the headline in `HomeHero.tsx`, the description in `layout.tsx` and the table in the README. They say that it isn't open.
2. Set `LOCALPAD_ORIGIN` to `https://www.localpadai.fun`. Sign-in messages are tied to that address. Until then the site uses the address Vercel reports.
3. Run an agent on real hardware: a laptop and a phone, in Chrome, Edge and Safari. `QA.md` lists what is untested.
4. Launch a token and publish its agent on devnet with a real wallet extension.
5. Have the registry and the launch reviewed by someone independent. `docs/threat-model.md` is written for them.

## Known limits

- The default model is small (Qwen3 0.6B). It can miss or misstate an answer that is in the notes, so the matching line of the note is always shown beside the reply.
- Offline, only agent pages opened before load again. The first visit needs a connection, and private browsing may keep nothing.
- The browser checks the model's compiled code, tokenizer and settings against pinned hashes. WebLLM has no such check for the weights. They come over HTTPS from a pinned commit. On the processor every byte of the weights is checked.
- On the processor a question that is pasted and sent at once can't be read ahead, so it takes longer than a typed one. Several threads have been tried in test builds of Chromium, Firefox and WebKit on Linux, not in browsers as people install them. A browser that doesn't report its memory, such as Safari or Firefox, can't be turned away in advance when there is too little.
- Documents are searched by words, not by meaning. A page of a PDF that is only a picture can't be read, and neither can Word files.
- An answer written by the creator is only given when the question has the same words, apart from small ones. Any other wording goes to the model.
- Tokens made with Pump's older `create` instruction, which recorded no creator, can't be claimed.
- Reduced motion and machines without a graphics card get still versions of the live drawings.
