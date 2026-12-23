/** The server instructions of the connector: what it is, how to treat text it returns, and why student tools are missing or how to use them. */
import type { BridgeConfig } from './config';
import { TRUST_RULE } from './guide';
import { STUDENT_SCOPES } from './scopes';

/** The instructions line about student tools: why they are missing (with the exact fix, which the teacher copies from Settings), or the rules for using them. */
function studentNote(allowed: boolean, hasKey: boolean, requested: readonly string[]): string {
  const wanted = requested.some((s) => STUDENT_SCOPES.has(s));
  if (!wanted) return '';
  if (!allowed) return 'Student data tools are off because the connector was started without --allow-student-data. Fix: add --allow-student-data after the path of examance-mcp.mjs in the MCP configuration (Settings → AI agents (MCP) → "With student data" shows the command), then restart the AI client. Only with a local or self-hosted model.';
  if (!hasKey) return 'Student data tools are off because the token has only two parts (exa_….…). Fix: put in the whole token with all three parts (exa_….….…) exactly as the dialog showed it when it was created; if it is lost, create a new token in Settings → AI agents (MCP). Then restart the AI client.';
  const grading = requested.includes('scores:write') || requested.includes('annotations:write') ? ' Read the resource examance://guide/grading before grading or marking scans.' : '';
  return `Student data tools are on. Use them only with a local or self-hosted model. Point suggestions, criterion suggestions and marks are never final: the teacher confirms each exercise or student in the app.${grading}`;
}

export function serverInstructions(token: { token_name: string; expires_at: string; scopes: readonly string[] }, config: Pick<BridgeConfig, 'allowStudentData' | 'keySecret'>, startNotice: string): string {
  return [
    `Examance account connector (token "${token.token_name}", expires ${token.expires_at.slice(0, 10)}). Read the resource examance://guide/exercise-writing before writing or changing exercises; to look things up, call the list and get tools directly. Asked whether the connector is current, call connector_status.`,
    TRUST_RULE,
    startNotice,
    studentNote(config.allowStudentData, config.keySecret !== null, token.scopes),
  ]
    .filter(Boolean)
    .join('\n');
}
