import type { Db } from '#cekirdek/db.ts';
import { emirAdimlari, emirlerinMalzemeIhtiyaci, emirlerinParcaRevizyonlari, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { artanSatirlari } from './artan-kapisi.ts';
import { satirEngeli } from './artan-istegi.ts';
import { adimlariHazirla, adimStatusu } from './uretim.ts';

// 4985: üretim lotunda olmayan (satın alma lotunda ya da lotsuz) artan parça, Malzeme İhtiyacı'nın sahipsiz lot biçiminde. Üretim lotundaki artan
// sahipsizUretimLotlari'ndadır. id eksidir: lot kimliğiyle karışmaz.
export interface ArtanIhtiyacParcasi {
  id: number; lotNo: string; uretimEmriId: number; urunMalzemeNo: number | null; rotaRevizyonuId: number | null; mamulRevizyonu: string | null; sonOpNo: number | null; belirsiz: boolean;
  adet: number | null; kalite: 'serbest' | 'sartli'; engel: string | null; statulu: true; haller: number[];
}
export async function artanIhtiyacParcalari(db: Db): Promise<ArtanIhtiyacParcasi[]> {
  const satirlar = (await artanSatirlari(db, null)).filter((x) => x.partiEmriId === null && satirEngeli(x) === null)
    .flatMap((x) => x.artanlar.map((a) => ({ ...x, eskiEmirId: a.emirId, miktar: a.miktar })));
  if (satirlar.length === 0) return [];
  const emirler = [...new Set(satirlar.map((x) => x.eskiEmirId))];
  const [ozetler, revizyonlar] = [await uretimEmriOzetleri(db, emirler), await emirlerinParcaRevizyonlari(db, emirler)];
  const [adimlar, ihtiyaclar] = [await emirAdimlari(db, emirler), await emirlerinMalzemeIhtiyaci(db, emirler)];
  await adimlariHazirla(db, adimlar.map((a) => a.isEmriId));
  const oplar = new Map<number, Map<number, number>>();
  for (const id of emirler) {
    const m = new Map<number, number>();
    const urun = ozetler.get(id)?.malzemeNo ?? null;
    if (urun !== null && adimStatusu !== null) {
      for (const i of adimlar.filter((a) => a.uretimEmriId === id)) { const s = await adimStatusu(db, { malzemeNo: urun, opNo: i.opNo, uretimEmriId: id }); if (s !== null) m.set(s, i.opNo); }
    }
    oplar.set(id, m);
  }
  // Birden çok girdili parçada her girdinin satırı aynı parçadır; adet yalnız birinden okunur.
  const girdisi = new Map<string, number>();
  for (const x of satirlar) { const k = `${String(x.eskiEmirId)}:${String(x.statuId)}`; girdisi.set(k, Math.min(girdisi.get(k) ?? x.malzemeId, x.malzemeId)); }
  const gruplar = new Map<string, (typeof satirlar)[number]>();
  for (const x of satirlar) {
    if (girdisi.get(`${String(x.eskiEmirId)}:${String(x.statuId)}`) !== x.malzemeId) continue;
    const k = [x.eskiEmirId, x.statuId, x.partiId, x.kaliteDurumu].join(':');
    gruplar.set(k, { ...x, miktar: (gruplar.get(k)?.miktar ?? 0n) + x.miktar });
  }
  const sonuc: ArtanIhtiyacParcasi[] = [];
  for (const x of gruplar.values()) {
    const e = ozetler.get(x.eskiEmirId);
    if (e === undefined) continue;
    const brut = (ihtiyaclar.get(e.id) ?? []).filter((m) => m.malzemeNo === x.malzemeId).reduce((t, m) => t + Number(m.brut), 0);
    const birim = x.malzemeId === e.malzemeNo ? 1000 : brut <= 0 || e.adet <= 0 ? null : brut * 1000 / e.adet;
    sonuc.push({
      id: -1 - sonuc.length, lotNo: `${x.lotNo ?? 'Lotsuz'} (${e.emirNo} artanı)`, uretimEmriId: e.id, urunMalzemeNo: e.malzemeNo, rotaRevizyonuId: e.kaynakRotaRevizyonId,
      mamulRevizyonu: revizyonlar.get(e.id)?.kod ?? null, sonOpNo: oplar.get(e.id)!.get(x.statuId) ?? null, belirsiz: false,
      adet: birim === null || birim <= 0 ? null : Math.floor(Number(x.miktar) / birim + 1e-6), kalite: x.kaliteDurumu === 'sartli' ? 'sartli' : 'serbest', engel: null, statulu: true, haller: [x.statuId],
    });
  }
  return sonuc;
}
