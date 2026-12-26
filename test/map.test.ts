import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const MAY_USE = JSON.parse(readFileSync('modules.json', 'utf8')) as Record<string, string[]>;

/** module → what it may depend on and its way in, read from the table in CONTEXT.md. */
const rows = readFileSync('CONTEXT.md', 'utf8').split('\n').map(line => line.split('|').map(c => c.trim())).filter(c => c.length === 6 && c[4]!.startsWith('`src/'));

it('the map in CONTEXT.md and the module check say the same', () => {
  const map = Object.fromEntries(rows.map(([, name, , uses]) => [name!, uses!.split(', ').filter(u => u !== 'shared' && u !== '—').sort()]));
  expect(map).toEqual(Object.fromEntries(Object.entries(MAY_USE).map(([name, uses]) => [name, [...uses].sort()])));
});

it('every folder in src is in the map, with its way in and its README', () => {
  const folders = readdirSync('src', { withFileTypes: true }).filter(f => f.isDirectory()).map(f => f.name).sort();
  expect(rows.map(r => r[1]).sort()).toEqual(folders);
  for (const [, name, , , way] of rows) {
    expect(existsSync(way!.replaceAll('`', '')), way).toBe(true);
    expect(readFileSync(`src/${name}/README.md`, 'utf8')).toContain('## Interface');
  }
});
