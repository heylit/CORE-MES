import type { Db } from '#cekirdek/db.ts';
import type { DegisiklikKarari } from '../uretim-emirleri/disari.ts';
import { kararinEmreEtkisi } from './kurallar.ts';
import { sonKonfigurasyon, uretimEmriKararlari } from './sorgular.ts';

// 1647: malzemenin yürürlükteki parça revizyonu (son konfigürasyon). Revizyonu olmayan malzeme haritada yoktur. Stok partisi ve satın
// alma sipariş satırı açılışta bunu yazar; bağı kablolama.ts kurar. Yetki denetlemez.
export async function yururluktekiParcaRevizyonlari(db: Db, malzemeIdleri: readonly number[]): Promise<Map<number, string>> {
  const sonuc = new Map<number, string>();
  for (const id of new Set(malzemeIdleri)) {
    const r = (await sonKonfigurasyon(db, id))?.parcaRevizyonu ?? null;
    if (r !== null) sonuc.set(id, r);
  }
  return sonuc;
}
export { malzemeKartiIzleri } from './sorgular.ts';
// 4206 D2b-2b: PPAP öğe 2 (malzemenin değişiklik kayıtları); KM döngü yüzünden bunu kablolama çözücüsüyle alır. Yetki denetlemez.
export { malzemeninDegisiklikleri, type MalzemeDegisikligi } from './sorgular.ts';
// 3827: konfigürasyon sayfasının NC program künyeleri; proses üst katta olduğundan bağı kablolama.ts kurar.
export { ncProgramCozucusuKaydet, type NcProgramCozucusu, type NcProgramKunyesi } from './servis.ts';
// 3908, 4952: revizyon yürürlüğe girerken ECO kapısı (rota ve teknik resim ecoKapisi, ötekiler belgeKapisi) ve müşteri onayı bekleyen
// revizyonun emir satırı; bağlarını kablolama kurar.
export { belgeKapisi, cizimYururluguDegisti, ecoKapisi, musteriOnayiBekleyenRevizyonlar, ncOnayiDustu, type EcoKapisi, type YururlukKapisiGirdisi } from './yururluk/servis.ts';
export { pfmeaYayinCozucusuKaydet, type PfmeaYayinCozucusu } from './servis.ts';
export { kontrolPlaniCozucusuKaydet, type KontrolPlaniCozucusu, type KontrolPlaniYayinlari } from './servis.ts';
// 3998-6-2: Markalama tanım sürümleri; bağı kablolama kurar.
export { markalamaCozucusuKaydet, type MarkalamaCozucusu, type MarkalamaSurumu } from './servis.ts';
// 4944: ECO kapanışının seri kanıtı markalamadan; bağı kablolama kurar.
export { seriOzetiCozucusuKaydet, type SeriOzetiCozucusu } from './kapanis-kaniti.ts';
// 5411: stok kararını uygunsuzluğa işleyen ve etkisini okuyan Kalite Merkezi'dir; bağı kablolama kurar.
export { stokEtkisiOkuyucusuKaydet, stokKarariIsleyicisiKaydet, type StokEtkisiOkuyucusu, type StokKarariIsleyicisi } from './bagli-uygunsuzluk.ts';
// 4943: kararı bekleyen üretim emri atölyede durur; üretim emirleri bunu çözücüyle okur, bağı kablolama kurar. Yetki denetlemez.
export const uretimEmirlerininKararlari = async (db: Db, uretimEmriIdleri: readonly number[]): Promise<DegisiklikKarari[]> =>
  (await uretimEmriKararlari(db, uretimEmriIdleri)).map(({ verilenKod, ...k }) => ({ ...k, etki: kararinEmreEtkisi(verilenKod) }));
