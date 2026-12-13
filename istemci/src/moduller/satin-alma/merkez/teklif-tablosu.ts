import type { SartSatiri } from './teklif-sartlari.ts';
import type { PurchaseRequest } from './tipler.ts';

// 4418 D9 (kullanıcı 06:17 "b"): teklif toplama sayfasında tek ortak tablo. Solda kalem, yanında ölçüt sütunu, sütunlarda tedarikçi;
// her kalem birkaç ölçüt satırıdır ("tablo içinde tablo"). Üstte tedarikçi satırı (cevap, form, e-posta, teklif gir/düzenle),
// altta teklif geneli (toplam, net maliyet, nakliye, garanti ...). Bu dosya yalnız satır sırasını kurar; hücreyi ekran çizer.
export type KalemOlcutu = 'fiyat' | 'tutar' | 'termin' | 'vade' | 'secim';
export const OLCUT_ADI: Record<KalemOlcutu, string> = { fiyat: 'Birim fiyat', tutar: 'Tutar', termin: 'Termin', vade: 'Vade', secim: 'Seçim' };
export type TabloSatiri =
  | { tur: 'firma'; anahtar: string }
  | { tur: 'kalem'; anahtar: string; kalemId: string; olcut: KalemOlcutu; ilk: boolean; son: boolean }
  | { tur: 'genel'; anahtar: string; sart: SartSatiri; ilk: boolean };

/** Fiyat görmeyende birim fiyat ve tutar satırı yoktur (3401-1 a); teklif geneli satırlarını teklifSartlari zaten süzer. */
export function teklifTablosuSatirlari(r: PurchaseRequest, sartlar: readonly SartSatiri[], fiyatGorur: boolean): TabloSatiri[] {
  const olcutler: KalemOlcutu[] = fiyatGorur ? ['fiyat', 'tutar', 'termin', 'vade', 'secim'] : ['termin', 'vade', 'secim'];
  const kalemler = (r.items ?? []).flatMap((k): TabloSatiri[] => olcutler.map((o, i) => ({
    tur: 'kalem', anahtar: `k-${k.id}-${o}`, kalemId: k.id, olcut: o, ilk: i === 0, son: i === olcutler.length - 1,
  })));
  const genel = sartlar.map((x, i): TabloSatiri => ({ tur: 'genel', anahtar: `g-${x.anahtar}`, sart: x, ilk: i === 0 }));
  return [{ tur: 'firma', anahtar: 'firma' }, ...kalemler, ...genel];
}
/** Satırın biçim türü (ortak Tablo `satirTuru`): kalem bloğunun ilk ve son satırı, tedarikçi ve genel bölümün başı. */
export function satirBicimi(x: TabloSatiri): string {
  if (x.tur === 'firma') return 'firma';
  if (x.tur === 'genel') return x.ilk ? 'genel genel-ilk' : 'genel';
  return ['kalem', x.ilk ? 'kalem-ilk' : '', x.son ? 'kalem-son' : '', x.olcut === 'secim' ? 'secim' : ''].filter(Boolean).join(' ');
}
