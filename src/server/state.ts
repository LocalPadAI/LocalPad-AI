import type { Db } from './db';

type ProcessState = { devSecret?: string; db?: { key: string; open: Promise<Db> }; hits?: Map<string, { start: number; count: number }> };

/** Next can load a server module more than once per process, so shared state lives on globalThis. */
export const processState: ProcessState = ((globalThis as { __localpad?: ProcessState }).__localpad ??= {});
