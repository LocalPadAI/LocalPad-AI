import type { Metadata } from 'next';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { Inside } from '@/components/technology/Inside';
import { Local } from '@/components/technology/Local';
import { RealRun } from '@/components/technology/RealRun';
import { RouteFigure } from '@/components/technology/RouteFigure';
import { RuntimeLayers } from '@/components/technology/Runtime';
import { QUESTION } from '@/components/technology/stops';
import { LYRA } from '@/fixtures';
import { buildPrompt } from '@/lib/chat/prompt';
import { CHECKS } from '@/lib/checks';
import { DEFAULT_PROFILE } from '@/lib/engine/profiles';
import { retrieve } from '@/lib/retrieval';

export const metadata: Metadata = { title: 'Technology', description: 'What runs a LocalPad agent: the runtime, the Qwen3 model, and the way a question takes through your own device and back.' };

export default async function TechnologyPage() {
  // The prompt a chat would really build. Nothing is counted here, because this one is known to fit.
  const { messages } = await buildPrompt({
    manifest: LYRA.manifest, mode: 'ask', text: QUESTION, excerpts: retrieve(LYRA.manifest, QUESTION), previousDraft: null,
    contextWindow: DEFAULT_PROFILE.contextWindow, countTokens: async () => 0,
  });
  const text = messages.map((m) => m.content).join('\n\n');
  const at = text.lastIndexOf(QUESTION);
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page">
        <div className="page-wash" />
        <div className="wrap tech">
          <div className="page-head">
            <h1>The whole AI <em>is in your tab</em></h1>
            <p>An open model, a runtime that fits in a web page, and your own graphics chip or processor. Here’s how they work together.</p>
          </div>
          <RouteFigure prompt={{ rules: text.slice(0, at), asked: text.slice(at) }} recorded={CHECKS.real.offline.answer} />
          <RealRun />
          <RuntimeLayers />
          <Inside />
          <Local />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
