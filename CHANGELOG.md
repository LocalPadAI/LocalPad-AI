# Changelog

## Unreleased

Publishing is open for Pump tokens that already exist. Launching tokens is switched off.

- Studio offers only the networks the site can read, and says that a new token can't be created before it asks for a wallet.
- A launch can be sent, followed and picked up again after a closed page. It is switched off, and it has only run on our own computer.
- Two AI agents reviewed launching and publishing separately from the work on it. What they found and how it was fixed is in `docs/threat-model.md`. An outside review is still missing.
- Public files can be kept in the database, so publishing needs one service less.
- Our own code builds the launch transaction. The Pump and Solana libraries are only used to test it, which removes 11 known advisories from the site.
- Agents answer ordinary questions too. Fixed texts say who the agent is and explain about 45 crypto terms, the model answers the rest, and both are labelled. Facts about a token that no note holds are still not guessed.
- Qwen3 1.7B, called Balanced, now runs without 16-bit shaders. Creators can suggest it.
- Lyra has ten notes instead of three.
- The whole site is black on white, with the new black mark.
- One design system: twelve steps of space, five corners, eight text sizes, two icon sizes. It is written down in `DESIGN.md`.
- The home page opens with the product: Lyra's notes beside a short example conversation, and a field that runs the real agent.
- Blocks rise into place as you scroll to them, once each. With reduced motion they are simply there.
- The home page ends with the four example agents and an open place for yours. The logo is smaller, with bolder letters.
- Headings use one font, lighter and smaller. The italic is kept for lines quoted from a note.
- Thin lines are redrawn and stay sharp on ordinary screens.
- Studio: Undo is in view after you delete a note or an answer, and the first step says that nothing is created.
- Four example agents that answer from their notes with Qwen3 0.6B in the browser, through WebLLM and WebGPU.
- Agents also run on the processor, through wllama, where the browser offers no graphics chip.
- On the processor the model uses several threads, and reads the rules and the matching notes while a question is typed.
- Opened agent pages load and answer again without a connection.
- Studio: write, test, export and import an agent. Drafts stay in the browser.
- A choice of three models, a check of what the browser can run, and measured figures under each chat.
- An inspector beside the chat, share cards, and link pictures for each agent.
- The four example agents have marks of their own. A token's mark is still drawn from its address.
- The homepage note can be edited, and the answer follows it.
- Creators can write their own answer to a question. Visitors get it word for word, marked as the creator's, without the model.
- In Studio, an answer from the test chat can be replaced with your own words.
- Private PDF, text and Markdown documents that are searched on the device. A passage from a PDF names its page.
- The pages /technology and /proof, with the log of a real run in `docs/real-run`.
- 24 fixed questions answered by the real model, with every answer on /proof, the wrong ones too.
- A registry with wallet sign-in, creator proof and signed revisions, switched off.
