import type { Db } from '#cekirdek/db.ts';
import { bolunmeAilesi, emirYoluEmirleri, fasonGonderimleri, fasonIsEmirleri, type EmirYoluAdimi, type EmirYoluEmri } from '../../uretim-emirleri/disari.ts';
import { adetMiktari, binde, fasonaAyir, type SevkBakiyesi, URUN_SEVKI } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { fasonaGidenParcalar } from './dis-akis.ts';
import { fasonPartiEmirleri } from './fason-payi.ts';
import { depoIstasyonlari } from './rafa.ts';
import { adimRotaYerleri, birakilanYerler } from './rota-yeri.ts';

// 5031: müşteri sevkinin satırlarından açık fason adımlarının gidecek parçası ayrılır; sevk o kısmı almaz. Pay satırlar kilitlendikten sonra
// yeniden okunur: aynı anda çıkan öteki sevk ya da gönderim ayrılmamış kalanı bitirmiş olabilir.
type EmirliSatir = SevkBakiyesi & { uretimEmriId: number | null };
export async function fasonPayiyla<T extends EmirliSatir>(db: Db, malzemeId: number, oku: () => Promise<T[]>): Promise<T[]> {
  const ilk = await paylariYaz(db, malzemeId, await oku());
  if (!ilk.some((b) => b.fasonaAyrilan !== undefined)) return ilk;
  const haller = [...new Set(ilk.map((b) => b.statuId))].map((statuId) => ({ malzemeId, statuId }));
  await sorgular.parcaSatirlariniKilitle(db, haller, null);
  return paylariYaz(db, malzemeId, await oku());
}
const anahtar = (b: SevkBakiyesi): string => [b.konumId, b.partiId, b.statuId, b.kaliteDurumu].join(':');
async function paylariYaz<T extends EmirliSatir>(db: Db, malzemeId: number, satirlar: readonly T[]): Promise<T[]> {
  const paylar = await fasonaAyrilanlar(db, malzemeId, [...new Set(satirlar.flatMap((b) => (b.uretimEmriId === null ? [] : [b.uretimEmriId])))]);
  return satirlar.map((b) => { const pay = paylar.get(anahtar(b)); return pay === undefined ? b : { ...b, fasonaAyrilan: pay }; });
}

async function fasonaAyrilanlar(db: Db, malzemeId: number, emirIdler: readonly number[]): Promise<Map<string, bigint>> {
  const paylar = new Map<string, bigint>();
  const acikFasonlar = emirIdler.length === 0 ? [] : (await fasonIsEmirleri(db)).filter((f) => f.malzemeNo !== null);
  if (acikFasonlar.length === 0) return paylar;
  // Kolun fasonu üst işin partisini, üst işinki katılmış kolunkini gönderebilir.
  const aile = new Set(emirIdler);
  for (const id of emirIdler) for (const e of await bolunmeAilesi(db, id)) aile.add(e.emirId);
  const fasonlar = acikFasonlar.filter((f) => aile.has(f.uretimEmriId));
  if (fasonlar.length === 0) return paylar;
  const isler = await emirYoluEmirleri(db, [...aile]);
  const acik = fasonlar.filter((f) => isler.some((e) => e.adimlar.some((a) => a.isEmriId === f.isEmriId)));
  const gonderimler = await fasonGonderimleri(db, acik);
  const rotalar = await adimRotaYerleri(db, acik);
  const depolar = await depoIstasyonlari(db);
  for (const f of acik) {
    const g = gonderimler.get(f.isEmriId);
    const rota = rotalar.get(f.isEmriId);
    // İlk adımı fason olan işte önceki adımın parçası yoktur.
    if (g === undefined || g.gonderilebilir <= g.gonderilen || rota === undefined || rota.oncekiAdimlar.length === 0) continue;
    const adim = { uretimEmriId: f.uretimEmriId, isEmriId: f.isEmriId };
    const parcalar = (await fasonaGidenParcalar(db, f.uretimEmriId, f.malzemeNo!, f.isEmriId)).filter((p) => p.malzemeId === malzemeId && p.emirPartisi);
    if (parcalar.length === 0) continue;
    const partiler = await fasonPartiEmirleri(db, adim);
    const duranlar = await sorgular.emirlerinDuranParcalari(db, malzemeId, partiler, depolar);
    const onceki = new Set([...rota.oncekiIstasyonKonumlari, ...await birakilanYerler(db, adim)]);
    for (const p of parcalar) {
      const gidecek = adetMiktari(BigInt(g.gonderilebilir - g.gonderilen) * 1000n, p.birim, 1, BigInt(g.gonderilen) * 1000n);
      // Girdisiz rotada fasona gidecek parça bitmiş ürünle aynı satırda durur.
      const sonHal = malzemeId === f.malzemeNo && p.statuId === null;
      const biten = sonHal ? await bitenKalan(db, malzemeId, isler.filter((e) => partiler.includes(e.id))) : null;
      const satirlar = duranlar.filter((b) => b.statuId === p.statuId)
        .map((b) => ({
          ...b, kendi: b.uretimEmriId === f.uretimEmriId, serbest: binde(b.miktar) - binde(b.ayrilan) - (paylar.get(anahtar(b)) ?? 0n),
          sira: onceki.has(b.konumId) ? 0 as const : b.konumTuru === 'sevkiyat' ? 1 as const : b.depoda || !sonHal ? 2 as const : null,
        }));
      // Kabuldeki parça fasondan dönmüş ara parça da olabilir; bitmiş sayılması için son adımın fason olması gerekir.
      const kabulBiter = sonAdim(isler.find((e) => e.id === f.uretimEmriId))?.fason === true;
      for (const { satir, miktar } of fasonaAyir(satirlar.filter((s) => s.sira !== null || (s.konumTuru !== 'karantina' && (kabulBiter || s.konumTuru !== 'kabul'))), gidecek, biten)) {
        paylar.set(anahtar(satir), (paylar.get(anahtar(satir)) ?? 0n) + miktar);
      }
    }
  }
  return paylar;
}

const sonAdim = (e: EmirYoluEmri | undefined): EmirYoluAdimi | undefined => e?.adimlar.at(-1);
// Son adımı geçmiş, müşteriye çıkmamış ürün (binde).
async function bitenKalan(db: Db, malzemeId: number, isler: readonly EmirYoluEmri[]): Promise<bigint> {
  const adet = isler.reduce((t, e) => { const a = sonAdim(e); return t + (a === undefined ? 0 : a.fason ? a.donenSaglam : a.saglam ?? 0); }, 0);
  const kalan = BigInt(adet) * 1000n - binde(await sorgular.emirlerinSevkEdileni(db, malzemeId, isler.map((e) => e.id), URUN_SEVKI));
  return kalan > 0n ? kalan : 0n;
}
