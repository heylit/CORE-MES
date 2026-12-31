// 5717: "red" denen hatalı parçanın, kendi hatalı lotuna ayrılmamış payı. Ayrılacak lotu olmayan (lotsuz ya da tedarikçi lotlu) malzemede parça işin
// satırında serbest durur; reddedilince oradan kırmızıya alınır.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import type { Db } from '#cekirdek/db.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { reddedilenHatalilar } from '../../uretim-emirleri/disari.ts';
import { kaydinBekleyenleri } from './ayrilan-birak.ts';
import { ayrilanReddiAciklamasi } from '../red-paylari-kurallar.ts';
import { ayrilanRedBulunamadi, ayrilanRedLotuBelirsiz, binde, bindenMetin, girdiSec, istasyondanBeklenen, raftaKalanRedler, satirBasinaTek } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { dusumAdaylari, eksikseKilitliSec, gorunenMiktar, kilitliPayYeter, type SecilenGirdi } from './girdi-secimi.ts';
import { adimdakiParcaPayi, payiLotaTasi } from './hatali-pay.ts';
import { reworktekiParcaPayi } from './hurda-yansimasi.ts';
import { kaliteDegistir } from './hareket.ts';
import { korumali, siraliKilitle } from './ortak.ts';
import { aileSiniri } from './rezerv-emri.ts';
import { acikRezerveler, rezerveDegistir, stokHakki } from './rezerve.ts';
import { ustPayiniGecir } from './emir-kapanisi.ts';
import { ayrilaninLotReddi } from './lot-reddi.ts';
import { elleVerilenleriOku } from './uretim-hazirligi.ts';
import { kilitliYeter, sayimKarti, type UretimYazimi } from './yazim-tipleri.ts';

// sahipEmirId: parçanın ayrılanının durduğu iş; verilmezse hedef iş.
export interface AyrilanRedIstegi { sahipEmirId?: number; kisiId: number; hataliKaydiId: number; uretimEmriId: number; hedefEmirId: number; isEmriId: number; istasyonId: number; adet: number; kaynakLotId?: number | null; ilkKayitId?: number }

interface AcikPay { malzemeId: number; statuId: number | null; konumId: number; istenen: bigint }
type PayOkuyucu = (g: AyrilanRedIstegi) => Promise<AcikPay[]>;
// Kaydın, serbestten çıkması gereken ama çıkmamış payı. Elle verilen ham madde stoktan zaten çıkmıştır. Aynı adımın aynı adetli kayıtlarının payı bir kez okunur.
async function acikPayOkuyucu(db: Db, konumId: number | null, kayitlar: readonly AyrilanRedIstegi[], yalniz?: number): Promise<PayOkuyucu> {
  if (konumId === null || kayitlar.length === 0) return () => Promise.resolve([]);
  const elle = await elleVerilenleriOku(db, [...new Set(kayitlar.flatMap((g) => [g.uretimEmriId, sahibi(g)]))]);
  const verilen = (emirId: number, malzemeId: number, statuId: number | null) => (statuId === null ? elle.girdi(emirId, malzemeId) : elle.tasinan(emirId, malzemeId, statuId));
  const hepsi = yalniz === undefined ? null : await sorgular.ayrilanReddiCikanlari(db, kayitlar.map((g) => g.hataliKaydiId), [yalniz]);
  const paylar = new Map<string, Awaited<ReturnType<typeof reworktekiParcaPayi>>>();
  return async (g) => {
    const anahtar = `${String(g.isEmriId)}:${String(g.adet)}`;
    if (!paylar.has(anahtar)) paylar.set(anahtar, await adimdakiParcaPayi(db, g.uretimEmriId, g.isEmriId, g.adet) ?? await reworktekiParcaPayi(db, g.uretimEmriId, g.isEmriId, g.adet));
    const pay = (paylar.get(anahtar) ?? []).filter((p) => yalniz === undefined || p.malzemeId === yalniz);
    const cikanlar = hepsi?.filter((c) => c.kayitId === g.hataliKaydiId) ?? await sorgular.ayrilanReddiCikanlari(db, [g.hataliKaydiId], [...new Set(pay.map((p) => p.malzemeId))]);
    const acik = pay.flatMap(({ malzemeId, statuId, miktar }) => {
      const bu = cikanlar.find((c) => c.malzemeId === malzemeId && c.statuId === statuId);
      // Kola ayrılan parçanın elle verilen payı kola geçmiştir; kol kapanınca ana işe döner.
      const kolda = verilen(sahibi(g), malzemeId, statuId);
      const v = (kolda?.elle ?? 0n) > 0n || (kolda?.aile?.elleGecen ?? 0n) > 0n ? kolda : verilen(g.uretimEmriId, malzemeId, statuId);
      const istenen = bu?.ayrildi === true ? 0n : istasyondanBeklenen(miktar, v) - binde(bu?.kirmizi ?? '0');
      return istenen > 0n ? [{ malzemeId, statuId, konumId, istenen }] : [];
    });
    // Ayrılmadan önce lotuyla reddedilmiş pay zaten kırmızıdır; serbestten alınsaydı lotun kabul edilen parçası da kırmızı olurdu.
    const lotla = acik.length === 0 ? null : await ayrilaninLotReddi(db, { ...g, konumId, kayitId: g.hataliKaydiId });
    if (lotla === null) return acik;
    return acik.flatMap((p) => {
      const n = lotla.yerler.findIndex((y) => y.malzemeId === p.malzemeId && (y.statuler === null || y.statuler.includes(p.statuId))), istenen = p.istenen - (lotla.red[n] ?? 0n);
      return istenen > 0n ? [{ ...p, istenen }] : [];
    });
  };
}

// Dönen: stokta bulunamayan pay varsa söylenecek cümle.
export async function ayrilaniReddet(db: Db, g: AyrilanRedIstegi): Promise<string | null> {
  const bulunamayan: string[] = [];
  await bekleyeniReddet(db, g);
  const konumId = await sorgular.istasyonKonumu(db, g.istasyonId);
  if (konumId !== null) await lotlaKizaraniBirak(db, g, konumId);
  const oku = await acikPayOkuyucu(db, konumId, [g]);
  for (const p of await oku(g)) {
    const { karsilanan, numarali } = await payiKirmiziyaAl(db, g, p), eksik = p.istenen - karsilanan;
    if (eksik > 0n) bulunamayan.push(ayrilanRedBulunamadi(bindenMetin(eksik), await malzemeOzeti(db, p.malzemeId)));
    if (numarali > 0n) bulunamayan.push(ayrilanRedLotuBelirsiz(bindenMetin(numarali), await malzemeOzeti(db, p.malzemeId)));
  }
  return bulunamayan.length === 0 ? null : bulunamayan.join(' ');
}

// Lotuyla kızarmış pay da reddedilince işin ayrılanından çıkar (135); kalsaydı kısım kısım kararda kardeşinin hakkını tutardı.
async function lotlaKizaraniBirak(db: Db, g: AyrilanRedIstegi, konumId: number): Promise<void> {
  const lotla = await ayrilaninLotReddi(db, { ...g, konumId, kayitId: g.hataliKaydiId });
  for (const [n, y] of (lotla?.yerler ?? []).entries()) {
    // Dallı adımın girdisi birkaç hâlde olabilir; pay hepsinden bir kez düşer.
    let kalan = lotla!.red[n]!;
    for (const statuId of (y.statuler ?? []).filter((x) => x !== null)) {
      const ayrili = (await acikRezerveler(db, y.malzemeId, statuId)).get(sahibi(g)) ?? 0n, dusen = kalan < ayrili ? kalan : ayrili;
      if (dusen <= 0n) continue;
      kalan -= dusen;
      await rezerveDegistir(db, { malzemeId: y.malzemeId, statuId, uretimEmriId: sahibi(g), fark: -dusen });
    }
  }
}

// Karar anında bulunamayan pay, işe malzeme gelince kırmızıya alınır. Gelenden önce, emirler kilitliyken sorulur: istasyonda açık paya yeten serbest
// varsa kayıt bu kuraldan önce reddedilmiştir, parçası serbest durur ve geriye dönük çevrilmez.
export type GelenReddi = { istek: AyrilanRedIstegi; pay: AcikPay }[];
async function konumdakiKayitlar<T extends { istasyonId: number | null }>(db: Db, kayitlar: readonly T[], konumId: number): Promise<(T & { istasyonId: number })[]> {
  const konumlar = new Map<number, number | null>();
  for (const { istasyonId } of kayitlar) if (istasyonId !== null && !konumlar.has(istasyonId)) konumlar.set(istasyonId, await sorgular.istasyonKonumu(db, istasyonId));
  return kayitlar.filter((k): k is T & { istasyonId: number } => k.istasyonId !== null && konumlar.get(k.istasyonId) === konumId);
}
export async function gelenReddiHazirla(db: Db, kisiId: number, emirler: readonly number[], t: { malzemeId: number; statuId: number | null; hedefKonumId: number }): Promise<GelenReddi> {
  const kayitlar = await reddedilenHatalilar(db, emirler);
  if (kayitlar.length === 0) return [];
  const buradakiler = await konumdakiKayitlar(db, kayitlar, t.hedefKonumId);
  // Kendi lotuna ayrılmış kaydın payı serbestte değildir: adım payı okunmadan elenir.
  const ayrilmis = new Set((await sorgular.ayrilanReddiCikanlari(db, buradakiler.map((k) => k.kayitId), [t.malzemeId])).filter((c) => c.ayrildi && c.statuId === t.statuId).map((c) => c.kayitId));
  const istekler = buradakiler.filter((k) => !ayrilmis.has(k.kayitId)).map(({ kayitId, zaman, istasyonId, ...k }) => ({ zaman, istek: { ...k, kisiId, hataliKaydiId: kayitId, istasyonId } }));
  const oku = await acikPayOkuyucu(db, t.hedefKonumId, istekler.map((x) => x.istek), t.malzemeId);
  const acik: { istek: AyrilanRedIstegi; pay: AcikPay; zaman: string }[] = [];
  for (const { istek, zaman } of istekler) for (const pay of await oku(istek)) if (pay.statuId === t.statuId) acik.push({ istek, pay, zaman });
  if (acik.length === 0) return [];
  const cikanlar = await sorgular.elleCikanlar(db, [{ konumId: t.hedefKonumId, malzemeId: t.malzemeId, baslangic: acik[0]!.zaman }]);
  const kalan = raftaKalanRedler(
    acik.map(({ istek, pay, zaman }) => ({ kayitId: istek.hataliKaydiId, miktar: pay.istenen, zaman, emirler: [istek.uretimEmriId, istek.hedefEmirId] })),
    cikanlar.filter((c) => c.statuId === t.statuId).map((c) => ({ ...c, miktar: binde(c.miktar) })));
  const toplam = [...kalan.values()].reduce((x, m) => x + m, 0n);
  if (toplam <= 0n) return [];
  const duran = (await satirlariSec(db, await kararYazimi(db, acik[0]!.istek, { ...acik[0]!.pay, istenen: toplam }), { ...acik[0]!.pay, istenen: toplam }, false)).reduce((x, a) => x + a.miktar, 0n);
  let eksik = toplam - duran;
  return acik.flatMap(({ istek, pay }) => {
    const bunun = kalan.get(istek.hataliKaydiId) ?? 0n, istenen = bunun < eksik ? bunun : eksik;
    eksik -= istenen;
    return istenen > 0n ? [{ istek, pay: { ...pay, istenen } }] : [];
  });
}
export async function gelenReddiniYaz(db: Db, hazir: GelenReddi): Promise<void> {
  for (const { istek, pay } of hazir) await payiKirmiziyaAl(db, istek, pay);
}

const sahibi = (g: AyrilanRedIstegi): number => g.sahipEmirId ?? g.hedefEmirId;
const kararYazimi = async (db: Db, g: AyrilanRedIstegi, p: AcikPay): Promise<UretimYazimi> => ({
  uretimEmriId: sahibi(g), kisiId: g.kisiId, konumId: p.konumId, malzemeId: p.malzemeId, aciklama: ayrilanReddiAciklamasi(g.hataliKaydiId), isEmriId: g.isEmriId,
  parcaninAdimi: { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId }, kart: await sayimKarti(db, sahibi(g), g.kaynakLotId ?? null, true),
});
// Hurdanın düşeceği satırlar (işin kendi payı, sonra ayrılmamış kalan), yalnız serbest olan.
async function satirlariSec(db: Db, y: UretimYazimi, { malzemeId, statuId, istenen }: AcikPay, kilitli: boolean): Promise<SecilenGirdi[]> {
  const sec = async (): Promise<SecilenGirdi[]> => {
    const h = await stokHakki(db, malzemeId, statuId, y.uretimEmriId, istenen);
    const adaylar = (await dusumAdaylari(db, y, malzemeId, statuId, statuId !== null, { tekIs: h.toplam < istenen, musteri: h.musteri })).filter((a) => a.kaliteDurumu === 'serbest');
    return satirBasinaTek(girdiSec(adaylar, istenen, h.toplam, statuId === null ? null : await aileSiniri(db, malzemeId, statuId, y.uretimEmriId), h.bizden));
  };
  return kilitli ? eksikseKilitliSec(db, y, malzemeId, statuId, istenen, sec) : sec();
}
// karsilanan: stokta bulunan; numarali: bunun üretim lotunun numarasında durduğu için kırmızıya alınmayanı.
// Bir lot numarası tek malzemenindir: kaydın lotu parçanın öteki malzemesini tutuyorsa pay oraya taşınmaz.
async function kaydinLotu(db: Db, g: AyrilanRedIstegi, malzemeId: number): Promise<number | null> {
  const lotId = await sorgular.karantinaLotuBul(db, g.hataliKaydiId), lottaki = lotId === null ? [] : await sorgular.lotPartileri(db, lotId);
  return lottaki.length === 0 || lottaki.some((x) => x.malzemeId === malzemeId) ? lotId : null;
}
interface RedSatiri { malzemeId: number; statuId: number | null; konumId: number; partiId: number | null; miktar: bigint; kalite: KaliteDurumu }
async function kirmiziyaYaz(db: Db, g: AyrilanRedIstegi, hataliLotId: number | null, a: RedSatiri): Promise<void> {
  const aciklama = ayrilanReddiAciklamasi(g.hataliKaydiId), { malzemeId, statuId } = a;
  if (a.partiId !== null && hataliLotId !== null) {
    const lot = (await sorgular.refakatPartisiBul(db, hataliLotId))!;
    await payiLotaTasi(db, g.kisiId, { id: lot.id, lotNo: lot.uretimLotNo!, uretimEmriId: lot.uretimEmriId }, [{ ...a, partiId: a.partiId }], { hedefKalite: 'red', payKendi: sahibi(g), aciklama });
  } else {
    await kaliteDegistir(db, g.kisiId, { malzemeId, konumId: a.konumId, partiId: a.partiId, statuId, kaynak: a.kalite, hedef: 'red', miktar: a.miktar, uretimEmriId: sahibi(g), aciklama, payKendi: sahibi(g) });
  }
  // Reddedilen parça işin ayrılanında kalmaz (135): kol kapanınca ayrılanı ana işe döner, ana iş onu sağlam parçası sanırdı.
  if (statuId !== null) await rezerveDegistir(db, { malzemeId, statuId, uretimEmriId: sahibi(g), fark: -a.miktar });
}
// Ölçümle ayrılan, kararını kaydının adıyla bekler (5642): reddedilen odur. Serbesti kırmızıya alınsaydı bekleyen durur, sağlam parça kırmızı olurdu.
async function bekleyeniReddet(db: Db, g: AyrilanRedIstegi): Promise<void> {
  const bekleyenler = await kaydinBekleyenleri(db, { ...g, kayitId: g.ilkKayitId ?? g.hataliKaydiId });
  if (bekleyenler.length === 0) return;
  await korumali(async () => {
    for (const b of bekleyenler) {
      if (b.statuId !== null) await ustPayiniGecir(db, { uretimEmriId: sahibi(g), isEmriId: g.isEmriId, kisiId: g.kisiId, ayrildigiEmirId: g.uretimEmriId }, [{ malzemeId: b.malzemeId, statuId: b.statuId, miktar: b.miktar }]);
      await siraliKilitle(db, { malzemeId: b.malzemeId, konumId: b.konumId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: 'karar_bekliyor' });
      await kirmiziyaYaz(db, g, await kaydinLotu(db, g, b.malzemeId), { ...b, kalite: 'karar_bekliyor' });
    }
  });
}
async function payiKirmiziyaAl(db: Db, g: AyrilanRedIstegi, p: AcikPay): Promise<{ karsilanan: bigint; numarali: bigint }> {
  const { malzemeId, statuId, istenen } = p;
  const y = await kararYazimi(db, g, p), hataliLotId = await kaydinLotu(db, g, malzemeId);
  let karsilanan = 0n, numarali = 0n;
  await korumali(async () => {
    if (statuId !== null) await ustPayiniGecir(db, { uretimEmriId: sahibi(g), isEmriId: g.isEmriId, kisiId: g.kisiId, ayrildigiEmirId: g.uretimEmriId }, [{ malzemeId, statuId, miktar: istenen }]);
    const secilen = await satirlariSec(db, y, p, true);
    await siraliKilitle(db, ...secilen.map((a) => ({ malzemeId, konumId: a.konumId, partiId: a.partiId, statuId, kaliteDurumu: a.kaliteDurumu })));
    for (const a of secilen) {
      karsilanan += a.miktar;
      // Kendi lotu olmayan kaydın parçası numaralı lotlardan hangisinde, bilinmez: hiçbirinin sağlamı kırmızı yapılmaz, karar verene söylenir.
      if (a.partiEmriId !== null && hataliLotId === null) { numarali += a.miktar; continue; }
      await kilitliYeter(db, { malzemeId, konumId: a.konumId, partiId: a.partiId, statuId, kaliteDurumu: a.kaliteDurumu }, gorunenMiktar(a));
      await kilitliPayYeter(db, y, malzemeId, statuId, a);
      await kirmiziyaYaz(db, g, hataliLotId, { malzemeId, statuId, konumId: a.konumId, partiId: a.partiId, miktar: a.miktar, kalite: a.kaliteDurumu });
    }
  });
  return { karsilanan, numarali };
}
