'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { SiteHeader } from '@/components/SiteHeader';
import { pushUrl } from '@/lib/history';
import type { Draft } from '@/lib/store/db';
import { Editor } from './Editor';
import type { Step } from './StepMenu';
import { StudioHome } from './StudioHome';
import { useDraft, type SaveState } from './useDraft';

const SAVE: Record<SaveState, string> = { idle: 'Draft on this device', saving: 'Saving', saved: 'Saved on this device', blocked: 'Not saved: storage is blocked' };

/** The address holds the draft and the step, so the browser's Back button moves between steps. */
export function Studio({ publishOpen }: { publishOpen: boolean }) {
  const params = useSearchParams();
  const id = params.get('draft');
  const wanted = Number(params.get('step'));
  const step = wanted === 1 || wanted === 2 || wanted === 3 ? wanted : null;
  const open = (draft: Draft) => {
    pushUrl(`/create?draft=${encodeURIComponent(draft.id)}&step=${draft.step}`);
    scrollTo({ top: 0 });
  };
  if (id) return <DraftStudio key={id} publishOpen={publishOpen} id={id} step={step} />;
  return (
    <>
      <SiteHeader ruled end={<span className="header-status">Drafts stay on this device</span>} />
      <main id="main" className="page studio-page"><div className="page-wash" /><StudioHome publishOpen={publishOpen} mint={params.get('mint')} network={params.get('network') === 'devnet' ? 'devnet' : 'mainnet-beta'} onOpen={open} /></main>
    </>
  );
}

function DraftStudio({ publishOpen, id, step }: { publishOpen: boolean; id: string; step: Step | null }) {
  const { draft, save, update } = useDraft(id);
  const go = (next: Step) => pushUrl(`/create?draft=${encodeURIComponent(id)}&step=${next}`);
  return (
    <>
      <SiteHeader ruled end={<span className="header-status" data-save={save}>{SAVE[save]}</span>} />
      <p className="visually-hidden" role="alert">{save === 'blocked' ? 'Not saved. This browser is blocking storage, so export the draft before you close the tab.' : ''}</p>
      <main id="main" className="page studio-page">
        <div className="page-wash" />
        {draft ? <Editor publishOpen={publishOpen} draft={draft} update={update} step={step ?? draft.step} onStep={go} /> : (
          <div className="studio studio-wait" aria-busy={draft === undefined}>
            {draft === undefined ? <p>Opening the draft</p> : (
              <>
                <h1>That draft isn’t on <em>this device.</em></h1>
                <p className="studio-intro">Drafts stay in the browser that made them. Open it there and use Export draft to bring it here.</p>
                <Link href="/create" className="btn">See drafts here</Link>
              </>
            )}
          </div>
        )}
      </main>
    </>
  );
}
