import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <p>LocalPad agents run in your browser. The project notes are public. Your questions stay on your device.</p>
      <nav aria-label="More">
        <Link href="/discover">Discover</Link>
        <Link href="/how-it-works">How it works</Link>
        <Link href="/create">Create agent</Link>
        <Link href="/device">Device settings</Link>
      </nav>
    </footer>
  );
}
