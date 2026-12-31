import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { ThreadField } from '@/components/ThreadField';

/** The last section: both fields of the hero, gathered into one knot that can be pulled. */
export function Closing() {
  return (
    <section className="closing" aria-labelledby="closing-title">
      <ThreadField arrangement="closing" className="closing-threads" />
      <h2 className="home-title closing-title" id="closing-title">
        <span>Your token could </span>
        <em>answer back.</em>
      </h2>
      <div className="closing-end">
        <p>Write its notes and test the answers in this browser. The draft stays on your device.</p>
        <div className="closing-actions">
          <Link href="/create" prefetch={false} className="btn btn-primary" data-knot>Create an agent<Icon name="arrow" /></Link>
          <Link href="/discover" prefetch={false} className="btn btn-quiet">Browse agents</Link>
        </div>
      </div>
    </section>
  );
}
