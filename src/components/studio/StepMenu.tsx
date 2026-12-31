'use client';

import { DropdownMenu } from 'radix-ui';
import { Icon } from '@/components/Icon';
import type { Problem } from '@/lib/draft';

export type Step = 1 | 2 | 3;
export const STEPS: Record<Step, string> = { 1: 'Token', 2: 'Agent', 3: 'Review' };

/** Says where you are and opens the other steps. */
export function StepMenu({ step, problems, onGo }: { step: Step; problems: Problem[]; onGo: (step: Step) => void }) {
  return (
    <nav aria-label="Steps" className="step-nav">
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger className="step-marker" aria-label={`Step ${step} of 3, ${STEPS[step]}. Go to another step`}>
          <span className="numeric">0{step}</span><span>/</span><span className="numeric">03</span><span className="dot">•</span><span>{STEPS[step]}</span><Icon name="down" size={13} />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="menu rise step-list" align="start" sideOffset={4} collisionPadding={12}>
            <DropdownMenu.RadioGroup value={String(step)} onValueChange={(v) => onGo(Number(v) as Step)}>
              {([1, 2, 3] as const).map((s) => {
                const left = problems.filter((p) => p.step === s).length;
                return (
                  <DropdownMenu.RadioItem key={s} value={String(s)}>
                    <span className="numeric step-number">{s}</span>{STEPS[s]}
                    <span className="step-left">{left > 0 ? `${left} to finish` : ''}</span>
                    <DropdownMenu.ItemIndicator><Icon name="check" size={16} /></DropdownMenu.ItemIndicator>
                  </DropdownMenu.RadioItem>
                );
              })}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </nav>
  );
}
