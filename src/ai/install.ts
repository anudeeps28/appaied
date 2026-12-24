import { join } from 'node:path';

/**
 * Anthropic's own installer, as its setup page gives it (https://code.claude.com/docs/en/setup).
 * It also updates and repairs, checks what it downloads, and needs no administrator. Runs only when the person clicks.
 */
export function installCommand(): [string, string[]] {
  if (process.platform !== 'win32') {
    // Downloaded whole before it runs, so a dropped connection can't leave half a script running.
    return ['/bin/bash', ['-c', 'set -e; script="$(mktemp)"; curl -fsSL https://claude.ai/install.sh -o "$script"; bash "$script"']];
  }
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return [powershell, ['-NoProfile', '-NonInteractive', '-Command', 'irm https://claude.ai/install.ps1 | iex']];
}
