/** One icon family: a 20px grid, drawn between 3 and 17, with one 1.5px line at both sizes and round ends. */
const LINES = {
  arrow: 'M3.5 10H16.5M11.5 5L16.5 10 11.5 15',
  'arrow-left': 'M16.5 10H3.5M8.5 5L3.5 10 8.5 15',
  'arrow-up': 'M10 16.5V3.5M5 8.5L10 3.5 15 8.5',
  'arrow-out': 'M5.5 14.5L14.5 5.5M7 5.5H14.5V13',
  plus: 'M3.5 10H16.5M10 3.5V16.5',
  close: 'M5 5L15 15M15 5L5 15',
  left: 'M12.5 4.5L7 10 12.5 15.5',
  right: 'M7.5 4.5L13 10 7.5 15.5',
  down: 'M4.5 7.5L10 13 15.5 7.5',
  search: 'M9 14.5A5.5 5.5 0 1 0 9 3.5A5.5 5.5 0 0 0 9 14.5ZM13 13L17 17',
  check: 'M3.5 10.5L8 15 16.5 5.5',
  copy: 'M8.5 7H15.5A1.5 1.5 0 0 1 17 8.5V15.5A1.5 1.5 0 0 1 15.5 17H8.5A1.5 1.5 0 0 1 7 15.5V8.5A1.5 1.5 0 0 1 8.5 7ZM4.5 13A1.5 1.5 0 0 1 3 11.5V4.5A1.5 1.5 0 0 1 4.5 3H11.5A1.5 1.5 0 0 1 13 4.5',
  retry: 'M16.5 10A6.5 6.5 0 1 1 14.6 5.4L16.5 7.3M16.5 3.3V7.3H12.5',
  save: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H13.5A1.5 1.5 0 0 1 15 4.5V17L10 13.5 5 17Z',
  trash: 'M3.5 5.5H16.5M7.5 5.5V3.5H12.5V5.5M5 5.5L5.7 15.6A1.5 1.5 0 0 0 7.2 17H12.8A1.5 1.5 0 0 0 14.3 15.6L15 5.5',
  device: 'M4.5 3.5H15.5A1.5 1.5 0 0 1 17 5V12A1.5 1.5 0 0 1 15.5 13.5H4.5A1.5 1.5 0 0 1 3 12V5A1.5 1.5 0 0 1 4.5 3.5ZM7 17H13M10 13.5V17',
  sliders: 'M3 6.5H9M13 6.5H17M3 13.5H7M11 13.5H17M11 8.5A2 2 0 1 0 11 4.5A2 2 0 0 0 11 8.5ZM9 15.5A2 2 0 1 0 9 11.5A2 2 0 0 0 9 15.5Z',
  source: 'M4 3.5V9.5A2 2 0 0 0 6 11.5H16.5M12.5 7.5L16.5 11.5 12.5 15.5',
  share: 'M10 12V3M6.5 6L10 2.5 13.5 6M6.5 9H4.5V17H15.5V9H13.5',
  upload: 'M10 13V3.5M5.5 8L10 3.5 14.5 8M3.5 16.5H16.5',
  download: 'M10 3V12.5M5.5 8L10 12.5 14.5 8M3.5 16.5H16.5',
  flag: 'M4.5 17V3.5H15.5L13 7.75 15.5 12H4.5',
  note: 'M12 3H6A1.5 1.5 0 0 0 4.5 4.5V15.5A1.5 1.5 0 0 0 6 17H14A1.5 1.5 0 0 0 15.5 15.5V6.5L12 3ZM7.5 10H12.5M7.5 13.5H12.5',
  network: 'M10 17A7 7 0 1 0 10 3A7 7 0 0 0 10 17ZM3 10H17M10 3C14 7 14 13 10 17C6 13 6 7 10 3',
} as const;
const SOLID = {
  play: 'M6 4.2A.8 .8 0 0 1 7.2 3.5L16.4 9.3A.8 .8 0 0 1 16.4 10.7L7.2 16.5A.8 .8 0 0 1 6 15.8Z',
  stop: 'M6 5H14A1 1 0 0 1 15 6V14A1 1 0 0 1 14 15H6A1 1 0 0 1 5 14V6A1 1 0 0 1 6 5Z',
  more: 'M4.5 8.6A1.4 1.4 0 1 0 4.5 11.4A1.4 1.4 0 0 0 4.5 8.6ZM10 8.6A1.4 1.4 0 1 0 10 11.4A1.4 1.4 0 0 0 10 8.6ZM15.5 8.6A1.4 1.4 0 1 0 15.5 11.4A1.4 1.4 0 0 0 15.5 8.6Z',
} as const;
/** Solana's own mark, on its 24px grid. */
const SOLANA = 'M5 4H23L19 8H1ZM1 10H19L23 14H5ZM5 16H23L19 20H1Z';

export type IconName = keyof typeof LINES | keyof typeof SOLID | 'solana';

/** 16 beside words, 20 on its own. */
export function Icon({ name, size = 20, className }: { name: IconName; size?: 16 | 20; className?: string }) {
  const line = name in LINES;
  return (
    <svg className={className} width={size} height={size} viewBox={name === 'solana' ? '0 0 24 24' : '0 0 20 20'} fill={line ? 'none' : 'currentColor'} stroke={line ? 'currentColor' : 'none'}
      strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path vectorEffect="non-scaling-stroke" d={name === 'solana' ? SOLANA : line ? LINES[name as keyof typeof LINES] : SOLID[name as keyof typeof SOLID]} />
    </svg>
  );
}
