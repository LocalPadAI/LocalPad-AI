import { architectureOf, parameters, rememberedPerToken } from '@/lib/engine/architecture';
import { PROFILES } from '@/lib/engine/profiles';

const count = (n: number) => n.toLocaleString('en-US');
const small = architectureOf(PROFILES['compact-v1']);
const large = architectureOf(PROFILES['balanced-v1']);
const millions = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} billion` : `${Math.round(n / 1e6)} million`);

const ROWS: [what: string, small: string, large: string, says: string][] = [
  ['Learned numbers', millions(parameters(small)), millions(parameters(large)), 'Stored at 4 bits each here, plus a scale for each small group.'],
  ['Layers', count(small.layers), count(large.layers), 'Every token passes all of them, in order.'],
  ['Numbers per token', count(small.hiddenSize), count(large.hiddenSize), 'How much the model can hold about one token at a time.'],
  ['Attention heads', count(small.heads), count(large.heads), `Each looks back at earlier tokens for something else. Two heads share one of the ${small.keyValueHeads} sets of memory.`],
  ['Memory per token', count(rememberedPerToken(small)), count(rememberedPerToken(large)), 'Numbers kept for each token already read, so it’s read only once.'],
  ['Feed-forward width', count(small.feedForwardSize), count(large.feedForwardSize), 'The step after attention. It holds more learned numbers than any other part.'],
  ['Tokens it knows', count(small.vocabulary), count(large.vocabulary), 'Each step ends with one score for every one of them.'],
  ['Context window here', count(PROFILES['compact-v1'].contextWindow), count(PROFILES['balanced-v1'].contextWindow), `Qwen allows ${count(small.trainedContext)}. LocalPad runs a shorter build that needs less memory.`],
];

const W = 1200;
const H = 300;
const FROM = 150;
const TO = 1050;
/** One lens for each layer. A token goes in on the left, and a score for every token comes out on the right. */
function Layers() {
  const step = (TO - FROM) / small.layers;
  const mid = H / 2;
  const fan = Array.from({ length: 48 }, (_, i) => (i / 47) * 2 - 1);
  return (
    <svg className="inside-layers" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <g className="inside-fan">
        {fan.map((y, i) => <path key={i} vectorEffect="non-scaling-stroke" d={`M0 ${(mid + y * mid * 0.96).toFixed(1)}C60 ${(mid + y * mid * 0.96).toFixed(1)} 84 ${(mid + y * 5).toFixed(1)} ${FROM} ${mid}`} opacity={i === 17 ? 1 : 0.3} />)}
        {fan.map((y, i) => <path key={`o${i}`} vectorEffect="non-scaling-stroke" d={`M${TO} ${mid}C1116 ${(mid + y * 5).toFixed(1)} 1140 ${(mid + y * mid * 0.96).toFixed(1)} ${W} ${(mid + y * mid * 0.96).toFixed(1)}`} opacity={i === 30 ? 1 : 0.3} />)}
      </g>
      {Array.from({ length: small.layers }, (_, n) => {
        const a = FROM + n * step;
        const half = 58 + 34 * Math.sin((n / (small.layers - 1)) * Math.PI);
        return (
          <g key={n} className="inside-layer">
            {Array.from({ length: small.heads }, (_, i) => {
              const y = (i / (small.heads - 1)) * 2 - 1;
              return <path key={i} vectorEffect="non-scaling-stroke" d={`M${a.toFixed(1)} ${mid}Q${(a + step / 2).toFixed(1)} ${(mid + y * half * 2).toFixed(1)} ${(a + step).toFixed(1)} ${mid}`} />;
            })}
          </g>
        );
      })}
    </svg>
  );
}

export function Inside() {
  return (
    <section className="tech-inside" aria-labelledby="inside">
      <div className="tech-head">
        <h2 id="inside">Inside <em>the model</em></h2>
        <p>Qwen3 is a transformer. It does one thing: read the tokens so far, and score which should come next. An answer is that step, repeated. It’s a small model and it can be wrong, even when the note is right.</p>
      </div>
      <figure>
        <Layers />
        <figcaption><span>A token goes in</span><span>{small.layers} layers, with {small.heads} heads in each</span><span>{count(small.vocabulary)} scores come out</span></figcaption>
      </figure>
      <div className="tech-table">
        <table>
          <caption className="visually-hidden">Figures of the two Qwen3 models LocalPad can run</caption>
          <thead><tr><td /><th scope="col">Qwen3 0.6B</th><th scope="col">Qwen3 1.7B</th><th scope="col"><span className="visually-hidden">Meaning</span></th></tr></thead>
          <tbody>{ROWS.map(([what, a, b, says]) => <tr key={what}><th scope="row">{what}</th><td className="numeric">{a}</td><td className="numeric">{b}</td><td>{says}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="tech-aside">From Qwen’s own settings files for <a className="text-link" href={`${small.source}/blob/${small.commit}/config.json`} target="_blank" rel="noreferrer">0.6B</a> and <a className="text-link" href={`${large.source}/blob/${large.commit}/config.json`} target="_blank" rel="noreferrer">1.7B</a>. The first and fifth rows are counted from those settings. The context window comes from the builds LocalPad uses. We’ve run only the 0.6B model from start to finish.</p>
    </section>
  );
}
