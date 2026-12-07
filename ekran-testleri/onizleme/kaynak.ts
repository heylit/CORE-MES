import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// Ön izlemenin kaynağı: çalışan kopyanın commit'i ve üstündeki işlenmemiş değişiklik (prototip). Prototip dala girmez;
// diff'i ön izlemeyle birlikte saklanır, sha256'sı her görüntüye yazılır (adim.ts kaynakIsareti).

function git(depo: string, arg: readonly string[], kabulKodlari: readonly number[] = [0]): string {
  const r = spawnSync('git', arg, { cwd: depo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status === null || !kabulKodlari.includes(r.status)) throw new Error(`git ${arg.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout;
}

export interface Kaynak { main: string; diff: string; diffSha: string }

export const sha256 = (metin: string): string => createHash('sha256').update(metin, 'utf8').digest('hex');

export function kaynakBul(depo: string): Kaynak {
  const main = git(depo, ['rev-parse', 'HEAD']).trim();
  let diff = git(depo, ['diff', 'HEAD', '--binary']);
  // Yeni dosyalar da prototipin parçasıdır; .gitignore'dakiler (.env, node_modules) girmez.
  const yeni = git(depo, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter((d) => d !== '');
  for (const d of yeni) diff += git(depo, ['diff', '--no-index', '--binary', '/dev/null', d], [0, 1]);
  return { main, diff, diffSha: sha256(diff) };
}

export function commitVarMi(depo: string, sha: string): boolean {
  return spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: depo }).status === 0;
}
