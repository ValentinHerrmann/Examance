/** Examance MCP connector (issue #361, docs/dev/agent_bridge.md): a stdio MCP server on the teacher's machine that works with their account through an agent token. Logs go to stderr; stdout belongs to the protocol. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { setAllSubjectPackages, storedEntries, type LatexPackageEntry } from '#lib/latex/packages';
import { Api, ApiError } from './api';
import { pruneOtherVersions } from './cache';
import { ConfigError, readConfig } from './config';
import { LocalEngine } from './engine';
import { sweepStaleTempDirs } from './files';
import { serverInstructions } from './instructions';
import { log } from './log';
import { exerciseGuide, gradingGuide } from './guide';
import { registerCompileTools } from './tools/compile';
import { registerExamTools } from './tools/exams';
import { registerExamSharingTools } from './tools/examSharing';
import { registerExerciseTools } from './tools/exercises';
import { registerLibraryTools } from './tools/library';
import { registerResourceTools } from './tools/resources';
import { registerResultTools } from './tools/results';
import { registerRubricTools } from './tools/rubrics';
import { registerScanTools } from './tools/scans';
import { registerScoreTools } from './tools/scores';
import { registerAnnotationTools } from './tools/annotations';
import { registerStudentTools } from './tools/students';
import { registerGradebookTools } from './tools/gradebook';
import { registerParticipationTools } from './tools/participation';
import { registerSeatingTools } from './tools/seating';
import { KeyRing } from './keys';
import { UpdateWatch } from './updates';
import { registerStatusTool } from './tools/status';
import type { ToolContext } from './tools/common';
import { DEFAULT_RETENTION_WINDOW } from '#lib/exam/retention';
import { errorText } from '#lib/utils/errorText';
import { isNewerCore, majorOf } from '#lib/utils/version';

interface Whoami {
  email: string;
  token_name: string;
  scopes: string[];
  effective_scopes: string[];
  storage_mode: string | null;
  expires_at: string;
  server_version: string;
  min_bridge_version: string;
  latex_packages: { entries: unknown; all_subject_packages: boolean | null } | null;
  /** Absent on servers before #466. */
  retention_min_days?: number;
  retention_max_days?: number;
}

async function main(): Promise<void> {
  const config = readConfig(process.env, process.argv.slice(2), __BRIDGE_VERSION__);
  const api = new Api(config);
  const me = await api.get<Whoami>('/agent/whoami');
  const serverMajor = majorOf(me.server_version);
  if (config.version !== '0.0.0' && serverMajor !== null && serverMajor > 0 && majorOf(config.version) !== serverMajor) {
    throw new ConfigError(`This connector (${config.version}) does not fit Examance ${me.server_version}. Download the current one in Settings → AI agents (MCP).`);
  }
  // Under the launcher this connector is the instance's own build; only a stand-alone copy can fall behind.
  const outdated = !globalThis.__EXAMANCE_LAUNCHER__ && config.version !== '0.0.0' && isNewerCore(me.server_version, config.version);
  const startNotice = outdated ? `Note: this Examance connector (${config.version}) is older than the server (${me.server_version}); download the current one in Settings.` : '';
  if (startNotice) log(startNotice);
  const updates = new UpdateWatch(config);
  const notice = () => [startNotice, updates.notice()].filter(Boolean).join('\n');
  void pruneOtherVersions(config.cacheDir);
  void sweepStaleTempDirs();

  const packages: LatexPackageEntry[] = storedEntries(me.latex_packages?.entries ?? []);
  setAllSubjectPackages(me.latex_packages?.all_subject_packages === true);
  const scopes = new Set(me.effective_scopes);
  const server = new McpServer(
    { name: 'examance', version: config.version },
    { instructions: serverInstructions(me, config, startNotice) },
  );
  const retentionWindow = { minDays: me.retention_min_days ?? DEFAULT_RETENTION_WINDOW.minDays, maxDays: me.retention_max_days ?? DEFAULT_RETENTION_WINDOW.maxDays };
  const ctx: ToolContext = { server, api, config, scopes, storageMode: me.storage_mode, retentionWindow, notice };
  registerStatusTool(ctx, { updates, serverVersion: me.server_version });
  registerExerciseTools(ctx);
  registerExamTools(ctx);
  registerExamSharingTools(ctx);
  registerLibraryTools(ctx);
  registerResourceTools(ctx);
  registerRubricTools(ctx);
  // Student tools only with the local flag and a key part; each answers why while its scope is not in effect (hybrid, switch off).
  if (config.allowStudentData && config.keySecret) {
    const student = { ...ctx, keys: new KeyRing(api, config, me.email), requested: new Set(me.scopes) };
    registerResultTools(student);
    registerStudentTools(student);
    registerScanTools(student);
    registerScoreTools(student);
    registerAnnotationTools(student);
    registerGradebookTools(student);
    registerSeatingTools(student);
    registerParticipationTools(student);
    if (student.requested.has('scores:write') || student.requested.has('annotations:write')) {
      server.registerResource(
        'grading-guide',
        'examance://guide/grading',
        { title: 'How to grade and mark scans in Examance', description: 'Where marks may go, how stamps give points, corrections and the check with scan_preview.', mimeType: 'text/markdown' },
        (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: gradingGuide() }] }),
      );
    }
  }
  registerCompileTools(ctx, { api, config, engine: new LocalEngine(api, config), packages: () => packages, serverAllowed: scopes.has('compile:server') });
  server.registerResource(
    'exercise-writing-guide',
    'examance://guide/exercise-writing',
    { title: 'How to write Examance exercises', description: 'LaTeX conventions, template commands and tool rules.', mimeType: 'text/markdown' },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: exerciseGuide(packages) }] }),
  );
  await server.connect(new StdioServerTransport());
  log(`connected as "${me.token_name}" with ${[...scopes].join(', ') || 'no permissions in effect'}`);
}

try {
  await main();
} catch (err: unknown) {
  if (err instanceof ConfigError || err instanceof ApiError) log(err.message);
  else log(`failed to start: ${errorText(err)}`);
  process.exit(1);
}
