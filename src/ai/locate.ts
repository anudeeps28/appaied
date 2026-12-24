import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

function knownPlaces(): string[] {
  const home = homedir();
  if (process.platform === 'win32') {
    const npm = join(process.env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'npm');
    return [
      join(home, '.local', 'bin', 'claude.exe'),
      join(npm, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
    ];
  }
  return [
    join(home, '.local', 'bin', 'claude'), join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude', '/usr/local/bin/claude',
  ];
}

/** Finds the person's own Claude Code. Apps opened from the dock do not get the terminal's PATH. */
export async function locateClaude(): Promise<string | null> {
  const known = knownPlaces().find(existsSync);
  if (known) return known;
  try {
    const { stdout } = process.platform === 'win32'
      ? await run('where', ['claude.exe'], { timeout: 5000 })
      : await run(process.env.SHELL ?? '/bin/zsh', ['-lc', 'command -v claude'], { timeout: 5000 });
    const found = stdout.trim().split(/\r?\n/).at(-1)?.trim() ?? '';
    return found && existsSync(found) ? found : null;
  } catch {
    return null;
  }
}
