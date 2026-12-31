'use client';

import { AlertDialog } from 'radix-ui';
import type { ReactNode } from 'react';

/** Asks before anything is deleted. Focus returns to the button, or to `fallback` when that button is gone. */
export function Confirm({ trigger, title, children, action, onConfirm, fallback }: { trigger: ReactNode; title: string; children: ReactNode; action: string; onConfirm: () => void; fallback: string }) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="overlay fade" />
        <AlertDialog.Content
          className="sheet confirm rise"
          onCloseAutoFocus={() => requestAnimationFrame(() => { if (document.activeElement === document.body) document.getElementById(fallback)?.focus(); })}
        >
          <div className="sheet-pad">
            <AlertDialog.Title>{title}</AlertDialog.Title>
            <AlertDialog.Description asChild><div className="confirm-text">{children}</div></AlertDialog.Description>
            <div className="confirm-actions">
              <AlertDialog.Action asChild><button type="button" className="btn btn-primary" onClick={onConfirm}>{action}</button></AlertDialog.Action>
              <AlertDialog.Cancel asChild><button type="button" className="btn btn-quiet">Cancel</button></AlertDialog.Cancel>
            </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
