import * as ortakDosyalar from '../moduller/ortak-dosyalar/disari.ts';
import { siparisAyrintisi } from '../moduller/siparisler/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';

// Birden çok modülün bağ dosyasının kullandığı yardımcılar.
// 2067 (kart 3288-2): müşteri, sipariş ve proje klasörleri. Ortak Dosyalar kaynak modülleri ithal etmez; kaydın zinciri (firma,
// sipariş, proje) burada kaynakların `disari.ts`'inden kurulur. Yalnız müşteri (ya da ikisi) türündeki firmaya klasör açılır.
export type Zincir = ortakDosyalar.KayitZinciri;
export const musteriMi = (tur: string) => tur === 'musteri' || tur === 'ikisi';
export const firmaBilgisi = (f: { id: number; kod: string | null; ad: string }) => ({ id: f.id, kod: f.kod, ad: f.ad });
export const siparisBilgisi = (s: { id: number; no: string; musteriSiparisNo: string | null; durum: string }) =>
  ({ id: s.id, no: s.no, musteriSiparisNo: s.musteriSiparisNo, iptal: s.durum === 'iptal' });
export async function siparisOku(db: Db, id: number) {
  try {
    return await siparisAyrintisi(db, id);
  } catch (h) {
    if (h instanceof UygulamaHatasi && h.durum === 404) return null;
    throw h;
  }
}
export const esitle = (oku: (db: Db, id: number) => Promise<Zincir | null>) => async (db: Db, kisiId: number, id: number) => {
  const z = await oku(db, id);
  if (z !== null) await ortakDosyalar.kayitEsitle(db, kisiId, z);
};
