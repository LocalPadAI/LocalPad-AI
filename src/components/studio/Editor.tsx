'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSession, useSessionState } from '@/components/Conversation';
import { Icon } from '@/components/Icon';
import { InspectorPlace } from '@/components/Inspector';
import type { Agent } from '@/lib/agent';
import { cleanManifest, draftSeed, newAnswer, staleReason, toPreviewManifest, validateDraft } from '@/lib/draft';
import type { StudioOpen } from '@/lib/flags';
import { canonicalize, LIMITS, normalizeText, type Manifest, type WrittenAnswer } from '@/lib/manifest';
import { writtenAnswer } from '@/lib/authored';
import { firstQuestion } from '@/lib/chat/first-question';
import type { Draft } from '@/lib/store/db';
import { AgentStep } from './AgentStep';
import type { Correction } from './CorrectAnswer';
import { problemsToShow } from './Field';
import { ReviewDetails, ReviewPanel } from './ReviewStep';
import { StepMenu, type Step } from './StepMenu';
import { TestPanel } from './TestPanel';
import { TokenFields, TokenPanel } from './TokenStep';

type Props = { open: StudioOpen; draft: Draft; update: (change: (d: Draft) => Draft) => void; step: Step; onStep: (step: Step) => void };

export function Editor({ open, draft, update, step, onStep }: Props) {
  const seed = draftSeed(draft.id);
  const problems = useMemo(() => validateDraft(draft), [draft]);
  const manifest = useMemo(() => cleanManifest(draft), [draft]);
  const test = useTest(draft, seed);
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
  const [submitted, setSubmitted] = useState<ReadonlySet<Step>>(new Set());
  const [view, setView] = useState<'edit' | 'test'>('edit');
  const [target, setTarget] = useState<string | null>(null);
  const [place, setPlace] = useState<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const editedAt = useRef(0);
  const shownStep = useRef(step);
  const shown = problemsToShow(problems, visited, submitted.has(step));
  const name = normalizeText(draft.manifest.name);

  // Moving between steps puts focus on the field that was asked for, or on the new heading.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    const field = target ? document.getElementById(target) : null;
    if (field) {
      field.focus({ preventScroll: true });
      field.scrollIntoView({ block: 'center' });
    } else heading.current?.focus({ preventScroll: true });
  }, [step, target]);

  const go = (next: Step, field?: string) => {
    setTarget(field ?? null);
    setView('edit');
    if (step === 3 || next === 3) setSubmitted(new Set([1, 2]));
    update((d) => ({ ...d, step: next }));
    onStep(next);
    if (!field) scrollTo({ top: 0 });
  };
  const toAgent = () => {
    const first = problems.find((p) => p.step === 1);
    if (!first) return go(2);
    setSubmitted((s) => new Set([...s, 1]));
    document.getElementById(first.field)?.focus();
  };
  // On a phone the two views share one page. The chat opens at its top, and editing resumes where it was.
  const show = (next: 'edit' | 'test') => {
    if (next === view) return;
    const top = (root.current?.getBoundingClientRect().top ?? 0) + scrollY;
    if (next === 'test') editedAt.current = scrollY;
    flushSync(() => setView(next));
    scrollTo({ top: next === 'test' ? Math.min(scrollY, top) : editedAt.current });
  };
  const correct = ({ question, answer }: Correction) => {
    let next = draft;
    update((d) => (next = { ...d, manifest: { ...d.manifest, answers: withAnswer(d.manifest, question, answer) } }));
    test.ask(toPreviewManifest(next), question);
  };
  const leave = (id: string) => { if (id && !visited.has(id)) setVisited((v) => new Set([...v, id])); };

  return (
    <div className="studio" ref={root} data-step={step} data-view={step === 2 ? view : undefined}>
      {step === 2 && (
        <div className="view-switch" role="group" aria-label="Show">
          <button type="button" aria-pressed={view === 'edit'} onClick={() => show('edit')}>Edit</button>
          <button type="button" aria-pressed={view === 'test'} onClick={() => show('test')}>Test{test.stale && <><i aria-hidden="true" /><span className="visually-hidden"> (answers are out of date)</span></>}</button>
        </div>
      )}
      <div className="studio-edit" onBlur={(e) => leave((e.target as HTMLElement).id)}>
        <StepMenu step={step} problems={problems} onGo={go} />
        <h1 ref={heading} tabIndex={-1}>{step === 1 ? <>Name the <em>token.</em></> : <>{step === 2 ? 'Teach' : 'Review'} <em>{name || 'your agent'}.</em></>}</h1>
        <p className="studio-intro">
          {step === 1 ? 'Your agent speaks for one token. This only fills in a draft, nothing is created.' : step === 2 ? 'Give your agent a job and a few sources it can rely on.' : open.publish ? 'This is everything that becomes public when you publish.' : 'This is what would become public. Publishing isn’t open yet.'}
        </p>
        <div className="studio-fields">
          {step === 1 && <TokenFields draft={draft} update={update} shown={shown} open={open} />}
          {step === 2 && <AgentStep manifest={draft.manifest} name={name || 'your agent'} shown={shown} openNote={/^note-(?:title|body)-(.+)$/.exec(target ?? '')?.[1] ?? null} openAnswer={/^answer-(?:question|text|also)-(.+)$/.exec(target ?? '')?.[1] ?? null} onChange={(patch) => update((d) => ({ ...d, manifest: { ...d.manifest, ...patch } }))} />}
          {step === 3 && <ReviewDetails draft={draft} manifest={manifest} problems={problems} onGo={go} />}
        </div>
      </div>
      {step === 2 && <div className="inspector-slot" ref={setPlace} />}
      <div className="studio-side">
        {step === 1 && <TokenPanel draft={draft} seed={seed} update={update} />}
        {step === 2 && <InspectorPlace value={place}><TestPanel agent={test.agent} stale={test.stale} onFresh={test.fresh} full={(question) => (draft.manifest.answers?.length ?? 0) >= LIMITS.answers && !writtenAnswer(draft.manifest, question)} onCorrect={correct} /></InspectorPlace>}
        {step === 3 && <ReviewPanel draft={draft} seed={seed} manifest={manifest} problems={problems} onGo={go}
          onLaunched={(mint) => update((d) => ({ ...d, target: { kind: 'existing', network: d.network, mint } }))} />}
      </div>
      {step !== 3 && (
        <div className="studio-foot">
          {step === 1
            ? <span className="field-hint foot-hint">You can change this later.</span>
            : <button type="button" className="btn btn-quiet" onClick={() => go(1)}><Icon name="arrow-left" size={16} />Back to token</button>}
          <button type="button" className="btn btn-primary" onClick={() => (step === 1 ? toAgent() : go(3))}>{step === 1 ? 'Teach the agent' : 'Review draft'}<Icon name="arrow" size={16} /></button>
        </div>
      )}
    </div>
  );
}

/** Changes the answer that already covers this question, or adds one. */
function withAnswer(m: Manifest, question: string, answer: string): WrittenAnswer[] {
  const kept = writtenAnswer(m, question);
  return kept ? m.answers!.map((a) => (a === kept ? { ...a, answer } : a)) : [...(m.answers ?? []), newAnswer(question, answer)];
}

/**
 * The version of the draft the test chat runs. It follows the draft while the chat is empty, then
 * freezes with the first question. A fresh test takes the current draft under the next revision.
 */
function useTest(draft: Draft, seed: string): { agent: Agent; stale: 'notes' | 'settings' | null; fresh: () => void; ask: (manifest: Manifest, question: string) => void } {
  const now = useMemo(() => toPreviewManifest(draft), [draft]);
  const [tested, setTested] = useState({ manifest: now, revision: 1 });
  const agent = useMemo<Agent>(() => ({
    key: `draft:${draft.id}`, source: 'draft', seed, href: `/create?draft=${draft.id}&step=2`, manifestHref: null, job: tested.manifest.role,
    manifest: { ...tested.manifest, revision: tested.revision },
  }), [draft.id, seed, tested]);
  const { messages } = useSessionState(useSession(agent));
  if (!messages.length && tested.manifest !== now && canonicalize(tested.manifest) !== canonicalize(now)) setTested({ manifest: now, revision: tested.revision });
  return {
    agent,
    stale: messages.length ? staleReason(tested.manifest, now) : null,
    fresh: () => setTested({ manifest: now, revision: tested.revision + 1 }),
    ask: (manifest, question) => {
      firstQuestion.choose(agent.key, question);
      setTested({ manifest, revision: tested.revision + 1 });
    },
  };
}
