import type { Db } from '#cekirdek/db.ts';
import { bolunmeAilesi, emirYoluEmirleri, fasonGonderimleri, fasonIsEmirleri, type EmirYoluEmri } from '../../uretim-emirleri/disari.ts';
import { adetMiktari, alandakiKapananlar, binde, FASON_ICIN_TASINDI, fasonaAyir, sevkKaynaklariSec, type SevkBakiyesi, URUN_SEVKI } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { fasonaGidenParcalar } from './dis-akis.ts';
import { fasonPartiEmirleri } from './fason-payi.ts';
import { depoIstasyonlari } from './rafa.ts';
import { adimRotaYerleri, birakilanYerler } from './rota-yeri.ts';

// 5031: müşteri sevkinin satırlarından açık fason adımlarının gidecek parçası ayrılır; sevk o kısmı almaz. Pay satırlar kilitlendikten sonra
// yeniden okunur: aynı anda çıkan öteki sevk ya da gönderim ayrılmamış kalanı bitirmiş olabilir. İstenen yetmiyorsa pay görünmese de kilitlenir:
// eksik, o anda sayılan ve fasona gidecek parçaya yüklenmesin.
type EmirliSatir = SevkBakiyesi & { uretimEmriId: number | null };
export async function fasonPayiyla<T extends EmirliSatir>(db: Db, malzemeId: number, istenen: bigint | null, oku: () => Promise<T[]>): Promise<T[]> {
  const ilk = await paylariYaz(db, malzemeId, await oku());
  const yeter = istenen === null || sevkKaynaklariSec(ilk, istenen).eksik === 0n;
  if (yeter && !ilk.some((b) => b.fasonaAyrilan !== undefined)) return ilk;
  const haller = [...new Set(ilk.map((b) => b.statuId))].map((statuId) => ({ malzemeId, statuId }));
  await sorgular.parcaSatirlariniKilitle(db, haller, null);
  return paylariYaz(db, malzemeId, await oku());
}
const anahtar = (b: SevkBakiyesi): string => [b.konumId, b.partiId, b.statuId, b.kaliteDurumu].join(':');
// Kilitlemeden okur; sevkin kendisi fasonPayiyla ile okur.
export async function paylariYaz<T extends EmirliSatir>(db: Db, malzemeId: number, satirlar: readonly T[]): Promise<T[]> {
  const paylar = new Map<string, bigint>();
  for (const p of await fasonaAyrilanlar(db, malzemeId, [...new Set(satirlar.flatMap((b) => (b.uretimEmriId === null ? [] : [b.uretimEmriId])))])) {
    paylar.set(anahtar(p), (paylar.get(anahtar(p)) ?? 0n) + p.pay);
  }
  return satirlar.map((b) => { const pay = paylar.get(anahtar(b)); return pay === undefined ? b : { ...b, fasonaAyrilan: pay }; });
}

// Fasona gidecek parçanın durduğu satır, adım başına. isEmriId null: parça alana fason için taşınmış, adımı artık açık fason değildir; başka
// yere alınana kadar müşteriye çıkmaz.
export interface FasonPayi extends SevkBakiyesi { malzemeId: number; uretimEmriId: number; isEmriId: number | null; pay: bigint }
export async function fasonaAyrilanlar(db: Db, malzemeId: number, emirIdler: readonly number[]): Promise<FasonPayi[]> {
  if (emirIdler.length === 0) return [];
  const acikFasonlar = (await fasonIsEmirleri(db)).filter((f) => f.malzemeNo !== null);
  // Kolun fasonu üst işin partisini, üst işinki katılmış kolunkini gönderebilir.
  const aile = new Set(emirIdler);
  for (const id of emirIdler) for (const e of await bolunmeAilesi(db, id)) aile.add(e.emirId);
  const fasonlar = acikFasonlar.filter((f) => aile.has(f.uretimEmriId));
  const kapananlar = alandakiKapananlar(await sorgular.alanGecisleri(db, malzemeId, [...aile], fasonlar.map((f) => f.isEmriId), FASON_ICIN_TASINDI, URUN_SEVKI));
  if (fasonlar.length === 0 && kapananlar.length === 0) return [];
  const isler = await emirYoluEmirleri(db, [...aile]);
  const acik = fasonlar.filter((f) => isler.some((e) => e.adimlar.some((a) => a.isEmriId === f.isEmriId)));
  const gonderimler = await fasonGonderimleri(db, acik);
  const rotalar = await adimRotaYerleri(db, acik);
  const depolar = await depoIstasyonlari(db);
  const sonuc: FasonPayi[] = [];
  const ayir = async (
    a: { uretimEmriId: number; isEmriId: number | null; urunNo: number | null; statuId: number | null; partiler: readonly number[]; gidecek: bigint },
    siraOku: (b: Awaited<ReturnType<typeof sorgular.emirlerinDuranParcalari>>[number], sonHal: boolean) => 0 | 1 | 2 | null,
  ): Promise<void> => {
    // Girdisiz rotada fasona gidecek parça bitmiş ürünle aynı satırda durur.
    const sonHal = malzemeId === a.urunNo && a.statuId === null;
    const biten = sonHal ? await bitenKalan(db, malzemeId, isler.filter((e) => a.partiler.includes(e.id))) : null;
    const ayrilan = (b: SevkBakiyesi): bigint => sonuc.filter((x) => anahtar(x) === anahtar(b)).reduce((t, x) => t + x.pay, 0n);
    const satirlar = (await sorgular.emirlerinDuranParcalari(db, malzemeId, a.partiler, depolar)).filter((b) => b.statuId === a.statuId)
      .map((b) => ({ ...b, kendi: b.uretimEmriId === a.uretimEmriId, serbest: binde(b.miktar) - binde(b.ayrilan) - ayrilan(b), sira: siraOku(b, sonHal) }));
    for (const { satir, miktar } of fasonaAyir(satirlar, a.gidecek, biten)) sonuc.push({ ...satir, malzemeId, uretimEmriId: a.uretimEmriId, isEmriId: a.isEmriId, pay: miktar });
  };
  for (const f of acik) {
    const g = gonderimler.get(f.isEmriId);
    const rota = rotalar.get(f.isEmriId);
    // İlk adımı fason olan işte önceki adımın parçası yoktur.
    if (g === undefined || g.gonderilebilir <= g.gonderilen || rota === undefined || rota.oncekiAdimlar.length === 0) continue;
    const adim = { uretimEmriId: f.uretimEmriId, isEmriId: f.isEmriId };
    const parcalar = (await fasonaGidenParcalar(db, f.uretimEmriId, f.malzemeNo!, f.isEmriId)).filter((p) => p.malzemeId === malzemeId && p.emirPartisi);
    if (parcalar.length === 0) continue;
    const partiler = await fasonPartiEmirleri(db, adim);
    const onceki = new Set([...rota.oncekiIstasyonKonumlari, ...await birakilanYerler(db, adim)]);
    for (const p of parcalar) {
      const gidecek = adetMiktari(BigInt(g.gonderilebilir - g.gonderilen) * 1000n, p.birim, 1, BigInt(g.gonderilen) * 1000n);
      await ayir({ ...adim, urunNo: f.malzemeNo, statuId: p.statuId, partiler, gidecek },
        (b, sonHal) => (onceki.has(b.konumId) ? 0 : b.konumTuru === 'sevkiyat' ? 1 : b.depoda || !sonHal ? 2 : null));
    }
  }
  for (const t of kapananlar) {
    const partiler = [t.uretimEmriId, ...[...aile].filter((id) => id !== t.uretimEmriId)];
    await ayir({ uretimEmriId: t.uretimEmriId, isEmriId: null, urunNo: isler.find((e) => e.id === t.uretimEmriId)?.malzemeNo ?? null, statuId: t.statuId, partiler, gidecek: t.miktar },
      (b) => (b.konumTuru === 'sevkiyat' ? 1 : null));
  }
  return sonuc;
}

// Son adımı geçmiş, stoktan çıkmamış ürün (binde).
async function bitenKalan(db: Db, malzemeId: number, isler: readonly EmirYoluEmri[]): Promise<bigint> {
  const adet = isler.reduce((t, e) => { const a = e.adimlar.at(-1); return t + (a === undefined ? 0 : a.fason ? a.donenSaglam : a.saglam ?? 0); }, 0);
  const kalan = BigInt(adet) * 1000n - binde(await sorgular.emirlerdenCikan(db, malzemeId, isler.map((e) => e.id), URUN_SEVKI));
  return kalan > 0n ? kalan : 0n;
}
