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

Publishing an agent and preparing a token launch are switched off on the live site. One route can send a transaction, `POST /api/launch/submit`. It answers 403 until its own flag is set, and each network has to be named. `docs/threat-model.md` says what we defend, how, and what we'd like an outsider to attack. Nobody outside the project has reviewed it yet.

## Known advisories

`npm audit --omit=dev` reports none. Plain `npm audit` also lists packages that `@pump-fun/pump-sdk` and `@solana/web3.js` bring with them. Only the tests use those two, to compare our launch transaction with the official one. They aren't part of the site.
