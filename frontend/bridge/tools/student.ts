/** What every student tool gets on top of `ToolContext`: the key ring and the gate that answers why a requested scope is not in effect. */
import type { KeyRing } from '../keys';
import { studentScopeBlocked, type ToolContext } from './common';

export interface StudentContext extends ToolContext {
  keys: KeyRing;
  /** Scopes the token was created with (`whoami.scopes`); a tool is registered for these, and answers the reason while one is not in effect. */
  requested: ReadonlySet<string>;
}

/** Throws the reason when *scope* is requested but not in effect. */
export function requireStudentScope(ctx: Pick<StudentContext, 'scopes' | 'storageMode'>, scope: string): void {
  const reason = studentScopeBlocked(ctx, scope);
  if (reason) throw new Error(reason);
}

export const LOCAL_ONLY = 'Student data: use only with a local or self-hosted model.';
