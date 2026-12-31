import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import type { Agent } from './agent';
import { avatarFile } from './avatar';
import { cardArt } from './card-art';

export const CARD_SIZE = { width: 1200, height: 630 };

const font = (name: string) => readFile(join(process.cwd(), 'src/fonts/card', name));
const svg = (source: string | Buffer) => `data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}`;
let fonts: Promise<[Buffer, Buffer, Buffer]> | null = null;

/** The picture a link to an agent shows in a chat or a post: its own mark, its name and what it does. */
export async function agentCard({ seed, source, job, manifest }: Agent, headers?: Record<string, string>) {
  fonts ??= Promise.all([font('Geist-400.ttf'), font('Geist-500.ttf'), font('GeistMono-400.ttf')]);
  const [regular, medium, mono] = await fonts;
  const at = { x: 262, y: 262, r: 178 };
  const file = avatarFile(seed);
  const art = svg(cardArt({ seed, ...CARD_SIZE, ...at, mark: !file }));
  const avatar = file && svg(await readFile(join(process.cwd(), 'public/brand/agents', file)));
  const long = manifest.name.length;
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', background: '#160e19', color: '#cebfc5', fontFamily: 'Geist' }}>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn by satori, which knows only img */}
        <img src={art} width={1200} height={630} style={{ position: 'absolute', left: 0, top: 0 }} />
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- the same */}
        {avatar && <img src={avatar} width={at.r * 2} height={at.r * 2} style={{ position: 'absolute', left: at.x - at.r, top: at.y - at.r }} />}
        <div style={{ position: 'absolute', left: 506, top: 84, width: 624, height: 236, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ display: 'block', lineClamp: 2, color: '#fae9ce', fontWeight: 500, fontSize: long > 22 ? 56 : long > 11 ? 76 : 116, lineHeight: 1.04, letterSpacing: '-0.05em' }}>{manifest.name}</div>
          <div style={{ display: 'flex', alignItems: 'baseline', marginTop: 18, fontSize: 30, letterSpacing: '-0.02em' }}>
            <span style={{ fontFamily: 'Geist Mono', fontSize: 25, marginRight: 18, color: '#d9afbb' }}>{`$${manifest.symbol}`}</span>
            <span style={{ display: 'block', lineClamp: 1, maxWidth: 440 }}>{source === 'example' ? job : manifest.role}</span>
          </div>
        </div>
        <div style={{ position: 'absolute', left: 64, right: 64, bottom: 46, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 25, letterSpacing: '-0.02em' }}>
          <div style={{ display: 'flex', alignItems: 'center', color: '#fae9ce', fontWeight: 500, fontSize: 32, letterSpacing: '-0.05em' }}>
            <svg width="34" height="35" viewBox="0 0 215 221" fill="#fae9ce" style={{ marginRight: 12 }}><path d="M29 115L142 1 122 79 44 166ZM130 71L200 139 214 220 160 176ZM0 189L97 156 159 176 121 206Z" /></svg>LocalPad
          </div>
          <span>{source === 'example' ? 'Example agent. Runs in your browser.' : 'Runs in your browser.'}</span>
        </div>
      </div>
    ),
    {
      ...CARD_SIZE, headers,
      fonts: [{ name: 'Geist', data: regular, weight: 400 }, { name: 'Geist', data: medium, weight: 500 }, { name: 'Geist Mono', data: mono, weight: 400 }],
    },
  );
}
