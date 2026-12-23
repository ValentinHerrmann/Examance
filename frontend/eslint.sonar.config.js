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

/** The same rule, reported for the whole function: `scripts/changed_lines.py` then finds it whichever line of the function changed, as SonarCloud does. */
const wholeFunctionComplexity = {
  ...complexity,
  create(context) {
    const report = (descriptor) => {
      const { start } = descriptor.loc;
      if (context.sourceCode.lines[start.line - 1].includes('NOSONAR')) return;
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
];
