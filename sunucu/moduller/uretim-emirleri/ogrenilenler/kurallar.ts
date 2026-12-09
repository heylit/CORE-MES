import {
  DERS_ETKILERI, DERS_KATEGORILERI, type Ders, type DersEtkisi, type DersKategorisi, type OncekiUretim,
} from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import type { DersSatiri, GecmisSatiri } from './sorgular.ts';

const kategoriMi = (k: string): k is DersKategorisi => (DERS_KATEGORILERI as readonly string[]).includes(k);
const etkiMi = (e: string): e is DersEtkisi => (DERS_ETKILERI as readonly string[]).includes(e);

export const DERS_ILETILERI = {
  malzemeYok: 'Malzeme kartı bulunamadı.',
  emirYok: 'Üretim emri bulunamadı.',
  isEmriYok: 'Bu emrin böyle bir adımı yok.',
  baskaParca: 'Seçilen emir bu parçanın değil.',
  opYok: 'Bu OP emrin adımlarında yok.',
  dersYok: 'Öğrenilen not bulunamadı.',
  kaldiramaz: 'Notu yalnız yazan ya da yönetici kaldırır.',
  zatenKaldirildi: 'Not zaten kaldırılmış.',
  onaylanamaz: 'Yalnız bu parçanın kaldırılmamış, uygulanmalı notu onaylanır.',
} as const;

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

// Adımın planı: ayar + birim süre x emir adedi (dakika, tam sayıya yuvarlanır). Fason adım ya da süresi girilmemiş adım: null.
export function adimPlanDk(op: { ayarDk: string | null; birimDk: string | null; fason: boolean }, adet: number): number | null {
  if (op.fason || (op.ayarDk === null && op.birimDk === null)) return null;
  return Math.round(Number(op.ayarDk ?? 0) + Number(op.birimDk ?? 0) * adet);
}
// Bilinen değerlerin toplamı; hiçbiri bilinmiyorsa null (sıfır uydurulmaz).
const toplam = (d: readonly (number | null)[]): number | null => {
  const b = d.filter((x): x is number => x !== null);
  return b.length === 0 ? null : b.reduce((a, x) => a + x, 0);
};
// Fire oranı: hurda / (sağlam + hurda), yüzde, bir ondalık. Sayım hiç yoksa ya da payda 0 ise null.
export function fireYuzdesi(saglam: number | null, hurda: number | null): number | null {
  if (saglam === null || hurda === null || saglam + hurda <= 0) return null;
  return Math.round((hurda / (saglam + hurda)) * 1000) / 10;
}

export function gecmisOku(e: GecmisSatiri): OncekiUretim {
  const oplar = e.oplar.map((op) => ({
    opNo: op.opNo, ad: op.ad, planDk: adimPlanDk(op, e.adet), gercekDk: op.fason || op.gercekSn === null ? null : Math.round(op.gercekSn / 60),
  }));
  const hurda = e.sayimVar ? e.hurda : null;
  return {
    emirId: e.emirId, emirNo: e.emirNo, bitis: e.bitis, adet: e.adet, saglam: e.saglam, hurda, fireYuzde: fireYuzdesi(e.saglam, hurda),
    planDk: toplam(oplar.map((o) => o.planDk)), gercekDk: toplam(oplar.map((o) => o.gercekDk)), oplar, hataliKayit: e.hataliKayit, sonDurum: e.sonDurum,
  };
}
