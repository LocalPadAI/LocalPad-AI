# Publication proof

Every published revision carries a proof that anyone can check without trusting LocalPad.

## What is signed

The creator's wallet signs this text. It is a message, not a transaction.

```
LocalPad: approve this public agent

Site: https://localpad.example
Network: mainnet-beta
Mint: <mint address>
Revision: 1
Content SHA-256: <64 hex characters>
Expires: 2026-01-01T00:00:00.000Z

Signing makes this revision public. It is not a transaction and moves no funds.
```

Lines are joined with `\n` and there is no final newline. The server rebuilds the text from the manifest it
received and compares every byte. It refuses an approval that has expired or that expires more than 11 minutes ahead.
The expiry limits when an approval can be used. A published proof stays valid after it.

## The digest

The digest is the SHA-256 of the manifest as canonical JSON in UTF-8: keys sorted by UTF-16 code unit, no
whitespace, `JSON.stringify` escaping. Manifests hold only strings, integers, arrays and null, so this
equals RFC 8785.

## What the API returns

`GET /api/agents/<network>/<mint>` returns the manifest and a `proof`:

| Field | Meaning |
| --- | --- |
| `digest` | SHA-256 of the canonical manifest |
| `signedMessage` | The exact text that was signed |
| `signature` | Ed25519 signature, base58 |
| `creator` | The wallet that signed, a base58 public key |
| `uri` | The stored canonical manifest, addressed by its digest |

## Check it yourself

```
node scripts/verify-publication.mjs https://localpad.example mainnet-beta <mint>
```

The script uses only Node built-ins and none of the app's code. It recomputes the digest from the manifest,
fetches the stored copy and hashes it, rebuilds the approval text, and checks the signature. It exits with 0
when everything holds, 1 when something does not, and 2 for wrong arguments.

Proofs name the site they were approved for. If the site later moves to another domain, pass the old address:

```
node scripts/verify-publication.mjs https://new.example mainnet-beta <mint> --signed-origin https://old.example
```

## Who created the mint

The script does not check this part. Before accepting a revision the server finds the finalized transaction that created the mint and requires:

- a direct call to the official Pump program, `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P`, with `create` or `create_v2`
- signatures from both the mint and the user
- a creator written into the coin that is that same user
- that wallet to be the one that signed in and approved the revision

`GET /api/mint/<network>/<mint>/creator` returns the transaction signature, so you can open it in any Solana
explorer and check the same facts. A mint created through another program, or whose creator is not its signer,
is reported as `unproven` and cannot be published.

This is evidence of authorship. It is not an endorsement, and it says nothing about the value of a token.

## Removing an agent

Moderation is done in the database by the site operator:

```sql
-- Hidden from lists, 410 on its page, no new revisions. Stored files stay reachable by digest.
update agents set status = 'delisted', status_reason = '...' where network = '...' and mint = '...';
-- Stops this site from serving one stored file. Copies already cached elsewhere are not affected.
insert into blocked_content (digest, reason) values ('...', '...');
```

Published revisions cannot be edited or deleted. A database trigger rejects it.
