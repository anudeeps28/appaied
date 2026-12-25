import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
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

/** The Claude Code extension for VS Code and editors built on it brings its own full copy, signed in with the same account. */
export function inEditors(home: string, program = process.platform === 'win32' ? 'claude.exe' : 'claude'): string[] {
  return ['.vscode', '.vscode-insiders', '.cursor', '.windsurf'].flatMap(editor => {
    const folder = join(home, editor, 'extensions');
    if (!existsSync(folder)) return [];
    return readdirSync(folder).filter(name => name.startsWith('anthropic.claude-code-'))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true })) // Newest first: old versions can stay behind.
      .map(name => join(folder, name, 'resources', 'native-binary', program));
  });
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
  const all = [...knownPlaces(), ...await onPath(), ...inEditors(homedir())];
  return [...new Set(all)].filter(path => !isDesktopApp(path) && existsSync(path));
}
