import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KAPALI_MODULLER } from '#paylasilan/kapali-moduller.ts';
import { etkiHesapla, kablolamaOku, kablolamaParcasiMi, kaynaklariOku, tersIthaller } from './etki.ts';
import type { Etki } from './etki.ts';
import { SUNUCU_TEST_DESENLERI } from './test-sunucu.ts';

// CI parça planı (3310 a). `kapsam` işi hangi ağır işin koşacağını `ci-kapsam.sh` ile seçer; bu araç o işlerin dosyalarını
// seçer ve parçalara böler. Çekme isteğinde yalnız değişen dosyaların ithal grafiğinde etkilediği testler (araclar/etki.ts) ve
// etkilenen modüllerin ekran testleri koşar; ana dalda ve elle koşuda her dosya koşar. Bölme ölçülmüş süreyle yapılır: süreler
// ana dal koşularından önbelleğe yazılır, ölçüsü olmayan dosya klasöründeki ölçülmüş dosyaların ortalaması sayılır.

export type Is = 'sunucu' | 'istemci' | 'ekran' | 'windows';
export const ISLER: readonly Is[] = ['sunucu', 'istemci', 'ekran', 'windows'];

// Parça sayısı üst sınırdır: seçilen dosya azsa parça sayısı dosya sayısına iner.
// Sunucu 8 parçada CI'ın en uzun işiydi (parça 15-22 dk), Windows 6 parçada 12-18 dk (ölçü 16.12; 4534), 8 parçada 14-25 dk (ölçü 24.12),
// 10 parçada 12-24 dk ve ilk parça 25 dk sınırında kesildi (ölçü 27.12; 5308). 12 parçada, uzun dosyalar önce başlasa da en yavaş makinede ikisi
// de 25 dk'ya dayandı (ölçü 27.12; 5331). 14 parçada ortalama bir günde 16'dan 17,2 dk'ya çıktı, en yavaş makine 24,1 dk sürdü (ölçü 28.12; 5102).
// 16 parçada en uzunları sunucu 23,5, Windows 23,3 dk'ya çıktı, ana dalda bir sunucu parçası 25 dk sınırında kesildi (ölçü 30.12; 5102).
// 18 parçada bir günde gelen testler toplamı %8,5 büyüttü: ortalama 17,4, en uzun parça 21,8 dk, bir önceki pakette 23,7 (ölçü 31.12; 5102).
// Ekran 10 parçada ortalama 14-16 dk sürüyor; aynı testler yavaş makinede %20 uzuyor ve iki koşuda parça 20 dk sınırında kesildi
// (ölçü 28.12; 5400). 12 parçada ölçülen dört koşunun ikisinde yine bir parça kesildi: makine 1,24 kata kadar yavaş, toplam iş de büyüyor
// (ölçü 29.12; 5567). Tek koşu ~80 iş açar; hesabın eşzamanlı iş sınırı aşılırsa parçalar kuyrukta bekler, sayı bu sınırla birlikte düşünülür.
export const PARCA: Readonly<Record<Is, number>> = { sunucu: 22, istemci: 3, ekran: 14, windows: 22 };

// Bir parçanın yalnız kendisinde koşan ek adımlar (Windows'ta ilk parça: boş veritabanına göçler, işletme betikleri): 2,65 dk
// (ölçü 27.12; 5308), aynı anda dört dosya koştuğu için dosya süresi olarak dört katı. Bölme bunu ilk parçanın yükünden düşer.
export const ILK_PARCA_EK_YUKU_MS: Readonly<Partial<Record<Is, number>>> = { windows: 636_000 };

// Windows'ta koşan sunucu testleri (çekirdek ve en riskli üç modül, 3018 a).
export const WINDOWS_DESENLERI = ['sunucu/cekirdek/**/*.test.ts', 'sunucu/moduller/stok/**/*.test.ts',
  'sunucu/moduller/uretim-emirleri/**/*.test.ts', 'sunucu/moduller/plan/**/*.test.ts'];
const ISTEMCI_DESENLERI = ['istemci/src/**/*.test.ts', 'istemci/src/**/*.test.tsx', 'istemci/derleme-bilgisi.test.ts'];

export type Secim = Record<Is, string[]>;

const sirala = (d: Iterable<string>): string[] => [...new Set(d)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

function desenle(kok: string, desenler: readonly string[]): string[] {
  return sirala(desenler.flatMap((d) => globSync(d, { cwd: kok })).map((d) => d.replaceAll('\\', '/')));
}

const EKRAN_TESTI = /^ekran-testleri\/[^/]+\.spec\.ts$/;

const kapaliEkranMi = (dosya: string): boolean =>
  KAPALI_MODULLER.some((ad) => new RegExp(`(^|/)${ad}(-[^/]*)?\\.spec\\.ts$`).test(dosya));

export function tumDosyalar(kok: string): Secim {
  return {
    sunucu: desenle(kok, SUNUCU_TEST_DESENLERI),
    istemci: desenle(kok, ISTEMCI_DESENLERI),
    ekran: desenle(kok, ['ekran-testleri/*.spec.ts']).filter((d) => !kapaliEkranMi(d)),
    windows: desenle(kok, WINDOWS_DESENLERI),
  };
}

// Ekran testinin açtığı sayfaların modülleri: `ac('/plan/kokpit')` ya da `goto('/plan/...')` yolunun ilk parçası. Değişkenle
// açılan sayfa (sayfa listesi) ya da modül klasörü olmayan yol varsa null: test her değişiklikte koşar.
export function ekranModulleri(icerik: string, istemciModulleri: ReadonlySet<string>): string[] | null {
  const acilislar = [...icerik.matchAll(/\b(?:ac|goto|sayfaAc)\(\s*([^)\s][^,)]*)/g)].map((e) => (e[1] ?? '').trim());
  if (acilislar.length === 0) return null;
  const moduller = new Set<string>();
  for (const a of acilislar) {
    const yol = /^['`]\/([a-z0-9-]+)/.exec(a)?.[1];
    if (yol === undefined || !istemciModulleri.has(yol)) return null;
    moduller.add(yol);
  }
  return sirala(moduller);
}

export interface SecimGirdisi {
  degisenler: readonly string[];
  etki: Etki;
  tum: Secim;
  ekranIcerikleri: ReadonlyMap<string, string>;
  istemciModulleri: ReadonlySet<string>;
  // Sunucu test dosyalarının metni: ithal grafiğinde olmayan dosyayı (göç, kural metni) okuyan testi bulmak için.
  sunucuIcerikleri: ReadonlyMap<string, string>;
  // Değişen dosya her sunucu testine --import ile giren ön yüklemeye (ortam, kablolama) ulaşıyor mu.
  onYuklemeDegisti: boolean;
}

// Her sunucu testine `--import` ile giren dosyalar; hiçbir test onları ithal etmez, ithal grafiğinde yalnız geriye yürünerek bulunur.
export const ON_YUKLEMELER = ['araclar/ortam-yukle-goc.ts', 'araclar/kablolama-yukle.ts'];

export function onYuklemeyeUlasir(degisenler: readonly string[], ters: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  const hedef = new Set(ON_YUKLEMELER);
  const gorulen = new Set<string>();
  const kuyruk = [...degisenler];
  for (let d = kuyruk.pop(); d !== undefined; d = kuyruk.pop()) {
    if (hedef.has(d)) return true;
    // Kablolama bütün modülleri ithal eder; ondan geçen yol her dosyayı ön yüklemeye bağlardı. Onun etkisini kablolama bağları taşır.
    if (gorulen.has(d) || kablolamaParcasiMi(d)) continue;
    gorulen.add(d);
    kuyruk.push(...(ters.get(d) ?? []));
  }
  return false;
}

const betikMi = (yol: string): boolean => /\.(c|m)?js$/.test(yol) && ['sunucu/', 'istemci/', 'paylasilan/', 'arkon/'].some((k) => yol.startsWith(k));
const kodMu = (yol: string): boolean => /\.tsx?$/.test(yol) && ['sunucu/', 'istemci/', 'paylasilan/', 'araclar/', 'arkon/'].some((k) => yol.startsWith(k));

// İthal grafiğinde olmayan değişen dosyayı (kural metni, yapılandırma olmayan veri) adıyla anan sunucu testi; ayrıca klasörü
// tarayan test (`new URL('./<klasör>/', import.meta.url)` ile readdir): o klasöre eklenen dosyayı kimse ithal etmeden okur.
export function anilanTestler(degisenler: readonly string[], icerikler: ReadonlyMap<string, string>): string[] {
  const tarayanlar = [...icerikler].filter(([t, metin]) => degisenler.some((d) => {
    const klasor = posix.dirname(d);
    return posix.dirname(klasor) === posix.dirname(t) && (metin.includes(`'./${posix.basename(klasor)}/'`) || metin.includes(`"./${posix.basename(klasor)}/"`));
  })).map(([t]) => t);
  const izler = new Set<string>();
  for (const d of degisenler) {
    if (kodMu(d) || EKRAN_TESTI.test(d)) continue;
    izler.add(d);
    izler.add(posix.basename(d));
  }
  if (izler.size === 0) return sirala(tarayanlar);
  return sirala([...tarayanlar, ...[...icerikler].filter(([, metin]) => [...izler].some((iz) => metin.includes(iz))).map(([d]) => d)]);
}

// Uçtan uca akış testi (4230) modülleri HTTP uçlarıyla, kablolama üzerinden kullanır; ithal grafiği bu bağı görmez. Test kullandığı
// sunucu modüllerini dosyada `// akis-modulleri: stok, satin-alma` satırıyla bildirir; biri etkilenince test koşar.
export function akisModulleri(metin: string): string[] {
  const m = /^\/\/ akis-modulleri: (.+)$/m.exec(metin);
  return m?.[1] === undefined ? [] : m[1].split(',').map((x) => x.trim()).filter((x) => x !== '');
}
export function akisTestleri(etki: Etki, icerikler: ReadonlyMap<string, string>): string[] {
  const etkilenen = new Set(etki.moduller.filter((m) => m.taraf === 'sunucu').map((m) => m.ad));
  return [...icerikler].filter(([, metin]) => akisModulleri(metin).some((ad) => etkilenen.has(ad))).map(([d]) => d);
}

// Etki grafiğin bilmediği bir değişiklik bulursa (paket, yapılandırma, arkon) her şey koşar. Ekran: değişen ekran testi,
// etkilenen modülün sayfasını açan test ve modüle bağlanamayan test koşar; istemcide modül dışındaki üretim dosyası
// etkilendiyse (kabuk, giriş) bütün ekran testleri koşar.
export function secimHesapla(g: SecimGirdisi): Secim {
  // .js betikleri ithal grafiğinde değildir ve dosya okunarak birleştirilir (plan motoru: sunucu ve istemci testleri okur); okuyanı bulunamaz.
  // Arkon testleri arkon/web/src dosyalarını değişkenle kurulan yoldan dinamik ithal eder; grafik onları da göremez.
  if (g.etki.bilinmeyenler.length > 0 || g.degisenler.some((d) => betikMi(d) || d.startsWith('arkon/'))) return g.tum;
  const tumu = new Set(g.tum.sunucu);
  // Göç bütün şemayı değiştirir; şema çapında denetleyen testler (kısıt listesi gibi) göçü adıyla anmaz.
  const gocVar = g.degisenler.some((d) => d.startsWith('sunucu/gocler/'));
  const sunucu = gocVar || g.onYuklemeDegisti ? g.tum.sunucu : sirala([...new Set([...g.etki.nodeTestleri, ...anilanTestler(g.degisenler, g.sunucuIcerikleri), ...akisTestleri(g.etki, g.sunucuIcerikleri)])].filter((d) => tumu.has(d)));
  const istemciTumu = new Set(g.tum.istemci);
  const istemci = g.etki.vitestTestleri.filter((d) => istemciTumu.has(d));
  const windowsTumu = new Set(g.tum.windows);
  const windows = sunucu.filter((d) => windowsTumu.has(d));

  let ekran: string[];
  const ekranOrtak = g.degisenler.some((d) => d.startsWith('ekran-testleri/') && !d.endsWith('.spec.ts') && !d.startsWith('ekran-testleri/benzetim/'))
    || g.etki.digerDosyalar.some((d) => d.startsWith('istemci/'));
  if (ekranOrtak) {
    ekran = g.tum.ekran;
  } else {
    const moduller = new Set(g.etki.moduller.map((m) => m.ad));
    const degisen = new Set(g.degisenler);
    ekran = g.tum.ekran.filter((d) => {
      if (degisen.has(d)) return true;
      const m = ekranModulleri(g.ekranIcerikleri.get(d) ?? '', g.istemciModulleri);
      return m === null || m.some((ad) => moduller.has(ad));
    });
  }
  return { sunucu, istemci, ekran, windows };
}

const ortalama = (d: readonly number[]): number | undefined => (d.length === 0 ? undefined : d.reduce((a, b) => a + b, 0) / d.length);

// Süreler: dosya -> ms. Ölçüsü olmayan dosya klasöründeki ölçülmüş dosyaların ortalamasıdır, klasörde ölçü yoksa bilinenlerin
// ortalaması; hiç ölçü yoksa her dosya 1 sayılır (sayıyla bölme). Boyut kullanılmaz: döngüyle test üreten 1-3 KB'lık dosyalar
// 5-8 dk sürüyor (ölçü 27.12; 5308). Ölçü yoksa ek yük de sayılmaz; birimi başkadır.
export function bol(dosyalar: readonly string[], parcaSayisi: number, sureler: ReadonlyMap<string, number> = new Map(), ilkParcaEkYuku = 0): string[][] {
  const n = Math.max(1, Math.min(parcaSayisi, dosyalar.length));
  const klasorler = new Map<string, number[]>();
  // Bütün ölçülerden: daraltılmış koşuda klasörün ölçülmüş dosyaları seçilmemiş olabilir.
  for (const [d, s] of sureler) klasorler.set(posix.dirname(d), [...(klasorler.get(posix.dirname(d)) ?? []), s]);
  const genel = ortalama([...klasorler.values()].flat());
  const agirlik = (d: string): number => sureler.get(d) ?? ortalama(klasorler.get(posix.dirname(d)) ?? []) ?? genel ?? 1;
  // En uzun iş önce, o an en hafif parçaya (LPT). Eşitlikte ad sırası: her makinede aynı plan çıkar.
  const sirali = [...dosyalar].sort((a, b) => agirlik(b) - agirlik(a) || (a < b ? -1 : a > b ? 1 : 0));
  const parcalar = Array.from({ length: n }, (_, i) => ({ toplam: i === 0 && genel !== undefined ? ilkParcaEkYuku : 0, dosyalar: [] as string[] }));
  // Ek yük az dosyalı koşuda ilk parçayı boş bırakırdı, boş parça kırmızıdır: en hafif dosya baştan onundur.
  const ilk = parcalar[0]!;
  const enHafif = ilk.toplam > 0 ? sirali.pop() : undefined;
  if (enHafif !== undefined) { ilk.dosyalar.push(enHafif); ilk.toplam += agirlik(enHafif); }
  for (const d of sirali) {
    let hafif = parcalar[0]!;
    for (const p of parcalar) if (p.toplam < hafif.toplam) hafif = p;
    hafif.dosyalar.push(d);
    hafif.toplam += agirlik(d);
  }
  // Parça listesi ağırdan hafife yazılır: koşucu bu sırayla başlatır, uzun dosya sona kalmaz (araclar/test-sirali.ts).
  const yer = new Map(sirali.map((d, i) => [d, i]));
  return parcalar.map((p) => [...p.dosyalar].sort((a, b) => (yer.get(a) ?? sirali.length) - (yer.get(b) ?? sirali.length)));
}

// Playwright json raporu: dosya başına bütün genişliklerdeki test sürelerinin toplamı. Süre en üstteki takımın dosyasına yazılır:
// testin kendi `file` alanı tanımlandığı yerdir, ortak yardımcıda tanımlanan test (gosterim-testleri.ts) koşan dosyayı göstermez.
interface PwTakim { file?: string; suites?: PwTakim[]; specs?: { tests?: { results?: { duration?: number }[] }[] }[] }
export function ekranSureleri(rapor: { suites?: PwTakim[] }): Record<string, number> {
  const sonuc = new Map<string, number>();
  const gez = (t: PwTakim, yol: string): void => {
    for (const s of t.specs ?? []) for (const test of s.tests ?? []) for (const r of test.results ?? []) sonuc.set(yol, (sonuc.get(yol) ?? 0) + (r.duration ?? 0));
    for (const alt of t.suites ?? []) gez(alt, yol);
  };
  for (const t of rapor.suites ?? []) if (t.file !== undefined) gez(t, posix.join('ekran-testleri', t.file.replaceAll('\\', '/')));
  return Object.fromEntries(sirala(sonuc.keys()).map((d) => [d, Math.round(sonuc.get(d)!)]));
}

export type Sureler = Partial<Record<Is, Record<string, number>>>;

// Bir parçanın ölçüsü: hepsi aynı makinede, bir arada ölçülmüş dosyalar.
export interface ParcaOlcusu { is: Is; olcu: Record<string, number> }

const ORTAK_DOSYA_ALT_SINIRI = 3;

// Parçanın koştuğu makinenin yavaşlığı: dosyaların yeni/eski oranlarının ortancası. Toplamdan alınmaz; gerçekten ağırlaşan tek dosya
// toplamı büyütüp makineyi yavaş gösterir, kendisi ağırlaşmamış, yanındakiler hafiflemiş sayılırdı. Az dosyada ikisi ayırt edilemez.
function makineOrani(eski: Record<string, number>, olcu: Record<string, number>): number {
  const oranlar = Object.entries(olcu).filter(([d, sure]) => sure > 0 && (eski[d] ?? 0) > 0).map(([d, sure]) => sure / eski[d]!).sort((x, y) => x - y);
  if (oranlar.length < ORTAK_DOSYA_ALT_SINIRI) return 1;
  const orta = oranlar.length >> 1;
  return oranlar.length % 2 === 1 ? oranlar[orta]! : (oranlar[orta - 1]! + oranlar[orta]!) / 2;
}

// Makineler aynı testi 0,75-1,24 kat arasında sürede koşar (5567): yavaş makinede ölçülen dosya olduğundan ağır sanılırsa bölme bozulur.
// Bu yüzden ölçü, parçasının makine oranına bölünür ve eskisiyle ortalanır. Bu koşuda ölçülmeyen dosyanın eski ölçüsü kalır.
export function sureleriBirlestir(eski: Sureler, parcalar: readonly ParcaOlcusu[]): Sureler {
  const sonuc: Sureler = {};
  for (const is of ISLER) {
    const once = eski[is] ?? {};
    const birlesik = { ...once };
    for (const p of parcalar.filter((x) => x.is === is)) {
      const oran = makineOrani(once, p.olcu);
      for (const [dosya, sure] of Object.entries(p.olcu)) {
        const onceki = once[dosya] ?? 0;
        birlesik[dosya] = Math.round(onceki > 0 ? (onceki + sure / oran) / 2 : sure / oran);
      }
    }
    if (Object.keys(birlesik).length > 0) sonuc[is] = birlesik;
  }
  return sonuc;
}

export interface Plan { is: Is; parcalar: string[][] }

export function planKur(secim: Secim, acik: Readonly<Record<Is, boolean>>, sureler: Sureler): Plan[] {
  return ISLER.filter((is) => acik[is] && secim[is].length > 0)
    .map((is) => ({ is, parcalar: bol(secim[is], PARCA[is], new Map(Object.entries(sureler[is] ?? {})), ILK_PARCA_EK_YUKU_MS[is]) }));
}

const jsonOku = <T>(yol: string, bos: T): T => (existsSync(yol) ? JSON.parse(readFileSync(yol, 'utf8')) as T : bos);

async function planKomutu(argv: string[], kok: string): Promise<void> {
  const arg = (ad: string): string | undefined => { const i = argv.indexOf(ad); return i < 0 ? undefined : argv[i + 1]; };
  const cikti = arg('--cikti');
  const olay = arg('--olay') ?? '';
  if (cikti === undefined) throw new Error('Kullanım: node araclar/ci-plan.ts plan --olay <olay> --cikti <klasör> [--sureler <json>] < değişenler');
  const acik: Record<Is, boolean> = {
    sunucu: process.env['SUNUCU'] === 'true', istemci: process.env['ISTEMCI'] === 'true',
    ekran: process.env['EKRAN'] === 'true', windows: process.env['SUNUCU'] === 'true',
  };
  const tum = tumDosyalar(kok);
  let secim = tum;
  if (olay === 'pull_request') {
    const degisenler = readFileSync(0, 'utf8').split(/\r?\n/).map((s) => posix.normalize(s.trim())).filter((s) => s !== '' && s !== '.');
    if (degisenler.length > 0) {
      const istemciModulleri = new Set(globSync('istemci/src/moduller/*/', { cwd: kok }).map((d) => posix.basename(d.replaceAll('\\', '/'))));
      const kaynaklar = await kaynaklariOku(kok);
      secim = secimHesapla({
        degisenler, tum, istemciModulleri, onYuklemeDegisti: onYuklemeyeUlasir(degisenler, tersIthaller(kaynaklar)),
        // Ekran testi ithal grafiğinde değildir; etkiye verilirse "bilinmeyen" sayılır ve her şeyi koşturur. Seçimi aşağıdadır.
        etki: etkiHesapla(kaynaklar, await kablolamaOku(kok), degisenler.filter((d) => !EKRAN_TESTI.test(d))),
        ekranIcerikleri: new Map(tum.ekran.map((d) => [d, readFileSync(join(kok, d), 'utf8')])),
        sunucuIcerikleri: new Map(tum.sunucu.map((d) => [d, readFileSync(join(kok, d), 'utf8')])),
      });
    }
  }
  const sureler = jsonOku<Sureler>(arg('--sureler') ?? '', {});
  const plan = planKur(secim, acik, sureler);
  mkdirSync(cikti, { recursive: true });
  const satirlar: string[] = [];
  for (const is of ISLER) {
    const p = plan.find((x) => x.is === is);
    p?.parcalar.forEach((dosyalar, i) => writeFileSync(join(cikti, `${is}-${String(i + 1)}.txt`), `${dosyalar.join('\n')}\n`));
    const tamMi = p !== undefined && secim[is].length === tum[is].length;
    console.error(`${is}: ${p === undefined ? 'koşmaz' : `${String(secim[is].length)}/${String(tum[is].length)} dosya, ${String(p.parcalar.length)} parça${tamMi ? '' : ' (daraltıldı)'}`}`);
    satirlar.push(`${is}=${String(p !== undefined)}`, `${is}_matris=${JSON.stringify(p === undefined ? [1] : p.parcalar.map((_, i) => i + 1))}`);
  }
  console.log(satirlar.join('\n'));
}

const dogrudanKosuyor = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

// plan: değişen dosyaları standart girdiden okur, parça listelerini klasöre, iş çıktılarını standart çıktıya yazar.
// ekran-sure <playwright json> <çıktı>: playwright raporunu dosya süresine çevirir.
// birlestir <eski json> <çıktı> <is=ölçü.json>...: süreleri birleştirir; her ölçü dosyası bir parçadır.
if (dogrudanKosuyor) {
  const kok = fileURLToPath(new URL('../', import.meta.url));
  const [komut, ...geri] = process.argv.slice(2);
  try {
    if (komut === 'plan') await planKomutu(geri, kok);
    else if (komut === 'ekran-sure' && geri.length === 2) {
      writeFileSync(geri[1]!, `${JSON.stringify(ekranSureleri(jsonOku(geri[0]!, {})))}\n`);
    } else if (komut === 'birlestir' && geri.length >= 2) {
      const parcalar: ParcaOlcusu[] = [];
      for (const a of geri.slice(2)) {
        const [is, yol] = a.split('=') as [Is, string];
        if (!ISLER.includes(is)) throw new Error(`Bilinmeyen iş: ${is}`);
        parcalar.push({ is, olcu: jsonOku<Record<string, number>>(yol, {}) });
      }
      writeFileSync(geri[1]!, `${JSON.stringify(sureleriBirlestir(jsonOku<Sureler>(geri[0]!, {}), parcalar))}\n`);
    } else {
      throw new Error('Kullanım: node araclar/ci-plan.ts plan|ekran-sure|birlestir ...');
    }
  } catch (hata) {
    console.error((hata as Error).message);
    process.exit(1);
  }
}
