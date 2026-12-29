import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { adimKararSayaclari, isEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { type AzalisPayi, azalisEngeli, azalisPayi, kaliteKarisik } from '../azalis-kurallar.ts';
import { type AyrilanSiniri, type IstasyonEmirBakiyesi, binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { paylaraBol } from './kol-emri.ts';
import type { Azalis, AzalisIstegi, UretimYazimi } from './yazim-tipleri.ts';

type Yazim = Pick<UretimYazimi, 'uretimEmriId' | 'isEmriId' | 'konumId' | 'kalite' | 'parcaninAdimi'>;
interface Hal { malzemeId: number; statuId: number | null }
export interface AzalisKalitesi extends AzalisPayi { engel: AyrilanSiniri | null }

// Adımın bekleyen ve redde kalan sayısı; katılmış kolun aynı adımı da emrindir. Sayaçlar yalnız böyle sayısı olan adımı döndürür, adımın numarası ayrıca okunur.
async function kaliteSayilari(db: Db, isEmriId: number, emirler: readonly number[]): Promise<{ bekleyen: bigint; red: bigint }> {
  const hepsi = [...(await adimKararSayaclari(db, emirler)).values()].flat();
  const opNo = (await isEmriOzeti(db, isEmriId))?.opNo ?? null;
  const benim = hepsi.filter((s) => s.isEmriId === isEmriId || (opNo !== null && s.opNo === opNo));
  return { bekleyen: BigInt(benim.reduce((t, s) => t + s.kararBekliyor, 0)) * 1000n, red: BigInt(benim.reduce((t, s) => t + s.red, 0)) * 1000n };
}
// Satırlar kilitlendikten sonra çağrılır. Döner null: duran parça azaltılan sayımın kalitesinde, kalite seçimi değiştirmez.
export async function azalisKalitesi(
  db: Db, y: Yazim, hal: Hal,
  g: { emirler: readonly number[]; duran: readonly { kaliteDurumu?: KaliteDurumu; serbest: string }[]; pay: bigint; paylar?: readonly { uretimEmriId: number; miktar: bigint }[]; cevrilen: readonly { burada: boolean; miktar: bigint }[]; istenen: bigint; azalis: Azalis },
): Promise<AzalisKalitesi | null> {
  const sayim = y.kalite ?? 'serbest';
  // Kalite kararının geri alınmasında sayım ile parçanın adımı ayrıdır; orada seçim kararın kendisinindir.
  if (y.isEmriId == null || y.parcaninAdimi !== undefined || g.istenen <= 0n || g.azalis.adet <= 0n || !kaliteKarisik(sayim, g.duran)) return null;
  const parca = g.istenen * 1000n / g.azalis.adet;
  if (parca <= 0n) return null;
  const sayi = await kaliteSayilari(db, y.isEmriId, g.emirler);
  const netleri = async (kalite: KaliteDurumu) => {
    const netler = await sorgular.kaliteNetleri(db, hal.malzemeId, hal.statuId, kalite);
    const buradaki = netler.filter((n) => n.konumId === y.konumId);
    const pay = await paylaraBol(db, buradaki.map((n) => ({ uretimEmriId: n.uretimEmriId, net: n.net })));
    const isler = [...new Set(buradaki.map((n) => n.uretimEmriId))];
    return [...netler.filter((n) => n.konumId !== y.konumId), ...isler.map((id) => {
      const isin = buradaki.filter((n) => n.uretimEmriId === id);
      return { konumId: y.konumId, uretimEmriId: id, net: bindenMetin(pay.get(id) ?? 0n), yolda: bindenMetin(isin.reduce((t, n) => t + binde(n.yolda), 0n)), yerinde: isin.some((n) => n.yerinde) };
    })];
  };
  const malzemeye = (adet: bigint): bigint => adet * g.istenen / g.azalis.adet;
  const sayilan = malzemeye(g.azalis.kalan + g.azalis.adet);
  const cevrilen = (burada?: boolean): bigint => g.cevrilen.reduce((t, x) => t + (burada === undefined || x.burada === burada ? x.miktar : 0n), 0n);
  const yansimayan = sayilan > cevrilen() ? sayilan - cevrilen() : 0n;
  const netler = { bekleyen: await netleri('karar_bekliyor'), red: await netleri('red') };
  // Katılmış kolun duran bekleyen ve red parçası emrin kendi çevirdiğinden değildir; ayrılan adet hesabına girmez.
  const kolunDurani = [...netler.bekleyen, ...netler.red]
    .filter((n) => n.konumId === y.konumId && n.uretimEmriId !== y.uretimEmriId && g.emirler.includes(n.uretimEmriId)).reduce((t, n) => t + binde(n.net), 0n);
  const p = azalisPayi({
    sayim, konumId: y.konumId, emirler: g.emirler, duran: g.duran, pay: g.pay, paylar: g.paylar, istenen: g.istenen, yansimayan, parca, netler,
    // Bekleyen sayım azaltılırken sayaç azalmış hâliyle okunur.
    sayilan: { bekleyen: malzemeye(sayi.bekleyen + (sayim === 'karar_bekliyor' ? g.azalis.adet : 0n)), red: malzemeye(sayi.red) },
  });
  return { ...p, engel: azalisEngeli(p, { sayim, gereken: g.istenen - yansimayan, ayrilan: cevrilen(true) - g.pay + kolunDurani, parca }) };
}

// Ürün girişi yapan adımın azaltmasında istasyondaki satırlar: önce kilitlenir (gönderim aynı satırları kilitler), sonra okunur.
export async function azalanGirisSatirlari(
  db: Db, y: Yazim, hal: Hal, emirler: readonly number[], azalis: AzalisIstegi | null,
): Promise<{ satirlar: Awaited<ReturnType<typeof sorgular.istasyondakiEmirBakiyeleri>>; kalite: AzalisKalitesi | null }> {
  const oku = () => sorgular.istasyondakiEmirBakiyeleri(db, y.konumId, hal.malzemeId, emirler);
  const anahtar = (b: IstasyonEmirBakiyesi) => ({ malzemeId: hal.malzemeId, konumId: y.konumId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu ?? 'serbest' });
  const adimdaki = (l: Awaited<ReturnType<typeof oku>>) => l.filter((b) => b.statuId === hal.statuId);
  await sorgular.bakiyeleriKilitle(db, adimdaki(await oku()).map(anahtar));
  const satirlar = await oku();
  if (azalis === null) return { satirlar, kalite: null };
  const duran = adimdaki(satirlar).map((b) => ({ kaliteDurumu: b.kaliteDurumu, serbest: bindenMetin(binde(b.miktar) - binde(b.ayrilan)) }));
  const pay = duran.reduce((t, d) => t + (binde(d.serbest) > 0n ? binde(d.serbest) : 0n), 0n);
  // Ürün girişinin azaltması bölünmez: istenenin tamamı istasyondan düşer, sayılanın hepsi yansımış sayılır.
  const sayilan = azalis.adet <= 0n ? 0n : azalis.istenen * (azalis.kalan + azalis.adet) / azalis.adet;
  return { satirlar, kalite: await azalisKalitesi(db, y, hal, { emirler, duran, pay, cevrilen: [{ burada: true, miktar: sayilan }], istenen: azalis.istenen, azalis }) };
}
