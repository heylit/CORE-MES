import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bolunmeAileleri, emirDurumlari, emirlerinBirlesmisKollari, emirlerinMalzemeIhtiyaci } from '../../uretim-emirleri/disari.ts';
import { binde, type HamSatir, hamPaylari, ihtiyacToplami } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

// 4866 (kullanıcı 23.12): bir emir için istasyona getirilen hammaddeyi başka emir harcayamaz. Hammadde rezerve edilmediği için kimin olduğu
// emrin hareketlerinden bilinir. Birlikte bölünmüş emirler (vardiya ve hatalı parça kolları) tek iştir: birbirinin hammaddesini harcar.
// İhtiyacından fazlası ve kapanmış işten artan ortaktır.
interface HamYeri { malzemeId: number; konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu }
export interface HamBolmesi { kendi: bigint; ortak: bigint }
// Karar bekleyen ve red satır bölünmez: kullanılabilir malzeme değildir, bugünkü gibi yalnız uyarıyla düşer.
// null: satır bölünmez (başka işin payı yok ya da istasyon satırı değil).
export type HamPaylariOkuyucu = (yer: HamYeri, emirler: readonly number[]) => HamBolmesi | null;
const yeri = (x: HamYeri): string => [x.malzemeId, x.konumId, x.partiId].join(':');
const anahtar = (x: HamYeri): string => `${yeri(x)}:${x.kaliteDurumu}`;
export const hamKullanilir = (k: KaliteDurumu): boolean => k === 'serbest' || k === 'sartli';

// Sorgu sayısı malzeme, emir ve satır sayısından bağımsızdır; başka emrin hammaddesi yoksa tek okumadır.
export async function hamPaylariniOku(db: Db, istenen: readonly { malzemeId: number; emirler: readonly number[] }[]): Promise<HamPaylariOkuyucu> {
  const malzemeler = [...new Set(istenen.map((x) => x.malzemeId))];
  const netler = malzemeler.length === 0 ? [] : (await sorgular.istasyonHamNetleri(db, malzemeler));
  const bolunen = malzemeler.filter((m) => netler.some((n) => n.malzemeId === m && binde(n.net) > 0n && istenen.some((x) => x.malzemeId === m && !x.emirler.includes(n.uretimEmriId))));
  if (bolunen.length === 0) return () => null;
  const duran = await sorgular.istasyonHamSatirlari(db, bolunen);
  // Neti olup bakiyesi kalmamış satır da listededir: kalitesi değişen parçanın neti partinin öteki kalitesine geçer.
  const bosalan = new Map(netler.filter((n) => bolunen.includes(n.malzemeId)).map((n) => [anahtar(n), { ...n, partiEmriId: null, serbest: '0' }]));
  for (const x of duran) bosalan.delete(anahtar(x));
  const satirlar = [...duran, ...bosalan.values()];
  const emirler = [...new Set([...netler.map((n) => n.uretimEmriId), ...satirlar.flatMap((x) => (x.partiEmriId === null ? [] : [x.partiEmriId])), ...istenen.flatMap((x) => x.emirler)])];
  const uyeler = await bolunmeAileleri(db, emirler, true);
  const ustu = new Map(uyeler.map((x) => [x.id, x.ustId]));
  const isi = (emir: number): number => {
    const gorulen = new Set([emir]);
    let e = emir;
    for (let u = ustu.get(e) ?? null; u !== null && !gorulen.has(u); u = ustu.get(u) ?? null) { gorulen.add(u); e = u; }
    return e;
  };
  const hepsi = [...new Set([...emirler, ...uyeler.map((x) => x.id)])];
  const durumlar = await emirDurumlari(db, hepsi);
  const aciklar = hepsi.filter((e) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(e) ?? ''));
  const acikIsler = new Set(aciklar.map(isi));
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, aciklar);
  // Ana emre katılmış kolun adedi ana emrin ihtiyacındadır; harcadığı da ondan düşer.
  const katilan = await emirlerinBirlesmisKollari(db, aciklar);
  const tuketim = new Map((await sorgular.emirlerinHamTuketimi(db, bolunen, [...new Set([...aciklar, ...[...katilan.values()].flat()])])).map((x) => [`${String(x.malzemeId)}:${String(x.uretimEmriId)}`, binde(x.miktar)]));
  const bolme = new Map(bolunen.flatMap((malzemeId) => {
    // İhtiyacı okunamayan (reçetesiz, muadil malzeme) işte sınır yoktur: getirilen kadarı korunur.
    const kalan = new Map<number, bigint | null>();
    for (const e of aciklar) {
      const brut = ihtiyacToplami((ihtiyaclar.get(e) ?? []).map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut }))).get(malzemeId);
      const onceki = kalan.get(isi(e));
      const harcanan = [e, ...(katilan.get(e) ?? []).filter((k) => !aciklar.includes(k))].reduce((t, k) => t + (tuketim.get(`${String(malzemeId)}:${String(k)}`) ?? 0n), 0n);
      kalan.set(isi(e), brut === undefined ? onceki ?? null : (onceki ?? 0n) + brut - harcanan);
    }
    for (const [is, m] of kalan) if (m !== null && m < 0n) kalan.set(is, 0n);
    const l = satirlar.filter((x) => x.malzemeId === malzemeId).map((x): HamSatir => {
      const m = new Map<number, bigint>();
      for (const n of netler) if (anahtar(n) === anahtar(x)) m.set(isi(n.uretimEmriId), (m.get(isi(n.uretimEmriId)) ?? 0n) + binde(n.net));
      return { anahtar: anahtar(x), yer: yeri(x), kullanilir: hamKullanilir(x.kaliteDurumu), miktar: binde(x.serbest), sahibi: x.partiEmriId === null ? null : isi(x.partiEmriId), netler: new Map([...m].filter(([is]) => acikIsler.has(is))) };
    });
    return [...hamPaylari(l, kalan)];
  }));
  return (yer, istek) => {
    const pay = bolme.get(anahtar(yer));
    if (pay === undefined) return null;
    const isler = new Set(istek.map(isi));
    return { kendi: [...pay.paylar].reduce((t, [is, m]) => (isler.has(is) ? t + m : t), 0n), ortak: pay.ortak };
  };
}
