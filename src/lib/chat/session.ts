import type { Agent } from '@/lib/agent';
import type { EngineHost } from '@/lib/engine/host';
import { searchBoth } from '@/lib/documents';
import { DEFAULT_PROFILE } from '@/lib/engine/profiles';
import { EngineError, type EngineErrorCode } from '@/lib/engine/types';
import { writtenAnswer } from '@/lib/authored';
import { ownDocuments } from '@/lib/store/documents';
import { beforeLoop, isRefusal, tidyReply } from './tidy';
import { chunkManifest, conflicting, quoteFor, unsupportedFacts, type Excerpt } from '@/lib/retrieval';
import { buildPrompt, buildTalk, detectMode, PromptTooLongError, REPLY_TOKENS, rulesOf, TALK_TOKENS, type Exchange, type Mode } from './prompt';
import { route, type Said } from './route';

export type UserMessage = { id: string; role: 'user'; text: string; mode: Mode };
export type AgentMessage = {
  id: string;
  role: 'agent';
  mode: Mode;
  /** `missing` means a fact about the project that no note holds, so the model was never asked. */
  status: 'waiting' | 'streaming' | 'done' | 'stopped' | 'error' | 'missing';
  text: string;
  excerpts: Excerpt[];
  quote: { text: string; excerpt: Excerpt } | null;
  conflict: boolean;
  /** Days, times or numbers in the answer that no excerpt contains. */
  unsupported: string[];
  cutShort: boolean;
  /** The model said that the notes hold no answer, although a note matched the question. */
  refused?: boolean;
  /** The creator wrote this answer and the model was never asked. */
  written?: boolean;
  /** No note is behind this answer. `model` wrote it itself, and the others are LocalPad's own fixed words. */
  by?: Said | 'model';
  error: { code: EngineErrorCode; message: string } | null;
  revision: number;
  firstTokenMs: number | null;
};
export type Message = UserMessage | AgentMessage;
export type SessionState = { messages: Message[]; busy: boolean };

const id = () => crypto.randomUUID();

/** One conversation with one revision of one agent. It lives in memory unless someone saves it. */
export class ChatSession {
  readonly id = id();
  private state: SessionState = { messages: [], busy: false };
  private listeners = new Set<() => void>();
  private request: string | null = null;

  constructor(readonly agent: Agent, private readonly host: EngineHost) {}

  getState = () => this.state;
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  private set(patch: Partial<SessionState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }
  private patch(messageId: string, patch: Partial<AgentMessage>) {
    this.set({ messages: this.state.messages.map((m) => (m.id === messageId && m.role === 'agent' ? { ...m, ...patch } : m)) });
  }

  restore(messages: Message[]) {
    if (!this.state.messages.length) this.set({ messages });
  }

  async ask(raw: string, wanted?: Mode): Promise<void> {
    const text = raw.trim();
    if (!text || this.state.busy) return;
    const mode = wanted ?? detectMode(text, this.agent.manifest);
    this.set({ messages: [...this.state.messages, { id: id(), role: 'user', text, mode }] });
    await this.answer(text, mode);
  }

  private guess = '';
  private guesses = 0;
  /**
   * Lets a slow device read the rules and the notes while the question is still being typed. The notes
   * are searched with the words so far. Everything before the question is reused once it is sent.
   */
  async readAhead(raw: string): Promise<void> {
    const text = raw.trim();
    if (this.state.busy || !this.host.readsAhead || writtenAnswer(this.agent.manifest, text)) return;
    const found = this.search(text);
    // Until a note matches, only the rules are certain. Reading them twice costs nothing.
    if (!found.length || detectMode(text, this.agent.manifest) !== 'ask') {
      if (!this.guess) await this.host.readAhead(this.id, [rulesOf(this.agent.manifest)]);
      return;
    }
    const turn = ++this.guesses;
    const prompt = await this.prompt(text, 'ask', found, this.state.messages).catch(() => null);
    const before = JSON.stringify(prompt?.messages.slice(0, -1));
    if (!prompt || turn !== this.guesses || this.state.busy || before === this.guess) return;
    this.guess = before;
    await this.host.readAhead(this.id, prompt.messages);
  }
  private search(text: string): Excerpt[] {
    const { manifest, key } = this.agent;
    return manifest.capabilities.includes('search_notes') ? searchBoth(manifest, ownDocuments.peek(key).flatMap((d) => d.notes), text) : [];
  }
  private prompt(text: string, mode: Mode, excerpts: Excerpt[], history: Message[]) {
    return buildPrompt({
      manifest: this.agent.manifest, mode, text, excerpts, previousDraft: mode === 'draft' ? lastDraft(history) : null,
      contextWindow: (this.host.getState().profile ?? DEFAULT_PROFILE).contextWindow, countTokens: (t) => this.host.countTokens(t),
    });
  }

  /** Runs the last question again and replaces its answer. */
  async retry(mode?: Mode): Promise<void> {
    if (this.state.busy) return;
    const at = this.state.messages.findLastIndex((m) => m.role === 'user');
    const last = this.state.messages[at];
    if (last?.role !== 'user') return;
    const next = mode ? { ...last, mode } : last;
    this.set({ messages: [...this.state.messages.slice(0, at), next] });
    await this.answer(next.text, next.mode);
  }

  stop(): void {
    if (!this.state.busy) return;
    this.request = null;
    const last = this.state.messages.at(-1);
    if (last?.role === 'agent') this.patch(last.id, { status: 'stopped' });
    this.set({ busy: false });
    void this.host.interrupt();
  }

  erase(): void {
    this.request = null;
    this.guess = '';
    this.guesses++;
    this.set({ messages: [], busy: false });
    void this.host.forget(this.id);
  }

  private async answer(text: string, mode: Mode): Promise<void> {
    const { manifest } = this.agent;
    const ready = mode === 'ask' ? writtenAnswer(manifest, text) : null;
    const found = ready ? chunkManifest(manifest).filter((c) => c.noteId === ready.id).map((c): Excerpt => ({ ...c, score: 0, coverage: 1 })) : this.search(text);
    this.guess = '';
    this.guesses++;
    const messageId = id();
    const base: AgentMessage = {
      id: messageId, role: 'agent', mode, status: 'waiting', text: '', excerpts: found, conflict: mode === 'ask' && conflicting(text, found), unsupported: [],
      quote: mode === 'ask' && found[0] ? { text: quoteFor(text, found[0]), excerpt: found[0] } : null, cutShort: false, error: null, revision: manifest.revision, firstTokenMs: null,
    };
    if (ready) {
      this.set({ messages: [...this.state.messages, { ...base, status: 'done', text: ready.answer, written: true, quote: null, conflict: false }] });
      return;
    }
    const history = this.state.messages;
    const profile = this.host.getState().profile ?? DEFAULT_PROFILE;
    const way = mode === 'ask' ? route(text, manifest, found, profile, lastKind(history)) : null;
    if (way?.to === 'missing') {
      this.set({ messages: [...history, { ...base, status: 'missing', excerpts: [], quote: null, conflict: false }] });
      return;
    }
    if (way?.to === 'said') {
      const all = [...found, ...chunkManifest(manifest).map((c): Excerpt => ({ ...c, score: 0, coverage: 0 }))];
      const notes = (way.notes ?? []).flatMap((n) => all.find((e) => e.noteId === n) ?? []);
      this.set({ messages: [...history, { ...base, status: 'done', text: way.text, by: way.by, excerpts: notes, quote: null, conflict: false }] });
      return;
    }
    const talking = way?.to === 'model';
    if (talking) Object.assign(base, { by: 'model', excerpts: [], quote: null, conflict: false } satisfies Partial<AgentMessage>);
    const requestId = id();
    this.request = requestId;
    this.set({ messages: [...history, base], busy: true });
    const started = performance.now();
    const current = () => this.request === requestId;
    let reply = '';
    let firstTokenMs: number | null = null;
    let looped = false;
    try {
      const prompt = talking
        ? { excerpts: [], messages: await buildTalk({ manifest, family: profile.family, text, before: exchanges(history), contextWindow: profile.contextWindow, countTokens: (t) => this.host.countTokens(t) }) }
        : await this.prompt(text, mode, found, history);
      if (!current()) return;
      this.patch(messageId, { excerpts: prompt.excerpts });
      const stream = this.host.generate({ sessionId: this.id, requestId, messages: prompt.messages, maxTokens: talking ? TALK_TOKENS : REPLY_TOKENS[mode], temperature: mode === 'ask' ? 0 : 0.6 }, current);
      for await (const chunk of stream) {
        if (!current() || (looped && chunk.type === 'text')) continue; // keep draining, so the next request finds the engine free
        if (chunk.type === 'text') {
          reply += chunk.text;
          const kept = mode === 'ask' ? beforeLoop(reply) : null;
          if (kept !== null) {
            looped = true;
            reply = kept;
            void this.host.interrupt();
          }
          firstTokenMs ??= performance.now() - started;
          const shown = mode === 'ask' ? tidyReply(reply, false, text) : reply;
          if (shown) this.patch(messageId, { status: 'streaming', text: shown, firstTokenMs });
        } else {
          if (mode === 'ask') reply = tidyReply(reply, true, text);
          this.patch(messageId, {
            text: reply, status: chunk.reason === 'interrupted' && !looped ? 'stopped' : 'done', cutShort: chunk.reason === 'length' && !looped,
            refused: mode === 'ask' && !talking && isRefusal(reply),
            unsupported: mode === 'ask' && !talking ? unsupportedFacts(reply, prompt.excerpts) : [],
          });
        }
      }
    } catch (cause) {
      if (!current()) return;
      const error = cause instanceof PromptTooLongError ? new EngineError('too-long', cause.message) : cause instanceof EngineError ? cause : new EngineError('unknown', 'The model stopped unexpectedly.');
      this.patch(messageId, { status: 'error', error: { code: error.code, message: error.message } });
    } finally {
      if (current()) {
        this.request = null;
        this.set({ busy: false });
        void this.readAhead('');
      }
    }
  }
}

/** What the last answer rested on, so that a bare "why?" is not answered with a guess about the project. */
function lastKind(messages: Message[]): 'notes' | 'other' | null {
  const last = messages.findLast((m) => m.role === 'agent');
  return last?.role !== 'agent' ? null : last.by ? 'other' : 'notes';
}

/** The last two exchanges that were ordinary conversation. Answers from the notes stay out. */
function exchanges(messages: Message[]): Exchange[] {
  return messages.flatMap((m, i): Exchange[] => {
    const asked = messages[i - 1];
    return m.role === 'agent' && m.status === 'done' && m.text && (m.by === 'model' || m.by === 'basics') && asked?.role === 'user' ? [{ question: asked.text, answer: m.text }] : [];
  }).slice(-2);
}

function lastDraft(messages: Message[]): { request: string; reply: string } | null {
  const at = messages.findLastIndex((m) => m.role === 'agent' && m.mode === 'draft' && m.status === 'done');
  const reply = messages[at];
  const request = messages[at - 1];
  return reply?.role === 'agent' && request?.role === 'user' ? { request: request.text, reply: reply.text } : null;
}

const sessions = new Map<string, ChatSession>();
const sessionKey = (agent: Agent) => `${agent.key}@${agent.manifest.revision}#${agent.digest ?? JSON.stringify(agent.manifest)}`;

/** Same agent and same content: the same conversation. Anything else starts empty. */
export function sessionFor(agent: Agent, host: EngineHost): ChatSession {
  const key = sessionKey(agent);
  let session = sessions.get(key);
  if (!session) {
    for (const [k, s] of sessions) {
      if (k.startsWith(`${agent.key}@`)) { s.stop(); sessions.delete(k); }
    }
    session = new ChatSession(agent, host);
    sessions.set(key, session);
  }
  return session;
}

export function dropSession(agentKey: string): void {
  for (const [k, s] of sessions) if (k.startsWith(`${agentKey}@`)) { s.erase(); sessions.delete(k); }
}
