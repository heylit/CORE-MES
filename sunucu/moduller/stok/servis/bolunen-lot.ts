import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { AcilanKart, IsinLotlariCevabi, KaliteDurumu, LotAyirCevabi } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI, type BolmeLotGrubu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  adimdakiPay, type BolmeLotSecimi, bolunmeAileleri, emirAdimlari, emirDurumlari, emirlerinKatildigi, emirNolari, emirMalzemeIhtiyaci, emrinBirlesmisKollari, hataliKararlariGetir, hataliKolKararlari, type IsinHatalilari, isinHatalilari, uretimEmriOzeti,
} from '../../uretim-emirleri/disari.ts';
import { bolunebilenler, enEskiden, kirmizisiDusulenler, kirmiziylaPaylar, type LotSatiri, type LotSecimi, secimTutuyor } from '../bolunen-lot-kurallar.ts';
import { YUVARLAMA } from '../hatali-pay-kurallar.ts';
import { binde, bindenMetin, ihtiyacToplami } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { RefakatPartisiHam } from '../sorgular.ts';
import { hurdaLotuMu, karantinaLotuMu, sonrakiEk } from '../uretim-lotu-kurallar.ts';
import { cozumKapsaminda, hesapKapsaminda } from './adim-okumasi.ts';
import { birimPaylariOku, tamBolunenler } from './elle-payi.ts';
import { kabulEdilenleEksiyiKapat, lotlaEksiyiKapat } from './eksi-kapat.ts';
import { ailedeEksileriKapat } from './kardes-kapanisi.ts';
import { akistan, karariCikanlariAl, siraliKilitle } from './ortak.ts';
import { adimGirdiPayi, adimStatusu, degismeyenParca, statuler, ustPayiniGecir } from './uretim.ts';
import { lotaDevret, lotKilitle, lotPartisiSagla, lotuBol } from './uretim-lotu.ts';

type Pay = { malzemeId: number; statuId: number | null; miktar: bigint };
// alan: parçayı ilk isteyen iş emri; adet: miktarın yettiği ürün.
type Gereken = Pay & { alan: number; adet: number };
const anahtar = (x: { malzemeId: number; statuId: number | null }): string => `${String(x.malzemeId)}|${String(x.statuId)}`;
const enCok = (a: bigint, b: bigint): bigint => (a > b ? a : b);

// İşin kendi operasyonlarının dışından aldığı parça: hammadde ve önündeki, bu işte yapılmayan operasyonların çıktısı.
// hatalilar (5725): kararı beklenen ve yeniden işlenen hatalı parça işin adedinde yoktur ama payını almıştır. İhtiyaçta da sayılır, yoksa iş
// kalan parçasının malzemesini eksik ister.
async function disaridanGereken(db: Db, uretimEmriId: number, hatalilar: IsinHatalilari): Promise<Map<string, Gereken>> {
  const sonuc = new Map<string, Gereken>();
  const malzemeNo = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  if (malzemeNo === null) return sonuc;
  const adimlar = await emirAdimlari(db, [uretimEmriId]);
  const yapilan = new Set<number>();
  for (const a of adimlar) {
    const s = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo, opNo: a.opNo, uretimEmriId });
    if (s !== null) yapilan.add(s);
  }
  for (const a of adimlar) {
    const adet = await adimdakiPay(db, a.isEmriId, uretimEmriId, hatalilar);
    const kalemler: Pay[] = [...await adimGirdiPayi(db, uretimEmriId, a.isEmriId, adet) ?? []];
    const gecen = await degismeyenParca(db, { uretimEmriId, isEmriId: a.isEmriId }, BigInt(adet) * 1000n);
    if (gecen !== null) kalemler.push(gecen);
    for (const k of kalemler) {
      if (k.statuId !== null && yapilan.has(k.statuId)) continue;
      const eski = sonuc.get(anahtar(k));
      sonuc.set(anahtar(k), eski !== undefined && eski.miktar >= k.miktar ? eski : { ...k, adet, alan: eski?.alan ?? a.isEmriId });
    }
  }
  // Hammaddede ölçü, ayrılanınki gibi fireli ihtiyaçtır.
  for (const [malzemeId, miktar] of ihtiyacToplami(((await emirMalzemeIhtiyaci(db, uretimEmriId, hatalilar)) ?? []).map((x) => ({ malzemeId: x.malzemeNo, brut: x.brut })))) {
    const k = { malzemeId, statuId: null, miktar }, eski = sonuc.get(anahtar(k));
    sonuc.set(anahtar(k), { ...k, miktar: enCok(miktar, eski?.miktar ?? 0n), adet: eski?.adet ?? 0, alan: eski?.alan ?? adimlar[0]?.isEmriId ?? 0 });
  }
  return sonuc;
}

interface Parti { emirId: number; adet: number; soyu: number[]; gereken: Map<string, Gereken>; gecen: Map<string, bigint> }
// İşten bölünmüş, parçasını lotundan alacak partiler. Hatalı parçanın kolu payını -H ve -W lotuyla alır; katılan, biten ya da iptal olanın payı düşer.
const payAlacaklar = (db: Db, uretimEmriId: number): Promise<Parti[]> => hesapKapsaminda(db, () => partileriHesapla(db, uretimEmriId));
async function partileriHesapla(db: Db, uretimEmriId: number): Promise<Parti[]> {
  const aile = await bolunmeAileleri(db, [uretimEmriId], true);
  const partileri = (id: number): number[] => aile.filter((x) => x.ustId === id && x.ayrildigiEmirId === null).map((x) => x.id);
  const altlar = partileri(uretimEmriId);
  if (altlar.length === 0) return [];
  const idler = aile.map((x) => x.id);
  const [durumlar, katildigi] = [await emirDurumlari(db, idler), await emirlerinKatildigi(db, idler)];
  const acik = (id: number): boolean => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(id) ?? '') && !katildigi.has(id);
  const partiler: Parti[] = [];
  for (const emirId of altlar.filter(acik)) {
    const soyu: number[] = [emirId], kollar: number[] = [];
    for (let i = 0; i < soyu.length; i += 1) for (const alt of aile.filter((x) => x.ustId === soyu[i])) { soyu.push(alt.id); if (alt.ayrildigiEmirId === null) kollar.push(alt.id); }
    const hatalilar = await isinHatalilari(db, emirId);
    const gereken = await disaridanGereken(db, emirId, hatalilar);
    for (const alt of kollar.filter(acik)) {
      for (const [a, k] of await disaridanGereken(db, alt, await isinHatalilari(db, alt))) {
        const kendi = gereken.get(a);
        // İşlenmiş parçada partinin partisi yalnız ikisinin de dışında yapılanı üstten bekler; ötekini parti kendisi üretir.
        if (kendi !== undefined) gereken.set(a, { ...kendi, miktar: kendi.miktar + k.miktar, adet: kendi.adet + k.adet });
        else if (k.statuId === null) gereken.set(a, k);
      }
    }
    // Üst işe elle verilenden partiye geçen (stok_elle_payi) lottan beklenmez. İkisi ayrı ayrı bölünseydi yuvarlamalar tutmaz, partide 0,001 eksik kalırdı.
    for (const [a, k] of gereken) {
      if (k.statuId !== null) continue;
      const { gelen } = await birimPaylariOku(db, soyu, k.malzemeId);
      gereken.set(a, { ...k, miktar: enCok(k.miktar - (gelen.get(null) ?? 0n), 0n) });
    }
    partiler.push({
      emirId, adet: Math.max(((await uretimEmriOzeti(db, emirId))?.adet ?? 0) + hatalilar.adet, 1), soyu, gereken,
      gecen: await partininAldigi(db, soyu, gereken),
    });
  }
  return partiler;
}

// Partinin lotlarına geçen ile 5719: hatalı ayrılan parça. O parça partinin ihtiyacındadır ama payını partinin lotundan geçmeden almıştır; sayılmazsa
// parti, üst işin sonradan kabul edilen parçasını eksiği sanır. Partinin kendi lotundan ayrılan zaten lotuna geçendedir.
async function partininAldigi(db: Db, soyu: readonly number[], gereken: ReadonlyMap<string, Gereken>): Promise<Map<string, bigint>> {
  const gecen = new Map((await sorgular.lotlaraGecen(db, soyu)).map((x) => [anahtar(x), binde(x.miktar)]));
  const kararlar = new Map((await hataliKararlariGetir(db, soyu)).filter((h) => soyu.includes(h.uretimEmriId) && h.karar !== 'rework').map((h) => [h.id, h]));
  for (const k of await sorgular.ayrilanPayKaynaklari(db, [...kararlar.keys()])) {
    const h = kararlar.get(k.kayitId)!, g = gereken.get(anahtar(k));
    if (g === undefined || g.adet <= 0 || soyu.includes(k.emirId)) continue;
    gecen.set(anahtar(k), (gecen.get(anahtar(k)) ?? 0n) + g.miktar * BigInt(h.adet) / BigInt(g.adet));
  }
  return gecen;
}

type Satir = LotSatiri & { ust: RefakatPartisiHam; kalite: KaliteDurumu };
// İşin (ve ona katılmış kolların) lotları kök önce, kimlik sırasıyla kilitlenir; satırlar ve bekleme nedenleri bakiye kilidinden sonra okunur:
// kilit beklenirken lot yola çıkmış olabilir. Yalnız gösteren okuma kilitlemez.
async function lotSatirlari(db: Db, uretimEmriId: number, kilitle: boolean): Promise<Satir[]> {
  const lotlar: RefakatPartisiHam[] = [];
  for (const id of await sorgular.islerinAcikLotlari(db, [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)])) {
    const l = kilitle ? await lotKilitle(db, id) : await sorgular.refakatPartisiBul(db, id);
    if (l !== null && l.uretimLotNo !== null && l.durum === 'acik' && l.birlestigiRefakatPartisiId === null) lotlar.push(l);
  }
  const oku = async () => {
    const satirlar: Omit<Satir, 'yolda' | 'hazirlikta'>[] = [];
    for (const ust of lotlar) for (const p of await sorgular.lotPartileri(db, ust.id)) for (const b of await sorgular.lotBakiyeleri(db, p.partiId)) {
      satirlar.push({ ust, lotId: ust.id, malzemeId: p.malzemeId, partiId: p.partiId, konumId: b.konumId, statuId: b.statuId, kalite: b.kaliteDurumu, miktar: binde(b.miktar) });
    }
    return satirlar;
  };
  if (kilitle) await siraliKilitle(db, ...(await oku()).map((x) => ({ malzemeId: x.malzemeId, konumId: x.konumId, partiId: x.partiId, statuId: x.statuId, kaliteDurumu: x.kalite })));
  const hazirlik = new Map<number, number | null>();
  for (const l of await sorgular.birlesmeLotlari(db, lotlar.map((x) => x.id))) hazirlik.set(l.id, l.toplamaId === null ? null : (await sorgular.toplamaHedefi(db, l.toplamaId))?.konumId ?? null);
  const satirlar: Satir[] = [];
  for (const x of await oku()) {
    satirlar.push({ ...x, yolda: binde(await sorgular.yoldaAyrilan(db, x.malzemeId, x.konumId, x.partiId, x.statuId, x.kalite)), hazirlikta: hazirlik.get(x.lotId) === x.konumId });
  }
  return satirlar;
}

// Lot akışındaki üst işin açık lotu; değilse null.
async function ustLotu(db: Db, ustler: readonly number[], partiId: number | null): Promise<RefakatPartisiHam | null> {
  const id = partiId === null ? null : (await sorgular.partininUretimLotu(db, partiId))?.id ?? null;
  const l = id === null ? null : await sorgular.refakatPartisiBul(db, id);
  return l !== null && l.uretimLotNo !== null && l.durum === 'acik' && ustler.includes(l.uretimEmriId) && await sorgular.emirLotAkisinda(db, l.uretimEmriId) ? l : null;
}
export async function ustLotundaMi(db: Db, ustler: readonly number[], partiler: readonly (number | null)[]): Promise<boolean> {
  for (const id of new Set(partiler)) if (await ustLotu(db, ustler, id) !== null) return true;
  return false;
}
// Elle verilmiş malzeme stokta görünmediğinden bölmede ayrılamaz; fason için stoğa dönen parça üst işin lotundadır (5607). Parti payını
// bölmedeki gibi kendi lotuna alır: firmadaki, dönen ve sonraki sayımın düştüğü parça aynı lotta kalır.
export async function ustLotundanAl<T extends { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }>(
  db: Db, kisiId: number, g: { uretimEmriId: number; ustler: readonly number[]; malzemeId: number; statuId: number | null }, satirlar: readonly T[],
): Promise<T[]> {
  const sonuc: T[] = [];
  const tekLot = new Set(satirlar.map((s) => s.partiId)).size === 1;
  for (const s of satirlar) {
    const ust = await ustLotu(db, g.ustler, s.partiId);
    if (ust === null || s.partiId === null) { sonuc.push(s); continue; }
    const x: Satir = { ust, lotId: ust.id, malzemeId: g.malzemeId, partiId: s.partiId, konumId: s.konumId, statuId: g.statuId, kalite: s.kaliteDurumu, miktar: s.miktar, yolda: 0n, hazirlikta: false };
    await sorgular.emirAkisiYaz(db, g.uretimEmriId, kisiId);
    // Parti parçasını kısım kısım gönderebilir: tek lottan gelen payın kartı partinin kartsız adedinin bütününü yazar.
    const kartsiz = tekLot ? ((await uretimEmriOzeti(db, g.uretimEmriId))?.adet ?? 0) - await sorgular.isinKartAdedi(db, g.uretimEmriId) : 0;
    const kendi = await lotaGecir(db, kisiId, x, g.uretimEmriId, s.miktar, 0n, kartsiz > 0 ? kartsiz : undefined);
    sonuc.push(kendi === null ? s : { ...s, partiId: kendi });
  }
  return sonuc;
}
// Kilit sırası bölmedeki gibidir: elle verilen havuzu, lotlar, bakiye.
export async function ustLotlariniKilitle(db: Db, ustler: readonly number[]): Promise<void> {
  for (const id of ustler.length === 0 ? [] : await sorgular.islerinAcikLotlari(db, ustler)) await lotKilitle(db, id);
}

const HARF_BITTI = 'Lotun harf eki bitti; partinin payı işin lotunda kaldı.';
// Payın geçişi, dönen partinin lotundaki stok partisi (harf bittiyse null): partinin bu lottan doğmuş açık lotu varsa ona, yoksa yeni harfle. bekleyen: partinin sonradan alacağı kadarı; kart adedi
// değişmediğinden kart ilk açılışta payın bütününü yazar.
async function lotaGecir(db: Db, kisiId: number, x: Satir, emirId: number, miktar: bigint, bekleyen: bigint, kartAdedi?: number): Promise<number | null> {
  const kendi = await sorgular.lottanDoganLot(db, x.lotId, emirId);
  if (kendi !== null) {
    const lot = (await lotKilitle(db, kendi))!;
    const hedef = { id: lot.id, lotNo: lot.uretimLotNo!, uretimEmriId: emirId, malzemeId: lot.malzemeId };
    const hedefParti = await lotPartisiSagla(db, kisiId, hedef, x.malzemeId);
    await lotaDevret(db, kisiId, {
      malzemeId: x.malzemeId, konumId: x.konumId, kaynakParti: x.partiId, hedefParti, miktar: bindenMetin(miktar),
      uretimEmriId: emirId, lotNo: hedef.lotNo, statuId: x.statuId, kalite: x.kalite,
    });
    return hedefParti;
  }
  const kok = await sorgular.kokSayaclariKilitle(db, (await sorgular.lotunKoku(db, x.lotId)) ?? x.lotId);
  if (kok === null || !sonrakiEk(kok, 'bolme').tamam) {
    await denetimYaz(db, {
      kisiId, yontem: 'POST', yol: '/stok/uretim-lotlari/bolunen-is', parametre: {}, modul: 'stok', govde: { lot: x.ust.uretimLotNo, uretimEmriId: emirId, miktar: bindenMetin(miktar), neden: HARF_BITTI },
    });
    return null;
  }
  return (await lotuBol(db, kisiId, x.ust, { malzemeId: x.malzemeId, partiId: x.partiId, konumId: x.konumId, statuId: x.statuId, kalite: x.kalite, miktar }, emirId, miktar + bekleyen, kartAdedi)).partiId;
}

type PayIstegi = {
  uretimEmriId: number; kisiId: number; bolme?: boolean;
  // Şimdi açılan partiler, planlamacının yazdığı lotlar ve bölünmeden önce gösterilecek öneriyi alan.
  yeniler?: readonly number[]; lotlar?: readonly LotSecimi[]; oneriAl?: (gruplar: BolmeLotGrubu[]) => void;
  // Düğmeyle ayırma: planlamacı serbest parçanın hepsini böler.
  elle?: boolean; kabul?: LotKabulu | null;
  // Partinin üst işin lotunda kırmızı bekleyen payı (işin kendi partilerine geçerken).
  ustteKirmizi?: ReadonlyMap<string, bigint>;
};
// Reddedilmiş lottan bu işin kabul edip serbest bıraktığı; kalkan: parçanın durduğu lotun işi başına.
export interface LotKabulu { uretimEmriId: number; kalkan: readonly { emirId: number; adet: number }[] }
// Bölme olayının lot alanları.
export const lotSecimi = (olay: { lotlar?: readonly BolmeLotSecimi[]; oneriAl?: PayIstegi['oneriAl'] }): Pick<PayIstegi, 'lotlar' | 'oneriAl'> => ({
  ...(olay.lotlar === undefined ? {} : { lotlar: olay.lotlar.map(({ adet, ...x }) => ({ ...x, miktar: binde(adet) })).filter((x) => x.miktar !== 0n) }),
  ...(olay.oneriAl === undefined ? {} : { oneriAl: olay.oneriAl }),
});
interface Grup { anahtar: string; halin: (Satir & { bosta: bigint })[]; paylar: bigint[] }
// Partinin kendi ürettiği hâlin payı yoktur: kabul edilip ana işe geçen parça partinin eksiği değildir.
const kalanPay = (p: Parti, a: string): bigint => { const g = p.gereken.get(a); return g === undefined ? 0n : g.miktar - (p.gecen.get(a) ?? 0n); };
// Lotta ve üst işte kararı bekleyen kırmızı. Ayrılmış hatalı parçanın lotu partilerin payı değildir.
function kirmizilar(satirlar: readonly Satir[], ustteki: ReadonlyMap<string, bigint>): Map<string, bigint> {
  const sonuc = new Map(ustteki);
  for (const x of satirlar) if (x.kalite === 'red' && x.miktar > 0n && !karantinaLotuMu(x.ust.uretimLotNo!) && !hurdaLotuMu(x.ust.uretimLotNo!)) sonuc.set(anahtar(x), (sonuc.get(anahtar(x)) ?? 0n) + x.miktar);
  return sonuc;
}
// Partinin payından üst işin lotunda kırmızı duran; gecen: bu işlemde partiye geçen.
const partininKirmizisi = (p: Parti, kirmizi: ReadonlyMap<string, bigint>, gecen: (a: string) => bigint = () => 0n): Map<string, bigint> =>
  new Map([...kirmizi].map(([a, n]) => { const kalan = enCok(kalanPay(p, a) - gecen(a), 0n); return [a, kalan < n ? kalan : n]; }));
async function usttekiKirmizi(db: Db, uretimEmriId: number): Promise<Map<string, bigint>> {
  const ben = (await bolunmeAileleri(db, [uretimEmriId], true)).find((x) => x.id === uretimEmriId);
  if (ben === undefined || ben.ustId === null || ben.ayrildigiEmirId !== null) return new Map();
  const kirmizi = kirmizilar(await lotSatirlari(db, ben.ustId, false), await usttekiKirmizi(db, ben.ustId));
  const parti = kirmizi.size === 0 ? undefined : (await payAlacaklar(db, ben.ustId)).find((p) => p.emirId === uretimEmriId);
  return parti === undefined ? new Map() : partininKirmizisi(parti, kirmizi);
}
// yeniler: iş şimdi bölünürken açılan partiler.
interface KirmiziSiniri { kabul: LotKabulu | null; ustteKirmizi: ReadonlyMap<string, bigint>; yeniler?: readonly number[] }
async function payGruplari(db: Db, uretimEmriId: number, partiler: readonly Parti[], suren: ReadonlySet<number>, kilitle: boolean, sinir: KirmiziSiniri | null): Promise<{ gruplar: Grup[]; kirmizi: ReadonlyMap<string, bigint> }> {
  const hepsi = (await bolunmeAileleri(db, [uretimEmriId], true)).find((x) => x.id === uretimEmriId)?.ustKayit === true;
  const satirlar = await lotSatirlari(db, uretimEmriId, kilitle);
  const kirmizi = sinir === null ? new Map<string, bigint>() : kirmizilar(satirlar, sinir.ustteKirmizi);
  // 5701: fasondaki parça ana işin gidişidir, partiler yalnız gitmemişi alır.
  const fasonda = new Set<number>();
  for (const k of new Set(satirlar.map((x) => x.konumId))) if (await sorgular.firmaYeriMi(db, k)) fasonda.add(k);
  const bosta = bolunebilenler(satirlar).filter((x) => !fasonda.has(x.konumId) && (x.statuId === null || !suren.has(x.statuId)));
  const tam = await tamBolunenler(db, [uretimEmriId, ...partiler.map((p) => p.emirId)], [...new Set(bosta.map((x) => x.malzemeId))]);
  const gruplar = [...new Set(bosta.map(anahtar))].map((a) => {
    const halin = bosta.filter((x) => anahtar(x) === a), { malzemeId, statuId } = halin[0]!;
    const g = statuId === null ? undefined : partiler.map((p) => p.gereken.get(a)).find((x) => x !== undefined && x.adet > 0);
    const parca = g ?? (tam(malzemeId) ? { miktar: 1000n, adet: 1 } : null);
    const kabulEden = sinir === null || sinir.kabul === null ? -1 : partiler.findIndex((p) => p.soyu.includes(sinir.kabul!.uretimEmriId));
    // 5726: partinin kendi lotunda kalkan zaten onundur; üst işten yalnız üst işin lotunda kalkanı alır.
    // 5753: kalkan kilodan adede çevrilmiştir; küçük parçada birkaç binde, bir parçanın onda birini geçer.
    const artik = parca === null ? 0.05 : Math.min(0.45, Math.max(0.05, Number(YUVARLAMA) * parca.adet / Number(parca.miktar)));
    const usttenKalkan = kabulEden < 0 ? 0 : Math.floor(sinir!.kabul!.kalkan.reduce((t, x) => (partiler[kabulEden]!.soyu.includes(x.emirId) ? t : t + x.adet), 0) + artik);
    const yeniler = sinir?.yeniler, kirmizisi = kirmizi.get(a) ?? 0n;
    const alanlar = partiler.map((p) => ({ kalan: kalanPay(p, a), adet: p.adet, eski: yeniler?.includes(p.emirId) === false }));
    return {
      anahtar: a, halin,
      paylar: kirmiziylaPaylar(halin.reduce((t, x) => t + x.bosta, 0n), kirmizisiDusulenler(alanlar, kirmizisi), {
        hepsi, parca, kirmizi: yeniler === undefined ? kirmizisi : 0n, kabul: kabulEden < 0 ? null : { parti: kabulEden, adet: usttenKalkan },
      }),
    };
  });
  return { gruplar, kirmizi };
}

type Verilen = { emirId: number; lotId: number; miktar: bigint };
const toplam = (xs: readonly { miktar: bigint }[]): bigint => xs.reduce((t, x) => t + x.miktar, 0n);
// Lotlar satırların geldiği sıradadır: en eski önce.
async function lotGruplari(db: Db, gruplar: readonly { satirlar: readonly (Satir & { bosta: bigint })[]; verilen: readonly Verilen[]; partiler: readonly number[] }[]): Promise<BolmeLotGrubu[]> {
  if (gruplar.length === 0) return [];
  const hepsi = gruplar.flatMap((g) => g.satirlar);
  const kartlar = await malzemeOzetleri(db, [...new Set(hepsi.map((x) => x.malzemeId))]);
  const yerler = new Map((await sorgular.konumKodlari(db, [...new Set(hepsi.map((x) => x.konumId))])).map((k) => [k.id, k.kod]));
  const haller = hepsi.every((x) => x.statuId === null) ? new Map<number, string>() : new Map((await statuler(db)).statuler.map((s) => [s.id, s.ad]));
  const nolar = await emirNolari(db, [...new Set(gruplar.flatMap((g) => g.partiler))]);
  return gruplar.map(({ satirlar, verilen, partiler }) => {
    const { malzemeId, statuId } = satirlar[0]!, kart = kartlar.get(malzemeId), lotlar = [...new Set(satirlar.map((x) => x.lotId))];
    return {
      malzemeId, statuId, kod: kart?.kod ?? kart?.ad ?? `#${String(malzemeId)}`, hal: statuId === null ? null : haller.get(statuId) ?? 'İşlenmiş', birim: kart?.birim ?? null,
      lotlar: lotlar.map((lotId) => {
        const s = satirlar.filter((x) => x.lotId === lotId);
        return { lotId, lotNo: s[0]!.ust.uretimLotNo!, yer: [...new Set(s.map((x) => yerler.get(x.konumId) ?? ''))].filter((y) => y !== '').join(', '), bosta: bindenMetin(s.reduce((t, x) => t + x.bosta, 0n)) };
      }),
      partiler: partiler.map((emirId) => {
        const v = verilen.filter((x) => x.emirId === emirId);
        return { emirId, emirNo: nolar.get(emirId) ?? null, pay: bindenMetin(toplam(v)), oneri: lotlar.map((lotId) => bindenMetin(toplam(v.filter((x) => x.lotId === lotId)))) };
      }),
    };
  });
}

const LOT_DEGISTI = 'Lotlardaki adet bu sırada değişti; bölmeyi yeniden deneyin.';

// Bölünen işin partileri paylarını işin lotundan alır. Aynı olay iki kez gelirse ikinci kez ayrılmaz: pay, partinin lotuna geçenden hesaplanır.
// bolme: iş şimdi bölünüyor, var olan pay hemen ayrılır; öteki olaylarda işlenmiş parça, ana iş o operasyonu bitirince geçer.
export async function partiPaylariniAyir(db: Db, g: PayIstegi): Promise<void> {
  const secilen = await cozumKapsaminda(db, () => paylariAyir(db, g));
  // Seçilen lot, malzeme ya da hâl artık işte yok.
  if (secilen !== (g.lotlar?.length ?? 0)) throw cakisma(LOT_DEGISTI);
}
async function paylariAyir(db: Db, g: PayIstegi): Promise<number> {
  if (!await sorgular.emirLotAkisinda(db, g.uretimEmriId)) return 0;
  const partiler = await payAlacaklar(db, g.uretimEmriId);
  if (partiler.length === 0) return 0;
  for (const p of partiler) await sorgular.emirAkisiYaz(db, p.emirId, g.kisiId);
  const suren = g.bolme === true ? new Set<number>() : await surenCiktilar(db, g.uretimEmriId);
  if (g.bolme !== true) {
    for (const p of partiler) {
      for (const k of p.gereken.values()) {
        if (k.statuId === null || suren.has(k.statuId) || kalanPay(p, anahtar(k)) <= 0n) continue;
        await ustPayiniGecir(db, { uretimEmriId: p.emirId, isEmriId: k.alan, kisiId: g.kisiId }, [{ malzemeId: k.malzemeId, statuId: k.statuId, miktar: k.miktar }]);
      }
    }
  }
  const yeniler = g.yeniler ?? [];
  const alanlar: { emirId: number; satir: Satir }[] = [];
  const oneriler: Parameters<typeof lotGruplari>[1][number][] = [];
  const gecenler = new Map<string, bigint>(), gecenAdi = (p: Parti, a: string): string => `${String(p.emirId)}|${a}`;
  let secilen = 0;
  const { gruplar, kirmizi } = await payGruplari(db, g.uretimEmriId, partiler, suren, true, g.elle === true ? null : { kabul: g.kabul ?? null, ustteKirmizi: g.ustteKirmizi ?? await usttekiKirmizi(db, g.uretimEmriId), ...(g.bolme === true ? { yeniler } : {}) });
  for (const { anahtar: a, halin, paylar } of gruplar) {
    const secim = (g.lotlar ?? []).filter((x) => anahtar(x) === a);
    if (secim.length > 0 && !secimTutuyor(halin, partiler.flatMap((p, i) => (yeniler.includes(p.emirId) ? [{ emirId: p.emirId, pay: paylar[i]! }] : [])), secim)) throw cakisma(LOT_DEGISTI);
    secilen += secim.length;
    const satirlar = halin.map((x) => ({ ...x })), verilen: Verilen[] = [];
    const secenler = new Set(secim.map((x) => x.emirId));
    for (const [i, p] of partiler.entries()) {
      let pay = paylar[i]!;
      const bekleyen = enCok(kalanPay(p, a) - pay, 0n);
      const istenen = secenler.has(p.emirId) ? new Map<number, bigint>() : null;
      for (const x of secim) if (x.emirId === p.emirId) istenen!.set(x.lotId, (istenen!.get(x.lotId) ?? 0n) + x.miktar);
      for (const x of halin) {
        const sinir = istenen === null ? pay : istenen.get(x.lotId) ?? 0n;
        const n = [pay, x.bosta, sinir].reduce((k, y) => (y < k ? y : k));
        if (n <= 0n) continue;
        if (await lotaGecir(db, g.kisiId, x, p.emirId, n, bekleyen) === null) continue;
        x.bosta -= n;
        pay -= n;
        istenen?.set(x.lotId, sinir - n);
        verilen.push({ emirId: p.emirId, lotId: x.lotId, miktar: n });
        gecenler.set(gecenAdi(p, a), (gecenler.get(gecenAdi(p, a)) ?? 0n) + n);
        if (g.bolme !== true && x.kalite === 'serbest') alanlar.push({ emirId: p.emirId, satir: x });
      }
    }
    if (new Set(satirlar.map((x) => x.lotId)).size > 1 && verilen.some((v) => yeniler.includes(v.emirId))) oneriler.push({ satirlar, verilen, partiler: yeniler });
  }
  if (g.oneriAl !== undefined) g.oneriAl(await lotGruplari(db, oneriler));
  for (const { emirId, satir: x } of alanlar) {
    const lotId = await sorgular.lottanDoganLot(db, x.lotId, emirId);
    for (const p of lotId === null ? [] : await sorgular.lotPartileri(db, lotId)) {
      if (p.malzemeId === x.malzemeId) await lotlaEksiyiKapat(db, g.kisiId, { uretimEmriId: emirId, malzemeId: x.malzemeId, statuId: x.statuId, partiId: p.partiId, konumId: x.konumId });
    }
  }
  if (g.bolme === true) return secilen;
  for (const p of partiler.filter((y) => y.soyu.length > 1)) {
    const ustteKirmizi = partininKirmizisi(p, kirmizi, (a) => gecenler.get(gecenAdi(p, a)) ?? 0n);
    await paylariAyir(db, { uretimEmriId: p.emirId, kisiId: g.kisiId, elle: g.elle === true, kabul: g.kabul ?? null, ustteKirmizi });
  }
  return secilen;
}

// Üretim emri sayfası: işin aynı hâldeki parçası birden çok lotta mı, partilerin payı hâlâ işin lotunda mı (5500'den önce bölünmüş iş ya da harf
// eki bitmiş lot). Yalnız okur.
export const isinLotlari = (db: Db, uretimEmriId: number): Promise<IsinLotlariCevabi> => cozumKapsaminda(db, async () => {
  if (!await sorgular.emirLotAkisinda(db, uretimEmriId)) return { cokLotlu: false, bekleyen: [] };
  const lotlari = new Map<string, Set<number>>();
  for (const x of bolunebilenler(await lotSatirlari(db, uretimEmriId, false))) lotlari.set(anahtar(x), (lotlari.get(anahtar(x)) ?? new Set()).add(x.lotId));
  const partiler = lotlari.size === 0 ? [] : await payAlacaklar(db, uretimEmriId);
  const gruplar = partiler.length === 0 ? [] : (await payGruplari(db, uretimEmriId, partiler, await surenCiktilar(db, uretimEmriId), false, null)).gruplar;
  return {
    cokLotlu: [...lotlari.values()].some((l) => l.size > 1),
    bekleyen: await lotGruplari(db, gruplar.filter((x) => x.paylar.some((n) => n > 0n)).map(({ halin, paylar }) => {
      const verilen = enEskiden(halin.map((x) => x.bosta), paylar).flatMap((alinan, i) => alinan.flatMap((miktar, k) => (miktar > 0n ? [{ emirId: partiler[i]!.emirId, lotId: halin[k]!.lotId, miktar }] : [])));
      return { satirlar: halin.filter((x) => verilen.some((v) => v.lotId === x.lotId)), verilen, partiler: partiler.filter((_, i) => paylar[i]! > 0n).map((p) => p.emirId) };
    })),
  };
});

// 5500'den önce bölünmüş iş: partiler paylarını şimdi alır. Pay partinin lotuna geçenden hesaplandığı için ikinci basış bir şey ayırmaz.
export async function lotuPartilereAyir(db: Db, kisiId: number, uretimEmriId: number): Promise<LotAyirCevabi> {
  const partiler = await payAlacaklar(db, uretimEmriId), oncekiler = new Set((await partilerinLotlari(db, partiler)).map((x) => x.id));
  await akistan(db, 'emir', async () => {
    await partiPaylariniAyir(db, { uretimEmriId, kisiId, elle: true });
    await ailedeEksileriKapat(db, kisiId, [uretimEmriId]);
  });
  return { ...await isinLotlari(db, uretimEmriId), acilanKartlar: (await partilerinLotlari(db, partiler)).filter((x) => !oncekiler.has(x.id)) };
}
async function partilerinLotlari(db: Db, partiler: readonly Parti[]): Promise<AcilanKart[]> {
  const kartlar: AcilanKart[] = [];
  for (const emirId of new Set(partiler.flatMap((p) => p.soyu))) {
    for (const l of await sorgular.bolunerekGelenLotlar(db, emirId)) {
      const lot = await sorgular.refakatPartisiBul(db, l.id);
      if (lot !== null && lot.uretimLotNo !== null) kartlar.push({ id: lot.id, etiket: lot.uretimLotNo, uretimLotu: true });
    }
  }
  return kartlar;
}
// Ana işin bitmemiş operasyonlarının çıktısı: o parça operasyon bitene kadar ana işin lotundadır.
async function surenCiktilar(db: Db, uretimEmriId: number): Promise<Set<number>> {
  const malzemeNo = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  const sonuc = new Set<number>();
  if (malzemeNo === null || adimStatusu === null) return sonuc;
  for (const a of await emirAdimlari(db, [uretimEmriId])) {
    const s = a.durum === 'tamam' ? null : await adimStatusu(db, { malzemeNo, opNo: a.opNo, uretimEmriId });
    if (s !== null) sonuc.add(s);
  }
  return sonuc;
}

// Parçasını kendi lotuyla alacak partiler: teslim alınan parça eksilerini işin lotuyla kapatmaz, yoksa çıktıları işin lotunda kalırdı. Ana işin
// süren operasyonunun parçası partinin lotuna daha geçmez, eksi eskisi gibi kapanır.
export const lotuylaAlacaklar = (db: Db, t: { uretimEmriId: number | null; statuId: number | null }): Promise<Set<number>> => cozumKapsaminda(db, async () => {
  if (t.uretimEmriId === null || !await sorgular.emirLotAkisinda(db, t.uretimEmriId)) return new Set();
  if (t.statuId !== null && (await surenCiktilar(db, t.uretimEmriId)).has(t.statuId)) return new Set();
  return new Set((await payAlacaklar(db, t.uretimEmriId)).map((p) => p.emirId));
});

// Partiden dönen parça geldiği lota girer; boşalan lotun kartı kapanır. Yoldaki ya da hazırlıktaki parçası olan lot yerinde kalır: teslimi o
// lotun partisiyle yazılmıştır.
// hedefEmirId: yalnız o işin lotundan gelen döner; kardeş partiyle birleştirilen lot yerinde kalır. Hatalı parçanın lotu da kalır: kararı onu
// kendi kartıyla gönderir.
export async function lotuGeriVer(db: Db, g: { partiId: number; kisiId: number; hedefEmirId?: number }): Promise<void> {
  if ((await hataliKolKararlari(db, [g.partiId])).length > 0) return;
  for (const l of await sorgular.bolunerekGelenLotlar(db, g.partiId)) {
    const hedef = await sorgular.etkinRefakatPartisiBul(db, l.ustId);
    if (hedef === null || hedef.uretimLotNo === null || hedef.durum !== 'acik' || hedef.uretimEmriId !== (g.hedefEmirId ?? hedef.uretimEmriId)) continue;
    for (const id of [hedef.id, l.id].sort((x, y) => x - y)) await lotKilitle(db, id);
    const satirlar: { malzemeId: number; konumId: number; partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[] = [];
    const oku = async (): Promise<void> => {
      satirlar.length = 0;
      for (const p of await sorgular.lotPartileri(db, l.id)) for (const b of await sorgular.lotBakiyeleri(db, p.partiId)) satirlar.push({ ...p, konumId: b.konumId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu, miktar: b.miktar });
    };
    await oku();
    await siraliKilitle(db, ...satirlar.map(({ miktar: _miktar, ...x }) => x));
    await oku();
    if (await sorgular.uretimLotuYoldakiTeslimi(db, l.id) !== null || satirlar.some((x) => binde(x.miktar) < 0n)) continue;
    const lot = { id: hedef.id, lotNo: hedef.uretimLotNo, uretimEmriId: hedef.uretimEmriId, malzemeId: hedef.malzemeId };
    for (const x of satirlar) {
      if (binde(x.miktar) <= 0n) continue;
      await lotaDevret(db, g.kisiId, {
        malzemeId: x.malzemeId, konumId: x.konumId, kaynakParti: x.partiId, hedefParti: await lotPartisiSagla(db, g.kisiId, lot, x.malzemeId), miktar: x.miktar, uretimEmriId: hedef.uretimEmriId,
        lotNo: lot.lotNo, statuId: x.statuId, kalite: x.kaliteDurumu,
      });
    }
    await sorgular.bolunenLotuKapat(db, l.id, g.kisiId);
  }
}

const yarimMi = async (db: Db, uretimEmriId: number): Promise<boolean> => (await emirAdimlari(db, [uretimEmriId])).some((a) => a.durum !== 'tamam' && a.durum !== 'iptal');
// Lotun bekleyen kısmı yerine vardı, geri döndü ya da kararı verildi: işinin (katıldıysa katıldığı işin) partileri paylarını şimdi alır.
export async function lotunPaylariniAyir(db: Db, kisiId: number, partiIdler: readonly (number | null)[], kabul: LotKabulu | null = null): Promise<void> {
  const sahipler = new Set<number>();
  for (const id of new Set(partiIdler)) {
    const l = id === null ? null : await sorgular.partininUretimLotu(db, id);
    const lot = l === null ? null : await sorgular.refakatPartisiBul(db, l.id);
    if (lot !== null) sahipler.add(lot.uretimEmriId);
  }
  const isler = [...sahipler];
  for (let i = 0; i < isler.length; i += 1) {
    const partiId = isler[i]!;
    const ust = (await emirlerinKatildigi(db, [partiId])).get(partiId);
    // İptal edilen ya da geri katılan partinin bekleyen lotu. Katılacağı yere kadar yapıp katılanın kartı geçerlidir, parçası lotunda kalır.
    if (ust === undefined ? (await emirDurumlari(db, [partiId])).get(partiId) === 'iptal' : ust.opNo === null || await yarimMi(db, partiId)) {
      await lotuGeriVer(db, { partiId, kisiId, ...(ust === undefined ? {} : { hedefEmirId: ust.emirId }) });
    }
    if (ust !== undefined && !isler.includes(ust.emirId)) isler.push(ust.emirId);
  }
  for (const uretimEmriId of isler.sort((a, b) => a - b)) await partiPaylariniAyir(db, { uretimEmriId, kisiId, kabul });
  await ailedeEksileriKapat(db, kisiId, isler);
}

// Kalite kararı: karar bekleyen ya da kırmızı satırı azalan lotun işi, aynı işlemde partilerinin payını ayırır.
// kabul: reddedilmiş lotu yeniden kabul eden işin serbest bıraktığı; önce onun payıdır.
export const kaliteAkisinda = <T>(db: Db, kisiId: number, yaz: () => Promise<T>, kabul?: (sonuc: T) => LotKabulu): Promise<T> => akistan(db, 'kalite', async () => {
  const sonuc = await yaz();
  const partiler = karariCikanlariAl(db);
  if (partiler.length > 0) {
    await lotunPaylariniAyir(db, kisiId, partiler, kabul?.(sonuc) ?? null);
    const uyarilar = await kabulEdilenleEksiyiKapat(db, kisiId, partiler);
    if (uyarilar.length > 0) return uyariliSonuc(db, sonuc, uyarilar);
  }
  return sonuc;
});
// Cevabında uyarı alanı olan kararda uyarı cevaba eklenir; ötekilerde kararı yazan, işlemin sonunda okur.
const kapanisUyarilari = new WeakMap<Db, string[]>();
export function kapanisUyarilariAl(db: Db): string[] {
  const uyarilar = kapanisUyarilari.get(db) ?? [];
  kapanisUyarilari.delete(db);
  return uyarilar;
}
function uyariliSonuc<T>(db: Db, sonuc: T, uyarilar: readonly string[]): T {
  if (typeof sonuc === 'object' && sonuc !== null && 'uyari' in sonuc && (sonuc.uyari === null || typeof sonuc.uyari === 'string')) {
    return { ...sonuc, uyari: [sonuc.uyari, ...uyarilar].filter((u) => u !== null).join(' ') };
  }
  kapanisUyarilari.set(db, [...kapanisUyarilari.get(db) ?? [], ...uyarilar]);
  return sonuc;
}
