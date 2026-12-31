'use client';

import { motion } from 'motion/react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { LYRA } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { Icon } from '../Icon';
import { Rosette } from '../Rosette';
import { useRuntime } from '../Runtime';
import { addLine, answer, LISTING, LISTING_QUESTION, ORIGINAL, QUESTIONS, rewrite, sameFound, type Line, type Notes, type Result } from './NotePadLogic';
import { NotePadPage } from './NotePadPage';
import { ARRIVAL_MS, NoteThreads } from './NotePadThreads';

const agent = agentFromFixture(LYRA);
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type Shown = { result: Result; line: Line };
const FIRST = answer(ORIGINAL, QUESTIONS[0]);
const OPENING: Shown = { result: FIRST, line: rewrite({ words: [], next: 0 }, FIRST.found?.line ?? '') };

export function NotePad() {
  const { openRun, origin } = useRuntime();
  const [notes, setNotes] = useState<Notes>(ORIGINAL);
  const [question, setQuestion] = useState<string>(QUESTIONS[0]);
  const [draft, setDraft] = useState('');
  const [shown, setShown] = useState(OPENING);
  const [announcement, setAnnouncement] = useState('');
  const result = useMemo(() => answer(notes, question), [notes, question]);
  const surface = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const threads = useRef<NoteThreads | null>(null);
  const sent = useRef<Result>(FIRST);
  const turn = useRef({ sent: 0, arrived: 0 });

  useEffect(() => {
    const engine = new NoteThreads(surface.current!, back.current!, front.current!);
    threads.current = engine;
    return () => { engine.destroy(); threads.current = null; };
  }, []);

  // The answer changes when the light gets there. Every edit carries its own answer, in order.
  useEffect(() => {
    const before = sent.current;
    if (before === result) return;
    sent.current = result;
    const same = before.question === result.question && sameFound(before.found, result.found);
    if (same) return;
    if (result.found) threads.current?.pulse();
    const mine = ++turn.current.sent;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => {
      if (mine < turn.current.arrived) return;
      turn.current.arrived = mine;
      setShown((prev) => ({
        result,
        line: rewrite(prev.result.question === result.question ? prev.line : { words: [], next: prev.line.next }, result.found?.line ?? ''),
      }));
    }, still ? 0 : result.found ? ARRIVAL_MS : 260);
  }, [result]);

  useIsomorphicLayoutEffect(() => { threads.current?.hold(!result.found, shown.result.question !== question); }, [result, shown, question]);

  useEffect(() => {
    if (shown === OPENING) return;
    const id = setTimeout(() => setAnnouncement(shown.result.found ? `Lyra: ${shown.result.found.line}` : 'Lyra’s notes don’t cover that.'), 700);
    return () => clearTimeout(id);
  }, [shown]);

  const ask = (text: string) => { if (text.trim()) setQuestion(text.trim()); };
  const submit = (e: FormEvent) => { e.preventDefault(); ask(draft); if (draft.trim()) setDraft(''); };

  return (
    <section className="home-section np" aria-labelledby="note-pad-title">
      <div className="np-intro">
        <h2 className="home-title" id="note-pad-title">Change the note, <em>change the answer.</em></h2>
        <p className="home-lede">This is a real note from Lyra, one of the example agents. Drag the dev’s share, change the lock, or type over it.</p>
      </div>

      <div className="np-surface" ref={surface}>
        <NotePadPage notes={notes} onChange={setNotes} found={result.found} />
        <div className="np-talk" data-end-talk="" data-measure="">
          <p className="np-said" key={question}><span className="visually-hidden">You asked: </span>{question}</p>
          <Reply shown={shown} leaving={shown.result.question !== question} lifted={origin === 'note-pad'} onAdd={() => setNotes((n) => ({ ...n, dev: addLine(n.dev, LISTING) }))} />
          <div className="np-ask">
            <ul className="np-questions" aria-label="Questions to try">
              {QUESTIONS.map((q) => (
                <li key={q}><button type="button" aria-pressed={q === question} onClick={() => ask(q)}>{q}<Icon name="arrow" size={16} /></button></li>
              ))}
            </ul>
            <form className="np-composer" onSubmit={submit}>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={160} placeholder="Ask your own question" aria-label="Ask your own question" enterKeyHint="send" autoComplete="off" />
              <button type="submit" className="send" aria-label="Ask" disabled={!draft.trim()}><Icon name="arrow-up" size={20} /></button>
            </form>
          </div>
        </div>
        <canvas className="np-threads" ref={back} aria-hidden="true" />
        <canvas className="np-threads" ref={front} aria-hidden="true" />
        <p className="visually-hidden" role="status">{announcement}</p>
      </div>

      <div className="np-run">
        <p>Here, LocalPad finds the line in the note and repeats it. No model is running. When you run Lyra, a model on your device writes the answer.</p>
        <button type="button" className="btn btn-primary" onClick={() => openRun(agent, 'note-pad')}><Icon name="play" size={16} />Run Lyra</button>
      </div>
    </section>
  );
}

function Reply({ shown, leaving, lifted, onAdd }: { shown: Shown; leaving: boolean; lifted: boolean; onAdd: () => void }) {
  const { found, question } = shown.result;
  const id = useId();
  const line = useRef<HTMLDivElement>(null);
  const groups: { marked: boolean; words: Line['words'] }[] = [];
  if (found) {
    let at = 0;
    for (const word of shown.line.words) {
      const start = found.line.indexOf(word.text, at);
      at = start + word.text.length;
      const marked = start < found.lineMark[1] && at > found.lineMark[0];
      const open = groups.at(-1);
      if (open?.marked === marked) open.words.push(word);
      else groups.push({ marked, words: [word] });
    }
  }
  return (
    <div className="np-reply" data-leaving={leaving || undefined}>
      <p className="np-name" id={id}>
        <motion.span className="np-rosette" layoutId={lifted ? 'run-rosette' : undefined}><Rosette seed={agent.seed} size={36} /></motion.span>
        {agent.manifest.name}
      </p>
      <div className="np-line" ref={line} tabIndex={-1} data-end-reply="" data-measure="" role="group" aria-labelledby={id}>
        {found ? (
          <p className="np-words">
            {groups.map((g, i) => {
              const words = g.words.map((w, j) => (
                <span key={w.id}>
                  <span className="np-word" data-ghost={w.ghost} style={{ '--n': w.order } as CSSProperties}>
                    <span className="np-new">{w.text}</span>
                  </span>
                  {j < g.words.length - 1 && ' '}
                </span>
              ));
              return <span key={g.marked ? 'mark' : i}>{i > 0 && ' '}{g.marked ? <mark data-end="answer">{words}</mark> : words}</span>;
            })}
          </p>
        ) : <p className="np-words np-miss">Lyra’s notes don’t cover that.</p>}
        {found
          ? <p className="np-source">From {found.title}, word for word</p>
          : question === LISTING_QUESTION
            ? <button type="button" className="btn btn-small np-add" onClick={() => { line.current?.focus({ preventScroll: true }); onAdd(); }}><Icon name="plus" size={16} />Add “{LISTING}” to the note</button>
            : <p className="np-source">Add a line about it to the note and Lyra will have an answer.</p>}
      </div>
    </div>
  );
}
