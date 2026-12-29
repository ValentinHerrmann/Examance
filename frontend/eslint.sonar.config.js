import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Linter } from 'eslint';
import sonarjs from 'eslint-plugin-sonarjs';
import base from './eslint.config.js';

const complexity = sonarjs.rules['cognitive-complexity'];
const isFunction = (node) => /Function/.test(node?.type ?? '');

/** The function whose name or arrow a report points at. */
function functionAt(sourceCode, start) {
  let node = sourceCode.getNodeByRangeIndex(sourceCode.getIndexFromLoc(start));
  // A method's name sits beside its function, not inside it.
  while (node && !isFunction(node) && !isFunction(node.value)) node = node.parent;
  return isFunction(node?.value) ? node.value : node;
}

/** What names the reported function: its own name, or the line of a nameless one. */
function labelAt(sourceCode, start) {
  const token = sourceCode.getTokenByRangeStart(sourceCode.getIndexFromLoc(start));
  return token?.type === 'Identifier' ? token.value : sourceCode.lines[start.line - 1].trim();
}

/** The functions that were too complex in the base (`SONAR_BASE_DIR`, filled by `scripts/sonar-check.sh`): SonarCloud does not count them as new. */
function complexBefore(context) {
  const filename = relative(import.meta.dirname, context.filename);
  const old = join(process.env.SONAR_BASE_DIR ?? '', 'frontend', filename);
  if (!process.env.SONAR_BASE_DIR || !existsSync(old)) return new Set();
  const linter = new Linter();
  const { parser, parserOptions } = context.languageOptions;
  const { projectService: _types, ...options } = parserOptions;
  const messages = linter.verify(readFileSync(old, 'utf8'), [{ files: ['**/*.{ts,svelte}'], languageOptions: { parser, parserOptions: options }, plugins: { sonarjs }, rules: { 'sonarjs/cognitive-complexity': 'error' } }], { filename });
  const source = linter.getSourceCode();
  return new Set(messages.filter((m) => m.ruleId === 'sonarjs/cognitive-complexity').map((m) => labelAt(source, { line: m.line, column: m.column - 1 })));
}

/** The same rule, reported for the whole function: `scripts/changed_lines.py` then finds it whichever line of the function changed, as SonarCloud does. */
const wholeFunctionComplexity = {
  ...complexity,
  create(context) {
    let before;
    const report = (descriptor) => {
      const { start } = descriptor.loc;
      if (context.sourceCode.lines[start.line - 1].includes('NOSONAR')) return;
      before ??= complexBefore(context);
      if (before.has(labelAt(context.sourceCode, start))) return;
      const end = functionAt(context.sourceCode, start)?.loc.end ?? descriptor.loc.end;
      context.report({ ...descriptor, loc: { start, end } });
    };
    return complexity.create(Object.create(context, { report: { value: report } }));
  },
};

// Local stand-in for SonarCloud (`make sonar-check`): only changed files are passed in, so old code does not drown new findings; CI keeps eslint.config.js.
export default [
  ...base,
  sonarjs.configs.recommended,
  {
    // Type-aware sonarjs rules (e.g. S2871, a bare sort) stay silent without type information.
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname, extraFileExtensions: ['.svelte'] },
    },
    plugins: { 'sonar-check': { rules: { 'cognitive-complexity': wholeFunctionComplexity } } },
    rules: {
      'sonarjs/cognitive-complexity': 'off',
      'sonar-check/cognitive-complexity': 'error',
      // typescript-eslint already reports these and honours the `_` prefix for deliberately unused names.
      'sonarjs/no-unused-vars': 'off',
    },
  },
  {
    // SonarCloud has no such rule; where the base config only warns, it stays out of this gate.
    files: ['tests/**', 'e2e/**'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
  {
    // `{@render snippet()}` is how a snippet is shown; the rule takes it for the use of a missing return value.
    files: ['**/*.svelte'],
    rules: { 'sonarjs/no-use-of-empty-return-value': 'off' },
  },
];
