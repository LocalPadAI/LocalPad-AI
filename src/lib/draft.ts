import { z } from 'zod';
import { getFixture } from '@/fixtures';
import {
  byteLength, canonicalize, CAPABILITIES, LIMITS, normalizeText, parsePublishable, PUBLIC_NETWORKS, RUNTIME_PROFILES,
  passages, type Manifest, type ManifestResult, type Note, type PublicNetwork, type WrittenAnswer, isReserved, RESERVED,
} from './manifest';
import { sameQuestion } from './authored';
import { isAddress } from './solana/base58';
import type { Draft } from './store/db';

/** What Studio does to a draft, without a browser. Drafts hold text as typed; everything leaving here is cleaned. */
export const DRAFT_LIMITS = { nameBytes: 32, symbolBytes: 13, description: 500, link: 200, fileBytes: 3 * 1024 * 1024 } as const;
export const DRAFT_FORMAT = 'localpad-draft/1';

export type TemplateId = 'blank' | 'editor' | 'guide' | 'lyra';
type Seed = Pick<Manifest, 'name' | 'symbol' | 'role' | 'instructions' | 'starterPrompts' | 'knowledge' | 'answers' | 'capabilities'>;

const BLANK: Seed = { name: '', symbol: '', role: '', instructions: '', starterPrompts: [''], knowledge: [], capabilities: ['search_notes'] };

function template(id: TemplateId): Seed {
  if (id === 'lyra') return structuredClone(getFixture('lyra')!.manifest);
  if (id === 'editor') {
    return {
      ...BLANK, role: 'Community editor',
      instructions: 'Turn rough notes into short community updates. Keep dates and uncertainty intact. Ask for details when a source is missing.',
      starterPrompts: ['Draft a welcome post', 'What is coming up next?'], capabilities: ['search_notes', 'draft_text'],
    };
  }
  if (id === 'guide') {
    return {
      ...BLANK, role: 'Documentation guide',
      instructions: 'Answer questions about how the project works. Take every fact from the notes. Name steps and settings exactly as the notes do.',
      starterPrompts: ['How do I get started?', 'Where do I ask for help?'],
    };
  }
  return structuredClone(BLANK);
}

const LYRA_PREFIX = 'lyra-';
/** Copies of Lyra keep Lyra's artwork until they are published. Every other draft gets its own. */
export function draftSeed(id: string): string {
  return id.startsWith(LYRA_PREFIX) ? 'lyra' : id;
}
const newId = (lyra: boolean) => `${lyra ? LYRA_PREFIX : ''}${crypto.randomUUID()}`;

export function createDraft(id: TemplateId, options: { mint?: string | null; network?: PublicNetwork; now?: number } = {}): Draft {
  const network = options.network ?? 'mainnet-beta';
  const now = options.now ?? Date.now();
  return {
    id: newId(id === 'lyra'), createdAt: now, updatedAt: now, network, description: '', links: { website: '', x: '', telegram: '' }, imageId: null,
    target: options.mint && isAddress(options.mint) ? { kind: 'existing', network, mint: options.mint } : { kind: 'new' },
    manifest: { schemaVersion: 1, revision: 1, network: 'fixture', mint: null, creator: null, ...pick(template(id)), runtimeProfile: 'compact-v1' },
    step: id === 'lyra' && !options.mint ? 2 : 1,
  };
}
const pick = ({ name, symbol, role, instructions, starterPrompts, knowledge, answers, capabilities }: Seed): Seed => ({ name, symbol, role, instructions, starterPrompts, knowledge, ...(answers ? { answers } : {}), capabilities });

export function newNote(from?: Note): Note {
  const id = `note-${crypto.randomUUID().slice(0, 8)}`;
  return from ? { id, title: `${from.title.slice(0, LIMITS.noteTitle - 5)} copy`, body: from.body } : { id, title: '', body: '' };
}

export const newAnswer = (question = '', answer = ''): WrittenAnswer => ({ id: `answer-${crypto.randomUUID().slice(0, 8)}`, question, answer, also: [] });
const cleanAnswers = (m: Manifest): WrittenAnswer[] => (m.answers ?? [])
  .map((a) => ({ id: a.id, question: normalizeText(a.question), answer: normalizeText(a.answer), also: [...new Set(a.also.map(normalizeText).filter(Boolean))] })).filter((a) => a.question || a.answer);
/** An empty list is left out, which keeps the digest of an agent without written answers as it was. */
const listed = (answers: WrittenAnswer[]) => (answers.length ? { answers } : {});

export const cleanSymbol = (value: string) => normalizeText(value).replace(/^\$+/, '');

/** The draft as it would be published, before a mint, creator and revision exist. May still be invalid. */
export function cleanManifest(draft: Draft): Manifest {
  const m = draft.manifest;
  return {
    schemaVersion: 1, revision: 1, network: 'fixture', mint: null, creator: null,
    name: normalizeText(m.name), symbol: cleanSymbol(m.symbol), role: normalizeText(m.role), instructions: normalizeText(m.instructions),
    starterPrompts: m.starterPrompts.map(normalizeText).filter(Boolean),
    knowledge: m.knowledge.map((n) => ({ id: n.id, title: normalizeText(n.title), body: normalizeText(n.body) })).filter((n) => n.title || n.body),
    ...listed(cleanAnswers(m)),
    capabilities: CAPABILITIES.filter((c) => m.capabilities.includes(c)), runtimeProfile: m.runtimeProfile,
  };
}

export const UNNAMED = 'Your agent';

/** A manifest the test chat can always run, even while the draft is half written. */
export function toPreviewManifest(draft: Draft, revision = 1): Manifest {
  const { answers = [], ...m } = cleanManifest(draft);
  return {
    ...m, ...listed(answers.filter((a) => a.question && a.answer)), revision, name: m.name || UNNAMED, role: m.role || 'assistant', starterPrompts: [...new Set(m.starterPrompts)],
    knowledge: m.knowledge.filter((n) => n.body).map((n) => ({ ...n, title: n.title || 'Untitled note' })),
  };
}

/** What changed since the test chat started, if it could change an answer. */
export function staleReason(tested: Manifest, now: Manifest): 'notes' | 'settings' | null {
  if (canonicalize([tested.knowledge, tested.answers ?? []]) !== canonicalize([now.knowledge, now.answers ?? []])) return 'notes';
  const rest = (m: Manifest) => canonicalize([m.name, m.symbol, m.role, m.instructions, m.capabilities, m.runtimeProfile]);
  return rest(tested) === rest(now) ? null : 'settings';
}

export function toPublishable(draft: Draft, network: PublicNetwork, mint: string, creator: string, revision: number): ManifestResult {
  const found = validateDraft(draft);
  if (found.length) return { ok: false, errors: [...new Set(found.map((p) => p.message))] };
  return parsePublishable({ ...cleanManifest(draft), network, mint, creator, revision });
}

/* Links */
export type Links = Draft['links'];
export function cleanLink(kind: keyof Links, raw: string): { url: string } | { error: string } {
  const text = normalizeText(raw);
  if (!text) return { url: '' };
  if (text.length > DRAFT_LIMITS.link) return { error: `Use a link shorter than ${DRAFT_LIMITS.link} characters.` };
  const handle = /^@?([A-Za-z0-9_]{1,32})$/.exec(text)?.[1];
  if (kind === 'x' && handle) return { url: `https://x.com/${handle}` };
  if (kind === 'telegram' && handle) return { url: `https://t.me/${handle}` };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return { error: 'This is not a web address. Use one like https://example.com.' };
  }
  if (url.protocol !== 'https:') return { error: 'Use an address that starts with https://.' };
  if (url.username || url.password || !url.hostname.includes('.')) return { error: 'This is not a web address. Use one like https://example.com.' };
  const host = url.hostname.replace(/^(www|mobile)\./, '');
  if (kind === 'x' && !['x.com', 'twitter.com'].includes(host)) return { error: 'Use an x.com address or a handle like @localpad.' };
  if (kind === 'telegram' && !['t.me', 'telegram.me'].includes(host)) return { error: 'Use a t.me address or a handle like @localpad.' };
  return { url: url.href };
}
export function cleanLinks(links: Links): Links {
  const one = (k: keyof Links) => { const r = cleanLink(k, links[k]); return 'url' in r ? r.url : ''; };
  return { website: one('website'), x: one('x'), telegram: one('telegram') };
}

/* Validation */
/** `field` is the id of the control, so the review step can lead straight to it. */
export type Problem = { step: 1 | 2; field: string; label: string; kind: 'empty' | 'format' | 'limit'; message: string };

export function validateDraft(draft: Draft): Problem[] {
  const out: Problem[] = [];
  const m = draft.manifest;
  const add = (step: 1 | 2, field: string, label: string, kind: Problem['kind'], message: string) => out.push({ step, field, label, kind, message });
  const check = (step: 1 | 2, field: string, label: string, value: string, max: number, empty: string, maxBytes?: number) => {
    const text = normalizeText(value);
    if (!text) return add(step, field, label, 'empty', empty);
    if (text.length > max) return add(step, field, label, 'limit', `${text.length} characters is too long. Shorten it to ${max}.`);
    if (maxBytes && byteLength(text) > maxBytes) add(step, field, label, 'limit', `This takes ${byteLength(text)} bytes and Solana allows ${maxBytes}. Accents and symbols take more than one.`);
  };

  if (draft.target.kind === 'existing') {
    const mint = draft.target.mint.trim();
    if (!mint) add(1, 'mint', 'Mint address', 'empty', 'Paste the token’s mint address.');
    else if (!isAddress(mint)) add(1, 'mint', 'Mint address', 'format', 'This is not a Solana address. Copy the whole mint address and paste it again.');
  }
  check(1, 'name', 'Name', m.name, LIMITS.name, 'Enter a name.', DRAFT_LIMITS.nameBytes);
  const symbol = cleanSymbol(m.symbol);
  if (isReserved({ name: normalizeText(m.name), symbol })) add(1, 'name', 'Name', 'format', `${RESERVED}.`);
  check(1, 'symbol', 'Symbol', symbol, LIMITS.symbol, 'Enter a symbol.', DRAFT_LIMITS.symbolBytes);
  if (/\s/.test(symbol)) add(1, 'symbol', 'Symbol', 'format', 'Remove the spaces from the symbol.');
  if (draft.target.kind === 'new') {
    const description = normalizeText(draft.description).length;
    if (description > DRAFT_LIMITS.description) add(1, 'description', 'Description', 'limit', `${description} characters is too long. Shorten it to ${DRAFT_LIMITS.description}.`);
    for (const [kind, label] of [['website', 'Website'], ['x', 'X'], ['telegram', 'Telegram']] as const) {
      const link = cleanLink(kind, draft.links[kind]);
      if ('error' in link) add(1, kind, label, 'format', link.error);
    }
  }

  check(2, 'role', 'Role', m.role, LIMITS.role, 'Enter a role, such as Community editor.');
  check(2, 'instructions', 'Instructions', m.instructions, LIMITS.instructions, 'Write what the agent should do.');
  for (const n of m.knowledge) {
    const title = normalizeText(n.title);
    if (!title && !normalizeText(n.body)) { add(2, noteField(n.id, 'title'), 'Note', 'empty', 'This note is empty. Write it or delete it.'); continue; }
    check(2, noteField(n.id, 'title'), title ? `Title of “${title.slice(0, 24)}”` : 'Note title', n.title, LIMITS.noteTitle, 'Give this note a title.');
    check(2, noteField(n.id, 'body'), title ? `“${title.slice(0, 24)}”` : 'Note text', n.body, LIMITS.noteBody, 'Write the note’s text.');
  }
  if (m.knowledge.length > LIMITS.notes) add(2, 'add-note', 'Public notes', 'limit', `There are ${m.knowledge.length} notes. Keep it to ${LIMITS.notes}.`);
  const answers = cleanAnswers(m);
  for (const [i, a] of answers.entries()) {
    const label = a.question ? `“${a.question.slice(0, 24)}”` : 'Your own answer';
    check(2, answerField(a.id, 'question'), label, a.question, LIMITS.answerQuestion, 'Write the question.');
    check(2, answerField(a.id, 'text'), label, a.answer, LIMITS.answerText, 'Write your answer.');
    if (a.also.length > LIMITS.also) add(2, answerField(a.id, 'also'), label, 'limit', `Keep it to ${LIMITS.also} other ways to ask.`);
    else if (a.also.some((q) => q.length > LIMITS.answerQuestion)) add(2, answerField(a.id, 'also'), label, 'limit', `Shorten each line to ${LIMITS.answerQuestion} characters.`);
    const asked = [a.question, ...a.also];
    if (answers.slice(0, i).some((b) => [b.question, ...b.also].some((q) => asked.some((p) => sameQuestion(p, q, m))))) add(2, answerField(a.id, 'question'), label, 'format', 'Another answer already covers this question.');
  }
  if (answers.length > LIMITS.answers) add(2, 'add-answer', 'Your own answers', 'limit', `There are ${answers.length} answers. Keep it to ${LIMITS.answers}.`);
  const prompts = m.starterPrompts.map(normalizeText);
  if (!prompts.some(Boolean)) add(2, 'prompt-0', 'Welcome prompts', 'empty', 'Write at least one prompt for visitors to start with.');
  prompts.forEach((p, i) => {
    if (p.length > LIMITS.prompt) add(2, `prompt-${i}`, `Prompt ${i + 1}`, 'limit', `${p.length} characters is too long. Shorten it to ${LIMITS.prompt}.`);
    else if (p && prompts.indexOf(p) < i) add(2, `prompt-${i}`, `Prompt ${i + 1}`, 'format', 'This repeats an earlier prompt.');
  });
  if (!m.capabilities.length) add(2, 'can-search_notes', 'Abilities', 'empty', 'Choose at least one thing the agent can do.');
  const size = manifestBytes(cleanManifest(draft));
  if (size > LIMITS.bytes) add(2, 'add-note', 'Public notes', 'limit', `The agent is ${Math.ceil(size / 1024)} KB and the limit is ${LIMITS.bytes / 1024} KB. Shorten or delete some notes.`);
  return out;
}

export const noteField = (id: string, part: 'title' | 'body') => `note-${part}-${id}`;
export const answerField = (id: string, part: 'question' | 'text' | 'also') => `answer-${part}-${id}`;
export const manifestBytes = (m: Manifest) => byteLength(canonicalize(m));

/* Export and import */
export type DraftEnvelope = {
  format: typeof DRAFT_FORMAT;
  exportedAt: string;
  draft: Pick<Draft, 'target' | 'network' | 'description' | 'links' | 'manifest'> & { rosette?: 'lyra' };
  image: string | null;
};

export function exportDraft(draft: Draft, image: string | null, now = new Date()): DraftEnvelope {
  const { target, network, description, links, manifest } = draft;
  return {
    format: DRAFT_FORMAT, exportedAt: now.toISOString(),
    draft: { target, network, description, links, manifest: { ...manifest, revision: 1 }, ...(draftSeed(draft.id) === 'lyra' ? { rosette: 'lyra' as const } : {}) },
    image,
  };
}

export function exportName(draft: Draft): string {
  const slug = normalizeText(draft.manifest.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${slug || 'agent'}.localpad.json`;
}

// Looser than a manifest, because an unfinished or overlong draft is a fair thing to export. The file size is the cap.
const loose = z.string();
const network = z.enum(PUBLIC_NETWORKS);
const envelopeSchema = z.strictObject({
  format: z.literal(DRAFT_FORMAT),
  exportedAt: z.string().max(40),
  draft: z.strictObject({
    target: z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('new') }), z.strictObject({ kind: z.literal('existing'), network, mint: loose })]),
    network,
    description: loose,
    links: z.strictObject({ website: loose, x: loose, telegram: loose }),
    manifest: z.strictObject({
      schemaVersion: z.literal(1), revision: z.number().int().min(1), network: z.literal('fixture'), mint: z.null(), creator: z.null(),
      name: loose, symbol: loose, role: loose, instructions: loose,
      starterPrompts: z.array(loose).max(LIMITS.prompts),
      knowledge: z.array(z.strictObject({ id: z.string().regex(/^[a-z0-9_-]{1,48}$/), title: loose, body: loose })).max(LIMITS.notes),
      answers: z.array(z.strictObject({ id: z.string().regex(/^[a-z0-9_-]{1,48}$/), question: loose, answer: loose, also: z.array(loose) })).max(LIMITS.answers).optional(),
      capabilities: z.array(z.enum(CAPABILITIES)),
      runtimeProfile: z.enum(RUNTIME_PROFILES),
    }),
    rosette: z.literal('lyra').optional(),
  }),
  image: z.string().startsWith('data:image/').nullable(),
});

export type ImportResult = { ok: true; draft: Draft; image: string | null } | { ok: false; errors: string[] };

export function importDraft(text: string, now = Date.now()): ImportResult {
  if (byteLength(text) > DRAFT_LIMITS.fileBytes) return { ok: false, errors: ['The file is larger than 3 MB. LocalPad drafts are smaller than that.'] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['The file is not valid JSON. It may be cut short or edited by hand.'] };
  }
  const format = typeof raw === 'object' && raw !== null ? (raw as { format?: unknown }).format : undefined;
  if (typeof format !== 'string' || !format.startsWith('localpad-draft/')) return { ok: false, errors: ['This is not a LocalPad draft. Choose a file made with Export draft.'] };
  if (format !== DRAFT_FORMAT) return { ok: false, errors: ['This draft was made by a different version of LocalPad, which this one cannot read.'] };
  const parsed = envelopeSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: [...new Set(parsed.error.issues.map((i) => explain(i.path)))].slice(0, 4) };
  const { rosette, ...d } = parsed.data.draft;
  if (new Set(passages(d.manifest).map((n) => n.id)).size !== passages(d.manifest).length) return { ok: false, errors: ['Two notes in the file share an id.'] };
  const manifest = { ...d.manifest, capabilities: [...new Set(d.manifest.capabilities)], starterPrompts: d.manifest.starterPrompts.length ? d.manifest.starterPrompts : [''], revision: 1 };
  return { ok: true, image: parsed.data.image, draft: { ...d, manifest, id: newId(rosette === 'lyra'), createdAt: now, updatedAt: now, imageId: null, step: 2 } };
}

const PLACES: [string, string][] = [
  ['draft.manifest.capabilities', 'The agent asks for an ability LocalPad does not have.'],
  ['draft.manifest.knowledge', 'A note is missing its id, title or text, is too long, or there are more than 48 notes.'],
  ['draft.manifest.answers', 'A written answer is missing its question or text, or there are more than 24.'],
  ['draft.manifest.starterPrompts', 'The welcome prompts are not a list of up to 4 lines of text.'],
  ['draft.manifest.runtimeProfile', 'The agent names a model LocalPad does not offer.'],
  ['draft.manifest.mint', 'The agent already has a mint. A draft must not.'],
  ['draft.manifest.creator', 'The agent already has a creator. A draft must not.'],
  ['draft.manifest', 'The agent’s name, symbol, role or instructions are missing or too long.'],
  ['draft.target', 'The token choice is not one LocalPad knows.'],
  ['draft.links', 'The links are missing or too long.'],
  ['image', 'The image is not stored in a form LocalPad can read.'],
];
function explain(path: PropertyKey[]): string {
  const at = path.join('.');
  return PLACES.find(([p]) => at.startsWith(p))?.[1] ?? 'Part of the draft is missing or was added by something other than LocalPad.';
}
