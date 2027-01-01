# Threat model and review scope

For someone outside the project who checks LocalPad before real money moves. Nobody has done that yet. The findings at the end are our own.

## What is worth attacking

1. A creator's SOL: a second payment, a hidden cost, or a transaction other than the one on screen.
2. The link between a token and its agent: publishing for a token someone else created.
3. What visitors type. Questions, answers, drafts and private documents must stay in the browser.
4. Visitors' browsers, through the text, links and images of an agent a stranger published.

LocalPad never has a private key. It takes no fee and makes no purchase for anyone.

## Who we trust

| Party | Trusted for | Not trusted for |
| --- | --- | --- |
| The wallet | Showing and signing requests | |
| LocalPad's server | Preparing launches, listing agents | What the wallet signs. The browser works out the sign-in text and the token's metadata link itself, decodes each launch, and refuses anything else. |
| The Solana RPC provider | Honest answers about the chain | Being up to date. Reads are tied to a slot, so a node that lags gives an error. |
| A creator | Nothing | Their text is shown as text, and their links carry a warning. |
| The model | Nothing | Its output has no route to a wallet, a link or a request. |

A dishonest RPC provider could deceive the server about who created a token. It couldn't sign for a creator.

If our own server or the code it delivers were replaced, the browser checks would be replaced with it. The wallet's own screen is then the last line.

## The launch

| Step | Where | What protects it |
| --- | --- | --- |
| The browser makes the mint key | `PublishPanel.tsx` | It never leaves the page and is used for one signature. |
| The server builds and simulates | `src/server/launch.ts` `prepareLaunch` | Every amount comes from the simulation. If the sums don't match, nothing is offered. |
| The browser checks the bytes | `src/lib/pump/inspect.ts` | Exactly one `create_v2` and a bounded priority fee, with the expected accounts, name, symbol, creator, and a link whose hash comes from the draft on screen. |
| The wallet signs, then the mint key | `PublishPanel.tsx` | The signed message must be the one that was inspected. |
| The server sends | `submitLaunch` | Same wallet, same bytes as prepared, both signatures valid. The attempt is stored before it is sent. |
| The chain decides | `settle` | Only finalized state counts. |

An attempt goes from `reserved` to `prepared` to `sent`, and ends as `confirmed`, `expired` or `failed`. A unique index lets a wallet have one `sent` launch on each network. Each launch also names the latest one its creator had been shown, and no two can name the same one. So a launch that was tested in another tab, before an earlier token was seen, can't be sent. `expired` needs a finalized block height past the deadline and, read from a node at least that far, no mint account. A token that exists but can't be read stays `sent`. The same signed bytes may be sent many times, because Solana runs them at most once.

## Please attack

- `src/server/launch.ts`: can anyone pay twice, or be told that nothing was paid when it was?
- `src/lib/pump/inspect.ts`, `transaction.ts`, `bytes.ts`: a transaction that passes and does something else
- `src/server/pump/evidence.ts`: a token that appears to be created by another wallet
- `src/server/auth.ts`, `http.ts`: sessions, origins and rate limits behind Vercel
- `src/server/assets.ts`, `storage.ts` and the routes that serve them: content that runs on our origin
- `src/lib/csp.ts` and the agent pages: text from a stranger that runs or imitates LocalPad
- `public/sw.js`: an old or wrong page that stays

Out of scope: Pump's own programs, wallets, Solana, and wrong answers from the model.

## How to run it

`docs/release.md` has the local rehearsal with the real Pump program. No account and no coins are needed.

```
npm ci
npm test
npm run test:publish
```

## What our own review found

Two reviewers who hadn't written the code attacked the server and the browser side separately, on 1 January 2027. Both were AI agents run by this project, so this is not the outside review. They found nothing critical. Each fix has a test, unless it says otherwise.

| Found | Fixed by |
| --- | --- |
| Two open tabs, or a reload during sending, could lead to paying for two tokens | Each launch names the one before it, and the database refuses a second with the same name |
| A lost answer after publishing could offer a new token for the same draft | The draft takes the token's address before its agent is sent |
| A token with a long history could be called wrong, with the advice to start again | Only a creation that was read and is wrong ends a launch |
| The browser compared the server's metadata link with itself, and took the network and sign-in text from the server | The browser works all three out itself |
| A draft changed in another tab could be signed in its old form | Work that began with an older draft is dropped, before and after each signature |
| A launch of one draft could get another draft's agent without a word | The token's name is shown, with a warning if it differs |
| Connecting a wallet uploaded the whole draft | Connecting uploads nothing. Testing a launch is a second step that says what it sends, and the notes stay in the browser |
| An agent's note titles appeared under the label "by LocalPad" | The label names the creator, secrets in such answers get a warning, and names with "LocalPad" are refused |
| Images could fill the database, and some routes did costly work for free | A daily limit, unused images are deleted after a day, and limits for creator searches and test runs |
| A launch the node refused was sent again without a test | The node tests it each time |
| Invisible letters were allowed in names | They are removed |
| Switching launches off hid tokens that were already paid for | Looking them up depends only on publishing |

One of them then attacked the fixes. Paying twice no longer worked. It found smaller faults, which are fixed too: a failed launch that later read as free, a wallet that could be locked out after sending a launch by itself, a shared upload limit that junk could use up, a wrong message when a draft changed during sending, and a clean-up that could take an image at a bad moment.

## Known and accepted

- WebLLM doesn't check the model's weights against a hash. They come over HTTPS from a pinned commit. Wrong weights could change answers, and answers can't do anything.
- If a Solana node loses a finalized creation for good, that launch stays `sent` and its wallet can't start another on that network. An operator has to look at the chain and set `state` by hand.
- Signing out doesn't end a copied session cookie. It lasts 30 minutes at most, and can't publish or launch without a signature from the wallet.
- Requests are limited by the address Vercel reports. Another proxy in front would put its users in one bucket.
- Letters that look alike in other alphabets are allowed in names.
- The checks on GitHub use version tags of GitHub's own actions, not fixed commits. They hold no secrets.
