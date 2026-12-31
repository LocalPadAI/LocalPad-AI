export type Rows<T> = { rows: T[]; count: number };

export interface Queryable {
  /** `count` is the number of rows returned or changed. */
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<Rows<T>>;
}

export interface Db extends Queryable {
  tx<T>(run: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
