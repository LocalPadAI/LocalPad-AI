'use client';

import Link from 'next/link';
import { Popover } from 'radix-ui';
import type { Agent } from '@/lib/agent';
import { useMintRead } from '@/lib/mint-read';
import { Icon } from './Icon';
import { useEngine } from './Runtime';

/** What is loaded here, and the last thing that was read from the network. */
export function DeviceBadge({ agent }: { agent: Agent }) {
  const engine = useEngine();
  const read = useMintRead(agent.manifest.mint);
  return (
    <Popover.Root>
      <Popover.Trigger className="device-badge"><Icon name="device" size={16} />{engine.kind === 'simulated' ? 'Simulated' : 'On device'}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover rise" sideOffset={8} align="end" collisionPadding={12} aria-label="Device details">
          <dl className="facts">
            <div><dt>Model</dt><dd>{engine.kind === 'simulated' ? 'None, simulated' : (engine.profile?.family ?? 'Not loaded')}</dd></div>
            <div><dt>Runs on</dt><dd>{engine.device ? [engine.device.vendor, engine.device.architecture].filter(Boolean).join(' ') || 'WebGPU' : 'Not loaded'}</dd></div>
            {engine.loadMs !== null && <div><dt>Loaded in</dt><dd className="numeric">{(engine.loadMs / 1000).toFixed(1)} s</dd></div>}
            <div><dt>Questions sent out</dt><dd>None</dd></div>
            <div><dt>Mint last read</dt><dd>{read ? new Date(read.readAt).toLocaleString() : 'Never'}</dd></div>
          </dl>
          <Link className="text-link" href="/device">Device settings</Link>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
