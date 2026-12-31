import type { Db } from '#cekirdek/db.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { bolunmeAilesi } from '../../uretim-emirleri/disari.ts';
import { kullanilabilirMi } from '../alis-sirasi-kurallar.ts';
import type { GirdiPayi, PayKalemi } from '../hatali-pay-kurallar.ts';
import { binde, stoklanirMi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { elleSarfi } from './elle-payi.ts';
import { dusumAdaylari } from './girdi-secimi.ts';
import { ayrilanaKalan } from './miras.ts';
import { stokHakki } from './rezerve.ts';

// 5713: hatalı ayrılan parçaya aynı operasyonda takılan malzeme (dallı işte öteki dalın parçası, düz işte operasyonun girdisi) parçayla birlikte
// tutulur. Kendi lotundan ya da partisinden gelir, kararda oraya döner.
export interface TakilanKoken { malzemeId: number; statuId: number | null; konumId: number; partiId: number; lot: { id: number; lotNo: string; uretimEmriId: number; malzemeId: number } | null; kapanan: string | null }

export const takilanYok = (hataliNo: string, malzemeler: readonly string[]): string =>
  `${malzemeler.join(', ')} istasyonda yetmiyor; ${hataliNo} ile birlikte tutulmadı.`;
export const takilanPartiyeDondu = (malzeme: string, lotNo: string): string => `${lotNo} artık bu işte açık değil; ${malzeme} o lotun partisine döndü.`;

// Aday kuralı ve yeri sayımınkidir (öteki dalın parçası kendi istasyonunda durabilir). Yeten tek satır aranır: iki satırdan alınan pay kararda ayrı ayrı yerine konamaz.
export async function takilanlar(
  db: Db, g: { kisiId: number; uretimEmriId: number; isEmriId: number; konumId: number; adet: number; hedefEmirId?: number }, istenen: readonly GirdiPayi[],
): Promise<{ kalemler: PayKalemi[]; yetmeyen: number[] }> {
  const kalemler: PayKalemi[] = [], yetmeyen: number[] = [];
  for (const k of istenen) {
    if (!stoklanirMi((await malzemeOzeti(db, k.malzemeId))?.tur ?? '')) continue;
    // Elle verilen malzeme stoktan çıkmıştır, tutulacak satırı yoktur.
    if (k.statuId === null && (await elleSarfi(db, g.uretimEmriId, k.malzemeId)).elle > 0n) continue;
    // Ayrılan parçanın payı işin ya da hatalının açtığı işin ayrılanındadır; öteki işlerinkine dokunulmaz.
    let hak = 0n;
    for (const emir of new Set([g.hedefEmirId ?? g.uretimEmriId, g.uretimEmriId])) { const h = (await stokHakki(db, k.malzemeId, k.statuId, emir, k.miktar)).toplam; if (h > hak) hak = h; }
    const y = { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, kisiId: g.kisiId, konumId: g.konumId, malzemeId: k.malzemeId, aciklama: '' };
    const adaylar = hak <= 0n ? [] : (await dusumAdaylari(db, y, k.malzemeId, k.statuId, k.statuId !== null)).filter((a) => a.partiId !== null && kullanilabilirMi(a.kaliteDurumu));
    const enCok = adaylar.reduce((m, a) => (binde(a.serbest) > m ? binde(a.serbest) : m), 0n), elde = hak < enCok ? hak : enCok;
    const miktar = await ayrilanaKalan(db, g, k, elde) ?? k.miktar;
    const satir = elde < miktar ? undefined : adaylar.find((a) => binde(a.serbest) >= miktar);
    if (satir === undefined) yetmeyen.push(k.malzemeId);
    else kalemler.push({ malzemeId: k.malzemeId, partiId: satir.partiId!, konumId: satir.konumId, statuId: k.statuId, kalite: satir.kaliteDurumu, miktar });
  }
  return { kalemler, yetmeyen };
}
export async function malzemeAdlari(db: Db, idler: readonly number[]): Promise<string[]> {
  const adlar: string[] = [];
  for (const id of idler) { const o = await malzemeOzeti(db, id); adlar.push(o?.kod ?? o?.ad ?? `#${String(id)}`); }
  return adlar;
}

async function isinEmirleri(db: Db, lotId: number): Promise<Set<number>> {
  const lot = await sorgular.refakatPartisiBul(db, lotId);
  return new Set(lot === null ? [] : [lot.uretimEmriId, ...(await bolunmeAilesi(db, lot.uretimEmriId)).map((e) => e.emirId)]);
}
// Hatalı lotundaki kalemlerden ana parçanın lotundan gelmeyenler ve bugün dönecekleri yer.
export async function takilanKokenleri(db: Db, hataliId: number, anaLotId: number): Promise<TakilanKoken[]> {
  const sonuc: TakilanKoken[] = [];
  let aile: Set<number> | null = null;
  for (const { malzemeId, statuId, konumId, partiId, lotId, takilan } of await sorgular.hataliPayiKokeni(db, hataliId)) {
    if (!takilan) continue;
    const ilk = lotId === null ? null : await sorgular.refakatPartisiBul(db, lotId), bugun = lotId === null ? null : await sorgular.etkinRefakatPartisiBul(db, lotId);
    if (bugun?.id === anaLotId) continue;
    // Lot birleşmiş olabilir ya da başka işe geçmiştir; işin öteki partisindeki lot işindir.
    aile ??= await isinEmirleri(db, hataliId);
    const acik = bugun !== null && bugun.uretimLotNo !== null && bugun.durum === 'acik' && aile.has(bugun.uretimEmriId);
    sonuc.push({
      malzemeId, statuId, konumId, partiId, kapanan: acik || ilk === null ? null : ilk.uretimLotNo,
      lot: acik ? { id: bugun.id, lotNo: bugun.uretimLotNo!, uretimEmriId: bugun.uretimEmriId, malzemeId: bugun.malzemeId } : null,
    });
  }
  return sonuc;
}
export const kokeni = (kokenler: readonly TakilanKoken[], k: { malzemeId: number; statuId: number | null }): TakilanKoken | undefined =>
  kokenler.find((x) => x.malzemeId === k.malzemeId && x.statuId === k.statuId);
