import type { IsAcmaCevabi, IsAcmaEmri } from '#paylasilan/sozlesme/is-acma.ts';

// İş açma penceresinin uydurma cevapları: açık, bölünmemiş emir; değişen kısım testte verilir.
export const isAcmaEmri = (ek: Partial<IsAcmaEmri> = {}): IsAcmaEmri => ({
  id: 1, emirNo: 'ORN-1', parcaNo: 'ORN-001', parcaAd: 'Deneme mil', adet: 20, durum: 'basladi', arsiv: false, ustEmirNo: null, siparis: null, ...ek,
});
export const isAcmaCevabiYap = (ek: { emir?: Partial<IsAcmaEmri>; partiler?: IsAcmaCevabi['partiler']; rework?: Partial<IsAcmaCevabi['rework']>; ekAdim?: IsAcmaCevabi['ekAdim'] } = {}): IsAcmaCevabi => ({
  emir: { ...isAcmaEmri(ek.emir), surum: 4 }, partiler: ek.partiler ?? [],
  rework: {
    yol: 'form', engel: null, kayitlar: [], nedenler: [{ kod: 'OLC', ad: 'Ölçü dışı' }, { kod: 'YUZ', ad: 'Yüzey hatası' }],
    adimlar: [{ isEmriId: 71, opNo: 10, ad: 'Tornalama', engel: null }, { isEmriId: 72, opNo: 20, ad: 'Frezeleme', engel: 'Operasyon başlamadı.' }], ...ek.rework,
  },
  ekAdim: ek.ekAdim ?? { yol: 'form', engel: null },
});
