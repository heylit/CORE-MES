import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';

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

// Çıktı klasörü her çekimde silinip yeniden yazılır. Yol istek dosyasında elle yazıldığı için silmeden önce klasörün boş
// ya da yalnız bu aracın önceki çıktısı olduğu denetlenir: yanlış yazılan yol ortak klasörde başka bir işi silmesin.
export const CIKTI_OGELERI: readonly string[] = ['kaynak.json', 'prototip.diff', 'resim', 'goruntu'];

export function ciktiSilinemezNedeni(klasor: string): string | null {
  if (!existsSync(klasor)) return null;
  if (!statSync(klasor).isDirectory()) return `${klasor} bir klasör değil`;
  const yabanci = readdirSync(klasor).filter((a) => !CIKTI_OGELERI.includes(a));
  return yabanci.length === 0 ? null : `${klasor} ön izleme çıktısı değil (${yabanci.slice(0, 3).join(', ')}${yabanci.length > 3 ? ' …' : ''}); boş ya da yeni bir klasör verin`;
}
