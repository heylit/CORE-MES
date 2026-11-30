import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eskiDamgaliGocler } from './sinir-denetimi.ts';

// Göç damgası birleşme anında verilir (3994 a). Yazar göçü yazdığı anın UTC damgasıyla yazar; yazım sürerken ana dala
// başka göç girerse damga eski kalır. Eskiden damgayı yazım başında Kayıt verirdi ve takılan bir iş arkasındakileri
// bekletirdi. Birleştirici yamayı uyguladıktan sonra bu aracı koşar: daldaki yeni göçler ana dalın son göçünden önce
// sıralanıyorsa hepsi şimdiki UTC damgasıyla, birer saniye arayla ve kendi sıraları korunarak yeniden adlandırılır
// (sinir-denetimi.ts eskiDamgaliGocler; CI'daki göç damgası denetimiyle aynı kural). Dalda değişen dosyalarda geçen eski ad
// da yeni adla değişir (göçü adıyla anan test). Değişiklik ayrı commit'tir: bakışların onayladığı commit olduğu gibi kalır.

export interface Yeniden { eski: string; yeni: string }

export function damgaPlani(dalGocleri: readonly string[], tabandakiGocler: readonly string[], an: Date): Yeniden[] {
  return eskiDamgaliGocler(dalGocleri.map((ad) => ({ yol: `sunucu/gocler/${ad}`, yeni: true })), tabandakiGocler, an)
    .map((i) => ({ eski: i.dosya, yeni: i.onerilen }));
}

// Eski göç adı uzantılı ve uzantısız geçebilir (`20261129..._x.sql`, `20261129..._x`); ikisi de değişir. Ad sonu sınırla
// eşlenir: aynı damgalı `A_x` değişirken `A_x_y` bozulmaz.
export function adlariDegistir(metin: string, plan: readonly Yeniden[]): string {
  let sonuc = metin;
  for (const p of plan) {
    const eski = p.eski.replace(/\.sql$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    sonuc = sonuc.replace(new RegExp(`(?<![\\w-])${eski}(?![\\w-])`, 'g'), p.yeni.replace(/\.sql$/, ''));
  }
  return sonuc;
}

const GOC = /^sunucu\/gocler\/([^/]+\.sql)$/;

function git(kok: string, ...a: string[]): string[] {
  return execFileSync('git', ['-c', 'core.quotePath=false', ...a], { cwd: kok, encoding: 'utf8' }).split('\n').filter((s) => s !== '');
}

export interface DamgalamaSonucu { plan: Yeniden[]; degisenDosyalar: string[] }

export function damgala(kok: string, taban: string, an: Date, dene: boolean): DamgalamaSonucu {
  const [ayrilma] = git(kok, 'merge-base', 'HEAD', taban);
  if (!ayrilma) throw new Error(`Taban dal bulunamadı ya da ortak ata yok: ${taban}`);
  const eklenen = git(kok, 'diff', '--name-status', '--no-renames', '--diff-filter=A', ayrilma, 'HEAD')
    .map((s) => GOC.exec(s.split('\t')[1] ?? '')?.[1]).filter((ad): ad is string => ad !== undefined);
  const tabandaki = git(kok, 'ls-tree', '--name-only', taban, 'sunucu/gocler/').map((y) => GOC.exec(y)?.[1]).filter((ad): ad is string => ad !== undefined);
  const plan = damgaPlani(eklenen, tabandaki, an);
  if (plan.length === 0 || dene) return { plan, degisenDosyalar: [] };
  if (git(kok, 'status', '--porcelain', '--untracked-files=no').length > 0) throw new Error('Çalışma ağacı temiz değil; önce commit edin.');

  for (const p of plan) git(kok, 'mv', `sunucu/gocler/${p.eski}`, `sunucu/gocler/${p.yeni}`);
  const degisenDosyalar: string[] = [];
  for (const yol of git(kok, 'diff', '--name-only', '--no-renames', ayrilma, 'HEAD')) {
    const gercek = plan.reduce((y, p) => y.replace(p.eski, p.yeni), yol);
    const tam = join(kok, gercek);
    if (!existsSync(tam)) continue;
    const metin = readFileSync(tam, 'utf8');
    const yeni = adlariDegistir(metin, plan);
    if (yeni !== metin) {
      writeFileSync(tam, yeni);
      git(kok, 'add', '--', gercek);
      degisenDosyalar.push(gercek);
    }
  }
  const mesaj = ['Restamp migrations at merge time (3994)', '', ...plan.map((p) => `${p.eski} -> ${p.yeni}`)].join('\n');
  git(kok, 'commit', '-q', '-m', mesaj);
  return { plan, degisenDosyalar };
}

const KULLANIM = 'Kullanım: node araclar/goc-damgala.ts [--taban <dal>] [--dene]  (varsayılan taban origin/main)';

export function argumanlar(a: readonly string[]): { taban: string; dene: boolean } {
  const i = a.indexOf('--taban');
  const taban = i >= 0 ? a[i + 1] : 'origin/main';
  const kalan = a.filter((x, j) => x !== '--dene' && (i < 0 || (j !== i && j !== i + 1)));
  if (!taban || taban.startsWith('--') || kalan.length > 0) throw new Error(KULLANIM);
  return { taban, dene: a.includes('--dene') };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { taban, dene } = argumanlar(process.argv.slice(2));
    const kok = fileURLToPath(new URL('../', import.meta.url));
    const { plan, degisenDosyalar } = damgala(kok, taban, new Date(), dene);
    if (plan.length === 0) console.log(`Göç damgası güncel (taban ${taban}): yeniden damgalanacak göç yok.`);
    for (const p of plan) console.log(`${dene ? 'yeniden damgalanır' : 'yeniden damgalandı'}: ${p.eski} -> ${p.yeni}`);
    for (const d of degisenDosyalar) console.log(`eski ad değişti: ${d}`);
  } catch (hata) {
    console.error(hata instanceof Error ? hata.message : String(hata));
    process.exitCode = 1;
  }
}
