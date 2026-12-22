import type { IsTakibiCevabi, TakipAdimi, TakipIsi, TakipMalzemesi } from '#paylasilan/sozlesme/is-takibi.ts';

// Pano testlerinin uydurma işleri: sunucunun cevabı biçiminde.
export const ornekMalzeme = (d: Partial<TakipMalzemesi> = {}): TakipMalzemesi =>
  ({ durum: 'okundu', elde: 10, gelecek: 0, eksik: 0, gelenSayisi: 0, istenecek: null, acikIstek: null, satirlar: [], ...d });
export const ornekIs = (d: Partial<TakipIsi> & { isEmriId: number }): TakipIsi => ({
  emirId: 500 + d.isEmriId, emirNo: `ORN-UE-${String(d.isEmriId)}`, opNo: 20, opAd: 'Frezeleme', parcaNo: 'ORN-1', parcaAd: 'Örnek gövde',
  istasyonId: 7, istasyon: 'S1', istasyonAd: 'Torna', makine: 'S1-M1', makineId: 71, kisiler: [], benim: true, istasyonum: true,
  sutun: 'baslayabilir', durum: 'bekliyor', bekleme: null, acil: false, termin: null, baslar: null, biter: null, gecikecek: null,
  hedef: 10, biten: 0, hatali: 0, kalan: 10, verilecek: 0, malzeme: ornekMalzeme(), hazirlik: [], eylemler: ['ac'], ...d,
});
export const ornekAdim = (d: Partial<TakipAdimi> & { isEmriId: number; opNo: number }): TakipAdimi =>
  ({ ad: 'Frezeleme', istasyon: 'S1', makine: null, fason: false, durum: 'bekliyor', hedef: 10, giren: 0, biten: 0, hatali: 0, cikan: 0, ...d });
export const ornekCevap = (isler: TakipIsi[], emirler: IsTakibiCevabi['emirler'] = []): IsTakibiCevabi =>
  ({ an: '2026-12-22T08:00:00.000Z', malzemeOkunur: true, isler, emirler });
