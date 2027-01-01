import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { planlamaUstleri } from '../../uretim-emirleri/disari.ts';
import { kullanilabilirMi } from '../alis-sirasi-kurallar.ts';
import { ayniSatir, BIRLIKTE_TUTULDU, payAyrimi, payBolustur, payKalemleri, type GirdiPayi, type KarmaPay, type LotSatiri, type PayKalemi, YUVARLAMA } from '../hatali-pay-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { hataliParcaLotuMu } from '../malzeme-karti-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { ayrilaniBirak } from './ayrilan-birak.ts';
import { kokeni, malzemeAdlari, takilanKokenleri, takilanlar, takilanPartiyeDondu, takilanYok } from './takilan-pay.ts';
import { kaliteDegistir } from './hareket.ts';
import { ayrilanKirmizidanMi, takilaniKirmizida } from './lot-reddi.ts';
import { ayrilanaKalan } from './miras.ts';
import { partiRevizyonu, siraliKilitle, uretimPartisi } from './ortak.ts';
import { hataliKaydi, tutmaHareketiniYaz, tutmayiDevret } from './tutan.ts';
import { adimGirdiPayi, degismeyenParca, reworktekiGirdiPayi, reworktekiParcaPayi } from './uretim.ts';
import { lotaDevret, lotPartisiSagla } from './uretim-lotu.ts';
import { lotlarinRedPaylari } from './uygunsuzluk-karari.ts';

// 5349: hatalı parça ayrılınca girdi payı kaynak lottan -H'nin kendi partisine geçer ve orada karar bekler. Kararda ve geri almada pay önce
// kaynağına, ayrıldığı yere ve kaliteye döner; ardından düşüm hiç ayrılmamış gibi işler, hammadde iki kez düşemez.
// "Payı ayrıldı mı" bakiyeden okunmaz (red parça sonradan çıkabilir): -H'nin partisi yalnız pay taşınınca açılır.
interface LotUcu { id: number; lotNo: string; uretimEmriId: number }
// 5563: payı hatalı kaydı tutar; bölünen kaydınki eskisinden devralınır.
interface HataliTutmasi { kayitId: number; eskiKayitId?: number }
export const hataliTutmasiniYaz = (db: Db, { kayitId, eskiKayitId, ...h }: HataliTutmasi & { hareketId: number; kisiId: number }): Promise<boolean> =>
  (eskiKayitId === undefined ? tutmaHareketiniYaz(db, { ...hataliKaydi(kayitId), olay: 'tut', ...h }) : tutmayiDevret(db, { ...h, eski: hataliKaydi(eskiKayitId), yeni: hataliKaydi(kayitId) }));

export const hataliPayiYok = (lotNo: string, kaynakNo: string): string => `${lotNo} stoksuz doğdu: ${kaynakNo} lotunun bu istasyonda boşta parçası yok.`;

// takilan: ana parçanın lotundan gelmeyen kalemin döndüğü lot; lotsuz partide lot null.
export type DonenPay = PayKalemi & { takilan?: { lot: LotUcu | null } };

export async function kaynakSatirlari(db: Db, lotId: number, konumId: number | null) {
  const satirlar = [];
  for (const p of await sorgular.lotPartileri(db, lotId)) {
    for (const b of await sorgular.lotBakiyeleri(db, p.partiId)) {
      if (konumId !== null && b.konumId !== konumId) continue;
      const kaliteDurumu = b.kaliteDurumu as KaliteDurumu;
      const yolda = binde(await sorgular.yoldaAyrilan(db, p.malzemeId, b.konumId, p.partiId, b.statuId, kaliteDurumu));
      satirlar.push({ ...p, konumId: b.konumId, statuId: b.statuId, kaliteDurumu, miktar: binde(b.miktar) - yolda });
    }
  }
  return satirlar;
}

// Kalemler hedef lotun kendi partisine aynı yer ve statüde geçer; hedef kalite verilmezse kaynağınki kalır.
export async function payiLotaTasi(db: Db, kisiId: number, hedef: LotUcu, kalemler: readonly PayKalemi[], { aciklama, tutan, ...ek }: { hedefKalite?: KaliteDurumu; payKendi?: number; aciklama?: string; tutan?: HataliTutmasi } = {}, takilan: readonly PayKalemi[] = []): Promise<void> {
  await siraliKilitle(db, ...kalemler.map((t) => ({ malzemeId: t.malzemeId, konumId: t.konumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: t.kalite })));
  const partiler = new Map<number, number>((await sorgular.lotPartileri(db, hedef.id)).map((p) => [p.malzemeId, p.partiId]));
  for (const t of kalemler) {
    // Lotun numarasını ilk malzemenin partisi taşır; ötekiler kendi numarasını alır.
    const hedefParti = partiler.get(t.malzemeId) ?? (partiler.size > 0 ? await uretimPartisi(db, { malzemeId: t.malzemeId, uretimEmriId: hedef.uretimEmriId, refakatPartisiId: hedef.id, kisiId }) : await sorgular.lotPartisiAc(db, {
      malzemeId: t.malzemeId, uretimEmriId: hedef.uretimEmriId, refakatPartisiId: hedef.id, kisiId, lotNo: hedef.lotNo, parcaRevizyonu: await partiRevizyonu(db, t.malzemeId),
    }));
    partiler.set(t.malzemeId, hedefParti);
    const hareketId = await lotaDevret(db, kisiId, {
      malzemeId: t.malzemeId, konumId: t.konumId, kaynakParti: t.partiId, hedefParti, miktar: bindenMetin(t.miktar), uretimEmriId: hedef.uretimEmriId,
      aciklama: aciklama ?? `Üretim lotu ${hedef.lotNo}${takilan.includes(t) ? BIRLIKTE_TUTULDU : ''}`, statuId: t.statuId, kalite: t.kalite, ...ek,
    });
    if (tutan !== undefined) await hataliTutmasiniYaz(db, { ...tutan, hareketId, kisiId });
  }
}

// Adımdaki parçanın stoktaki karşılığı: sayımda düşecek girdi ve adımın hâlini değiştirmeden geçirdiği parça (sayım ona hareket yazmaz, parça
// yine oradadır). Adımın girdisi çözülemiyorsa null.
export async function adimdakiParcaPayi(db: Db, uretimEmriId: number, isEmriId: number, adet: number): Promise<GirdiPayi[] | null> {
  const pay = await adimGirdiPayi(db, uretimEmriId, isEmriId, adet);
  if (pay === null) return null;
  const gecen = await degismeyenParca(db, { uretimEmriId, isEmriId }, BigInt(adet) * 1000n, true);
  return gecen === null || pay.some((k) => k.malzemeId === gecen.malzemeId) ? pay : [...pay, gecen];
}

// Lotun bu istasyonda, yoksa bulunduğu yerde boşta duran satırlarından adımın girdi payı. Adımın girdisi çözülemiyorsa null (stok tutulmayan iş), yetmiyorsa eksik.
export async function girdiPayi(db: Db, g: { kaynakId: number; uretimEmriId: number; isEmriId: number; adet: number; konumId: number | null; kirmizi?: boolean | KarmaPay | null; yedek?: readonly LotSatiri[] }): Promise<{ secim: ReturnType<typeof payKalemleri>; otekiler: GirdiPayi[] } | null> {
  let pay = await adimdakiParcaPayi(db, g.uretimEmriId, g.isEmriId, g.adet) ?? await reworktekiParcaPayi(db, g.uretimEmriId, g.isEmriId, g.adet);
  if (pay === null) return null;
  const partiler = await sorgular.lotPartileri(db, g.kaynakId), malzemeler = new Set(partiler.map((p) => p.malzemeId));
  const satirlar = await kaynakSatirlari(db, g.kaynakId, null), donen = (await sorgular.islemdeDonenler(db, partiler.map((p) => p.partiId))).map((d) => ({ ...d, miktar: binde(d.miktar) }));
  // Rework'ün ara adımında takılan malzeme parçayla aynı lottadır, adımın payında görünmez.
  const parcaninki = pay;
  pay = [...pay, ...(await reworktekiGirdiPayi(db, g.uretimEmriId, g.isEmriId, g.adet)).filter((k) => malzemeler.has(k.malzemeId) && !parcaninki.some((x) => x.malzemeId === k.malzemeId && x.statuId === k.statuId)
    && satirlar.some((r) => r.malzemeId === k.malzemeId && r.statuId === k.statuId && r.miktar >= k.miktar))];
  const burada = satirlar.filter((b) => g.konumId === null || b.konumId === g.konumId || donen.some((d) => ayniSatir(d, b)));
  const ayrim = payAyrimi(pay, satirlar, malzemeler), kendi: GirdiPayi[] = [], elde = [...burada, ...(g.yedek ?? [])], yayilan = g.kirmizi != null && typeof g.kirmizi !== 'boolean';
  // Payın hangi kaliteden alınacağı biliniyorsa kalan da o kaliteden okunur; iki kaliteye yayılan payınki iki satırın toplamıdır.
  const kalani = (k: GirdiPayi): bigint => {
    const enCok = (uygun: (b: LotSatiri) => boolean): bigint => elde.reduce((m, b) => (b.malzemeId === k.malzemeId && b.statuId === k.statuId && uygun(b) && b.miktar > m ? b.miktar : m), 0n);
    const [kirmizisi, sagi] = [enCok((b) => b.kaliteDurumu === 'red'), enCok((b) => kullanilabilirMi(b.kaliteDurumu))];
    if (yayilan) return kirmizisi + sagi;
    // Kalitesi bilinmeyen payda sağlam yoksa ya da yalnız artığı kaldıysa parça kırmızı satırdadır, artık da onundur (5770).
    if (g.kirmizi == null) return kirmizisi === 0n || sagi > YUVARLAMA || sagi >= k.miktar ? sagi : kirmizisi + sagi;
    const kendisi = (b: LotSatiri): boolean => (g.kirmizi === true ? b.kaliteDurumu === 'red' : kullanilabilirMi(b.kaliteDurumu));
    // Lotta öteki kaliteden yalnız bölünme artığı kaldıysa o da bu parçanındır.
    const otekiler = burada.reduce((t, b) => (b.malzemeId === k.malzemeId && b.statuId === k.statuId && b.kaliteDurumu !== 'karar_bekliyor' && !kendisi(b) ? t + b.miktar : t), 0n);
    // Aranan kaliteden yalnız artık kaldıysa parça lotun öteki kalitesindedir.
    const kendinden = enCok(kendisi);
    if (kendinden <= YUVARLAMA && kendinden < k.miktar) return kendinden + burada.reduce((m, b) => (b.malzemeId === k.malzemeId && b.statuId === k.statuId && b.kaliteDurumu !== 'karar_bekliyor' && !kendisi(b) && b.miktar > m ? b.miktar : m), 0n);
    return kendinden + (otekiler <= YUVARLAMA ? otekiler : 0n);
  };
  for (const k of ayrim.kendi) kendi.push({ ...k, miktar: await ayrilanaKalan(db, g, k, kalani(k)) ?? k.miktar });
  const secim = payKalemleri(kendi, burada, malzemeler, donen, g.kirmizi, g.yedek);
  // Fasondan dönüp istasyona taşınmadan sayılan parça kabul yerinde durur: pay orada bulunmazsa reddi kırmızıya çevrilecek parçayı bulamaz.
  return { secim: 'eksik' in secim ? payKalemleri(kendi, satirlar, malzemeler, donen, g.kirmizi, g.yedek) : secim, otekiler: ayrim.takilan };
}

// Üretim lotu akışında bölünmüş işin kabul edilmiş parçası kendi lotunda, kararı bekleyen kırmızısı üst işin lotundadır; seçilen lot birini tutar.
// Üst işin lotundan yalnız kırmızı alınır: oradaki sağlam parça üst işindir.
async function otekiLotlari(db: Db, uretimEmriId: number, kaynakId: number, konumId: number): Promise<LotSatiri[]> {
  const satirlar: LotSatiri[] = [];
  for (const [emirler, ustun] of [[[uretimEmriId], false], [(await planlamaUstleri(db, uretimEmriId)).map((u) => u.emirId), true]] as const) {
    if (emirler.length === 0) continue;
    for (const id of await sorgular.konumdakiEmirLotlari(db, [...emirler], konumId)) {
      const no = id === kaynakId ? null : (await sorgular.etkinRefakatPartisiBul(db, id))?.uretimLotNo ?? null;
      if (no === null || hataliParcaLotuMu(no)) continue;
      satirlar.push(...(await kaynakSatirlari(db, id, konumId)).filter((x) => !ustun || x.kaliteDurumu === 'red'));
    }
  }
  return satirlar;
}

// Hatalı ayrılırken. Pay yoksa kayıt durmaz: -H stoksuz doğar, neden söylenir ve iz kalır; karar o parçada bugünkü yoldan yürür.
export async function payAyir(
  db: Db, g: { kisiId: number; uretimEmriId: number; isEmriId: number; istasyonId: number; adet: number; hataliKaydiId: number | null; hedefEmirId?: number; karar?: 'red' | null }, kaynak: { id: number; lotNo: string }, hatali: LotUcu,
): Promise<string | null> {
  const konumId = await sorgular.istasyonKonumu(db, g.istasyonId);
  if (konumId === null) return null;
  const kirmizi = g.hataliKaydiId === null ? null : await ayrilanKirmizidanMi(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konumId, kayitId: g.hataliKaydiId });
  const payi = async () => girdiPayi(db, { kaynakId: kaynak.id, uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, adet: g.adet, konumId, kirmizi, yedek: kirmizi === null ? [] : await otekiLotlari(db, g.uretimEmriId, kaynak.id, konumId) });
  let bulunan = await payi();
  // Paysız doğmuş -H payını sonradan alıyor: ayrılırken yerinde bekletilen parça bırakılmazsa lotun sağlamı da -H'ye geçer.
  if (bulunan !== null && 'kalemler' in bulunan.secim && g.hataliKaydiId !== null && await ayrilaniBirak(db, { ...g, kayitId: g.hataliKaydiId })) bulunan = await payi();
  if (bulunan === null) return null;
  const { secim: pay, otekiler } = bulunan;
  if ('kalemler' in pay) {
    // Ayrılan parça artık hatalının işinindir (5247).
    const yer = { ...g, konumId };
    const [ana] = pay.kalemler, kirmizida = ana !== undefined && otekiler.length > 0 && pay.kalemler.every((k) => k.kalite === 'red') ? await takilaniKirmizida(db, yer, ana) : () => false;
    const serbestten = otekiler.filter((k) => !kirmizida(k));
    let takilan = ana === undefined ? { kalemler: [], yetmeyen: [] } : await takilanlar(db, yer, serbestten);
    if (takilan.kalemler.length > 0) {
      // Lotsuz malzemeyi başka işler de alır: satırlar birlikte kilitlenir, seçim kilitten sonra yinelenir.
      await siraliKilitle(db, ...[...pay.kalemler, ...takilan.kalemler].map((t) => ({ malzemeId: t.malzemeId, konumId: t.konumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: t.kalite })));
      takilan = await takilanlar(db, yer, serbestten);
    }
    await payiLotaTasi(db, g.kisiId, hatali, [...pay.kalemler, ...takilan.kalemler], { hedefKalite: g.karar === 'red' ? 'red' : 'karar_bekliyor', ...(g.hedefEmirId === undefined ? {} : { payKendi: g.hedefEmirId }), ...(g.hataliKaydiId === null ? {} : { tutan: { kayitId: g.hataliKaydiId } }) }, takilan.kalemler);
    if (takilan.yetmeyen.length === 0) return null;
    await denetimYaz(db, {
      kisiId: g.kisiId, yontem: 'POST', yol: '/stok/uretim-lotlari/hatali-payi', parametre: {}, modul: 'stok',
      govde: { hataliKaydiId: g.hataliKaydiId, lot: hatali.lotNo, malzemeler: takilan.yetmeyen, neden: 'takılan malzeme istasyonda yetmiyor, ayrılmadı' },
    });
    return takilanYok(hatali.lotNo, await malzemeAdlari(db, takilan.yetmeyen));
  }
  await denetimYaz(db, {
    kisiId: g.kisiId, yontem: 'POST', yol: '/stok/uretim-lotlari/hatali-payi', parametre: {}, modul: 'stok',
    govde: { hataliKaydiId: g.hataliKaydiId, lot: hatali.lotNo, ustLot: kaynak.lotNo, malzemeId: pay.eksik, neden: 'üst lotta boşta pay yok, -H stoksuz' },
  });
  return hataliPayiYok(hatali.lotNo, kaynak.lotNo);
}

// Aynı lotun kalemleri, parçanın durduğu yerlere adet payıyla döner; artanı olduğu yerde kalır. Sonuç yer başına kalemlerdir.
export async function payiYereTasi(db: Db, kisiId: number, lot: { lotNo: string; uretimEmriId: number }, kalemler: readonly PayKalemi[], yerler: readonly { konumId: number; adet: number }[], adet: number): Promise<{ konumId: number; kalemler: PayKalemi[] }[]> {
  await siraliKilitle(db, ...kalemler.flatMap((t) => [t.konumId, ...yerler.map((y) => y.konumId)].map((konumId) => ({ malzemeId: t.malzemeId, konumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: t.kalite }))));
  const kalan = kalemler.map((t) => ({ ...t }));
  const sonuc: { konumId: number; kalemler: PayKalemi[] }[] = [];
  for (const y of yerler) {
    const giden: PayKalemi[] = [];
    for (const [i, t] of kalemler.entries()) {
      const miktar = (t.miktar * BigInt(y.adet)) / BigInt(adet);
      if (miktar <= 0n) continue;
      await lotaDevret(db, kisiId, {
        malzemeId: t.malzemeId, konumId: t.konumId, hedefKonumId: y.konumId, kaynakParti: t.partiId, hedefParti: t.partiId, miktar: bindenMetin(miktar), uretimEmriId: lot.uretimEmriId,
        aciklama: `Kalite kararı · ${lot.lotNo}`, statuId: t.statuId, kalite: t.kalite,
      });
      kalan[i]!.miktar -= miktar;
      giden.push({ ...t, konumId: y.konumId, miktar });
    }
    if (giden.length > 0) sonuc.push({ konumId: y.konumId, kalemler: giden });
  }
  const yerinde = kalan.filter((t) => t.miktar > 0n);
  return yerinde.length === 0 ? sonuc : [...sonuc, { konumId: yerinde[0]!.konumId, kalemler: yerinde }];
}

// -H'de duran pay (karar bekleyen satırlar).
export async function duranPay(db: Db, hataliId: number): Promise<PayKalemi[]> {
  const kalemler: PayKalemi[] = [];
  for (const p of await sorgular.lotPartileri(db, hataliId)) {
    for (const b of await sorgular.lotBakiyeleri(db, p.partiId)) {
      if (binde(b.miktar) > 0n) kalemler.push({ ...p, konumId: b.konumId, statuId: b.statuId, kalite: b.kaliteDurumu as KaliteDurumu, miktar: binde(b.miktar) });
    }
  }
  return kalemler;
}

// Pay kaynak lotun bugünkü numarasına ve ayrıldığı kaliteye döner. konumId kararın düşümünü yazacağı yerdir (parçanın istasyonu); verilmezse pay
// ayrıldığı yere döner. Parça kaliteye alınmışsa defterde önce oraya geri gelir, artı ile eksi ayrı yerde kalmaz. Dönen satırlar kaynaktaki
// yerleridir (rework payı onlardan alınır); payı ayrılmamış lotta boş.
export async function payGeriKoy(db: Db, kisiId: number, hataliId: number, kaynak: LotUcu & { malzemeId: number }, konumId: number | null = null): Promise<{ donen: DonenPay[]; uyarilar: string[] }> {
  const duran = await duranPay(db, hataliId);
  if (duran.length === 0) return { donen: [], uyarilar: [] };
  const takilan = await takilanKokenleri(db, hataliId, kaynak.id), uyarilar: string[] = [];
  const kokenler = await sorgular.hataliPayiKokeni(db, hataliId), kayitId = await sorgular.lotunHataliKaydi(db, hataliId);
  const haller = await sorgular.hataliPayininHalleri(db, hataliId);
  const donusler = duran.flatMap((t) => {
    const kokleri = kokenler.filter((k) => k.malzemeId === t.malzemeId && k.statuId === t.statuId), [koken] = kokleri;
    const donus = (miktar: bigint, hedefKalite: KaliteDurumu) => ({ ...t, miktar, hedefKonumId: kokeni(takilan, t)?.konumId ?? konumId ?? koken?.konumId ?? t.konumId, hedefKalite });
    if (new Set(kokleri.map((k) => k.kalite)).size < 2) return [donus(t.miktar, koken?.kalite ?? 'serbest')];
    // Pay birden çok kaliteden ayrılmış (5686, 5733): önce kırmızısı, sonra şartlısı döner, aynı parçanın öteki satırı ve öteki lotu kalanını alır.
    let artan = t.miktar;
    const parcalar = (['red', 'sartli'] as const).flatMap((kalite) => {
      const hal = haller.find((k) => k.malzemeId === t.malzemeId && k.statuId === t.statuId && k.kalite === kalite);
      const kalan = hal === undefined ? 0n : binde(hal.miktar), al = kalan <= 0n ? 0n : kalan < artan ? kalan : artan;
      if (hal !== undefined) hal.miktar = bindenMetin(kalan - al);
      artan -= al;
      return [donus(al, kalite)];
    });
    return [...parcalar, donus(artan, kokleri.find((k) => k.kalite !== 'red' && k.kalite !== 'sartli')?.kalite ?? (kokleri.some((k) => k.kalite === 'sartli') ? 'sartli' : 'red'))].filter((d) => d.miktar > 0n);
  });
  await siraliKilitle(db, ...duran.map((t) => ({ malzemeId: t.malzemeId, konumId: t.konumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: t.kalite })));
  const donen: DonenPay[] = [];
  // Ana parça önce: yerini ve ilerlemesini okuyanlar ilk kaleme bakar.
  for (const t of [...donusler.filter((d) => kokeni(takilan, d) === undefined), ...donusler.filter((d) => kokeni(takilan, d) !== undefined)]) {
    const oteki = kokeni(takilan, t), hedef = oteki === undefined ? kaynak : oteki.lot, uretimEmriId = hedef?.uretimEmriId ?? kaynak.uretimEmriId, aciklama = `Kalite kararı · ${hedef?.lotNo ?? kaynak.lotNo}`;
    const partiId = hedef === null ? oteki!.partiId : await lotPartisiSagla(db, kisiId, hedef, t.malzemeId);
    if (oteki !== undefined && oteki.kapanan !== null) uyarilar.push(takilanPartiyeDondu((await malzemeAdlari(db, [t.malzemeId]))[0]!, oteki.kapanan));
    // Kararın kalitesi parçanın durduğu yerde yazılır: başka istasyonda duran önce kendi hâliyle oraya gider.
    if (t.hedefKonumId !== t.konumId) await lotaDevret(db, kisiId, {
      malzemeId: t.malzemeId, konumId: t.konumId, hedefKonumId: t.hedefKonumId, kaynakParti: t.partiId, hedefParti: t.partiId, miktar: bindenMetin(t.miktar), uretimEmriId,
      aciklama, statuId: t.statuId, kalite: t.kalite,
    });
    const hareketId = await lotaDevret(db, kisiId, {
      malzemeId: t.malzemeId, konumId: t.hedefKonumId, kaynakParti: t.partiId, hedefParti: partiId, miktar: bindenMetin(t.miktar), uretimEmriId,
      aciklama, statuId: t.statuId, kalite: t.kalite, hedefKalite: t.hedefKalite,
    });
    if (kayitId !== null) await tutmaHareketiniYaz(db, { ...hataliKaydi(kayitId), olay: 'birak', hareketId, kisiId });
    const onceki = donen.find((d) => d.partiId === partiId && d.statuId === t.statuId && d.konumId === t.hedefKonumId && d.kalite === t.hedefKalite);
    if (onceki !== undefined) onceki.miktar += t.miktar;
    else donen.push({ malzemeId: t.malzemeId, statuId: t.statuId, miktar: t.miktar, partiId, konumId: t.hedefKonumId, kalite: t.hedefKalite, ...(oteki === undefined ? {} : { takilan: { lot: hedef } }) });
  }
  return { donen, uyarilar };
}

// 5620: hatalı parça ayrılırken onu tutan uygunsuzluk, parça kararını beklerken bırakan kararla kapanmış olabilir. Kapanış yalnız lotta duranı bırakır;
// ayrılan pay dönünce kırmızılığının nedeni kalmamıştır, kararın hâliyle bırakılır. Açık ya da bırakmayan kararla kapanmış kaydın ve başka nedenle kırmızının parçası kalır.
// Kapanışta lotta bırakılmamış parça varsa ayrılan da onlarla kalır; yeni uygunsuzlukla sorulur.
export async function kapanmisUygunsuzlugunuBirak(db: Db, kisiId: number, donen: readonly DonenPay[], g: { uretimEmriId: number; hedef: 'serbest' | 'sartli'; aciklama: string }): Promise<DonenPay[]> {
  const kirmizilar = donen.filter((d) => d.kalite === 'red');
  if (kirmizilar.length === 0) return [...donen];
  const redler = await lotlarinRedPaylari(db, kirmizilar.map((d) => d.partiId)), sonuc: DonenPay[] = donen.filter((d) => d.kalite !== 'red');
  for (const d of kirmizilar) {
    const { paylar, birakan } = redler.get(d.partiId)!;
    const kapanmis = paylar.filter((p) => p.tur === 'uygunsuzluk' && p.onceki !== 'karar_bekliyor' && p.turetilen === undefined && p.konumId === d.konumId && p.statuId === d.statuId && p.sahip !== null && birakan?.has(p.sahip) === true)
      .reduce((t, p) => t + p.miktar, 0n);
    const miktar = kapanmis > d.miktar ? 0n : kapanmis;
    if (miktar > 0n) {
      await kaliteDegistir(db, kisiId, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.statuId, kaynak: 'red', hedef: g.hedef, miktar, uretimEmriId: g.uretimEmriId, aciklama: g.aciklama });
      sonuc.push({ ...d, miktar, kalite: g.hedef });
    }
    if (miktar < d.miktar) sonuc.push({ ...d, miktar: d.miktar - miktar });
  }
  return sonuc;
}

// Yalnız parçanın kendisi şartlı olur, ona takılan değil (yeniden işlenen parçada ikisi aynı lottadır); dönenin kalan miktarı kadar, lotun öteki serbesti değişmez.
export async function donenleriSartliYap(db: Db, kisiId: number, lot: LotUcu & { malzemeId: number }, donen: readonly DonenPay[], kalan: readonly bigint[]): Promise<DonenPay[]> {
  const sonuc: DonenPay[] = [], islenmisVar = donen.some((t) => t.malzemeId === lot.malzemeId && t.statuId !== null);
  const kendisi = (t: DonenPay): boolean => t.takilan === undefined && t.malzemeId === lot.malzemeId && (t.statuId !== null || !islenmisVar);
  for (const [i, t] of donen.entries()) {
    const miktar = kalan[i] ?? 0n;
    if (!kendisi(t) || t.kalite !== 'serbest' || miktar <= 0n) { sonuc.push(t); continue; }
    await kaliteDegistir(db, kisiId, {
      malzemeId: t.malzemeId, konumId: t.konumId, partiId: t.partiId, statuId: t.statuId, kaynak: 'serbest', hedef: 'sartli', miktar, uretimEmriId: lot.uretimEmriId, aciklama: `Kalite kararı şartlı kabul · ${lot.lotNo}`,
    });
    sonuc.push({ ...t, kalite: 'sartli', miktar });
  }
  return sonuc;
}

// Red: parça -H'de kalır, serbest görünmez.
export async function payReddet(db: Db, kisiId: number, hatali: LotUcu): Promise<void> {
  const kayitId = await sorgular.lotunHataliKaydi(db, hatali.id);
  for (const t of await duranPay(db, hatali.id)) {
    if (t.kalite === 'red') continue;
    const hareketId = await kaliteDegistir(db, kisiId, {
      malzemeId: t.malzemeId, konumId: t.konumId, partiId: t.partiId, statuId: t.statuId, kaynak: t.kalite, hedef: 'red', miktar: t.miktar, uretimEmriId: hatali.uretimEmriId, aciklama: `Kalite kararı red · ${hatali.lotNo}`,
    });
    if (kayitId !== null) await tutmaHareketiniYaz(db, { ...hataliKaydi(kayitId), olay: 'tut', hareketId, kisiId });
  }
}

// Bir kısmına karar: kalitenin elindeki parça kararı alandır, ayrılanın payı önce oradan dolar.
type BolunenUc = LotUcu & { adet: number; kayitId: number };
export async function payBol(db: Db, kisiId: number, eskiId: number, eskiKayitId: number, ayrilan: BolunenUc, kalan: BolunenUc): Promise<void> {
  const kokenler = await sorgular.hataliPayiKokeni(db, eskiId);
  const yerinde = (t: PayKalemi): boolean => kokenler.some((k) => k.malzemeId === t.malzemeId && k.statuId === t.statuId && k.konumId === t.konumId);
  const duran = [...await duranPay(db, eskiId)].sort((a, b) => Number(yerinde(a)) - Number(yerinde(b)));
  const pay = payBolustur(duran, ayrilan.adet, kalan.adet);
  for (const [uc, kalemler] of [[ayrilan, pay.ayrilan], [kalan, pay.kalan]] as const) await payiLotaTasi(db, kisiId, uc, kalemler, { tutan: { kayitId: uc.kayitId, eskiKayitId } });
}
