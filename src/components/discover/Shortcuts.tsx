'use client';

import { useShortcutLabel } from './data';

/** Every shortcut on the site. Each one uses a modifier or works only inside the field it belongs to. */
export function Shortcuts() {
  const mod = useShortcutLabel().startsWith('⌘') ? '⌘' : 'Ctrl';
  const groups = [
    ['Anywhere', [
      ['Search agents and pages', [mod, 'K']],
      ['Show this list', [mod, '/']],
    ]],
    ['In a chat', [
      ['Send the question', ['↵']],
      ['Start a new line', ['Shift', '↵']],
      ['Stop the answer', ['Esc']],
      ['Bring back your last question', ['↑']],
      ['Show what the runtime measures', [mod, '.']],
    ]],
  ] as const;
  return (
    <div className="keys-list">
      {groups.map(([title, rows]) => (
        <section key={title}>
          <h3>{title}</h3>
          <dl>
            {rows.map(([what, keys]) => (
              <div key={what}><dt>{what}</dt><dd>{keys.map((k) => <kbd key={k}>{k}</kbd>)}</dd></div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
