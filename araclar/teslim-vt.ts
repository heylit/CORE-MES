import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, chownSync, existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { bol, type Sureler } from './ci-plan.ts';
import { kabuksuzArgv } from './paket-bin.ts';
import { ekranTarayicisiSec, secimSatiri } from './ekran-tarayicisi.ts';
import { devirMetni, EKRAN_SINIRI, ekranAdimlari, ekranOrtami, ekranSecimiOku, korumaDenetimiKos, korumaSatirlari, rotaHaritasi, yerelEkranSecimi } from './teslim-ci-adimlari.ts';
import { araAc, araAdimi, araAdimiMi, araAnahtari, araBitir, type AraKaydi, araSureDoldu, dosyaSatirlari, yarimSureMs } from './teslim-ara.ts';
import { agirTestSatirlari, dosyaSureMetni, type GrupSuresi, sureleriOku, sureRaporuEkle } from './teslim-agir-test.ts';
import { depoKaynaklari, komsuModuller } from './teslim-kontrolleri.ts';
import { eslikAdimlari } from './teslim-eslik.ts';
import { kilitAl, kilitBirak, modulTestKomutlari, YANINDA_DOSYASI, yanindaBasla, yanindaEkle, yanindaSatiri, yanindaSayisi, yandakileriUyar } from './test-modul.ts';
import { dosyaBulucu, karisikAdim, karisikKos, SIRA_TOHUMU_DEGISKENI, siraTohumlari } from './teslim-sira.ts';

// Teslim kapısının veritabanlı denemesi (2329-1 b): yama güncel ana dala uygulanır, yazarın kendi veritabanlarından ayrı,
// yalnız test veritabanı olan yeni bir PostgreSQL kümesinde değişen yerlerin testleri ve boş veritabanına bütün göçler koşar.
// CI'da yeşil, yerelde kırmızı farkının iki kaynağı buydu: yazarda var olan asıl veritabanı (2306) ve PostgreSQL sürümü (1765).
// Sonuç teslim klasörüne VT-SONUC.md olarak yazılır; düz `teslim-denetle` yalnız onu okur, kod çalıştırmaz.

export const SONUC_DOSYASI = 'VT-SONUC.md';
// Süreli deneme (5553) başlarken eski belge buraya alınır: kapı yarım denemeyi eski yeşille geçirmesin, artımlı tur tabanını yitirmesin.
export const ESKI_SONUC_DOSYASI = 'VT-SONUC.eski.md';
// Kırmızı adımların tam çıktısı; geçici ağaç silinince başka kopyası kalmaz (5329).
export const KIRMIZI_DOSYASI = 'VT-KIRMIZI.log';
// Son denemede koşan sunucu test dosyaları ve süreleri, en uzunu önce (5336).
export const DOSYA_SURE_DOSYASI = 'VT-DOSYA-SURE.tsv';
export const HEDEF_PG = 18;

export interface VtSonuc {
  pg: number | null;
  yamalar: string[];
  gecti: boolean;
  // Teslim başka teslimin üstüne kurulduysa önce uygulanan teslimlerin yamaları (3046 a); yoksa boş ya da yok.
  dayanak?: string[];
  // Küme ve göç adımı atlandıysa true (3221 a); PostgreSQL sürümü o zaman bilinmez.
  kisa?: boolean;
  // Çekme isteği koruma denetimi bu denemede koştuysa true (3932 a); eski sonuç dosyasında yoktur.
  koruma?: boolean;
  // 4237: hızlı kipte rastgele sıra tekrarı yerelde koşmaz (CI'da koşar); tam kipte koşar. Eski sonuçta yoktur.
  kip?: 'hizli' | 'tam';
  // Denemenin başı ve sonu (ISO); yerel deneme süresi aşama ölçümüne girer (4237-3).
  baslangic?: string;
  bitis?: string;
  // 5393: sürdürülen yarım denemelerin süresi; toplam süreye katılır, başlığa yazılmaz.
  yarimMs?: number;
  // 4237-2: denemenin tabanı ve değişen her dosyanın uygulanmış ağaçtaki blob'u (silinen "-"); sonraki tur yalnız farkı dener.
  taban?: string;
  ozet?: Record<string, string>;
}

export interface VtBulgu { duzey: 'kirmizi' | 'uyari'; etiket: string; mesaj: string }

export function sonucMetni(s: VtSonuc, ayrinti: readonly string[]): string {
  return [
    '<!-- vt-sonuc',
    `pg: ${s.pg === null ? '?' : String(s.pg)}`,
    `yamalar: ${s.yamalar.join(', ')}`,
    ...(s.dayanak?.length ? [`dayanak: ${s.dayanak.join(', ')}`] : []),
    ...(s.kisa ? ['kisa: evet'] : []),
    ...(s.koruma ? ['koruma: evet'] : []),
    ...(s.kip ? [`kip: ${s.kip}`] : []),
    ...(s.baslangic ? [`baslangic: ${s.baslangic}`] : []),
    ...(s.bitis ? [`bitis: ${s.bitis}`] : []),
    ...(s.taban ? [`taban: ${s.taban}`] : []),
    ...(s.ozet && Object.keys(s.ozet).length ? [`ozet: ${Object.entries(s.ozet).sort(([a], [b]) => a.localeCompare(b)).map(([f, b]) => `${ozetAdi(f)}=${b}`).join(' ')}`] : []),
    `sonuc: ${s.gecti ? 'gecti' : 'kirmizi'}`,
    '-->',
    '',
    `# Veritabanlı teslim denemesi (${s.gecti ? 'GEÇTİ' : 'KIRMIZI'})`,
    '',
    ...ayrinti,
    '',
  ].join('\n');
}

export function sonucOku(metin: string): VtSonuc | null {
  const blok = /<!--\s*vt-sonuc\s*\n([\s\S]*?)-->/.exec(metin)?.[1];
  if (blok === undefined) return null;
  const alan = (ad: string): string => new RegExp(`^[ \\t]*${ad}[ \\t]*:[ \\t]*(.*)$`, 'm').exec(blok)?.[1]?.trim() ?? '';
  const pg = Number.parseInt(alan('pg'), 10);
  const dayanak = alan('dayanak').split(',').map((s) => s.trim()).filter(Boolean);
  return {
    pg: Number.isInteger(pg) ? pg : null,
    yamalar: alan('yamalar').split(',').map((s) => s.trim()).filter(Boolean),
    gecti: alan('sonuc') === 'gecti',
    ...(dayanak.length ? { dayanak } : {}),
    ...(alan('kisa') === 'evet' ? { kisa: true } : {}),
    ...(alan('koruma') === 'evet' ? { koruma: true } : {}),
    ...(alan('kip') === 'hizli' || alan('kip') === 'tam' ? { kip: alan('kip') as 'hizli' | 'tam' } : {}),
    ...(alan('baslangic') ? { baslangic: alan('baslangic') } : {}),
    ...(alan('bitis') ? { bitis: alan('bitis') } : {}),
    ...(alan('taban') ? { taban: alan('taban') } : {}),
    ...(alan('ozet') ? { ozet: Object.fromEntries(alan('ozet').split(/\s+/).map((x) => [decodeURIComponent(x.slice(0, x.lastIndexOf('='))), x.slice(x.lastIndexOf('=') + 1)])) } : {}),
  };
}

// 4237-2: bakış turundan sonra yalnız önceki yeşil denemeden beri değişen dosyalar denenir. Önceki deneme yeşil değilse,
// tabanı farklıysa (ana dal birleştirildi) ya da özeti yoksa tam plan koşar (null). Yamanın artık dokunmadığı dosya da
// değişmiş sayılır: içeriği tabana döndü.
// Özet satırı boşlukla bölünür: yoldaki boşluk ve yüzde işareti kodlanır (okurken decodeURIComponent).
const ozetAdi = (f: string): string => f.replaceAll('%', '%25').replaceAll(' ', '%20').replaceAll('=', '%3D');

// Artımlı turda yalnız değişen yer koşar; teslim kontrolü ise modül ve komşu testlerini VT-SONUC.md'deki "GEÇTİ test:modul"
// satırlarından okur. Önceki yeşil turda geçen ve bu turda koşmayan modül adımları "· önceki tur" ekiyle taşınır; bu turda
// koşan (sonucu ne olursa olsun) taşınmaz. Önceki tur da taşınmış satır içerebilir: ek bir kez yazılır.
const MODUL_SATIRI = /^GEÇTİ\s+test:modul ([a-z0-9-]+) \((sunucu|istemci)\)/;
export function oncekiTurSatirlari(oncekiMetin: string | null, buTur: readonly string[]): string[] {
  if (!oncekiMetin) return [];
  const anahtar = (s: string): string | null => {
    const m = /^\S+\s+test:modul ([a-z0-9-]+) \((sunucu|istemci)\)/.exec(s);
    return m ? `${m[1] ?? ''} ${m[2] ?? ''}` : null;
  };
  const kosan = new Set(buTur.map(anahtar).filter((a): a is string => a !== null));
  const sonuc: string[] = [];
  for (const s of oncekiMetin.split('\n')) {
    const a = MODUL_SATIRI.test(s) ? anahtar(s) : null;
    if (!a || kosan.has(a)) continue;
    kosan.add(a);
    sonuc.push(s.endsWith(' · önceki tur') ? s : `${s} · önceki tur`);
  }
  return sonuc;
}

export function artimliDosyalar(onceki: VtSonuc | null, taban: string, ozet: Readonly<Record<string, string>>): string[] | null {
  if (!onceki?.gecti || onceki.taban !== taban || !onceki.ozet) return null;
  const eski = onceki.ozet;
  return [...new Set([...Object.keys(ozet), ...Object.keys(eski)])].filter((f) => eski[f] !== ozet[f]).sort();
}

// Uygulanmış ağaçta dosyanın blob kimliği; ağaçta yoksa (silinmiş) "-".
export function dosyaOzeti(agac: string, dosyalar: readonly string[]): Record<string, string> {
  const ozet: Record<string, string> = Object.fromEntries(dosyalar.map((f) => [f, '-']));
  if (dosyalar.length === 0) return ozet;
  const r = spawnSync('git', ['-c', 'core.quotePath=false', 'ls-tree', 'HEAD', '--', ...dosyalar], { cwd: agac, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  for (const s of (r.stdout ?? '').split('\n')) {
    const m = /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(s);
    if (m?.[1] && m[2]) ozet[m[2]] = m[1];
  }
  return ozet;
}

// Yalnız istemci kaynağı değişen teslimde veritabanına dokunan bir şey yoktur: küme ve göç adımı atlanır, testler koşar (3221 a).
// İzin listesidir: tanınmayan her yol (ekran testleri, sunucu, paylaşılan, göç, yapılandırma, paket, araç) tam denemeye düşer.
// Yeniden adlandırmada yama eski ve yeni yolu birlikte verir; ikisi de bu klasörde olmalıdır.
export const KISA_YOL_KOKU = 'istemci/src/';
export function veritabanisizMi(dosyalar: readonly string[]): boolean {
  return dosyalar.length > 0 && dosyalar.every((f) => f.startsWith(KISA_YOL_KOKU) && !f.includes('..'));
}

// Kısa yol, modülün sunucu testlerini yerelde koşmaz. Bazı sunucu testleri istemci kaynağını okur (ör. iki tarafın aynı
// kuralı taşıdığını karşılaştıran testler); o modülde istemci değişikliği sunucu testini kırabilir, bu yüzden tam deneme koşar.
// Dosya değil modül düzeyinde bakılır: test hangi dosyayı okursa okusun modülün bütün istemci değişiklikleri tam denenir.
export function kisaYolKarari(dosyalar: readonly string[], bakanTestler: (modul: string) => readonly string[]): { kisa: boolean; neden: string | null } {
  if (!veritabanisizMi(dosyalar)) return { kisa: false, neden: null };
  const moduller = new Set<string>();
  for (const f of dosyalar) {
    const m = /^istemci\/src\/moduller\/([a-z][a-z0-9-]*)\//.exec(f);
    // Modül dışı istemci dosyasının (ortak, kabuk) test planı boştur: kısa yol hiç test koşmadan yeşil derdi.
    if (!m?.[1]) return { kisa: false, neden: `modül dışı istemci dosyası için koşulacak modül testi yok (${f})` };
    moduller.add(m[1]);
  }
  for (const ad of [...moduller].sort()) {
    const [ilk] = bakanTestler(ad);
    if (ilk) return { kisa: false, neden: `${ad} modülünün sunucu testi istemci kaynağına bakıyor (${ilk})` };
  }
  return { kisa: true, neden: null };
}

// Modülün, metninde istemci kaynak yolu geçen sunucu testleri; ana dalın o anki hâlinden okunur (kısa yol adayı yama sunucuya dokunmaz).
// Git okuyamazsa boş dönmez: bilinmeyen durum tam denemeye düşer.
export function istemciyeBakanSunucuTestleri(kok: string, dal: string, modul: string): string[] {
  const r = spawnSync('git', ['grep', '-l', '-F', '-e', KISA_YOL_KOKU.replace(/\/$/, ''), dal, '--', `sunucu/moduller/${modul}/`], { cwd: kok, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.status === 1) return [];
  if (r.status !== 0) return [`git grep okunamadı: ${(r.stderr ?? '').trim().split('\n')[0] ?? ''}`];
  return (r.stdout ?? '').split('\n').map((s) => s.slice(dal.length + 1)).filter((s) => /\.test\.tsx?$/.test(s)).sort();
}

// 5102 (D42): sunucu, paylaşılan, göç ya da araç dosyası olmayan dilimde modülün sunucu testlerini yalnız istemciyi okuyanlar etkiler;
// tam test paketin CI'ında koşar. İzin listesidir: tanınmayan her yol tam plana düşer.
export function ekranDilimiMi(dosyalar: readonly string[]): boolean {
  return dosyalar.length > 0 && dosyalar.every((f) => /^(?:istemci|ekran-testleri)\//.test(f) && !f.includes('..'));
}

const kaynakOku = (agac: string, ...desenler: string[]): Map<string, string> =>
  new Map(desenler.flatMap((x) => globSync(x, { cwd: agac })).map((d) => d.replaceAll('\\', '/')).sort().map((d) => [d, readFileSync(join(agac, d), 'utf8')]));

const ITHAL_YOLU = /(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g;
// Verilen dosyalar ve onları doğrudan ya da dolaylı ithal edenler.
function ithalEdenlerle(baslangic: Iterable<string>, kaynaklar: ReadonlyMap<string, string>): Set<string> {
  const etkilenen = new Set(baslangic);
  for (let once = -1; once !== etkilenen.size;) {
    once = etkilenen.size;
    for (const [f, metin] of kaynaklar) {
      if ([...metin.matchAll(ITHAL_YOLU)].some((m) => etkilenen.has(posix.join(posix.dirname(f), m[1] ?? '')))) etkilenen.add(f);
    }
  }
  return etkilenen;
}

// Metninde istemci kaynağı geçen sunucu ve paylaşılan testleri; değişen modüle göre süzülmez, bir modülün testi başka modülün istemci
// dosyasını okuyabilir (stok.test.ts reçete-rota'nınkini). Ekran testi klasöründe test olmayan dosya değişince onu okuyanlar da girer.
// Okuyan dosya testsiz ortak dosya olabilir (*-ortak.test.ts): onu ithal eden testler de koşar. Boş liste desenin bozulduğunu gösterir.
export function ekraniOkuyanTestler(agac: string, dosyalar: readonly string[]): string[] {
  const kokler = ['istemci', ...(dosyalar.some((f) => f.startsWith('ekran-testleri/') && !f.endsWith('.spec.ts')) ? ['ekran-testleri'] : [])];
  const testler = kaynakOku(agac, 'sunucu/**/*.test.ts', 'paylasilan/**/*.test.ts');
  const okuyan = [...testler].filter(([, metin]) => kokler.some((k) => metin.includes(`${k}/`) || metin.includes(`'${k}'`))).map(([d]) => d);
  if (okuyan.length === 0) throw new Error('istemciyi okuyan sunucu testi bulunamadı; desen (ekraniOkuyanTestler) klasör yapısına uymuyor');
  return [...ithalEdenlerle(okuyan, testler)].sort();
}

// Benzetim klasörünün kendi testleri sunucu testleriyle koşar (test-sunucu.ts); yalnız o klasör değişince eklenir.
export const BENZETIM_KOKU = 'ekran-testleri/benzetim/';

// Yalnız ekran diliminde koşan ekran testleri. Değişen yardımcıyı (ortak.ts, *.veri.ts) ithal eden test de değişmiş sayılır; modüle bağlı
// olanlarla toplam sınırı aşarsa önce bağlılar, yetmezse ithal edenler CI'ya kalır ve adları yazılır.
export const EKRAN_DILIMI_SINIRI = 8;
export function ekranDilimiTestleri(degisenler: readonly string[], kaynaklar: ReadonlyMap<string, string>, bagli: readonly string[], sinir = EKRAN_DILIMI_SINIRI): { kosan: string[]; kalan: string[] } {
  const testMi = (f: string): boolean => /^ekran-testleri\/[^/]+\.spec\.ts$/.test(f);
  const etkilenen = ithalEdenlerle(degisenler.filter((f) => f.startsWith('ekran-testleri/')), kaynaklar);
  const degisen = degisenler.filter((f) => testMi(f) && kaynaklar.has(f));
  const ithalEden = [...etkilenen].filter((f) => testMi(f) && kaynaklar.has(f));
  const hepsi = [...new Set([...ithalEden, ...bagli])];
  const kosan = [hepsi, ithalEden].find((k) => k.length <= sinir) ?? degisen;
  return { kosan: [...kosan].sort(), kalan: hepsi.filter((f) => !kosan.includes(f)).sort() };
}

function ekranDilimiSecimi(agac: string, degisenler: readonly string[]): { kosan: string[]; kalan: string[] } {
  const kaynaklar = kaynakOku(agac, 'ekran-testleri/**/*.ts');
  const moduller = new Set(globSync('istemci/src/moduller/*/', { cwd: agac }).map((d) => basename(d)));
  const rotalar = new Map([...kaynakOku(agac, 'istemci/src/moduller/*/rotalar.tsx')].map(([d, m]) => [d.split('/')[3] ?? '', m]));
  const testler = new Map([...kaynaklar].filter(([d]) => /^ekran-testleri\/[^/]+\.spec\.ts$/.test(d)));
  return ekranDilimiTestleri(degisenler, kaynaklar, yerelEkranSecimi(degisenler, testler, moduller, rotaHaritasi(rotalar), Infinity).dosyalar);
}

export function okuyanTestAdimi(testler: readonly string[]): TestAdimi[] {
  return testler.length === 0 ? [] : [{ ad: `ekranı okuyan sunucu testleri (${String(testler.length)} dosya)`, argv: [...NODE_TEST, ...testler] }];
}

// Yazar ortamında PostgreSQL 18 bulunmayabilir (2340: konteynerde kurulamıyor). Temiz küme zorunludur, sürüm farkı
// uyarıdır; PG18 denetimi CI'daki Linux işindedir.
export function vtDenetle(sonuc: VtSonuc | null, yamaShalari: readonly string[], dayanakShalari: readonly string[] = []): VtBulgu[] {
  const kos = 'npm run teslim-denetle -- --vt <klasör>';
  if (!sonuc) return [{ duzey: 'kirmizi', etiket: 'vt', mesaj: `${SONUC_DOSYASI} yok; temiz veritabanı denemesi koşulmamış (${kos})` }];
  const b: VtBulgu[] = [];
  const farkli = yamaShalari.length !== sonuc.yamalar.length || yamaShalari.some((s) => !sonuc.yamalar.includes(s));
  if (farkli) b.push({ duzey: 'kirmizi', etiket: 'vt', mesaj: `${SONUC_DOSYASI} bugünkü yamalarla koşulmamış (sha farklı); yeniden koşun (${kos})` });
  else if (!sonuc.gecti) b.push({ duzey: 'kirmizi', etiket: 'vt', mesaj: `temiz veritabanı denemesi kırmızı (${SONUC_DOSYASI})` });
  // Dayanılan teslim yeniden yazıldıysa deneme eski hâliyle koşmuştur (3046 a).
  const eski = sonuc.dayanak ?? [];
  if (eski.length !== dayanakShalari.length || dayanakShalari.some((s) => !eski.includes(s))) {
    b.push({ duzey: 'kirmizi', etiket: 'vt-dayanak', mesaj: `${SONUC_DOSYASI} dayanılan teslimin bugünkü yamalarıyla koşmamış; yeniden koşun (${kos})` });
  }
  if (!sonuc.koruma) b.push({ duzey: 'uyari', etiket: 'vt-koruma', mesaj: `${SONUC_DOSYASI} koruma denetimi ve ekran testlerinden önceki araçla yazılmış; yeniden koşun (${kos})` });
  if (!sonuc.kisa && sonuc.pg !== HEDEF_PG) {
    b.push({ duzey: 'uyari', etiket: 'vt-pg', mesaj: `deneme PostgreSQL ${sonuc.pg === null ? '?' : String(sonuc.pg)} ile koştu; PG${String(HEDEF_PG)} farkı CI'da görülür` });
  }
  return b;
}

export interface PgKurulumu { bin: string; ana: number }

const sayiKlasorleri = (yol: string, oku: (y: string) => string[]): number[] => {
  try {
    return oku(yol).map((a) => /^(\d+)(\.\d+)?$/.exec(a)?.[1]).filter((a): a is string => a !== undefined).map(Number);
  } catch {
    return [];
  }
};

// PostgreSQL ikili klasörü: TMIV2_TESLIM_PG_BIN verildiyse o, yoksa bilinen kurulum yerlerinden en yeni sürüm.
export function pgBinBul(
  ortam: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  oku: (yol: string) => string[] = (y) => readdirSync(y),
  varMi: (yol: string) => boolean = existsSync,
  surumOku: (initdb: string) => string = (y) => execFileSync(y, ['--version'], { encoding: 'utf8' }),
): PgKurulumu | null {
  const exe = platform === 'win32' ? '.exe' : '';
  const surum = (bin: string): number | null => {
    const initdb = join(bin, `initdb${exe}`);
    if (!varMi(initdb)) return null;
    const m = /(\d+)(?:\.\d+)?/.exec(surumOku(initdb));
    return m?.[1] ? Number(m[1]) : null;
  };
  const verilen = ortam['TMIV2_TESLIM_PG_BIN']?.trim();
  if (verilen) {
    const ana = surum(verilen);
    return ana === null ? null : { bin: verilen, ana };
  }
  const kokler = platform === 'win32'
    ? [ortam['ProgramFiles'], ortam['ProgramW6432'], 'C:\\'].filter((k): k is string => Boolean(k)).map((k) => join(k, 'PostgreSQL'))
    : ['/usr/lib/postgresql'];
  const adaylar = kokler.flatMap((k) => sayiKlasorleri(k, oku).map((n) => ({ n, bin: join(k, String(n), 'bin') })));
  if (platform !== 'win32') adaylar.push(...sayiKlasorleri('/usr', (y) => oku(y).map((a) => /^pgsql-(\d+)$/.exec(a)?.[1] ?? '')).map((n) => ({ n, bin: `/usr/pgsql-${String(n)}/bin` })));
  for (const a of adaylar.sort((x, y) => y.n - x.n)) {
    const ana = surum(a.bin);
    if (ana !== null) return { bin: a.bin, ana };
  }
  return null;
}

// CI'daki atılacak test sunucusunun ayarları (kontrol.yml): diske yazma beklenmez. Bağlantı sınırı CI'daki gibi yalnız ekran
// testlerinde yükselir (dört sunucu varsayılan 100'e sığmaz): sınır kilit tablosunu da büyütür, sunucu testleri ve göçler
// yükseltilmiş sınırla koşsaydı çok nesne kilitleyen göç yazarda geçer, CI'da "out of shared memory" ile düşerdi (5278).
export function kumeSecenekleri(port: number, kume: string, ekran: boolean, platform: NodeJS.Platform = process.platform): string[] {
  return [
    `-p ${String(port)}`, '-c listen_addresses=127.0.0.1', '-c fsync=off', '-c synchronous_commit=off', '-c full_page_writes=off', '-c max_wal_size=4GB',
    ...(ekran ? ['-c max_connections=300'] : []), ...(platform === 'win32' ? [] : [`-k ${kume}`]),
  ];
}

export interface TestAdimi { ad: string; argv: string[] }

// Tip denetimi (3864 a): `npm run tip`'in projeleri, yamanın dokunduğu yere göre. #2561 yerelde --vt ile yeşil, CI'da istemci
// tipinde kırmızıydı: test planı tsc koşmuyordu. Proje listesi package.json "tip" betiğinden okunur ki yeni proje kaçmasın;
// eşleme tablosunda olmayan proje her kodlu yamada koşar. Paylaşılan, paket ya da kökteki yapılandırma değişince hepsi koşar.
const TSC = 'node_modules/typescript7/bin/tsc';
const KOD = /\.(?:ts|tsx|mts|cts|js|mjs|cjs|json)$/;
const HEPSI = (f: string): boolean => f.startsWith('paylasilan/') || !f.includes('/');
// Projeler arası ithal de sayılır: sunucu testleri arkon/web'i, arkon istemci/src/ortak'ı, ekran testleri sunucu/cekirdek'i ve
// araclar/karantina.ts'i ithal eder; bunlardan biri değişince ithal eden proje de koşar.
const PROJE_ALANI: Readonly<Record<string, (f: string) => boolean>> = {
  sunucu: (f) => f.startsWith('sunucu/') || f.startsWith('araclar/') || f.startsWith('arkon/') || f.startsWith('istemci/src/'),
  'sunucu/moduller/plan/motor': (f) => f.startsWith('sunucu/moduller/plan/motor/'),
  istemci: (f) => f.startsWith('istemci/') || f.startsWith('arkon/') || f === 'araclar/karantina.ts',
  'arkon/web': (f) => f.startsWith('arkon/') || f.startsWith('istemci/src/ortak/'),
  'arkon/web/tsconfig.core.json': (f) => f.startsWith('arkon/') || f.startsWith('istemci/src/ortak/'),
  'ekran-testleri': (f) => f.startsWith('ekran-testleri/') || f.startsWith('sunucu/cekirdek/') || f === 'araclar/karantina.ts',
};

export function tipProjeleri(tipBetigi: string): string[] {
  return [...tipBetigi.matchAll(/\btsc\s+-p\s+(\S+)/g)].map((m) => m[1] ?? '').filter((p) => p !== '');
}

export function tipPlani(dosyalar: readonly string[], projeler: readonly string[]): TestAdimi[] {
  const kod = dosyalar.filter((f) => KOD.test(f));
  if (kod.length === 0) return [];
  const hepsi = kod.some(HEPSI);
  return projeler
    .filter((p) => {
      const alan = PROJE_ALANI[p];
      return hepsi || alan === undefined || kod.some(alan);
    })
    .map((p) => ({ ad: `tip denetimi (${p})`, argv: ['node', TSC, '-p', p, '--singleThreaded'] }));
}

// Şablonla dosya kurulumu ucuzlayınca darboğaz testlerin kendisidir; 4 çekirdekli kapta 6 eşzamanlı dosya, node varsayılanından
// (çekirdek - 1) hızlıydı (4671 ölçümü: stok 5:18 -> 3:58 dk). Komut kendi değerini verdiyse dokunulmaz.
export const VT_ESZAMANLI = 6;
export const eszamanliEkle = (argv: readonly string[]): string[] =>
  argv.includes('--test') && !argv.some((x) => x.startsWith('--test-concurrency'))
    ? argv.flatMap((x) => (x === '--test' ? [x, `--test-concurrency=${String(VT_ESZAMANLI)}`] : [x]))
    : [...argv];

const NODE_TEST = ['node', '--import', './araclar/ortam-yukle-goc.ts', '--import', './araclar/kablolama-yukle.ts', '--test'];

// Değişen dosyalardan koşulacak testler: modül klasörü o modülün testleri (test:modul ile aynı tanım), çekirdek ve
// paylaşılan kendi testleri, araçta değişen dosyanın yanındaki test, değişen istemci CSS dosyalarında stylelint. Göçler ayrı adımda boş veritabanına uygulanır.
// Kısa yolda modülün sunucu testleri koşmaz: veritabanı ister. İstemci kaynağına bakan sunucu testi olan modül kısa yola girmez (kisaYolKarari; 3221 a).
const STYLELINT = 'node_modules/stylelint/bin/stylelint.mjs';
// 4237-1: değişen dosyayı ithal eden komşu modüllerin (komsuModuller, harita bağımlılığı) testleri de koşar; ad satırı
// "test:modul <ad> (taraf) · komşu" olur ve teslim kontrolünün komşu test şartını karşılar.
// 4253: eşlik tablosu (teslim-eslik.ts) değişen dosyaya bağlı, yalnız CI'da kırılan testleri ekler; içeriğe bakan satır için
// `icerikOku` uygulanmış ağaçtan okur, verilmezse içerik şartlı satır tetiklenmez.
// 5102 (D41): `kokTestleri` verilirse stoğun sunucu testleri koşan dilimde sunucu kökündeki ortak testlerin hepsi koşar: birden çok modülü
// birlikte sınarlar, düştükleri yoksa ancak pakette görülür.
export function testPlani(
  dosyalar: readonly string[], varMi: (yol: string) => boolean, yalnizIstemci = false, komsular: readonly string[] = [],
  icerikOku: (yol: string) => string | null = () => null, kokTestleri: readonly string[] = [],
): TestAdimi[] {
  const adimlar: TestAdimi[] = [];
  const moduller = new Set<string>();
  for (const f of dosyalar) {
    const m = /^(?:sunucu\/moduller|istemci\/src\/moduller)\/([a-z][a-z0-9-]*)\//.exec(f);
    if (m?.[1]) moduller.add(m[1]);
  }
  const komsu = [...new Set(komsular)].filter((m) => !moduller.has(m)).sort();
  for (const [ad, ek] of [...[...moduller].sort().map((m) => [m, ''] as const), ...komsu.map((m) => [m, ' · komşu'] as const)]) {
    for (const k of modulTestKomutlari(ad)) {
      if (varMi(k.klasor) && !(yalnizIstemci && k.taraf === 'sunucu')) adimlar.push({ ad: `test:modul ${ad} (${k.taraf})${ek}`, argv: k.komut === 'npx' ? k.argumanlar : [k.komut, ...k.argumanlar] });
    }
  }
  if (dosyalar.some((f) => f.startsWith('sunucu/cekirdek/'))) adimlar.push({ ad: 'çekirdek testleri', argv: [...NODE_TEST, 'sunucu/cekirdek/**/*.test.ts'] });
  if (dosyalar.some((f) => f.startsWith('paylasilan/'))) adimlar.push({ ad: 'paylaşılan testleri', argv: [...NODE_TEST, 'paylasilan/**/*.test.ts'] });
  // Araçta ve sunucu kökünde (akis-sagligi, kablolama) değişen dosyanın kendisi ya da yanındaki test koşar; kök sunucu testi
  // modül klasöründe olmadığı için modül adımına girmez (3872). Kök sunucu testi veritabanı ister, kısa yola girmez.
  const aracTestleri = new Set(dosyalar.filter((f) => /^araclar\/[^/]+\.ts$/.test(f) || (!yalnizIstemci && /^sunucu\/[^/]+\.ts$/.test(f)))
    .map((f) => (f.endsWith('.test.ts') ? f : f.replace(/\.ts$/, '.test.ts'))).filter(varMi));
  // Modül başına bağ dosyası (sunucu/kablolama/<modül>.ts) kablolamanın parçasıdır; onun testi koşar.
  if (!yalnizIstemci && dosyalar.some((f) => /^sunucu\/kablolama\/[^/]+\.ts$/.test(f)) && varMi('sunucu/kablolama.test.ts')) aracTestleri.add('sunucu/kablolama.test.ts');
  for (const t of [...aracTestleri].sort()) adimlar.push({ ad: t, argv: [...NODE_TEST, t] });
  const ortak = !yalnizIstemci && moduller.has('stok') ? kokTestleri.filter((t) => !aracTestleri.has(t)) : [];
  if (ortak.length > 0) adimlar.push({ ad: `ortak sunucu testleri (${String(ortak.length)} dosya)`, argv: [...NODE_TEST, ...ortak] });
  const cekirdek = adimlar.some((a) => a.ad === 'çekirdek testleri');
  const paylasilan = adimlar.some((a) => a.ad === 'paylaşılan testleri');
  const kosanModul = new Set([...moduller, ...komsu]);
  const kapsanan = (hedef: string): boolean => aracTestleri.has(hedef) || ortak.includes(hedef)
    || (cekirdek && hedef.startsWith('sunucu/cekirdek/'))
    || (paylasilan && hedef.startsWith('paylasilan/'))
    || (!yalnizIstemci && kosanModul.has(/^sunucu\/moduller\/([a-z][a-z0-9-]*)\//.exec(hedef)?.[1] ?? ''))
    || kosanModul.has(/^istemci\/src\/moduller\/([a-z][a-z0-9-]*)\//.exec(hedef)?.[1] ?? '');
  adimlar.push(...eslikAdimlari(dosyalar, varMi, icerikOku, kapsanan));
  // CI'daki `npm run lint:css` (istemci/**/*.css) yalnız değişen dosyalarda yerelde de koşar: kapanmamış blok gibi sözdizimi
  // hataları testlerden ve derlemeden geçebilir, yalnız CI'da yakalanırdı (3699). Silinen dosya varMi ile ayıklanır.
  const css = [...new Set(dosyalar.filter((f) => /^istemci\/.+\.css$/.test(f) && !f.includes('..')))].filter(varMi).sort();
  if (css.length > 0) adimlar.push({ ad: `stylelint (değişen CSS: ${String(css.length)} dosya)`, argv: ['node', STYLELINT, ...css] });
  return adimlar;
}

// Listesi elle tutulmaz: köke eklenen test kendiliğinden girer.
const kokTestleriBul = (agac: string): string[] => dosyaBulucu(agac)('sunucu/*.test.ts').map((d) => d.replaceAll('\\', '/')).sort();

// Denemenin ve GitHub koşusunun sunucu adımları aynı işlevden, aynı git farkından çıkar: iki liste ayrışamaz.
export function sunucuTestPlani(agac: string, taban: string): TestAdimi[] {
  const dosyalar = execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', taban, 'HEAD'], { cwd: agac, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
  return testPlani(dosyalar, (y) => existsSync(join(agac, y)), false, [], (y) => (existsSync(join(agac, y)) ? readFileSync(join(agac, y), 'utf8') : null), kokTestleriBul(agac)).filter(bulutAdimiMi);
}

const ISTEMCI_YAPILANDIRMASI = 'istemci/vite.config.ts';
// Klona yazılır, depoya girmez: içindeki yollar denemenin kendi makinesinden gelir.
export const VT_ISTEMCI_YAPILANDIRMASI = 'istemci/vite.vt-deneme.config.ts';

// Klonun node_modules'u ana ağaca bağlantıdır; Vite gerçek yola bakar ve kök dışındaki dosyayı (wasm ve çalışan `?url`
// ithalleri) "Denied ID" ile reddeder, testler yalancı kırmızı verir (2358). Sarmalayıcı depodaki yapılandırmayı olduğu gibi alır,
// izinli klasörlere yalnız klonu ve ana ağacın node_modules'unu ekler. Kendi listesini vermek Vite'ın varsayılanını
// (çalışma alanı kökü) kaldırdığından klon da listededir.
export function istemciSarmalayicisi(izinli: readonly string[]): string {
  return [
    "import taban from './vite.config.ts';",
    '',
    `const IZINLI: string[] = ${JSON.stringify(izinli)};`,
    'const sunucu = taban.server ?? {};',
    'export default { ...taban, server: { ...sunucu, fs: { ...sunucu.fs, allow: [...(sunucu.fs?.allow ?? []), ...IZINLI] } } };',
    '',
  ].join('\n');
}

// İstemci testinin argv'sinde depodaki yapılandırma klondaki sarmalayıcıyla değişir; öteki argv olduğu gibi kalır.
export function sarmalayiciyaYonelt(argv: readonly string[]): string[] {
  return argv.map((a, i) => (a === ISTEMCI_YAPILANDIRMASI && argv[i - 1] === '--config' ? VT_ISTEMCI_YAPILANDIRMASI : a));
}

// Deneme süreçleri yalnız bu değerleri görür: CI'daki test ortamıyla aynı (kontrol.yml env). Yazarın TMIV2_ ve PG
// değişkenleri geçmez; klon .env taşımadığı için ortam yükleyicisi de yalnız bunları okur.
export function denemeOrtami(port: number, temel: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const ortam = Object.fromEntries(Object.entries(temel).filter(([ad]) => !/^(TMIV2_|PG)/i.test(ad)));
  return {
    ...ortam,
    TMIV2_ORTAM: 'test',
    TMIV2_PORT: '4100',
    TMIV2_PG_HOST: '127.0.0.1',
    TMIV2_PG_PORT: String(port),
    TMIV2_PG_USER: 'tmiv2_uygulama',
    TMIV2_PG_PASSWORD: 'tmiv2-uygulama',
    TMIV2_PG_GOC_USER: 'tmiv2_goc',
    TMIV2_PG_GOC_PASSWORD: 'tmiv2-goc',
    TMIV2_PG_DATABASE: 'tmiv2',
    TMIV2_PG_TEST_DATABASE: 'tmiv2_test',
    TMIV2_PG_BAGLANTI_SURE_MS: '5000',
    TMIV2_PG_SORGU_SURE_MS: '10000',
    TMIV2_PG_OKUMA_SURE_MS: '5000',
    TMIV2_PG_HAVUZ: '10',
    TMIV2_PG_KILIT_SURE_MS: '5000',
    TMIV2_PG_BOS_TX_SURE_MS: '30000',
    // Test dosyaları göçlü şablondan kopyalanır (4671); kurucu rolünü kümeye vtDenemesi açar.
    TMIV2_TEST_SABLON_KULLANICI: 'tmiv2_test_kurucu',
    TMIV2_TEST_SABLON_PAROLA: 'tmiv2-kurucu',
  };
}

function bosPort(): Promise<number> {
  return new Promise((coz, red) => {
    const s = createServer();
    s.once('error', red);
    s.listen(0, '127.0.0.1', () => {
      const adres = s.address();
      s.close(() => (typeof adres === 'object' && adres ? coz(adres.port) : red(new Error('boş port alınamadı'))));
    });
  });
}

export const EKRAN_KAPILARI = [4100, 4101] as const;
export async function doluKapilar(kapilar: readonly number[]): Promise<number[]> {
  const dolu = await Promise.all(kapilar.map((kapi) => new Promise<boolean>((coz) => {
    const s = createServer();
    s.once('error', () => coz(true));
    s.listen(kapi, '127.0.0.1', () => s.close(() => coz(false)));
  })));
  return kapilar.filter((_, i) => dolu[i]);
}

// Vitest testler geçse de yakalanmamış hatada 1 döner ve özete "Errors  1 error" yazar; satır sonuç dosyasına nedeniyle girer.
export const yakalanmamisOzetleri = (metin: string): string[] =>
  [...new Set(metin.split('\n').filter((s) => /^\s*Errors\s+[1-9]\d*\s+errors?\b/.test(s)).map((s) => s.trim().replace(/\s+/g, ' ')))];

// Düşen denemelerin adı, çıktıdaki sırayla ve bir kez. node (düz çıktı ve TAP), vitest ve Playwright adı ayrı biçimde yazar; node'un sondaki
// özeti dosya ve satırı da verir. Kesilen koşuda özet yoktur, ad akıştaki satırdan alınır.
export function dusenDenemeler(metin: string): string[] {
  const satirlar = stripVTControlCharacters(metin).split(/\r?\n/);
  // Aynı ad iki dosyada olabilir; ikisi de yazılır.
  const yer = new Map<string, string[]>();
  for (const [i, s] of satirlar.entries()) {
    const [, dosya] = /^test at (\S+)$/.exec(s) ?? [];
    const ad = dosya === undefined ? undefined : nodeAdi(satirlar[i + 1] ?? '');
    if (dosya !== undefined && ad !== undefined) yer.set(ad, [...(yer.get(ad) ?? []), dosya]);
  }
  const adlar = satirlar.flatMap((s) => {
    const node = nodeAdi(s) ?? /^\s*not ok \d+ - (.+?)(?: # (?!SKIP|TODO).*)?$/.exec(s)?.[1];
    if (node !== undefined) return / # (?:SKIP|TODO)\b/.test(node) ? [] : yer.get(node)?.map((d) => `${d} ${node}`) ?? [node];
    const oteki = /^\s*FAIL\s+(\S.*)$/.exec(s)?.[1] ?? /^\s*\d+\) (\[[^\]]+\] › .+?)[\s─]*$/.exec(s)?.[1];
    return oteki === undefined ? [] : [oteki.trim()];
  });
  return [...new Set(adlar)];
}
const nodeAdi = (s: string): string | undefined => /^\s*✖ (.+) \([\d.]+ms\)$/.exec(s)?.[1];

// VT-SONUC.md'ye giren adlar; kalanı tam çıktıdadır.
const DUSEN_SINIRI = 40;
export function dusenSatirlari(metin: string): string[] {
  const adlar = dusenDenemeler(metin);
  if (adlar.length === 0) return [];
  return [`Düşen ${String(adlar.length)} deneme:`, ...adlar.slice(0, DUSEN_SINIRI).map((a) => `  - ${a}`), ...(adlar.length > DUSEN_SINIRI ? [`  … ${String(adlar.length - DUSEN_SINIRI)} deneme daha`] : [])];
}

const sonSatirlar = (metin: string, n = 6): string[] => metin.split('\n').filter((s) => s.trim() !== '').slice(-n);

// Birleştirici yamaları commit olarak uygular (git am); ana dal sonradan aynı satırları değiştirse de yamanın patch-id'si
// aynı kalır. Ters yönde uygulama denemesi bu durumda "birleşmemiş" der, patch-id demez.
export function yamaKimlikleri(yama: string, cwd: string): string[] {
  const r = spawnSync('git', ['patch-id', '--stable'], { cwd, input: yama, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return (r.stdout ?? '').split('\n').map((s) => s.split(' ')[0] ?? '').filter(Boolean);
}

// Son commit'lerin patch-id'leri; birleşen dayanak teslim bu pencerenin içindedir.
// Fark metni yüzlerce MB olabilir; dizgeye alınmaz, git log'dan git patch-id'ye akıtılır.
export function anaDalYamaKimlikleri(cwd: string, taban: string, enCok = 2000): Promise<Set<string>> {
  return new Promise((coz, reddet) => {
    const log = spawn('git', ['log', '-p', '--no-merges', '-n', String(enCok), taban], { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
    const pid = spawn('git', ['patch-id', '--stable'], { cwd, stdio: ['pipe', 'pipe', 'ignore'] });
    log.stdout.pipe(pid.stdin);
    const kume = new Set<string>();
    let artik = '';
    pid.stdout.setEncoding('utf8');
    pid.stdout.on('data', (parca: string) => {
      const satirlar = (artik + parca).split('\n');
      artik = satirlar.pop() ?? '';
      for (const s of satirlar) if (s) kume.add(s.split(' ')[0] ?? '');
    });
    log.on('error', reddet);
    pid.on('error', reddet);
    pid.on('close', (kod) => {
      if (artik) kume.add(artik.split(' ')[0] ?? '');
      if (kod === 0) coz(kume);
      else reddet(new Error(`git patch-id çıkış kodu ${String(kod)}`));
    });
  });
}

// Yama dosyası başına patch-id listesi: hepsi ana dalda ise birleşmiş, hiçbiri değilse uygulanır, kısmen ise karar verilmez.
export function dayanakDurumu(dosyalar: readonly (readonly string[])[], ana: ReadonlySet<string>): 'birlesmis' | 'birlesmemis' | 'kismen' {
  const var_ = dosyalar.map((k) => k.length > 0 && k.every((x) => ana.has(x)));
  if (var_.length > 0 && var_.every(Boolean)) return 'birlesmis';
  return var_.some(Boolean) ? 'kismen' : 'birlesmemis';
}

export interface VtYamasi { ad: string; sha256: string; dosyalar: string[] }
export interface VtGirdisi {
  kok: string;
  klasor: string;
  dal: string;
  yamalar: VtYamasi[];
  // Teslimin dayandığı, henüz ana dalda olmayabilecek teslimler; en alttaki önce (3046 a).
  dayanaklar?: { ad: string; klasor: string; yamalar: VtYamasi[] }[];
  // 4237-1: true ise rastgele sıra tekrarı da koşar (--tam); varsayılan hızlı kip, sıra denetimi CI'da.
  tam?: boolean;
  // --sure: bu dakika dolunca deneme kendisi durur, yeni komut kaldığı yerden sürdürür (5553).
  sureDk?: number;
  // Yanda başlayan testin gördüğü kilit klasörü; verilmezse makinenin ortak klasörü (5102 D37).
  kilitKlasoru?: string;
  // --bulut: sunucu testleri burada koşmaz, bu GitHub koşusunun sonucu kanıttır (5102 D41).
  bulut?: { kosu: number; kart: string | null; dal: string | null; kaynak?: BulutKaynagi; bekle?: () => Promise<void> };
}

// Harf sırası birleştirme testindeki kümeyle (en_US.utf8) aynı olmalı: C.UTF-8'de 'orn-liste' < 'orn.10a', en_US'ta tersidir; sıraya
// bakan test burada yeşil, CI'da kırmızı çıkar. Konteynerlerde en_US kurulu değildir; sistem ayarına dokunmadan denemenin geçici
// klasöründe derlenir ve yalnız küme süreçlerine LOCPATH ile gösterilir.
export function siralamaDerle(
  klasor: string,
  platform: NodeJS.Platform = process.platform,
  derle: (hedef: string) => void = (hedef) => { spawnSync('localedef', ['-i', 'en_US', '-f', 'UTF-8', hedef], { stdio: 'ignore' }); },
): string | null {
  if (platform !== 'linux') return null;
  mkdirSync(klasor, { recursive: true });
  const hedef = join(klasor, 'en_US.UTF-8');
  derle(hedef);
  return existsSync(join(hedef, 'LC_COLLATE')) && existsSync(join(hedef, 'LC_CTYPE')) ? klasor : null;
}

// Yerel ayarsız küme kabuğun LANG'ından C olur; C'de lower('Ç') = 'Ç' kalır ve Türkçe harf tekilliği CI'dan farklı davranır (2457 a).
// en_US derlenemezse C.UTF-8 en az harf katlamayı açar. Windows'ta C.UTF-8 yoktur.
export function initdbArgumanlari(veri: string, platform: NodeJS.Platform = process.platform, enUs = false): string[] {
  const temel = ['-D', veri, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-instructions'];
  return platform === 'win32' ? temel : [...temel, `--locale=${enUs ? 'en_US.UTF-8' : 'C.UTF-8'}`];
}

// Root ile koşan konteynerde initdb ve postgres root'u reddeder: küme postgres kullanıcısıyla açılır.
function kullaniciAyari(): { uid: number; gid: number } | null {
  if (process.platform === 'win32' || process.getuid?.() !== 0) return null;
  try {
    return { uid: Number(execFileSync('id', ['-u', 'postgres'], { encoding: 'utf8' })), gid: Number(execFileSync('id', ['-g', 'postgres'], { encoding: 'utf8' })) };
  } catch {
    throw new Error('root ile koşuluyor ve postgres kullanıcısı yok; denemeyi root olmayan kullanıcıyla koşun');
  }
}

// Kısa yol kararının girdisi: teslimin ve dayandığı bütün teslimlerin dosyaları. Dayanılan teslim ana dalda olsa da sayılır;
// yanlış yöne düşen tam denemedir.
export function kararDosyalari(g: Pick<VtGirdisi, 'yamalar' | 'dayanaklar'>): string[] {
  return [...new Set([...(g.dayanaklar ?? []).flatMap((d) => d.yamalar.flatMap((y) => y.dosyalar)), ...g.yamalar.flatMap((y) => y.dosyalar)])];
}

// Süresi dolan denemenin adımı; koşu burada durur, sonuç sayılmaz.
class SureDoldu extends Error {
  readonly cikti: string;
  constructor(cikti: string) {
    super('süre doldu');
    this.cikti = cikti;
  }
}

// Öldürülen adımın torunları (test dosyası süreçleri, ekran sunucusu) yaşamayı sürdürür. Klon bu denemeye özeldir: çalışma klasörü onun
// içinde olan her süreç bu denemenindir.
export async function klondaKalanlariDurdur(agac: string): Promise<number> {
  const kok = realpathSync(agac);
  const durdurulan = new Set<number>();
  for (let tur = 0; tur < 100; tur++) {
    const kalan = readdirSync('/proc').filter((ad) => /^\d+$/.test(ad)).map(Number).filter((pid) => {
      if (pid === process.pid) return false;
      try {
        const yer = readlinkSync(`/proc/${String(pid)}/cwd`);
        return yer === kok || yer.startsWith(`${kok}/`);
      } catch {
        return false;
      }
    });
    if (kalan.length === 0) return durdurulan.size;
    for (const pid of kalan) {
      durdurulan.add(pid);
      try { process.kill(pid, 'SIGKILL'); } catch { /* o arada bitti */ }
    }
    await new Promise((r) => { setTimeout(r, 50); });
  }
  throw new Error(`klonda durdurulamayan süreç kaldı: ${agac}`);
}

// Kırmızı yarım sayılmaz: sonraki parçada geçerse izi kalmazdı.
export function sureKarari(ara: AraKaydi | null, gecti: boolean, modulDosyalari: readonly string[]): { biten: number; kalan: number; yeni: number } | { dusen: string[] } {
  const { biten, dusen } = ara ? araSureDoldu(ara) : { biten: [], dusen: [] };
  if (!gecti || dusen.length > 0) return { dusen };
  const bitenler = new Set([...biten, ...dosyaSatirlari(ara?.gecerli ?? []).filter((s) => s.gecti).map((s) => s.dosya)]);
  return { biten: bitenler.size, kalan: modulDosyalari.filter((d) => !bitenler.has(d)).length, yeni: biten.length };
}

export interface VtYarimi { biten: number; kalan: number; yeni: number; adim: string; taban: string }

// Yarım deneme belge yazmaz ve sıfırla çıkmaz. Yeni dosya bitiremeyen parça aynı süreyle yine bitiremez: sürdürme önerilmez, kayıt kalır.
export function yarimSonucu(y: VtYarimi, klasor: string, sureDk: number): { kod: number; metin: string } {
  const komut = (dk: string): string => `npm run teslim-denetle -- --vt --sure ${dk} ${klasor} --taban-dal ${y.taban}`;
  const durum = `${String(y.biten)} sunucu modül dosyası bitti, ${String(y.kalan)} dosya kaldı; kesilen adım: ${y.adim || 'kurulum'}. ${SONUC_DOSYASI} yazılmadı.`;
  return y.yeni > 0
    ? { kod: 3, metin: `YARIM: ${durum}\nSürdürmek için yeni komut: ${komut(String(sureDk))}` }
    : { kod: 1, metin: `BİTMEZ: ${durum}\nBu parça yeni dosya bitiremedi, ${String(sureDk)} dakikayla bitmez; kayıt duruyor, daha uzun süreyle: ${komut('<dakika>')}` };
}

export async function vtDenemesi(g: VtGirdisi): Promise<{ sonuc: VtSonuc; satirlar: string[]; yarim?: VtYarimi }> {
  const satirlar: string[] = [];
  const yaz = (s: string): void => { satirlar.push(s); console.log(s); };
  // Önceki denemenin çıktısı bu denemenin sanılmasın.
  const kirmiziYolu = join(g.klasor, KIRMIZI_DOSYASI);
  const dosyaSureYolu = join(g.klasor, DOSYA_SURE_DOSYASI);
  for (const y of [kirmiziYolu, dosyaSureYolu]) rmSync(y, { force: true });
  const kirmiziSatirlari = (ad: string, cikti: string): string[] => {
    writeFileSync(kirmiziYolu, `==== ${ad}\n${cikti}\n`, { flag: 'a' });
    return [...dusenSatirlari(cikti), `Tam çıktı: ${KIRMIZI_DOSYASI}`];
  };
  const baslangic = new Date().toISOString();
  const son = g.sureDk === undefined ? undefined : Date.parse(baslangic) + g.sureDk * 60_000;
  const [sonucYolu, eskiSonucYolu] = [join(g.klasor, SONUC_DOSYASI), join(g.klasor, ESKI_SONUC_DOSYASI)];
  if (son !== undefined && existsSync(sonucYolu)) renameSync(sonucYolu, eskiSonucYolu);
  const kip: 'hizli' | 'tam' = g.tam ? 'tam' : 'hizli';
  const shalar = g.yamalar.map((y) => y.sha256);
  const dayanakShalari = (g.dayanaklar ?? []).flatMap((d) => d.yamalar.map((y) => y.sha256));
  const karar = kisaYolKarari(kararDosyalari(g), (modul) => istemciyeBakanSunucuTestleri(g.kok, g.dal, modul));
  let kisa = karar.kisa;
  const ekranDilimi = !g.tam && ekranDilimiMi(kararDosyalari(g));
  if (g.bulut) yaz('Sunucu testleri burada koşmaz, GitHub koşusundan okunur (D41).');
  else if (ekranDilimi) yaz(`Yalnız ekran dilimi (D42): ${kisa ? 'sunucu testi koşmaz' : 'sunucu testlerinden yalnız ekran kaynağını okuyanlar koşar, modülün öteki sunucu testleri koşmaz'} (CI'da koşar). Hepsi yerelde: --tam`);
  else if (karar.neden) yaz(`Tam deneme: ${karar.neden}.`);
  // Küme kararı yama uygulandıktan sonra verilir: ekran testi seçildiyse kısa yol da kümeyi açar.
  let pg: PgKurulumu | { ana: null; bin: string } = { ana: null, bin: '' };
  const exe = process.platform === 'win32' ? '.exe' : '';
  const pgAraci = (ad: string): string => join(pg.bin, `${ad}${exe}`);
  let kullanici: { uid: number; gid: number } | null = null;
  let siralama: string | null = null;
  const pgKos = (ad: string, a: string[]): { kod: number; cikti: string } => {
    const [komut, argv] = kullanici ? ['runuser', ['-u', 'postgres', '--', pgAraci(ad), ...a]] : [pgAraci(ad), a];
    const r = spawnSync(komut, argv, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...(siralama ? { env: { ...process.env, LOCPATH: siralama } } : {}) });
    return { kod: r.status ?? 1, cikti: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? String(r.error) : ''}` };
  };

  const gecici = mkdtempSync(join(tmpdir(), 'tmiv2-vt-'));
  const agac = join(gecici, 'agac');
  const kume = join(gecici, 'pg');
  let kumeAcik = false;
  let yarimMs = 0;
  let gecti = true;
  let korumaKostu = false;
  let ekranDosyalari: string[] = [];
  let ekranTarayicisi: string | null = null;
  let ozet: Record<string, string> = {};
  let tabanKaydi = '';
  let oncekiMetin: string | null = null;
  let artimli: string[] | null = null;
  let ara: AraKaydi | null = null;
  let modulDosyalari: string[] = [];
  let suren = '';
  let yarim: VtYarimi | undefined;
  // Süren başka deneme varsa iki deneme de yan yana koşmuştur: onun klasörüne de bu klasöre de satır yazılır.
  const yanda = yandakileriUyar(`--vt ${basename(g.klasor)}`, g.kilitKlasoru);
  let sayilir = kilitAl(g.klasor, baslangic, g.kilitKlasoru);
  let isaretli = false;
  const yanindaAc = (suruyor: boolean): void => {
    if (isaretli) return;
    isaretli = true;
    if (!suruyor) sayilir = yanindaBasla(g.klasor, baslangic) && sayilir;
    for (const k of yanda) sayilir = yanindaEkle(g.klasor, `--vt ${basename(k.klasor)}`) && sayilir;
  };
  try {
    // Klon, git worktree değildir: ana ağacın .env'i bulunmaz ve deneme yazarın veritabanına bağlanamaz.
    const tabanSha = execFileSync('git', ['rev-parse', `${g.dal}^{commit}`], { cwd: g.kok, encoding: 'utf8' }).trim();
    execFileSync('git', ['clone', '-q', '--shared', '--no-checkout', g.kok, agac], { stdio: 'pipe' });
    execFileSync('git', ['checkout', '-q', '--detach', tabanSha], { cwd: agac, stdio: 'pipe' });
    const uygula = (yollar: string[]) => spawnSync('git', ['-c', 'user.name=teslim', '-c', 'user.email=teslim@yerel', 'am', '-q', '-3', ...yollar], { cwd: agac, encoding: 'utf8' });
    const dayanakDosyalari: string[] = [];
    let anaKume: Set<string> | null = null;
    for (const d of g.dayanaklar ?? []) {
      const yollar = d.yamalar.map((y) => join(d.klasor, y.ad));
      anaKume ??= await anaDalYamaKimlikleri(agac, tabanSha);
      const durum = dayanakDurumu(yollar.map((y) => yamaKimlikleri(readFileSync(y, 'utf8'), agac)), anaKume);
      if (durum === 'birlesmis') { yaz(`Dayanılan teslim ${d.ad} ${g.dal} içinde (patch-id); yeniden uygulanmadı.`); continue; }
      if (durum === 'kismen') {
        yaz(`KIRMIZI dayanılan teslim ${d.ad} ${g.dal} içinde kısmen var; birleşen yamalar dayanak klasöründen çıkarılmalı.`);
        return { sonuc: { pg: pg.ana, yamalar: shalar, gecti: false, dayanak: dayanakShalari }, satirlar };
      }
      const r = uygula(yollar);
      if (r.status !== 0) {
        yaz(`KIRMIZI dayanılan teslim ${d.ad} ${g.dal} (${tabanSha.slice(0, 7)}) üstüne uygulanmadı: ${sonSatirlar(`${r.stdout}${r.stderr}`, 3).join(' | ')}`);
        return { sonuc: { pg: pg.ana, yamalar: shalar, gecti: false, dayanak: dayanakShalari }, satirlar };
      }
      dayanakDosyalari.push(...d.yamalar.flatMap((y) => y.dosyalar));
      yaz(`Dayanılan teslim ${d.ad} uygulandı (${String(d.yamalar.length)} yama).`);
    }
    const am = uygula(g.yamalar.map((y) => join(g.klasor, y.ad)));
    if (am.status !== 0) {
      yaz(`KIRMIZI yama ${g.dal} (${tabanSha.slice(0, 7)}) üstüne uygulanmadı: ${sonSatirlar(`${am.stdout}${am.stderr}`, 3).join(' | ')}`);
      return { sonuc: { pg: pg.ana, yamalar: shalar, gecti: false, dayanak: dayanakShalari }, satirlar };
    }
    yaz(`Yama ${g.dal} (${tabanSha.slice(0, 7)}) üstüne uygulandı.`);
    // Birleşik ağaç denenir: dayanılan teslimin değişen yerlerinin testleri de koşar.
    const tumDosyalar = [...new Set([...dayanakDosyalari, ...g.yamalar.flatMap((y) => y.dosyalar)])];
    ozet = dosyaOzeti(agac, tumDosyalar);
    tabanKaydi = tabanSha;
    const oncekiYol = [sonucYolu, eskiSonucYolu].find((y) => existsSync(y));
    oncekiMetin = oncekiYol ? readFileSync(oncekiYol, 'utf8') : null;
    artimli = g.tam ? null : artimliDosyalar(oncekiMetin ? sonucOku(oncekiMetin) : null, tabanSha, ozet);
    if (artimli) yaz(`Artımlı deneme: önceki yeşil denemeden beri değişen ${String(artimli.length)} dosya${artimli.length ? `: ${artimli.slice(0, 8).join(', ')}${artimli.length > 8 ? ' …' : ''}` : ''}. Tam plan: --tam`);
    const dosyalar = artimli ?? tumDosyalar;

    const bulutKaynagi = (): BulutKaynagi => g.bulut?.kaynak ?? githubBulutKaynagi(g.kok, agac, depoAdi(g.kok));
    const bulutBeklenen = () => ({ kart: g.bulut?.kart ?? '', dal: g.bulut?.dal ?? '', taban: tabanSha, agac: execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { cwd: agac, encoding: 'utf8' }).trim() });
    const bulutPlani = g.bulut ? sunucuTestPlani(agac, tabanSha) : [];
    if (g.bulut) {
      const ret = bulutRetNedeni({ dosyalar: tumDosyalar, plan: bulutPlani, kart: g.bulut.kart, dal: g.bulut.dal })
        ?? (akisKimligi(g.kok, 'origin/main') !== null && akisKimligi(g.kok, 'origin/main') === akisKimligi(agac, 'HEAD') ? null : `yamanın tabanındaki ${BULUT_AKISI} ana daldakiyle aynı değil`);
      if (ret !== null) {
        yaz(`KIRMIZI --bulut kullanılamaz: ${ret}. Yerel deneme: --bulut olmadan.`);
        return { sonuc: { pg: null, yamalar: shalar, gecti: false, dayanak: dayanakShalari }, satirlar };
      }
      // Yanlış koşu yerel testler bitince değil, baştan reddedilir.
      const hatalar = bulutKosuHatalari(bulutKaynagi().kosu(g.bulut.kosu), bulutBeklenen());
      if (hatalar.length > 0) {
        hatalar.forEach((h) => yaz(`KIRMIZI GitHub koşusu: ${h}`));
        return { sonuc: { pg: null, yamalar: shalar, gecti: false, dayanak: dayanakShalari }, satirlar };
      }
    }

    const koruma = korumaDenetimiKos(agac, tabanSha, gecici, devirMetni(g.klasor), denemeOrtami(0));
    korumaKostu = true;
    const korumaSonucu = korumaSatirlari(koruma, tabanSha);
    korumaSonucu.satirlar.forEach(yaz);
    if (korumaSonucu.kirmizi) gecti = false;

    const ekran = ekranSecimiOku(agac, dosyalar);
    const dilim = ekranDilimi ? ekranDilimiSecimi(agac, dosyalar) : null;
    ekranDosyalari = dilim?.kosan ?? ekran.dosyalar;
    if (dilim && dilim.kalan.length > 0) yaz(`UYARI   ekran: değişiklikle ilgili ${String(dilim.kalan.length)} ekran testi yerelde koşmadı (sınır ${String(EKRAN_DILIMI_SINIRI)}), CI'da koşar: ${dilim.kalan.slice(0, DUSEN_SINIRI).join(', ')}${dilim.kalan.length > DUSEN_SINIRI ? ' …' : ''}`);
    if (ekran.ortak.length > 0) yaz(`UYARI   ekran: modül dışı arayüz dosyası değişti (${ekran.ortak.slice(0, 3).join(', ')}${ekran.ortak.length > 3 ? ' …' : ''}); yerel ekran seçimi onu kapsamaz, CI'yı bekleyin`);
    if (ekran.listeli > 0) yaz(`UYARI   ekran: CI'nın her çekme isteğinde koşturduğu ${String(ekran.listeli)} ekran testi (sayfası modüle bağlanamayan) yerelde koşmadı; CI'da koşar`);
    if (!dilim && ekran.atlanan > 0) yaz(`UYARI   ekran: ${String(ekran.atlanan)} bağlı test sınırı (${String(EKRAN_SINIRI)}) aştı ve koşmadı, yalnız değişen ekran testleri koşar; tam seçim CI'da`);
    // Tarayıcı küme açılmadan seçilir: bulunamazsa ekran adımı açık hatayla kırmızıdır, testler tek tek düşmez.
    if (ekranDosyalari.length > 0) {
      const secim = ekranTarayicisiSec(g.kok);
      yaz(secimSatiri(secim));
      if ('hata' in secim) {
        gecti = false;
        ekranDosyalari = [];
      } else ekranTarayicisi = secim.yol;
    }
    if (kisa && ekranDosyalari.length > 0) {
      kisa = false;
      yaz('Tam deneme: ekran testi seçildi, örnek veri ve sunucu için küme açılır.');
    }
    // Ekran adımı en sondadır: dolu kapı orada değil burada durdurur. Sona varan kırmızı deneme yarım kaydı siler, kurulamayan silmez (5393).
    const dolu = ekranDosyalari.length > 0 ? await doluKapilar(EKRAN_KAPILARI) : [];
    if (dolu.length > 0) throw new Error(`ekran testlerinin kapısı dolu (${dolu.join(', ')}); açık sunucuyu, yarıda kesilen denemeden kalmış olabilir, kapatıp yeniden koşun`);
    if (!kisa) {
      const bulunan = pgBinBul();
      if (!bulunan) {
        yaz('KIRMIZI PostgreSQL ikilileri bulunamadı (initdb). TMIV2_TESLIM_PG_BIN ile bin klasörünü verin.');
        return { sonuc: { pg: null, yamalar: shalar, gecti: false, dayanak: dayanakShalari, koruma: true }, satirlar };
      }
      pg = bulunan;
      kullanici = kullaniciAyari();
    }
    yaz(kisa
      ? `--vt atlandı: yalnız ${KISA_YOL_KOKU.replace(/\/$/, '')} (küme, göç denemesi ve sunucu testleri koşmaz, değişen modülün istemci testleri koşar; 3221 a)`
      : `PostgreSQL ${String(pg.ana)} (${pg.bin})${pg.ana === HEDEF_PG ? '' : `; hedef ${String(HEDEF_PG)} değil, uyarı`}`);
    if (tumDosyalar.some((f) => /^package(-lock)?\.json$/.test(f))) yaz('UYARI paket dosyası değişti; deneme ana ağacın node_modules klasörüyle koştu.');
    symlinkSync(join(g.kok, 'node_modules'), join(agac, 'node_modules'), 'junction');
    writeFileSync(join(agac, VT_ISTEMCI_YAPILANDIRMASI), istemciSarmalayicisi([agac, realpathSync(join(g.kok, 'node_modules'))]));

    // Kısa yolda dinleyen veritabanı yoktur: port 0'a bağlanmaya çalışan test düşer, yazarın veritabanına gitmez.
    let ortam = denemeOrtami(0);
    let psql: ((vt: string, a: string[]) => void) | null = null;
    let kumeyiBaslat: ((ekran: boolean) => void) | null = null;
    if (!kisa) {
      if (kullanici) chmodSync(gecici, 0o755);
      mkdirSync(kume);
      if (kullanici) chownSync(kume, kullanici.uid, kullanici.gid);
      const veri = join(kume, 'veri');
      siralama = siralamaDerle(join(gecici, 'siralama'));
      if (!siralama && process.platform === 'linux') yaz("UYARI en_US harf sırası derlenemedi (localedef, locales paketi); küme C.UTF-8 ile açıldı, sıraya bakan test CI'da farklı sonuç verebilir.");
      const init = pgKos('initdb', initdbArgumanlari(veri, process.platform, siralama !== null));
      if (init.kod !== 0) throw new Error(`initdb: ${sonSatirlar(init.cikti, 3).join(' | ')}`);
      const port = await bosPort();
      kumeyiBaslat = (ekran: boolean): void => {
        if (kumeAcik) {
          const dur = pgKos('pg_ctl', ['-D', veri, '-m', 'fast', '-w', '-t', '60', 'stop']);
          if (dur.kod !== 0) throw new Error(`pg_ctl stop: ${sonSatirlar(dur.cikti, 3).join(' | ')}`);
          kumeAcik = false;
        }
        const bas = pgKos('pg_ctl', ['-D', veri, '-l', join(kume, 'sunucu.log'), '-w', '-t', '60', '-o', kumeSecenekleri(port, kume, ekran).join(' '), 'start']);
        if (bas.kod !== 0) throw new Error(`pg_ctl start: ${sonSatirlar(bas.cikti, 3).join(' | ')}`);
        kumeAcik = true;
        // Sınır ölçülüp yazılır: ekran dışındaki adımlar CI'daki sınırla koşmalı, yanlışlıkla genişlerse sonuçta görünsün.
        const sinir = spawnSync(pgAraci('psql'), ['-X', '-A', '-t', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-c', 'SHOW max_connections'], { encoding: 'utf8', env: denemeOrtami(port) });
        yaz(`Bağlantı sınırı ${sinir.stdout.trim() || 'okunamadı'} (${ekran ? 'ekran testleri' : 'öteki adımlar'}).`);
      };
      kumeyiBaslat(false);
      ortam = denemeOrtami(port);
      psql = (vt: string, a: string[]): void => {
        const r = spawnSync(pgAraci('psql'), ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', vt, ...a], { encoding: 'utf8', env: ortam });
        if (r.status !== 0) throw new Error(`psql: ${sonSatirlar(`${r.stdout ?? ''}${r.stderr ?? ''}`, 3).join(' | ')}`);
      };
      // CI sunucu test işindeki gibi yalnız test veritabanı vardır; asıl veritabanına dayanan test burada düşer.
      psql('postgres', ['-c', 'CREATE DATABASE tmiv2_test']);
      psql('tmiv2_test', ['-v', 'goc_parola=tmiv2-goc', '-v', 'uygulama_parola=tmiv2-uygulama', '-f', join(agac, 'araclar', 'vt', 'kurulum.sql')]);
      // Şablon kurucusu (4671): test veritabanlarını göçlü şablondan kopyalar ve atar; açık bağlantıyı kesebilmesi için pg_signal_backend.
      psql('postgres', ['-c', "CREATE ROLE tmiv2_test_kurucu LOGIN CREATEDB PASSWORD 'tmiv2-kurucu'", '-c', 'GRANT pg_signal_backend TO tmiv2_test_kurucu']);
      // Harf sırası istenen değil, testlerin koştuğu veritabanının kendisinden okunur.
      const okunan = spawnSync(pgAraci('psql'), ['-X', '-A', '-t', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'tmiv2_test', '-c', 'SELECT datcollate FROM pg_database WHERE datname = current_database()'], { encoding: 'utf8', env: ortam }).stdout.trim();
      if (siralama && okunan !== 'en_US.UTF-8') throw new Error(`Küme en_US harf sırasıyla açılmadı: ${okunan}`);
      yaz(`Temiz küme açıldı (port ${String(port)}, harf sırası ${okunan}, yalnız tmiv2_test).`);
      const paketKilidi = join(g.kok, 'node_modules', '.package-lock.json');
      if (existsSync(paketKilidi)) {
        const agacKimligi = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { cwd: agac, encoding: 'utf8' }).trim();
        const acilan = araAc(g.klasor, araAnahtari({ agacKimligi, aracKlasoru: import.meta.dirname, paketKilidi, node: process.version, pg: pg.ana, siralama: okunan, kip }), tabanSha, baslangic, Date.now(), son);
        ara = acilan.kayit;
        acilan.satirlar.forEach(yaz);
        yarimMs = yarimSureMs(ara.gecerli);
        yanindaAc(ara.gecerli.length > 0);
        if (ara.gecerli.length > 0) yaz(`Yarım kalan deneme sürüyor: ${String(dosyaSatirlari(ara.gecerli).filter((s) => s.gecti).length)} dosyanın kaydı var, önceki süre en az ${String(Math.round(yarimMs / 60_000))} dk.`);
      } else yaz('Deneme kesilirse baştan koşar: node_modules/.package-lock.json yok, kurulu paketler tanınamıyor.');
    }

    const calistir = (argv: string[], env: NodeJS.ProcessEnv = ortam): { tamam: boolean; bos: boolean; cikti: string } => {
      const [komut = '', ...a] = kabuksuzArgv(sarmalayiciyaYonelt(eszamanliEkle(argv)), agac);
      const kalanMs = son === undefined ? undefined : son - Date.now();
      if (kalanMs !== undefined && kalanMs <= 0) throw new SureDoldu('');
      const r = spawnSync(komut, a, { cwd: agac, env, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...(kalanMs === undefined ? {} : { timeout: kalanMs, killSignal: 'SIGKILL' as const }) });
      const cikti = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? String(r.error) : ''}`;
      if (r.status !== 0 && son !== undefined && Date.now() >= son) throw new SureDoldu(cikti);
      // Node eşleşmeyen deseni hata saymaz, sıfır testle yeşil biter (test-modul.ts ile aynı gerekçe).
      const bos = argv.includes('--test') && /^\S*\s*tests 0$/m.test(cikti);
      return { tamam: r.status === 0 && !bos, bos, cikti };
    };
    const kos = (ad: string, argv: string[], env: NodeJS.ProcessEnv = ortam): void => {
      suren = ad;
      const { tamam, bos, cikti } = calistir(argv, env);
      gecti &&= tamam;
      yaz(`${tamam ? 'GEÇTİ  ' : 'KIRMIZI'} ${ad}${bos ? ' (desen hiçbir test bulmadı)' : ''}`);
      // Playwright özeti tek satırda bütün testleri sayar; sonuç dosyası okunur kalsın diye satır kısaltılır.
      for (const s of [...(tamam ? [] : kirmiziSatirlari(ad, cikti)), ...sonSatirlar(cikti)]) yaz(`    ${s.length > 600 ? `${s.slice(0, 600)} …` : s}`);
      const yakalanmamis = yakalanmamisOzetleri(cikti);
      if (!tamam && yakalanmamis.length) yaz(`    Yakalanmamış hata: testler geçse de vitest çıkış kodu 1 (${yakalanmamis.join(' | ')}); çıktıdaki "Unhandled" bölümüne bakın.`);
      if (!tamam && cikti.includes('is already used')) yaz('    Ekran kapısı dolu: açık 4100/4101 sunucusunu kapatıp yeniden koşun (deneme kendi sunucusunu açar).');
      if (!tamam && cikti.includes("Executable doesn't exist")) yaz('    Tarayıcı bulunamadı: TMIV2_EKRAN_TARAYICI ile kurulu Chromium ya da Chrome yolunu verin (ekran-testleri/playwright.config.ts).');
    };
    const tipBetigi = (JSON.parse(readFileSync(join(agac, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }).scripts?.tip ?? '';
    // Küme yalnız ekran testi için açıldıysa test planı kısa yoldaki gibi kalır: modülün sunucu testleri istemci değişikliğinde koşmaz.
    // 4243: komşular hızlı kipte yerelde koşmaz; PR'da CI ithal grafiğiyle etkilenen her testi zaten koşar (ci-plan.ts).
    // Ortak sözleşmeye dokunan yamada 33 komşu yerel denemeyi iki saate çıkarıyordu (4213-2).
    const komsular = komsuModuller(dosyalar, depoKaynaklari(agac)).map((k) => k.modul);
    if (komsular.length) yaz(`Komşu modüller (ithal eden): ${komsular.join(', ')}${g.tam ? '' : ' (CI\'da koşar; yerelde --tam)'}`);
    const plan = [...tipPlani(dosyalar, tipProjeleri(tipBetigi)), ...testPlani(dosyalar, (y) => existsSync(join(agac, y)), karar.kisa || ekranDilimi, g.tam ? komsular : [], (y) => (existsSync(join(agac, y)) ? readFileSync(join(agac, y), 'utf8') : null), kokTestleriBul(agac)), ...(ekranDilimi && !karar.kisa ? okuyanTestAdimi([...ekraniOkuyanTestler(agac, dosyalar), ...(dosyalar.some((f) => f.startsWith(BENZETIM_KOKU)) ? globSync(`${BENZETIM_KOKU}**/*.test.ts`, { cwd: agac }).map((d) => d.replaceAll('\\', '/')).sort() : [])]) : [])];
    if (g.bulut) plan.splice(0, plan.length, ...plan.filter((a) => !bulutAdimiMi(a)));
    if (plan.length === 0) yaz(kisa ? 'Değişen modülde koşulacak istemci testi yok (modül klasörü kalmamış).' : 'Değişen yerde koşulacak test yok; yalnız göç denemesi.');
    modulDosyalari = plan.filter((a) => araAdimiMi(a.argv)).flatMap((a) => dosyaBulucu(agac)(a.argv.at(-1) ?? '')).map((d) => d.replaceAll('\\', '/'));
    const sureYollari = plan.map((_, i) => join(gecici, `sure-${String(i)}.jsonl`));
    const araSureleri: GrupSuresi[] = [];
    for (const [i, adim] of plan.entries()) {
      if (!ara || !araAdimiMi(adim.argv)) { kos(adim.ad, sureRaporuEkle(adim.argv, sureYollari[i]!)); continue; }
      const sonuc = araAdimi(ara, adim, join(gecici, `biten-${String(i)}.jsonl`), dosyaBulucu(agac), (argv) => kos(adim.ad, argv));
      sonuc.satirlar.forEach(yaz);
      gecti &&= sonuc.gecti;
      araSureleri.push(...sonuc.gruplar);
    }
    const sureler = [...araSureleri, ...sureYollari.filter((y) => existsSync(y)).flatMap((y) => sureleriOku(readFileSync(y, 'utf8')))];
    if (sureler.length > 0) {
      writeFileSync(dosyaSureYolu, dosyaSureMetni(sureler));
      yaz(`Test dosyalarının süreleri: ${DOSYA_SURE_DOSYASI}`);
      agirTestSatirlari(sureler, tumDosyalar, (d) => readFileSync(join(agac, d), 'utf8')).forEach(yaz);
    }

    // 4156: düz sırada geçen testler iki kez daha rastgele sırayla; her koşu temiz test veritabanıyla (artık veri sayılmasın).
    // 4237-1: yalnız tam kipte; hızlı kipte sıra denetimi CI'dadır.
    if (gecti && !g.tam) yaz(`Rastgele sıra tekrarı yerelde koşmadı (hızlı kip); CI'da koşar. Yerelde istenirse: --tam`);
    if (gecti && g.tam) {
      const bul = dosyaBulucu(agac);
      for (const tohum of siraTohumlari(process.env[SIRA_TOHUMU_DEGISKENI])) {
        const adimlar = plan.map((a) => karisikAdim(a, tohum, bul)).filter((a): a is NonNullable<typeof a> => a !== null);
        if (adimlar.length === 0) break;
        if (psql) {
          psql('postgres', ['-c', 'DROP DATABASE IF EXISTS tmiv2_test WITH (FORCE)']);
          psql('postgres', ['-c', 'CREATE DATABASE tmiv2_test']);
          psql('tmiv2_test', ['-v', 'goc_parola=tmiv2-goc', '-v', 'uygulama_parola=tmiv2-uygulama', '-f', join(agac, 'araclar', 'vt', 'kurulum.sql')]);
        }
        const sonuc = karisikKos(adimlar, (c) => calistir(c), (c) => [...kirmiziSatirlari(`rastgele sıra, tohum ${String(tohum)}`, c), ...sonSatirlar(c)]);
        sonuc.satirlar.forEach(yaz);
        gecti &&= sonuc.gecti;
        if (!gecti) {
          yaz(`KIRMIZI sıra bağımlılığı: testler düz sırada geçti, tohum ${String(tohum)} sırasında kırıldı. Yeniden üretmek için: ${SIRA_TOHUMU_DEGISKENI}=${String(tohum)} npm run teslim-denetle -- --vt <klasör>`);
          break;
        }
      }
    }

    if (psql) {
      psql('postgres', ['-c', 'CREATE DATABASE tmiv2 IS_TEMPLATE true']);
      psql('tmiv2', ['-v', 'goc_parola=tmiv2-goc', '-v', 'uygulama_parola=tmiv2-uygulama', '-f', join(agac, 'araclar', 'vt', 'kurulum.sql')]);
      kos('boş veritabanına bütün göçler (npm run goc)', ['node', '--import', './araclar/ortam-yukle-goc.ts', 'sunucu/cekirdek/goc-calistir.ts']);
      // Ekran testleri göçlü asıl veritabanına örnek veriyle koşar; önceki adım kırmızıysa koşmaz (CI'da da ayrı işte, göçten sonra).
      if (ekranDosyalari.length > 0 && !gecti) yaz('Ekran testleri koşmadı: önceki adım kırmızı.');
      else if (ekranDosyalari.length > 0) {
        const ekranGecici = join(gecici, 'tmp');
        mkdirSync(ekranGecici, { recursive: true });
        kumeyiBaslat?.(true);
        for (const adim of ekranAdimlari(ekranDosyalari)) if (gecti) kos(adim.ad, adim.argv, ekranOrtami(ortam, ekranGecici, ekranTarayicisi));
      }
    }
    // Kanıt en sonda okunur: yerelde koşan testler GitHub koşusunu beklemez.
    if (g.bulut && gecti) {
      suren = 'GitHub koşusu';
      const kaynak = bulutKaynagi();
      await bulutBekle(kaynak, g.bulut.kosu, son, g.bulut.bekle);
      const kanit = bulutKaniti(kaynak, g.bulut.kosu, { ...bulutBeklenen(), liste: bulutListesi(bulutPlani, dosyaBulucu(agac)), testKaynaklari: kaynakOku(agac, 'sunucu/**/*.test.ts', 'paylasilan/**/*.test.ts') });
      kanit.satirlar.forEach(yaz);
      kanit.hatalar.forEach((h) => yaz(`KIRMIZI GitHub koşusu: ${h}`));
      if (kanit.hatalar.length > 0) gecti = false;
      else bulutPlani.forEach((a) => yaz(`GEÇTİ   ${a.ad} · GitHub'da`));
    }
    if (artimli && gecti) oncekiTurSatirlari(oncekiMetin, satirlar).forEach(yaz);
    // Sonuna varan deneme kırmızı da olsa kaydı bırakmaz: yoksa kırmızı deneme yalnız düşen dosya yeşil olana dek yinelenirdi.
    if (ara) araBitir(ara);
  } catch (hata) {
    // Okunamayan kanıt kırmızı da yeşil de değildir: sonuç yazılmaz, komut yeniden çağrılır.
    if (hata instanceof Okunamadi) throw hata;
    if (hata instanceof SureDoldu) {
      await klondaKalanlariDurdur(agac);
      const karar = sureKarari(ara, gecti, modulDosyalari);
      if ('yeni' in karar) yarim = { ...karar, adim: suren, taban: tabanKaydi };
      else {
        const { dusen } = karar;
        if (dusen.length > 0) [`KIRMIZI ${suren}`, `    Süre dolmadan düşen dosya: ${dusen.join(', ')}`, ...kirmiziSatirlari(suren, hata.cikti).map((s) => `    ${s}`)].forEach(yaz);
        yaz('Süre doldu; kırmızı olduğu için sürdürülmez, düzeltince baştan koşar.');
        if (ara) araBitir(ara);
      }
    } else yaz(`KIRMIZI deneme kurulamadı: ${hata instanceof Error ? hata.message : String(hata)}`);
    gecti = false;
  } finally {
    if (kumeAcik) pgKos('pg_ctl', ['-D', join(kume, 'veri'), '-m', 'immediate', '-w', 'stop']);
    rmSync(gecici, { recursive: true, force: true });
    kilitBirak(g.kilitKlasoru);
    yanindaAc(false);
    if (!yarim) {
      yaz(yanindaSatiri(sayilir ? yanindaSayisi(g.klasor) : null));
      rmSync(join(g.klasor, YANINDA_DOSYASI), { force: true });
    }
  }
  return { sonuc: { pg: pg.ana, yamalar: shalar, gecti, ...(dayanakShalari.length ? { dayanak: dayanakShalari } : {}), ...(kisa ? { kisa: true } : {}), ...(korumaKostu ? { koruma: true } : {}), kip, baslangic, bitis: new Date().toISOString(), ...(yarimMs > 0 ? { yarimMs } : {}), ...(tabanKaydi ? { taban: tabanKaydi, ozet } : {}) }, satirlar, ...(yarim ? { yarim } : {}) };
}

export const SURE_DOSYASI = 'VT-SURE.tsv';
// Her denemenin süresi tek satır eklenir (VT-SONUC.md üzerine yazılır, süre geçmişi kaybolmasın): bitis, klasor, dakika, sonuc, kip.
export function sureSatiri(klasor: string, s: VtSonuc): string | null {
  if (!s.baslangic || !s.bitis) return null;
  const dk = Math.round((Date.parse(s.bitis) - Date.parse(s.baslangic) + (s.yarimMs ?? 0)) / 6_000) / 10;
  return [s.bitis, basename(klasor), String(dk), s.gecti ? 'gecti' : 'kirmizi', s.kip ?? ''].join('\t');
}

export function sonucuKaydet(klasor: string, sonuc: VtSonuc, satirlar: readonly string[]): void {
  rmSync(join(klasor, ESKI_SONUC_DOSYASI), { force: true });
  writeFileSync(join(klasor, SONUC_DOSYASI), sonucMetni(sonuc, ['```', ...satirlar, '```']));
  const sure = sureSatiri(klasor, sonuc);
  if (sure) writeFileSync(join(klasor, SURE_DOSYASI), `${sure}\n`, { flag: 'a' });
}

export function sonucuYukle(klasor: string): VtSonuc | null {
  const yol = join(klasor, SONUC_DOSYASI);
  return existsSync(yol) ? sonucOku(readFileSync(yol, 'utf8')) : null;
}

// ---- 5102 (D41): stoğa dokunan dilimin sunucu testleri GitHub'da koşar (.github/workflows/yazar-testi.yml); deneme kanıtı oradan okur ----

export const BULUT_AKISI = '.github/workflows/yazar-testi.yml';
export const BULUT_PARCA = 8;
export const BULUT_TEST_ADIMI = 'Sunucu testleri';
const STOK_ADIMI = 'test:modul stok (sunucu)';
// Koşuyu dalın kendi dosyaları yönetir: bunlardan birini değiştiren dilim kendi denetimini gevşetebilirdi.
const BULUT_KORUNAN = /^(?:\.github\/|araclar\/|sunucu\/cekirdek\/test-vt\.ts$|package(?:-lock)?\.json$)/;
export const bulutAdimiMi = (a: TestAdimi): boolean => a.argv.includes('--test');

export function bulutRetNedeni(g: { dosyalar: readonly string[]; plan: readonly TestAdimi[]; kart: string | null; dal: string | null }): string | null {
  if (g.kart === null) return "DEVIR.md başlığında kart numarası yok ya da başka biçimde (kart: 1234)";
  if (g.dal === null) return "DEVIR.md başlığında dal yok; koşunun dalı onunla karşılaştırılır";
  const korunan = g.dosyalar.find((f) => BULUT_KORUNAN.test(f));
  if (korunan !== undefined) return `dilim koşuyu yöneten dosyayı değiştiriyor (${korunan})`;
  if (!g.plan.some((a) => a.ad === STOK_ADIMI)) return 'dilim stok sunucu testlerini koşturmuyor';
  return null;
}

// GitHub'da koşacak dosyalar: denemenin kendi planındaki sunucu adımları, desenleri açılmış.
export function bulutListesi(plan: readonly TestAdimi[], bul: (desen: string) => string[]): string[] {
  return [...new Set(plan.filter(bulutAdimiMi).flatMap((a) => a.argv.slice(a.argv.indexOf('--test') + 1)).filter((x) => !x.startsWith('--')).flatMap(bul).map((d) => d.replaceAll('\\', '/')))].sort();
}

// GitHub'ın iptal edilen işin günlüğüne yazdığı son hata satırı.
const IPTAL_SATIRI = 'The operation was canceled.';
const ansisiz = (metin: string): string => stripVTControlCharacters(metin).replaceAll('\r', '');
// temizIptal: günlük iptal satırına kadar tam ve düşen dosya, deneme ya da başka hata satırı yok.
export interface ParcaKaydi { planli: string[]; biten: string[]; atlanan: string[]; temizIptal: boolean }
// Bir parçanın günlüğü: iş akışı koşacak dosyaları "PLAN: <dosya>" diye yazar, koşucu biteni "bitti: <dosya> (<sn> sn)" (test-sirali.ts).
export function parcaGunlugu(metin: string): ParcaKaydi {
  const duz = ansisiz(metin);
  const hatalar = [...duz.matchAll(/##\[error\](.*)$/gm)].map((m) => m[1]!.trim());
  return {
    planli: [...duz.matchAll(/(?:^|\s)PLAN: (\S+\.test\.ts)$/gm)].map((m) => m[1]!),
    biten: [...duz.matchAll(/(?:^|\s)bitti: (\S+\.test\.ts) \(\d+ sn\)$/gm)].map((m) => m[1]!),
    atlanan: [...duz.matchAll(/(?:^|\s)﹣ (.+?) \([\d.]+ms\)(?: #.*)?$/gm)].map((m) => m[1]!),
    temizIptal: hatalar.length > 0 && hatalar.every((h) => h === IPTAL_SATIRI) && !/(?:^|\s)(?:DÜŞTÜ: |✖ )/m.test(duz),
  };
}

// Listedeki her dosya bütün parçalarda tam bir kez bitmiş olmalı; atlanan test sınanmamıştır.
export function parcaHatalari(liste: readonly string[], parcalar: readonly ParcaKaydi[]): string[] {
  const sayi = new Map<string, number>();
  for (const d of parcalar.flatMap((p) => p.biten)) sayi.set(d, (sayi.get(d) ?? 0) + 1);
  return [
    ...(liste.length === 0 ? ['liste boş'] : []),
    ...liste.filter((d) => !sayi.has(d)).map((d) => `bitmedi: ${d}`),
    ...[...sayi].filter(([d, n]) => n > 1 && liste.includes(d)).map(([d, n]) => `${String(n)} kez koştu: ${d}`),
    ...[...sayi.keys()].filter((d) => !liste.includes(d)).map((d) => `listede yok: ${d}`),
    ...parcalar.flatMap((p) => p.atlanan).map((a) => `atlandı: ${a}`),
  ];
}

// yarida: testler koşarken, iş sınırına varmadan iptal edildi (parcaYaridaMi).
export interface BulutIsi { ad: string; basladi: boolean; yesil: boolean; yarida: boolean; kayit: ParcaKaydi | null }
export interface BulutKosusu {
  id: number; url: string; akis: string; olay: string; durum: string; sonuc: string | null; deneme: number; dal: string; commit: string; agac: string;
  // Koşunun adı "Yazar testi <kart> <taban sha>": girdiler API'de başka yerde görünmez.
  baslik: string; acilis: string; bitis: string;
}
export const kosuBasligi = (kart: string, taban: string): string => `Yazar testi ${kart} ${taban}`;

// Kanıt sayılan koşunun kendisi. Yeniden koşulup yeşile dönen sayılmaz: deneme numarası 1 olmalı.
export function bulutKosuHatalari(k: BulutKosusu, g: { kart: string; dal: string; taban: string; agac: string }): string[] {
  return [
    ...(k.akis === BULUT_AKISI ? [] : [`başka iş akışı (${k.akis})`]),
    ...(k.olay === 'workflow_dispatch' ? [] : [`başka olay (${k.olay})`]),
    ...(k.baslik === kosuBasligi(g.kart, g.taban) ? [] : [`kart ya da taban farklı ("${k.baslik}", beklenen "${kosuBasligi(g.kart, g.taban)}")`]),
    ...(k.dal === g.dal ? [] : [`dal farklı (${k.dal}, DEVIR.md'de ${g.dal})`]),
    ...(k.agac === g.agac ? [] : ['koşunun kodu yamayla aynı değil']),
    ...(k.deneme === 1 ? [] : [`${String(k.deneme)}. deneme; yalnız ilk deneme sayılır`]),
    ...(k.durum === 'completed' && k.sonuc !== 'success' ? [`yeşil bitmemiş (${k.sonuc ?? '?'})`] : []),
  ];
}

// Yeşil bitmemiş koşudan kalanlar. Hiçbir parçada test başlamadıysa null döner.
// dusen: test adımı başlamış ve yeşil bitmemiş parçaların bitmeyen dosyaları (düşen, süresi dolan).
// bilinmeyen: elle iptal edilen koşuda günlüğü iptale kadar tam ve kırmızısız parçanın bitmeyen dosyaları; sonuçları yok, düşmüş sayılmaz.
// Günlüğü yarıda kesik ya da tek kırmızı satırı olan parça böyle sayılmaz: deneme satırı dosyasını yazmaz, düşeni görüp koşuyu iptal etmek düşüşü silmemelidir.
export function kirmiziKalanlar(isler: readonly BulutIsi[], iptalEdildi: boolean): { dusen: string[]; bilinmeyen: string[] } | null {
  if (!isler.some((i) => i.basladi)) return null;
  const dusen = new Set<string>(), bilinmeyen = new Set<string>();
  for (const i of isler) {
    if (!i.basladi || i.yesil) continue;
    if (i.kayit === null || i.kayit.planli.length === 0) throw new Okunamadi(`${i.ad} günlüğünde dosya listesi yok`);
    const biten = new Set(i.kayit.biten), kume = iptalEdildi && i.yarida && i.kayit.temizIptal ? bilinmeyen : dusen;
    for (const d of i.kayit.planli) if (!biten.has(d)) kume.add(d);
  }
  return { dusen: [...dusen].sort(), bilinmeyen: [...bilinmeyen].filter((d) => !dusen.has(d)).sort() };
}

const YAZILAN_AD = 5;
// GitHub iş sınırına dayanan işi de "cancelled" yazabilir; ayıran süredir. Sınıra pay bırakılır, süresi okunamayan iş yarıda sayılmaz.
export const BULUT_IS_SINIRI_DK = 40;
const IS_SINIRI_PAYI_DK = 5;
export function parcaYaridaMi(i: { sonuc: string | null; adimSonucu: string | null; acilis: string | null; bitis: string | null }): boolean {
  const dk = (Date.parse(i.bitis ?? '') - Date.parse(i.acilis ?? '')) / 60_000;
  return i.sonuc === 'cancelled' && i.adimSonucu === 'cancelled' && dk >= 0 && dk < BULUT_IS_SINIRI_DK - IS_SINIRI_PAYI_DK;
}

// Yorum ve boşluk dışında içerik. Metindeki "//" de yorum sanılabilir: yanılma yönü "değişmemiş"tir, kanıt kabul edilmez.
export const yalinIcerik = (yol: string, metin: string): string =>
  (yol.endsWith('.sql') ? metin.replace(/--.*$/gm, '') : metin.replace(/\/\/.*$/gm, '')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, '');

// Düşen testin yeşile dönmesini açıklayan değişiklik: ürün kodu, testin kendisi ya da ithal ettiği test dosyası.
export function dususAciklanir(test: string, degisen: readonly string[], testKaynaklari: ReadonlyMap<string, string>): boolean {
  if (degisen.some((f) => /^(?:sunucu|paylasilan|istemci\/src|ekran-testleri)\//.test(f) && !/\.(?:test|spec)\.tsx?$/.test(f) && !f.endsWith('.md'))) return true;
  const zincir = new Set([test]);
  for (const f of zincir) for (const m of (testKaynaklari.get(f) ?? '').matchAll(ITHAL_YOLU)) zincir.add(posix.join(posix.dirname(f), m[1] ?? ''));
  return degisen.some((f) => zincir.has(f));
}

export class Okunamadi extends Error {}

export interface BulutKaynagi {
  kosu(id: number): BulutKosusu;
  // Kart ya da dalı aynı olan koşular; sayfalar eksiksiz okunur.
  gecmis(kart: string, dal: string): BulutKosusu[];
  isler(id: number): BulutIsi[];
  // Koşunun commit'iyle bugünkü ağaç arasında yorum ve boşluk dışında değişen dosyalar.
  degisenler(commit: string): string[];
}

export interface BulutSonucu { hatalar: string[]; satirlar: string[] }
export function bulutKaniti(kaynak: BulutKaynagi, kosuNo: number, g: { kart: string; dal: string; taban: string; agac: string; liste: readonly string[]; testKaynaklari: ReadonlyMap<string, string> }): BulutSonucu {
  const kosu = kaynak.kosu(kosuNo);
  const hatalar = bulutKosuHatalari(kosu, g);
  if (kosu.durum !== 'completed') throw new Okunamadi('koşu bitmedi');
  const isler = kaynak.isler(kosuNo);
  if (hatalar.length === 0) {
    for (const i of isler) if (i.kayit === null) throw new Okunamadi(`${i.ad} günlüğü okunamadı`);
    hatalar.push(...parcaHatalari(g.liste, isler.map((i) => i.kayit!)));
  }
  const satirlar = [`GitHub koşusu: ${kosu.url} · ağaç ${kosu.agac} · ${String(g.liste.length)} dosya · istekten sonuca ${String(Math.round((Date.parse(kosu.bitis) - Date.parse(kosu.acilis)) / 60_000))} dk`];
  for (const eski of kaynak.gecmis(g.kart, g.dal)) {
    if (eski.id === kosuNo || (eski.sonuc === 'success' && eski.deneme === 1)) continue;
    if (eski.durum !== 'completed') { satirlar.push(`Süren başka koşu: ${eski.url}`); continue; }
    const kalan = kirmiziKalanlar(kaynak.isler(eski.id), eski.sonuc === 'cancelled');
    if (kalan === null) { satirlar.push(`Testi başlamadan düşen koşu, sayılmadı: ${eski.url}`); continue; }
    const { dusen, bilinmeyen } = kalan;
    if (bilinmeyen.length > 0) satirlar.push(`İptal edilen koşu, sonucu bilinmeyen ${String(bilinmeyen.length)} dosya (${eski.url}): ${bilinmeyen.slice(0, YAZILAN_AD).join(', ')}${bilinmeyen.length > YAZILAN_AD ? ' …; tamamı koşunun günlüğünde (PLAN satırı olup "bitti" satırı olmayan)' : ''}`);
    const degisen = dusen.length === 0 ? [] : kaynak.degisenler(eski.commit);
    for (const d of dusen) {
      const aciklanir = dususAciklanir(d, degisen, g.testKaynaklari);
      satirlar.push(`Önce kırmızıydı: ${d} (${eski.url})`);
      if (!aciklanir) hatalar.push(`${d} önce düştü (${eski.url}), ürün kodu da test de değişmeden yeşile döndü`);
    }
  }
  return { hatalar, satirlar };
}

const akisKimligi = (depo: string, uc: string): string | null => {
  const r = spawnSync('git', ['rev-parse', '-q', '--verify', `${uc}:${BULUT_AKISI}`], { cwd: depo, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};

const BEKLEME_ARASI_MS = 30_000;
const EN_COK_BEKLEME_MS = 3 * 3_600_000;
const ARDISIK_HATA_SINIRI = 5;
const uyu = (ms: number): Promise<void> => new Promise((t) => { setTimeout(t, ms); });
// Koşu bitene kadar bekler. Tek okunamayan cevap denemeyi düşürmez (yerel testler baştan koşardı); --sure beklerken de geçerlidir.
export async function bulutBekle(kaynak: Pick<BulutKaynagi, 'kosu'>, no: number, son = Date.now() + EN_COK_BEKLEME_MS, bekle: () => Promise<void> = () => uyu(BEKLEME_ARASI_MS)): Promise<void> {
  for (let hata = 0; ;) {
    try {
      if (kaynak.kosu(no).durum === 'completed') return;
      hata = 0;
    } catch (h) {
      hata += 1;
      if (!(h instanceof Okunamadi) || hata >= ARDISIK_HATA_SINIRI) throw h;
    }
    if (Date.now() >= son) throw new Okunamadi('koşu bitmedi, bekleme süresi doldu');
    console.log('GitHub koşusu sürüyor, bekleniyor.');
    await bekle();
  }
}

const GH_SURE_MS = 60_000;
const GH_DENEME = 3;
const SAYFA = 100;
const EN_COK_SAYFA = 10;
const GECMIS_GUN = 30;
interface HamKosu { id: number; html_url: string; path: string; event: string; status: string; conclusion: string | null; run_attempt: number; head_branch: string; head_sha: string; display_title: string; created_at: string; updated_at: string; head_commit: { tree_id: string } | null; repository: { id: number }; head_repository: { id: number } | null }
interface HamIs { id: number; name: string; conclusion: string | null; started_at?: string | null; completed_at?: string | null; steps?: { name: string; status: string; conclusion: string | null }[] }

export function depoAdi(kok: string): string {
  const adres = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: kok, encoding: 'utf8' }).stdout.trim();
  const ad = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/i.exec(adres)?.[1];
  if (ad === undefined) throw new Okunamadi('origin adresi GitHub deposu değil');
  return ad;
}

export type GhCagrisi = (yol: string) => { status: number | null; stdout: string; stderr: string; error?: Error };
const ghApi: GhCagrisi = (yol) => spawnSync('gh', ['api', yol], { encoding: 'utf8', timeout: GH_SURE_MS, maxBuffer: 256 * 1024 * 1024 });

export function githubBulutKaynagi(kok: string, agac: string, depo: string, cagir: GhCagrisi = ghApi): BulutKaynagi {
  const gh = (yol: string): string => {
    for (let n = 1; ; n += 1) {
      const r = cagir(`repos/${depo}/${yol}`);
      if (r.status === 0) return r.stdout;
      if (n >= GH_DENEME) throw new Okunamadi(`GitHub okunamadı (${yol.split('?')[0] ?? ''}): ${sonSatirlar(`${r.stderr ?? ''}${r.error ? String(r.error) : ''}`, 1).join('')}`);
    }
  };
  const json = <T>(yol: string): T => { try { return JSON.parse(gh(yol)) as T; } catch (h) { throw h instanceof Okunamadi ? h : new Okunamadi(`GitHub cevabı bozuk (${yol})`); } };
  const cevir = (k: HamKosu): BulutKosusu => {
    if (k.head_repository?.id !== k.repository.id || !k.head_commit) throw new Okunamadi(`koşu ${String(k.id)} başka depodan ya da commit'i görünmüyor`);
    return { id: k.id, url: k.html_url, akis: k.path, olay: k.event, durum: k.status, sonuc: k.conclusion, deneme: k.run_attempt, dal: k.head_branch, commit: k.head_sha, agac: k.head_commit.tree_id, baslik: k.display_title, acilis: k.created_at, bitis: k.updated_at };
  };
  const sayfala = <T>(yol: string, oku: (c: never) => T[]): T[] => {
    const hepsi: T[] = [];
    for (let n = 1; n <= EN_COK_SAYFA; n += 1) {
      const s = oku(json<never>(`${yol}${yol.includes('?') ? '&' : '?'}per_page=${String(SAYFA)}&page=${String(n)}`));
      hepsi.push(...s);
      if (s.length < SAYFA) return hepsi;
    }
    throw new Okunamadi(`${yol.split('?')[0] ?? ''}: ${String(EN_COK_SAYFA * SAYFA)} satırdan uzun, tamamı okunamadı`);
  };
  return {
    kosu: (id) => cevir(json<HamKosu>(`actions/runs/${String(id)}`)),
    gecmis: (kart, dal) => {
      const gun = new Date(Date.now() - GECMIS_GUN * 86_400_000).toISOString().slice(0, 10);
      return sayfala(`actions/workflows/${basename(BULUT_AKISI)}/runs?created=%3E%3D${gun}`, (c: { workflow_runs: HamKosu[] }) => c.workflow_runs)
        .filter((k) => k.head_branch === dal || k.display_title.startsWith(`${kosuBasligi(kart, '')}`)).map(cevir);
    },
    // Yeniden koşulan koşuda önceki denemelerin işleri de gelir (filter=all): ilk denemenin kırmızısı gizlenmesin.
    isler: (id) => sayfala(`actions/runs/${String(id)}/jobs?filter=all`, (c: { jobs: HamIs[] }) => c.jobs).filter((i) => i.name.startsWith('sunucu')).map((i) => {
      const adim = i.steps?.find((a) => a.name === BULUT_TEST_ADIMI);
      const basladi = adim !== undefined && adim.conclusion !== 'skipped' && adim.status !== 'queued' && adim.status !== 'pending';
      return { ad: i.name, basladi, yesil: i.conclusion === 'success',
        yarida: parcaYaridaMi({ sonuc: i.conclusion, adimSonucu: adim?.conclusion ?? null, acilis: i.started_at ?? null, bitis: i.completed_at ?? null }),
        kayit: basladi ? parcaGunlugu(gh(`actions/jobs/${String(i.id)}/logs`)) : { planli: [], biten: [], atlanan: [], temizIptal: false } };
    }),
    degisenler: (commit) => {
      const git = (...a: string[]) => spawnSync('git', ['-c', 'core.quotePath=false', ...a], { cwd: agac, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
      if (git('cat-file', '-e', `${commit}^{commit}`).status !== 0) {
        const adres = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: kok, encoding: 'utf8' }).stdout.trim();
        if (git('fetch', '-q', '--no-tags', '--depth=1', adres, commit).status !== 0) throw new Okunamadi(`önceki koşunun kodu alınamadı (${commit.slice(0, 7)})`);
      }
      const liste = git('diff', '--name-only', '--no-renames', commit, 'HEAD');
      if (liste.status !== 0) throw new Okunamadi('önceki koşuyla fark alınamadı');
      const icerik = (uc: string, f: string): string => { const r = git('show', `${uc}:${f}`); return r.status === 0 ? yalinIcerik(f, r.stdout) : ''; };
      return liste.stdout.split('\n').filter(Boolean).filter((f) => icerik(commit, f) !== icerik('HEAD', f));
    },
  };
}

// İş akışının komutu; koşu dalın kodunda, paketler kurulmadan da çalışır.
//   bulut-plan <taban sha> <klasör> <süreler.json>   parçaları klasöre, matrisi standart çıktıya yazar
function bulutKomutu(argv: readonly string[]): number {
  const [komut, a = '', b = '', c = ''] = argv;
  const kok = process.cwd();
  if (komut === 'bulut-plan' && a !== '' && b !== '') {
    const plan = sunucuTestPlani(kok, a);
    const liste = bulutListesi(plan, dosyaBulucu(kok));
    if (!plan.some((x) => x.ad === STOK_ADIMI)) { console.error('Dilim stok sunucu testlerini koşturmuyor; yerel --vt kullanılır.'); return 1; }
    const sureler = existsSync(c) ? (JSON.parse(readFileSync(c, 'utf8')) as Sureler).sunucu ?? {} : {};
    const parcalar = bol(liste, BULUT_PARCA, new Map(Object.entries(sureler)));
    mkdirSync(b, { recursive: true });
    parcalar.forEach((p, i) => writeFileSync(join(b, `sunucu-${String(i + 1)}.txt`), `${p.join('\n')}\n`));
    console.error(`${String(liste.length)} dosya, ${String(parcalar.length)} parça`);
    console.log(`matris=${JSON.stringify(parcalar.map((_, i) => i + 1))}`);
    return 0;
  }
  console.error('Kullanım: node araclar/teslim-vt.ts bulut-plan <taban> <klasör> <süreler.json>');
  return 2;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = bulutKomutu(process.argv.slice(2));
