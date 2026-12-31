'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Agent } from '@/lib/agent';
import { replaceUrl } from '@/lib/history';
import { shortAddress } from '@/lib/solana/base58';
import { store } from '@/lib/store/db';
import { Icon } from '../Icon';
import { Rosette } from '../Rosette';
import { useRuntime } from '../Runtime';
import { AgentRow } from './AgentRow';
import { usePublished, useShortcutLabel, useStored, type Published, type StoredItem } from './data';
import { draftHref, EXAMPLES, matches, openPalette, queryKind } from './search';

const VIEWS = [['all', 'All'], ['saved', 'Saved'], ['recent', 'Recently opened']] as const;
type View = (typeof VIEWS)[number][0];

/** The address bar holds the search, so a result can be shared and Back returns to it. */
function writeParam(name: 'q' | 'view', value: string) {
  const url = new URL(location.href);
  if (value) url.searchParams.set(name, value);
  else url.searchParams.delete(name);
  if (url.href !== location.href) replaceUrl(url);
}

export function Discover() {
  const params = useSearchParams();
  const q = params.get('q')?.trim() ?? '';
  const asked = params.get('view');
  const view: View = VIEWS.find(([id]) => id === asked)?.[0] ?? 'all';

  const [text, setText] = useState(q);
  const [sent, setSent] = useState(q);
  // A different ?q= that did not come from typing here: a link, Back, or the command palette.
  if (q !== sent) { setSent(q); setText(q); }

  const field = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const commit = (value: string) => {
    clearTimeout(timer.current);
    setSent(value.trim());
    writeParam('q', value.trim());
  };
  const type = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(value), 220);
  };
  const clear = () => { setText(''); commit(''); field.current?.focus(); };
  const showAll = () => writeParam('view', '');
  const shortcut = useShortcutLabel();

  return (
    <>
      <div className="discover-tools">
        <form className="search-field" role="search" onSubmit={(e) => { e.preventDefault(); commit(text); }}>
          <Icon name="search" size={20} />
          <input
            ref={field} type="search" value={text} onChange={(e) => type(e.target.value)} aria-label="Search by name, ticker or mint address"
            placeholder="Name, ticker or mint address" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" maxLength={100}
          />
          {text && <button type="button" className="search-clear" aria-label="Clear search" onClick={clear}><Icon name="close" size={16} /></button>}
          <button type="button" className="key-hint" aria-label="Open the command menu" onClick={openPalette}><kbd>{shortcut}</kbd></button>
        </form>
        <div className="views" role="group" aria-label="Which agents to show">
          {VIEWS.map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => writeParam('view', id === 'all' ? '' : id)}>{label}</button>)}
        </div>
      </div>
      {view === 'all' ? <AllAgents q={q} onClear={clear} /> : <StoredAgents key={view} name={view === 'saved' ? 'saved' : 'recents'} q={q} onAll={showAll} />}
    </>
  );
}

function Group({ title, note, action, children }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="index-group">
      <div className="index-head"><h2>{title}</h2>{note && <p>{note}</p>}{action}</div>
      {children}
    </section>
  );
}

function Empty({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="index-empty">
      <h2>{title}</h2>
      {children}
      {actions && <div className="index-empty-actions">{actions}</div>}
    </div>
  );
}

const found = (n: number) => (n === 1 ? '1 agent found' : `${n} agents found`);

function AllAgents({ q, onClear }: { q: string; onClear: () => void }) {
  const published = usePublished(q);
  const examples = EXAMPLES.filter((a) => matches(a, q));
  const kind = queryKind(q);
  const total = examples.length + published.agents.length;
  const none = Boolean(q) && !total;

  let body: ReactNode;
  if (none && kind === 'bad-address') {
    body = (
      <Empty title="That isn’t a Solana address" actions={<button type="button" className="btn" onClick={onClear}>Clear search</button>}>
        <p>A mint address is 32 to 44 letters and digits, and never contains 0, O, I or l. Check that all of it was copied.</p>
      </Empty>
    );
  } else if (none && published.status === 'loading') {
    body = <Looking q={q} />;
  } else if (none && published.status === 'error') {
    body = <PublishedError retry={published.retry} />;
  } else if (none && kind === 'mint') {
    body = (
      <Empty
        title="No agent is registered for this mint"
        actions={<><Link className="btn btn-primary" href={draftHref(q)}>Start a draft for it<Icon name="arrow" /></Link><button type="button" className="btn btn-quiet" onClick={onClear}>Clear search</button></>}
      >
        <p className="index-empty-mint mono">{q}</p>
        <p>The token can still exist on Solana. If you created it, you can write an agent for it and test it here before anything is public.</p>
      </Empty>
    );
  } else if (none) {
    body = (
      <Empty title={`Nothing matches “${q}”`} actions={<button type="button" className="btn" onClick={onClear}>Clear search</button>}>
        <p>Search looks at names, tickers and full mint addresses. If you have the mint, paste all of it.</p>
      </Empty>
    );
  } else {
    body = (
      <>
        {examples.length > 0 && (
          <Group title="Examples" note="Written by LocalPad so you can try things out. They have no token.">
            <ul className="index">{examples.map((a) => <AgentRow key={a.key} agent={a} place="examples" />)}</ul>
          </Group>
        )}
        <PublishedGroup q={q} published={published} />
      </>
    );
  }
  return (
    <>
      <p className="visually-hidden" role="status">{q && published.status !== 'loading' && total > 0 ? found(total) : ''}</p>
      {body}
    </>
  );
}

function Looking({ q }: { q: string }) {
  return <p className="index-wait waiting" role="status"><span>{q ? 'Searching published agents' : 'Loading published agents'}</span></p>;
}

function PublishedError({ retry }: { retry: () => void }) {
  return (
    <div className="index-line" role="alert">
      <p>The published agents didn’t load. Check your connection, then try again.</p>
      <button type="button" className="btn btn-small" onClick={retry}><Icon name="retry" size={16} />Try again</button>
    </div>
  );
}

function sharedTickers(agents: Agent[]): string[] {
  const seen = new Map<string, number>();
  for (const a of agents) seen.set(a.manifest.symbol.toUpperCase(), (seen.get(a.manifest.symbol.toUpperCase()) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([symbol]) => `$${symbol}`);
}

function PublishedGroup({ q, published }: { q: string; published: Published }) {
  const { status, agents, configured } = published;
  if (q && status === 'ready' && !agents.length) return null;
  const shared = sharedTickers(agents);
  const note = shared.length
    ? `More than one agent here uses ${shared.slice(0, 2).join(' and ')}. Compare the mint before you trust one.`
    : agents.length ? 'Each one is signed by the creator of its mint.' : undefined;
  return (
    <Group title="Published" note={note}>
      {status === 'loading' && <Looking q={q} />}
      {status === 'error' && <PublishedError retry={published.retry} />}
      {status === 'ready' && !agents.length && (
        <div className="index-line">
          <p><strong>No agents have been published yet.</strong> {configured ? 'You can write one and test it without a wallet.' : 'Publishing isn’t switched on for this site. You can still write an agent and test it.'}</p>
          <Link className="btn btn-small" href="/create"><Icon name="plus" size={16} />Create agent</Link>
        </div>
      )}
      {agents.length > 0 && <ul className="index">{agents.map((a) => <AgentRow key={a.key} agent={a} place="published" />)}</ul>}
      {published.hasMore && (
        <div className="index-more">
          <button type="button" className="btn" disabled={published.more === 'loading'} onClick={published.loadMore}>{published.more === 'loading' ? 'Loading more' : published.more === 'error' ? 'Try loading more again' : 'Load more'}</button>
          {published.more === 'error' && <p className="field-error" role="alert">The next page didn’t load.</p>}
        </div>
      )}
    </Group>
  );
}

const STORED = {
  saved: {
    title: 'Saved', empty: 'You haven’t saved an agent yet',
    hint: 'Open an agent and press the bookmark beside its name. It’s kept in this browser only, so there’s no account.',
    miss: 'Nothing you saved matches',
  },
  recents: {
    title: 'Recently opened', empty: 'You haven’t opened an agent yet',
    hint: 'An agent appears here once you run it. The last 12 are kept, in this browser only.',
    miss: 'Nothing you opened matches',
  },
} as const;

function StoredAgents({ name, q, onAll }: { name: 'saved' | 'recents'; q: string; onAll: () => void }) {
  const { status, items } = useStored(name);
  const copy = STORED[name];
  const all = <button type="button" className="btn" onClick={onAll}>{q ? 'Search all agents' : 'Show all agents'}</button>;
  if (status === 'loading') return <p className="index-wait waiting" role="status"><span>Reading this browser’s list</span></p>;
  if (status === 'blocked') {
    return <Empty title="This browser is blocking storage" actions={all}><p>LocalPad can’t keep a list here. Private windows and strict cookie settings can cause this.</p></Empty>;
  }
  if (!items.length) return <Empty title={copy.empty} actions={all}><p>{copy.hint}</p></Empty>;
  const shown = items.filter((i) => (i.agent ? matches(i.agent, q) : !q || i.key.endsWith(`:${q}`)));
  if (!shown.length) return <Empty title={`${copy.miss} “${q}”`} actions={all} />;
  return (
    <Group
      title={copy.title}
      action={name === 'recents' ? <button type="button" className="index-clear" onClick={() => void store.recents.clear()}>Clear this list</button> : undefined}
    >
      <ul className="index">
        {shown.map((i) => (i.agent ? <AgentRow key={i.key} agent={i.agent} place={name} /> : <LostRow key={i.key} item={i} removable={name === 'saved'} />))}
      </ul>
    </Group>
  );
}

/** A saved mint whose agent could not be read. It stays listed, because the list is the visitor's. */
function LostRow({ item, removable }: { item: StoredItem; removable: boolean }) {
  const { notify } = useRuntime();
  const id = item.key.split(':')[1] ?? item.key;
  return (
    <li className="index-row lost">
      <div className="index-rosette"><Rosette seed={id} size={64} /></div>
      <div className="index-text">
        <div className="index-name"><h3 className="mono" title={id}>{id.length > 20 ? shortAddress(id, 6) : id}</h3></div>
        <p className="index-job">{item.gone ? 'This agent is no longer listed.' : 'This agent didn’t load. Reload the page to try again.'}</p>
      </div>
      {removable && <button type="button" className="btn btn-small index-run" aria-label={`Remove ${id} from saved`} onClick={() => void store.saved.toggle(item.key).catch(() => notify('This browser is blocking storage, so nothing changed'))}><Icon name="trash" size={16} /><span>Remove</span></button>}
    </li>
  );
}
