import type { SartSatiri } from './teklif-sartlari.ts';
import type { PurchaseRequest } from './tipler.ts';
import type { GirisAlani, GirisTuru } from './toplu-teklif.ts';

// 4418 D9 (kullanıcı 06:17 "b"): teklif toplama sayfasında tek ortak tablo. Solda kalem, yanında ölçüt sütunu, sütunlarda tedarikçi;
// her kalem birkaç ölçüt satırıdır ("tablo içinde tablo"). Üstte tedarikçi satırı (cevap ve tedarikçi düğmeleri), altta teklif
// geneli (toplam, teslim, vade; öteki ayrıntılar kapalı satırda). Bu dosya yalnız satır sırasını kurar; hücreyi ekran çizer.
// 4510: birim fiyat tedarikçinin verdiği para birimi ve birimle ilk satırdır; altında vade ve iskonto sonrası bugünkü birim maliyet.
export type KalemOlcutu = 'fiyat' | 'bugun' | 'tutar' | 'secim';
export const OLCUT_ADI: Record<KalemOlcutu, string> = { fiyat: 'Birim fiyat', bugun: 'Bugünkü birim maliyet', tutar: 'Toplam', secim: 'Seçim' };
export type TabloSatiri =
  | { tur: 'firma'; anahtar: string }
  | { tur: 'kalem'; anahtar: string; kalemId: string; olcut: KalemOlcutu; ilk: boolean; son: boolean }
  | { tur: 'genel'; anahtar: string; sart: SartSatiri; ilk: boolean }
  | { tur: 'diger'; anahtar: string; sayi: number; acik: boolean };

// 4451 (kullanıcı 13.12 madde 4): birim fiyat, toplam, teslim süresi, teslim tarihi, teslim şekli ve vade görünür; öteki ayrıntılar
// hem karşılaştırmada hem girişte kapalı "Diğer ayrıntılar" satırının altındadır. Sıra bu listenin sırasıdır.
const GORUNUR_SARTLAR: readonly string[] = ['toplam', 'termin', 'teslim-tarihi', 'teslim-sekli', 'odeme'];
// 5130: teklif girişi karşılaştırma tablosunun kendi satırlarında yapılır; girilen tedarikçinin sütununda satırın hücresi kutuya döner,
// satırlar ve öteki tedarikçiler yerinde kalır. Burada hangi satırda hangi alanların girildiği yazılır. Para birimi fiyatın anlamını
// taşıdığından tedarikçi satırındadır, birim fiyat kalemin "Birim fiyat" satırındadır; tablodaki öteki satırlar hesaplanır, girilmez.
export type SartAlani = Exclude<GirisAlani, 'currency'> | 'leadDate';
export interface SartGirisi { alan: SartAlani; ad: string; girdi: GirisTuru | 'termin'; /** Kutunun üstündeki kısa ad; satır adı yetmiyorsa. */ kisa: string }
const SART_GIRISLERI: Readonly<Record<string, readonly SartGirisi[]>> = {
  termin: [{ alan: 'leadDays', ad: 'Teslim süresi (gün)', girdi: 'gun', kisa: 'gün' }],
  'teslim-tarihi': [{ alan: 'leadDate', ad: 'Teslim tarihi', girdi: 'termin', kisa: 'teklif tarihinden' }],
  'teslim-sekli': [{ alan: 'deliveryTerm', ad: 'Teslim şekli', girdi: 'teslim', kisa: '' }],
  odeme: [{ alan: 'payDays', ad: 'Vade (gün)', girdi: 'gun', kisa: 'vade, gün' }, { alan: 'advancePct', ad: 'Avans %', girdi: 'sayi', kisa: 'avans, %' }],
  'toplam-tl': [{ alan: 'fxRate', ad: 'Teklif günü kuru', girdi: 'sayi', kisa: 'teklif günü kuru' }],
  iskonto: [{ alan: 'discountPct', ad: 'İskonto %', girdi: 'sayi', kisa: '%' }],
  nakliye: [{ alan: 'deliveryIncluded', ad: 'Nakliye fiyata dahil', girdi: 'evet', kisa: '' }, { alan: 'shipping', ad: 'Nakliye bedeli', girdi: 'sayi', kisa: 'nakliye' },
    { alan: 'otherCost', ad: 'Tedarikçiye ödenen masraf', girdi: 'sayi', kisa: 'tedarikçiye masraf' }, { alan: 'thirdPartyCost', ad: 'Başkasına ödenen masraf', girdi: 'sayi', kisa: 'başkasına masraf' }],
  garanti: [{ alan: 'warrantyMonths', ad: 'Garanti (ay)', girdi: 'gun', kisa: 'ay' }],
  gecerlilik: [{ alan: 'date', ad: 'Teklif tarihi', girdi: 'tarih', kisa: 'teklif tarihi' }, { alan: 'validUntil', ad: 'Geçerlilik', girdi: 'tarih', kisa: 'geçerlilik' }],
  uygun: [{ alan: 'compliant', ad: 'Teknik şartlara uygun', girdi: 'evet', kisa: '' }],
  not: [{ alan: 'note', ad: 'Not', girdi: 'metin', kisa: '' }],
};
const TUTAR_ALANLARI: readonly SartAlani[] = ['shipping', 'otherCost', 'thirdPartyCost'];
/** Satırda girilen alanlar; hesaplanan satırda (toplam, son alış, geçmiş teslimat, proforma) boş. Kur yalnız döviz teklifinde sorulur;
 *  tutar kutusunun yanında teklifin para birimi yazar. */
export const sartGirisleri = (sart: string, paraBirimi: string): readonly SartGirisi[] =>
  (SART_GIRISLERI[sart] ?? []).filter((x) => x.alan !== 'fxRate' || paraBirimi !== 'TRY').map((x) => (TUTAR_ALANLARI.includes(x.alan) ? { ...x, kisa: `${x.kisa}, ${paraBirimi}` } : x));
/** Hata alanı girişte görünür satırda mı (fiyat ve basamak kalem satırındadır; "tarih" teslim tarihidir). */
export const girisAlaniGorunur = (alan: string): boolean => ['fiyat', 'basamak', 'tarih', 'currency'].includes(alan)
  || GORUNUR_SARTLAR.some((a) => (SART_GIRISLERI[a] ?? []).some((x) => x.alan === alan));
const DIGER = (sayi: number, acik: boolean): TabloSatiri => ({ tur: 'diger', anahtar: 'diger', sayi, acik });

/** Fiyat görmeyende birim fiyat ve toplam satırı yoktur (3401-1 a); teklif geneli satırlarını teklifSartlari zaten süzer. */
export function teklifTablosuSatirlari(r: PurchaseRequest, sartlar: readonly SartSatiri[], fiyatGorur: boolean, digerAcik = false): TabloSatiri[] {
  const olcutler: KalemOlcutu[] = fiyatGorur ? ['fiyat', 'bugun', 'tutar', 'secim'] : ['secim'];
  const kalemler = (r.items ?? []).flatMap((k): TabloSatiri[] => olcutler.map((o, i) => ({
    tur: 'kalem', anahtar: `k-${k.id}-${o}`, kalemId: k.id, olcut: o, ilk: i === 0, son: i === olcutler.length - 1,
  })));
  const gorunur = GORUNUR_SARTLAR.flatMap((a) => sartlar.filter((x) => x.anahtar === a));
  const diger = sartlar.filter((x) => !GORUNUR_SARTLAR.includes(x.anahtar));
  const genel = gorunur.map((x, i): TabloSatiri => ({ tur: 'genel', anahtar: `g-${x.anahtar}`, sart: x, ilk: i === 0 }));
  const gizli = digerAcik ? diger.map((x): TabloSatiri => ({ tur: 'genel', anahtar: `g-${x.anahtar}`, sart: x, ilk: false })) : [];
  return [{ tur: 'firma', anahtar: 'firma' }, ...kalemler, ...genel, ...(diger.length ? [DIGER(diger.length, digerAcik), ...gizli] : [])];
}
/** 4451 madde 5: kalem kalem karşılaştırma; her kalemin altında tedarikçi başına bir satır (alt alta). */
export interface KalemKalemSatiri { anahtar: string; kalemId: string; firmaId: string }
export function kalemKalemSatirlari(r: PurchaseRequest, firmaIdleri: readonly string[]): KalemKalemSatiri[] {
  return (r.items ?? []).flatMap((k) => firmaIdleri.map((f) => ({ anahtar: `kk-${k.id}-${f}`, kalemId: k.id, firmaId: f })));
}
/** Satırın biçim türü (ortak Tablo `satirTuru`): kalem bloğunun ilk ve son satırı, tedarikçi ve genel bölümün başı. */
export function satirBicimi(x: TabloSatiri): string {
  if (x.tur === 'firma') return 'firma';
  if (x.tur === 'diger') return 'diger';
  if (x.tur === 'genel') return x.ilk ? 'genel genel-ilk' : 'genel';
  return ['kalem', x.ilk ? 'kalem-ilk' : '', x.son ? 'kalem-son' : '', x.olcut === 'secim' ? 'secim' : ''].filter(Boolean).join(' ');
}
