// 5838: reddedilen lottan yapılmış ürün, işi ve lotlarıyla; taşınmadan sayıldığı için lotta duruyor görünen ama üründe olan parça. Salt okur.
import type { Db } from '#cekirdek/db.ts';
import { adimUretilenleri, bolunmeAgaclari, bolunmeAilesi, uretimEmriOzeti, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde } from '../kurallar.ts';
import { type LottanUrun, lottanUrun } from '../lottan-yapilan-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { eksidenDuran } from './alt-parca-bugun.ts';

export interface YapilanUrun extends LottanUrun { emirNo: string; partiler: number[]; lotlar: string[]; baskaIste: boolean }
export interface LottanYapilanlar { urunler: YapilanUrun[]; yerindeOlmayan: Map<number, bigint> }

const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);

// Lotu üreten alt işin beslediği işlerin, parçayı taşımadan saydığı.
async function tasinmadanSayilan(db: Db, partiIdler: readonly number[]): Promise<{ isler: { emirId: number; malzemeId: number }[]; yerindeOlmayan: Map<number, bigint> }> {
  const isler: { emirId: number; malzemeId: number }[] = [], yerindeOlmayan = new Map<number, bigint>(), besleyenler = new Map<number, number[]>();
  for (const [partiId, k] of await sorgular.partilerinKaynagi(db, partiIdler)) if (k.uretimEmriId !== null) besleyenler.set(k.uretimEmriId, [...besleyenler.get(k.uretimEmriId) ?? [], partiId]);
  for (const [alt, partiler] of besleyenler) {
    const ozet = await uretimEmriOzeti(db, alt);
    if (ozet === null || ozet.malzemeNo === null || ozet.besledigiEmirId === null) continue;
    const malzemeId = ozet.malzemeNo, aile = [...new Set([ozet.besledigiEmirId, ...(await bolunmeAilesi(db, ozet.besledigiEmirId)).map((x) => x.emirId)])];
    const acik = await eksidenDuran(db, aile, malzemeId);
    let kalan = acik.serbest + acik.sartli + acik.karar_bekliyor + acik.red;
    if (kalan <= 0n) continue;
    isler.push(...aile.map((emirId) => ({ emirId, malzemeId })));
    const duran = new Map<number, bigint>();
    for (const l of await sorgular.islerinUrunLotlari(db, [alt])) if (l.malzemeId === malzemeId) duran.set(l.partiId, binde(l.duran));
    for (const p of partiler) {
      const d = duran.get(p) ?? 0n, m = d < kalan ? d : kalan;
      if (m > 0n) { yerindeOlmayan.set(p, m); kalan -= m; }
    }
  }
  return { isler, yerindeOlmayan };
}

export async function lottanYapilanlar(db: Db, partiIdler: readonly number[]): Promise<LottanYapilanlar> {
  if (partiIdler.length === 0) return { urunler: [], yerindeOlmayan: new Map() };
  const { isler, yerindeOlmayan } = await tasinmadanSayilan(db, partiIdler), sarflar = (await sorgular.lottanSarflar(db, partiIdler, isler)).filter((s) => binde(s.lottan) > 0n);
  if (sarflar.length === 0) return { urunler: [], yerindeOlmayan };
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
  return { urunler, yerindeOlmayan };
}
