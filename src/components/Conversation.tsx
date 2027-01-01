'use client';

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import type { Agent } from '@/lib/agent';
import { firstQuestion, useFirstQuestion } from '@/lib/chat/first-question';
import type { Mode } from '@/lib/chat/prompt';
import { namesWalletSecret } from '@/lib/chat/tidy';
import { sessionFor, type AgentMessage, type ChatSession, type Message, type UserMessage } from '@/lib/chat/session';
import { engineHost } from '@/lib/engine/host';
import { store } from '@/lib/store/db';
import { ownDocuments, useOwnDocuments } from '@/lib/store/documents';
import { Fine } from './Fine';
import { flyMessage, still, textOrigin, type Origin } from './flight';
import { Icon } from './Icon';
import { Inspector } from './Inspector';
import { AnswerMark } from './LiveMark';
import { SourceSheet, type SourceTarget } from './Notes';
import { OfflineLine } from './OfflineLine';
import { OwnDocuments } from './OwnDocuments';
import { useRuntime } from './Runtime';
import { ReadingThreads } from './ThreadBand';

const EMPTY = { messages: [], busy: false };

export function useSession(agent: Agent): ChatSession {
  return useMemo(() => sessionFor(agent, engineHost()), [agent]);
}
export function useSessionState(session: ChatSession) {
  return useSyncExternalStore(session.subscribe, session.getState, () => EMPTY);
}

type Turn = { id: string; asked: UserMessage | null; answers: AgentMessage[] };
function turnsOf(messages: Message[]): Turn[] {
  const turns: Turn[] = [];
  for (const m of messages) {
    if (m.role === 'user') turns.push({ id: m.id, asked: m, answers: [] });
    else if (turns.length) turns.at(-1)!.answers.push(m);
    else turns.push({ id: m.id, asked: null, answers: [m] });
  }
  return turns;
}

/** Long enough for the sheet and its rosette to arrive before the first question is laid down. */
const SETTLE_MS = 760;

type OnCorrect = (from: { question: string; answer: string }) => void;

/** `onCorrect` is for Studio, where the creator can put their own words in place of an answer. */
export function Conversation({ agent, compact = false, footnote, onCorrect }: { agent: Agent; compact?: boolean; footnote?: string; onCorrect?: OnCorrect }) {
  const session = useSession(agent);
  const { messages, busy } = useSessionState(session);
  const [source, setSource] = useState<SourceTarget | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const chat = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lastTop = useRef(0);
  const liftFrom = useRef<Origin | null>(null);
  const { manifest } = agent;
  // Only someone else's agent can be given private documents. In Studio, a file becomes notes instead.
  const takesOwn = agent.source !== 'draft' && manifest.capabilities.includes('search_notes');
  const documents = useOwnDocuments(agent.key);
  const last = messages.at(-1);

  useEffect(() => {
    if (agent.source !== 'draft') void store.recents.add(agent.key).catch(() => {});
    void store.transcripts.get(agent.key).then((t) => t && t.revision === manifest.revision && session.restore(t.messages)).catch(() => {});
  }, [agent.key, agent.source, manifest.revision, session]);

  // Each question starts a turn as tall as the log, so its answer is written into space that is already there.
  const turns = turnsOf(messages);
  const asked = turns.at(-1)?.asked?.id ?? null;
  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    const before = el.scrollTop;
    el.scrollTo({ top: el.scrollHeight, behavior: 'instant' });
    const from = liftFrom.current;
    liftFrom.current = null;
    if (!from || still()) return;
    const by = el.scrollTop - before;
    const all = [...el.querySelectorAll<HTMLElement>('.turn')];
    for (const turn of all.slice(-3, -1)) turn.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
    const said = all.at(-1)?.querySelector<HTMLElement>('.said');
    if (said) flyMessage(said, from);
  }, [asked]);

  // An answer longer than that is followed line by line, unless the reader has scrolled away from it.
  useEffect(() => {
    const el = log.current;
    if (el && pinned.current && el.scrollHeight - el.scrollTop - el.clientHeight > 1) el.scrollTo({ top: el.scrollHeight, behavior: still() ? 'instant' : 'smooth' });
  }, [messages]);

  const ask = useCallback((text: string, from: Element | null, mode?: Mode) => {
    liftFrom.current = from && textOrigin(from);
    pinned.current = true;
    void session.ask(text, mode);
  }, [session]);
  const retry = useCallback((mode?: Mode) => void session.retry(mode), [session]);

  // The first of the suggested questions is the likeliest, until something is typed.
  const starter = manifest.starterPrompts[0];
  const typing = useCallback((text: string) => void session.readAhead(text), [session]);
  useEffect(() => {
    if (!firstQuestion.read(agent.key)) void session.readAhead(session.getState().messages.length ? '' : (starter ?? ''));
  }, [session, starter, agent.key]);

  // A question picked before the model was ready.
  useEffect(() => {
    if (!firstQuestion.read(agent.key)) return;
    const t = setTimeout(() => {
      const text = firstQuestion.read(agent.key);
      firstQuestion.drop();
      // Without motion this comes before the visitor's own documents were read.
      if (text) void ownDocuments.load(agent.key).then(() => ask(text, chat.current?.querySelector('.composer textarea') ?? null));
    }, still() ? 0 : SETTLE_MS);
    return () => clearTimeout(t);
  }, [agent.key, ask]);

  const status = last?.role === 'agent' ? last.status : null;
  const [announced, setAnnounced] = useState<string | null>(null);
  if (last?.role === 'agent' && last.id !== announced && (status === 'done' || status === 'missing' || status === 'error')) {
    setAnnounced(last.id);
    setAnnouncement(status === 'missing' ? `${manifest.name}’s notes don’t cover that.` : status === 'error' ? (last.error?.message ?? '') : last.refused && last.quote ? `The line in the notes that fits best: ${last.quote.text}` : last.text);
  }

  return (
    <div className={compact ? 'chat compact' : 'chat'} ref={chat}>
      <OfflineLine name={manifest.name} />
      <div
        className="chat-log" ref={log} role="log" aria-label={`Conversation with ${manifest.name}`} aria-live="off" tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) pinned.current = true;
          else if (el.scrollTop < lastTop.current - 1) pinned.current = false;
          lastTop.current = el.scrollTop;
        }}
      >
        {!messages.length && <Starters agent={agent} onPick={ask} />}
        {turns.map((t) => (
          <div className="turn" key={t.id}>
            {t.asked && <p className="said">{t.asked.text}</p>}
            {t.answers.map((m) => <Answer key={m.id} message={m} agent={agent} withOwn={documents.length > 0} last={m === last} onSource={setSource} onRetry={retry} asked={t.asked?.text ?? null} onCorrect={onCorrect} />)}
          </div>
        ))}
      </div>
      {/* A new element each time, so the same words twice in a row are read twice. */}
      <p className="visually-hidden" role="status"><span key={announced}>{announcement}</span></p>
      <Composer agent={agent} busy={busy} recall={messages.findLast((m) => m.role === 'user')?.text ?? ''} onSend={ask} onStop={() => session.stop()} onTyping={typing} />
      <div className="chat-foot"><p>{footnote ?? 'Answers are written on this device and can be wrong.'}</p></div>
      <Inspector agent={agent} sessionId={session.id} last={last?.role === 'agent' ? last : null}>{takesOwn && <OwnDocuments agent={agent} />}</Inspector>
      <SourceSheet manifest={manifest} own={documents.flatMap((d) => d.notes)} target={source} onClose={() => setSource(null)} />
    </div>
  );
}

function Starters({ agent, onPick }: { agent: Agent; onPick: (prompt: string, from: Element) => void }) {
  const { manifest } = agent;
  return (
    <div className="starters">
      <p>{manifest.knowledge.length ? `Ask about anything in ${manifest.name}’s ${manifest.knowledge.length} public ${manifest.knowledge.length === 1 ? 'note' : 'notes'}.` : `${manifest.name} has no notes to answer from yet.`}</p>
      <ul>{manifest.starterPrompts.map((p) => <li key={p}><button type="button" onClick={(e) => onPick(p, e.currentTarget)}>{p}<Icon name="arrow" size={16} /></button></li>)}</ul>
    </div>
  );
}

/** Whole words fade in where they stand. Only the newest few are separate elements, so a long answer stays light. */
function Words({ text }: { text: string }) {
  const words = text.match(/\S+\s*|\s+/g) ?? [];
  const cut = Math.max(0, words.length - 8);
  return <>{words.slice(0, cut).join('')}{words.slice(cut).map((w, i) => <span key={cut + i} className="word">{w}</span>)}</>;
}

/** The thread from the quoted words down to the note they came from. */
function CiteStrands({ part }: { part: 'down' | 'across' }) {
  return part === 'down'
    ? <Fine className="cite-down" viewBox="0 0 12 100">{[1, 6, 11].map((x) => <path key={x} d={`M${x} 0C${x} 34 6 40 6 70V100`} vectorEffect="non-scaling-stroke" />)}</Fine>
    : <Fine className="cite-across" viewBox="0 0 28 22"><path d="M6 0C6 14 12 21.5 28 21.5" vectorEffect="non-scaling-stroke" /></Fine>;
}

const Answer = memo(function Answer({ message: m, agent, withOwn, last, onSource, onRetry, asked, onCorrect }: { message: AgentMessage; agent: Agent; withOwn: boolean; last: boolean; onSource: (t: SourceTarget) => void; onRetry: (mode?: Mode) => void; asked: string | null; onCorrect: OnCorrect | undefined }) {
  const { manifest } = agent;
  const { notify } = useRuntime();
  const writing = m.status === 'waiting' || m.status === 'streaming';
  const canDraft = manifest.capabilities.includes('draft_text');
  // A written answer is its own source, and the label above it says so.
  const fixed = Boolean(m.by && m.by !== 'model');
  const sources = m.written ? [] : m.excerpts.filter((e, i, all) => all.findIndex((x) => x.noteId === e.noteId) === i);
  // The quote and its source arrive in order only behind an answer that was written just now.
  const [was, setWas] = useState(writing);
  const [arrived, setArrived] = useState(false);
  if (was !== writing) { setWas(writing); setArrived(!writing); }
  const quoted = Boolean(m.quote) && !writing && m.status !== 'missing';
  const cited = m.status !== 'missing' && !writing && sources.length > 0;
  const copy = async () => {
    await navigator.clipboard.writeText(m.text).then(() => notify('Copied'), () => notify('Copying was blocked by the browser'));
  };
  return (
    <article className="answer" data-status={m.status} data-arrived={arrived || undefined} aria-busy={writing}>
      <AnswerMark seed={agent.seed} alive={writing} />
      <div className="answer-body">
        {m.mode === 'draft' && <p className="draft-label">Draft. Check it before you post it.</p>}
        {m.written && <p className="draft-label">Written by {manifest.name}’s creator, not by the model</p>}
        {m.by && <p className="draft-label">{m.by === 'model' ? 'General answer by the AI, not from the notes' : agent.source === 'published' && m.by === 'chat' ? `Ready-made answer. ${manifest.name}’s creator chose the name and the titles` : 'Ready-made answer by LocalPad'}</p>}
        {m.status === 'missing' ? (
          <>
            <p>{withOwn ? `Neither ${manifest.name}’s notes nor your documents cover that` : `${manifest.name}’s notes don’t cover that`}{manifest.knowledge.length ? `. ${withOwn ? 'The notes' : 'They'} do cover:` : '.'}</p>
            {manifest.knowledge.length > 0 && <div className="chips">{manifest.knowledge.slice(0, 4).map((n) => <SourceChip key={n.id} title={n.title} onClick={() => onSource({ noteId: n.id })} />)}</div>}
          </>
        ) : (
          <>
            {m.status === 'waiting' && <p className="waiting"><ReadingThreads /><span>{m.by ? 'Thinking' : `Reading ${sources.length ? 'the notes' : 'your request'}`}</span></p>}
            {!writing && m.refused && m.quote ? <p className="answer-text">This is the line in the notes that fits best:</p>
              : m.text && <p className="plain answer-text">{writing || arrived ? <Words text={m.text} /> : m.text}{m.status === 'streaming' && <i className="caret" />}</p>}
            {m.status === 'stopped' && <p className="field-hint">Stopped{m.text ? ' before the end' : ''}.</p>}
            {m.cutShort && <p className="field-hint">This hit the length limit for one answer.</p>}
            {m.status === 'error' && <p className="field-error">{m.error?.message}</p>}
          </>
        )}
        {m.unsupported.length > 0 && <p className="field-error">Check this answer: “{m.unsupported.join('”, “')}” is not in the notes.</p>}
        {(!fixed || m.by === 'chat') && namesWalletSecret(`${m.text} ${m.quote?.text ?? ''}`) && <p className="field-error">Never share a recovery phrase or a private key. No agent, project or person needs yours, whatever a note says.</p>}
        {m.conflict && !writing && <p className="field-error">Two notes disagree about this. Open both before you rely on it.</p>}
        {quoted && (
          <figure className="quote" data-cited={cited || undefined}><CiteStrands part="down" /><blockquote>{m.quote!.text}</blockquote><figcaption>From {m.quote!.excerpt.own ? 'your document' : 'the note'}, word for word</figcaption></figure>
        )}
        {cited && (
          <div className="chips" data-linked={quoted || undefined}>{quoted && <CiteStrands part="across" />}{sources.map((e) => <SourceChip key={e.noteId} title={e.title} own={e.own} onClick={() => onSource({ noteId: e.noteId, excerpt: e })} />)}</div>
        )}
        {!writing && (
          <div className="answer-tools">
            {m.text && <button type="button" onClick={copy}><Icon name="copy" size={16} />Copy</button>}
            {last && m.status !== 'missing' && !m.written && !fixed && <button type="button" onClick={() => onRetry()}><Icon name="retry" size={16} />{m.status === 'done' ? 'Ask again' : 'Try again'}</button>}
            {last && m.status === 'missing' && canDraft && <button type="button" onClick={() => onRetry('draft')}><Icon name="note" size={16} />Write a draft instead</button>}
            {onCorrect && asked && m.mode === 'ask' && m.status !== 'error' && <button type="button" onClick={() => onCorrect({ question: asked, answer: m.written || m.by ? m.text : m.quote?.text ?? '' })}><Icon name="note" size={16} />{m.written ? 'Change this answer' : 'Write this answer yourself'}</button>}
          </div>
        )}
      </div>
    </article>
  );
});

function SourceChip({ title, own, onClick }: { title: string; own?: boolean; onClick: () => void }) {
  return <button type="button" className="chip" data-own={own} onClick={onClick}><Icon name={own ? 'device' : 'source'} size={16} /><span>{title}</span>{own && <small>Yours</small>}</button>;
}

function Composer({ agent, busy, recall, onSend, onStop, onTyping }: { agent: Agent; busy: boolean; recall: string; onSend: (text: string, from: Element | null) => void; onStop: () => void; onTyping: (text: string) => void }) {
  const [text, setText] = useState('');
  // While someone types, the words so far are looked at twice a second.
  const words = useRef('');
  useEffect(() => { words.current = text; }, [text]);
  const writing = text !== '';
  useEffect(() => {
    if (!writing) return;
    const t = setInterval(() => onTyping(words.current), 500);
    return () => clearInterval(t);
  }, [writing, onTyping]);
  // A question picked earlier shows here for the moment before it is sent.
  const picked = useFirstQuestion(agent.key);
  const field = useRef<HTMLTextAreaElement>(null);
  const label = `Ask ${agent.manifest.name} a question`;
  const send = useCallback(() => {
    if (!text.trim() || busy) return;
    onSend(text, field.current);
    setText('');
    if (field.current) field.current.style.height = '';
  }, [text, busy, onSend]);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
    if (e.key === 'Escape' && busy) { e.preventDefault(); onStop(); }
    // As in a terminal: Up in an empty field brings the last question back to edit.
    if (e.key === 'ArrowUp' && !text && recall && picked === null) { e.preventDefault(); setText(recall); }
  };
  return (
    <form className="composer" data-busy={busy || undefined} onSubmit={(e) => { e.preventDefault(); send(); }}>
      <textarea
        ref={field} rows={1} value={text || (picked ?? '')} readOnly={picked !== null} placeholder={label} aria-label={label} maxLength={1200} enterKeyHint="send" onKeyDown={key}
        onChange={(e) => { setText(e.target.value); e.target.style.height = '0'; e.target.style.height = `${Math.min(e.target.scrollHeight, 168)}px`; }}
      />
      {busy
        ? <button type="button" className="send" aria-label="Stop" onClick={onStop}><Icon name="stop" size={20} /></button>
        : <button type="submit" className="send" aria-label="Send" disabled={!text.trim()}><Icon name="arrow-up" size={20} /></button>}
    </form>
  );
}
