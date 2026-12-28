import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { cm1Coz } from '#paylasilan/etiket-kodu.ts';
import type { OkutCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { emirAdimlari } from '../../uretim-emirleri/disari.ts';
import { fasonGidisSatirlari } from './isler.ts';
import { okutCoz } from './teslim.ts';

// 5415 D10: okutulan parçanın sıradaki fason adımları. Kartta satırların sıradaki adımından, malzeme etiketinde teslimin adımından, üretim
// etiketinde kâğıttaki emir ve operasyondan (kodu malzemenin kodudur, parçayı yalnız ek alanları söyler).
async function fasonAdimlari(db: Db, c: OkutCozCevabi, ham: string): Promise<number[]> {
  if (c.tur === 'malzeme' && c.refakat !== undefined) {
    const siradakiler = [...c.yerler, ...(c.kartSatirlari ?? [])].flatMap((x) => x.siradaki?.adimlar ?? []);
    return [...new Set(siradakiler.flatMap((a) => (a.fason && a.isEmriId !== undefined ? [a.isEmriId] : [])))];
  }
  let emirId: number | null = null;
  let opNo: number | null = null;
  if (c.tur === 'teslim') {
    emirId = c.teslim.uretimEmriId;
    opNo = c.adim?.opNo ?? c.siradaki?.opNo ?? null;
  } else if (c.tur === 'malzeme') {
    const alan = (anahtar: string): number | null => {
      const d = ozet?.alanlar.find((a) => a.anahtar === anahtar)?.deger;
      return d !== undefined && /^\d{1,9}$/.test(d) ? Number(d) : null;
    };
    const ozet = cm1Coz(ham);
    emirId = alan('UE');
    opNo = alan('OP');
  }
  if (emirId === null || opNo === null) return [];
  return (await emirAdimlari(db, [emirId])).filter((a) => a.fason && a.opNo === opNo).map((a) => a.isEmriId);
}

export async function okutCozFasonuyla(db: Db, k: Kullanici, ham: string, gunluk?: Gunluk): Promise<OkutCozCevabi> {
  const c = await okutCoz(db, k, ham);
  if (c.tur !== 'malzeme' && c.tur !== 'teslim') return c;
  const adimlar = await fasonAdimlari(db, c, ham);
  const fasonIsleri = adimlar.length === 0 ? [] : await fasonGidisSatirlari(db, k, adimlar, gunluk);
  return fasonIsleri === null || fasonIsleri.length === 0 ? c : { ...c, fasonIsleri };
}
