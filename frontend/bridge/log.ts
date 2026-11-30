/** The bridge's one logger: stderr only, since stdout belongs to the MCP protocol. */
export const log = (msg: string): void => {
  process.stderr.write(`[examance-mcp] ${msg}\n`);
};
