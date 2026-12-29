// 5487: malzemesi ilk operasyonunda olmayan işte, öndeki malzemesiz operasyonların kararı parçaya stokta başladığı operasyonda işler.
import type { Db } from '#cekirdek/db.ts';
import { birakilanOnce, kararaAyir, kusurunHammaddesi, saglamaDusen } from '../bas-operasyon-kurallar.ts';
import type { GirdiKusuru } from '../gecen-karar-kurallar.ts';
import { binde, bindenMetin, oncesiStoksuz, parcaninHammaddesi, type UretimAdimPlani } from '../kurallar.ts';
import { ILK_PARCA_RETI, OLCUM_KARARI } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { AdimBilgisi } from './adim-plani.ts';
import type { uretimKaynaklariSec } from './girdi-secimi.ts';
import { urunHalleri } from './izlenmeyen-urun.ts';
import type { UretimYazimi } from './yazim-tipleri.ts';

type SecilenGirdi = Awaited<ReturnType<typeof uretimKaynaklariSec>>[number];
// Artan sayımın bekleyen ve reddedilen adedi; parça burada başlamıyorsa sorulmaz.
export async function ondenGelenKusur(db: Db, bilgi: AdimBilgisi, plan: UretimAdimPlani, g: Parameters<typeof urunHalleri>[1]): Promise<GirdiKusuru | null> {
  if (!oncesiStoksuz(bilgi) || (plan.giris === null && plan.cevirme === null)) return null;
  const { kusur } = await urunHalleri(db, g);
  return kusur.bekleyen + kusur.red > 0n ? kusur : null;
}

// Kalemin satırları ve her satırdan çevrilenin kararı; kalem parçanın ham maddesi değilse seçilenlerdir. c.miktar: sayılan adedin hepsinin ham maddesi, elle
// verilen içinde. birakilan: satırların içinde, işlerin kırmızı bıraktığı; saglama: onun reddedilenin yerine değil, sağlam sayılana düşeni.
export async function kararliHammadde(
  db: Db, y: UretimYazimi, plan: UretimAdimPlani, c: { malzemeId: number; miktar: bigint }, adet: bigint, secilen: readonly SecilenGirdi[],
): Promise<{ satirlar: SecilenGirdi[]; birakilan: bigint; saglama: bigint; ayir: ReturnType<typeof kararaAyir> }> {
  const ham = c === parcaninHammaddesi(plan), pay = !ham || y.ondenGelen == null ? { bekleyen: 0n, red: 0n } : kusurunHammaddesi(y.ondenGelen, adet, c.miktar);
  const { satirlar, alinan } = pay.red <= 0n ? { satirlar: [...secilen], alinan: 0n } : birakilanOnce(secilen, await kirmiziBirakilan(db, y, c.malzemeId), pay.red);
  const islerin = ham && satirlar.some((s) => s.kaliteDurumu === 'red') ? await sorgular.islerinKirmiziBiraktigi(db, c.malzemeId, y.konumId, [ILK_PARCA_RETI, OLCUM_KARARI]) : [];
  const saglama = saglamaDusen(satirlar, islerin.map((x) => ({ partiId: x.partiId, miktar: binde(x.miktar) })), alinan);
  return { satirlar, birakilan: alinan + saglama, saglama, ayir: kararaAyir({ ...pay, red: pay.red - alinan }) };
}
// İşin istasyonda kırmızı bıraktığı, hâlâ orada duran ham madde. Katılan kolunki alınmaz: o, kolun reddidir.
async function kirmiziBirakilan(db: Db, y: UretimYazimi, malzemeId: number): Promise<SecilenGirdi[]> {
  const netler = (await sorgular.emrinKonumdakiNeti(db, [y.uretimEmriId], [], y.konumId, malzemeId, null)).filter((n) => n.kaliteDurumu === 'red');
  if (netler.length === 0) return [];
  const duranlar = (await sorgular.kaliteBakiyeleri(db, malzemeId, null, ['red'], y.uretimEmriId)).filter((d) => d.konumId === y.konumId);
  return duranlar.flatMap((d) => {
    const net = binde(netler.find((n) => n.partiId === d.partiId)?.miktar ?? '0'), duran = binde(d.serbest), miktar = net < duran ? net : duran;
    return miktar > 0n ? [{ ...d, donen: false, serbest: bindenMetin(miktar), miktar }] : [];
  });
}
