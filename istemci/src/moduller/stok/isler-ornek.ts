import type { IslerCevabi, IsSatiri, IsTuru } from '#paylasilan/sozlesme/stok.ts';

// Depo işleri (4470) testleri için en küçük geçerli satır ve cevap.
export const isSatiri = (ek: Partial<IsSatiri> = {}): IsSatiri => ({
  anahtar: 'siparis:1', tur: 'mal_kabul', no: 'SA-000001', ozet: 'Deneme sac', malzeme: null, miktar: null, birim: null,
  nereden: null, nereye: null, aciklama: 'Açıklama', durum: 'Bekliyor', ton: 'bilgi', zaman: null, eylemler: [], ...ek,
});
const SIFIR: Record<IsTuru, number> = { mal_kabul: 0, sevk: 0, transfer: 0, istek: 0, teslim: 0, fason: 0, sayim: 0, uyari: 0, uretim: 0, fazla: 0 };
export function islerCevabi(satirlar: IsSatiri[], okunamayanlar: IsTuru[] = []): IslerCevabi {
  const sayilar = { ...SIFIR };
  for (const s of satirlar) sayilar[s.tur] += 1;
  return { satirlar, sayilar, okunamayanlar };
}
export const ISLER_BOS = islerCevabi([]);
