/**
 * The module map from CONTEXT.md, as an allow-list. Each module may import its own files, src/shared, and the
 * index.ts of the modules listed for it in modules.json. Everything else fails.
 */
const MAY_USE = require('./modules.json');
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
      name: 'screens-stay-in-the-page',
      comment: 'ui, web and link also run on a phone, where Node and Electron do not exist. Ask the app through the bridge instead.',
      severity: 'error',
      from: { path: '^src/(ui|web|link)/' },
      to: { path: '(^|/)(electron|playwright-core|web-push)(/|$)|^node:' },
    },
    {
      name: 'screens-use-no-node-parts',
      comment: 'ui, web and link also run on a phone, where Node does not exist.',
      severity: 'error',
      from: { path: '^src/(ui|web|link)/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'only-the-entry-uses-electron',
      comment: 'Modules get what they need from src/main.ts, so they can be tested without Electron.',
      severity: 'error',
      from: { path: '^src/[^/]+/' },
      to: { path: '(^|/)(electron|electron-updater)(/|$)' },
    },
    {
      name: 'only-browser-drives-chrome',
      comment: 'Pages are opened and filled in by src/browser only. Use its index.ts.',
      severity: 'error',
      from: { path: '^src/', pathNot: '^src/browser/' },
      to: { path: '(^|/)playwright-core(/|$)' },
    },
    {
      name: 'mailbox-stays-apart',
      comment: 'relay/ runs on Cloudflare and shares no code with the app.',
      severity: 'error',
      from: { path: '^relay/' },
      to: { path: '^src/' },
    },
    {
      name: 'no-unlisted-module',
      comment: 'A new folder in src needs a row in the CONTEXT.md map and in modules.json.',
      severity: 'error',
      from: { path: '^src/[^/]+/', pathNot: `^src/(${names})/` },
      to: {},
    },
  ],
  options: { tsConfig: { fileName: 'tsconfig.json' }, tsPreCompilationDeps: true, doNotFollow: { path: 'node_modules' } },
};
