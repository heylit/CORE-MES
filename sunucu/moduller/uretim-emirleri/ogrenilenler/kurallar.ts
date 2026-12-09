import { DERS_ETKILERI, DERS_KATEGORILERI, type Ders, type DersEtkisi, type DersKategorisi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import type { DersSatiri } from './sorgular.ts';

const kategoriMi = (k: string): k is DersKategorisi => (DERS_KATEGORILERI as readonly string[]).includes(k);
const etkiMi = (e: string): e is DersEtkisi => (DERS_ETKILERI as readonly string[]).includes(e);

// Notu yazan ya da yönetici kaldırır (Risk d3).
export const dersKaldirabilirMi = (yazanId: number, kisiId: number, yonetici: boolean): boolean => yazanId === kisiId || yonetici;

// Satırdan sözleşmeye; tablo kısıtı dışında değer gelirse açık hata (sessizce "diğer" sayılmaz).
export function dersOku(d: DersSatiri, adlar: ReadonlyMap<number, string>, kaldirabilir: boolean): Ders {
  if (!kategoriMi(d.kategori) || !etkiMi(d.etki)) throw new Error(`uretim_emirleri_ders ${String(d.id)}: bilinmeyen kategori ya da etki`);
  return {
    id: d.id, malzemeNo: d.malzemeNo, emirId: d.emirId, emirNo: d.emirNo, opNo: d.opNo, kategori: d.kategori, metin: d.metin, etki: d.etki,
    revizyonKodu: d.revizyonKodu, yazan: adlar.get(d.yazanId) ?? '—', zaman: d.zaman, kaldirabilir,
  };
}
