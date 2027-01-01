import { z } from 'zod';
import { isAddress } from './solana/base58';

/** Mirrors tests/fixtures/spec/manifest.schema.json. tests/unit/manifest.test.ts checks the two agree. */
export const NETWORKS = ['fixture', 'devnet', 'mainnet-beta'] as const;
export const PUBLIC_NETWORKS = ['devnet', 'mainnet-beta'] as const;
export const CAPABILITIES = ['search_notes', 'draft_text', 'read_mint'] as const;
export const RUNTIME_PROFILES = ['compact-v1', 'balanced-v1'] as const;
export const LIMITS = { name: 32, symbol: 13, role: 60, instructions: 2000, prompt: 100, prompts: 4, notes: 48, noteTitle: 90, noteBody: 1800, answers: 24, answerQuestion: 120, answerText: 600, also: 4, bytes: 64 * 1024 } as const;

export type Network = (typeof NETWORKS)[number];
export type PublicNetwork = (typeof PUBLIC_NETWORKS)[number];
export type Capability = (typeof CAPABILITIES)[number];
export type RuntimeProfile = (typeof RUNTIME_PROFILES)[number];

const text = (max: number, label: string) =>
  z.string().min(1, `${label} is empty`).max(max, `${label} is longer than ${max} characters`)
    .refine((v) => v.trim().length > 0, `${label} is empty`)
    .refine((v) => v === normalizeText(v), `${label} has unusual characters or spacing`);

export const noteSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9_-]{1,48}$/, 'Note id is not valid'),
  title: text(LIMITS.noteTitle, 'Note title'),
  body: text(LIMITS.noteBody, 'Note text'),
});

/** A question and the answer its creator wrote for it. `also` holds other ways to ask the same. */
export const answerSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9_-]{1,48}$/, 'Answer id is not valid'),
  question: text(LIMITS.answerQuestion, 'Question'),
  answer: text(LIMITS.answerText, 'Written answer'),
  also: z.array(text(LIMITS.answerQuestion, 'Other wording')).max(LIMITS.also),
});

const address = z.string().refine(isAddress, 'Address must decode to 32 bytes');

const tokenSchema = z.object({ name: text(LIMITS.name, 'Name'), symbol: text(LIMITS.symbol, 'Symbol') });

export const manifestSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    network: z.enum(NETWORKS),
    mint: address.nullable(),
    creator: address.nullable(),
    ...tokenSchema.shape,
    role: text(LIMITS.role, 'Role'),
    instructions: text(LIMITS.instructions, 'Instructions'),
    starterPrompts: z.array(text(LIMITS.prompt, 'Starter prompt')).min(1, 'Add a starter prompt').max(LIMITS.prompts),
    knowledge: z.array(noteSchema).max(LIMITS.notes, `Keep it to ${LIMITS.notes} notes`),
    /** Left out when there are none, so an agent without them keeps the digest it always had. */
    answers: z.array(answerSchema).min(1, 'The list of written answers is empty').max(LIMITS.answers, `Keep it to ${LIMITS.answers} written answers`).optional(),
    capabilities: z.array(z.enum(CAPABILITIES)),
    runtimeProfile: z.enum(RUNTIME_PROFILES),
  })
  .superRefine((m, ctx) => {
    const fixture = m.network === 'fixture';
    if (fixture && (m.mint !== null || m.creator !== null)) ctx.addIssue({ code: 'custom', path: ['mint'], message: 'Example agents have no mint or creator' });
    if (!fixture && (m.mint === null || m.creator === null)) ctx.addIssue({ code: 'custom', path: ['mint'], message: 'A published agent needs a mint and a creator' });
    if (new Set(passages(m).map((n) => n.id)).size !== passages(m).length) ctx.addIssue({ code: 'custom', path: ['knowledge'], message: 'Two notes share an id' });
    if (new Set(m.capabilities).size !== m.capabilities.length) ctx.addIssue({ code: 'custom', path: ['capabilities'], message: 'A capability is listed twice' });
  });

export type Manifest = z.infer<typeof manifestSchema>;
export type Note = z.infer<typeof noteSchema>;
export type WrittenAnswer = z.infer<typeof answerSchema>;

/** Everything an answer can come from. A written answer reads like a note that is titled with its question. */
export function passages(m: { knowledge: readonly Note[]; answers?: readonly WrittenAnswer[] | undefined }): Note[] {
  return [...m.knowledge, ...(m.answers ?? []).map((a) => ({ id: a.id, title: a.question, body: a.answer }))];
}

/** NFC, Unix newlines, no half characters, control characters, direction marks or invisible letters that could disguise text. */
export function normalizeText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2800\u3164\uffa0\ufff0-\ufff8]|[\u{e0000}-\u{e0fff}]|\p{Cs}/gu, '')
    .normalize('NFC') // last, because removing a character can bring a letter and its accent together
    .trim();
}

export function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export type ManifestResult = { ok: true; manifest: Manifest } | { ok: false; errors: string[] };

export function parseManifest(input: unknown): ManifestResult {
  const result = manifestSchema.safeParse(input);
  if (!result.success) return { ok: false, errors: [...new Set(result.error.issues.map((i) => i.message))] };
  if (byteLength(canonicalize(result.data)) > LIMITS.bytes) return { ok: false, errors: ['The agent is larger than 64 KB'] };
  return { ok: true, manifest: result.data };
}

/** Only real networks can be published. Fixtures are rejected here, whatever the UI allowed. */
export function parsePublishable(input: unknown): ManifestResult {
  const result = parseManifest(input);
  if (result.ok && result.manifest.network === 'fixture') return { ok: false, errors: ['Example agents cannot be published'] };
  if (result.ok && isReserved(result.manifest)) return { ok: false, errors: [RESERVED] };
  return result;
}

export const RESERVED = 'Use a name and ticker without “LocalPad”, so nobody mistakes it for ours';
const plainLetters = (v: string) => v.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** A stranger's agent must not pass for this site. */
export const isReserved = ({ name, symbol }: { name: string; symbol: string }) => [name, symbol].some((v) => plainLetters(v).includes('localpad'));

/** The name and ticker of a token, by the same rules as in a manifest. */
export function parseToken(input: { name: string; symbol: string }): { ok: true; name: string; symbol: string } | { ok: false; errors: string[] } {
  const result = tokenSchema.safeParse(input);
  if (!result.success) return { ok: false, errors: [...new Set(result.error.issues.map((i) => i.message))] };
  return isReserved(result.data) ? { ok: false, errors: [RESERVED] } : { ok: true, ...result.data };
}

/**
 * Canonical JSON: keys sorted by code unit, no whitespace. Manifests hold only strings, integers,
 * arrays and null, for which this output equals RFC 8785.
 */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error('Only integers can be canonicalized');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`).join(',')}}`;
  }
  throw new Error('Value cannot be canonicalized');
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const hash = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function manifestDigest(manifest: Manifest): Promise<string> {
  return sha256Hex(canonicalize(manifest));
}

export type FieldChange = { field: string; before: string; after: string };

/** What changed between two revisions, for the review step and the revision list. */
export function diffManifests(before: Manifest, after: Manifest): FieldChange[] {
  const changes: FieldChange[] = [];
  const push = (field: string, a: string, b: string) => { if (a !== b) changes.push({ field, before: a, after: b }); };
  push('Name', before.name, after.name);
  push('Symbol', before.symbol, after.symbol);
  push('Role', before.role, after.role);
  push('Instructions', before.instructions, after.instructions);
  push('Starter prompts', before.starterPrompts.join('\n'), after.starterPrompts.join('\n'));
  push('Capabilities', [...before.capabilities].sort().join(', '), [...after.capabilities].sort().join(', '));
  push('Model', before.runtimeProfile, after.runtimeProfile);
  const ids = new Set([...before.knowledge, ...after.knowledge].map((n) => n.id));
  for (const id of ids) {
    const a = before.knowledge.find((n) => n.id === id);
    const b = after.knowledge.find((n) => n.id === id);
    push(`Note: ${(b ?? a)!.title}`, a ? `${a.title}\n${a.body}` : '', b ? `${b.title}\n${b.body}` : '');
  }
  const written = (w: WrittenAnswer | undefined) => (w ? [w.question, ...w.also, w.answer].join('\n') : '');
  for (const id of new Set([...(before.answers ?? []), ...(after.answers ?? [])].map((w) => w.id))) {
    const a = before.answers?.find((w) => w.id === id);
    const b = after.answers?.find((w) => w.id === id);
    push(`Written answer: ${(b ?? a)!.question}`, written(a), written(b));
  }
  return changes;
}
