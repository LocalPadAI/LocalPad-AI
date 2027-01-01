import { PROFILES, type ModelProfile } from '@/lib/engine/profiles';
import type { Manifest } from '@/lib/manifest';
import { terms, type Excerpt } from '@/lib/retrieval';
import { basicFor } from './basics';

/**
 * Decides who answers a question that no written answer settled. The notes come first. What a small
 * model gets wrong with confidence has fixed words: who it is, what a term means, and whether
 * something is safe or worth buying. A fact about the project that no note holds is never guessed.
 * Everything else goes to the model as ordinary conversation.
 */
export type Route =
  | { to: 'notes' }
  | { to: 'model' }
  | { to: 'missing' }
  /** `chat`: about the agent itself. `basics`: a term. `caution`: a judgement it must not make. */
  | { to: 'said'; by: Said; text: string; notes?: readonly string[] };
export type Said = 'chat' | 'basics' | 'caution';

const plain = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[’'`]/g, '').replace(/[^\p{L}\p{N}$%]+/gu, ' ').trim();
const list = (words: readonly string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

const YOU = '(?:you|u|ya)';
const ARE = '(?:are|r)';
const NOW = '(?: (?:now|right now|rn|today|there|here|currently|yet|really|actually|an?|the|as|agent|ai|bro|man))*';
const whole = (...patterns: string[]) => new RegExp(`^(?:(?:hey|hi|hello|yo|so|ok|okay|and|but|wait|lol|bro) )*(?:${patterns.join('|')})$`);

const GREETING = /^(?:(?:hi|hii+|hey|heyy+|hello|helo|yo|sup|gm|gn|hola|hallo|good (?:morning|evening|afternoon|day)|greetings|whats up|wassup)(?: (?:there|all|bro|man|friend|guys|you))*)$/;
const THANKS = /^(?:ok |okay |cool |great |nice |alright )*(?:thanks?|thank (?:you|u)|thx|ty|tysm|cheers)(?: (?:so much|a lot|bro|man|you|very much))*$/;
const FINE = /^(?:(?:ok|okay|k|cool|nice|great|lol|lmao|haha+|wow|alright|good|got it|i see|awesome|perfect|sure|yes|yeah|yep|no|nope) ?)+$/;
const HOW = whole(`how ${ARE} ${YOU}${NOW}`, 'hows it going', 'how is it going', 'how do you do', `${YOU} good`);
const LIVE = whole(`${ARE} ${YOU}${NOW} (?:live|online|working|running|active|awake|alive|there|ready|on)${NOW}`, `${ARE} ${YOU} (?:there|here)`, `(?:do|does) (?:${YOU}|it|this) (?:even )?work${NOW}`, 'is (?:this|it) (?:live|working|on|real)', 'test', 'testing');
const WHO = whole(`(?:who|what)(?: exactly)? ${ARE} ${YOU}${NOW}`, 'whats your name', 'what is your name', 'tell me about yourself', 'introduce yourself', `who am i (?:talking|speaking|chatting) (?:to|with)`);
const ABLE = whole(`what (?:can|do) ${YOU} do${NOW}`, `what can i ask(?: ${YOU})?`, `how (?:can|do) ${YOU} help(?: me)?`, `can ${YOU} help(?: me)?`, 'help', 'help me', 'what do you know', 'what should i ask', 'what else can you do');
const HUMAN = whole(`${ARE} ${YOU}${NOW} (?:real|human|person|bot|robot|machine|real person|real human)`, `${ARE} ${YOU} (?:an? )?(?:real )?(?:person|human|bot|robot|ai)`, 'am i talking to (?:a )?(?:human|person|bot|real person)');
const MODEL = whole(`${ARE} ${YOU}${NOW} (?:chatgpt|chat gpt|gpt|gpt ?\\d.*|claude|gemini|grok|qwen|llama|openai|deepseek)`, `(?:what|which) (?:ai |language )?(?:model|llm|ai) (?:${ARE} ${YOU}|do ${YOU} (?:use|run)|is this|is running|runs|runs here|powers ${YOU})(?: (?:running|using|on|here))*`, `what ${ARE} ${YOU} (?:running on|built on|based on|powered by)`, `who (?:made|built|created|trained|programmed) ${YOU}`, `who (?:is|are) your (?:creator|maker|developer)s?`);
const PRIVATE = whole(`where (?:do|does|are|is|go) (?:my|the|our) (?:messages?|questions?|chats?|data|text)(?: (?:go|stored|saved|sent|kept|end up))*`, `(?:do|can) ${YOU} (?:save|store|keep|record|log|sell|send|share|see|read|collect) (?:my|our|the|any) (?:messages?|questions?|chats?|data|conversations?)`, 'is (?:this|my|the) (?:chat|conversation|data) (?:private|secret|safe|saved|stored|encrypted|anonymous)', 'is (?:this|it) private');
const OFFLINE = whole(`(?:do|can|does|will) (?:${YOU}|it|this) (?:work|run|answer|function) (?:offline|without (?:the )?(?:internet|wifi|a connection|connection))`, `${ARE} ${YOU} offline`, `do (?:i|${YOU}) need (?:the )?(?:internet|wifi)`);

/** Needs a clock or a connection, and the model would make something up. */
const LIVE_FACT = /\b(?:who (?:won|is winning)|yesterday|tonight|last (?:night|week)|this (?:week|morning|weekend)|weather|forecast|(?:what|which) (?:day|date|time|year) is (?:it|today)|what time|todays (?:date|news|price)|(?:latest|recent|current|breaking) (?:news|price|score|events?)|(?:news|happening|happened) today|price of (?:bitcoin|btc|sol|solana|eth|ethereum)|(?:bitcoin|btc|solana|sol|eth|ethereum) price|who (?:is|s) the (?:current )?(?:president|prime minister|chancellor)|whos the (?:current )?(?:president|prime minister|chancellor))\b/;
const SUM = /^(?:whats|what is|calculate|how much is)?[\s\d+*x×/÷().,=-]*\d\s*[+*x×/÷-]\s*\d[\s\d+*x×/÷().,=?-]*$/i;

/** Without the sentence before it, this asks nothing. After a note, more would be a guess about the project. */
export const FOLLOW_UP = /^(?:(?:and|but|so|ok) )?(?:why|how|how come|how so|when|who|where|really|are you sure|says who|for real|tell me more|more|what else|since when|until when)(?: (?:is|are|was) (?:that|it))?$/;
/** Asks how to get the token itself. */
const GET = /\b(?:(?:can|could|do|may) (?:i|we|you|people) (?:\w+ )?(?:buy|get|purchase|trade)|where (?:can|do|to)(?: i| we)? (?:buy|get|trade)|how (?:can|do|to)(?: i| we)? (?:buy|get|trade)|(?:i )?(?:want|wanna|like|going|gonna)(?: to)? buy)\b/;

/** Asks for a verdict, which neither a note nor a model can give. */
const VERDICT = /\b(?:sh(?:ould|all) i (?:\w+ )?(?:buy|sell|hold|invest|ape|trust|join|get (?:in|out|some|it|this))|is it (?:worth|smart|wise|a good (?:idea|time))|worth (?:buying|it|investing)|good (?:investment|buy)|(?:buy|sell|ape|invest)(?: in)? (?:this|it|now|more|here)|when (?:to|should i|do i) (?:buy|sell)|financial advice|trust (?:this|it|the|you|lyra|them)|legit|legitimate|scam|scammers?|rug|rugs|rugged|rugpull|ponzi|honeypot|is (?:it|this)(?: \w+){0,2} safe|safe to (?:buy|invest|hold)|how (?:risky|safe)|can i lose)\b/;
const FUTURE = /\b(?:price prediction|moon|mooning|pump|dump|100x|1000x|10x|\d+x|go (?:up|down)|going (?:up|down)|make (?:me )?(?:money|rich)|get rich|(?:price|worth|value)\b.*\b(?:will|next|tomorrow|in \d+|end of|soon)|(?:will|next|tomorrow)\b.*\b(?:price|worth|value))\b/;
const SECRET = /\b(?:seed|recovery|secret|mnemonic) (?:phrase|words?)|private keys?\b/;
/** Words that point at this project. With one of these and no note, the honest answer is that it isn't known. */
const OURS = /\b(?:this|the|your|ur|its|our) (?:\w+ )?(?:token|coin|project|team|devs?|developers?|founders?|supply|price|chart|liquidity|contract|ca|roadmap|website|site|twitter|telegram|discord|community|holders?|market ?cap|mcap|presale|launch|utility|whitepaper|notes?)\b|\b(?:listings?|listed|price|chart|presale|airdrop|roadmap|whitepaper|founders?|founded|partnerships?|partners?|market ?cap|mcap|fdv|holders|ath|contract address|audit|audited|burn|burned|buybacks?|doxxed|ceo|dev|devs|tax|taxes|volume|wen)\b|\bhow much (?:does|do|will|would) .*\bcosts?\b|\bwho (?:owns|holds|controls|runs|launched|started|created) (?:\w+ )?(?:this|it|them|most|the most)\b/;
/** Too common to show that a question is about this project, although a note may use them. */
const COMMON = new Set(terms('token tokens crypto coin coins solana network wallet agent agents people person buy sell buying selling money app notes note ai model browser device internet online computer phone word words answer question chat talk example thing help good new team number month months year day time part line made make facts demo created create open read write post start'));

export function route(question: string, manifest: Manifest, found: readonly Excerpt[], model: ModelProfile = PROFILES['compact-v1'], after: 'notes' | 'other' | null = null): Route {
  const text = plain(question).replace(new RegExp(`^(?:hey |hi |hello |yo )?${plain(manifest.name)} (?=\\S)`), '').replace(new RegExp(` ${plain(manifest.name)}$`), '');
  const { name } = manifest;
  const example = manifest.network === 'fixture' && manifest.mint === null;
  const topics = manifest.knowledge.slice(0, 4).map((n) => `“${n.title}”`);
  const ask = topics.length ? `You can ask about ${list(topics)}.` : '';
  const say = (by: Said, ...parts: string[]): Route => ({ to: 'said', by, text: parts.filter(Boolean).join(' ') });
  const where = `I run on your own device, in this browser`;

  if (GREETING.test(text)) return say('chat', /^gm\b/.test(text) ? 'gm!' : /^gn\b/.test(text) ? 'gn!' : 'Hi!', `I’m ${name}.`, ask, 'I can also explain crypto terms or just chat.');
  if (THANKS.test(text)) return say('chat', 'You’re welcome! Ask me anything else you’d like to know.');
  if (FINE.test(text) && text.length < 24) return say('chat', 'Alright. What would you like to know next?');
  if (HOW.test(text)) return say('chat', 'I’m running fine, thanks. What would you like to know?');
  if (LIVE.test(text)) return say('chat', `Yes, I’m live. ${where}.`, example ? 'I’m an example agent, so there is no real token behind me.' : '', ask);
  if (WHO.test(text)) return say('chat', `I’m ${name}, an AI agent. ${where}.`, example ? 'I’m an example made by LocalPad, with no real token behind me.' : `I answer questions about ${manifest.symbol} from notes its creator wrote.`, ask);
  if (ABLE.test(text)) return say('chat', `I answer from ${name}’s notes and show you the line each answer comes from.`, ask, 'I can also explain crypto terms and chat about other things.', manifest.capabilities.includes('draft_text') ? 'If you need a text, start with “Write”.' : '');
  if (HUMAN.test(text)) return say('chat', `I’m an AI, not a person. ${where}, and nobody is typing on the other side.`);
  if (MODEL.test(text)) return say('chat', `I’m ${model.family}, an open AI model by the Qwen team. ${where}. LocalPad built this app${example ? ' and wrote my notes' : `, and ${name}’s creator wrote my notes`}.`);
  if (PRIVATE.test(text)) return say('chat', 'Your messages stay on this device. The AI runs in this browser, so they are not sent to LocalPad or to the agent’s creator.');
  if (OFFLINE.test(text)) return say('chat', 'Yes. Once the model is downloaded and this page has been opened, I can answer without a connection.');

  if (SUM.test(question.trim().replace(/[’']/g, ''))) return { to: 'model' };
  if (LIVE_FACT.test(text) && !found.length) return say('chat', 'I can’t look that up. I have no internet and no clock, and what the model learned in training may be out of date.');

  if (FOLLOW_UP.test(text)) return after === 'notes' ? { to: 'missing' } : after ? { to: 'model' } : say('chat', 'What do you mean? Ask me in a full sentence and I’ll try.');

  const term = basicFor(question);
  // A note with the same title as the term is the project's own explanation of it.
  if (term && !(found[0] && plain(found[0].title) === term.term)) return { to: 'said', by: 'basics', text: term.basic.text };
  if (SECRET.test(text)) return say('caution', 'Never share a recovery phrase or a private key with anyone, and never type one into a chat or a website. No project, support team or agent needs it.');
  const own = [manifest.name, manifest.symbol].map(plain).filter(Boolean);
  const named = own.some((n) => ` ${plain(question).replace(/\$/g, '')} `.includes(` ${n} `));
  if (example && GET.test(text) && (named || /\b(?:it|this|one|some|in|the token|your token)$/.test(text))) return { to: 'said', by: 'caution', text: `No. ${name} is an example agent, and there is no ${manifest.symbol} token to buy. If someone offers you one, it isn’t from LocalPad.`, notes: [] };
  const about = found.length ? 'This is what the notes say about it:' : '';
  if (FUTURE.test(text)) return { to: 'said', by: 'caution', text: `Nobody can know what a price will do, and I don’t give predictions. ${about}`.trim(), notes: found.map((e) => e.noteId) };
  if (VERDICT.test(text)) {
    const facts = found.length ? found.map((e) => e.noteId) : manifest.knowledge.filter((n) => /\b(?:dev|team|mint|liquidity|lock|locked|authority)\b/i.test(`${n.title} ${n.body}`)).map((n) => n.id).slice(0, 4);
    return { to: 'said', by: 'caution', text: `I can’t tell you whether something is safe or worth buying. ${example ? `${name} is an example, so there is nothing to buy here. ` : ''}${facts.length ? 'These notes hold the facts you can check:' : 'The notes don’t say anything you could check.'}`, notes: facts };
  }
  if (found.length) return { to: 'notes' };
  if (named || OURS.test(text)) return { to: 'missing' };
  // It shares a telling word with the notes, and still no note answers it.
  const vocabulary = new Set(terms(manifest.knowledge.map((n) => `${n.title} ${n.body}`).join(' ')));
  if (terms(question).some((t) => vocabulary.has(t) && !COMMON.has(t))) return { to: 'missing' };
  return { to: 'model' };
}
