/** Exit codes: 0 ok, 1 refused or invalid input, 2 usage error. */
export const EXIT = { OK: 0, FAIL: 1, USAGE: 2 } as const;

export interface Io {
  /** Writes one line (no trailing newline) to stdout. */
  out(s: string): void;
  /** Writes one line (no trailing newline) to stderr. */
  err(s: string): void;
}
