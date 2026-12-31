'use client';

import Link from 'next/link';
import type { Agent } from '@/lib/agent';
import { firstQuestion } from '@/lib/chat/first-question';
import { shortAddress } from '@/lib/solana/base58';
import { Icon } from '../Icon';
import { Rosette } from '../Rosette';
import { useRuntime } from '../Runtime';
import { SharedMark, SharedName, useReturnMark } from '../SharedMark';
import { HairlineThread } from '../ThreadBand';

/** One line of the index. The name links to the page and its hit area covers the row; Run sits above it. */
export function AgentRow({ agent, place }: { agent: Agent; place: string }) {
  const { openRun } = useRuntime();
  const { manifest } = agent;
  const from = `${place}:${agent.key}`;
  const home = useReturnMark<HTMLDivElement>(agent.seed);
  const prompt = manifest.starterPrompts[0];
  return (
    <li className="index-row">
      <SharedMark seed={agent.seed}><div className="index-rosette" data-run-origin={from} ref={home}><Rosette seed={agent.seed} size={64} /></div></SharedMark>
      <div className="index-text">
        <div className="index-name">
          <SharedName seed={agent.seed}><h3><Link className="index-link" href={agent.href}>{manifest.name}</Link></h3></SharedName>
          <span className="mono">${manifest.symbol}</span>
        </div>
        <div className="index-about">
          <p className="index-job">{agent.job}</p>
          {prompt && (
            <button type="button" className="index-ask" onClick={() => { firstQuestion.choose(agent.key, prompt); openRun(agent, from); }}>
              <span><span className="index-lead">Start with </span>“{prompt}”</span><Icon name="arrow" size={15} />
            </button>
          )}
        </div>
        {manifest.mint && (
          <p className="index-mint">
            {manifest.network === 'devnet' ? 'Published on devnet' : 'Published'}
            <span className="mono" title={manifest.mint}>{shortAddress(manifest.mint, 6)}</span>
          </p>
        )}
      </div>
      <button type="button" className="btn btn-small index-run" aria-label={`Run ${manifest.name} locally`} onClick={() => openRun(agent, from)}><Icon name="play" size={15} /><span>Run</span></button>
      <HairlineThread className="index-thread" />
    </li>
  );
}
