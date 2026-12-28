import type { Db } from '#cekirdek/db.ts';
import { bolunmeAileleri, bolunmeAilesi, emirYoluEmirleri, fasonGonderimleri, fasonIsEmirleri, type EmirYoluEmri } from '../../uretim-emirleri/disari.ts';
import { adetMiktari, alandakiNotlular, binde, FASON_ICIN_TASINDI, fasonaAyir, fasonuKalkan, sevkKaynaklariSec, type SevkBakiyesi, URUN_SEVKI } from '../kurallar.ts';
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
  const sonuc: FasonPayi[] = [];
  const kalkanlariOku = () => fasonuKalkanlariOku(db, malzemeId, [...aile], fasonlar, (statuId, isler) => Promise.resolve(sonuc
    .filter((x) => x.konumTuru === 'sevkiyat' && x.statuId === statuId && isler.some((f) => f.isEmriId === x.isEmriId)).reduce((t, x) => t + x.pay, 0n)));
  // Açık fason yoksa alanda ayrılacak açık pay da yoktur.
  const kalkanlar = fasonlar.length === 0 ? await kalkanlariOku() : null;
  if (kalkanlar?.length === 0) return [];
  const isler = await emirYoluEmirleri(db, [...aile]);
  const acik = fasonlar.filter((f) => isler.some((e) => e.adimlar.some((a) => a.isEmriId === f.isEmriId)));
  const gonderimler = await fasonGonderimleri(db, acik);
  const rotalar = await adimRotaYerleri(db, acik);
  const depolar = await depoIstasyonlari(db);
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
  for (const t of kalkanlar ?? await kalkanlariOku()) {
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

// Sevkiyat alanına fason için taşınmış, gideceği açık fason işi kalmamış parça. Alan ekranı ile müşteri sevkinin koruması aynı okumadandır.
// Bölünen işin taşıması bir üyenin, alandan çıkışı ötekinin (lotun işinin) adına olabilir; aile tek iş gibi izlenir. alandaGidecek: verilen
// açık işlerin sevkiyat alanlarında duran payı.
type AcikFason = Awaited<ReturnType<typeof fasonIsEmirleri>>[number];
export async function fasonuKalkanlariOku(
  db: Db, malzemeId: number, emirIdler: readonly number[], acikFasonlar: readonly AcikFason[], alandaGidecek: (statuId: number | null, isler: readonly AcikFason[]) => Promise<bigint>,
): Promise<{ uretimEmriId: number; statuId: number | null; miktar: bigint }[]> {
  const gecisler = await sorgular.alanGecisleri(db, malzemeId, emirIdler, acikFasonlar.map((f) => f.isEmriId), FASON_ICIN_TASINDI, URUN_SEVKI);
  const aileler = new Map<number, number[]>();
  const iptaller = new Map<number, number>();
  for (const id of new Set(gecisler.map((g) => g.uretimEmriId))) if (!aileler.has(id)) {
    const aile = await bolunmeAilesi(db, id);
    const uyeler = aile.map((e) => e.emirId);
    for (const e of aile) if (e.iptalUstId !== null) iptaller.set(e.emirId, e.iptalUstId);
    for (const u of [id, ...uyeler]) aileler.set(u, uyeler);
  }
  // Partilere dağıtılmış işin adımı kapanmış sayılmaz: partilerinde sürer.
  const dagitilan = new Set((await bolunmeAileleri(db, [...aileler.keys()], true)).filter((e) => e.ustKayit).map((e) => e.id));
  // İptal edilen kolun parçası üst işe döner; dağıtılmış partinin dönecek işi yoktur, parçası geri alınır.
  const iptalPartiler = [...iptaller].filter(([, ust]) => dagitilan.has(ust)).map(([id]) => id);
  const sonuc: { uretimEmriId: number; statuId: number | null; miktar: bigint }[] = [];
  for (const n of alandakiNotlular(gecisler.map((g) => ({ ...g, uretimEmriId: aileler.get(g.uretimEmriId)![0] ?? g.uretimEmriId, kapali: g.kapali && !dagitilan.has(g.uretimEmriId) })))) {
    const uyeler = aileler.get(n.uretimEmriId)!;
    const aile = uyeler.length < 2 ? null : await ailesininFasonu(db, malzemeId, n.statuId, uyeler, iptalPartiler, acikFasonlar, alandaGidecek);
    const miktar = fasonuKalkan(n, aile);
    if (miktar > 0n) sonuc.push({ uretimEmriId: aile?.kalkanlar.length === 1 ? aile.kalkanlar[0]! : n.uretimEmriId, statuId: n.statuId, miktar });
  }
  return sonuc;
}
// kalkanlar: bu hâldeki parçayı alan fason adımlarından biri artık olmayan, süren işler ve iptal edilen partiler.
async function ailesininFasonu(
  db: Db, malzemeId: number, statuId: number | null, uyeler: readonly number[], iptalPartiler: readonly number[], acikFasonlar: readonly AcikFason[],
  alandaGidecek: Parameters<typeof fasonuKalkanlariOku>[4],
): Promise<{ gidecek: bigint; adimiKalkan: boolean; kalkanlar: number[] }> {
  const alanlar: AcikFason[] = [];
  for (const f of acikFasonlar.filter((x) => uyeler.includes(x.uretimEmriId) && x.malzemeNo !== null)) {
    if ((await fasonaGidenParcalar(db, f.uretimEmriId, f.malzemeNo!, f.isEmriId)).some((x) => x.malzemeId === malzemeId && x.statuId === statuId)) alanlar.push(f);
  }
  const suren = (await emirYoluEmirleri(db, uyeler)).filter((e) => e.durum !== 'iptal' && e.durum !== 'bitti');
  const oplar = [...new Set(alanlar.map((f) => f.opNo))];
  const kalkanlar = [...suren.filter((e) => oplar.some((op) => !e.adimlar.some((a) => a.fason && a.opNo === op))).map((e) => e.id), ...iptalPartiler.filter((id) => uyeler.includes(id))];
  return { gidecek: await alandaGidecek(statuId, alanlar), adimiKalkan: oplar.length === 0 || kalkanlar.length > 0, kalkanlar };
}
