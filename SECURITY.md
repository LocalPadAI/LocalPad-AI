# Security

## Reporting a problem

Please don't put the details of a vulnerability in a public issue. If the Security tab of this repository offers "Report a vulnerability", use that. Otherwise open an issue that says only that you found one, and we'll agree on a private way to talk.

Useful in a report: the page or file, the steps, the browser, and what someone could gain.

## What matters most

- Any request that carries a question, an answer, a draft or a private document.
- A way to run code in the page through a project's notes, name, image or links.
- A published record that claims a creator who didn't sign it.
- Model code or a tokenizer that loads without matching its pinned fingerprint.

The small model being wrong, or being talked into a wrong answer, isn't a vulnerability. It has no tools, no keys and no access to a wallet. If it leads to one of the points above, it is.

## What is switched off

Publishing an agent and preparing a token launch are switched off on the live site. No code in this repository sends a transaction.

## Known advisories

`npm audit` lists 11 advisories in packages that `@pump-fun/pump-sdk` and `@solana/web3.js` bring with them (`bigint-buffer`, `toml`, `stream-json`, `uuid`). Only `src/server/pump/create.ts` imports those two, to prepare a launch, which is switched off. They have to be resolved before launching is switched on. `npm audit fix --force` installs versions that break the build, so don't use it here.
