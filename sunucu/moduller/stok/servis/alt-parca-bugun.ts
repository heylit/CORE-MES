// 5834: işin aldığı kusurlu malzeme, alt parçada bugünkü kararıyla. Üst işe bakan bütün kurallar kararı buradan okur.
import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type AdimGecisi, adimGecisi, bolunmeAilesi, emirlerinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { KALITE_KARARI, OLCUM_KARARI } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { type AltIsinKarari, hepsiAlinaninKarari, type Kararli, tasinaninKarari, tasinaninKararsizi, tasinmayaninKarari, YOK } from '../ust-ise-karar-kurallar.ts';
import { altIsleri } from './girdi-kaynaklari.ts';

const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sifirdan = (x: bigint): bigint => (x < 0n ? 0n : x);
const ISIN_KARARLARI = [sorgular.URETIM_SAYIMI, KALITE_KARARI, OLCUM_KARARI];
const KALITELER = ['karar_bekliyor', 'red', 'sartli', 'serbest'] as const;
type Kaliteler = Record<KaliteDurumu, bigint>;
const kaliteleri = (l: readonly { kalite: KaliteDurumu; miktar: string }[]): Kaliteler => {
  const k: Kaliteler = { serbest: 0n, sartli: 0n, karar_bekliyor: 0n, red: 0n };
  for (const x of l) k[x.kalite] += binde(x.miktar);
  return k;
};
// Bir yere girmiş alt parça; bekleyen: kararı bugün de verilmemiş olan. sonraSartli: beklerken alınıp sonradan şartlı kabul edilmiş.
export interface AltParcaGirdisi { emirId: number; malzemeId: number; isEmriId: number | null; hedefStatuId: number | null; red: bigint; bekleyen: bigint; sartli: bigint; sonraSartli: bigint; hepsi: bigint }

// Alt işlerin bitmiş parçasının sayım hesabındaki kararı. null: hesabı yok. once: karar yazılırken, o karardan önceki hesap.
async function altIsinKarari(db: Db, malzemeId: number, altIsler: readonly number[], once: AdimGecisi | null = null): Promise<AltIsinKarari | null> {
  const sonuc = { toplam: 0n, bekleyen: { enAz: 0n, enCok: 0n }, red: { enAz: 0n, enCok: 0n } };
  // Ayrılıp işe dönmüş kolun parçası işin hesabındadır, ikinci kez sayılmaz; aldığı ham madde yalnız kendi kaydındadır.
  const hesaplar = new Set<number>(), donmus = new Set([...(await emirlerinBirlesmisKollari(db, altIsler)).values()].flat());
  for (const is of altIsler) {
    const bugun = await adimGecisi(db, is, { kararsiz: true }), gecis = bugun !== null && once?.kok === bugun.kok ? once : bugun;
    if (gecis === null) return null;
    if (hesaplar.has(gecis.kok)) continue;
    hesaplar.add(gecis.kok);
    const son = gecis.butunAdimlar().at(-1), adet = (hal?: string): bigint => BigInt(Math.round(gecis.yerler().reduce((t, y) => (y.adim === son && (hal === undefined || y.hal === hal) ? t + y.adet : t), 0) * 1000));
    const toplam = adet(), malzemeden = (await alinanKusurlular(db, gecis.emirler())).filter((x) => x.statuId === null);
    const orani = (x: sorgular.KusurluAlinan): bigint => (binde(x.hepsi) <= 0n ? toplam : (toplam * binde(x.bekleyen) + binde(x.hepsi) - 1n) / binde(x.hepsi));
    // Kendisi de bir alt parçadan yapılmışsa onun sonradan verilen reddi sayım hesabında görünmez.
    let malzemesiRed = 0n, malzemesiBilinir = true;
    const kusurlular = new Set<number>(), alanlar = [...gecis.emirler(), ...await katilanKollar(db, gecis.emirler())];
    for (const e of alanlar) for (const m of await sorgular.kusurluMalzemeleri(db, { uretimEmriId: e, urunNo: malzemeId })) kusurlular.add(m);
    for (const m of kusurlular) {
      const altinki = await altIsleri(db, gecis.emirler(), m), l = altinki.length === 0 ? [] : await altParcaGirdileri(db, alanlar, m, altinki), alinan = topla(l, (x) => x.hepsi);
      if (altinki.length === 0) malzemesiBilinir = false;
      if (alinan > 0n) malzemesiRed = enAzi(toplam, malzemesiRed + (toplam * topla(l, (x) => x.red) + alinan - 1n) / alinan);
    }
    if (donmus.has(is) && gecis.kok === is) {
      sonuc.bekleyen.enCok += enAzi(toplam, topla(malzemeden, orani));
      continue;
    }
    sonuc.toplam += toplam;
    sonuc.bekleyen.enAz += adet('bekleyen');
    sonuc.bekleyen.enCok += enAzi(toplam, adet('bekleyen') + topla(malzemeden, orani));
    sonuc.red.enAz += adet('red') > malzemesiRed ? adet('red') : malzemesiRed;
    sonuc.red.enCok += await sorgular.baskaKusurVar(db, { uretimEmriId: is, urunNo: malzemeId, basliklar: ISIN_KARARLARI, malzemesiHaric: malzemesiBilinir }) ? toplam : enAzi(toplam, adet('red') + malzemesiRed);
  }
  sonuc.red.enCok = enAzi(sonuc.toplam, sonuc.red.enCok);
  sonuc.bekleyen.enCok = enAzi(sifirdan(sonuc.toplam - sonuc.red.enAz), sonuc.bekleyen.enCok);
  return sonuc;
}

// Taşınmadan sayılanın eksisi sonradan kapandıysa yerine gelen parça kendi kalitesiyle yazılmıştır; sayımı azaltılan, karardan sonraki kalitesiyle döner.
// İkisinde de düşülen önce kararını bekleyendir.
function acikKalan(k: Kaliteler): Kaliteler {
  const sonuc = { ...k };
  let kapanan = 0n;
  for (const ne of KALITELER) { kapanan += sifirdan(-k[ne]); sonuc[ne] = sifirdan(k[ne]); }
  for (const ne of KALITELER) {
    const d = enAzi(sonuc[ne], kapanan);
    sonuc[ne] -= d;
    kapanan -= d;
  }
  return sonuc;
}
// Alınan, girdiği yere göre: kapanan eksi ve azalan sayım yalnız kendi yerinden düşer.
function yerlerine(alinanlar: readonly sorgular.AltParcaAlinani[]): { ilk: sorgular.AltParcaAlinani; eksiden: Kaliteler; lottan: Kaliteler }[] {
  const yeri = (x: sorgular.AltParcaAlinani): string => `${String(x.emirId)}|${String(x.isEmriId)}|${String(x.hedefStatuId)}`;
  return [...new Set(alinanlar.map(yeri))].map((k) => {
    const l = alinanlar.filter((x) => yeri(x) === k);
    return { ilk: l[0]!, eksiden: acikKalan(kaliteleri(l.filter((x) => x.partiId === null))), lottan: kaliteleri(l.filter((x) => x.partiId !== null)) };
  });
}
// Taşınmadan sayılmış, parçası hâlâ gelmemiş olan; yazıldığı kaliteyle.
export async function eksidenDuran(db: Db, emirler: readonly number[], malzemeId: number): Promise<Kaliteler> {
  const yerler = yerlerine(await sorgular.altParcaAlinanlari(db, emirler, malzemeId)), ne = (k: KaliteDurumu): bigint => topla(yerler, (y) => y.eksiden[k]);
  return { serbest: ne('serbest'), sartli: ne('sartli'), karar_bekliyor: ne('karar_bekliyor'), red: ne('red') };
}
// Alt işin yaptığı parçadan elinde duran ve üst işlerden başka yere çıkan.
async function altIstekiler(db: Db, malzemeId: number, altIsler: readonly number[], ustIsler: readonly number[]) {
  const yerler = await sorgular.altParcaninYerleri(db, { malzemeId, altIsler, ustIsler });
  const yerdeki = (cikti: boolean) => { const k = kaliteleri(yerler.filter((y) => y.cikti === cikti)); return { kullanilabilir: k.serbest + k.sartli, bekleyen: k.karar_bekliyor, red: k.red }; };
  return { duran: yerdeki(false), cikan: yerdeki(true) };
}
// 5845: alt parçayı alan bütün işler: bölünmenin işleri, hatalı ayrılıp dönmüş kollar dahil. Dönen parça işindir ama alt parçayı kolu almıştır.
export const alanIsler = async (db: Db, emirler: readonly number[]): Promise<number[]> =>
  [...new Set([...emirler, ...(await bolunmeAilesi(db, emirler[0]!)).map((x) => x.emirId)])];
// Ayrılıp bu işlere dönmüş kollardan kendileri arasında olmayan.
export const katilanKollar = async (db: Db, emirler: readonly number[]): Promise<number[]> =>
  [...new Set([...(await emirlerinBirlesmisKollari(db, emirler)).values()].flat())].filter((k) => !emirler.includes(k));
// 5838: karar yazılırken, o ana kadar kararını beklediği için üst işte aranacak taşınmış parça; önceden karar almış olan sayılmaz.
export async function tasinanKararsiz(db: Db, g: { ustler: readonly number[]; malzemeId: number; altEmri: number; once: AdimGecisi }): Promise<bigint> {
  const aile = await alanIsler(db, g.ustler), altIsler = await altIsleri(db, g.ustler, g.malzemeId);
  const k = kaliteleri((await sorgular.altParcaAlinanlari(db, aile, g.malzemeId)).filter((x) => x.partiId !== null)), bekleyen = sifirdan(k.karar_bekliyor);
  const is = await altIsinKarari(db, g.malzemeId, altIsler.length === 0 ? [g.altEmri] : altIsler, g.once);
  if (is === null) return bekleyen;
  const { duran, cikan } = await altIstekiler(db, g.malzemeId, altIsler, aile);
  return tasinaninKararsizi(bekleyen, is, duran, cikan, { kullanilabilir: sifirdan(k.serbest) + sifirdan(k.sartli), bekleyen: 0n, red: sifirdan(k.red) });
}
// Taşınmadan sayılanın kararı ve alt işin elinde duran. Duran alınandan çok değilse alt işin yaptığının hepsi aranır: fireye ayrılan da oradadır.
export async function eksideninKarari(db: Db, malzemeId: number, altIsler: readonly number[], aile: readonly number[], alinan: Kaliteler): Promise<{ karar: Kararli; duran: Kaliteler }> {
  const hepsi = (k: Kaliteler): bigint => k.serbest + k.sartli + k.karar_bekliyor + k.red, bilinen = { kabul: alinan.serbest, sartli: alinan.sartli, red: alinan.red };
  const duran = kaliteleri((await sorgular.besleyeninDuranlari(db, malzemeId, altIsler, -1)).map((x) => ({ kalite: x.kaliteDurumu, miktar: x.serbest })));
  if (hepsi(alinan) >= hepsi(duran)) {
    const yapilan = kaliteleri(await sorgular.altParcaninYerleri(db, { malzemeId, altIsler, ustIsler: aile }));
    if (hepsi(alinan) >= hepsi(yapilan)) return { karar: hepsiAlinaninKarari(alinan.karar_bekliyor, yapilan, bilinen), duran: yapilan };
  }
  return { karar: tasinmayaninKarari(alinan.karar_bekliyor, { ...duran, bekleyen: duran.karar_bekliyor }, bilinen), duran };
}
// İşlerin bir alt parçadan aldığı; karar bölünmenin bütün işlerinin aldığı üstünden okunur, işlere aldıkları sırayla düşer.
export async function altParcaGirdileri(db: Db, emirler: readonly number[], malzemeId: number, altIsler: readonly number[]): Promise<AltParcaGirdisi[]> {
  const aile = await alanIsler(db, emirler);
  const girdiler = yerlerine(await sorgular.altParcaAlinanlari(db, aile, malzemeId));
  const eksiden = (ne: KaliteDurumu): bigint => topla(girdiler, (g) => g.eksiden[ne]), lottan = (ne: KaliteDurumu): bigint => topla(girdiler, (g) => sifirdan(g.lottan[ne]));
  let tasinmayan: Kararli = YOK, tasinan: Pick<Kararli, 'kabul' | 'red'> = YOK;
  if (eksiden('karar_bekliyor') > 0n) {
    ({ karar: tasinmayan } = await eksideninKarari(db, malzemeId, altIsler, aile, { serbest: eksiden('serbest'), sartli: eksiden('sartli'), karar_bekliyor: eksiden('karar_bekliyor'), red: eksiden('red') }));
  }
  const is = lottan('karar_bekliyor') > 0n ? await altIsinKarari(db, malzemeId, altIsler) : null;
  if (is !== null) {
    // İşin kararından sonra kalitenin elle yeniden karara aldığı parça, işin sayım hesabında görünmez.
    const elle = (await sorgular.altParcaninElleBekletileni(db, { malzemeId, altIsler, ustIsler: aile, basliklar: ISIN_KARARLARI })).reduce((n, x) => sifirdan(n + binde(x.miktar)), 0n);
    is.bekleyen.enCok = enAzi(is.toplam, is.bekleyen.enCok + elle);
    const { duran, cikan } = await altIstekiler(db, malzemeId, altIsler, aile);
    tasinan = tasinaninKarari(lottan('karar_bekliyor'), is, duran, cikan, { kullanilabilir: lottan('serbest') + lottan('sartli'), bekleyen: 0n, red: lottan('red') });
  }
  const kalan = { tasinmayan: { ...tasinmayan }, tasinan: { ...tasinan, sartli: 0n } };
  const pay = (k: Kararli, bekleyen: bigint): Kararli => {
    const sonuc = { ...YOK };
    let acik = bekleyen;
    for (const ne of ['kabul', 'sartli', 'red'] as const) { const m = enAzi(acik, k[ne]); sonuc[ne] = m; k[ne] -= m; acik -= m; }
    return sonuc;
  };
  return girdiler.map(({ ilk, eksiden: e, lottan: l }) => {
    const a = pay(kalan.tasinmayan, e.karar_bekliyor), b = pay(kalan.tasinan, sifirdan(l.karar_bekliyor)), sonraSartli = a.sartli + b.sartli;
    return {
      emirId: ilk.emirId, malzemeId, isEmriId: ilk.isEmriId, hedefStatuId: ilk.hedefStatuId, red: e.red + sifirdan(l.red) + a.red + b.red, sonraSartli, sartli: e.sartli + sifirdan(l.sartli) + sonraSartli,
      bekleyen: e.karar_bekliyor + sifirdan(l.karar_bekliyor) - topla([a, b], (x) => x.kabul + x.sartli + x.red), hepsi: topla([e, l], (k) => k.serbest + k.sartli + k.karar_bekliyor + k.red),
    };
  }).filter((g) => emirler.includes(g.emirId) && g.hepsi > 0n);
}
const besleyenler = async (db: Db, emirler: readonly number[], malzemeler: readonly number[]): Promise<Map<number, number[]>> => {
  const sonuc = new Map<number, number[]>();
  for (const m of new Set(malzemeler)) { const l = await altIsleri(db, emirler, m); if (l.length > 0) sonuc.set(m, l); }
  return sonuc;
};
// sorgular.kusurluAlinanlar, alt parçanın bugünkü kararıyla.
export async function alinanKusurlular(db: Db, emirler: readonly number[]): Promise<sorgular.KusurluAlinan[]> {
  const alinanlar = await sorgular.kusurluAlinanlar(db, emirler), alt = await besleyenler(db, emirler, alinanlar.filter((x) => x.statuId === null && Number(x.bekleyen) > 0).map((x) => x.malzemeId));
  if (alt.size === 0) return alinanlar;
  const girdiler: AltParcaGirdisi[] = [];
  for (const [m, isler] of alt) girdiler.push(...await altParcaGirdileri(db, emirler, m, isler));
  const birlestir = (l: readonly AltParcaGirdisi[]): AltParcaGirdisi[] => l.reduce<AltParcaGirdisi[]>((t, g) => {
    const x = t.find((y) => y.malzemeId === g.malzemeId && y.isEmriId === g.isEmriId && y.hedefStatuId === g.hedefStatuId);
    if (x === undefined) t.push({ ...g });
    else for (const ne of ['red', 'bekleyen', 'sartli', 'sonraSartli', 'hepsi'] as const) x[ne] += g[ne];
    return t;
  }, []);
  return [
    ...alinanlar.filter((x) => x.statuId !== null || !alt.has(x.malzemeId)),
    ...birlestir(girdiler).filter((g) => g.bekleyen + g.sartli > 0n).map((g) => ({
      malzemeId: g.malzemeId, statuId: null, isEmriId: g.isEmriId, hedefStatuId: g.hedefStatuId, bekleyen: bindenMetin(g.bekleyen), sartli: bindenMetin(g.sartli), sonraSartli: bindenMetin(g.sonraSartli), hepsi: bindenMetin(g.hepsi),
    })),
  ];
}
// sorgular.eksidenKusurluAlinan, alt parçanın bugünkü kararıyla. Kırmızı alınmış ham madde burada yoktur: kalitesi alındığı lotla gelir.
export async function eksidenAlinanlar(db: Db, uretimEmriId: number): ReturnType<typeof sorgular.eksidenKusurluAlinan> {
  const sonuc: Awaited<ReturnType<typeof sorgular.eksidenKusurluAlinan>> = [];
  for (const x of await sorgular.eksidenKusurluAlinan(db, uretimEmriId)) {
    if (x.eksiden && Number(x.bekleyen) <= 0) { sonuc.push(x); continue; }
    const isler = await altIsleri(db, [uretimEmriId], x.malzemeId);
    const g = isler.length === 0 ? undefined : (await altParcaGirdileri(db, [uretimEmriId], x.malzemeId, isler)).find((y) => y.hedefStatuId === x.statuId);
    if (g !== undefined) sonuc.push({ ...x, red: bindenMetin(g.red), bekleyen: bindenMetin(g.bekleyen), sartli: bindenMetin(g.sartli), hepsi: bindenMetin(g.hepsi) });
    else if (x.eksiden) sonuc.push(x);
  }
  return sonuc;
}
