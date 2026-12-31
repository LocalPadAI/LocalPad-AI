/** One icon family: 24px grid, 1.6 stroke, round joins. The two filled shapes are the play and Solana marks. */
const PATHS = {
  arrow: 'M4 12H20M13 5L20 12 13 19',
  'arrow-left': 'M20 12H4M11 5L4 12 11 19',
  'arrow-up': 'M12 20V4M5 11L12 4 19 11',
  'arrow-out': 'M7 17L17 7M9 7H17V15',
  plus: 'M5 12H19M12 5V19',
  close: 'M6 6L18 18M18 6L6 18',
  left: 'M15 5L8 12 15 19',
  right: 'M9 5L16 12 9 19',
  down: 'M5 9L12 16 19 9',
  search: 'M10.5 17A6.5 6.5 0 1 0 10.5 4A6.5 6.5 0 0 0 10.5 17ZM15.5 15.5L20 20',
  check: 'M5 12.5L10 17.5 19.5 7',
  copy: 'M9 9H19V20H9ZM5 15V4H15',
  more: 'M5.5 12H5.51M12 12H12.01M18.5 12H18.51',
  retry: 'M19 12A7 7 0 1 1 16.6 6.7M17 3V7.2H12.8',
  stop: 'M8 8H16V16H8Z',
  save: 'M7 4H17V20L12 16 7 20Z',
  trash: 'M5 7H19M9.5 7V4.5H14.5V7M7 7L8 20H16L17 7',
  device: 'M4 5H20V16H4ZM9 20H15M12 16V20',
  sliders: 'M4 8H13M17 8H20M15 6V10M4 16H7M11 16H20M9 14V18',
  source: 'M6 4V12H17M13 8L17 12 13 16',
  share: 'M12 15V4M8 8L12 4 16 8M6 12V20H18V12',
  upload: 'M12 16V5M7.5 9.5L12 5 16.5 9.5M5 19H19',
  download: 'M12 5V16M7.5 11.5L12 16 16.5 11.5M5 19H19',
  flag: 'M6 21V4M6 5H18L15.5 9.5 18 14H6',
  note: 'M6 4H15L18 7V20H6ZM9 11H15M9 15H13',
  network: 'M12 20A8 8 0 1 0 12 4A8 8 0 0 0 12 20ZM4 12H20M12 4C14.5 6.5 14.5 17.5 12 20C9.5 17.5 9.5 6.5 12 4',
} as const;
const FILLED = { play: 'M7 4.5L20 12 7 19.5Z', solana: 'M5 4H23L19 8H1ZM1 10H19L23 14H5ZM5 16H23L19 20H1Z' } as const;

export type IconName = keyof typeof PATHS | keyof typeof FILLED;

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  const filled = name in FILLED;
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={name === 'more' ? 2.6 : 1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={filled ? FILLED[name as keyof typeof FILLED] : PATHS[name as keyof typeof PATHS]} />
    </svg>
  );
}
