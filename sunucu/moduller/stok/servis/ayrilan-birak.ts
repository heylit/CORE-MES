import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde } from '../kurallar.ts';
import { AYRILAN_DONDU, ayrilanBekler, ayrilanBirakildi } from '../olcum-ayirmasi-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirOzeti } from './adim-okumasi.ts';
import { adimGirdiPayi } from './adim-plani.ts';
import { kaliteDegistir } from './hareket.ts';
import { enAzi } from './miras.ts';
import { hataliKaydi, tutmaHareketiniYaz } from './tutan.ts';

// 5642: ölçümle ayrılıp hatalı çıkan parça önceki adıma serbest döner. Hatalı lotuna geçiyorsa orada bekler; geçmiyorsa durduğu yerde, hatalı
// kaydının adıyla bekletilir. Ret dışındaki karar yalnız o kaydın parçasını bırakır; bırakılmazsa kararın ve kolun sayımı işin sağlamını alır,
// bekleyen ürüne kadar gider.
interface Satir { malzemeId: number; statuId: number | null; konumId: number; partiId: number | null }
interface Duran extends Satir { miktar: bigint }
// Satırın bugün duran karşılıkları: lotun numarası değişmişse yeni partisi. Yola çıkan alınmaz.
async function duranlar(db: Db, s: Satir, kalite: KaliteDurumu, enCok: bigint): Promise<Duran[]> {
  const sonuc: Duran[] = [];
  let kalan = enCok;
  for (const b of await sorgular.partininBugunkuleri(db, { ...s, kalite })) {
    const miktar = enAzi(kalan, binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, s.malzemeId, s.konumId, b.partiId, s.statuId, kalite)));
    if (miktar <= 0n) continue;
    sonuc.push({ malzemeId: s.malzemeId, statuId: s.statuId, konumId: s.konumId, partiId: b.partiId, miktar });
    kalan -= miktar;
  }
  return sonuc;
}
async function cevir(db: Db, g: { kisiId: number; uretimEmriId: number; kayitId: number; aciklama: string }, s: Duran, kaynak: KaliteDurumu, hedef: KaliteDurumu): Promise<void> {
  const hareketId = await kaliteDegistir(db, g.kisiId, { ...s, kaynak, hedef, uretimEmriId: g.uretimEmriId, aciklama: g.aciklama });
  await tutmaHareketiniYaz(db, { ...hataliKaydi(g.kayitId), olay: hedef === 'karar_bekliyor' ? 'tut' : 'birak', hareketId, kisiId: g.kisiId });
}
const emirNosu = async (db: Db, id: number): Promise<string> => (await emirOzeti(db, id))?.emirNo ?? String(id);

export async function ayrilaniBeklet(db: Db, g: { kisiId: number; uretimEmriId: number; kayitId: number }): Promise<void> {
  const donenler = await sorgular.simdiDonenAyrilan(db, g.uretimEmriId, AYRILAN_DONDU);
  if (donenler.length === 0) return;
  const aciklama = `${ayrilanBekler(g.kayitId)} · emir ${await emirNosu(db, g.uretimEmriId)}`;
  for (const s of donenler) for (const d of await duranlar(db, s, 'serbest', binde(s.miktar))) await cevir(db, { ...g, aciklama }, d, 'serbest', 'karar_bekliyor');
}

interface KayitIstegi { uretimEmriId: number; isEmriId: number; adet: number; kayitId: number }
// Kaydın, adet kadar parçasının yerinde bekleyen payı.
export async function kaydinBekleyenleri(db: Db, g: KayitIstegi): Promise<Duran[]> {
  const sonuc: Duran[] = [];
  for (const { malzemeId, statuId, miktar } of await adimGirdiPayi(db, g.uretimEmriId, g.isEmriId, g.adet) ?? []) {
    let kalan = miktar;
    for (const y of await sorgular.kayitlaBekleyenler(db, { uretimEmriId: g.uretimEmriId, malzemeId, statuId, bekler: ayrilanBekler(g.kayitId), birakildi: ayrilanBirakildi(g.kayitId) })) {
      const alinan = await duranlar(db, { malzemeId, statuId, konumId: y.konumId, partiId: y.partiId }, 'karar_bekliyor', enAzi(kalan, binde(y.miktar)));
      sonuc.push(...alinan);
      kalan -= alinan.reduce((t, d) => t + d.miktar, 0n);
    }
  }
  return sonuc;
}
export async function ayrilaniBirak(db: Db, g: KayitIstegi & { kisiId: number }): Promise<boolean> {
  const bekleyenler = await kaydinBekleyenleri(db, g);
  const aciklama = `${ayrilanBirakildi(g.kayitId)} · emir ${await emirNosu(db, g.uretimEmriId)}`;
  for (const d of bekleyenler) await cevir(db, { ...g, aciklama }, d, 'karar_bekliyor', 'serbest');
  return bekleyenler.length > 0;
}
