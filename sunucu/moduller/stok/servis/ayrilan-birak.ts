import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde } from '../kurallar.ts';
import { AYRILAN_DONDU, ayrilanBekler, ayrilanBirakildi } from '../olcum-ayirmasi-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirOzeti } from './adim-okumasi.ts';
import { adimGirdiPayi } from './adim-plani.ts';
import { kaliteDegistir } from './hareket.ts';
import { enAzi } from './miras.ts';

// 5642: ölçümle ayrılıp hatalı çıkan parça önceki adıma serbest döner. Hatalı lotuna geçiyorsa orada bekler; geçmiyorsa durduğu yerde, hatalı
// kaydının adıyla bekletilir. Ret dışındaki karar yalnız o kaydın parçasını bırakır; bırakılmazsa kararın ve kolun sayımı işin sağlamını alır,
// bekleyen ürüne kadar gider.
interface Satir { malzemeId: number; statuId: number | null; konumId: number; partiId: number | null }
async function cevir(db: Db, g: { kisiId: number; uretimEmriId: number; aciklama: string }, s: Satir, kaynak: KaliteDurumu, hedef: KaliteDurumu, enCok: bigint): Promise<bigint> {
  let kalan = enCok;
  for (const b of await sorgular.partininBugunkuleri(db, { ...s, kalite: kaynak })) {
    const miktar = enAzi(kalan, binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, s.malzemeId, s.konumId, b.partiId, s.statuId, kaynak)));
    if (miktar <= 0n) continue;
    await kaliteDegistir(db, g.kisiId, { malzemeId: s.malzemeId, statuId: s.statuId, konumId: s.konumId, partiId: b.partiId, kaynak, hedef, miktar, uretimEmriId: g.uretimEmriId, aciklama: g.aciklama });
    kalan -= miktar;
  }
  return enCok - kalan;
}
const emirNosu = async (db: Db, id: number): Promise<string> => (await emirOzeti(db, id))?.emirNo ?? String(id);

export async function ayrilaniBeklet(db: Db, g: { kisiId: number; uretimEmriId: number; kayitId: number }): Promise<void> {
  const donenler = await sorgular.simdiDonenAyrilan(db, g.uretimEmriId, AYRILAN_DONDU);
  if (donenler.length === 0) return;
  const aciklama = `${ayrilanBekler(g.kayitId)} · emir ${await emirNosu(db, g.uretimEmriId)}`;
  for (const s of donenler) await cevir(db, { ...g, aciklama }, s, 'serbest', 'karar_bekliyor', binde(s.miktar));
}

export async function ayrilaniBirak(db: Db, g: { kisiId: number; uretimEmriId: number; isEmriId: number; adet: number; kayitId: number }): Promise<boolean> {
  let birakildi = false;
  const aciklama = `${ayrilanBirakildi(g.kayitId)} · emir ${await emirNosu(db, g.uretimEmriId)}`;
  for (const { malzemeId, statuId, miktar } of await adimGirdiPayi(db, g.uretimEmriId, g.isEmriId, g.adet) ?? []) {
    let kalan = miktar;
    for (const y of await sorgular.kayitlaBekleyenler(db, { uretimEmriId: g.uretimEmriId, malzemeId, statuId, bekler: ayrilanBekler(g.kayitId), birakildi: ayrilanBirakildi(g.kayitId) })) {
      const alinan = await cevir(db, { ...g, aciklama }, { malzemeId, statuId, konumId: y.konumId, partiId: y.partiId }, 'karar_bekliyor', 'serbest', enAzi(kalan, binde(y.miktar)));
      kalan -= alinan;
      birakildi ||= alinan > 0n;
    }
  }
  return birakildi;
}
