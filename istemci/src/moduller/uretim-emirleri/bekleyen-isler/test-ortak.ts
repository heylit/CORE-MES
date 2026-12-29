import type { BekleyenIs } from '#paylasilan/sozlesme/bekleyen-isler.ts';

// Uydurma satırlar: onay bekleyen rework önerisi ve telafisi gereken emir; değişen kısım testte verilir.
export const bekleyenIsYap = (ek: Partial<BekleyenIs> = {}): BekleyenIs => ({
  tur: 'oneri', emir: { id: 1, emirNo: 'ORN-1', parcaNo: 'ORN-001', parcaAd: 'Deneme mil', adet: 20, bitti: false }, adet: 2,
  rework: {
    hataliKaydiId: 5, opNo: 10, opAd: 'Tornalama', neden: 'Ölçü dışı', aciklama: 'Çap büyük', oncekiGeriVerme: null, hedefEmir: { id: 9, emirNo: 'ORN-1/1', surum: 2 }, reworkIsEmriId: 91,
    oneri: {
      id: 40, hataliKaydiId: 5, surum: 3, durum: 'bekliyor', ciddiyet: 'Minör', not: null, sartnameId: null, operasyonTipiId: 21, aciklama: 'Çapı düşür',
      oneren: { id: 3, ad: 'Deneme Kalite' }, onerildi: '2030-01-02T07:00:00Z', onayaDustu: '2030-01-02T07:00:00Z', kapanis: null,
    },
  },
  telafi: null, kisi: 'Deneme Kalite', bekliyor: '2030-01-02T07:00:00Z', gecikti: false, musteriTermini: null, ...ek,
});
export const telafiIsiYap = (ek: Partial<BekleyenIs> = {}): BekleyenIs => bekleyenIsYap({
  tur: 'telafi', emir: { id: 2, emirNo: 'ORN-2', parcaNo: 'ORN-002', parcaAd: 'Deneme flanş', adet: 10, bitti: true }, adet: 3, rework: null,
  telafi: { hurda: 3, red: 1, onceki: 1, vazgecilen: 0 }, kisi: null, ...ek,
});
