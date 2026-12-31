import type { Db } from '#cekirdek/db.ts';
import type { KaliteKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimGecisi } from './adim-gecisi-kurallar.ts';
import type { LotSoyuBagi } from './lot-siniri-kurallar.ts';

// 4694: hatalı parçayı işleyen adım; hurda, kabul ve şartlı kabul kararı verir. Sayım kalite adımınındır ama parça o adımın yerinde ve
// hâlindedir. sonAdim: parça bu adımdan çıkınca emrin ürünü olur (karar anında emirdeki rework ve tekrar adımları adımdan sonra durur).
export interface ParcaninAdimi { uretimEmriId: number; isEmriId: number; sonAdim?: boolean }

// Sağlam sayım olayı (kart #1289): girilen ya da düzeltilen sağlam adet, sayımla aynı işlemde dinleyicilere verilir (stok onu
// istasyon konumuna üretim girişi ya da düzeltme düşüşü yazar). Stok bu modülü okur; bu modül stoku ithal etseydi modüller
// döngüye girerdi. Bu yüzden dinleyici kendini kaydeder. Dinleyicinin reddi sayımla birlikte bütün işlemi geri alır.
export interface SaglamSayimOlayi {
  uretimEmriId: number;
  // Sayımın bağlandığı iş emri; iş emirsiz eski emirde null.
  isEmriId: number | null;
  istasyonId: number;
  kisiId: number;
  // Ondalık metin: artı giriş, eksi düzeltme. Sıfır fark olay değildir.
  fark: string;
  // karar_bekliyor: ilk parça kararı beklenirken sayılan parça; stok onu aynı partiye karar bekliyor diye yazar (131 b).
  kaliteDurumu: 'serbest' | 'karar_bekliyor' | 'sartli';
  // Parçayı bekleten, sınır dışı ölçüm ayırmasıysa onun kimliği; yoksa adımın ilk parça kararıdır.
  ayirmaId?: number;
  // Sayılan parçanın refakat partisi (kart #125); kartsız sayımda null. Geçerliliğini dinleyen stok denetler.
  refakatPartisiId: number | null;
  // 5511: partiyi sayan kişi okutmadı; terminal ya da stok istasyonda kendisi buldu.
  kartSistemden?: true;
  // 4514 b: "Stoğa girişi sınırlar"da ya da sınıra girmiş emirde stoğun yazacağı fark ve adımın bu olaydan önce stoğa yansıyanı (ondalık
  // metin). Yoksa stok fark ve sayımdan okuduğu öncekiyle yazar (bugünkü yol). Sayım dışı dinleyiciler (takım ömrü) bunları okumaz.
  stokFarki?: string;
  stokOncesi?: string;
  // Azalan parça yalnız bu sayımın lotundan düşer; lotun parçası istasyonda yoksa stok başka lota geçmez, reddeder.
  yalnizKendiLotu?: true;
  // Yalnız kabul ve şartlı kabul kararı verir; anlamı HurdaSayimOlayi'ndaki gibidir.
  kaliteKarariLotu?: true;
  parcaninAdimi?: ParcaninAdimi;
  // 4883: uzlaştırma (adım bitişi, fason dönüşü, kontrol) sayıyı düşüren bir istek değildir; istasyondan ayrılmış parça onu durdurmaz, uyarır.
  ayrilanDurdurmaz?: true;
  // Azalan parça sınır dışı ölçümle sağlamdan ayrılmış, hatalı kararı almıştır.
  olcumleAyrilan?: true;
}

// Dinleyici sayımı reddetmeden operatörü yönlendirebilir (kart #157): dönen uyarı sayım cevabına başlat cevabındaki gibi tek
// metin olarak eklenir. Uyarı sayımı durdurmaz; durdurması gereken dinleyici reddeder.
export type SaglamSayimDinleyicisi = (db: Db, olay: SaglamSayimOlayi) => Promise<{ uyari: string | null } | void>;

const dinleyiciler: SaglamSayimDinleyicisi[] = [];

// Dönen işlev kaydı kaldırır (testler kendi dinleyicisini bırakır).
export function saglamSayimDinle(dinleyici: SaglamSayimDinleyicisi): () => void {
  dinleyiciler.push(dinleyici);
  return () => {
    const i = dinleyiciler.indexOf(dinleyici);
    if (i >= 0) dinleyiciler.splice(i, 1);
  };
}

export async function saglamSayimiBildir(
  db: Db, olay: Omit<SaglamSayimOlayi, 'fark' | 'kaliteDurumu'> & { fark: number; kaliteDurumu?: SaglamSayimOlayi['kaliteDurumu'] },
): Promise<string | null> {
  if (olay.fark === 0) return null;
  // stok-yansimasi servis katmanını ithal eder; bu dosyayı da servis ithal ettiği için döngü ithalde değil çağrıda kurulur.
  const sy = await import('./stok-yansimasi.ts');
  const y = olay.isEmriId === null ? null : await sy.adimYansimasi(db, olay.uretimEmriId, olay.isEmriId, olay.fark);
  const ek = y === null ? {} : { stokFarki: String(y.fark), stokOncesi: String(y.once) };
  const uyarilar: string[] = [];
  for (const d of [...dinleyiciler]) {
    const sonuc = await d(db, { ...olay, fark: String(olay.fark), kaliteDurumu: olay.kaliteDurumu ?? 'serbest', ...ek });
    if (sonuc?.uyari) uyarilar.push(sonuc.uyari);
  }
  if (y !== null) {
    await sy.yansimaYaz(db, y);
    const u = sy.yansimaUyarisi(y);
    if (u) uyarilar.push(u);
  }
  uyarilar.push(...await stokZinciri(db, olay, y?.sira ?? null));
  return uyarilar.length === 0 ? null : uyarilar.join(' ');
}

// 4514 b: sayımsız stok yansıması (önceki adımın sayımı değişince sonraki adımın stoğa yansıyanı). Yalnız stok dinler; sayım, takım ömrü
// ve OEE bu olayı görmez. fark '0', stokFarki dolu gelir.
const stokYansimasiDinleyicileri: SaglamSayimDinleyicisi[] = [];

export function stokYansimasiDinle(dinleyici: SaglamSayimDinleyicisi): () => void {
  stokYansimasiDinleyicileri.push(dinleyici);
  return () => {
    const i = stokYansimasiDinleyicileri.indexOf(dinleyici);
    if (i >= 0) stokYansimasiDinleyicileri.splice(i, 1);
  };
}

// Adım bitişi: sira'dan sonraki adımlar uzlaşır (terminal bitişinde biten adım dahil; fason ve kontrol bitişinde ardılları, onların
// gireni değişir). Sınır yoksa ve sütun boşsa iş yok. İstasyonsuz bitişte (fason, kontrol) stok olayı adımın son sayım istasyonundadır.
export const stokUzlastir = (db: Db, olay: { uretimEmriId: number; kisiId: number; istasyonId: number | null }, sira: number): Promise<string[]> =>
  stokZinciri(db, olay, sira, true);

// Sayımı değişen adımdan sonraki adımlar uzlaşır. Adım sırası bilinmiyorsa (sınır yok) zincir de yoktur: Uyarır'da ve sınıra hiç
// girmemiş emirde stok bugünkü gibidir.
async function stokZinciri(db: Db, olay: { uretimEmriId: number; kisiId: number; istasyonId: number | null }, sira: number | null, ayrilanDurdurmaz = false): Promise<string[]> {
  if (sira === null) return [];
  const sy = await import('./stok-yansimasi.ts');
  const { adimSonSaglamSayimi, adimSonSayimIstasyonu } = await import('./sorgular.ts');
  return sy.zinciriUzlastir(db, olay.uretimEmriId, sira, async (y) => {
    const son = await adimSonSaglamSayimi(db, y.isEmriId);
    // Zincire yalnız sayımı ya da yansıyanı olan adım girer; sayım satırı istasyonsuz yazılmaz, istasyon bulunur.
    const istasyonId = y.istasyonId ?? olay.istasyonId ?? await adimSonSayimIstasyonu(db, y.isEmriId);
    if (istasyonId === null) throw new Error(`4514: OP ${String(y.opNo)} stok yansıması için istasyon bulunamadı`);
    const o: SaglamSayimOlayi = {
      uretimEmriId: olay.uretimEmriId, isEmriId: y.isEmriId, istasyonId, kisiId: olay.kisiId, fark: '0',
      kaliteDurumu: son?.kararBekliyor === true ? 'karar_bekliyor' : 'serbest', refakatPartisiId: son?.refakatPartisiId ?? null,
      stokFarki: String(y.fark), stokOncesi: String(y.once), ...(ayrilanDurdurmaz ? { ayrilanDurdurmaz: true } : {}),
    };
    const parcalar: string[] = [];
    for (const d of [...stokYansimasiDinleyicileri]) { const r = await d(db, o); if (r?.uyari) parcalar.push(r.uyari); }
    return parcalar.length === 0 ? null : parcalar.join(' ');
  });
}

// Hurda sayım olayı: girilen ya da geri alınan hurda, sayımla aynı işlemde dinleyicilere verilir (stok, hurdaya giden parçanın
// girdisini düşer). Sağlam olaydan ayrıdır: sağlam dinleyicisi hurdayı üretim girişi saymasın. Ret ve sıfır kuralı sağlamla aynıdır.
export interface HurdaSayimOlayi {
  uretimEmriId: number;
  isEmriId: number | null;
  istasyonId: number;
  kisiId: number;
  hurdaNedeniId: number;
  // Ondalık metin: artı hurda, eksi geri alma.
  fark: string;
  // Sayılan parçanın refakat partisi (kart #125); kartsız sayımda null. Geçerliliğini dinleyen stok denetler.
  refakatPartisiId: number | null;
  kartSistemden?: true;
  // 4620 D7c: yalnız kalite kararının iç yolu verir; kolda üst emrin lot kartı geçer (hurdanın hammaddesi hatalı parçanın lotundan).
  kaliteKarariLotu?: true;
  parcaninAdimi?: ParcaninAdimi;
}

// Dinleyici sağlamdaki gibi operatöre gidecek uyarı dönebilir (601 a: önceki adımın parçası istasyonda yoksa eksiye düşüldüğü).
export type HurdaSayimDinleyicisi = (db: Db, olay: HurdaSayimOlayi) => Promise<{ uyari: string | null } | void>;

const hurdaDinleyicileri: HurdaSayimDinleyicisi[] = [];

export function hurdaSayimDinle(dinleyici: HurdaSayimDinleyicisi): () => void {
  hurdaDinleyicileri.push(dinleyici);
  return () => {
    const i = hurdaDinleyicileri.indexOf(dinleyici);
    if (i >= 0) hurdaDinleyicileri.splice(i, 1);
  };
}

export async function hurdaSayimiBildir(db: Db, olay: Omit<HurdaSayimOlayi, 'fark'> & { fark: number }): Promise<string | null> {
  if (olay.fark === 0) return null;
  const uyarilar: string[] = [];
  for (const d of [...hurdaDinleyicileri]) {
    const sonuc = await d(db, { ...olay, fark: String(olay.fark) });
    if (sonuc?.uyari) uyarilar.push(sonuc.uyari);
  }
  return uyarilar.length === 0 ? null : uyarilar.join(' ');
}

// Karar bekleyen sayımın kalite kararı: emrin o ana kadar karar bekleyen adedi onayda sağlama, retde redde geçer. Stok aynı
// partideki karar bekleyen bakiyeyi serbest ya da red yapar; üretim girişi değildir, sağlam olayı bu yüzden çıkmaz.
export interface KaliteKarariOlayi {
  uretimEmriId: number;
  isEmriId: number | null;
  kisiId: number;
  karar: KaliteKarari;
  // Ondalık metin, artı.
  adet: string;
  // Adedin refakat partilerine dağılımı (kart #125), toplamı adettir; kartsız sayımda kimlik null. Geçerliliğini dinleyen stok denetler.
  // Tek olaydadır: birden çok partinin parçasını birlikte taşıyan teslim ancak toplam karara sığar.
  partiler: readonly KararPartisi[];
  // 5401: işin parçalarının geçtiği adımlar, bu karar yazılmadan önceki hâliyle; kararı beklerken sonraki adıma geçmiş parça da bulunsun diye.
  gecis: AdimGecisi | null;
}
export interface KararPartisi { refakatPartisiId: number | null; adet: string }

// Dinleyici kararı verene gidecek uyarı dönebilir: stokta karara bağlanamayan parça kararı durdurmaz.
export type KaliteKarariDinleyicisi = (db: Db, olay: KaliteKarariOlayi) => Promise<{ uyari: string | null } | void>;

const kararDinleyicileri: KaliteKarariDinleyicisi[] = [];

export function kaliteKarariDinle(dinleyici: KaliteKarariDinleyicisi): () => void {
  kararDinleyicileri.push(dinleyici);
  return () => {
    const i = kararDinleyicileri.indexOf(dinleyici);
    if (i >= 0) kararDinleyicileri.splice(i, 1);
  };
}

export async function kaliteKarariBildir(
  db: Db, olay: Omit<KaliteKarariOlayi, 'adet' | 'partiler'> & { partiler: readonly { refakatPartisiId: number | null; adet: number }[] },
): Promise<string | null> {
  const adet = olay.partiler.reduce((t, p) => t + p.adet, 0);
  if (adet === 0) return null;
  const uyarilar: string[] = [];
  for (const d of [...kararDinleyicileri]) {
    const sonuc = await d(db, { ...olay, adet: String(adet), partiler: olay.partiler.map((p) => ({ ...p, adet: String(p.adet) })) });
    if (sonuc?.uyari) uyarilar.push(sonuc.uyari);
  }
  return uyarilar.length === 0 ? null : uyarilar.join(' ');
}

// 4620 D5c2 (KURGU T8): sayımın üretim lotunda mı olduğu stoktadır (kart numaralı lot mu, kartsızda emir lot akışında mı). Stok bu modülü
// okur; çözücü kablolamayla bağlanır, salt okunurdur. Bağlı değilse (lotsuz kurulum) kural uygulanmaz.
export type LotluSayimCozucusu = (db: Db, g: { uretimEmriId: number; ustEmirId: number | null; refakatPartisiId: number | null }) => Promise<boolean>;
let lotluSayimCozucusu: LotluSayimCozucusu | null = null;
export function lotluSayimCozucusuKaydet(c: LotluSayimCozucusu | null): void { lotluSayimCozucusu = c; }
export const lotluSayimMi = (db: Db, g: Parameters<LotluSayimCozucusu>[1]): Promise<boolean> =>
  lotluSayimCozucusu === null ? Promise.resolve(false) : lotluSayimCozucusu(db, g);

// 4620 D7a (KURGU T2): sayım satırı lotu taşır. Kart verilmediyse lotu stok seçer (istasyondaki tek lot; operatörde birden çok lot 400,
// öteki kanallarda en eski lot ve iz). Bağlı değilse (lotsuz kurulum) verilen kart aynen kalır.
// katilan: sayılan adımda ya da öncesinde emre katılmış partiler; lotları emrinkinin yanında adaydır.
export interface SayimEmriLotu { lotlu: boolean; emirler: number[]; tasinanMalzeme: number | null; katilan: number[] }
export type SayimEmriCozucusu = (db: Db, uretimEmriId: number, katilan: readonly number[]) => Promise<SayimEmriLotu>;
// adaylar: birden çok lotun parçası sayılabiliyorsa seçilen başta, istasyondaki işlenebilir adetleriyle.
export interface SayimLotuAdayi { id: number; lotNo: string; adet: number }
export interface SayimLotu { refakatPartisiId: number | null; uyari: string | null; sistemden?: true; yetmedi?: true; adaylar?: SayimLotuAdayi[] }
export type SayimLotuCozucusu = (db: Db, g: { emir: SayimEmriLotu; uretimEmriId: number; isEmriId: number | null; istasyonId: number; kisiId: number; refakatPartisiId: number | null; operator: boolean; yeten?: (adaylar: readonly number[]) => Promise<number | null>; artan?: { isEmriId: number } }) =>
  Promise<SayimLotu>;
let sayimEmriCozucusu: SayimEmriCozucusu | null = null;
let sayimLotuCozucusu: SayimLotuCozucusu | null = null;
export function sayimEmriCozucusuKaydet(c: SayimEmriCozucusu | null): void { sayimEmriCozucusu = c; }
export function sayimLotuCozucusuKaydet(c: SayimLotuCozucusu | null): void { sayimLotuCozucusu = c; }
export const sayimLotuBagli = (): { emir: SayimEmriCozucusu; lot: SayimLotuCozucusu } | null =>
  sayimEmriCozucusu === null || sayimLotuCozucusu === null ? null : { emir: sayimEmriCozucusu, lot: sayimLotuCozucusu };

// Eksi sayımın lot sınırı: lotun soyunu stok verir (numarasız kartta null, sınır yok). Bağlı değilse (lotsuz kurulum) sınır uygulanmaz.
export type LotSoyuCozucusu = (db: Db, g: { uretimEmriId: number; isEmriId: number; lotId: number; kartlar: readonly number[] }) => Promise<LotSoyuBagi[] | null>;
let lotSoyuCozucusu: LotSoyuCozucusu | null = null;
export function lotSoyuCozucusuKaydet(c: LotSoyuCozucusu | null): void { lotSoyuCozucusu = c; }
export const lotSoyu = (db: Db, g: Parameters<LotSoyuCozucusu>[1]): Promise<LotSoyuBagi[] | null> => (lotSoyuCozucusu === null ? Promise.resolve(null) : lotSoyuCozucusu(db, g));

// Sınır dışı ölçümü açık duran adımda yeni sayılan parça kalite kararını bekler. Ölçüm Kalite Merkezi'nindir; o bu modülü okuduğu için
// çözücü bağlanır. Bağlanmamışsa parça bugünkü gibi sağlam sayılır.
export type OlcumAyirmasiCozucusu = (db: Db, g: { isEmriId: number; makineId: number; an: string }) => Promise<number | null>;
let cozucu: OlcumAyirmasiCozucusu | null = null;
export function olcumAyirmasiCozucusuKaydet(c: OlcumAyirmasiCozucusu | null): void { cozucu = c; }
export const sayimiTutanAyirma = async (db: Db, g: { isEmriId: number | null; makineId: number | null; an: string }): Promise<number | null> =>
  (cozucu === null || g.isEmriId === null || g.makineId === null ? null : cozucu(db, { isEmriId: g.isEmriId, makineId: g.makineId, an: g.an }));
// Hatalı kaydını ayrılan parçanın kararı mı açtı?
export type AyirmaKaydiCozucusu = (db: Db, hataliKaydiId: number) => Promise<boolean>;
let kayitCozucusu: AyirmaKaydiCozucusu | null = null;
export function ayirmaKaydiCozucusuKaydet(c: AyirmaKaydiCozucusu | null): void { kayitCozucusu = c; }
export const ayirmaKaydiMi = async (db: Db, hataliKaydiId: number): Promise<boolean> => kayitCozucusu !== null && kayitCozucusu(db, hataliKaydiId);
