import type { Db } from '#cekirdek/db.ts';
import { emrinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi, type EmirAilesi } from './kol-emri.ts';
import { lotsuzEksiler } from './lotsuz-eksi.ts';
import { emirNetleri, kullanilabilirRezervler, ucHane, type RezervPayi } from './rezerv-emri.ts';
import { acikRezerveler } from './uretim.ts';

// 5220: satırın payı ayrılana göre bölünür; bölünmüş işte üst işin ayrılanı yoktur, depoya bıraktığı parça kolunun görünür.
interface Satir { malzemeId: number; statuId: number; konumId: number; partiId: number | null }

// İşin (ona katılmış kollarla) başka yerden kendi adıyla getirdiği parçanın durduğu satırlar, en son getirilen önce.
type Netler = (y: { konumId: number; partiId: number | null }) => { net: bigint; yolda: bigint };
async function getirdikleri(db: Db, y: Satir, uretimEmriId: number, aile: EmirAilesi): Promise<{ net: Netler; yerler: { konumId: number; partiId: number | null }[] }> {
  const netler = await emirNetleri(db, [y.malzemeId], [...new Set([uretimEmriId, ...aile.uyeler])], aile.ustleri);
  const yerler = await sorgular.emrinGetirdigiYerler(db, { emirler: [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)], malzemeId: y.malzemeId, statuId: y.statuId });
  return { net: (x) => netler({ malzemeId: y.malzemeId, statuId: y.statuId, konumId: x.konumId, partiId: x.partiId }, uretimEmriId), yerler };
}
// İşin kalanı: hâlde gerçekten duran parçanın öteki işlere ayrılmayanı. Lotsuz eksi parçayı yerinden eksiltmediği için geri eklenir.
async function kalani(db: Db, malzemeId: number, statuId: number, uretimEmriId: number): Promise<bigint> {
  const eksiler = (await lotsuzEksiler(db, [malzemeId])).filter((x) => x.statuId === statuId).flatMap((x) => [...x.eksiler.values()]).reduce((t, m) => t + m, 0n);
  const digerleri = [...await acikRezerveler(db, malzemeId, statuId)].filter(([emir]) => emir !== uretimEmriId);
  const ayrilan = await kullanilabilirRezervler(db, digerleri.map(([emir, m]) => ({ malzemeId, statuId, uretimEmriId: emir, miktar: bindenMetin(m) })));
  return binde(await sorgular.statuToplami(db, malzemeId, statuId)) + eksiler - ayrilan.reduce((t, r) => t + binde(r.miktar), 0n);
}
// Satırın payına bakmadan, işin kendi adıyla oradan yerini değiştirebileceği serbest parça. Kalanı önce en son getirdiği yerdedir: kendi parçasını
// ileri götüren iş, geride kolu için kalanı alamaz.
export async function biraktigiPay(db: Db, y: Satir, uretimEmriId: number): Promise<bigint> {
  if (y.partiId === null) return 0n;
  const aile = await emirAilesi(db, [uretimEmriId]);
  const { net, yerler } = await getirdikleri(db, y, uretimEmriId, aile);
  const sira = yerler.findIndex((x) => x.konumId === y.konumId && x.partiId === y.partiId);
  const m = net(y).net - net(y).yolda;
  if (sira < 0 || m <= 0n) return 0n;
  let k = await kalani(db, y.malzemeId, y.statuId, uretimEmriId);
  for (const [i, x] of yerler.entries()) { const n = net(x); k -= i < sira && n.net > n.yolda ? n.net : n.yolda; }
  if (k <= 0n) return 0n;
  // Kesirli miktar her üyede ayrı yuvarlanır: üye başına bir binde, parçayı yerinde bırakacak eksik değildir.
  return m - k > BigInt(aile.uyeler.length) ? k : m;
}

// Depodaki yerin gönderme listesi: kolun görünen parçadan üst işin bıraktığı kadarı üst işin satırı olur; liste sunucunun kabul ettiğini gösterir.
type YerSatiri = { malzemeId: number; statuId: number | null; konumId: number; partiId: number | null; kaliteDurumu: string; uretimEmriId: number | null; miktar: string } & RezervPayi;
export async function birakanaGore<T extends YerSatiri>(db: Db, satirlar: readonly T[]): Promise<T[]> {
  const kollar = satirlar.filter((x) => x.rezervPayi === true && x.uretimEmriId !== null && x.statuId !== null && x.partiId !== null && x.kaliteDurumu === 'serbest');
  if (kollar.length === 0) return [...satirlar];
  const aile = await emirAilesi(db, [...new Set(kollar.map((x) => x.uretimEmriId!))]);
  const netler = await emirNetleri(db, [...new Set(kollar.map((x) => x.malzemeId))], aile.uyeler, aile.ustleri);
  const sonuc = [...satirlar];
  const verilen = new Map<string, bigint>();
  for (const x of kollar) {
    const y = { malzemeId: x.malzemeId, statuId: x.statuId!, konumId: x.konumId, partiId: x.partiId };
    for (const ust of aile.ustleri(x.uretimEmriId!)) {
      const i = sonuc.findIndex((s) => s.uretimEmriId === x.uretimEmriId && s.malzemeId === y.malzemeId && s.statuId === y.statuId && s.partiId === y.partiId && s.kaliteDurumu === x.kaliteDurumu);
      if (i < 0) break;
      const kolda = binde(sonuc[i]!.miktar);
      const n = netler(y, x.uretimEmriId!);
      const fazla = kolda - (n.net - n.yolda);
      const no = [y.malzemeId, y.statuId, ust].join(':');
      const pay = fazla <= 0n ? 0n : await biraktigiPay(db, y, ust) - (verilen.get(no) ?? 0n);
      const m = pay < fazla ? pay : fazla;
      if (m <= 0n) continue;
      verilen.set(no, (verilen.get(no) ?? 0n) + m);
      const ustunki = { ...sonuc[i]!, uretimEmriId: ust, miktar: ucHane(m) };
      sonuc.splice(i, 1, ...(kolda > m ? [{ ...sonuc[i]!, miktar: ucHane(kolda - m) }] : []), ustunki);
    }
  }
  return sonuc;
}
