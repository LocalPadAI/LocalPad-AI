import type { Agent } from './agent';
import { avatarFor } from './avatar';
import { cardArt } from './card-art';

export const CARD = { width: 1200, height: 1500 };
const EDGE = 84;
const LOGO = 'M29 115L142 1 122 79 44 166ZM130 71L200 139 214 220 160 176ZM0 189L97 156 159 176 121 206Z';

async function load(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

async function picture(svg: string): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    return await load(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Splits a text into lines that fit, and ends the last one with an ellipsis when there is more. */
export function fitLines(text: string, wide: number, most: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let rest = [...text.trim()];
  while (rest.length && lines.length < most) {
    let take = rest.length;
    while (take > 1 && measure(rest.slice(0, take).join('')) > wide) take--;
    if (take < rest.length) {
      const space = rest.slice(0, take + 1).lastIndexOf(' ');
      if (lines.length === most - 1) {
        while (take > 1 && measure(`${rest.slice(0, take).join('').trimEnd()}…`) > wide) take--;
        lines.push(`${rest.slice(0, take).join('').trimEnd()}…`);
        return lines;
      }
      if (space > 0) take = space;
    }
    lines.push(rest.slice(0, take).join('').trim());
    rest = [...rest.slice(take).join('').trimStart()];
  }
  return lines;
}

/** Draws the card in this tab. It holds the agent's public details and its address, and nothing about the visitor. */
export async function drawCard(canvas: HTMLCanvasElement, agent: Agent, address: string): Promise<void> {
  const { manifest } = agent;
  const style = getComputedStyle(document.documentElement);
  const sans = getComputedStyle(document.body).fontFamily;
  const mono = `${style.getPropertyValue('--font-geist-mono') || 'monospace'}, monospace`;
  const at = { x: 600, y: 520, r: 318 };
  const avatar = avatarFor(agent.seed);
  const [art, artwork] = await Promise.all([
    picture(cardArt({ seed: agent.seed, ...CARD, ...at, mark: !avatar })),
    avatar && load(avatar),
    document.fonts.load(`500 100px ${sans}`).catch(() => []),
    document.fonts.load(`400 30px ${mono}`).catch(() => []),
  ]);
  canvas.width = CARD.width;
  canvas.height = CARD.height;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('No 2D canvas');
  c.drawImage(art, 0, 0, CARD.width, CARD.height);
  if (artwork) c.drawImage(artwork, at.x - at.r, at.y - at.r, at.r * 2, at.r * 2);
  c.textBaseline = 'alphabetic';
  const write = (text: string, x: number, y: number, color: string, size: number, { family = sans, weight = 400, tight = -0.02, right = false } = {}) => {
    c.font = `${weight} ${size}px ${family}`;
    c.letterSpacing = `${(tight * size).toFixed(2)}px`;
    c.textAlign = right ? 'right' : 'left';
    c.fillStyle = color;
    c.fillText(text, x, y);
    return c.measureText(text).width;
  };
  const wide = CARD.width - EDGE * 2;

  const length = [...manifest.name].length;
  const size = length > 22 ? 84 : length > 11 ? 112 : 176;
  c.font = `500 ${size}px ${sans}`;
  c.letterSpacing = `${(-0.052 * size).toFixed(2)}px`;
  const lines = fitLines(manifest.name, wide, 2, (s) => c.measureText(s).width);
  lines.forEach((line, i) => write(line, EDGE - size * 0.045, 1224 - (lines.length - 1 - i) * size * 1.02, '#fae9ce', size, { weight: 500, tight: -0.052 }));

  const ticker = write(`$${manifest.symbol}`, EDGE, 1292, '#d9afbb', 32, { family: mono, tight: 0 });
  c.font = `400 36px ${sans}`;
  c.letterSpacing = '-0.72px';
  const [what = ''] = fitLines(agent.source === 'example' ? agent.job : manifest.role, wide - ticker - 26, 1, (s) => c.measureText(s).width);
  write(what, EDGE + ticker + 26, 1292, '#cebfc5', 36);

  c.fillStyle = 'rgba(217, 175, 187, 0.28)';
  c.fillRect(EDGE, 1344, wide, 1.5);
  c.save();
  c.translate(EDGE, 1378);
  c.scale(0.2, 0.2);
  c.fillStyle = '#fae9ce';
  c.fill(new Path2D(LOGO));
  c.restore();
  write('LocalPad', EDGE + 57, 1414, '#fae9ce', 38, { weight: 500, tight: -0.05 });
  write(manifest.mint ? 'Runs in your browser' : 'Example agent, no token', CARD.width - EDGE, 1412, '#cebfc5', 28, { right: true });
  // The whole mint, because a shortened one can be imitated.
  write(manifest.mint ?? address, CARD.width - EDGE, 1452, '#cebfc5', 23, { family: mono, tight: 0, right: true });
}

export const cardFile = (canvas: HTMLCanvasElement, agent: Agent) => new Promise<File>((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(new File([blob], `${agent.manifest.symbol.toLowerCase()}-localpad.png`, { type: 'image/png' })) : reject(new Error('No image'))), 'image/png');
});
