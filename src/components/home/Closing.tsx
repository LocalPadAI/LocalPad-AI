import Link from 'next/link';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { FIXTURES } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';

const agents = FIXTURES.map(agentFromFixture);

/** The last section: the four example agents in a row, and an open place for the visitor's own. */
export function Closing() {
  return (
    <section className="closing" aria-labelledby="closing-title">
      <h2 className="home-title" id="closing-title">Yours is next.</h2>
      <p>Write its notes and test the answers in this browser. If you created a Pump token, you can publish its agent. Launching a new token isn’t open yet.</p>
      <ul className="closing-row">
        {agents.map((agent) => (
          <li key={agent.key}><Link href={agent.href} prefetch={false}><Avatar seed={agent.seed} size={120} /><span>{agent.manifest.name}</span></Link></li>
        ))}
        <li className="closing-yours"><Link href="/create" prefetch={false}><i aria-hidden="true"><Icon name="plus" size={20} /></i><span>Yours</span></Link></li>
      </ul>
      <div className="closing-actions">
        <Link href="/create" prefetch={false} className="btn">Create an agent<Icon name="arrow" /></Link>
        <Link href="/discover" prefetch={false} className="btn btn-quiet">Browse agents</Link>
      </div>
    </section>
  );
}
