import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, globSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kabuksuzArgv } from './paket-bin.ts';

export interface ModulTestKomutu {
  taraf: 'sunucu' | 'istemci';
  // Tarafın modül klasörü; yoksa komut koşmaz.
  klasor: string;
  komut: string;
  argumanlar: string[];
}

// Modül testinin tek tanımı: teslim denemesi de komutlarını buradan alır.
export function modulTestKomutlari(ad: string): ModulTestKomutu[] {
  const sunucu = `sunucu/moduller/${ad}`;
  const istemci = `istemci/src/moduller/${ad}`;
  return [
    // Desen tırnaksız: koşu kabuksuzdur, tırnak desenin parçası olur, hiçbir dosya eşleşmez ve koşu sıfır testle
    // yeşil biter. Modül adı boşluk ya da kabuk işareti taşıyamaz (kullanım deseni).
    { taraf: 'sunucu', klasor: sunucu, komut: 'node', argumanlar: ['--import', './araclar/ortam-yukle-goc.ts', '--import', './araclar/kablolama-yukle.ts', '--test', `${sunucu}/**/*.test.ts`] },
    {
      taraf: 'istemci', klasor: istemci, komut: 'npx',
      argumanlar: ['vitest', 'run', '--config', 'istemci/vite.config.ts', '--passWithNoTests', `src/moduller/${ad}/`],
    },
  ];
}

// Koşulan argv: iki platformda da kabuksuz ve aynı. `npx` Windows'ta kabuk betiğidir; onun yerine paketin giriş
// dosyası node ile çağrılır. Desen kabuktan geçmediği için tırnaksızdır ve node'un kendi glob'u açar.
export const kosuArgv = (k: ModulTestKomutu, kok: string): string[] =>
  kabuksuzArgv(k.komut === 'npx' ? k.argumanlar : [k.komut, ...k.argumanlar], kok);

// Node, hiçbir dosyayla eşleşmeyen deseni hata saymaz: sıfır testle yeşil biter. Desenin bulduğu dosya önceden sayılır ki
// eşleşmeyen desen (platform farkı, yanlış yol) sessiz yeşil yerine kırmızı versin.
export function sunucuTestDosyalari(k: ModulTestKomutu, kok: string): string[] {
  const desen = k.argumanlar.at(-1) ?? '';
  return globSync(desen, { cwd: kok });
}

// 5102 (D37): süren uzun denemenin (`--vt`) yanında başka test başlarsa ikisi de yavaşlar, uzun deneme süre sınırından düşebilir. Süren deneme
// makinede bir kilit bırakır; sonradan başlayan uyarır ve denemenin klasörüne satır yazar. Kilit hiçbir koşuyu durdurmaz, çıkış kodunu değiştirmez.
export const KILIT_KLASORU = join(tmpdir(), 'tmiv2-vt-kilit');
export const YANINDA_DOSYASI = 'VT-YANINDA.tsv';
// Süreç numarası yeniden kullanılır; başlangıç damgası okunamayan sistemde eski kilit yaşayan başka süreci uzun deneme sanmasın.
const DAMGASIZ_OMUR_MS = 24 * 60 * 60_000;
export interface VtKilidi { pid: number; damga: string | null; baslangic: string; klasor: string }

// /proc/<pid>/stat: süreç adı parantez içindedir ve boşluk taşıyabilir; alanlar son parantezden sonra sayılır. İlki durum, ikincisi üst süreç, yirmincisi başlangıç.
function surecAlanlari(pid: number): string[] | null {
  try {
    const s = readFileSync(`/proc/${String(pid)}/stat`, 'utf8');
    return s.slice(s.lastIndexOf(')') + 2).split(' ');
  } catch {
    return null;
  }
}
export const surecDamgasi = (pid: number): string | null => surecAlanlari(pid)?.[19] ?? null;
function yasiyor(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (h) { return (h as NodeJS.ErrnoException).code === 'EPERM'; }
}
export function kilitCanli(k: VtKilidi, simdi = Date.now()): boolean {
  if (!yasiyor(k.pid)) return false;
  return k.damga === null ? simdi - Date.parse(k.baslangic) < DAMGASIZ_OMUR_MS : surecDamgasi(k.pid) === k.damga;
}
// Uzun denemenin kendi başlattığı test onun yanında koşan başka iş değildir.
function atalar(): Set<number> {
  const s = new Set([process.pid, process.ppid]);
  for (let p = process.ppid; p > 1;) {
    p = Number(surecAlanlari(p)?.[1] ?? 0);
    if (s.has(p)) break;
    s.add(p);
  }
  return s;
}

function kilitOku(yol: string): VtKilidi | null {
  try {
    const k = JSON.parse(readFileSync(yol, 'utf8')) as Partial<VtKilidi> | null;
    return typeof k?.pid === 'number' && typeof k.klasor === 'string' && typeof k.baslangic === 'string' ? { pid: k.pid, damga: k.damga ?? null, baslangic: k.baslangic, klasor: k.klasor } : null;
  } catch {
    return null;
  }
}
// Öldürülen deneme kilidini silemez; ölü ve okunamayan kilit burada temizlenir.
export function yandakiDenemeler(kilitKlasoru = KILIT_KLASORU): VtKilidi[] {
  let adlar: string[];
  try { adlar = readdirSync(kilitKlasoru).filter((a) => a.endsWith('.json')); } catch { return []; }
  const kendi = atalar();
  return adlar.flatMap((a) => {
    const yol = join(kilitKlasoru, a);
    const k = kilitOku(yol);
    if (k !== null && kilitCanli(k)) return kendi.has(k.pid) ? [] : [k];
    try { rmSync(yol, { force: true }); } catch { /* başkasının kilidi; yalnız sayılmaz */ }
    return [];
  });
}
const kilitYolu = (kilitKlasoru: string): string => join(kilitKlasoru, `${String(process.pid)}.json`);
// false: kilit yazılamadı, yanda başlayan test sayılamaz.
export function kilitAl(klasor: string, baslangic: string, kilitKlasoru = KILIT_KLASORU): boolean {
  try {
    mkdirSync(kilitKlasoru, { recursive: true });
    writeFileSync(kilitYolu(kilitKlasoru), JSON.stringify({ pid: process.pid, damga: surecDamgasi(process.pid), baslangic, klasor: resolve(klasor) } satisfies VtKilidi));
    return true;
  } catch {
    return false;
  }
}
export function kilitBirak(kilitKlasoru = KILIT_KLASORU): void {
  try { rmSync(kilitYolu(kilitKlasoru), { force: true }); } catch { /* ölü kilidi sonraki koşu siler */ }
}

// Satır tek yazmada eklenir: aynı anda başlayan iki test birbirinin satırını bölmez.
const satirEkle = (klasor: string, satir: string): boolean => {
  try { appendFileSync(join(klasor, YANINDA_DOSYASI), `${satir}\n`); return true; } catch { return false; }
};
export const yanindaEkle = (klasor: string, ne: string): boolean => satirEkle(klasor, `${new Date().toISOString()}\t${ne}`);
export function yandakileriUyar(ne: string, kilitKlasoru = KILIT_KLASORU, uyar: (s: string) => void = (s) => { console.error(s); }): VtKilidi[] {
  const l = yandakiDenemeler(kilitKlasoru);
  for (const k of l) {
    uyar(`UYARI   aynı makinede uzun deneme sürüyor: ${basename(k.klasor)}, ${String(Math.max(0, Math.round((Date.now() - Date.parse(k.baslangic)) / 60_000)))} dakikadır. Yanında test koşmak onu yavaşlatır, süre sınırından düşürebilir. Koşu durdurulmadı.`);
    yanindaEkle(k.klasor, ne);
  }
  return l;
}
// Süreli denemenin (--sure) parçaları ayrı süreçlerdir: satırlar klasörde birikir. Baştan başlayan deneme kendi başlangıcını işaretler; ondan
// önceki satırlar eski denemenindir.
export const yanindaBasla = (klasor: string, baslangic: string): boolean => satirEkle(klasor, `#\t${baslangic}`);
export function yanindaSayisi(klasor: string): number | null {
  const yol = join(klasor, YANINDA_DOSYASI);
  if (!existsSync(yol)) return 0;
  let metin: string;
  try { metin = readFileSync(yol, 'utf8'); } catch { return null; }
  const satirlar = metin.split('\n').filter(Boolean).map((s) => s.split('\t'));
  const bas = satirlar.findLast((s) => s[0] === '#')?.[1] ?? '';
  return satirlar.filter((s) => s[0] !== '#' && (s[0] ?? '') >= bas).length;
}
export const yanindaSatiri = (sayi: number | null): string =>
  `Yanında test koştu: ${sayi === null ? 'bilinmiyor' : sayi === 0 ? 'yok' : `${String(sayi)} kez`} (yalnız test:modul ve --vt görülür; doğrudan node --test ile başlatılan görülmez)`;

const dogrudanKosuyor = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

// Kullanım: npm run test:modul -- <ad>. Yalnız o modülün sunucu ve istemci testlerini koşar.
if (dogrudanKosuyor) {
  const ad = process.argv[2];
  if (!ad || !/^[a-z][a-z0-9-]*$/.test(ad)) {
    console.error('Kullanım: npm run test:modul -- <modul_adi>');
    process.exit(1);
  }

  const kok = fileURLToPath(new URL('../', import.meta.url));
  const komutlar = modulTestKomutlari(ad).filter((k) => existsSync(resolve(kok, k.klasor)));
  if (komutlar.length === 0) {
    console.error(`Modül bulunamadı: ${ad}`);
    process.exit(1);
  }

  yandakileriUyar(`test:modul ${ad}`);
  let kod = 0;
  for (const k of komutlar) {
    if (k.taraf === 'sunucu') {
      const dosyalar = sunucuTestDosyalari(k, kok);
      if (dosyalar.length === 0) {
        console.error(`Sunucu test deseni hiçbir dosya bulmadı: ${k.argumanlar.at(-1) ?? ''}`);
        process.exit(1);
      }
      console.log(`Sunucu: ${String(dosyalar.length)} test dosyası`);
    }
    const [komut = '', ...argumanlar] = kosuArgv(k, kok);
    kod ||= spawnSync(komut, argumanlar, { cwd: kok, stdio: 'inherit', shell: false }).status ?? 1;
  }
  process.exit(kod);
}
