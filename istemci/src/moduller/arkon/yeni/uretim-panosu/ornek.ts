import type { KaynakHedefi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import type { HazirlikBolumu, PanoIsi, PanoMakinesi, SahaBolumu, UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { panoOzeti, type PanoBolumleri } from '#paylasilan/uretim-hedefi.ts';

// 4714 testlerinin uydurma cevabı (ORN-). Üç makine: 1 çalışıyor ve geride, 2 arızalı, 3'ün işi yok. 13 numaralı iş makinelerin
// ikisine bölünmüş, 14 numaralının makinesi belli değil.
export const AN = '2026-12-21T07:00:00.000Z';
const ist = (id: number) => ({ istasyonId: id, istasyon: `ORN-S${String(id)}`, istasyonAd: `ORN İstasyon ${String(id)}` });
const makine = (id: number, o: Partial<PanoMakinesi>): PanoMakinesi => ({ id, kod: `ORN-M${String(id)}`, ad: `ORN Makine ${String(id)}`, ...ist(id === 3 ? 2 : 1), kisiler: [], isler: [], dikkat: null, ...o });
const is = (isEmriId: number, o: Partial<PanoIsi> = {}): PanoIsi => ({
  isEmriId, emirId: 1, emirNo: 'ORN-UE-1', opNo: 10, opAd: 'Freze', parcaNo: 'ORN-P-1', parcaAd: 'ORN Flanş', istasyonId: 1, istasyon: 'ORN-S1', makineler: [1], kisiler: [{ id: 7, ad: 'ORN Kişi A' }],
  durum: 'bekliyor', bekleme: null, baslatilabilir: true, acil: false, termin: '2026-12-24', baslar: '2026-12-21T05:00:00.000Z', biter: '2026-12-21T14:00:00.000Z', gecikecek: false,
  adet: 100, biten: 0, hatali: 0, kalan: 100 - (o.biten ?? 0) - (o.hatali ?? 0), dikkat: null, ...o,
});
const pay = (isEmriId: number, planlanan: number, yapilan: number, planaGore: number | null): KaynakHedefi['isler'][number] => ({
  isEmriId, emirNo: 'ORN-UE-1', parcaNo: null, parcaAd: null, opNo: 10, opAd: 'Freze', planBaslangic: null, planBitis: null, durum: 'calisiyor', baslama: null,
  planlanan, kesin: planlanan, yapilan, planaGore, planDisi: false, neden: null,
});
const kaynak = (tur: 'makine' | 'kisi', id: number, isler: KaynakHedefi['isler'], o: Partial<KaynakHedefi> = {}): KaynakHedefi => ({
  tur, id, kod: tur === 'makine' ? `ORN-M${String(id)}` : `ORN-${String(id)}`, ad: tur === 'makine' ? `ORN Makine ${String(id)}` : 'ORN Kişi A', istasyon: null, isMerkeziId: 1, vardiya: '08:00–17:00', vardiyaDk: 510,
  planlanan: isler.reduce((t, i) => t + (i.planlanan ?? 0), 0), kesin: null, yapilan: isler.reduce((t, i) => t + i.yapilan, 0), planaGore: null, doluluk: null, makineler: [], isler, neden: null, ...o,
});
const GONDEREN = { an: '2026-12-20T06:30:00.000Z', kisi: 'ORN Gönderen' };
const hazir = (isEmriId: number, o: Partial<HazirlikBolumu['isler'][number]>): HazirlikBolumu['isler'][number] => ({
  gonderim: { toplam: 1, gonderilmedenAcik: false, ...(o.paket === undefined || o.paket === 'published' ? { giden: 1, ...GONDEREN } : { giden: 0, an: null, kisi: null }) },
  isEmriId, maddeler: [{ madde: 'malzeme', hal: 'tamam' }, { madde: 'cnc', hal: 'gerekmez' }], eksik: 0, uyari: 0, tamam: 1, gerekli: 1, paket: 'published', gonderilecek: null, uyariylaGitti: false, eksikleGitti: false, acikNot: 0, planlanmadi: false, kontrolPlani: 'bagli', ilkParca: null, ...o,
});
const durum = (makineId: number, d: NonNullable<UretimPanosuCevabi['makine']>['durumlar'][number]['durum'], o: Partial<NonNullable<UretimPanosuCevabi['makine']>['durumlar'][number]> = {}) =>
  ({ makineId, durum: d, isEmriId: null, neden: null, beri: null, hal: 'calisir' as const, planliDurus: null, bugunHatali: 0, ...o });

export function ornekCevap(kapali: readonly (keyof PanoBolumleri)[] = []): UretimPanosuCevabi {
  const tum: PanoBolumleri = {
    makine: {
      durumlar: [durum(1, 'calisiyor', { isEmriId: 11, beri: '2026-12-21T05:30:00.000Z', bugunHatali: 3 }), durum(2, 'ariza', { neden: 'Takım kırıldı', hal: 'ariza' }), durum(3, 'is-yok')],
      oee: { tesis: { oee: 0.5, kullanilabilirlik: 0.6, performans: 0.9, kalite: 1 }, vardiyasiz: 0, makineler: [{ makineId: 1, kararBekleyen: 0, oee: 0.525, kullanilabilirlik: 0.6, performans: 0.9, kalite: 0.97 }] },
      cagrilar: [{ id: 'c1', ekip: 'bakim', istasyonId: 1, makineId: 2, acilis: '2026-12-21T06:40:00.000Z', ustlenildi: false, yukseltildi: true, acan: 'ORN Kişi A', ustlenen: null, not: 'ORN takım değişsin' }],
      plansizDuruslar: [{ istasyonId: 1, dakika: 95 }],
    },
    hedef: {
      kaynaklar: [
        kaynak('makine', 1, [pay(11, 40, 12, -5), pay(13, 20, 4, null)], { planaGore: -5 }), kaynak('makine', 2, [pay(13, 30, 6, null)]),
        kaynak('kisi', 7, [pay(11, 40, 12, -5)], { makineler: ['ORN-M1'], planaGore: -5 }), kaynak('kisi', 8, [], { ad: 'ORN Kişi B', planlanan: null, makineler: ['ORN-M3'] }),
      ],
    },
    sapma: { isler: [{ isEmriId: 11, tur: 'gec-giris', dakika: 95, olay: 2 }], olaylar: [],
      eksikIsler: [{ id: 1, tur: 'bayat-plan', konu: 'plan', isEmriId: null, uretimEmriId: null, emirNo: null, opNo: null, istasyon: null, kaynak: null, deger: 3, kalanAdet: null, planaGore: false, dayanakAni: null, nedenler: [], acilis: AN, kapanis: null }] },
    hazirlik: {
      isler: [
        hazir(11, {}), hazir(12, { maddeler: [{ madde: 'malzeme', hal: 'eksik' }, { madde: 'cnc', hal: 'gerekmez' }], eksik: 1, tamam: 0, paket: null }),
        hazir(13, { maddeler: [{ madde: 'malzeme', hal: 'uyari' }], uyari: 1, tamam: 0, ilkParca: 'bekliyor' }), hazir(14, {}),
      ],
    },
    bakim: {
      arizalar: [{ id: 'a1', istasyonId: 1, makineId: 2, baslik: 'İş mili sesi', acilis: '2026-12-21T06:00:00.000Z', acan: null, ustlenen: null }],
      planlar: [{ id: 'p1', makineId: 3, baslik: 'Yağ', sonraki: '2026-12-18T00:00:00.000Z', kalanGun: -3, durum: 'gecikti' }, { id: 'p2', makineId: 1, baslik: 'Filtre', sonraki: '2027-01-10T00:00:00.000Z', kalanGun: 20, durum: 'var' }],
    },
  };
  const acikIs = { sonSayim: null, sayimsizBeri: null, calisanHali: null, calisanlar: [] };
  const saha: SahaBolumu = {
    makineler: [
      { makineId: 1, ...acikIs, sonSayim: '2026-12-21T06:48:00.000Z', calisanHali: 'belli', calisanlar: [{ id: 7, ad: 'ORN Kişi A' }], tezgahCalisiyor: false },
      { makineId: 2, ...acikIs, tezgahCalisiyor: false }, { makineId: 3, ...acikIs, tezgahCalisiyor: false },
    ],
    istasyonlar: [{ istasyonId: 3, durum: 'is-yok', isEmriId: null, neden: null, beri: null, ...acikIs }],
    arizaliIstasyonlar: [], sessizIstasyonlar: [],
    kisiler: [
      { id: 7, ad: 'ORN Kişi A', gorev: 'ORN Operatör', hal: 'iste', isler: [{ isEmriId: 11, makineId: 1, istasyonId: 1, suruyor: true }], yerler: ['ORN-M1'] },
      { id: 8, ad: 'ORN Kişi B', gorev: null, hal: 'acik-is-yok', isler: [], yerler: ['ORN-M3'] },
    ],
    projeler: [{ emirId: 1, kod: 'ORN-PR-1', ad: 'ORN Proje' }],
  };
  const b = { ...tum, ...Object.fromEntries(kapali.map((k) => [k, null])) };
  return {
    an: AN, tarih: '2026-12-21',
    makineler: [
      makine(1, { isler: [11, 12, 13], kisiler: [{ id: 7, ad: 'ORN Kişi A' }], dikkat: 'sapma' }), makine(2, { isler: [13], dikkat: 'ariza' }), makine(3, { dikkat: 'bakim' }),
    ],
    istasyonlar: [{ id: 3, kod: 'ORN-S3', ad: 'ORN Montaj', isler: [], dikkat: null, planliDurus: null }],
    isler: [
      is(11, { durum: 'calisiyor', biten: 12, dikkat: 'sapma' }), is(12, { emirId: 2, emirNo: 'ORN-UE-2', parcaAd: 'ORN Mil', kisiler: [], dikkat: 'eksik', gecikecek: true }),
      is(13, { opNo: 20, opAd: 'Torna', makineler: [1, 2], dikkat: 'uyari' }), is(14, { emirId: 3, emirNo: 'ORN-UE-3', istasyonId: 2, istasyon: 'ORN-S2', makineler: [], kisiler: [], dikkat: 'ilk-parca' }),
    ],
    ...b, saha: b.makine === null ? null : saha, ozet: panoOzeti(b),
  };
}
