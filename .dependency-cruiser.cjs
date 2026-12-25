/**
 * The module map from CONTEXT.md, as an allow-list. Each module may import its own files, src/shared, and the
 * index.ts of the modules listed here. Everything else fails.
 */
const MAY_USE = {
  shared: [],
  ai: [],
  browser: [],
  profile: ['ai'],
  jobs: ['ai', 'browser', 'profile'],
  applications: ['ai', 'browser', 'profile'],
  ui: [],
  link: [],
  phone: ['link'],
  web: ['link', 'ui'],
};
const names = Object.keys(MAY_USE).join('|');

module.exports = {
  forbidden: [
    ...Object.entries(MAY_USE).map(([name, uses]) => ({
      name: `${name}-only-uses-its-list`,
      comment: `src/${name} may import only its own files${name === 'shared' ? '' : ', src/shared/index.ts'}${uses.map(u => `, src/${u}/index.ts`).join('')}. Import another module through its index.ts, or change the map in CONTEXT.md first.`,
      severity: 'error',
      from: { path: `^src/${name}/` },
      to: { path: '^src/', pathNot: [`^src/${name}/`, ...(name === 'shared' ? [] : ['^src/shared/index\\.ts$']), ...uses.map(u => `^src/${u}/index\\.ts$`)] },
    })),
    {
      name: 'entry-uses-the-way-in',
      comment: 'main.ts, preload.ts and ipc.ts wire modules together through each index.ts only.',
      severity: 'error',
      from: { path: '^src/[^/]+\\.ts$' },
      to: { path: '^src/[^/]+/', pathNot: '^src/[^/]+/index\\.ts$' },
    },
    {
      name: 'no-unlisted-module',
      comment: 'A new folder in src needs a row in the CONTEXT.md map and in .dependency-cruiser.cjs.',
      severity: 'error',
      from: { path: '^src/[^/]+/', pathNot: `^src/(${names})/` },
      to: {},
    },
  ],
  options: { tsConfig: { fileName: 'tsconfig.json' }, tsPreCompilationDeps: true, doNotFollow: { path: 'node_modules' } },
};
