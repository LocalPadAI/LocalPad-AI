import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { TechMark } from '@/components/TechMark';
import { STACK } from '@/lib/stack';

/** Only what runs today. Solana, Pump and PostgreSQL are in the code but switched off, so they are not here. */
const RUNNING: [id: string, does: string][] = [
  ['qwen', 'Writes the answers'],
  ['webllm', 'Runs the model in the tab'],
  ['webgpu', 'Reaches your graphics chip'],
  ['wasm', 'Runs the compiled code'],
  ['huggingface', 'Hosts the model files'],
  ['next', 'Serves the pages'],
];
const PARTS = RUNNING.map(([id, does]) => ({ ...STACK.find((t) => t.id === id)!, does }));

const STRANDS = 22;
const W = 200;
const H = 180;
/** One bundle of threads passes behind all six marks and opens around each. The middle stays clear. */
function Opening() {
  return (
    <svg className="built-threads" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: STRANDS }, (_, i) => {
        const side = i % 2 ? 1 : -1;
        const reach = 0.7 + 0.3 * (Math.floor(i / 2) / (STRANDS / 2 - 1));
        let d = '';
        for (let x = 0; x <= W; x += 5) d += `${x ? 'L' : 'M'}${x} ${(H / 2 + side * reach * (H / 2 - 2) * Math.sin((x / W) * Math.PI) ** 1.35).toFixed(1)}`;
        return <path key={i} d={d} vectorEffect="non-scaling-stroke" opacity={(0.25 + 0.5 * (1 - reach) * 2.4).toFixed(2)} />;
      })}
    </svg>
  );
}

export function BuiltWith() {
  return (
    <section className="home-section built" aria-labelledby="built-title">
      <div className="built-head">
        <h2 id="built-title" className="home-title">Built with <em>parts you can inspect</em></h2>
        <p className="home-lede">An open model, open code and web standards. All six are at work in LocalPad today. <Link className="text-link" href="/technology">See how they fit together<Icon name="arrow" size={16} /></Link></p>
      </div>
      <ul className="built-line">
        {PARTS.map((t) => (
          <li key={t.id} data-tech={t.id}>
            <Opening />
            <span className="built-mark" data-type={!t.mark || undefined} aria-hidden="true">{t.mark ? <TechMark name={t.mark} /> : t.name}</span>
            <div>
              <a href={t.href} target="_blank" rel="noreferrer">{t.name}</a>
              <p>{t.does}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="built-note">Names and marks belong to their owners. LocalPad is independent and not endorsed by them.</p>
    </section>
  );
}
