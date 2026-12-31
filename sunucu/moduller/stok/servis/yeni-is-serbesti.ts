import type { Db } from '#cekirdek/db.ts';
import { siparisDepoCikislari } from '../../sevkiyat/disari.ts';
import { satirIadeleri, sevkEdilecekKalemler, uretilecekKalemler } from '../../siparisler/disari.ts';
import { malzemeyiIsteyenEmirler, siparisSatirlarininGelirEmirleri, siparisSatirlarininGelirTelafileri } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { otekiSonAdimlarinSaglami } from './donen-parca.ts';
import { kullanilabilirStatu } from './rezerve.ts';
import { hamIhtiyaclari } from './verilen.ts';

// 5666: yeni açılacak emrin güvenebileceği stok. Kullanılabilir (statüsüz, başka işe ayrılmamış) stoktan üç söz daha düşülür: öteki açık ve taslak
// emirlerin henüz ayrılmamış ihtiyacı, onaylı siparişlerin "stoktan" kaleminin sevk edilmemiş kalanı ve "üret" kalemi için üretilip sevk bekleyen
// adet. Böylece iki sipariş aynı stoğa güvenmez.
export interface YeniIsSerbesti { serbest: number; bekleyen: number }
export interface StoktanKalem { satirId: number; malzemeNo: number; miktar: number }
const SINIRSIZ = 10n ** 15n;

// Kilit almaz; aynı anda açılan siparişleri çağıran sıraya sokar. haricEmirler: iptal edilecek ya da çağıranın kendi emri. ekKalemler: henüz onaylanmamış siparişin stoktan kalemleri.
export async function yeniIseSerbest(
  db: Db, malzemeNolari: readonly number[], g: { haricEmirler?: readonly number[]; ekKalemler?: readonly StoktanKalem[] },
): Promise<Map<number, YeniIsSerbesti>> {
  const nolar = [...new Set(malzemeNolari)].sort((a, b) => a - b);
  if (nolar.length === 0) return new Map();
  const emirler = (await malzemeyiIsteyenEmirler(db, nolar)).filter((e) => g.haricEmirler?.includes(e.id) !== true);
  const bekleyen = new Map<number, bigint>();
  const ekle = (m: number, n: bigint): void => { if (n > 0n) bekleyen.set(m, (bekleyen.get(m) ?? 0n) + n); };
  for (const x of await ayrilmamislar(db, nolar, emirler)) ekle(x.malzemeId, x.miktar);
  const kalemler = new Map((g.ekKalemler ?? []).map((k) => [k.satirId, { malzemeNo: k.malzemeNo, miktar: k.miktar }]));
  for (const k of await sevkEdilecekKalemler(db)) if (k.karsilama === 'stok') kalemler.set(k.siparisSatiriId, { malzemeNo: k.malzemeNo, miktar: Number(k.miktar) });
  const ilgili = [...kalemler].filter(([, k]) => nolar.includes(k.malzemeNo));
  const cikan = new Map<number, number>();
  for (const c of ilgili.length === 0 ? [] : await siparisDepoCikislari(db, ilgili.map(([id]) => id), [])) {
    if (c.satisSiparisSatiriId !== null) cikan.set(c.satisSiparisSatiriId, (cikan.get(c.satisSiparisSatiriId) ?? 0) + Number(c.adet));
  }
  for (const [id, k] of ilgili) ekle(k.malzemeNo, binde(Math.max(0, k.miktar - (cikan.get(id) ?? 0)).toFixed(3)));
  for (const [m, n] of await sevkBekleyenUretim(db, nolar)) ekle(m, n);
  const sonuc = new Map<number, YeniIsSerbesti>();
  for (const m of nolar) {
    const eldeki = await kullanilabilirStatu(db, m, null, null, SINIRSIZ);
    const b = bekleyen.get(m) ?? 0n;
    const kalan = (eldeki > 0n ? eldeki : 0n) - b;
    sonuc.set(m, { serbest: Number(bindenMetin(kalan > 0n ? kalan : 0n)), bekleyen: Number(bindenMetin(b)) });
  }
  return sonuc;
}

// Verilen emirlerin stoktan bekledikleri: henüz verilmemiş ve kendisine ayrılmamış ihtiyaç (5688).
export async function emirlerinBekledigi(db: Db, malzemeNolari: readonly number[], emirIdleri: readonly number[]): Promise<{ emirId: number; malzemeNo: number; miktar: number }[]> {
  const emirler = (await malzemeyiIsteyenEmirler(db, malzemeNolari)).filter((e) => emirIdleri.includes(e.id));
  return (await ayrilmamislar(db, malzemeNolari, emirler)).flatMap((x) => (x.miktar > 0n ? [{ emirId: x.emirId, malzemeNo: x.malzemeId, miktar: Number(bindenMetin(x.miktar)) }] : []));
}
// Taslağa ayrılan, kullanılabilir stoktan düşülmez (yalnız açık emrinki düşülür); ihtiyacının tamamı sayılır.
async function ayrilmamislar(db: Db, nolar: readonly number[], emirler: readonly { id: number; taslak: boolean }[]): Promise<{ emirId: number; malzemeId: number; miktar: bigint }[]> {
  if (emirler.length === 0) return [];
  const taslak = new Set(emirler.filter((e) => e.taslak).map((e) => e.id));
  return (await hamIhtiyaclari(db, emirler.map((e) => e.id))).filter((x) => nolar.includes(x.malzemeId))
    .map((x) => ({ emirId: x.emirId, malzemeId: x.malzemeId, miktar: taslak.has(x.emirId) ? x.istenen : x.istenen - x.ayrilan }));
}

// Sipariş için üretilmiş ama gönderilmemiş parça rafta boş görünür, müşterinindir. Üretilmemiş adet düşülmez: onu kalemin kendi emri getirir.
async function sevkBekleyenUretim(db: Db, nolar: readonly number[]): Promise<[number, bigint][]> {
  const kalemler = (await uretilecekKalemler(db)).filter((k) => nolar.includes(k.malzemeNo));
  if (kalemler.length === 0) return [];
  const satirlar = kalemler.map((k) => k.siparisSatiriId);
  const emirler = await siparisSatirlarininGelirEmirleri(db, satirlar);
  const telafiler = await siparisSatirlarininGelirTelafileri(db, satirlar);
  const satiri = new Map(satirlar.flatMap((id) => [...(emirler.get(id) ?? []), ...(telafiler.get(id) ?? [])].map((e) => [e.emirId, id] as const)));
  const cikan = new Map<number, bigint>();
  for (const c of await siparisDepoCikislari(db, satirlar, [...satiri.keys()])) {
    const id = c.satisSiparisSatiriId ?? satiri.get(c.uretimEmriId ?? 0);
    if (id !== undefined) cikan.set(id, (cikan.get(id) ?? 0n) + binde(Number(c.adet).toFixed(3)));
  }
  const iadeler = await satirIadeleri(db, satirlar);
  const sonuc: [number, bigint][] = [];
  for (const k of kalemler) {
    let uretilen = 0n;
    for (const e of [...(emirler.get(k.siparisSatiriId) ?? []), ...(telafiler.get(k.siparisSatiriId) ?? [])]) {
      uretilen += e.durum === 'bitti' ? binde(String(e.saglam ?? 0)) : await otekiSonAdimlarinSaglami(db, e.emirId, 0);
    }
    const giden = cikan.get(k.siparisSatiriId) ?? 0n, iade = iadeler.get(k.siparisSatiriId);
    const kalan = binde((k.miktar + (iade?.ek ?? 0)).toFixed(3)) - giden;
    // 5818: iadenin yerine gidecek adet yeni emir açılmadan raftan karşılanır; üretilmiş olması beklenmez, gidince beklenmez.
    const raftan = uretilen + binde((iade?.gonderilecek ?? 0).toFixed(3)) - giden;
    if (raftan > 0n) sonuc.push([k.malzemeNo, raftan < kalan ? raftan : kalan]);
  }
  return sonuc;
}
