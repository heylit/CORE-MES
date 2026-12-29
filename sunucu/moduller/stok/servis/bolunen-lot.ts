import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import {
  adimdakiPay, bolunmeAileleri, emirAdimlari, emirDurumlari, emirlerinKatildigi, emirMalzemeIhtiyaci, emrinBirlesmisKollari, hataliKolKararlari, uretimEmriOzeti,
} from '../../uretim-emirleri/disari.ts';
import { bolunebilenler, type LotSatiri, partiPaylari } from '../bolunen-lot-kurallar.ts';
import { binde, bindenMetin, ihtiyacToplami } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { RefakatPartisiHam } from '../sorgular.ts';
import { sonrakiEk } from '../uretim-lotu-kurallar.ts';
import { tamBolunenler } from './elle-payi.ts';
import { lotlaEksiyiKapat } from './eksi-kapat.ts';
import { kendiEksisiniKapat } from './kardes-kapanisi.ts';
import { akistan, karariCikanlariAl, siraliKilitle } from './ortak.ts';
import { adimGirdiPayi, adimStatusu, degismeyenParca, ustPayiniGecir } from './uretim.ts';
import { lotaDevret, lotKilitle, lotPartisiSagla, lotuBol } from './uretim-lotu.ts';

type Pay = { malzemeId: number; statuId: number | null; miktar: bigint };
const anahtar = (x: { malzemeId: number; statuId: number | null }): string => `${String(x.malzemeId)}|${String(x.statuId)}`;
const enCok = (a: bigint, b: bigint): bigint => (a > b ? a : b);

// İşin kendi operasyonlarının dışından aldığı parça: hammadde ve önündeki, bu işte yapılmayan operasyonların çıktısı. alan: parçayı ilk isteyen
// iş emri.
async function disaridanGereken(db: Db, uretimEmriId: number): Promise<Map<string, Pay & { alan: number }>> {
  const sonuc = new Map<string, Pay & { alan: number }>();
  const malzemeNo = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  if (malzemeNo === null) return sonuc;
  const adimlar = await emirAdimlari(db, [uretimEmriId]);
  const yapilan = new Set<number>();
  for (const a of adimlar) {
    const s = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo, opNo: a.opNo, uretimEmriId });
    if (s !== null) yapilan.add(s);
  }
  for (const a of adimlar) {
    const adet = await adimdakiPay(db, a.isEmriId, uretimEmriId);
    const kalemler: Pay[] = [...await adimGirdiPayi(db, uretimEmriId, a.isEmriId, adet) ?? []];
    const gecen = await degismeyenParca(db, { uretimEmriId, isEmriId: a.isEmriId }, BigInt(adet) * 1000n);
    if (gecen !== null) kalemler.push(gecen);
    for (const k of kalemler) {
      if (k.statuId !== null && yapilan.has(k.statuId)) continue;
      const eski = sonuc.get(anahtar(k));
      sonuc.set(anahtar(k), { ...k, miktar: enCok(k.miktar, eski?.miktar ?? 0n), alan: eski?.alan ?? a.isEmriId });
    }
  }
  // Hammaddede ölçü, ayrılanınki gibi fireli ihtiyaçtır.
  for (const [malzemeId, miktar] of ihtiyacToplami(((await emirMalzemeIhtiyaci(db, uretimEmriId)) ?? []).map((x) => ({ malzemeId: x.malzemeNo, brut: x.brut })))) {
    const k = { malzemeId, statuId: null, miktar }, eski = sonuc.get(anahtar(k));
    sonuc.set(anahtar(k), { ...k, miktar: enCok(miktar, eski?.miktar ?? 0n), alan: eski?.alan ?? adimlar[0]?.isEmriId ?? 0 });
  }
  return sonuc;
}

interface Parti { emirId: number; adet: number; soyu: number[]; gereken: Map<string, Pay & { alan: number }>; gecen: Map<string, bigint> }
// İşten bölünmüş, parçasını lotundan alacak partiler. Hatalı parçanın kolu payını -H ve -W lotuyla alır; katılan, biten ya da iptal olanın payı düşer.
async function payAlacaklar(db: Db, uretimEmriId: number): Promise<Parti[]> {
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
    const gereken = await disaridanGereken(db, emirId);
    for (const alt of kollar.filter(acik)) {
      for (const [a, k] of await disaridanGereken(db, alt)) {
        const kendi = gereken.get(a);
        // İşlenmiş parçada partinin partisi yalnız ikisinin de dışında yapılanı üstten bekler; ötekini parti kendisi üretir.
        if (kendi !== undefined) gereken.set(a, { ...kendi, miktar: kendi.miktar + k.miktar });
        else if (k.statuId === null) gereken.set(a, k);
      }
    }
    partiler.push({
      emirId, adet: Math.max((await uretimEmriOzeti(db, emirId))?.adet ?? 0, 1), soyu, gereken,
      gecen: new Map((await sorgular.lotlaraGecen(db, soyu)).map((x) => [anahtar(x), binde(x.miktar)])),
    });
  }
  return partiler;
}

type Satir = LotSatiri & { ust: RefakatPartisiHam; kalite: KaliteDurumu };
// İşin (ve ona katılmış kolların) lotları kök önce, kimlik sırasıyla kilitlenir; satırlar ve bekleme nedenleri bakiye kilidinden sonra okunur:
// kilit beklenirken lot yola çıkmış olabilir.
async function lotSatirlari(db: Db, uretimEmriId: number): Promise<Satir[]> {
  const lotlar: RefakatPartisiHam[] = [];
  for (const id of await sorgular.islerinAcikLotlari(db, [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)])) {
    const l = await lotKilitle(db, id);
    if (l !== null && l.uretimLotNo !== null && l.durum === 'acik' && l.birlestigiRefakatPartisiId === null) lotlar.push(l);
  }
  const oku = async () => {
    const satirlar: Omit<Satir, 'yolda' | 'hazirlikta'>[] = [];
    for (const ust of lotlar) for (const p of await sorgular.lotPartileri(db, ust.id)) for (const b of await sorgular.lotBakiyeleri(db, p.partiId)) {
      satirlar.push({ ust, lotId: ust.id, malzemeId: p.malzemeId, partiId: p.partiId, konumId: b.konumId, statuId: b.statuId, kalite: b.kaliteDurumu, miktar: binde(b.miktar) });
    }
    return satirlar;
  };
  await siraliKilitle(db, ...(await oku()).map((x) => ({ malzemeId: x.malzemeId, konumId: x.konumId, partiId: x.partiId, statuId: x.statuId, kaliteDurumu: x.kalite })));
  const hazirlik = new Map<number, number | null>();
  for (const l of await sorgular.birlesmeLotlari(db, lotlar.map((x) => x.id))) hazirlik.set(l.id, l.toplamaId === null ? null : (await sorgular.toplamaHedefi(db, l.toplamaId))?.konumId ?? null);
  const satirlar: Satir[] = [];
  for (const x of await oku()) {
    satirlar.push({ ...x, yolda: binde(await sorgular.yoldaAyrilan(db, x.malzemeId, x.konumId, x.partiId, x.statuId, x.kalite)), hazirlikta: hazirlik.get(x.lotId) === x.konumId });
  }
  return satirlar;
}

const HARF_BITTI = 'Lotun harf eki bitti; partinin payı işin lotunda kaldı.';
// Payın geçişi: partinin bu lottan doğmuş açık lotu varsa ona, yoksa yeni harfle. bekleyen: partinin sonradan alacağı kadarı; kart adedi
// değişmediğinden kart ilk açılışta payın bütününü yazar.
async function lotaGecir(db: Db, kisiId: number, x: Satir, emirId: number, miktar: bigint, bekleyen: bigint): Promise<boolean> {
  const kendi = await sorgular.lottanDoganLot(db, x.lotId, emirId);
  if (kendi !== null) {
    const lot = (await lotKilitle(db, kendi))!;
    const hedef = { id: lot.id, lotNo: lot.uretimLotNo!, uretimEmriId: emirId, malzemeId: lot.malzemeId };
    await lotaDevret(db, kisiId, {
      malzemeId: x.malzemeId, konumId: x.konumId, kaynakParti: x.partiId, hedefParti: await lotPartisiSagla(db, kisiId, hedef, x.malzemeId), miktar: bindenMetin(miktar),
      uretimEmriId: emirId, lotNo: hedef.lotNo, statuId: x.statuId, kalite: x.kalite,
    });
    return true;
  }
  const kok = await sorgular.kokSayaclariKilitle(db, (await sorgular.lotunKoku(db, x.lotId)) ?? x.lotId);
  if (kok === null || !sonrakiEk(kok, 'bolme').tamam) {
    await denetimYaz(db, {
      kisiId, yontem: 'POST', yol: '/stok/uretim-lotlari/bolunen-is', parametre: {}, modul: 'stok', govde: { lot: x.ust.uretimLotNo, uretimEmriId: emirId, miktar: bindenMetin(miktar), neden: HARF_BITTI },
    });
    return false;
  }
  await lotuBol(db, kisiId, x.ust, { malzemeId: x.malzemeId, partiId: x.partiId, konumId: x.konumId, statuId: x.statuId, kalite: x.kalite, miktar }, emirId, miktar + bekleyen);
  return true;
}

// Bölünen işin partileri paylarını işin lotundan alır. Aynı olay iki kez gelirse ikinci kez ayrılmaz: pay, partinin lotuna geçenden hesaplanır.
// bolme: iş şimdi bölünüyor, var olan pay hemen ayrılır; öteki olaylarda işlenmiş parça, ana iş o operasyonu bitirince geçer.
export async function partiPaylariniAyir(db: Db, g: { uretimEmriId: number; kisiId: number; bolme?: boolean }): Promise<void> {
  if (!await sorgular.emirLotAkisinda(db, g.uretimEmriId)) return;
  const partiler = await payAlacaklar(db, g.uretimEmriId);
  if (partiler.length === 0) return;
  for (const p of partiler) await sorgular.emirAkisiYaz(db, p.emirId, g.kisiId);
  const hepsi = (await bolunmeAileleri(db, [g.uretimEmriId], true)).find((x) => x.id === g.uretimEmriId)?.ustKayit === true;
  const suren = g.bolme === true ? new Set<number>() : await surenCiktilar(db, g.uretimEmriId);
  const kalan = (p: Parti, a: string): bigint => (p.gereken.get(a)?.miktar ?? 0n) - (p.gecen.get(a) ?? 0n);
  if (g.bolme !== true) {
    for (const p of partiler) {
      for (const k of p.gereken.values()) {
        if (k.statuId === null || suren.has(k.statuId) || kalan(p, anahtar(k)) <= 0n) continue;
        await ustPayiniGecir(db, { uretimEmriId: p.emirId, isEmriId: k.alan, kisiId: g.kisiId }, [{ malzemeId: k.malzemeId, statuId: k.statuId, miktar: k.miktar }]);
      }
    }
  }
  const bosta = bolunebilenler(await lotSatirlari(db, g.uretimEmriId)).filter((x) => x.statuId === null || !suren.has(x.statuId));
  const tam = await tamBolunenler(db, [g.uretimEmriId, ...partiler.map((p) => p.emirId)], [...new Set(bosta.map((x) => x.malzemeId))]);
  const alanlar: { emirId: number; satir: Satir }[] = [];
  for (const a of new Set(bosta.map(anahtar))) {
    const halin = bosta.filter((x) => anahtar(x) === a);
    const paylar = partiPaylari(halin.reduce((t, x) => t + x.bosta, 0n), partiler.map((p) => ({ kalan: kalan(p, a), adet: p.adet })), { hepsi, tam: tam(halin[0]!.malzemeId) });
    for (const [i, p] of partiler.entries()) {
      let pay = paylar[i]!;
      const bekleyen = enCok(kalan(p, a) - pay, 0n);
      for (const x of halin) {
        const n = pay < x.bosta ? pay : x.bosta;
        if (n <= 0n) continue;
        if (!await lotaGecir(db, g.kisiId, x, p.emirId, n, bekleyen)) continue;
        x.bosta -= n;
        pay -= n;
        if (g.bolme !== true && x.kalite === 'serbest') alanlar.push({ emirId: p.emirId, satir: x });
      }
    }
  }
  for (const { emirId, satir: x } of alanlar) {
    const lotId = await sorgular.lottanDoganLot(db, x.lotId, emirId);
    for (const p of lotId === null ? [] : await sorgular.lotPartileri(db, lotId)) {
      if (p.malzemeId === x.malzemeId) await lotlaEksiyiKapat(db, g.kisiId, { uretimEmriId: emirId, malzemeId: x.malzemeId, statuId: x.statuId, partiId: p.partiId, konumId: x.konumId });
    }
  }
  if (g.bolme !== true) for (const p of partiler) if (p.soyu.length > 1) await partiPaylariniAyir(db, { uretimEmriId: p.emirId, kisiId: g.kisiId });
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
export async function lotuylaAlacaklar(db: Db, t: { uretimEmriId: number | null; statuId: number | null }): Promise<Set<number>> {
  if (t.uretimEmriId === null || !await sorgular.emirLotAkisinda(db, t.uretimEmriId)) return new Set();
  if (t.statuId !== null && (await surenCiktilar(db, t.uretimEmriId)).has(t.statuId)) return new Set();
  return new Set((await payAlacaklar(db, t.uretimEmriId)).map((p) => p.emirId));
}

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

// Lotun bekleyen kısmı yerine vardı, geri döndü ya da kararı verildi: işinin (katıldıysa katıldığı işin) partileri paylarını şimdi alır.
export async function lotunPaylariniAyir(db: Db, kisiId: number, partiIdler: readonly (number | null)[]): Promise<void> {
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
    // Geri katılan ya da iptal edilen partinin bekleyen lotu.
    if (ust !== undefined && ust.opNo === null) await lotuGeriVer(db, { partiId, kisiId, hedefEmirId: ust.emirId });
    else if ((await emirDurumlari(db, [partiId])).get(partiId) === 'iptal') await lotuGeriVer(db, { partiId, kisiId });
    if (ust !== undefined && !isler.includes(ust.emirId)) isler.push(ust.emirId);
  }
  for (const uretimEmriId of isler.sort((a, b) => a - b)) await partiPaylariniAyir(db, { uretimEmriId, kisiId });
  await kendiEksisiniKapat(db, kisiId, isler);
}

// Kalite kararı: karar bekleyen satırı azalan lotun işi, aynı işlemde partilerinin payını ayırır.
export const kaliteAkisinda = <T>(db: Db, kisiId: number, yaz: () => Promise<T>): Promise<T> => akistan(db, 'kalite', async () => {
  const sonuc = await yaz();
  const partiler = karariCikanlariAl(db);
  if (partiler.length > 0) await lotunPaylariniAyir(db, kisiId, partiler);
  return sonuc;
});
