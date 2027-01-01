/**
 * LocalPad's own short explanations of common words. A small model invents meanings for terms like FDV,
 * so a question that asks for exactly one of these gets this text, without the model.
 */
export type Basic = { id: string; title: string; also: string[]; text: string };

const b = (title: string, also: string, text: string): Basic => ({ id: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'), title, also: also ? also.split('|') : [], text });

export const BASICS: readonly Basic[] = [
  b('Crypto wallet', 'wallet|solana wallet|phantom', 'A wallet is an app or device that holds the keys to your crypto and signs your transactions. The coins are recorded on the blockchain. Whoever has the keys controls them.'),
  b('Lost wallet', 'what happens if i lose my wallet|what if i lose my wallet|i lost my wallet|lost my wallet|i lost access to my wallet|lose my wallet', 'The coins stay on the blockchain. With your recovery phrase you can restore the wallet on another device. Without it nobody can get them back, and anyone who offers to do so for a fee is a scammer.'),
  b('Best wallet', 'best crypto wallet|best solana wallet|which wallet should i use|what wallet should i use|good wallet|safest wallet', 'That depends on you, and I don’t recommend a brand. A wallet app is quick for small amounts. A hardware wallet keeps the keys offline and suits larger ones. Get either only from the maker’s own website.'),
  b('Recovery phrase', 'seed phrase|secret phrase|secret recovery phrase|seed', 'A recovery phrase is a list of 12 or 24 words that can restore a wallet on any device. Anyone who has it can take everything in the wallet, so never share it or type it into a website.'),
  b('Private key', '', 'A private key is the secret that lets someone spend from a wallet. Never share it. No project or support team needs it.'),
  b('Blockchain', 'block chain|chain', 'A blockchain is a shared record of transactions kept by many computers at once. Anyone can read a public one, and past entries are very hard to change.'),
  b('Solana', 'sol', 'Solana is a public blockchain known for fast transactions and low fees. Its own coin is SOL, which also pays the network fees.'),
  b('Bitcoin', 'btc', 'Bitcoin is the first cryptocurrency, started in 2009. It runs on its own blockchain and is limited to 21 million coins.'),
  b('Ethereum', 'eth', 'Ethereum is a public blockchain that runs programs called smart contracts. Its own coin is ether, or ETH.'),
  b('Cryptocurrency', 'crypto', 'A cryptocurrency is digital money or a digital asset recorded on a blockchain. Prices can move a lot, and nobody guarantees a value.'),
  b('Token', 'crypto token|solana token', 'A token is an asset created on an existing blockchain such as Solana. Almost anyone can create one, so a token existing says nothing about its quality.'),
  b('Coin and token', 'difference between coin and token|difference between token and coin|difference between coins and tokens|coin vs token|token vs coin|coin', 'A coin is the native asset of its own blockchain, like SOL on Solana. A token is created on top of a blockchain that already exists. In everyday talk people mix the two words.'),
  b('Memecoin', 'meme coin|meme token|shitcoin', 'A memecoin is a token built around a joke, a picture or a trend. It usually has no product behind it, its price moves on attention, and most lose nearly all their value.'),
  b('Mint address', 'contract address|ca|token address|mint', 'A mint address is the unique identifier of one token on Solana. Names and tickers can be copied, so compare the whole address before you trust a token.'),
  b('Mint authority', '', 'The mint authority is the account allowed to create more of a token. When it has been revoked, no more can be created.'),
  b('Freeze authority', '', 'The freeze authority is the account allowed to freeze a token in someone’s wallet, so that it can’t be moved. Many projects revoke it to show that they can’t.'),
  b('Ticker', 'ticker symbol|symbol', 'A ticker is the short name of a token, like SOL. Tickers are not unique, so two different tokens can share one.'),
  b('Liquidity', '', 'Liquidity is how easily something can be bought or sold without moving its price much. With little liquidity, even a small sale can push the price down a lot.'),
  b('Liquidity pool', 'lp|pool', 'A liquidity pool holds two assets, for example a token and SOL, so that people can swap one for the other at any time. The price follows from how much of each is in the pool.'),
  b('Locked liquidity', 'liquidity lock|burned liquidity|burnt liquidity|lp burn|burned lp|locked lp', 'Locked liquidity can’t be taken out of the pool until a set date. Burned liquidity can never be taken out. Both make one kind of rug pull harder, but neither protects the price.'),
  b('Rug pull', 'rug|rugging|rugged', 'In a rug pull, the people behind a token take the liquidity or sell a large share at once, and the price collapses. Locks and revoked authorities lower some of that risk, never all of it.'),
  b('Slippage', 'slippage tolerance', 'Slippage is the difference between the price you expect and the price you get, because the price moves while your trade goes through. A slippage limit cancels the trade if the difference gets too large.'),
  b('Market cap', 'marketcap|market capitalization|mcap|mc', 'Market cap is the price of one token multiplied by the number of tokens in circulation. It is not the amount of money that could be taken out.'),
  b('FDV', 'fully diluted valuation|fully diluted value', 'FDV means fully diluted valuation: the price of one token multiplied by the total supply, including tokens that are still locked or not released yet.'),
  b('Supply', 'total supply|circulating supply|token supply|max supply', 'Total supply is how many tokens exist. Circulating supply is how many of those can be traded now, without the ones that are locked.'),
  b('Tokenomics', '', 'Tokenomics describes how a token is set up: how many there are, who holds them, when locked parts are released, and what the token is used for.'),
  b('Vesting', 'token lock|token vesting|cliff', 'Vesting releases locked tokens over time instead of all at once. It is often used for a team’s share, so that it can’t be sold on the first day.'),
  b('Dev wallet', 'developer wallet|team wallet', 'The dev wallet is the wallet of the person who created a token. People look at how much it holds, because a large sale from it can push the price down.'),
  b('Holder', 'token holder|diamond hands', 'A holder is anyone who has a token in their wallet.'),
  b('Whale', 'crypto whale', 'A whale is someone who holds so much of a token that their trades can move the price.'),
  b('Airdrop', '', 'An airdrop gives tokens to many wallets for free, often to early users. Scammers use fake airdrops too. Never enter a recovery phrase or sign something you don’t understand to claim one.'),
  b('Staking', '', 'Staking means locking up coins to help run a blockchain, in return for a reward. Some projects use the word for any program that pays you to lock up tokens.'),
  b('Network fee', 'gas|gas fee|transaction fee|priority fee', 'A network fee is the small amount you pay to have a transaction processed. On Solana it is paid in SOL and is usually far below one cent, more when the network is busy.'),
  b('DEX', 'decentralized exchange|decentralised exchange', 'A DEX is an exchange that runs on a blockchain. You trade straight from your own wallet, and no company holds your coins.'),
  b('CEX', 'centralized exchange|centralised exchange|crypto exchange|exchange', 'A CEX is an exchange run by a company. You open an account, and the company holds your coins for you.'),
  b('Bonding curve', '', 'A bonding curve sets a token’s price with a formula: each purchase raises it and each sale lowers it. Some launch sites use one until a token moves to a normal exchange.'),
  b('Smart contract', 'smart contracts|solana program', 'A smart contract is a program that runs on a blockchain and does what its code says. On Solana they are called programs.'),
  b('Validator', 'crypto validator|solana validator|node|running a validator|run a validator', 'A validator is a computer that checks transactions and helps keep a blockchain running. On Solana it needs strong hardware and pays voting fees all the time, so running one is expensive.'),
  b('DeFi', 'decentralized finance|decentralised finance', 'DeFi means financial services such as trading or lending that run as programs on a blockchain, without a bank in between.'),
  b('NFT', 'non fungible token|nonfungible token', 'An NFT is a token that is unique, often linked to a picture or a collectible. Owning one usually doesn’t give you the copyright.'),
  b('Stablecoin', 'stable coin|usdc|usdt', 'A stablecoin is a token meant to keep a steady value, usually one US dollar. It is only as safe as the reserves and the company behind it.'),
  b('DYOR', 'do your own research', 'DYOR means “do your own research”: check a project yourself instead of trusting what others say about it.'),
  b('ATH', 'all time high', 'ATH means all-time high, the highest price something has ever reached.'),
  b('Buying a token', 'how to buy token|buy token|buy token on solana|buy solana token|buy crypto', 'In general you need a Solana wallet with some SOL, and then swap SOL for the token on an exchange. Compare the full mint address first, because names and tickers can be copied. This explains how it works and is no advice to buy anything.'),
  b('AI agent', 'agent|ai agents', 'Here, an AI agent is a small assistant for one project. Its creator writes the public notes, and an AI model in your browser answers from them.'),
  b('AI model', 'model|language model|large language model|llm', 'An AI language model is a program that learned patterns from a lot of text and writes one word after another. It can sound sure and still be wrong.'),
  b('Local AI', 'on device ai|browser ai', 'Local AI runs on your own device instead of a company’s servers. Here the model is downloaded once, and your questions stay in this browser.'),
  b('LocalPad', 'local pad', 'LocalPad lets a project give its token an AI agent that answers from public notes. The AI runs in the visitor’s browser, so nobody else sees the chat. Launching tokens isn’t open yet.'),
];

const LEAD = /^(?:(?:so|ok|okay|hey|hi|hello|pls|please|and|but|lyra)[\s,]+)*(?:(?:can|could|would) (?:you|u) )?(?:please )?(?:explain(?: to me| me)?(?: what| how)?|define|describe|tell me(?: about| what)?|what(?:s| is| are| does| do| exactly is)?|how (?:do i|can i|do you|does|do|to)|meaning of|whats the meaning of)\b(?: the meaning of)?/;
const TAIL = /(?:\s+(?:is|are|mean|means|meant|do|does|work|works|stand for|stands for|in crypto|in simple (?:words|terms)|for dummies|exactly|please|pls|again|to me|then|here|like i am 5))+$/;
const key = (text: string) => text.split(' ').filter((w) => w && !/^(?:a|an|the|my|some)$/.test(w)).map((w) => (w.length > 3 && w.endsWith('s') && !/(?:ss|us|is|ics)$/.test(w) ? w.slice(0, -1) : w)).join(' ');
const index = new Map(BASICS.flatMap((basic) => [basic.title.toLowerCase(), ...basic.also].map((name) => [key(name), basic] as const)));
const clean = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[’'`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The explanation someone asks for, and the exact term they used. Only whole matches count: "what is the supply of LYRA" is about LYRA. */
export function basicFor(question: string): { basic: Basic; term: string } | null {
  const text = clean(question);
  const bare = index.get(key(text));
  if (bare && (/\?\s*$/.test(question) || text.split(' ').length > 2)) return { basic: bare, term: key(text) };
  const lead = LEAD.exec(text);
  if (!lead) return null;
  const term = key(text.slice(lead[0].length).trim().replace(TAIL, '').trim());
  const basic = index.get(term);
  return basic ? { basic, term } : null;
}
