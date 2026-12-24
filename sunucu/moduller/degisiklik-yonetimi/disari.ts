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
// 3908, 4952: rota ve teknik resim yürürlüğe girerken ECO kapısı ve müşteri onayı bekleyen revizyonun emir satırı; bağı kablolama kurar.
export { cizimYururluguDegisti, ecoKapisi, musteriOnayiBekleyenRevizyonlar, type EcoKapisi, type YururlukKapisiGirdisi } from './yururluk/servis.ts';
export { prosesKapisi, prosesKapisiKur, pfmeaYayinCozucusuKaydet, type PfmeaYayinCozucusu, type ProsesKapisi, type ProsesKapisiGirdisi } from './servis.ts';
export {
  kontrolPlaniCozucusuKaydet, kontrolPlaniKapisi, kontrolPlaniKapisiKur, type KontrolPlaniCozucusu, type KontrolPlaniKapisi, type KontrolPlaniKapisiGirdisi, type KontrolPlaniYayinlari,
} from './servis.ts';
// 3998-6-2: Markalama tanım sürümleri ve markalama tanımı yazımının ECO kapısı; bağı kablolama kurar.
export {
  markalamaCozucusuKaydet, markalamaKapisi, markalamaKapisiKur, type MarkalamaCozucusu, type MarkalamaKapisi, type MarkalamaKapisiGirdisi, type MarkalamaSurumu,
} from './servis.ts';
// 4944: ECO kapanışının seri kanıtı markalamadan; bağı kablolama kurar.
export { seriOzetiCozucusuKaydet, type SeriOzetiCozucusu } from './kapanis-kaniti.ts';
// 4943: kararı bekleyen üretim emri atölyede durur; üretim emirleri bunu çözücüyle okur, bağı kablolama kurar. Yetki denetlemez.
export const uretimEmirlerininKararlari = async (db: Db, uretimEmriIdleri: readonly number[]): Promise<DegisiklikKarari[]> =>
  (await uretimEmriKararlari(db, uretimEmriIdleri)).map(({ verilenKod, ...k }) => ({ ...k, etki: kararinEmreEtkisi(verilenKod) }));
