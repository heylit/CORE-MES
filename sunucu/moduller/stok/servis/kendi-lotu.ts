// 5594: işin kendi kartındaki ham maddesi. Birlikte bölünmüş ve birleşmiş emirler tek iştir (4866).
import type { Db } from '#cekirdek/db.ts';
import { bolunmeAileleri, emirDurumlari, emirlerinKatildigi, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { binde, korunanMiktar } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { firmadakiHamlar } from './firmadaki-ham.ts';
import { hamIhtiyaclari } from './verilen.ts';

interface Isler { isi: (emirId: number) => number; uyeler: number[] }
export async function islerinAilesi(db: Db, emirler: readonly number[]): Promise<Isler> {
  const katildigi = await emirlerinKatildigi(db, emirler);
  const asil = (e: number): number => katildigi.get(e)?.emirId ?? e;
  const aile = await bolunmeAileleri(db, [...new Set([...emirler, ...emirler.map(asil)])], true);
  const ustu = new Map(aile.map((x) => [x.id, x.ustId]));
  const isi = (emirId: number): number => {
    const gecen = new Set<number>();
    let e = asil(emirId);
    for (let u = ustu.get(e) ?? null; u !== null && !gecen.has(u); u = ustu.get(e) ?? null) { gecen.add(e); e = u; }
    return e;
  };
  return { isi, uyeler: [...new Set([...emirler.map(asil), ...aile.map((x) => x.id)])] };
}

// Açık işlerin serbest toplamda duran kendi lotlarından hâlâ gereken miktar; başka işe kendiliğinden ayrılmaz. haric: ayırmayı isteyen iş, kendi
// lotu ona engel değildir. İhtiyacında bu malzeme olmayan işin lotu (alt parça işinin ürettiği) korunmaz.
export async function korunanHam(db: Db, malzemeId: number, haric: number | null = null): Promise<bigint> {
  const lotlar = await sorgular.islerinHamLotlari(db, malzemeId);
  if (lotlar.length === 0) return 0n;
  const { isi, uyeler } = await islerinAilesi(db, [...lotlar.map((l) => l.uretimEmriId), ...(haric === null ? [] : [haric])]);
  const durumlar = await emirDurumlari(db, uyeler);
  const acik = uyeler.filter((e) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(e) ?? ''));
  const firmada = await firmadakiHamlar(db, [malzemeId]);
  const ihtiyaclar = await hamIhtiyaclari(db, acik, malzemeId);
  const harici = haric === null ? null : isi(haric);
  let toplam = 0n;
  for (const is of new Set(lotlar.map((l) => isi(l.uretimEmriId)))) {
    if (is === harici) continue;
    const topla = <T>(l: readonly T[], emri: (x: T) => number, m: (x: T) => bigint): bigint => l.reduce((t, x) => (isi(emri(x)) === is ? t + m(x) : t), 0n);
    toplam += korunanMiktar({
      lotta: topla(lotlar, (l) => l.uretimEmriId, (l) => binde(l.miktar)),
      gereken: topla(ihtiyaclar, (x) => x.emirId, (x) => (x.istenen > 0n ? x.istenen : 0n)),
      ayrilan: topla(ihtiyaclar, (x) => x.emirId, (x) => x.ayrilan),
      firmada: topla(acik, (e) => e, (e) => firmada.isin(malzemeId, e)),
    });
  }
  return toplam;
}

// İşin kendi ham maddesi mi. Üretimden giren parçanın partisi de emir taşır; o, işin ham maddesi değildir.
export async function kendiHamLotuMu(db: Db, g: { malzemeId: number; partiId: number | null; uretimEmriId: number }): Promise<boolean> {
  const sahibi = g.partiId === null ? null : (await sorgular.partiBul(db, g.partiId))?.uretimEmriId ?? null;
  if (sahibi === null) return false;
  const { isi } = await islerinAilesi(db, [sahibi, g.uretimEmriId]);
  return isi(sahibi) === isi(g.uretimEmriId) && (await uretimEmriOzeti(db, sahibi))?.malzemeNo !== g.malzemeId;
}
