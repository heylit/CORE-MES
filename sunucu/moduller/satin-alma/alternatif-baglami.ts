import type { Db } from '#cekirdek/db.ts';
import type { AlternatifBaglamlari } from '../malzemeler/disari.ts';
import { siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { uretimEmriOzeti } from '../uretim-emirleri/disari.ts';
import * as s from './sorgular.ts';

// 4280 D5: kalemin alternatif koşul bağlamı. Kalem bir üretim emrine bağlıysa mamul emrin parçası, müşteri emrin sipariş satırının
// firmasıdır; üretim adımı talepte bilinmez (adım koşulu "belirsiz", emre bağlanırken yeniden denetlenir). Emirsiz kalemde yer bilinmez.
export async function emirBaglami(db: Db, uretimEmriId: number | null, bugun?: string): Promise<AlternatifBaglamlari> {
  const gun = bugun ?? await s.bugun(db);
  if (uretimEmriId === null) return { bugun: gun, yerler: [] };
  const e = await uretimEmriOzeti(db, uretimEmriId);
  if (e === null) return { bugun: gun, yerler: [] };
  const satir = e.siparisSatiriId === null ? undefined : (await siparisSatiriOzetleri(db, [e.siparisSatiriId])).get(e.siparisSatiriId);
  return { bugun: gun, yerler: [{ mamulNo: e.malzemeNo, firmaId: satir?.firmaId ?? null, operasyonlar: null }] };
}

// Kalemin emri: kalemin kendi emri; yoksa birleşik talepte kalemin geldiği kaynak talebin emri, o da yoksa talebin emri. Kayıtta gelen
// kalem emri (kendi; null dahil) kayıtlı olanın yerine geçer.
export async function kalemEmirleri(
  db: Db, talep: { id: string; uretimEmriId: number | null },
): Promise<(kalemId: string | null, kendiYeni?: number | null) => number | null> {
  const kendi = new Map((await s.kalemTerminEmirleriOku(db, [talep.id])).map((r) => [r.kalemId, r.uretimEmriId]));
  const kaynaklar = await s.kalemKaynaklariOku(db, [talep.id]);
  const kaynakEmri = new Map((await s.talepSatirlariIdlerle(db, [...new Set(kaynaklar.map((x) => x.kaynakTalepId))])).map((r) => [r.id, r.uretimEmriId]));
  const kaynagi = new Map(kaynaklar.map((x) => [x.kalemId, kaynakEmri.get(x.kaynakTalepId) ?? null]));
  return (kalemId, kendiYeni) => {
    const kalemin = kendiYeni !== undefined ? kendiYeni : (kalemId === null ? null : (kendi.get(kalemId) ?? null));
    if (kalemin !== null) return kalemin;
    const kaynaktan = kalemId === null ? null : (kaynagi.get(kalemId) ?? null);
    return kaynaktan ?? talep.uretimEmriId;
  };
}

// Talebin kalemleri için bağlam (aynı emir bir kez okunur).
export async function kalemBaglamlari(db: Db, talep: { id: string; uretimEmriId: number | null; kalemler: readonly { id: string }[] }): Promise<Map<string, AlternatifBaglamlari>> {
  const bugun = await s.bugun(db);
  const emri = await kalemEmirleri(db, talep);
  const onbellek = new Map<number | null, AlternatifBaglamlari>();
  const m = new Map<string, AlternatifBaglamlari>();
  for (const x of talep.kalemler) {
    const emir = emri(x.id);
    if (!onbellek.has(emir)) onbellek.set(emir, await emirBaglami(db, emir, bugun));
    m.set(x.id, onbellek.get(emir)!);
  }
  return m;
}
