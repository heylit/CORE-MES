import type { Db } from '#cekirdek/db.ts';
import type { EmirDurumu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { gorunenIsEmirleri } from './gizli-adim.ts';
import { fasonOzeti } from './is-emri-servis.ts';
import * as s from './sorgular.ts';

// 4655: Stok Merkezi "Üretim emri işleri" sayfasının emir ve adım okuması. Emir satırı ve altındaki operasyon (iş emri) satırları tek
// seferde: adımın yeri (istasyon ya da fason firması), sağlam ve hurda sayacı, fasonda gönderilen ve dönen. Üst kayıt gelmez (kolları
// kendi satırıdır), iptal adım gelmez. Yetki denetlemez; çağıran sayfa.stok'u denetler.
export interface EmirYoluAdimi {
  isEmriId: number; opNo: number; ad: string; durum: 'bekliyor' | 'calisiyor' | 'tamam'; istasyonId: number | null;
  fason: boolean; fasonFirmaId: number | null;
  // Sayımı olmayan adımda null (sıfır uydurulmaz). Fasonda sayaç yoktur; gönderilen ve dönen hareketten gelir.
  saglam: number | null; hurda: number | null;
  gonderilen: number; donenSaglam: number; donenHurda: number;
}
export interface EmirYoluEmri {
  id: number; emirNo: string; malzemeNo: number | null; parcaAd: string; adet: number; durum: EmirDurumu; acilma: string;
  siparisSatiriId: number | null; adimlar: EmirYoluAdimi[];
}
export async function emirYoluEmirleri(db: Db, emirIdleri: readonly number[]): Promise<EmirYoluEmri[]> {
  const tekil = [...new Set(emirIdleri)];
  if (tekil.length === 0) return [];
  const emirler = (await s.ustEmirlerBul(db, tekil)).filter((e) => !e.ustKayit);
  const adimlar = (await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, emirler.map((e) => e.id)), (i) => i.uretimEmriId)).filter((i) => i.durum !== 'iptal');
  const sayaclar = new Map((await s.adimSayaclariGetir(db, adimlar.map((i) => i.id))).map((x) => [x.isEmriId, x]));
  const fasonlar = adimlar.filter((i) => i.fasonFirmaId !== null || i.fasonFirmasiz).map((i) => i.id);
  const hareketler = await s.fasonHareketleriGetir(db, fasonlar);
  return emirler.map((e) => ({
    id: e.id, emirNo: e.emirNo, malzemeNo: e.malzemeNo, parcaAd: e.parcaAd, adet: e.adet, durum: e.durum, acilma: e.acilma, siparisSatiriId: e.siparisSatiriId,
    adimlar: adimlar.filter((i) => i.uretimEmriId === e.id).map((i): EmirYoluAdimi => {
      const fason = i.fasonFirmaId !== null || i.fasonFirmasiz;
      const f = fasonOzeti(fason ? hareketler.filter((h) => h.isEmriId === i.id) : []);
      const x = sayaclar.get(i.id);
      return {
        isEmriId: i.id, opNo: i.opNo, ad: i.ad, durum: i.durum as EmirYoluAdimi['durum'], istasyonId: i.istasyonId, fason, fasonFirmaId: i.fasonFirmaId,
        saglam: x === undefined ? null : x.saglam + x.kararBekliyor, hurda: x === undefined ? null : x.hurda, ...f,
      };
    }),
  }));
}
