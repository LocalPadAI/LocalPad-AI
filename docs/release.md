# Opening publishing and launching

Everything here is off until its flag is set. Do the steps in order, and stop where a check fails.

## 1. What you need

- A Postgres database, version 14 or later. It also keeps the public files, so there is no separate storage.
- A Solana RPC address for each network you open, from a provider with full transaction history. Keep it secret, because the address usually contains a key.
- A session secret: `openssl rand -hex 32`

## 2. Set it up with everything off

Put these in `.env.release`. Git ignores it. Set the same values in the host's settings.

```
LOCALPAD_ORIGIN=https://www.localpadai.fun
SESSION_SECRET=
DATABASE_URL=
LOCALPAD_STORAGE=database
SOLANA_RPC_DEVNET_URL=
SOLANA_RPC_MAINNET_URL=
```

The origin has to be the address people end up on. `localpadai.fun` redirects to `www`, and a wallet signs the name of the site, so the wrong one refuses every sign-in.

```
node --env-file=.env.release scripts/migrate.mjs
node --env-file=.env.release scripts/release-check.mjs
```

The second command only reads. It exits with 1 if anything is missing or wrong.

## 3. Rehearse it on this machine

This runs a launch, a published agent and a second revision through the production build. The Solana node is local, and runs copies of the real Pump, Mayhem and Token-2022 programs. It reads them from the network once and sends nothing out.

```
npm run build:test
node tests/rehearsal/chain.mjs mainnet-beta 8899
```

In a second terminal, with an empty Postgres database in `DATABASE_URL`:

```
npm run db:migrate
REHEARSAL_WALLET=test-key.json REHEARSAL_RPC=http://127.0.0.1:8899 npm run test:rehearsal
```

`test-key.json` is a throwaway key in the format of `solana-keygen`. Start the node with the same `REHEARSAL_WALLET` and it gives that wallet coins. Add `lost` after the port to drop the first transaction.

## 4. Rehearse it on devnet

Use the same command with `REHEARSAL_RPC=https://api.devnet.solana.com`. The wallet needs about 0.01 devnet SOL from https://faucet.solana.com. This one does send to a public network. Its coins have no value.

Then do it once by hand with a real wallet extension: set the three flags on a preview deployment with its own database, and leave `LOCALPAD_BROADCAST_NETWORKS` empty, which means devnet only. Try closing the page right after signing, too.

## 5. Open it

1. `LOCALPAD_PUBLISH_ENABLED=true` opens publishing for tokens that already exist. It costs creators nothing.
2. `LOCALPAD_LAUNCH_ENABLED=true` shows the costs of a new token. Nothing can be sent.
3. Have someone outside the project review `docs/threat-model.md` and the code it names.
4. `LOCALPAD_BROADCAST_ENABLED=true` and `LOCALPAD_BROADCAST_NETWORKS=devnet,mainnet-beta` let creators spend real SOL.

Run the release check after each change, and change the sentences that `STATUS.md` lists.

## If something goes wrong

- **Stop sending:** remove `LOCALPAD_BROADCAST_ENABLED` and deploy again. Launches that were already sent can still be looked up and published. They are no longer sent again.
- **Someone paid and sees no token:** they connect the same wallet on the review step. LocalPad looks at the chain and continues from there. By hand: `select state, mint, tx_signature, sent_at from launches where owner = '<wallet>'`, then open the signature in an explorer.
- **A bad agent:** `npm run moderate -- reports`, then `npm run moderate -- delist <network> <mint> <reason>`.
- **Lost database:** tokens are on Solana and are safe. The published agents are only in the database, so turn on backups.
- **A leaked session secret:** change it. Everyone has to sign in again and nothing else is lost. It can't move coins or publish by itself, because each revision needs a signature from the creator's wallet.
