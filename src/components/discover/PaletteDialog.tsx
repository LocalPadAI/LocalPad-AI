'use client';

import { Command } from 'cmdk';
import { useRouter } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Agent } from '@/lib/agent';
import { shortAddress } from '@/lib/solana/base58';
import { engineHost } from '@/lib/engine/host';
import { LINKS } from '@/lib/links';
import { pageActions } from '@/lib/page-actions';
import type { PaletteView } from '../CommandPalette';
import { Icon, type IconName } from '../Icon';
import { Avatar } from '../Avatar';
import { useEngine, useRuntime } from '../Runtime';
import { usePublished, useShortcutLabel, useStored } from './data';
import { draftHref, EXAMPLES, matches, queryKind } from './search';
import { Shortcuts } from './Shortcuts';

const PAGES: readonly { href: string; label: string; icon: IconName; words: string }[] = [
  { href: '/discover', label: 'Discover agents', icon: 'search', words: 'browse find index saved recent' },
  { href: '/create', label: 'Create agent', icon: 'plus', words: 'new draft studio launch token' },
  { href: '/how-it-works', label: 'How it works', icon: 'note', words: 'help privacy download network guide' },
  { href: '/technology', label: 'Technology', icon: 'source', words: 'webllm webgpu qwen solana model stack' },
  { href: '/proof', label: 'Proof', icon: 'check', words: 'network test requests checks evidence' },
  { href: '/roadmap', label: 'Roadmap', icon: 'flag', words: 'next later plans' },
  { href: '/device', label: 'Device settings', icon: 'device', words: 'webgpu browser compatibility storage model remove erase data' },
];

export function PaletteDialog({ view, onView, open, onOpenChange, opener }: { view: PaletteView; onView: (view: PaletteView) => void; open: boolean; onOpenChange: (open: boolean) => void; opener: RefObject<HTMLElement | null> }) {
  // The chosen action waits until focus is back, so the run sheet returns focus to the right place.
  const next = useRef<(() => void) | null>(null);
  const choose = (action: () => void) => { next.current = action; onOpenChange(false); };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay palette-overlay fade" />
        <Dialog.Content
          className="palette" data-palette="" aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus();
            const action = next.current;
            next.current = null;
            action?.();
          }}
        >
          {view === 'keys' ? (
            <>
              <div className="keys-head"><Dialog.Title>Keyboard shortcuts</Dialog.Title><Dialog.Close className="palette-close" aria-label="Close"><kbd>Esc</kbd><Icon name="close" size={20} /></Dialog.Close></div>
              <Shortcuts />
            </>
          ) : (
            <>
              <Dialog.Title className="visually-hidden">Find an agent or a page</Dialog.Title>
              <Menu choose={choose} onKeys={() => onView('keys')} />
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Menu({ choose, onKeys }: { choose: (action: () => void) => void; onKeys: () => void }) {
  const router = useRouter();
  const { openRun, notify } = useRuntime();
  const engine = useEngine();
  const [here] = useState(pageActions);
  const pageKey = useShortcutLabel().replace(/K$/, '↵');
  const [text, setText] = useState('');
  const [asked, setAsked] = useState('');
  const [picked, setPicked] = useState('');
  const [moved, setMoved] = useState(false);
  const q = text.trim();
  const kind = queryKind(q);

  useEffect(() => {
    const t = setTimeout(() => setAsked(q), 180);
    return () => clearTimeout(t);
  }, [q]);
  const searching = q.length > 1;
  const published = usePublished(asked, asked.length > 1);
  const recents = useStored('recents');
  const saved = useStored('saved');

  // Each agent appears once, under the first list that has it.
  const used = new Set<string>();
  const take = (agents: readonly (Agent | null)[], limit = 50) =>
    agents.filter((a): a is Agent => Boolean(a && matches(a, q) && !used.has(a.key) && used.size < 200)).slice(0, limit).map((a) => { used.add(a.key); return a; });
  const groups = [
    { title: 'Recently opened', agents: take(recents.items.map((i) => i.agent), q ? 50 : 4) },
    { title: 'Saved', agents: take(saved.items.map((i) => i.agent), q ? 50 : 6) },
    { title: 'Examples', agents: take(EXAMPLES) },
    { title: 'Published', agents: searching && asked === q ? take(published.agents) : [] },
  ].filter((g) => g.agents.length);
  const listed = groups.flatMap((g) => g.agents);
  const waiting = searching && (asked !== q || published.status === 'loading');
  const words = q.toLowerCase();
  const pages = PAGES.filter((p) => !q || `${p.label} ${p.words}`.toLowerCase().includes(words));
  const unload = () => void engineHost().unload().then(() => notify('Model unloaded from memory'));
  const tools = [
    ...(engine.phase === 'ready' ? [{ id: 'unload', label: 'Unload the model from memory', icon: 'device' as IconName, words: 'free stop engine', run: () => choose(unload) }] : []),
    { id: 'keys', label: 'Keyboard shortcuts', icon: 'more' as IconName, words: 'keys help', run: onKeys },
    ...(LINKS.x ? [{ id: 'x', label: 'LocalPad on X', icon: 'arrow-out' as IconName, words: 'twitter follow news', run: () => choose(() => void window.open(LINKS.x!, '_blank', 'noopener')) }] : []),
    ...(LINKS.telegram ? [{ id: 'telegram', label: 'LocalPad on Telegram', icon: 'arrow-out' as IconName, words: 'chat group community', run: () => choose(() => void window.open(LINKS.telegram!, '_blank', 'noopener')) }] : []),
    ...(LINKS.github ? [{ id: 'github', label: 'Source code on GitHub', icon: 'arrow-out' as IconName, words: 'repository open', run: () => choose(() => void window.open(LINKS.github!, '_blank', 'noopener')) }] : []),
  ].filter((t) => !q || `${t.label} ${t.words}`.toLowerCase().includes(words));
  const actions = here.filter((a) => !q || a.label.toLowerCase().includes(words));
  const nothing = !listed.length && !pages.length && !tools.length && !actions.length;

  const go = (href: string) => choose(() => router.push(href));
  const run = (agent: Agent) => choose(() => openRun(agent));
  const draft = nothing && !waiting && kind === 'mint' && published.status === 'ready';
  // Lists arrive at different times. Until someone moves, the first row stays selected.
  const first = listed[0] ? `agent:${listed[0].key}` : actions[0] ? `do:${actions[0].id}` : pages[0] ? `go:${pages[0].href}` : tools[0] ? `do:${tools[0].id}` : draft ? 'draft' : '';
  const value = moved ? picked : first;
  const move = () => { if (!moved) { setPicked(first); setMoved(true); } };
  const active = listed.find((a) => `agent:${a.key}` === value);

  return (
    <Command
      label="Find an agent or a page" shouldFilter={false} vimBindings={false} loop value={value} onValueChange={setPicked} onPointerMoveCapture={move}
      onKeyDown={(e) => {
        if (/^(Arrow(Up|Down)|Home|End)$/.test(e.key)) move();
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && active) { e.preventDefault(); go(active.href); }
      }}
    >
      <div className="palette-field">
        <Icon name="search" size={20} />
        <Command.Input value={text} onValueChange={(next) => { setText(next); setMoved(false); }} placeholder="Agent, mint or page" maxLength={100} />
        <Dialog.Close className="palette-close" aria-label="Close"><kbd>Esc</kbd><Icon name="close" size={20} /></Dialog.Close>
      </div>
      <Command.List className="palette-list" label="Results">
        {groups.map((g) => (
          <Command.Group key={g.title} heading={g.title}>
            {g.agents.map((a) => (
              <Command.Item key={a.key} value={`agent:${a.key}`} onSelect={() => run(a)}>
                <Avatar seed={a.seed} size={34} />
                <span className="palette-agent"><span className="palette-name">{a.manifest.name}</span><span className="mono">${a.manifest.symbol}</span></span>
                <span className="palette-note">{a.manifest.mint ? <span className="mono">{shortAddress(a.manifest.mint, 6)}</span> : a.job}</span>
                <span className="palette-verb"><Icon name="play" size={16} />Run</span>
              </Command.Item>
            ))}
          </Command.Group>
        ))}
        {actions.length > 0 && (
          <Command.Group heading="On this page">
            {actions.map((a) => <Tool key={a.id} {...a} onSelect={() => choose(a.run)} />)}
          </Command.Group>
        )}
        {(pages.length > 0 || (q && listed.length > 0)) && (
          <Command.Group heading="Go to">
            {q && listed.slice(0, 3).map((a) => (
              <Command.Item key={a.key} value={`page:${a.key}`} onSelect={() => go(a.href)}>
                <i className="palette-icon"><Icon name="arrow-out" size={20} /></i>
                <span className="palette-agent"><span className="palette-name">{a.manifest.name}’s page</span></span>
                {a.manifest.mint && <span className="palette-note mono">{shortAddress(a.manifest.mint, 6)}</span>}
              </Command.Item>
            ))}
            {pages.map((p) => (
              <Command.Item key={p.href} value={`go:${p.href}`} onSelect={() => go(p.href)}>
                <i className="palette-icon"><Icon name={p.icon} size={20} /></i><span className="palette-agent"><span className="palette-name">{p.label}</span></span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {tools.length > 0 && <Command.Group heading="Tools">{tools.map((t) => <Tool key={t.id} {...t} onSelect={t.run} />)}</Command.Group>}
        {draft && (
          <Command.Group>
            <Command.Item value="draft" onSelect={() => go(draftHref(q))}>
              <i className="palette-icon"><Icon name="plus" size={20} /></i><span className="palette-agent"><span className="palette-name">Start a draft for this mint</span></span>
            </Command.Item>
          </Command.Group>
        )}
      </Command.List>
      <p className="palette-status" role="status" hidden={!nothing && !(searching && published.status === 'error' && !waiting)}>
        {waiting && nothing ? 'Searching published agents'
          : nothing && kind === 'bad-address' ? 'That isn’t a Solana address. Check that all of it was copied.'
            : searching && published.status === 'error' ? 'Published agents couldn’t be searched. Check your connection.'
              : nothing && kind === 'mint' ? 'No agent is registered for this mint.'
                : nothing ? `Nothing matches “${q}”. Search looks at names, tickers and full mint addresses.` : ''}
      </p>
      <p className="palette-keys" aria-hidden="true" hidden={!first}>
        <span><kbd>↑</kbd><kbd>↓</kbd>Move</span>
        <span><kbd>↵</kbd>{active ? `Run ${active.manifest.name}` : 'Open'}</span>
        {active && <span><kbd>{pageKey}</kbd>Open page</span>}
      </p>
    </Command>
  );
}

function Tool({ id, label, icon, onSelect }: { id: string; label: string; icon: IconName; onSelect: () => void }) {
  return (
    <Command.Item value={`do:${id}`} onSelect={onSelect}>
      <i className="palette-icon"><Icon name={icon} size={20} /></i><span className="palette-agent"><span className="palette-name">{label}</span></span>
    </Command.Item>
  );
}
