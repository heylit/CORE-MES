// 5838: reddedilen lottan yapılmış ürün, işi ve lotlarıyla; taşınmadan sayıldığı için lotta duruyor görünen ama üründe olan parça. Salt okur.
import type { Db } from '#cekirdek/db.ts';
import { adimUretilenleri, bolunmeAgaclari, bolunmeAilesi, uretimEmriOzeti, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde } from '../kurallar.ts';
import { type AradaDuran, aradaDuran, type LottanUrun, lottanUrun } from '../lottan-yapilan-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { eksidenDuran } from './alt-parca-bugun.ts';

export interface YapilanUrun extends LottanUrun { emirNo: string; partiler: number[]; lotlar: string[]; baskaIste: boolean }
export interface AradaDuranParca extends AradaDuran { emirNo: string; partiId: number }
export interface LottanYapilanlar { urunler: YapilanUrun[]; yerindeOlmayan: Map<number, bigint>; aradakiler: AradaDuranParca[] }

const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);

// Üst işin lottan taşımadan saydığından henüz ürüne varmamış olan.
async function uretimdeDuran(db: Db, aile: readonly number[], malzemeId: number, lottan: bigint): Promise<AradaDuran | null> {
  const alinanlar = await sorgular.altParcaAlinanlari(db, aile, malzemeId), ozetler = await uretimEmriOzetleri(db, [...aile]);
  const sonradan = alinanlar.flatMap((x) => (x.isEmriId === null ? [] : [{ isEmriId: x.isEmriId, miktar: binde(x.miktar) }])), sayilanlar = await adimUretilenleri(db, sonradan.map((x) => x.isEmriId));
  return aradaDuran({
    lottan, hepsi: topla(alinanlar, (x) => binde(x.miktar)), duran: binde(await sorgular.aradaDuran(db, aile, malzemeId)),
    yapilan: sonradan.length === 0 ? 0n : topla((await sorgular.islerinUrunLotlari(db, aile)).filter((l) => l.malzemeId === ozetler.get(l.emirId)?.malzemeNo), (l) => binde(l.yapilan)),
    sonradan: sonradan.map((x) => ({ miktar: x.miktar, islenen: BigInt(sayilanlar.get(x.isEmriId)?.saglam ?? 0) * 1000n })),
  });
}

// Lotu üreten alt işin beslediği işlerin, parçayı taşımadan saydığı.
async function tasinmadanSayilan(db: Db, partiIdler: readonly number[]): Promise<{ isler: { emirId: number; malzemeId: number }[] } & Omit<LottanYapilanlar, 'urunler'>> {
  const isler: { emirId: number; malzemeId: number }[] = [], aradakiler: AradaDuranParca[] = [], yerindeOlmayan = new Map<number, bigint>(), besleyenler = new Map<number, { altlar: number[]; besledigi: number | null; malzemeId: number | null; partiler: number[] }>();
  for (const [partiId, k] of await sorgular.partilerinKaynagi(db, partiIdler)) {
    if (k.uretimEmriId === null) continue;
    // Alt iş bölünmüş ya da partilere dağıtılmışsa beslediği iş yalnız üst kayıtta yazılıdır; kardeşlerin lotları aynı eksiyi paylaşır.
    const altlar = [k.uretimEmriId, ...(await bolunmeAilesi(db, k.uretimEmriId)).map((x) => x.emirId)], kok = Math.min(...altlar), bulunan = besleyenler.get(kok);
    if (bulunan !== undefined) { bulunan.partiler.push(partiId); continue; }
    const ozetler = await uretimEmriOzetleri(db, altlar), malzemeId = ozetler.get(k.uretimEmriId)?.malzemeNo ?? null;
    besleyenler.set(kok, { altlar: [...new Set(altlar)], malzemeId, partiler: [partiId], besledigi: [...ozetler.values()].find((o) => o.malzemeNo === malzemeId && o.besledigiEmirId !== null)?.besledigiEmirId ?? null });
  }
  for (const { altlar, besledigi, malzemeId, partiler } of besleyenler.values()) {
    if (malzemeId === null || besledigi === null) continue;
    const aile = [...new Set([besledigi, ...(await bolunmeAilesi(db, besledigi)).map((x) => x.emirId)])];
    const acik = await eksidenDuran(db, aile, malzemeId);
    let kalan = acik.serbest + acik.sartli + acik.karar_bekliyor + acik.red;
    if (kalan <= 0n) continue;
    isler.push(...aile.map((emirId) => ({ emirId, malzemeId })));
    const duran = new Map<number, bigint>();
    for (const l of await sorgular.islerinUrunLotlari(db, altlar)) if (l.malzemeId === malzemeId) duran.set(l.partiId, binde(l.duran));
    for (const p of partiler) {
      const d = duran.get(p) ?? 0n, m = d < kalan ? d : kalan;
      if (m > 0n) { yerindeOlmayan.set(p, m); kalan -= m; }
    }
    const ilk = partiler.find((p) => yerindeOlmayan.has(p)), arada = ilk === undefined ? null : await uretimdeDuran(db, aile, malzemeId, topla(partiler, (p) => yerindeOlmayan.get(p) ?? 0n));
    if (arada !== null) aradakiler.push({ ...arada, partiId: ilk!, emirNo: (await uretimEmriOzeti(db, Math.min(...aile)))?.emirNo ?? '' });
  }
  return { isler, yerindeOlmayan, aradakiler };
}

export async function lottanYapilanlar(db: Db, partiIdler: readonly number[]): Promise<LottanYapilanlar> {
  if (partiIdler.length === 0) return { urunler: [], yerindeOlmayan: new Map(), aradakiler: [] };
  const { isler, yerindeOlmayan, aradakiler } = await tasinmadanSayilan(db, partiIdler), sarflar = (await sorgular.lottanSarflar(db, partiIdler, isler)).filter((s) => binde(s.lottan) > 0n);
  if (sarflar.length === 0) return { urunler: [], yerindeOlmayan, aradakiler };
  // Bölünen işin ürünü kökün bütün işlerindedir; malzemeyi biri, ürünü öteki yazmış olabilir.
  const agaclar = await bolunmeAgaclari(db, [...new Set(sarflar.map((s) => s.emirId))]), koku = (emirId: number): string => [emirId, ...(agaclar.get(emirId) ?? []).map((x) => x.id)].sort((a, b) => a - b)[0]!.toString();
  const uyeler = [...new Set([...agaclar.entries()].flatMap(([id, l]) => [id, ...l.map((x) => x.id)]))], ozetler = await uretimEmriOzetleri(db, uyeler);
  const lotlar = (await sorgular.islerinUrunLotlari(db, uyeler)).filter((l) => l.malzemeId === ozetler.get(l.emirId)?.malzemeNo);
  const sayilanlar = await adimUretilenleri(db, [...new Set(sarflar.flatMap((s) => (s.halden || s.isEmriId === null ? [] : [s.isEmriId])))]);
  const urunler: YapilanUrun[] = [];
  for (const kok of new Set(sarflar.map((s) => koku(s.emirId)))) {
    const ilk = sarflar.find((s) => koku(s.emirId) === kok)!, aile = new Set([ilk.emirId, ...(agaclar.get(ilk.emirId) ?? []).map((x) => x.id)]);
    const urunLotlari = lotlar.filter((l) => aile.has(l.emirId) && (binde(l.yapilan) > 0n || binde(l.duran) !== 0n));
    const u = lottanUrun(sarflar.filter((s) => aile.has(s.emirId)).map((s) => {
      const sayilan = s.isEmriId === null ? undefined : sayilanlar.get(s.isEmriId);
      return { malzemeId: s.malzemeId, halden: s.halden, lottan: binde(s.lottan), hepsi: binde(s.hepsi), islenen: sayilan === undefined ? null : BigInt(sayilan.saglam + sayilan.hatali) * 1000n };
    }), { yapilan: topla(urunLotlari, (l) => binde(l.yapilan)), duran: topla(urunLotlari, (l) => binde(l.duran)), kullanilabilir: topla(urunLotlari, (l) => binde(l.kullanilabilir)) });
    if (u === null) continue;
    const yapilanlar = urunLotlari.filter((l) => binde(l.yapilan) > 0n);
    urunler.push({
      ...u, emirNo: ozetler.get(Number(kok))?.emirNo ?? kok, partiler: yapilanlar.map((l) => l.partiId), lotlar: [...new Set(yapilanlar.flatMap((l) => l.lotNo ?? []))], baskaIste: yapilanlar.some((l) => l.baskaIste),
    });
  }
  return { urunler, yerindeOlmayan, aradakiler };
}
