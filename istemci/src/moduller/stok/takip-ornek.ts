import type { IzliIstek, MalzemeIstegi } from '#paylasilan/sozlesme/stok.ts';
import type { MalzemeTakibi, TakipParcasi } from '#paylasilan/sozlesme/stok-malzeme-takibi.ts';

// Testlerin iz verisi; bütün adlar uydurmadır (ORN-).
export const ornekParca = (ek: Partial<TakipParcasi> = {}): TakipParcasi => ({
  id: 41, no: 'TS-41', hal: 'yolda', miktar: '10', nereden: 'Depo', op: null, lot: 'LT-7', partiId: 7, goturen: { ad: 'ORN Depocu', ben: false }, sepet: null, gonderim: '2026-12-24T09:00:00Z',
  alan: null, kapatan: null, kapanis: null, neden: null, surum: 1, onaysiz: null, itiraz: null, ...ek,
});
export const ornekTakip = (ek: Partial<MalzemeTakibi> = {}): MalzemeTakibi => ({
  anahtar: 'i1', no: 'MI-1', malzemeAd: 'ORN sac', tur: 'hammadde', birim: 'adet', istenen: '10', bekleyen: '10', stokYok: false, hazirlik: null, isteyen: { ad: 'ORN Operatör', ben: false }, acilis: '2026-12-24T08:00:00Z',
  nereden: 'Depo', nereye: 'ORN Torna', depodan: true, depoya: false, emirNo: 'ORN-UE-1', op: 'OP 20', urun: 'ORN mil', parcalar: [], baskalari: [], baskaSayisi: 0, iptal: false, iptalNedeni: null, ...ek,
});
// İsteğin alanlarından izi; sunucunun o istek için döndürdüğü gibi (yoldaki teslim bir parçadır).
export const izli = <T extends MalzemeIstegi>(i: T, ek: Partial<MalzemeTakibi> = {}): T & Pick<IzliIstek, 'takip'> => ({
  ...i, takip: { t: ornekTakip({
    anahtar: `i${String(i.id)}`, no: i.no, malzemeAd: i.malzemeAd ?? `Kart ${String(i.malzemeId)}`, istenen: i.miktar, stokYok: i.durum === 'stok_yok', iptal: i.durum === 'iptal',
    bekleyen: i.durum === 'iptal' || i.durum === 'teslim' ? '0' : i.yoldaKismi ? i.yoldaKismi.kalan : i.yoldaTeslim ? '0' : i.miktar,
    parcalar: i.yoldaTeslim ? [ornekParca({ id: i.yoldaTeslim.id, no: i.yoldaTeslim.no, miktar: i.yoldaKismi?.yolda ?? i.miktar, lot: null, partiId: null })]
      : i.durum === 'teslim' ? [ornekParca({ id: 900 + i.id, hal: 'alindi', miktar: i.karsilanan ?? i.miktar, lot: null, partiId: null, alan: { ad: 'ORN Alan', ben: false }, kapanis: i.guncelleme })] : [],
    isteyen: { ad: i.kisiAd ?? 'ORN Kişi', ben: false }, acilis: i.acilis, nereden: i.kaynakIstasyonAd ?? 'Depo', depodan: i.kaynakIstasyonId == null, nereye: i.istasyonAd ?? i.kisiAd ?? '', emirNo: i.emirNo ?? null, op: null, urun: i.urunAd ?? null, ...ek,
  }) },
});
