import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { isDesktopApp } from './inspect.ts';

const exec = promisify(execFile);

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

async function onPath(): Promise<string[]> {
  try {
    const { stdout } = process.platform === 'win32'
      ? await exec('where', ['claude.exe'], { timeout: 5000, windowsHide: true })
      : await exec(process.env.SHELL ?? '/bin/zsh', ['-lc', 'command -v claude'], { timeout: 5000 });
    return stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  } catch {
    return []; // Both commands fail when there is nothing to find.
  }
}

/** Every program here that may be the person's own Claude Code, best first. Apps opened from the dock do not get the terminal's PATH. */
export async function locateClaude(): Promise<string[]> {
  const all = [...knownPlaces(), ...await onPath()];
  return [...new Set(all)].filter(path => !isDesktopApp(path) && existsSync(path));
}
