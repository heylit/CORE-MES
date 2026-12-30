import type { Db } from '#cekirdek/db.ts';
import type { SiparissizTeslim } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { siparisSatirlari } from '../satin-alma/disari.ts';
import { alimKabulleriniOku } from '../sevkiyat/disari.ts';
import { bindenMetin } from './kurallar.ts';
import { siparissizTeslimSonucu } from './siparissiz-teslim-kurallar.ts';
import * as sorgular from './sorgular.ts';

export async function siparissizTeslimler(db: Db): Promise<SiparissizTeslim[]> {
  let satirlar: sorgular.KabulSatiriHam[] = [];
  const kabuller = await alimKabulleriniOku(db, async (idler) => { satirlar = await sorgular.siparissizKabulSatirlari(db, idler); return new Set(satirlar.map((s) => s.satirId)); });
  const siparisIdleri = [...new Set(kabuller.flatMap((k) => k.siparisSatirlari.map((s) => s.id)))];
  if (siparisIdleri.length === 0) return [];
  const kartlar = new Map((await siparisSatirlari(db, siparisIdleri)).map((s) => [s.id, s.malzemeNo]));
  const siparisli = await sorgular.siparisliKabulSatirlari(db, siparisIdleri);
  const siparisler = new Map(kabuller.map((k) => [k.satirId, k.siparisSatirlari.map((s) => ({ id: s.id, siparisNo: s.siparisNo, bekler: s.durum === 'bekler', malzemeId: kartlar.get(s.id) ?? null }))]));
  const sonuc = satirlar.flatMap((t) => { const r = siparissizTeslimSonucu(t, siparisler.get(t.satirId) ?? [], siparisli); return r === null ? [] : [{ t, r }]; });
  if (sonuc.length === 0) return [];
  const ozetler = await malzemeOzetleri(db, [...new Set(sonuc.map((x) => x.t.malzemeId))]);
  return sonuc.map(({ t, r }) => ({
    tur: r.tur, satirId: t.satirId, malKabulId: t.malKabulId, malKabulNo: t.malKabulNo, zaman: t.zaman, malzemeId: t.malzemeId, malzemeKod: ozetler.get(t.malzemeId)?.kod ?? null,
    malzemeAd: ozetler.get(t.malzemeId)?.ad ?? null, birim: ozetler.get(t.malzemeId)?.birim ?? null, miktar: t.miktar, siparisNo: r.siparisNo, siparistenGelen: bindenMetin(r.siparistenGelen),
    siparisKabulleri: r.kabuller.map((k) => ({ id: k.malKabulId, no: k.malKabulNo, zaman: k.zaman })),
  }));
}
