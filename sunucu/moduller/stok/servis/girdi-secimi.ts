// Düşülecek girdiyi seçme, örtülü pay, eksik kalan girdi.
import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import {
  adimliEmirAyrintisi,
  emirlerinBirlesmisKollari,
  emrinBirlesmisKollari,
  malzemeYokGec,
  uretimEmriOzeti,
  parcayiBirakanEmirler,
} from '../../uretim-emirleri/disari.ts';
import { type AileHakki, binde, bindenMetin, eksikGirdiEngeli, girdiSec, satirBasinaTek } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { uretimGirdiKaynaklari } from './girdi-kaynaklari.ts';
import { emirAilesi } from './kol-emri.ts';
import { ortuluParcalar } from './lotsuz-eksi.ts';
import { eksiYerleriniKilitle } from './eksi-kapat.ts';
import { bakiyeDegistir, hareket, siraliKilitle } from './ortak.ts';
import { kullanilabilirMi, kullanilabilirOnce } from '../alis-sirasi-kurallar.ts';
import { buradakiArtanNotu } from './artan-kapisi.ts';
import { aileSiniri, emrinDuranEksisi, emrinSatirPayi, emrinStatuPayi } from './rezerv-emri.ts';
import { hesapKapsaminda } from './adim-okumasi.ts';
import type { ParcaHali } from './isin-payi.ts';
import { adimGirdiPayi, adimStatusu } from './adim-plani.ts';
import { type MirasKabulu, adimHedefi, adimSayilanlari, kabulYok, kararlarinEksisi } from './miras.ts';
import { musteriyeGore } from './parti-sahibi.ts';
import { emrinHakki, rezerveDegistir, stokHakki } from './rezerve.ts';
import {
  EK_KONUM_YOK,
  type GirdiKaynagi,
  alisSirasiyla,
  emreDusenKaynaklar,
  emrinMi,
  hamBolunur,
  konumAdaylari,
  parcaninEmirleri,
  payaBolunur,
  redBolunur,
  tasinanEkKonumlari,
} from './uretim-hazirligi.ts';
import { type DonenParca, STOK_AZALDI, type UretimYazimi, kartOnce, soylenenPartiler } from './yazim-tipleri.ts';

export async function uretimKaynaklariSec(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, istenen: bigint, tasinan = false, mirastan: MirasKabulu = kabulYok, varis: readonly ParcaHali[] = []): Promise<SecilenGirdi[]> {
  const donenler = y.donenler?.filter((x) => x.malzemeId === malzemeId && x.statuId === statuId) ?? [];
  const secilen = await eksikseKilitliSec(db, y, malzemeId, statuId, istenen, async () => {
    const h = await stokHakki(db, malzemeId, statuId, y.uretimEmriId, istenen);
    // Kararı verilen parça bu işindir; lotun öteki partilere ayrılmış kadarı onun hakkını düşürmez.
    const kararin = y.parcaninAdimi === undefined ? 0n : donenler.reduce((t, x) => t + x.miktar, 0n), hak = enCok(kararin, h.toplam);
    const aileninki = async (): Promise<AileHakki | null> => {
      if (statuId === null) return null;
      const s = await aileSiniri(db, malzemeId, statuId, y.uretimEmriId);
      if (kararin === 0n) return donenlerinHakki(db, y, malzemeId, statuId, s, donenler);
      return s === null ? null : { ...s, serbest: enCok(s.serbest, kararin), toplam: enCok(s.toplam, kararin) };
    };
    return ortuluyleTamamla(db, y, malzemeId, statuId, istenen, async () => {
      const gorulen = await dusumAdaylari(db, y, malzemeId, statuId, tasinan, { tekIs: hak < istenen, musteri: h.musteri });
      // Kararı verilen parçanın satırı öteki partilere ayrılmış kadar eksik görünürse satırın tamamı yeniden okunur.
      const adaylar = kararin === 0n ? gorulen : gorulen.filter((a) => a.konumId !== y.konumId || binde(a.serbest) >= donenler.filter((x) => donenMi(x, a)).reduce((t, x) => t + x.miktar, 0n));
      const donenden = donenler.length === 0 ? adaylar : donenAdaylar([...await lotsuzDonenler(db, y, malzemeId, statuId, adaylar, donenler), ...await usttenDonenler(db, y, malzemeId, statuId, adaylar, donenler, h.musteri)], y.konumId, donenler);
      return satirBasinaTek(girdiSec(donenler.length === 0 ? await yoldakiniBekle(db, y, malzemeId, statuId, istenen, donenden) : donenden, istenen, hak, await aileninki(), enCok(kararin, h.bizden)));
    }, mirastan, donenler);
  }, varis);
  // İki dalın parçası aynı kart ve hâldeyse ikinci dalın sarfı kalanı alır.
  for (const a of secilen) donenlerdenDus(donenler, a, a.miktar);
  return secilen;
}
const enCok = (a: bigint, b: bigint): bigint => (a > b ? a : b);
// 5771: işin sağlam parçası istasyona yoldaysa teslim alınmadan sayılan odur: önceki istasyonda duran kırmızı ya da bekleyen parça onun yerine alınmaz,
// sayım eksi bırakılır ve teslimle kapanır. Alınsaydı sağlam ürün kırmızı olur, uygunsuz parça serbest kalırdı.
export async function yoldakiniBekle(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, istenen: bigint, adaylar: readonly DusumAdayi[]): Promise<readonly DusumAdayi[]> {
  const geride = (a: DusumAdayi): boolean => a.konumId !== y.konumId && !kullanilabilirMi(a.kaliteDurumu);
  if (statuId === null || !adaylar.some(geride)) return adaylar;
  const { yolda, eksi } = await sorgular.yoldakiKullanilabilir(db, { malzemeId, statuId, konumId: y.konumId, emirler: [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)] });
  const gelecek = binde(yolda) - binde(eksi);
  if (gelecek <= 0n) return adaylar;
  let kalan = istenen - gelecek - adaylar.reduce((t, a) => (geride(a) ? t : t + binde(a.serbest)), 0n);
  return adaylar.flatMap((a) => {
    if (!geride(a)) return [a];
    const miktar = binde(a.serbest) < kalan ? binde(a.serbest) : kalan;
    if (miktar <= 0n) return [];
    kalan -= miktar;
    return [{ ...a, serbest: bindenMetin(miktar) }];
  });
}
const donenMi = (x: { partiId: number | null; kaliteDurumu: KaliteDurumu }, a: { partiId: number | null; kaliteDurumu: KaliteDurumu }): boolean => x.partiId === a.partiId && x.kaliteDurumu === a.kaliteDurumu;
function donenlerdenDus(donenler: readonly DonenParca[], a: { partiId: number | null; kaliteDurumu: KaliteDurumu }, miktar: bigint): void {
  let kalan = miktar;
  for (const x of donenler.filter((d) => donenMi(d, a))) {
    const dusen = x.miktar < kalan ? x.miktar : kalan;
    x.miktar -= dusen;
    kalan -= dusen;
  }
}
// 5514: bölünen işin parçası ana işin lotunda gidip gelir. Sayım başka işin lotunu düşmez; dönende payı firmadan çıkarken bulunmuştur, lotun üst
// işlerden birinin olması yeter. Kararı verilen parçanın lotu satın alma lotu da olabilir (5597).
async function usttenDonenler(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, adaylar: readonly DusumAdayi[], donenler: readonly DonenParca[], musteri: number | null | undefined): Promise<DusumAdayi[]> {
  const gorunmeyen = donenler.flatMap((x) => (x.partiId === null || adaylar.some((a) => a.konumId === y.konumId && donenMi(x, a)) ? [] : [x.partiId]));
  if (gorunmeyen.length === 0) return [];
  const ustler = (await emirAilesi(db, [y.uretimEmriId])).ustleri(y.uretimEmriId);
  const l = (await sorgular.kartPartiKaynaklari(db, malzemeId, statuId, y.konumId, gorunmeyen)).filter((k) => (k.partiEmriId === null ? y.parcaninAdimi !== undefined : ustler.includes(k.partiEmriId)) && !adaylar.some((a) => a.konumId === k.konumId && donenMi(k, a)));
  if (musteri === undefined) return l;
  // Kararı verilen parça zaten bu iştedir: lotu bugün başka müşterinin görünse de düşmez.
  const goruldu = await musteriyeGore(db, l.map((satir) => ({ satir, partiId: satir.partiId, kendi: y.parcaninAdimi !== undefined })), musteri);
  return goruldu.map(({ satir, musterinin }) => (musterinin === undefined ? satir : { ...satir, musterinin }));
}
// 5626: partinin istasyondaki sayılmamış eksisi, firmadan dönen kendi parçasının işlenmesini durdurmaz ve o parçayı kardeşinin saydırmaz: payı
// firmadan çıkarken bulunmuştur. Eksi, önceki operasyonun sayımıyla kapanır.
async function lotsuzDonenler(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, adaylar: readonly DusumAdayi[], donenler: readonly DonenParca[]): Promise<readonly DusumAdayi[]> {
  const lotsuz = (a: { partiId: number | null; kaliteDurumu: KaliteDurumu }): boolean => a.partiId === null && a.kaliteDurumu === 'serbest';
  const donen = donenler.filter(lotsuz).reduce((t, x) => t + x.miktar, 0n);
  const satiri = (a: DusumAdayi): boolean => a.konumId === y.konumId && lotsuz(a);
  if (statuId === null || adaylar.filter(satiri).reduce((t, a) => t + binde(a.serbest), 0n) >= donen) return adaylar;
  if ((await emirAilesi(db, [y.uretimEmriId])).uyeler.length < 2) return adaylar;
  const satir = (await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, y.konumId, y.uretimEmriId, false, false, [])).find(satiri);
  return satir === undefined ? adaylar : [...adaylar.filter((a) => !satiri(a)), { ...satir, kendi: true }];
}
// Adedinden fazla gönderdiği kardeşinin artanıdır: dönünce de partinin sayılmaz. Lot akışında partinin payı kendi lotundadır, lotsuz dönen onayla
// gönderdiği fazladır ve onundur (5665); kardeşin lotsuz parçasından çıktıysa kardeşin satırında o kadar eksi kalır.
async function donenlerinHakki(db: Db, y: UretimYazimi, malzemeId: number, statuId: number, aile: Awaited<ReturnType<typeof aileSiniri>>, donenler: readonly DonenParca[]): Promise<Awaited<ReturnType<typeof aileSiniri>>> {
  const gelen = donenler.reduce((t, x) => (x.kaliteDurumu === 'serbest' ? t + x.miktar : t), 0n);
  if (aile === null || gelen <= aile.serbest) return aile;
  const lotlu = await sorgular.emirLotAkisinda(db, y.uretimEmriId) ? donenler.reduce((t, x) => (x.partiId !== null && x.kaliteDurumu === 'serbest' ? t + x.miktar : t), 0n) : gelen;
  const fazla = await paydanFazlasi(db, y.uretimEmriId, malzemeId, statuId, { miktar: gelen, oncekiAdet: y.oncekiDonen ?? 0 });
  const donen = gelen - (fazla < lotlu ? fazla : lotlu);
  return donen <= aile.serbest ? aile : { ...aile, serbest: donen, toplam: aile.toplam + donen - aile.serbest };
}
// Dönüş yerindeki satırlardan yalnız dönenin satırı, döneni kadar; işin payı ve sırası değişmez.
function donenAdaylar(adaylar: readonly DusumAdayi[], konumId: number, donenler: readonly DonenParca[]): DusumAdayi[] {
  const kalan = donenler.map((x) => ({ ...x }));
  return adaylar.filter((a) => a.konumId === konumId).flatMap((a) => {
    const donen = kalan.filter((x) => donenMi(x, a)).reduce((t, x) => t + x.miktar, 0n);
    const serbest = binde(a.serbest) < donen ? binde(a.serbest) : donen;
    if (serbest <= 0n) return [];
    donenlerdenDus(kalan, a, serbest);
    return [{ ...a, serbest: bindenMetin(serbest) }];
  });
}
// 5059: paylar birkaç okumadan bulunur; aynı satırdan sayan başka iş araya girerse eksik görünen pay gerçekte durur ve haksız eksi yazılırdı.
// Eksik kalan seçim, istasyonun satırları kilitlenip yeniden yapılır. Yer kilidi bakiyeden önce alınır (eksinin kapanışıyla aynı sıra).
// varis: önceki adımın parçasının varacağı hâl. Onun eksiği başka yerde duran ya da lotsuz satırdan da tamamlanır; parçanın iki hâldeki bütün satırları,
// kararın tuttuğu gibi tek kimlik sırasıyla baştan kilitlenir (5487).
export async function eksikseKilitliSec(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, istenen: bigint, sec: () => Promise<SecilenGirdi[]>, varis: readonly ParcaHali[] = []): Promise<SecilenGirdi[]> {
  const secilen = await sec();
  if (secilen.reduce((t, a) => t + a.miktar, 0n) >= istenen) return secilen;
  const satirlar = (await uretimGirdiKaynaklari(db, malzemeId, statuId, y.konumId, y.uretimEmriId, false, false, [])).filter((x) => x.konumId === y.konumId);
  if (satirlar.length === 0 && varis.length === 0) return secilen;
  await eksiYerleriniKilitle(db, malzemeId, [{ konumId: y.konumId, statuId }]);
  if (varis.length > 0) await sorgular.parcaSatirlariniKilitle(db, [{ malzemeId, statuId }, ...varis], null);
  else await siraliKilitle(db, ...satirlar.map((x) => ({ malzemeId, konumId: x.konumId, partiId: x.partiId, statuId, kaliteDurumu: x.kaliteDurumu })));
  return sec();
}
async function gorunmeyenPay(db: Db, y: UretimYazimi, yer: { malzemeId: number; konumId: number; statuId: number | null }, emirler: readonly number[], gorunen: bigint, eksik: bigint, mirastan: MirasKabulu = kabulYok): Promise<bigint> {
  const ortulu = (await ortuluParcalar(db, [yer.malzemeId]))(yer, emirler, gorunen);
  if (ortulu >= eksik) return eksik;
  const kalan = eksik - ortulu - await mirastan();
  if (kalan <= 0n) return ortulu;
  return ortulu + await hesapKapsaminda(db, async () => {
    const karardan = await kararinOrttugu(db, y, yer, kalan, gorunen + ortulu);
    return karardan + (karardan >= kalan ? 0n : await fazlaninOrttugu(db, y, yer, kalan - karardan, gorunen + ortulu + karardan));
  });
}
// 5739: kardeşin ayırdığı parçanın kararı, önceki operasyonu sayılmadan verilince eksi bırakır; kardeş sayınca kapanır. O arada işin kendi parçası
// satırda eksik görünür: işin (ayırdıklarıyla) bıraktığı, o eksinin örttüğü kadar alınır.
async function kararinOrttugu(db: Db, y: UretimYazimi, yer: { malzemeId: number; konumId: number; statuId: number | null }, eksik: bigint, alinan: bigint): Promise<bigint> {
  if (yer.statuId === null || y.parcaninAdimi !== undefined) return 0n;
  const eksiler = await kararlarinEksisi(db, y.uretimEmriId, yer.malzemeId, yer.statuId);
  if (eksiler.oteki <= 0n) return 0n;
  const { uyeler } = await emirAilesi(db, [y.uretimEmriId]), kendi = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId), ...eksiler.kendiKollari];
  let duran = 0n, isin = 0n;
  for (const n of await sorgular.satirdakiOtekiNetler(db, { ...yer, partiId: null, statuId: yer.statuId, emirler: [] })) {
    if (uyeler.includes(n.uretimEmriId)) duran += binde(n.net);
    if (kendi.includes(n.uretimEmriId)) isin += binde(n.net);
  }
  const acilan = [duran + eksiler.oteki, isin].reduce((a, b) => (b < a ? b : a)) - alinan;
  return acilan <= 0n ? 0n : [acilan, eksiler.oteki, eksik].reduce((a, b) => (b < a ? b : a));
}
async function fazlaninOrttugu(db: Db, y: UretimYazimi, yer: { malzemeId: number; konumId: number; statuId: number | null }, eksik: bigint, alinan: bigint): Promise<bigint> {
  const { malzemeId, konumId, statuId } = yer;
  if (statuId === null) return 0n;
  const { uyeler } = await emirAilesi(db, [y.uretimEmriId]);
  if (uyeler.length < 2 || await paydanFazlasi(db, y.uretimEmriId, malzemeId, statuId, { miktar: 0n }) > 0n) return 0n;
  // Katılmış kolun sayısı ve adedi katıldığı işindir.
  const katilanlar = new Set([...(await emirlerinBirlesmisKollari(db, uyeler)).values()].flat());
  let fazla = 0n;
  for (const e of uyeler) if (e !== y.uretimEmriId && !katilanlar.has(e)) fazla += await paydanFazlasi(db, e, malzemeId, statuId);
  if (fazla === 0n) return 0n;
  const duran = (await sorgular.satirdakiOtekiNetler(db, { malzemeId, konumId, partiId: null, statuId, emirler: [] })).reduce((t, n) => (uyeler.includes(n.uretimEmriId) ? t + binde(n.net) : t), 0n);
  const acilan = duran + fazla - alinan;
  return acilan <= 0n ? 0n : [acilan, fazla, eksik].reduce((a, b) => (b < a ? b : a));
}
// Emrin o hâlden çeken adımında adedinden (dalda parça adedi) fazla saydığının girdisi; onaylı eksi yazdığını aşmaz: elle verilenden karşılanan ya
// da düşülmeyen fazla stokta bir şey örtmez. sayimda: süren sayımın kendisi, düşümü henüz yazılmamıştır; miktar sayılmışa eklenir. oncekiAdet: fason dönüşünde
// sayılanın yerine geçen, önceki dönüşlerin adedi.
async function paydanFazlasi(db: Db, uretimEmriId: number, malzemeId: number, statuId: number, sayimda: { miktar: bigint; oncekiAdet?: number } | null = null): Promise<bigint> {
  const emir = await adimliEmirAyrintisi(db, uretimEmriId);
  const birim = [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)];
  for (const adim of emir.isEmirleri) {
    const payi = async (adet: number): Promise<bigint> => (await adimGirdiPayi(db, uretimEmriId, adim.id, adet) ?? []).filter((x) => x.malzemeId === malzemeId && x.statuId === statuId).reduce((t, x) => (x.miktar > t ? x.miktar : t), 0n);
    const pay = await payi(Number(await adimHedefi(db, uretimEmriId, adim.opNo)) / 1000);
    if (pay === 0n) continue;
    const sayilan = [...(await adimSayilanlari(db, birim, adim.opNo)).values()].reduce((t, s) => t + s.saglam + s.hurda, 0n);
    const fazla = await payi(sayimda?.oncekiAdet ?? Number(sayilan / 1000n)) - pay;
    if (sayimda !== null) return fazla + sayimda.miktar > 0n ? fazla + sayimda.miktar : 0n;
    if (fazla <= 0n) return 0n;
    const malzemeNo = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
    const hedefStatuId = malzemeNo === null || adimStatusu === null ? null : await adimStatusu(db, { malzemeNo, opNo: adim.opNo, uretimEmriId });
    let eksi = (await sorgular.emirlerinAcikEksileri(db, { emirler: birim, malzemeId, statuId, teslimId: null })).reduce((t, x) => (x.cikis === null ? t : t + binde(x.miktar)), 0n);
    if (hedefStatuId !== null && hedefStatuId !== statuId) for (const e of birim) eksi += binde(await sorgular.emrinEksiCevirmesi(db, { uretimEmriId: e, malzemeId, konumId: null, kaynakStatuId: statuId, hedefStatuId }));
    return fazla < eksi ? fazla : eksi;
  }
  return 0n;
}
export async function ortuluyleTamamla(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, istenen: bigint, sec: () => Promise<SecilenGirdi[]>, mirastan: MirasKabulu, donenler: readonly DonenParca[] = []): Promise<SecilenGirdi[]> {
  const yer = { malzemeId, konumId: y.konumId, statuId };
  const satiri = (a: SecilenGirdi): boolean => a.konumId === y.konumId && a.partiId === null && a.kaliteDurumu === 'serbest';
  // Fason dönüşünde parça yerindedir: eksi satır yalnız dönenlerin lotsuz ve serbest olanını örtebilir; kararını bekleyen dönenin yerine geçmez (5481).
  const donus = donenler.length > 0;
  const kusurlu = (a: SecilenGirdi): boolean => a.kaliteDurumu === 'red' || a.kaliteDurumu === 'karar_bekliyor';
  const ortulebilen = donenler.reduce((t, x) => (x.partiId === null && x.kaliteDurumu === 'serbest' ? t + x.miktar : t), 0n);
  const oku = async () => {
    const secilen = await sec();
    const once = secilen.find(satiri);
    const acik = secilen.reduce((t, a) => (kusurlu(a) ? t : t - a.miktar), istenen);
    const tavan = donus ? ortulebilen - (once?.miktar ?? 0n) : acik;
    const eksik = tavan < acik ? tavan : acik;
    if (eksik <= 0n) return { secilen, once, kollar: [], ortulu: 0n };
    const kollar = once?.payli ?? await parcaninEmirleri(db, y.uretimEmriId, [(y.parcaninAdimi ?? y).uretimEmriId]);
    return { secilen, once, kollar, ortulu: await gorunmeyenPay(db, y, yer, [y.uretimEmriId, ...kollar], once?.miktar ?? 0n, eksik, mirastan) };
  };
  const kilitsiz = await oku();
  if (kilitsiz.ortulu <= 0n) return kilitsiz.secilen;
  await eksiYerleriniKilitle(db, malzemeId, [yer]);
  const { secilen, once, kollar, ortulu } = await oku();
  if (ortulu <= 0n) return secilen;
  const satir = once ?? { konumId: y.konumId, partiId: null, partiEmriId: null, donen: false, kaliteDurumu: 'serbest' as const, serbest: '0', miktar: 0n };
  let kusurluKalan = istenen - ortulu - secilen.reduce((t, a) => (kusurlu(a) ? t : t + a.miktar), 0n);
  const oteki = secilen.filter((a) => !satiri(a)).flatMap((a) => {
    if (!kusurlu(a)) return [a];
    const miktar = a.miktar < kusurluKalan ? a.miktar : kusurluKalan;
    kusurluKalan -= miktar;
    return miktar > 0n ? [{ ...a, miktar }] : [];
  });
  return [...oteki, { ...satir, miktar: satir.miktar + ortulu, payli: kollar, ortulu }];
}
// Sağlam sarf ve hurda payı (4369) aynı yerlerden, aynı sırayla ve aynı kilitle seçer: istasyon, sonra taşınanın ek yerleri; kartın
// partileri önce. musteri: kartta müşterilerin partisi varken işin müşterisi (5459).
export async function dusumAdaylari(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, tasinan: boolean, g: { baskaEmrinkiDahil?: boolean; tekIs?: boolean; musteri?: number | null | undefined } = {}): Promise<DusumAdayi[]> {
  const adaylar: DusumAdayi[] = [];
  const adim = y.parcaninAdimi ?? { uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null };
  const ek = tasinan ? await tasinanEkKonumlari(db, adim.uretimEmriId, adim.isEmriId, y.konumId) : EK_KONUM_YOK;
  // 4335: üste birleşmiş kolun ürettiği parça (kolun partisinde) üstün sarfında emrinki sayılır; açık kolunki sayılmaz.
  const kollar = await parcaninEmirleri(db, y.uretimEmriId, [adim.uretimEmriId, ...ek.ustEmirler, ...(y.parcaninAdimi === undefined ? [] : await parcayiBirakanEmirler(db, adim.uretimEmriId))]);
  // Emrin statüdeki payı iki kez kullanılmaz: eksiye düşerek saydığı kadarı ile buradan alınamayan yerlerdeki parçasından büyüğü geride kalır.
  const kalanKendiPayi = async (statu: number): Promise<bigint> => {
    const { pay, duranEksi } = await emrinDuranEksisi(db, malzemeId, statu, y.uretimEmriId) ?? { pay: 0n, duranEksi: 0n };
    const emirler = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)];
    const baskaYerde = (await sorgular.emirlerinSatirNetleri(db, [malzemeId], emirler)).reduce((t, n) => (n.statuId === statu && n.konumId !== y.konumId && !ek.konumlar.includes(n.konumId) && binde(n.net) > 0n ? t + binde(n.net) : t), 0n);
    return adaylar.reduce((t, a) => (a.kendi === true && a.kaliteDurumu === 'serbest' ? t - binde(a.serbest) : t), pay - (duranEksi > baskaYerde ? duranEksi : baskaYerde));
  };
  let kilitli = false;
  for (const konumId of [y.konumId, ...ek.konumlar]) {
    // Öncülün istasyonunda konum başına kilit: aynı anda iki sayım aynı neti okuyup ikisi de düşmesin (net okuma ve düşüm aynı işlemde,
    // sırayla). Kilitler birlikte ve kimlik sırasıyla alınır; istasyonları ters yönde gezen iki emir birbirini beklemez.
    if (!kilitli && ek.yalnizEmrinBiraktigi.has(konumId)) {
      for (const k of [...ek.yalnizEmrinBiraktigi].sort((a, b) => a - b)) await islemKilidiAl(db, 'stok.oncul-istasyon-neti', k);
      kilitli = true;
    }
    const satirlar = await konumAdaylari(db, ek, konumId, malzemeId, statuId, y.uretimEmriId, true, kollar);
    // Öncülün istasyonu zaten emrin netiyle sınırlıdır.
    if (ek.yalnizEmrinBiraktigi.has(konumId)) adaylar.push(...(g.tekIs !== true || statuId === null || satirlar.length === 0 ? satirlar : await onculdekiKendiPayi(db, y, malzemeId, statuId, satirlar, await kalanKendiPayi(statuId))));
    else adaylar.push(...(g.baskaEmrinkiDahil === true ? satirlar : await emrinAdaylari(db, y, malzemeId, statuId, satirlar, kollar, g)));
  }
  const sirali = statuId === null ? (g.musteri === undefined ? adaylar : await musteriyeGore(db, adaylar, g.musteri)) : !adaylar.some((a) => a.konumId !== y.konumId) ? adaylar : await kendiParcasiOnce(db, adaylar, malzemeId, statuId, y.uretimEmriId, kollar);
  // Kartın satırı kolun adaylarında da olabilir; aynı parça iki kez sayılırsa eksik görülmez, öteki lottaki pay aranmadan karar reddedilir.
  if (y.kart?.ustLotu === true) {
    for (const k of await sorgular.kartPartiKaynaklari(db, malzemeId, statuId, y.konumId, y.kart.partiler)) {
      const aday = adaylar.filter((a) => a.konumId === k.konumId && a.partiId === k.partiId && a.kaliteDurumu === k.kaliteDurumu).reduce((t, a) => t + binde(a.serbest), 0n);
      if (binde(k.serbest) > aday) sirali.push({ ...k, serbest: bindenMetin(binde(k.serbest) - aday) });
    }
  }
  // Okutulan lotun emre ayrılmamış kalanı öne alınmaz: kart emrin payını söyler, bitmiş işin artığı öteki lottaki kendi parçanın yerine geçmez (4980).
  const kendisi = sirali.some((a) => a.ortak !== true);
  const alinis = await kararinParcasiOnce(db, y, malzemeId, statuId, kartOnce(sirali, y.kart, undefined, (a) => kendisi && a.ortak === true));
  // Hatalı ayrılmış parçanın kararında üstün lotundan alınan, kararı verilen parçanın kendisidir.
  if (y.kart?.ustLotu === true || alinis.every((a) => kullanilabilirMi(a.kaliteDurumu))) return alinis;
  return kullanilabilirOnce(alinis, {
    uretimEmriId: y.uretimEmriId, katilanlar: await emrinBirlesmisKollari(db, y.uretimEmriId), hamMadde: statuId === null,
    ...soylenenPartiler(y.kart), isinNeti: (k) => ek.yalnizEmrinBiraktigi.has(k),
  });
}
// 5630: hatalı parçanın kararında pay az önce işin lotuna döndü; sayım ve hurda onu alır, yanında duran reddedileni değil. Uygunsuzluk yüzünden kırmızı
// dönen öne alınmaz: o, yeni uygunsuzlukla çıkar.
async function kararinParcasiOnce(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, adaylar: readonly DusumAdayi[]): Promise<DusumAdayi[]> {
  if (y.parcaninAdimi === undefined || adaylar.length < 2) return [...adaylar];
  const donen = await sorgular.islemdeDonenler(db, [...new Set(adaylar.flatMap((a) => (a.partiId === null ? [] : [a.partiId])))]);
  const sira = (a: DusumAdayi): number => (kullanilabilirMi(a.kaliteDurumu) && donen.some((d) => d.malzemeId === malzemeId && d.statuId === statuId && d.partiId === a.partiId && d.konumId === a.konumId && d.kalite === a.kaliteDurumu) ? 0 : 1);
  return [...adaylar].sort((a, b) => sira(a) - sira(b));
}
// Hurda kararında çıkan, ayrılan parçanın kendisidir: kırmızısı kırmızıdan, serbesti serbestten, her satırdan döndüğü kadar. Fazlası bugünkü sırayladır.
export async function hurdaninParcasiOnce(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, adaylar: readonly DusumAdayi[]): Promise<readonly DusumAdayi[]> {
  if (y.parcaninAdimi === undefined || adaylar.length < 2) return adaylar;
  const donen = (await sorgular.islemdeDonenler(db, [...new Set(adaylar.flatMap((a) => (a.partiId === null ? [] : [a.partiId])))])).filter((d) => d.malzemeId === malzemeId && d.statuId === statuId)
    .map((d) => ({ ...d, kalan: binde(d.miktar) }));
  const once: DusumAdayi[] = [], sonra: DusumAdayi[] = [];
  for (const a of adaylar) {
    const d = donen.find((x) => x.konumId === a.konumId && x.partiId === a.partiId && x.kalite === a.kaliteDurumu), duran = binde(a.serbest);
    const kendisi = d === undefined ? 0n : d.kalan < duran ? d.kalan : duran;
    if (d !== undefined) d.kalan -= kendisi;
    if (kendisi > 0n) once.push({ ...a, serbest: bindenMetin(kendisi) });
    if (duran > kendisi) sonra.push({ ...a, serbest: bindenMetin(duran - kendisi) });
  }
  return [...once, ...sonra];
}
// 5076: öncülün istasyonunda duran parçanın emre ayrılmış kısmı kendi payıdır; başka işin eksisi yalnız kalanın hakkını azaltır (girdiSec). hak:
// emrin statüdeki payından başka yerlerde kendi payı sayılmamış olanı; emrin eksiye düşerek saydığı parça hâlâ burada durur ama bir daha sayılmaz.
async function onculdekiKendiPayi(db: Db, y: UretimYazimi, malzemeId: number, statuId: number, satirlar: readonly GirdiKaynagi[], hak: bigint): Promise<DusumAdayi[]> {
  const adaylar: DusumAdayi[] = [], lotunda = await kendiLotundaki(db, y, malzemeId, statuId, satirlar);
  let kalan = enCok(hak, lotunda), lottan = lotunda;
  for (const k of satirlar) {
    const miktar = binde(k.serbest), kendiLotu = k.partiEmriId === y.uretimEmriId && k.kaliteDurumu === 'serbest';
    const satirPayi = kalan <= 0n || k.kaliteDurumu !== 'serbest' ? 0n : await emrinSatirPayi(db, malzemeId, statuId, y.uretimEmriId, { konumId: k.konumId, partiId: k.partiId, kalite: k.kaliteDurumu });
    const pay = kendiLotu ? enCok(satirPayi, lottan) : satirPayi;
    const kendi = [pay, kalan, miktar].reduce((a, b) => (b < a ? b : a));
    if (kendi > 0n) adaylar.push({ ...k, serbest: bindenMetin(kendi), kendi: true });
    if (miktar > kendi) adaylar.push({ ...k, serbest: bindenMetin(miktar - kendi) });
    kalan -= kendi;
    if (kendiLotu) lottan -= kendi;
  }
  return adaylar;
}
// 5803: bölünen işin kendi lotunda duran sağlam parçası onundur. Kolun lotu kısmen reddedilince kolun ayrılanı ailenin sağlamını tutuyor, iş önündeki
// kendi parçasını sayamayıp eksiye düşüyordu. Kolun, kendi lotunun karşılamadığı ayrılanı bu lottan beklenir (bölünmeden önce kalan parça).
async function kendiLotundaki(db: Db, y: UretimYazimi, malzemeId: number, statuId: number, satirlar: readonly GirdiKaynagi[]): Promise<bigint> {
  if (!satirlar.some((k) => k.partiEmriId === y.uretimEmriId && k.kaliteDurumu === 'serbest')) return 0n;
  const { uyeler } = await emirAilesi(db, [y.uretimEmriId]);
  if (uyeler.length < 2) return 0n;
  const lotlar = await sorgular.emirlerinLotundaDuran(db, malzemeId, statuId, uyeler), ayrilan = new Map<number, bigint>();
  for (const r of await sorgular.rezerveler(db, [malzemeId])) if (r.statuId === statuId && uyeler.includes(r.uretimEmriId)) ayrilan.set(r.uretimEmriId, (ayrilan.get(r.uretimEmriId) ?? 0n) + binde(r.miktar));
  const lotu = (e: number): { serbest: bigint; toplam: bigint } => { const l = lotlar.find((x) => x.uretimEmriId === e); return { serbest: binde(l?.serbest ?? '0'), toplam: binde(l?.toplam ?? '0') }; };
  const beklenen = uyeler.reduce((t, e) => (e === y.uretimEmriId ? t : t + enCok((ayrilan.get(e) ?? 0n) - lotu(e).toplam, 0n)), 0n);
  const kalan = lotu(y.uretimEmriId).serbest - beklenen, payi = ayrilan.get(y.uretimEmriId) ?? 0n;
  return enCok(kalan < payi ? kalan : payi, 0n);
}
// 4753: emrin önceki istasyonda ya da ara alanda duran kendi parçası, istasyondaki hiçbir emre ait olmayan parçadan önce düşer; yoksa sahipsiz
// parça emrin yerine harcanır, emrinki geride kalır. Kendi parçası: partisi emrin ya da emir onu oraya bırakmış. Rezerv payına bakılmaz:
// ayrılanın sahipsiz satıra düşen payı emrin oraya bıraktığı parça olmayabilir. Aynı gruptakilerin sırası (önce istasyon) değişmez.
// 5801: kolun istasyonunda duran üst iş parçası (geri alınan sayımdan dönen) kolun önceki istasyondaki kendi lotundan sonra gelir; yoksa kol onu
// sayar, üst iş kendi parçasını bulamaz, kolun lotu da geride kalır.
async function kendiParcasiOnce(db: Db, adaylar: readonly DusumAdayi[], malzemeId: number, statuId: number, emir: number, kollar: readonly number[]): Promise<DusumAdayi[]> {
  const kendi = new Set<string>(), emirler = [emir, ...kollar];
  const birakti = async (hedef: Set<string>, l: readonly number[]): Promise<void> => {
    for (const konumId of new Set(adaylar.map((a) => a.konumId))) {
      for (const n of await sorgular.emrinKonumdakiNeti(db, l, [], konumId, malzemeId, statuId)) hedef.add(`${konumId}:${String(n.partiId)}`);
    }
  };
  await birakti(kendi, emirler);
  const ustler = adaylar.some((a) => a.partiEmriId !== null && a.partiEmriId !== emir) ? (await emirAilesi(db, [emir])).ustleri(emir) : [];
  const ustun = (a: DusumAdayi): boolean => a.partiEmriId !== null && ustler.includes(a.partiEmriId);
  const kendiAdiyla = new Set<string>();
  if (adaylar.some(ustun)) await birakti(kendiAdiyla, [emir, ...kollar.filter((e) => !ustler.includes(e))]);
  const sira = (a: DusumAdayi): number => {
    const yer = `${a.konumId}:${String(a.partiId)}`;
    return !emrinMi(a, emirler) && !kendi.has(yer) ? 2 : ustun(a) && !kendiAdiyla.has(yer) ? 1 : 0;
  };
  return [...adaylar].sort((a, b) => sira(a) - sira(b));
}
// 4719: ortak istasyonda duran başka emrin payı bu emrin sayımında düşülmez. Emrin bütün satırlardaki kendi payı önce, ayrılmamış kalan sonra
// alınır (4980: ilk satırdaki sahipsiz parça, sonraki lottaki kendi parçanın yerine geçmez). payli: miktarı emir paylarından bulunan satırda, payı bu emrin sayılan öteki emirler (parcaninEmirleri).
// ortulu (4919): seçilenin, bakiyede görünmeyen kısmı. kendi (5059): işin yalnız kendi payı; üstünün ve kollarının payı bugünkü sınırla kalır.
type DusumAdayi = GirdiKaynagi & { payli?: readonly number[]; ortak?: true; kendi?: true; musterinin?: true };
export type SecilenGirdi = DusumAdayi & { miktar: bigint; ortulu?: bigint };
export const gorunenMiktar = (a: SecilenGirdi): bigint => a.miktar - (a.ortulu ?? 0n);
async function emrinAdaylari(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, satirlar: readonly GirdiKaynagi[], kollar: readonly number[], g: { tekIs?: boolean } = {}): Promise<DusumAdayi[]> {
  const dusen = (await emreDusenKaynaklar(db, [{ malzemeId, statuId, emirler: [y.uretimEmriId, ...kollar], kaynaklar: kartOnce(satirlar, y.kart) }], g))[0]!;
  return (await alisSirasiyla(db, malzemeId, statuId, y.uretimEmriId, dusen))
    .map(({ buEmrin: _buEmrin, sira, ...x }) => ({ ...x, ...(sira === 2 ? { ortak: true as const } : {}), ...(payaBolunur(statuId, x) || hamBolunur(statuId, x) || redBolunur(statuId, x) ? { payli: kollar } : {}) }));
}
// Aynı anda sayan başka emir ayrılmamış kalanı bitirmiş olabilir: satır kilitlendikten sonra pay yeniden okunur, yoksa kalan eksik öteki
// emrin parçasından düşerdi.
export async function kilitliPayYeter(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, a: SecilenGirdi): Promise<void> {
  const kollar = a.payli;
  if (kollar === undefined) return;
  const gorunen = gorunenMiktar(a);
  if (a.ortulu !== undefined && await gorunmeyenPay(db, y, { malzemeId, konumId: a.konumId, statuId }, [y.uretimEmriId, ...kollar], gorunen, a.ortulu) < a.ortulu) throw cakisma(STOK_AZALDI);
  const satirlar = (await uretimGirdiKaynaklari(db, malzemeId, statuId, a.konumId, y.uretimEmriId, false, a.kaliteDurumu !== 'serbest', kollar))
    .filter((k) => k.konumId === a.konumId && k.kaliteDurumu === a.kaliteDurumu);
  const kalan = (await emrinAdaylari(db, y, malzemeId, statuId, satirlar, kollar)).reduce((t, k) => (k.partiId === a.partiId ? t + binde(k.serbest) : t), 0n);
  // Görünen payı almayan seçimde satırın eksi görünmesi (parçası yoldadır) stoğun azaldığını söylemez.
  if (gorunen > 0n && kalan < gorunen) throw cakisma(STOK_AZALDI);
}
// Düşümden sonra istasyonda bu girdiden kalan: düşüm yetmediyse kalan başka emre ayrılı olduğu için alınamamıştır (1214 D-7).
async function istasyondaKalanGirdi(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null): Promise<bigint> {
  return (await uretimGirdiKaynaklari(db, malzemeId, statuId, y.konumId, y.uretimEmriId, false, true, await emrinBirlesmisKollari(db, y.uretimEmriId)))
    .filter((k) => k.konumId === y.konumId).reduce((t, k) => t + (binde(k.serbest) > 0n ? binde(k.serbest) : 0n), 0n);
}
// Kart 3340: istasyonda yetmeyen girdi eksiye düşülmez, istisna kartı açılmaz; sayım bütün işlemiyle geri alınır (dinleyici reddi).
export async function eksikGirdiReddi(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, eksik: bigint, ilkAdim: boolean): Promise<never> {
  const baskaEmreAyrili = await istasyondaKalanGirdi(db, y, malzemeId, statuId);
  const kart = await malzemeOzeti(db, malzemeId);
  throw dogrulama(eksikGirdiEngeli({ ilkAdim, kod: kart?.kod ?? kart?.ad ?? `#${String(malzemeId)}`, eksik, baskaEmreAyrili }) + await buradakiArtanNotu(db, { malzemeId, statuId, konumId: y.konumId }, y.uretimEmriId));
}
// Kart "a" (4275 D2c, Risk D2c R1; kullanıcı 08.12 07:35: önceki adımın parçası da aynı kural): elle girişte Uyarıyla geçilen eksik girdi
// (hammadde ya da önceki adımın statülü parçası) istasyonda kendi statüsünde partisiz eksiye düşer (onaylı eksi, kişi sayan). Eksi bakiye
// stok iş kutusunda kalır; emrin parçası istasyona teslim alınınca kapanır (4748, eksi-kapat.ts). Onaysız istekte de yazılır: giriş 409 ile bütün işlemi
// geri alır. 4390: Üretim Terminali'nde terminal satırı Uyarır iken aynı yol yürür. Öteki yollarda (SmartES, tezgâh) false: ret sürer.
export async function elleEksiyeDus(
  db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, eksik: bigint, cikisNedeni: 'uretime_sarf' | 'fire', ilkAdim: boolean,
): Promise<boolean> {
  if (!(await eksikGirdiyiGec(db, y, malzemeId, statuId, eksik, ilkAdim, cikisNedeni === 'fire' ? 'hurda' : 'sayim'))) return false;
  await eksiyeDus(db, y, malzemeId, statuId, eksik, cikisNedeni);
  return true;
}
// Geçişi alınmış eksik.
export async function eksiyeDus(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, eksik: bigint, cikisNedeni: 'uretime_sarf' | 'fire'): Promise<void> {
  await sorgular.hareketYaz(db, hareket({
    tur: 'cikis', malzemeId, miktar: bindenMetin(eksik), kisiId: y.kisiId, partiId: null, partiSecimi: null, kaynakKonumId: y.konumId, kaynakStatuId: statuId,
    kaynakKaliteDurumu: 'serbest', onayliEksi: true, cikisNedeni, uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null, aciklama: y.aciklama,
  }));
  await bakiyeDegistir(db, { malzemeId, konumId: y.konumId, partiId: null, statuId, kaliteDurumu: 'serbest', fark: -eksik });
  await rezerveDegistir(db, { malzemeId, statuId, uretimEmriId: y.uretimEmriId, fark: -eksik });
}
// 4719: eksik, sayımın baktığı yerlerde duran başka emrin payı kadarsa ve emrin kendi parçası başka yerde duruyorsa makineden gelen sayım
// kaybolmaz: eksik bu emrin adına eksiye düşer. Emrin statüde kullanabileceği parça yoksa ret sürer. 4866: hammaddede yalnız ilk koşul aranır.
async function baskaEmrinPayiKarsilar(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, eksik: bigint, tasinan: boolean): Promise<boolean> {
  // Eksiye düşerek saydığı parça hâlâ başka yerde durur ama bir daha sayılmaz: taban, payından kendi eksisi düşülerek bulunur.
  const kalanPay = async (): Promise<bigint> => {
    const { pay, eksi } = await emrinStatuPayi(db, malzemeId, statuId!, y.uretimEmriId);
    return pay > eksi ? pay - eksi : 0n;
  };
  if (statuId !== null && await emrinHakki(db, malzemeId, statuId, y.uretimEmriId, eksik, kalanPay) < eksik) return false;
  const musteri = statuId === null ? (await stokHakki(db, malzemeId, null, y.uretimEmriId, eksik)).musteri : undefined;
  const topla = async (baskaEmrinkiDahil: boolean): Promise<bigint> =>
    (await dusumAdaylari(db, y, malzemeId, statuId, tasinan, { baskaEmrinkiDahil, musteri: baskaEmrinkiDahil ? undefined : musteri })).reduce((t, k) => t + binde(k.serbest), 0n);
  return await topla(true) - await topla(false) >= eksik;
}
// Elle girişte engel listeye girer; terminalde iz aynı işlemde yazılır ve operatöre sayım cevabında uyarı döner (sayım durmaz).
// duran (5401): eksiğin, teslim alınmadan durduğu yerden düşülecek kadarı. kardesten (5729): kardeş partinin şartlı kabul edilmiş parçasından alınacak kadarı.
export interface EksigiKarsilayan { duran: bigint; kardesten: bigint }
export async function eksikGirdiyiGec(
  db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, eksik: bigint, ilkAdim: boolean, eylem: 'sayim' | 'hurda', { duran, kardesten }: EksigiKarsilayan = { duran: 0n, kardesten: 0n },
): Promise<boolean> {
  const kart = await malzemeOzeti(db, malzemeId);
  const girdi = `${ilkAdim ? 'Hammadde' : 'Önceki adımın parçası'} (${kart?.kod ?? kart?.ad ?? `#${String(malzemeId)}`}) istasyonda ${bindenMetin(eksik)} eksik`;
  // Tek neden bütün eksiği karşılıyorsa miktarı yeniden yazılmaz.
  const nasil = (eksiye: string, durandan: string, alinir: string): string =>
    ([[duran, `teslim alınmamış, ${durandan}`], [kardesten, `işin öteki partisindeki şartlı kabul edilmiş parçadan ${alinir}`], [eksik - duran - kardesten, eksiye]] as const)
      .filter(([miktar]) => miktar > 0n).map(([miktar, metin]) => (miktar === eksik ? metin : `${bindenMetin(miktar)} ${metin}`)).join('; ');
  const gecis = await malzemeYokGec(db, `${girdi}; ${nasil('istasyonda eksiye düşer', 'durduğu yerden düşülür', 'alınır')}.`, { uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null, kisiId: y.kisiId, eylem },
    { kaliteKarari: y.parcaninAdimi !== undefined, baskaEmrinParcasi: () => baskaEmrinPayiKarsilar(db, y, malzemeId, statuId, eksik, !ilkAdim) });
  if (gecis === 'terminal') {
    y.uyarilar?.add(`${girdi}; ${nasil('eksiye düştü, stok düzeltecek', 'durduğu yerden düşüldü', 'alındı')}.${await buradakiArtanNotu(db, { malzemeId, statuId, konumId: y.konumId }, y.uretimEmriId)}`);
  }
  return gecis !== null;
}
