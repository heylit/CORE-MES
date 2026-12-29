import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ISLER } from './ci-plan.ts';
import type { Is } from './ci-plan.ts';

// Sıradaki paketin testi, öndeki paket testteyken öndekinin dalına açılan istekte koşar (5102, D17). Öndeki ana dala girince sıradakinin
// hedefi ana dal olur; dosyalar ve taban o koşudakiyle birebir aynıysa ağır testler yeniden koşmaz. Eşlik iki git ağacıyla aranır:
// test seçimi yalnız bu ikisinden çıkar. Kayıt okunamazsa, uymazsa ya da bir şüphe varsa bütün testler koşar.
//   kosan <iş> <koşucu çıktısı> <liste>      parçanın gerçekten koştuğu dosyaları yazar
//   kaydet <plan klasörü> <koşan klasörü> <kayıt>   yeşil koşunun kaydını yazar; eksik varsa yazmaz
//   ara <plan klasörü> <değişen dosyalar>    dayanılacak koşu varsa `onceki=<bağlantı>` çıktısını verir

export const KAYIT_DOSYASI = 'yesil.json';
export const IS_AKISI = '.github/workflows/kontrol.yml';
// Veritabanı, Node ve Windows imajı kendiliğinden yenilenir: eski yeşil bugünkü ortamı göstermez.
export const KAYIT_OMRU_MS = 24 * 60 * 60 * 1000;

export type Listeler = Record<Is, string[][]>;
export interface Kayit { agac: string; taban: string; kosu: number; deneme: number; sayilar: Record<Is, number[]> }

export interface Aday { id: number; expired: boolean; created_at: string; workflow_run: { id: number; repository_id: number; head_repository_id: number } | null }
export interface Kosu {
  id: number; path: string; event: string; status: string; conclusion: string | null; run_attempt: number; html_url: string;
  repository: { id: number }; head_repository: { id: number } | null; head_commit: { tree_id: string } | null;
}
export interface Kaynak { adaylar(ad: string): Aday[]; kosu(id: number): Kosu; kayit(aday: number): unknown }

export const kayitAdi = (agac: string, taban: string): string => `yesil-${agac}-${taban}`;

// Olağan koşuda testi olmayan ekran dosyaları: biri bekleyen davranış testlerinin yeri, öteki yalnız istekle resim çeker. Raporda görünmezler.
export const TESTSIZ: ReadonlySet<string> = new Set(['ekran-testleri/degisecek.spec.ts', 'ekran-testleri/resim.spec.ts']);

const testliler = (dosyalar: readonly string[]): string[] => dosyalar.filter((d) => !TESTSIZ.has(d));
const topla = (parcalar: readonly (readonly string[])[]): number => parcalar.reduce((t, p) => t + testliler(p).length, 0);

// Kayda bakılmayan koşunun nedeni; null ise bakılır. İş akışını ya da CI araçlarını değiştiren paket kendi atlama kuralını da
// değiştirebilir: hep tam koşar.
export function aranmamaNedeni(g: { olay: string; hedef: string; degisenler: readonly string[]; plan: Listeler }): string | null {
  if (g.olay !== 'pull_request') return `olay çekme isteği değil (${g.olay})`;
  if (g.hedef !== 'main') return `hedef ana dal değil (${g.hedef})`;
  if (g.degisenler.length === 0) return 'değişen dosya listesi boş';
  const ci = g.degisenler.find((d) => d.startsWith('.github/') || d.startsWith('araclar/ci-'));
  if (ci !== undefined) return `iş akışı ya da CI aracı değişti (${ci})`;
  if (ISLER.every((is) => topla(g.plan[is]) === 0)) return 'koşacak ağır iş yok';
  return null;
}

// Koşucunun çıktısından biten dosyalar. Plana değil çıktıya bakılır: sıfır dosya koşan parça da yeşil bitebilir.
export function kosanDosyalar(is: Is, cikti: string): string[] {
  // Rapordaki en üst takım test dosyasıdır; testin kendi `file` alanı onu tanımlayan yardımcıyı gösterebilir.
  if (is === 'ekran') return [...new Set(((JSON.parse(cikti) as { suites?: { file: string }[] }).suites ?? []).map((t) => `ekran-testleri/${t.file.replaceAll('\\', '/')}`))].sort();
  const duz = cikti.replace(/\u001B\[[0-9;]*m/g, '').replaceAll('\r', '');
  const desen = is === 'istemci' ? /^ [✓↓] (\S+\.test\.tsx?) \(\d+ tests?\b/gm : /bitti: (\S+\.test\.ts) \(\d+ sn\)$/gm;
  return [...new Set([...duz.matchAll(desen)].map((m) => (is === 'istemci' ? `istemci/${m[1]!}` : m[1]!)))].sort();
}

export function listeleriOku(klasor: string): Listeler {
  const sonuc: Listeler = { sunucu: [], istemci: [], ekran: [], windows: [] };
  for (const is of ISLER) {
    const parcalar = globSync(`${is}-*.txt`, { cwd: klasor })
      .map((d) => ({ d, no: Number(new RegExp(`^${is}-(\\d+)\\.txt$`).exec(basename(d))?.[1]) })).filter((p) => p.no > 0);
    for (const { d, no } of parcalar) sonuc[is][no - 1] = readFileSync(join(klasor, d), 'utf8').split(/\r?\n/).filter(Boolean);
    sonuc[is] = Array.from(sonuc[is], (p) => p ?? []);
  }
  return sonuc;
}

export function kayitKur(g: { agac: string; taban: string; kosu: number; deneme: number; plan: Listeler; kosan: Listeler }): Kayit | { neden: string } {
  if (ISLER.every((is) => topla(g.plan[is]) === 0)) return { neden: 'ağır iş koşmadı' };
  const sayilar: Record<Is, number[]> = { sunucu: [], istemci: [], ekran: [], windows: [] };
  for (const is of ISLER) {
    for (const [i, dosyalar] of g.plan[is].entries()) {
      const kosan = new Set(g.kosan[is][i] ?? []);
      const beklenen = testliler(dosyalar);
      const eksik = beklenen.filter((d) => !kosan.has(d));
      if (beklenen.length === 0) return { neden: `${is} ${String(i + 1)}. parça boş` };
      if (eksik.length > 0) return { neden: `${is} ${String(i + 1)}. parçada ${String(eksik.length)}/${String(beklenen.length)} dosyanın koştuğu görülmedi (${eksik[0]!})` };
      sayilar[is].push(beklenen.length);
    }
  }
  return { agac: g.agac, taban: g.taban, kosu: g.kosu, deneme: g.deneme, sayilar };
}

// Depo herkese açıktır, çatal isteğinin aynı adla bıraktığı kayıt da listede görünür: güven kaydın adından değil koşusundan gelir.
export function adayRetNedeni(aday: Aday, simdi: number): string | null {
  if (aday.workflow_run === null || aday.workflow_run.head_repository_id !== aday.workflow_run.repository_id) return 'başka depodan';
  if (aday.expired) return 'süresi dolmuş';
  if (!(simdi - Date.parse(aday.created_at) <= KAYIT_OMRU_MS)) return '24 saatten eski';
  return null;
}

export function kosuRetNedeni(k: Kosu, agac: string): string | null {
  if (k.head_repository === null || k.head_repository.id !== k.repository.id) return 'başka depodan';
  if (k.path !== IS_AKISI) return `başka iş akışından (${k.path})`;
  if (k.event !== 'pull_request') return `başka olaydan (${k.event})`;
  if (k.status !== 'completed' || k.conclusion !== 'success') return `yeşil bitmemiş (${k.conclusion ?? k.status})`;
  // Dal tabanın ucunu içeriyorsa sınanan ağaç dalın kendi ağacıdır.
  if (k.head_commit?.tree_id !== agac) return 'koşunun ağacı farklı';
  return null;
}

export function kayitRetNedeni(ham: unknown, k: Kosu, agac: string, taban: string, plan: Listeler): string | null {
  const kayit = ham as Partial<Kayit> | null;
  if (kayit?.agac !== agac || kayit.taban !== taban) return 'kaydın ağacı farklı';
  // Yeniden denenen koşuda yalnız son denemenin kaydı geçerlidir.
  if (kayit.kosu !== k.id || kayit.deneme !== k.run_attempt) return 'kayıt koşunun son denemesinden değil';
  for (const is of ISLER) {
    const sayilar = kayit.sayilar?.[is];
    if (!Array.isArray(sayilar) || !sayilar.every((s) => Number.isInteger(s) && s > 0)) return `${is} dosya sayısı okunamadı`;
    const kosan = sayilar.reduce((t, s) => t + s, 0);
    // Parça parça karşılaştırılmaz: bölme en yeni sürelerle yapılır, aynı dosyalar iki koşuda başka parçalara düşebilir.
    if (kosan !== topla(plan[is])) return `${is}: kayıtta ${String(kosan)}, planda ${String(topla(plan[is]))} dosya`;
  }
  return null;
}

export function ara(kaynak: Kaynak, g: { agac: string; taban: string; plan: Listeler; simdi: number }): { onceki: string | null; notlar: string[] } {
  const notlar: string[] = [];
  let adaylar: Aday[];
  try {
    adaylar = kaynak.adaylar(kayitAdi(g.agac, g.taban));
  } catch (hata) {
    return { onceki: null, notlar: [`kayıtlar okunamadı: ${(hata as Error).message}`] };
  }
  for (const aday of adaylar) {
    let neden = adayRetNedeni(aday, g.simdi);
    if (neden === null) {
      try {
        const kosu = kaynak.kosu(aday.workflow_run!.id);
        neden = kosuRetNedeni(kosu, g.agac) ?? kayitRetNedeni(kaynak.kayit(aday.id), kosu, g.agac, g.taban, g.plan);
        if (neden === null) return { onceki: kosu.html_url, notlar };
      } catch (hata) {
        neden = `okunamadı: ${(hata as Error).message}`;
      }
    }
    notlar.push(`kayıt ${String(aday.id)} sayılmadı: ${neden}`);
  }
  if (adaylar.length === 0) notlar.push('bu ağaç ve taban için kayıt yok');
  return { onceki: null, notlar };
}

const SURE_SINIRI_MS = 30_000;

export function githubKaynagi(depo: string): Kaynak {
  const gh = (yol: string): Buffer => execFileSync('gh', ['api', `repos/${depo}/${yol}`], { timeout: SURE_SINIRI_MS, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const json = (yol: string): unknown => JSON.parse(gh(yol).toString('utf8'));
  return {
    adaylar: (ad) => (json(`actions/artifacts?per_page=100&name=${ad}`) as { artifacts: Aday[] }).artifacts,
    kosu: (id) => json(`actions/runs/${String(id)}`) as Kosu,
    kayit: (aday) => {
      const klasor = mkdtempSync(join(tmpdir(), 'yesil-kayit-'));
      try {
        const paket = join(klasor, 'kayit.zip');
        writeFileSync(paket, gh(`actions/artifacts/${String(aday)}/zip`));
        return JSON.parse(execFileSync('unzip', ['-p', paket, KAYIT_DOSYASI], { timeout: SURE_SINIRI_MS, encoding: 'utf8' })) as unknown;
      } finally {
        rmSync(klasor, { recursive: true, force: true });
      }
    },
  };
}

const agacOku = (commit: string): string => execFileSync('git', ['rev-parse', `${commit}^{tree}`], { encoding: 'utf8' }).trim();
const ortam = (ad: string): string => process.env[ad] ?? '';
const yaz = (dosya: string, satir: string): void => { if (dosya !== '') appendFileSync(dosya, `${satir}\n`); };

function araKomutu(planKlasoru: string, degisenDosyasi: string): void {
  const plan = listeleriOku(planKlasoru);
  const degisenler = existsSync(degisenDosyasi) ? readFileSync(degisenDosyasi, 'utf8').split(/\r?\n/).filter(Boolean) : [];
  const neden = aranmamaNedeni({ olay: ortam('GITHUB_EVENT_NAME'), hedef: ortam('GITHUB_BASE_REF'), degisenler, plan });
  if (neden !== null) {
    console.log(`Önceki koşuya bakılmadı: ${neden}`);
    return;
  }
  const s = ara(githubKaynagi(ortam('GITHUB_REPOSITORY')), { agac: agacOku('HEAD'), taban: agacOku('HEAD^1'), plan, simdi: Date.now() });
  for (const n of s.notlar) console.log(n);
  if (s.onceki === null) {
    console.log('Dayanılacak yeşil koşu yok: seçilen bütün testler koşar.');
    return;
  }
  const satir = `Dayandığı koşu: ${s.onceki}`;
  console.log(satir);
  yaz(ortam('GITHUB_STEP_SUMMARY'), satir);
  yaz(ortam('GITHUB_OUTPUT'), `onceki=${s.onceki}`);
}

function kaydetKomutu(planKlasoru: string, kosanKlasoru: string, cikti: string): void {
  const kayit = kayitKur({
    agac: agacOku('HEAD'), taban: agacOku('HEAD^1'), kosu: Number(ortam('GITHUB_RUN_ID')), deneme: Number(ortam('GITHUB_RUN_ATTEMPT')),
    plan: listeleriOku(planKlasoru), kosan: listeleriOku(kosanKlasoru),
  });
  if ('neden' in kayit) {
    console.log(`Kayıt yazılmadı: ${kayit.neden}`);
    return;
  }
  mkdirSync(dirname(cikti), { recursive: true });
  writeFileSync(cikti, `${JSON.stringify(kayit)}\n`);
  yaz(ortam('GITHUB_OUTPUT'), `ad=${kayitAdi(kayit.agac, kayit.taban)}`);
  console.log(`Kayıt: ${kayitAdi(kayit.agac, kayit.taban)} ${JSON.stringify(kayit.sayilar)}`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [komut, ...geri] = process.argv.slice(2);
  if (komut === 'ara' && geri.length === 2) araKomutu(geri[0]!, geri[1]!);
  else if (komut === 'kaydet' && geri.length === 3) kaydetKomutu(geri[0]!, geri[1]!, geri[2]!);
  else if (komut === 'kosan' && geri.length === 3 && ISLER.includes(geri[0] as Is)) {
    mkdirSync(dirname(geri[2]!), { recursive: true });
    const dosyalar = kosanDosyalar(geri[0] as Is, readFileSync(geri[1]!, 'utf8'));
    writeFileSync(geri[2]!, `${dosyalar.join('\n')}\n`);
    console.log(`${geri[0]!}: ${String(dosyalar.length)} dosya koştu`);
  } else {
    console.error('Kullanım: node araclar/ci-agac-es.ts ara|kaydet|kosan ...');
    process.exit(1);
  }
}
