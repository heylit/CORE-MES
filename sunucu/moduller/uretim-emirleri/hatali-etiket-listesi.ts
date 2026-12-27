import type { Db } from '#cekirdek/db.ts';
import type { HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { gorunenEmirler } from './arama/kaynak.ts';
import * as s from './sorgular/kapanis/sorgular.ts';

// 5353: Etiket Merkezi'nin seçerek basma listesi. Kişinin aramada bulamadığı emrin kaydı satırda, toplamda ve kararlarda yoktur.
export type EtiketHatalisi = Pick<HataliKaydiOzeti, 'id' | 'adet' | 'karar'> & { uretimEmri: { emirNo: string; parca: string }; isEmri: { opNo: number }; hurdaNedeni: { ad: string } };
export async function etiketHatalilari(
  db: Db, kullanici: { id: number; islemler: readonly string[] }, suzgec: { desen: string | null; karar: string | null; haric: readonly number[]; sinir: number },
): Promise<{ satirlar: EtiketHatalisi[]; toplam: number; kararlar: HataliKaydiOzeti['karar'][] }> {
  const emirler = [...(await gorunenEmirler(db, kullanici, await s.hataliEtiketEmirleri(db))).keys()];
  if (emirler.length === 0) return { satirlar: [], toplam: 0, kararlar: [] };
  const satirlar = await s.hataliEtiketSatirlari(db, { ...suzgec, emirler });
  const nedenler = new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]));
  return {
    satirlar: satirlar.map((x) => ({
      id: x.id, adet: x.adet, karar: x.karar, uretimEmri: { emirNo: x.emirNo, parca: x.parcaAd ?? x.parcaNo ?? '' }, isEmri: { opNo: x.opNo },
      hurdaNedeni: { ad: nedenler.get(x.hurdaNedeniId) ?? `#${String(x.hurdaNedeniId)}` },
    })),
    toplam: satirlar[0]?.toplam ?? 0, kararlar: await s.hataliEtiketKararlari(db, emirler),
  };
}
