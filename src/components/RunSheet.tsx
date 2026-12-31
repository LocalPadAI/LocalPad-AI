'use client';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import { Dialog } from 'radix-ui';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Agent } from '@/lib/agent';
import { firstQuestion } from '@/lib/chat/first-question';
import { Conversation } from './Conversation';
import { flyMark, restingSpot, spotOf } from './flight';
import { Icon } from './Icon';
import { InspectorPlace } from './Inspector';
import { WindingMark } from './LiveMark';
import { RunGate } from './RunGate';
import { useRuntime } from './Runtime';
import { leaveFromSheet, SharedMark } from './SharedMark';

const EASE = [0.22, 0.7, 0.2, 1] as const;
const DRAWER = [0.32, 0.72, 0, 1] as const;

/**
 * The picture someone pressed Run beside travels into the sheet and goes home when it closes. Its
 * own place stays empty in the meantime, so there is only ever one of it.
 */
function useSharedMark(open: boolean, origin: string | null) {
  const slot = useRef<HTMLDivElement | null>(null);
  const home = useRef<HTMLElement | null>(null);

  const arrive = useCallback((node: HTMLDivElement | null) => {
    slot.current = node;
    const panel = node?.closest('.run-sheet');
    const from = origin ? document.querySelector<HTMLElement>(`[data-run-origin="${CSS.escape(origin)}"]`) : null;
    const mark = node?.querySelector('svg, img');
    if (!node || !panel || !from || !mark || home.current) return;
    home.current = from;
    node.dataset.away = '';
    flyMark(mark, spotOf(from), restingSpot(node, panel), () => { delete node.dataset.away; });
    from.dataset.away = '';
  }, [origin]);

  useLayoutEffect(() => {
    const from = home.current;
    if (!from || (open && origin)) return;
    home.current = null;
    const node = slot.current;
    const mark = node?.querySelector('svg, img');
    // Running another agent from the command menu ends the loan without a trip.
    if (open || !node || !mark || !from.isConnected) return void delete from.dataset.away;
    const start = spotOf(node);
    node.dataset.away = '';
    flyMark(mark, start, spotOf(from), () => { delete from.dataset.away; }, 460);
  }, [open, origin]);

  useEffect(() => {
    if (home.current) home.current.dataset.away = '';
    return () => { if (home.current) delete home.current.dataset.away; };
  }, []);
  return arrive;
}

export function RunSheet({ agent, missing, mint, open, onClosed }: { agent: Agent | null; missing: boolean; mint: string | null; open: boolean; onClosed: () => void }) {
  const { closeRun, origin } = useRuntime();
  const still = useReducedMotion();
  const [last, setLast] = useState(agent);
  const mark = useSharedMark(open, origin);
  const opener = useRef<HTMLElement | null>(null);
  const [place, setPlace] = useState<HTMLElement | null>(null);
  if (agent && agent !== last) setLast(agent);
  const shown = agent ?? (open ? null : last);

  useEffect(() => {
    if (open) opener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : opener.current;
    else firstQuestion.drop();
  }, [open]);

  const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches;
  const from = still ? { opacity: 0 } : phone ? { opacity: 1, y: '100%' } : { opacity: 0, y: 14, scale: 0.985 };
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && closeRun()}>
      <AnimatePresence onExitComplete={onClosed}>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.24 }} />
            </Dialog.Overlay>
            <Dialog.Content
              asChild forceMount aria-describedby={undefined}
              onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}
              onCloseAutoFocus={(e) => { e.preventDefault(); opener.current?.focus(); }}
              // While an answer is being written, Escape in the field stops it and the sheet stays.
              onEscapeKeyDown={(e) => { if (e.target instanceof Element && e.target.closest('.composer[data-busy]')) e.preventDefault(); }}
            >
              <motion.div className="sheet run-sheet" data-missing={missing || undefined} tabIndex={-1} initial={from} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ ...from, transition: { duration: phone ? 0.3 : 0.2, ease: phone ? DRAWER : EASE } }} transition={{ duration: phone ? 0.44 : 0.36, ease: phone ? DRAWER : EASE }}>
                <div className="run-head">
                  {shown && <SharedMark seed={shown.seed} from="sheet" key={shown.key}><div className="run-rosette" data-mark ref={mark}><WindingMark seed={shown.seed} size={54} /></div></SharedMark>}
                  <div className="run-title">
                    <Dialog.Title>{shown ? shown.manifest.name : missing ? 'Agent not found' : 'Opening agent'}</Dialog.Title>
                    {shown && <p><span className="mono">${shown.manifest.symbol}</span>{shown.source === 'example' && <span>Example</span>}</p>}
                  </div>
                  <Dialog.Close asChild><button type="button" className="icon-btn" aria-label="Close"><Icon name="close" /></button></Dialog.Close>
                </div>
                {shown && (
                  <RunGate agent={shown} compact>
                    <InspectorPlace value={place}><Conversation key={shown.key} agent={shown} compact /></InspectorPlace>
                    <p className="run-foot"><Link className="text-link" href={shown.href} onClick={leaveFromSheet}>Open full page</Link></p>
                  </RunGate>
                )}
                <div className="inspector-slot" ref={setPlace} />
                {missing && (
                  <div className="run-body">
                    <p>No agent is registered for that mint. Check the full address, or start a draft if it’s your token.</p>
                    <div className="run-actions"><Link className="btn btn-primary" href="/discover">Browse agents</Link><Link className="btn btn-quiet" href={mint ? `/create?mint=${encodeURIComponent(mint)}` : '/create'}>Start a draft</Link></div>
                  </div>
                )}
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
