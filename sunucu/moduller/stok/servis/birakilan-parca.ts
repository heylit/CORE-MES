import type { Db } from '#cekirdek/db.ts';
import { emirlerinBirlesmisKollari, emrinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi } from './kol-emri.ts';
import { lotsuzEksiler } from './lotsuz-eksi.ts';
import { sartliPaylari } from './sartli-pay.ts';
import { emirNetleri, kullanilabilirRezervler, ucHane, type RezervPayi } from './rezerv-emri.ts';
import { acikRezerveler } from './uretim.ts';

// 5220: satırın payı ayrılana göre bölünür; bölünmüş işte üst işin ayrılanı yoktur, depoya bıraktığı parça kolunun görünür.
interface Satir { malzemeId: number; statuId: number; konumId: number; partiId: number | null }

// İşin kalanı: hâlde gerçekten duran parçanın öteki işlere ayrılmayanı. Lotsuz eksi parçayı yerinden eksiltmediği için geri eklenir.
// 5230: ailenin olmayan parça, kimseye ayrılmamış olsa da işin kalanı değildir; sayılırsa iş kolun parçasını kendisininmiş gibi götürür.
async function kalani(db: Db, malzemeId: number, statuId: number, uretimEmriId: number, aile: readonly number[]): Promise<bigint> {
  const acikEksiler = (await lotsuzEksiler(db, [malzemeId])).filter((x) => x.statuId === statuId).flatMap((x) => [...x.eksiler]);
  const eksi = (l: typeof acikEksiler): bigint => l.reduce((t, [, m]) => t + m, 0n);
  const digerleri = [...await acikRezerveler(db, malzemeId, statuId)].filter(([emir]) => emir !== uretimEmriId);
  const rezervler = await kullanilabilirRezervler(db, digerleri.map(([emir, m]) => ({ malzemeId, statuId, uretimEmriId: emir, miktar: bindenMetin(m) })));
  const ayrilan = (ailede: boolean): bigint => rezervler.reduce((t, r) => (aile.includes(r.uretimEmriId) === ailede ? t + binde(r.miktar) : t), 0n);
  const uyeler = [...new Set([...aile, ...[...(await emirlerinBirlesmisKollari(db, aile)).values()].flat()])];
  const sartli = await sartliPaylari(db, [malzemeId]);
  const ailenin = (await sorgular.emirlerinSatirNetleri(db, [malzemeId], uyeler)).reduce((t, x) => (x.statuId === statuId ? t + binde(x.net) : t), aile.reduce((t, e) => t + sartli.toplam(e, malzemeId, statuId), 0n));
  const toplam = binde(await sorgular.statuToplami(db, malzemeId, statuId));
  const [disinda, disaAyrilan] = [toplam + eksi(acikEksiler.filter(([emir]) => !uyeler.includes(emir))) - ailenin, ayrilan(false)];
  return toplam + eksi(acikEksiler) - ayrilan(true) - (disinda > disaAyrilan ? disinda : disaAyrilan);
}
// Satırın payına bakmadan, işin (ona katılmış kollarla) başka yerden kendi adıyla getirdiği satırdan yerini değiştirebileceği serbest parça. İşin
// bu satırdan sonra başka yere götürdüğü ve orada duran parça kalanından düşer: kendi parçasını ileri götüren iş, geride kolu için kalanı alamaz.
export async function biraktigiPay(db: Db, y: Satir, uretimEmriId: number): Promise<bigint> {
  if (y.partiId === null) return 0n;
  const aile = await emirAilesi(db, [uretimEmriId]);
  const netler = await emirNetleri(db, [y.malzemeId], [...new Set([uretimEmriId, ...aile.uyeler])], aile.ustleri);
  const net = (x: Pick<Satir, 'konumId' | 'partiId'>) => netler({ malzemeId: y.malzemeId, statuId: y.statuId, konumId: x.konumId, partiId: x.partiId }, uretimEmriId);
  const yerler = await sorgular.emrinGetirdigiYerler(db, { ...y, emirler: [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)] });
  const burada = (x: Pick<Satir, 'konumId' | 'partiId'>): boolean => x.konumId === y.konumId && x.partiId === y.partiId;
  const m = net(y).net - net(y).yolda;
  if (m <= 0n || !yerler.some(burada)) return 0n;
  let k = await kalani(db, y.malzemeId, y.statuId, uretimEmriId, [...new Set([uretimEmriId, ...aile.uyeler])]);
  for (const x of yerler) {
    const [{ yolda }, goturulen] = [net(x), burada(x) ? 0n : binde(x.yeni)];
    k -= goturulen > yolda ? goturulen : yolda;
  }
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
  // Üst işin kendi satırı da bıraktığındandır: kolundan yalnız kalanı alınır.
  const verilen = new Map<string, bigint>();
  for (const x of kollar) { const no = [x.malzemeId, x.statuId, x.uretimEmriId].join(':'); verilen.set(no, (verilen.get(no) ?? 0n) + binde(x.miktar)); }
  for (const x of kollar) {
    const y = { malzemeId: x.malzemeId, statuId: x.statuId!, konumId: x.konumId, partiId: x.partiId };
    const ayniSatir = (s: T, emir: number): boolean => s.uretimEmriId === emir && s.malzemeId === y.malzemeId && s.konumId === y.konumId && s.statuId === y.statuId && s.partiId === y.partiId && s.kaliteDurumu === x.kaliteDurumu;
    for (const ust of aile.ustleri(x.uretimEmriId!)) {
      const i = sonuc.findIndex((s) => ayniSatir(s, x.uretimEmriId!));
      if (i < 0) break;
      const kolda = binde(sonuc[i]!.miktar);
      const n = netler(y, x.uretimEmriId!);
      const fazla = kolda - (n.net - n.yolda);
      const no = [y.malzemeId, y.statuId, ust].join(':');
      const pay = fazla <= 0n ? 0n : await biraktigiPay(db, y, ust) - (verilen.get(no) ?? 0n);
      const m = pay < fazla ? pay : fazla;
      if (m <= 0n) continue;
      verilen.set(no, (verilen.get(no) ?? 0n) + m);
      const eski = sonuc.findIndex((s) => ayniSatir(s, ust));
      const ustunki = { ...sonuc[i]!, uretimEmriId: ust, miktar: ucHane(m + (eski < 0 ? 0n : binde(sonuc[eski]!.miktar))) };
      if (eski >= 0) sonuc[eski] = ustunki;
      sonuc.splice(i, 1, ...(kolda > m ? [{ ...sonuc[i]!, miktar: ucHane(kolda - m) }] : []), ...(eski < 0 ? [ustunki] : []));
    }
  }
  return sonuc;
}
