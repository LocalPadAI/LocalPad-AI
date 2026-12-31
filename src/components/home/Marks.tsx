'use client';

import { useState } from 'react';
import { FIXTURES } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { Icon } from '../Icon';
import { useRuntime } from '../Runtime';
import { MarkAddress } from './MarkAddress';
import { MarkStage } from './MarkStage';

const agents = FIXTURES.map(agentFromFixture);
const seeds = agents.map((a) => a.seed);
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
/** The same text with its last character moved on by one. */
const twinOf = (text: string) => text.slice(0, -1) + ALPHABET[(ALPHABET.indexOf(text.slice(-1)) + 1) % ALPHABET.length]!;

/** One large mark that belongs to whatever was chosen last: an example agent or the typed address. */
export function Marks() {
  const { openRun } = useRuntime();
  const [active, setActive] = useState(0);
  const [text, setText] = useState('');
  const [typed, setTyped] = useState(false);
  const [twinShown, setTwinShown] = useState(false);

  const fromAddress = typed && text !== '';
  const twin = text && twinOf(text);
  const pick = (index: number) => {
    setActive(index);
    setTyped(false);
    setTwinShown(false);
  };

  return (
    <section className="home-section marks" aria-labelledby="marks-title">
      <div className="marks-head">
        <h2 className="home-title" id="marks-title">Every token gets <em>its own mark</em></h2>
        <p className="home-lede">These four were made for our examples, which have no token. A token’s mark is drawn from its address, so two tokens with the same ticker still look different. Type an address to see its mark.</p>
      </div>

      <MarkStage agents={seeds} active={active} typed={fromAddress ? (twinShown ? twin : text) : null} ready={typed} onSwipe={(by) => pick((active + by + agents.length) % agents.length)} />

      <ul className="marks-agents">
        {agents.map((agent, i) => {
          const on = !fromAddress && i === active;
          return (
            <li
              key={agent.key} data-on={on} data-current={i === active} onFocus={() => pick(i)}
              // A pointer that only crosses the list must not take the mark away from someone typing.
              onPointerEnter={(e) => { if (e.pointerType === 'mouse' && document.activeElement?.id !== 'mark-mint') pick(i); }}
            >
              <button type="button" className="marks-name" aria-pressed={on} onClick={() => pick(i)}>{agent.manifest.name}</button>
              <div className="marks-detail">
                <p><span className="mono">${agent.manifest.symbol}</span><span>{agent.job}</span></p>
                <button type="button" className="btn btn-small" aria-label={`Run ${agent.manifest.name}`} onClick={() => openRun(agent, 'marks')}><Icon name="play" size={16} />Run</button>
              </div>
            </li>
          );
        })}
      </ul>

      <MarkAddress
        text={text} twin={twin} twinShown={fromAddress && twinShown}
        onText={(next) => { setText(next); setTyped(true); setTwinShown(false); }}
        onFocus={() => setTyped(true)}
        onTwin={() => { setTwinShown(!(fromAddress && twinShown)); setTyped(true); }}
      />
    </section>
  );
}
