import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GrupSuresi } from './teslim-agir-test.ts';
import { dosyaOlayiMi } from './test-rapor-github.ts';

// Yarıda kesilen yerel deneme kaldığı yerden sürer (5393): biten her sunucu modül testi dosyası o anda teslim klasörüne yazılır, yeniden
// başlatılan deneme aynı anahtarla yeşil yazılmış dosyayı koşmaz. Yalnız bu dosyalar taşınır; koruma, tip, istemci, göç, ekran ve rastgele
// sıra adımlarının girdisi anahtarda olmadığından onlar her denemede baştan koşar. Varsayılan dışa aktarım node:test raporcusudur.

export const ARA_DOSYASI = 'VT-ARA.tsv';
const OMUR_MS = 24 * 60 * 60 * 1000;
const SUNUCU_MODUL_DESENI = /^sunucu\/moduller\/[a-z][a-z0-9-]*\/\*\*\/\*\.test\.ts$/;

export interface BitenDosya { dosya: string; gecti: boolean; gruplar: GrupSuresi[] }
export interface AraSatiri extends BitenDosya { anahtar: string; taban: string; baslangic: string; zaman: string }

export const araMetni = (s: AraSatiri): string => `${[s.anahtar, s.taban, s.baslangic, s.zaman, s.dosya, s.gecti ? 'gecti' : 'dustu', JSON.stringify(s.gruplar)].join('\t')}\n`;

// Koşu yazarken ölürse son satır eksik kalır, sonraki koşunun ilk satırı ona yapışabilir: biçimi tutmayan satır yok sayılır.
export function araOku(metin: string, simdi: number): AraSatiri[] {
  return metin.slice(0, metin.lastIndexOf('\n') + 1).split('\n').flatMap((satir) => {
    const [anahtar, taban, baslangic, zaman, dosya, sonuc, gruplar] = satir.split('\t');
    if (!anahtar || !taban || !baslangic || !zaman || !dosya || !gruplar || (sonuc !== 'gecti' && sonuc !== 'dustu')) return [];
    const yas = simdi - Date.parse(zaman);
    if (!(yas >= 0 && yas <= OMUR_MS) || Number.isNaN(Date.parse(baslangic))) return [];
    try {
      return [{ anahtar, taban, baslangic, zaman, dosya, gecti: sonuc === 'gecti', gruplar: JSON.parse(gruplar) as GrupSuresi[] }];
    } catch {
      return [];
    }
  });
}

type Olay = { type: string; data: unknown };
interface Biten { nesting: number; name: string; file?: string; entryFile?: string; line?: number; column?: number; todo?: unknown; details: { duration_ms: number; passed?: boolean } }

// Dosyanın yeşili üç olaydan çıkar, hiçbiri tek başına yetmez: sıfırdan farklı çıkış kodu yalnız dosyanın kendi test:complete olayındadır, en üst
// düzeydeki after hatası yalnız test:fail olayındadır. test:fail dosya sırasıyla, dosya bittikten sonra da gelebilir; dosyanın test:summary
// olayı gelince artık gelmez. Özeti gelmeyen dosya (süreç testten önce çıktı) akışın sonunda yazılır.
// Denemeyi yürüten süreç ölünce koşucu yetim kalır ve yeni denemeyle yan yana koşar; ebeveyn değiştiyse yazmadan durur.
export async function* araRaporu(olaylar: AsyncIterable<Olay>, yaz: (biten: BitenDosya) => void, yetimMi: () => boolean, dur: () => void): AsyncGenerator<string> {
  const goreli = (y: string): string => relative(process.cwd(), y.startsWith('file:') ? fileURLToPath(y) : y).replaceAll('\\', '/');
  const gruplar = new Map<string, GrupSuresi[]>();
  const bekleyen = new Set<string>();
  const ozetli = new Set<string>();
  const dusen = new Set<string>();
  const bitir = (dosya: string, gecti: boolean): string => {
    bekleyen.delete(dosya);
    const biten: BitenDosya = { dosya, gecti, gruplar: gruplar.get(dosya) ?? [] };
    yaz(biten);
    return `${JSON.stringify(biten)}\n`;
  };
  for await (const o of olaylar) {
    if (yetimMi()) { dur(); return; }
    const v = o.data as Partial<Biten>;
    if (v.file === undefined) continue;
    const dosya = goreli(v.entryFile ?? v.file);
    if (o.type === 'test:summary') {
      ozetli.add(dosya);
      if (bekleyen.has(dosya)) yield bitir(dosya, !dusen.has(dosya));
    } else if (o.type === 'test:fail' && v.nesting === 0 && v.todo === undefined) dusen.add(dosya);
    else if (o.type === 'test:complete' && v.nesting === 0) {
      if (!dosyaOlayiMi(v)) gruplar.set(dosya, [...(gruplar.get(dosya) ?? []), { dosya: goreli(v.file), satir: v.line ?? 1, sutun: v.column ?? 1, ms: Math.round(v.details?.duration_ms ?? 0) }]);
      else if (v.details?.passed !== true) yield bitir(dosya, false);
      else if (ozetli.has(dosya)) yield bitir(dosya, !dusen.has(dosya));
      else bekleyen.add(dosya);
    }
  }
  for (const dosya of [...bekleyen]) yield bitir(dosya, !dusen.has(dosya));
}

// node raporcuyu `async function*` olmasından tanır; üreteç döndüren düz işlev olaysız çağrılır.
export default async function* raporcu(olaylar: AsyncIterable<Olay>): AsyncGenerator<string> {
  const deger = (ad: string): string => {
    const v = new URL(import.meta.url).searchParams.get(ad);
    if (!v) throw new Error(`teslim-ara raporcusu: ${ad} verilmedi`);
    return v;
  };
  const [kayit, anahtar, taban, baslangic] = [deger('kayit'), deger('anahtar'), deger('taban'), deger('baslangic')];
  const ebeveyn = process.ppid;
  const son = Number(new URL(import.meta.url).searchParams.get('son') ?? Infinity);
  yield* araRaporu(
    olaylar,
    (biten) => appendFileSync(kayit, araMetni({ anahtar, taban, baslangic, zaman: new Date().toISOString(), ...biten })),
    // Süre dolunca süreçler öldürülür; ölen dosyanın olayı "düştü" diye yazılmasın.
    () => process.ppid !== ebeveyn || Date.now() >= son,
    () => process.exit(1),
  );
}

// Test ortamına değişken eklenmesin diye değerler raporcunun adresinde taşınır. Raporcu denenen ağaçtan değil, aracın kendi klasöründendir:
// taban eskiyse orada bu dosya yoktur. Grup sürelerini de bu raporcu verir; node üçüncü raporcuda dinleyici uyarısı basar ve uyarı sonuçtaki
// özet satırlarının yerini alır.
const raporEkle = (argv: readonly string[], degerler: Record<string, string>, biten: string): string[] => {
  const adres = new URL('./teslim-ara.ts', import.meta.url);
  for (const [ad, deger] of Object.entries(degerler)) adres.searchParams.set(ad, deger);
  return argv.flatMap((x) => (x === '--test' ? [x, '--test-reporter=spec', '--test-reporter-destination=stdout', `--test-reporter=${adres.href}`, `--test-reporter-destination=${biten}`] : [x]));
};

export function klasorOzeti(kok: string): string {
  const ozet = createHash('sha256');
  const dosyalar = readdirSync(kok, { recursive: true, withFileTypes: true }).filter((g) => g.isFile()).map((g) => join(g.parentPath, g.name)).sort();
  for (const y of dosyalar) ozet.update(relative(kok, y)).update('\0').update(createHash('sha256').update(readFileSync(y)).digest());
  return ozet.digest('hex').slice(0, 16);
}

export interface AnahtarGirdisi { agacKimligi: string; aracKlasoru: string; paketKilidi: string; node: string; pg: number | null; siralama: string; kip: string }

// Yeşilin dayandığı her şey: denenen kod, koşuyu kuran araç, klona bağlanan paketler, Node, PostgreSQL, harf sırası ve kip.
export const araAnahtari = (g: AnahtarGirdisi): string => Object.entries({
  kod: g.agacKimligi, arac: klasorOzeti(g.aracKlasoru), paket: createHash('sha256').update(readFileSync(g.paketKilidi)).digest('hex').slice(0, 16),
  node: g.node, postgres: String(g.pg), sira: g.siralama, kip: g.kip,
}).map(([ad, deger]) => `${ad}=${deger.replaceAll(/\s/g, '_')}`).join(' ');

export interface AraKaydi { yol: string; anahtar: string; taban: string; baslangic: string; gecerli: AraSatiri[]; son?: number }

// Önceki denemelerden kalan kayıt. Başka anahtarın taze satırları durur: ana dal ilerlediyse yazar eski uçla sürdürebilir.
// Süreli denemede (`son`, 5553) parçalar aynı taban ucundan olmalıdır.
export function araAc(klasor: string, anahtar: string, taban: string, baslangic: string, simdi = Date.now(), son?: number): { kayit: AraKaydi; satirlar: string[] } {
  const yol = join(klasor, ARA_DOSYASI);
  const hepsi = existsSync(yol) ? araOku(readFileSync(yol, 'utf8'), simdi) : [];
  if (existsSync(yol)) {
    writeFileSync(`${yol}.yeni`, hepsi.map(araMetni).join(''));
    renameSync(`${yol}.yeni`, yol);
  }
  const gecerli = hepsi.filter((s) => s.anahtar === anahtar && (son === undefined || s.taban === taban));
  const kayit: AraKaydi = { yol, anahtar, taban, baslangic, gecerli, ...(son === undefined ? {} : { son }) };
  const sonSatir = hepsi.at(-1);
  if (gecerli.length > 0 || !sonSatir) return { kayit, satirlar: [] };
  const eski = new Set(sonSatir.anahtar.split(' '));
  const fark = anahtar.split(' ').filter((p) => !eski.has(p)).map((p) => p.slice(0, p.indexOf('=')));
  return {
    kayit,
    satirlar: [`Yarım kalan denemenin kaydı alınmadı, değişen: ${fark.join(', ') || 'taban'}.${sonSatir.taban === taban ? '' : ` Ana dal ilerledi; o denemeyi sürdürmek için: --taban-dal ${sonSatir.taban}`}`],
  };
}

export const araBitir = (k: AraKaydi): void => rmSync(k.yol, { force: true });

// Süresi dolan denemenin damgası: dosya adı değildir, yalnız geçen süre eksik sayılmasın diye yazılır.
const SURE_DAMGASI = '(süre doldu)';
export const dosyaSatirlari = (satirlar: readonly AraSatiri[]): AraSatiri[] => satirlar.filter((s) => s.dosya !== SURE_DAMGASI);

// Bu denemenin kendi satırları; süre dolunca yarım mı kırmızı mı olduğu bunlardan çıkar.
export function araSureDoldu(k: AraKaydi): { biten: string[]; dusen: string[] } {
  const zaman = new Date().toISOString();
  const bu = existsSync(k.yol) ? dosyaSatirlari(araOku(readFileSync(k.yol, 'utf8'), Date.now())).filter((s) => s.anahtar === k.anahtar && s.baslangic === k.baslangic) : [];
  appendFileSync(k.yol, araMetni({ anahtar: k.anahtar, taban: k.taban, baslangic: k.baslangic, zaman, dosya: SURE_DAMGASI, gecti: true, gruplar: [] }));
  const sec = (gecti: boolean): string[] => [...new Set(bu.filter((s) => s.gecti === gecti).map((s) => s.dosya))].sort();
  return { biten: sec(true), dusen: sec(false) };
}

// Yarım denemelerin son yazdıkları dosyaya kadarki süreleri; ölüm anı bilinmediği için alt sınırdır.
export function yarimSureMs(gecerli: readonly AraSatiri[]): number {
  const sonlar = new Map<string, number>();
  for (const s of gecerli) sonlar.set(s.baslangic, Math.max(sonlar.get(s.baslangic) ?? 0, Date.parse(s.zaman)));
  return [...sonlar].reduce((t, [bas, son]) => t + Math.max(0, son - Date.parse(bas)), 0);
}

export interface AraAdimi { ad: string; argv: string[] }
export interface AraSonucu { gecti: boolean; satirlar: string[]; gruplar: GrupSuresi[] }

export const araAdimiMi = (argv: readonly string[]): boolean => argv.includes('--test') && SUNUCU_MODUL_DESENI.test(argv.at(-1) ?? '');

// Sunucu modül adımını kayıtla koşar. `kos` komutu koşar ve sonucunu kendisi yazar; hiç dosya kalmadıysa çağrılmaz, çünkü dosya adı
// almayan `node --test` klasördeki bütün testleri kendisi bulup koşar.
export function araAdimi(k: AraKaydi, adim: AraAdimi, biten: string, bul: (desen: string) => string[], kos: (argv: string[]) => void): AraSonucu {
  const desen = adim.argv.at(-1) ?? '';
  const degerler = { kayit: k.yol, anahtar: k.anahtar, taban: k.taban, baslangic: k.baslangic, ...(k.son === undefined ? {} : { son: String(k.son) }) };
  const beklenen = bul(desen).map((d) => d.replaceAll('\\', '/')).sort();
  const sonKayit = new Map(k.gecerli.map((s) => [s.dosya, s]));
  const alinan = beklenen.flatMap((d) => { const s = sonKayit.get(d); return s?.gecti ? [s] : []; });
  const alinanAdlar = new Set(alinan.map((s) => s.dosya));
  const kalan = beklenen.filter((d) => !alinanAdlar.has(d));

  if (alinan.length === 0) kos(raporEkle(adim.argv, degerler, biten));
  else if (kalan.length > 0) kos(raporEkle([...adim.argv.slice(0, -1), ...kalan], degerler, biten));
  const kosanlar = existsSync(biten) ? readFileSync(biten, 'utf8').split('\n').filter((s) => s !== '').map((s) => JSON.parse(s) as BitenDosya) : [];
  const kosan = new Map(kosanlar.map((b) => [b.dosya, b.gecti]));

  const satirlar: string[] = [];
  let gecti = true;
  if (alinan.length > 0) {
    const kosular = [...new Set(alinan.map((s) => `${s.baslangic.slice(0, 16)}Z`))].sort();
    if (kalan.length === 0) satirlar.push(`GEÇTİ   ${adim.ad} (bütün dosyalar yarım denemeden, yeniden koşmadı)`);
    satirlar.push(`    Yarım denemeden alınan ${String(alinan.length)} dosya (başlangıç ${kosular.join(', ')}), şimdi koşan ${String(kosan.size)}.`);
    const eksik = beklenen.filter((d) => !alinanAdlar.has(d) && !kosan.has(d));
    if (eksik.length > 0) {
      gecti = false;
      satirlar.push(`KIRMIZI ${adim.ad}: ${String(eksik.length)} dosya ne yarım denemede ne şimdi koştu: ${eksik.slice(0, 5).join(', ')}`);
    }
  }
  const dusmustu = new Set(k.gecerli.filter((s) => !s.gecti).map((s) => s.dosya));
  for (const d of beklenen.filter((x) => dusmustu.has(x))) {
    if (kosan.get(d)) satirlar.push(`UYARI   yarım denemede düştü, şimdi geçti: ${d}`);
    else if (alinanAdlar.has(d)) satirlar.push(`UYARI   bir yarım denemede düştü, sonrakinde geçti: ${d}`);
  }
  return { gecti, satirlar, gruplar: [...alinan, ...kosanlar].flatMap((s) => s.gruplar) };
}
