import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIXTURES } from '@/fixtures';
import { avatarFor } from '@/lib/avatar';
import { cardArt } from '@/lib/card-art';
import { closestPage, distance } from '@/lib/closest';
import { DEFAULT_PROFILE } from '@/lib/engine/profiles';
import { spoken } from '@/lib/engine/spoken';
import { fitLines } from '@/lib/share-card';

const PAGES = ['/discover', '/create', '/how-it-works', '/technology', '/proof', '/roadmap', '/device', '/terms', '/examples/lyra', '/examples/tide'].map((href) => ({ href }));

describe('the page someone meant', () => {
  it.each([
    ['/exmaples/lyra', '/examples/lyra'], ['/lyra', '/examples/lyra'], ['/Discovery', '/discover'], ['/how_it_works/', '/how-it-works'], ['/tecnology', '/technology'], ['/rodamap', '/roadmap'],
  ])('%s is close to %s', (typed, meant) => expect(closestPage(typed, PAGES)?.href).toBe(meant));
  it.each(['/', '/wp-admin', '/a', '/pricing', `/${'x'.repeat(5000)}`])('%s is close to nothing', (typed) => expect(closestPage(typed, PAGES)).toBeNull());
  it('counts swapped neighbours as one mistake', () => expect(distance('raodmap', 'roadmap')).toBe(1));
});

describe('what a screen reader hears while a model starts', () => {
  const at = (fraction: number | null) => spoken({ phase: 'fetching', fraction, cached: false, loadedFrom: null, error: null }, DEFAULT_PROFILE, 'Lyra');
  it('says the start, three quarters of the way in between, and nothing for the rest', () => {
    const said = new Set([null, ...Array.from({ length: 1001 }, (_, i) => i / 1000)].map(at));
    expect([...said]).toEqual(['Downloading the model, 353 MB.', 'A quarter of the model is downloaded.', 'Half of the model is downloaded.', 'Three quarters of the model are downloaded.']);
  });
  it('does not change while the shaders are built', () => {
    const say = (fraction: number) => spoken({ phase: 'compiling', fraction, cached: true, loadedFrom: null, error: null }, DEFAULT_PROFILE, 'Lyra');
    expect(say(0.1)).toBe(say(0.9));
  });
  it('gives the reason when it fails', () => {
    expect(spoken({ phase: 'error', fraction: null, cached: false, loadedFrom: null, error: { code: 'network', message: 'No connection.' } as never }, DEFAULT_PROFILE, 'Lyra')).toBe('No connection.');
  });
});

describe('the pictures of the agents', () => {
  it('has artwork for each example, and a drawn mark for everyone else', () => {
    const paths = FIXTURES.map((f) => avatarFor(f.id));
    expect(paths).toEqual(['Lyra', 'Tide', 'Echo', 'Folio'].map((name) => `/brand/agents/Inset-${name}.svg`));
    for (const path of paths) expect(existsSync(`public${path}`)).toBe(true);
    for (const seed of ['So11111111111111111111111111111111111111112', '', 'Lyra', 'constructor', 'toString', '__proto__']) expect(avatarFor(seed)).toBeNull();
  });
});

describe('the card', () => {
  const art = (seed: string) => cardArt({ seed, width: 1200, height: 630, x: 262, y: 262, r: 178 });
  it('is the same every time for one seed, and different for another', () => {
    expect(art('lyra')).toBe(art('lyra'));
    expect(art('lyra')).not.toBe(art('tide'));
  });
  it('leaves the middle free for artwork, and keeps the threads', () => {
    const bare = cardArt({ seed: 'lyra', width: 1200, height: 630, x: 262, y: 262, r: 178, mark: false });
    expect(bare).not.toContain('ellipse');
    expect(art('lyra').startsWith(bare.slice(0, -'</svg>'.length))).toBe(true);
  });
  it('holds numbers only, so a seed cannot write markup into it', () => {
    const svg = art('"><script>alert(1)</script>');
    expect(svg).not.toContain('script');
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
  });
  it('breaks a long name at spaces and ends it when there is no room', () => {
    const measure = (s: string) => [...s].length;
    expect(fitLines('Harbor desk', 20, 2, measure)).toEqual(['Harbor desk']);
    expect(fitLines('Harbor desk of the island', 12, 2, measure)).toEqual(['Harbor desk', 'of the islan…'.slice(0, 11) + '…']);
    expect(fitLines('Unbreakablename', 6, 2, measure)).toEqual(['Unbrea', 'kable…']);
  });
});
