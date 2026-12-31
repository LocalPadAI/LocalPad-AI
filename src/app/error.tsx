'use client';

import Link from 'next/link';

export default function PageError({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="page">
      <section className="message-page" role="alert">
        <h1>This page stopped working.</h1>
        <p>Your drafts and saved chats are still in this browser. Try the page again, or go back home.</p>
        <div className="run-actions"><button type="button" className="btn btn-primary" onClick={reset}>Try again</button><Link href="/" className="btn btn-quiet">Go home</Link></div>
      </section>
    </main>
  );
}
