import type { SartSatiri } from './teklif-sartlari.ts';
import type { PurchaseRequest } from './tipler.ts';
import { GIRIS_ALANLARI, type GirisAlani, type GirisTuru } from './toplu-teklif.ts';

// 4418 D9 (kullanıcı 06:17 "b"): teklif toplama sayfasında tek ortak tablo. Solda kalem, yanında ölçüt sütunu, sütunlarda tedarikçi;
// her kalem birkaç ölçüt satırıdır ("tablo içinde tablo"). Üstte tedarikçi satırı (cevap, form, e-posta, teklif gir/düzenle),
// altta teklif geneli (toplam, net maliyet, nakliye, garanti ...). Bu dosya yalnız satır sırasını kurar; hücreyi ekran çizer.
export type KalemOlcutu = 'fiyat' | 'tutar' | 'termin' | 'vade' | 'secim';
export const OLCUT_ADI: Record<KalemOlcutu, string> = { fiyat: 'Birim fiyat', tutar: 'Tutar', termin: 'Termin', vade: 'Vade', secim: 'Seçim' };
export type TabloSatiri =
  | { tur: 'firma'; anahtar: string }
  | { tur: 'kalem'; anahtar: string; kalemId: string; olcut: KalemOlcutu; ilk: boolean; son: boolean }
  | { tur: 'genel'; anahtar: string; sart: SartSatiri; ilk: boolean }
  | { tur: 'giris-kalem'; anahtar: string; kalemId: string }
  | { tur: 'giris-sart'; anahtar: string; alan: GirisAlani | 'leadDate'; ad: string; girdi: GirisTuru | 'termin'; ilk: boolean }
  | { tur: 'giris-sonuc'; anahtar: string; sonuc: GirisSonucu; ad: string; ilk: boolean };
export type GirisSonucu = 'toplam' | 'tl' | 'net';
const GIRIS_SONUCLARI: readonly (readonly [GirisSonucu, string])[] = [['toplam', 'Toplam (teklif para biriminde)'], ['tl', 'TL karşılığı'], ['net', 'Net bugünkü maliyet']];

/** Fiyat görmeyende birim fiyat ve tutar satırı yoktur (3401-1 a); teklif geneli satırlarını teklifSartlari zaten süzer. */
export function teklifTablosuSatirlari(r: PurchaseRequest, sartlar: readonly SartSatiri[], fiyatGorur: boolean): TabloSatiri[] {
  const olcutler: KalemOlcutu[] = fiyatGorur ? ['fiyat', 'tutar', 'termin', 'vade', 'secim'] : ['termin', 'vade', 'secim'];
  const kalemler = (r.items ?? []).flatMap((k): TabloSatiri[] => olcutler.map((o, i) => ({
    tur: 'kalem', anahtar: `k-${k.id}-${o}`, kalemId: k.id, olcut: o, ilk: i === 0, son: i === olcutler.length - 1,
  })));
  const genel = sartlar.map((x, i): TabloSatiri => ({ tur: 'genel', anahtar: `g-${x.anahtar}`, sart: x, ilk: i === 0 }));
  return [{ tur: 'firma', anahtar: 'firma' }, ...kalemler, ...genel];
}
/** 4442: giriş kipi (bütün tedarikçilerin teklifi tek seferde): kalem başına tek birim fiyat satırı, altında ticari şartlar ve
 *  canlı sonuç. Termin, vade ve seçim satırları girişte yoktur (şartlar teklif genelinde girilir). */
export function girisSatirlari(r: PurchaseRequest): TabloSatiri[] {
  const kalemler = (r.items ?? []).map((k): TabloSatiri => ({ tur: 'giris-kalem', anahtar: `gk-${k.id}`, kalemId: k.id }));
  // Termin gün ya da tarih olarak girilir (teklif tarihinden sayılır); saklanan gündür, tarih satırı günün karşılığıdır.
  const sartlar = GIRIS_ALANLARI.flatMap(([alan, ad, girdi], i): TabloSatiri[] => [
    { tur: 'giris-sart', anahtar: `gs-${alan}`, alan, ad, girdi, ilk: i === 0 },
    ...(alan === 'leadDays' ? [{ tur: 'giris-sart', anahtar: 'gs-leadDate', alan: 'leadDate', ad: 'Termin tarihi', girdi: 'termin', ilk: false } as const] : []),
  ]);
  const sonuc = GIRIS_SONUCLARI.map(([x, ad], i): TabloSatiri => ({ tur: 'giris-sonuc', anahtar: `gr-${x}`, sonuc: x, ad, ilk: i === 0 }));
  return [{ tur: 'firma', anahtar: 'firma' }, ...kalemler, ...sartlar, ...sonuc];
}
/** Satırın biçim türü (ortak Tablo `satirTuru`): kalem bloğunun ilk ve son satırı, tedarikçi ve genel bölümün başı. */
export function satirBicimi(x: TabloSatiri): string {
  if (x.tur === 'firma') return 'firma';
  if (x.tur === 'genel') return x.ilk ? 'genel genel-ilk' : 'genel';
  if (x.tur === 'giris-kalem') return 'kalem kalem-ilk kalem-son giris';
  if (x.tur === 'giris-sart') return x.ilk ? 'genel genel-ilk giris' : 'genel giris';
  if (x.tur === 'giris-sonuc') return x.ilk ? 'genel genel-ilk sonuc' : 'genel sonuc';
  return ['kalem', x.ilk ? 'kalem-ilk' : '', x.son ? 'kalem-son' : '', x.olcut === 'secim' ? 'secim' : ''].filter(Boolean).join(' ');
}
