import type { Db } from '#cekirdek/db.ts';
import type { EmirBirlestiOlayi, EmirBolunduOlayi, EmirDagitildiOlayi, EmirIptalOlayi } from '../emir-olaylari.ts';
import * as s from '../sorgular.ts';
import { RANDEVU_EMIR_IPTAL, RANDEVU_IS_KATILDI } from './kurallar.ts';
import * as q from './sorgular.ts';

// 5526: işin bölünmesi, dağıtılması, birleşmesi ve iptali muayenenin açık randevusunu da taşır ya da kapatır.
async function acikRandevular(db: Db, emirId: number): Promise<{ opNo: number; r: q.RandevuKaydi }[]> {
  const adimlar = (await s.isEmirleriGetir(db, [emirId])).filter((i) => i.muayene !== null && (i.muayene.yer === 'firmada' || i.durum !== 'tamam'));
  const sonlar = new Map((await q.randevular(db, adimlar.map((a) => a.id))).map((r) => [r.isEmriId, r]));
  return adimlar.flatMap((a) => {
    const r = sonlar.get(a.id);
    return r?.hal === 'acik' ? [{ opNo: a.opNo, r }] : [];
  });
}
async function randevulariKopyala(db: Db, kaynakId: number, partiler: readonly number[], kisiId: number): Promise<void> {
  const acik = await acikRandevular(db, kaynakId);
  if (acik.length === 0) return;
  for (const i of await s.isEmirleriGetir(db, partiler)) {
    const k = i.muayene !== null ? acik.find((a) => a.opNo === i.opNo) : undefined;
    if (k !== undefined) await q.randevuYaz(db, { ...k.r, isEmriId: i.id, sira: 1, kisiId });
  }
}
async function randevulariKapat(db: Db, emirId: number, neden: string, kisiId: number): Promise<void> {
  for (const { r } of await acikRandevular(db, emirId)) await q.randevuYaz(db, { ...r, sira: r.sira + 1, hal: 'iptal', aciklama: neden, kisiId });
}

export const dagitimlaRandevu = (db: Db, olay: EmirDagitildiOlayi): Promise<void> => randevulariKopyala(db, olay.uretimEmriId, olay.partiler.map((p) => p.emirId), olay.kisiId);
// Hatalı parçanın kolu yeniden işlenir, aynı randevuya yetişeceği bilinmez: randevusu ayrıca yazılır.
export const bolunmeyleRandevu = async (db: Db, olay: EmirBolunduOlayi): Promise<void> => { if (olay.hatali !== true) await randevulariKopyala(db, olay.uretimEmriId, [olay.kolEmirId], olay.kisiId); };
export const birlesmeyleRandevu = (db: Db, olay: EmirBirlestiOlayi): Promise<void> => randevulariKapat(db, olay.uretimEmriId, RANDEVU_IS_KATILDI, olay.kisiId);
export const iptalleRandevu = (db: Db, olay: EmirIptalOlayi): Promise<void> => randevulariKapat(db, olay.uretimEmriId, RANDEVU_EMIR_IPTAL, olay.kisiId);
