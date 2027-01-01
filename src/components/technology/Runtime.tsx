import Link from 'next/link';
import { Fine } from '@/components/Fine';
import { RUNTIME_NEEDS } from '@/lib/engine/compat';
import lock from '@/lib/engine/model-lock.json';
import processor from '@/lib/engine/processor-lock.json';
import { DEFAULT_PROFILE, formatBytes } from '@/lib/engine/profiles';

const size = (bytes: number) => formatBytes(bytes).replace(' ', '\u00a0');
const STRATA: { name: string; what: string; why: string }[] = [
  { name: 'The page', what: 'Your chat, the note search and the prompt.', why: 'Plain code in the tab. A fact about the token that no note holds is never asked of the model. Ordinary questions are, and those answers are labelled.' },
  { name: 'A worker', what: `WebLLM ${lock.webllm}, on a second thread.`, why: 'It asks the browser for the graphics chip, loads the model and returns the answer word by word. If it crashes, the page stays.' },
  { name: 'WebAssembly', what: `Compiled model code, ${size(DEFAULT_PROFILE.bytes.wasm)}.`, why: 'It holds the tokenizer’s code and plans each step for the chip. MLC compiles it. This site serves a copy, and your browser checks its fingerprint.' },
  { name: 'WebGPU', what: 'The browser’s door to the graphics chip.', why: `It runs small programs called shaders. WebLLM asks for at least ${RUNTIME_NEEDS.workgroupStorage / 1024} KB of shared shader memory and ${RUNTIME_NEEDS.storageBuffers} buffers in one shader, and LocalPad checks both before any download.` },
  { name: 'Your chip', what: `The weights, ${size(DEFAULT_PROFILE.gpu.weights)} in graphics memory.`, why: `WebLLM counts about ${size(DEFAULT_PROFILE.gpu.webllmNeedsMB * 1e6)} in all, with working space. A browser doesn’t say how much is free, so only a real start can tell.` },
];

const W = 120;
const H = 500;
/** A few threads at the top, and more work at every level down. The gap between them stays the same. */
function Bore() {
  return (
    <Fine className="bore" viewBox={`0 0 ${W} ${H}`}>
      {STRATA.flatMap((_, level) => {
        const strands = 4 + level * 5;
        const half = 6 + level * 12;
        const top = level * 100;
        return Array.from({ length: strands }, (_, i) => {
          const y = (i / (strands - 1)) * 2 - 1;
          return <path key={`${level}-${i}`} vectorEffect="non-scaling-stroke" d={`M${W / 2} ${top}C${(W / 2 + y * half * 1.3).toFixed(2)} ${top + 30} ${(W / 2 + y * half * 1.3).toFixed(2)} ${top + 70} ${W / 2} ${top + 100}`} />;
        });
      })}
    </Fine>
  );
}

export function RuntimeLayers() {
  return (
    <section className="tech-runtime" aria-labelledby="runtime">
      <div className="tech-head">
        <h2 id="runtime">From the tab <em>down to the chip</em></h2>
        <p>The runtime is everything between your question and the hardware. It starts only after you press Download &amp; run, and it ends with the tab.</p>
      </div>
      <div className="strata">
        <Bore />
        <ol>{STRATA.map((s) => <li key={s.name}><h3>{s.name}</h3><p>{s.what}</p><p>{s.why}</p></li>)}</ol>
      </div>
      <p className="tech-aside">Some browsers offer no graphics chip. There wllama {processor.wllama} takes the place of the last three layers. It is llama.cpp compiled to WebAssembly, and it runs Qwen3 0.6B on up to four threads of your processor, never more than half your cores, from a file of {size(processor.bytes)}. It’s slower, so it reads the notes while you’re still typing. It takes about {size(processor.runtime.main.memory)} of memory.</p>
      <p className="tech-aside">Three builds of Qwen3 can run on a graphics chip, and one on the processor. <Link className="text-link" href="/device">Device settings</Link> shows which ones fit your browser, and lets you choose.</p>
    </section>
  );
}
