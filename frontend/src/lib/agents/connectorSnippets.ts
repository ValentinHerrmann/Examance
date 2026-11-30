/** The connector's start commands (issue #361): one builder for the Settings card and the token dialog, so the token and `--allow-student-data` always sit where the connector reads them. Pure. */

/** Where the teacher saved the downloaded connector; the one part they replace by hand. */
export const CONNECTOR_PATH_PLACEHOLDER = '/path/to/examance-mcp.mjs';

export interface ConnectorSnippetInput {
  /** The frontend origin (engine files, the connector download). */
  frontendUrl: string;
  /** The API origin; empty falls back to the frontend origin. */
  apiUrl: string;
  /** The whole token, all three parts for student data, or a placeholder. */
  token: string;
  /** Adds `--allow-student-data` after the file path (JSON: in `args`). */
  studentData: boolean;
}

/** A single quote inside single quotes: close, escaped quote, reopen. */
const ESCAPED_QUOTE = String.raw`'\''`;

const singleQuoted = (value: string) => "'" + value.replaceAll("'", ESCAPED_QUOTE) + "'";

/** POSIX shell quoting: plain words stay bare, anything else goes in single quotes. */
function shellWord(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value) ? value : singleQuoted(value);
}

export function connectorSnippets(input: ConnectorSnippetInput): { cli: string; json: string } {
  const env = { EXAMANCE_URL: input.frontendUrl, EXAMANCE_API_URL: input.apiUrl || input.frontendUrl, EXAMANCE_TOKEN: input.token };
  const args = [CONNECTOR_PATH_PLACEHOLDER, ...(input.studentData ? ['--allow-student-data'] : [])];
  const cli = [
    'claude mcp add examance',
    `-e EXAMANCE_URL=${shellWord(env.EXAMANCE_URL)}`,
    `-e EXAMANCE_API_URL=${shellWord(env.EXAMANCE_API_URL)}`,
    // Always quoted: a shell must never split or expand the token.
    `-e EXAMANCE_TOKEN=${singleQuoted(env.EXAMANCE_TOKEN)}`,
    '-- node',
    ...args.map(shellWord),
  ].join(' ');
  const json = JSON.stringify({ mcpServers: { examance: { command: 'node', args, env } } }, null, 2);
  return { cli, json };
}
