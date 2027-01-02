'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';
import { late } from '@/components/late';
import { Avatar } from '@/components/Avatar';
import { useRuntime } from '@/components/Runtime';
import { cleanLinks, exportDraft, exportName, manifestBytes, type Problem } from '@/lib/draft';
import { formatBytes, PROCESSOR_MODEL, resolveProfile } from '@/lib/engine/profiles';
import type { PublicConfig } from '@/lib/flags';
import { blobToDataUrl } from '@/lib/image';
import { canonicalize, LIMITS, manifestDigest, normalizeText, type Capability, type Manifest } from '@/lib/manifest';
import type { Draft } from '@/lib/store/db';
import type { Step } from './StepMenu';
import { NETWORK_NAMES } from './TokenStep';
import { useDraftImage } from './useDraft';

const { useLate: usePublishPanel } = late(() => import('./PublishPanel').then((m) => m.default));
const CAN: Record<Capability, string> = { search_notes: 'Search its public notes', draft_text: 'Draft text', read_mint: 'Read its own mint when someone presses a button' };
const OFF: PublicConfig = { publish: false, launch: false, broadcast: { devnet: false, 'mainnet-beta': false }, registry: false, rpc: { devnet: false, 'mainnet-beta': false } };

export function useDigest(manifest: Manifest): string | null {
  const [digest, setDigest] = useState<{ of: Manifest; hex: string } | null>(null);
  useEffect(() => {
    let live = true;
    void manifestDigest(manifest).then((hex) => live && setDigest({ of: manifest, hex }));
    return () => { live = false; };
  }, [manifest]);
  return digest?.of === manifest ? digest.hex : null;
}

type Go = (step: Step, field?: string) => void;

/** Every public field, in full, and who it depends on. */
export function ReviewDetails({ draft, manifest: m, problems, onGo }: { draft: Draft; manifest: Manifest; problems: Problem[]; onGo: Go }) {
  const { target } = draft;
  const image = useDraftImage(target.kind === 'new' ? draft.imageId : null);
  const links = cleanLinks(draft.links);
  const listed = ([['X', links.x], ['Telegram', links.telegram]] as const).filter(([, url]) => url);
  const description = normalizeText(draft.description);
  const { profile } = resolveProfile(m.runtimeProfile);
  return (
    <>
      {problems.length > 0 && (
        <section className="review-section to-fix" aria-labelledby="fix-title">
          <h2 id="fix-title">{problems.length === 1 ? 'One thing to finish' : `${problems.length} things to finish`}</h2>
          <ul>{problems.map((p) => <li key={`${p.field}${p.message}`}><button type="button" onClick={() => onGo(p.step, p.field)}><span><strong>{p.label}</strong> {p.message}</span><Icon name="arrow" size={16} /></button></li>)}</ul>
        </section>
      )}
      <Section title="Token" onEdit={() => onGo(1)}>
        <dl className="facts wide">
          <Fact label="Name">{m.name || <Missing />}</Fact>
          <Fact label="Symbol">{m.symbol ? `$${m.symbol}` : <Missing />}</Fact>
          {target.kind === 'existing' ? <Fact label="Mint"><span className="mono">{target.mint || <Missing />}</span></Fact> : (
            <>
              <Fact label="Image">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local file that never reaches the server */}
                {image ? <span className="review-image"><img src={image.url} alt="Token image" /><span className="numeric">{image.image.width} × {image.image.height}, {Math.max(1, Math.round(image.image.blob.size / 1024))} KB</span></span> : 'None'}
              </Fact>
              <Fact label="Description">{description ? <span className="plain">{description}</span> : 'None'}</Fact>
              <Fact label="Links">{listed.length ? listed.map(([label, url]) => <span className="line" key={label}>{url}</span>) : 'None'}</Fact>
            </>
          )}
        </dl>
      </Section>
      <Section title="Agent" onEdit={() => onGo(2)}>
        <dl className="facts wide">
          <Fact label="Role">{m.role || <Missing />}</Fact>
          <Fact label="Instructions">{m.instructions ? <span className="plain">{m.instructions}</span> : <Missing />}</Fact>
          <Fact label="Welcome prompts">{m.starterPrompts.length ? m.starterPrompts.map((p, i) => <span className="line" key={i}>{p}</span>) : <Missing />}</Fact>
          <Fact label="Abilities">{m.capabilities.length ? m.capabilities.map((c) => <span className="line" key={c}>{CAN[c]}</span>) : <Missing />}</Fact>
          <Fact label="Model">{profile.label}, {profile.family}</Fact>
        </dl>
      </Section>
      <Section title={m.knowledge.length === 1 ? 'One public note' : `${m.knowledge.length || 'No'} public notes`} onEdit={() => onGo(2)}>
        {m.knowledge.length
          ? <ul className="review-notes">{m.knowledge.map((n) => <li key={n.id}><h3>{n.title || 'Untitled note'}</h3><p className="plain">{n.body || <Missing />}</p></li>)}</ul>
          : <p>{m.name || 'The agent'} has nothing to answer from. Visitors would see that its notes don’t cover their question.</p>}
      </Section>
      {m.answers && (
        <Section title={m.answers.length === 1 ? 'One answer of your own' : `${m.answers.length} answers of your own`} onEdit={() => onGo(2)}>
          <ul className="review-notes">{m.answers.map((a) => <li key={a.id}><h3>{a.question || <Missing />}</h3><p className="plain">{a.answer || <Missing />}</p>{a.also.length > 0 && <p className="field-hint">Also asked as: {a.also.join(' / ')}</p>}</li>)}</ul>
        </Section>
      )}
      <Section title="Ownership">
        <p>{target.kind === 'new'
          ? 'The wallet that creates the token becomes its creator. Only that wallet can publish or change this agent.'
          : 'Only the original creator who signed this token’s creation can publish. Holding the token gives no rights over the agent.'}</p>
        <p>Each published version is signed and stays public. A later edit adds a new version and does not erase the old one.</p>
      </Section>
      <Section title="Permissions">
        <p>{m.name || 'The agent'} runs in each visitor’s browser. It cannot browse, post, hold keys or ask a wallet for anything. You cannot see what visitors ask.</p>
      </Section>
      <Section title="Charges">
        <p>Testing and exporting are free. {target.kind === 'new'
          ? 'Creating a token costs a Solana network fee, account deposits and any charge from Pump, paid by the creator’s wallet. Each amount is listed before you sign.'
          : 'Attaching an agent to a token that exists needs a signed message, not a transaction.'}</p>
      </Section>
    </>
  );
}

function Section({ title, onEdit, children }: { title: string; onEdit?: () => void; children: ReactNode }) {
  return (
    <section className="review-section">
      <div className="review-top"><h2>{title}</h2>{onEdit && <button type="button" className="add" onClick={onEdit}>Edit<span className="visually-hidden"> {title}</span></button>}</div>
      {children}
    </section>
  );
}
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}
const Missing = () => <span className="missing">Missing</span>;

/** The panel that says what publishing would do, and offers what works today. */
export function ReviewPanel({ draft, seed, manifest, problems, onGo, onLaunched }: { draft: Draft; seed: string; manifest: Manifest; problems: Problem[]; onGo: Go; onLaunched: (mint: string) => void }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [published, setPublished] = useState<string | null>(null);
  const digest = useDigest(manifest);
  const image = useDraftImage(draft.target.kind === 'new' ? draft.imageId : null);
  const bytes = manifestBytes(manifest);
  useEffect(() => {
    let live = true;
    void fetch('/api/config').then((r) => (r.ok ? (r.json() as Promise<PublicConfig>) : OFF)).catch(() => OFF).then((c) => live && setConfig(c));
    return () => { live = false; };
  }, []);
  const open = config?.publish === true;
  // Said before a wallet is asked for anything.
  const waits = open && !config.launch && draft.target.kind === 'new';
  const ready = open && !waits && problems.length === 0;
  const { Part: PublishPanel, failed, retry } = usePublishPanel(ready);
  return (
    <section className="panel review-panel" aria-label="Publish">
      <header className="panel-head">
        <Avatar seed={seed} size={52} />
        <div className="panel-id"><h2>{manifest.name || 'Your agent'}</h2><p>{manifest.symbol ? <>${manifest.symbol}<span aria-hidden="true">  ·  </span></> : ''}{published === canonicalize(manifest) ? 'Published' : 'Draft'}</p></div>
      </header>
      <dl className="facts">
        <div><dt>Network</dt><dd>{NETWORK_NAMES[draft.network]}</dd></div>
        <div><dt>Size</dt><dd className="numeric">{bytes.toLocaleString('en-US')} of {LIMITS.bytes.toLocaleString('en-US')} bytes</dd></div>
        <div><dt>Visitors download</dt><dd className="numeric">{formatBytes(resolveProfile(manifest.runtimeProfile).profile.bytes.total)} once, or {formatBytes(PROCESSOR_MODEL.bytes.total)} without a graphics chip</dd></div>
        <div className="stacked"><dt>SHA-256 of this draft</dt><dd className="mono digest">{digest ?? 'Calculating'}</dd></div>
      </dl>
      <p className="field-hint">Publishing adds the mint, creator and version, so the published digest will differ. The agent’s mark is then drawn from the mint.</p>
      <div className="publish">
        {ready ? (
          PublishPanel ? <PublishPanel draft={draft} manifest={manifest} image={image?.image ?? null} onLaunched={onLaunched} onPublished={() => setPublished(canonicalize(manifest))} />
            : failed ? <><p className="field-hint" role="alert">The wallet step couldn’t load. Check your connection. Your draft is safe.</p><button type="button" className="btn" onClick={retry}>Try again</button></>
              : <p className="field-hint">Loading the wallet step.</p>
        ) : (
          <>
            <p id="publish-reason" className="publish-reason">
              {waits ? <><strong>Creating a new token isn’t open yet.</strong> If your token already exists, choose Existing mint in the Token step. The draft stays on this device.</> : open ? <><strong>This draft is not finished.</strong> Finish the items on this page, then publish.</> : <><strong>Publishing isn’t open yet.</strong> Nothing here has left this device.</>}
            </p>
            <div className="publish-actions">
              <ExportButton draft={draft} image={image?.image.blob ?? null} />
              {waits ? <button type="button" className="btn" onClick={() => onGo(1)}>Go to Token</button> : <button type="button" className="btn" disabled aria-describedby="publish-reason">Publish</button>}
            </div>
          </>
        )}
        {ready && <ExportButton draft={draft} image={image?.image.blob ?? null} quiet />}
        <button type="button" className="btn btn-quiet keep" onClick={() => onGo(2)}><Icon name="arrow-left" size={16} />Keep editing</button>
      </div>
    </section>
  );
}

function ExportButton({ draft, image, quiet = false }: { draft: Draft; image: Blob | null; quiet?: boolean }) {
  const { notify } = useRuntime();
  const run = async () => {
    const data = image ? await blobToDataUrl(image).catch(() => null) : null;
    const url = URL.createObjectURL(new Blob([JSON.stringify(exportDraft(draft, data), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = exportName(draft);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    notify(image && !data ? 'Draft exported without its image' : 'Draft exported');
  };
  return <button type="button" className={quiet ? 'btn' : 'btn btn-primary'} onClick={() => void run()}><Icon name="download" size={16} />Export draft (JSON)</button>;
}
