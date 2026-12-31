import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bolunmeAilesi, uretimEmriOzeti, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, birikimliMiktar } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { bakiyeDegistir, hareket, siraliKilitle } from './ortak.ts';
import { emirOzeti } from './adim-okumasi.ts';
import { adimBilgileri } from './adim-plani.ts';
import { adimaGelenParcalar, reworktekiParcaninAdimi } from './hurda-yansimasi.ts';
import { adimHedefleri, adimSayilanlari, sifirdan } from './miras.ts';
import { acikRezerveler, cikislariGeriAl, kullanilabilirStatu, rezerveDegistir } from './rezerve.ts';
import type { UretimYazimi } from './yazim-tipleri.ts';

export const enAz = (...a: bigint[]): bigint => a.reduce((x, y) => (y < x ? y : x));
const toplam = (l: readonly { net: string }[]): bigint => l.reduce((t, x) => t + binde(x.net), 0n);
type Adim = { malzemeId: number; statuId: number | null; birim: bigint; opNo: number };

// Hurdanın parçasının adıma geldiği hâl; ilk adımda hammaddenin kendisidir.
export async function gelenHal(db: Db, h: sorgular.AileHurdasi): Promise<Adim | null> {
  const ham = (await adimBilgileri(db, [h.isEmriId])).get(h.isEmriId);
  const emir = await uretimEmriOzeti(db, h.uretimEmriId);
  if (ham === undefined || emir === null || emir.malzemeNo === null) return null;
  const bilgi = await reworktekiParcaninAdimi(db, h.isEmriId, ham);
  const { parcalar } = await adimaGelenParcalar(db, emir.malzemeNo, bilgi, h.uretimEmriId, null);
  const p = parcalar.find((x) => x.malzemeId === h.malzemeId);
  const statuId = p?.statuler[0] ?? null;
  return p === undefined ? null : { malzemeId: h.malzemeId, statuId, birim: birikimliMiktar(1000n, 0n, p.miktar, p.bolen, p.oran), opNo: bilgi.yerineOpNo ?? bilgi.opNo };
}
export const yazim = (h: sorgular.AileHurdasi, kisiId: number): UretimYazimi => ({
  uretimEmriId: h.uretimEmriId, isEmriId: h.isEmriId, kisiId, konumId: h.konumId, malzemeId: h.malzemeId, aciklama: h.aciklama.replace(sorgular.HURDA_TAKASI, ''),
});
export async function cikar(db: Db, y: UretimYazimi, a: { konumId: number; partiId: number | null; statuId: number | null; miktar: bigint; eksi?: true; kaliteDurumu?: 'sartli' }): Promise<void> {
  const kaliteDurumu = a.kaliteDurumu ?? 'serbest';
  await sorgular.hareketYaz(db, hareket({
    tur: 'cikis', malzemeId: y.malzemeId, miktar: bindenMetin(a.miktar), kisiId: y.kisiId, partiId: a.partiId, partiSecimi: a.partiId === null ? null : 'en_eski', kaynakKonumId: a.konumId,
    kaynakStatuId: a.statuId, kaynakKaliteDurumu: kaliteDurumu, onayliEksi: a.eksi === true, cikisNedeni: 'fire', uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null, aciklama: y.aciklama,
  }));
  await bakiyeDegistir(db, { malzemeId: y.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId: a.statuId, kaliteDurumu, fark: -a.miktar });
}
// Kapalı işe ayrılan yazılmaz: dönen parça serbesttir.
export async function geriAl(db: Db, y: UretimYazimi, h: sorgular.AileHurdasi, miktar: bigint): Promise<void> {
  await cikislariGeriAl(db, y, h.malzemeId, [h], miktar, 'fire');
  await rezerveDegistir(db, { malzemeId: h.malzemeId, statuId: h.statuId, uretimEmriId: h.uretimEmriId, fark: -miktar });
}

// Alınan parça işin ayrılanından gitmiştir; ayrılanı aşan pay serbestten alınmıştır.
export async function ayrilaniIndir(db: Db, malzemeId: number, statuId: number, emirler: readonly number[], alinan: bigint): Promise<void> {
  const ayrili = (await sorgular.rezerveler(db, [malzemeId])).filter((r) => r.statuId === statuId).reduce((t, r) => t + binde(r.miktar), 0n);
  let fazla = enAz(alinan, ayrili - binde(await sorgular.statuToplami(db, malzemeId, statuId)));
  for (const uretimEmriId of new Set(emirler)) {
    if (fazla <= 0n) break;
    fazla -= binde(await sorgular.rezerveAzalt(db, { malzemeId, statuId, uretimEmriId, miktar: bindenMetin(fazla) }));
  }
}

// Ailenin hâldeki parçası yer ve lot başına; yoldaki daha gelmemiştir, başka işlemin eksisi satırda görünür.
export async function kalanSatirlar(db: Db, malzemeId: number, statuId: number, emirler: readonly number[]): Promise<{ konumId: number; partiId: number | null; net: bigint }[]> {
  const yerler = new Map<string, { konumId: number; partiId: number | null; net: bigint }>();
  for (const n of await sorgular.emirlerinSatirNetleri(db, [malzemeId], emirler)) {
    if (n.statuId !== statuId) continue;
    const k = `${String(n.konumId)}/${String(n.partiId)}`, y = yerler.get(k) ?? { konumId: n.konumId, partiId: n.partiId, net: 0n };
    yerler.set(k, { ...y, net: y.net + binde(n.net) - binde(n.yolda) });
  }
  return [...yerler.values()].filter((y) => y.net !== 0n);
}

interface TakasAdayi { h: sorgular.AileHurdasi; adim: Adim & { statuId: number } }
// Takasın bütün satırları tek sırayla kilitlenir. Biten işin ayrılanı silinmeden önce çağrılır: gönderme de önce bakiyeyi, sonra ayrılanı kilitler (4940).
export async function takasiKilitle(db: Db, uretimEmriId: number): Promise<{ emirler: number[]; adaylar: TakasAdayi[] }> {
  const emirler = (await bolunmeAilesi(db, uretimEmriId)).map((x) => x.emirId);
  if (emirler.length === 1) return { emirler, adaylar: [] };
  const oku = async (): Promise<TakasAdayi[]> => {
    const l: TakasAdayi[] = [];
    for (const h of await sorgular.ailedenHurdalar(db, emirler, false)) { const adim = await gelenHal(db, h); if (adim !== null && adim.statuId !== null) l.push({ h, adim: { ...adim, statuId: adim.statuId } }); }
    return l;
  };
  const ilk = await oku();
  if (ilk.length === 0) return { emirler, adaylar: [] };
  const satirlar: Parameters<typeof siraliKilitle>[1][] = [];
  for (const { h, adim } of ilk) {
    satirlar.push({ malzemeId: h.malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: h.kaliteDurumu });
    for (const n of await kalanSatirlar(db, h.malzemeId, adim.statuId, emirler)) satirlar.push({ malzemeId: h.malzemeId, konumId: n.konumId, partiId: n.partiId, statuId: adim.statuId });
    for (const { konumId, partiId } of await sorgular.islerinSartlisi(db, { malzemeId: h.malzemeId, statuId: adim.statuId, isler: emirler })) satirlar.push({ malzemeId: h.malzemeId, konumId, partiId, statuId: adim.statuId, kaliteDurumu: 'sartli' });
  }
  await siraliKilitle(db, ...satirlar);
  // Kilit beklenirken başka işlem aynı hurdayı ya da parçayı almış olabilir.
  return { emirler, adaylar: await oku() };
}
// Bölünmüş işin bütün partileri kapandıktan sonra gelen hâlde kalan parça, kardeşin hammaddeden düşülmüş hurdasının parçasıdır: hammadde yerine
// döner, hurda kalan parçadan düşer. Arada sayılmış yere dokunulmaz: farkı sayım kapatmıştır.
export async function hurdayiKardestenDus(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  const { emirler, adaylar } = await takasiKilitle(db, uretimEmriId);
  if (adaylar.length === 0) return;
  const ozetler = await uretimEmriOzetleri(db, emirler);
  if ([...ozetler.values()].some((e) => !e.ustKayit && !e.arsiv && (ACIK_EMIR_DURUMLARI as readonly string[]).includes(e.durum))) return;
  for (const { h, adim } of adaylar) {
    const satirlar = await kalanSatirlar(db, h.malzemeId, adim.statuId, emirler);
    const sartlilar = await sorgular.islerinSartlisi(db, { malzemeId: h.malzemeId, statuId: adim.statuId, isler: emirler });
    const sayilmis = await sorgular.sayilanKonumlar(db, { malzemeId: h.malzemeId, konumlar: [h.konumId, ...[...satirlar, ...sartlilar].map((n) => n.konumId)], hareketId: h.id });
    if (sayilmis.includes(h.konumId)) continue;
    const alinacak = satirlar.filter((n) => n.net > 0n && !sayilmis.includes(n.konumId));
    const istenen = binde(h.miktar);
    // Kapanışı en sona kalan üst kayıtta, iptal edilen partiden dönmüş ayrılan durabilir; o da ailenindir.
    const baskasinin = [...await acikRezerveler(db, h.malzemeId, adim.statuId)].reduce((t, [emir, m]) => (emirler.includes(emir) ? t : t + m), 0n);
    const bos = enAz(sifirdan(satirlar.reduce((t, n) => t + n.net, 0n)), sifirdan(binde(await sorgular.statuToplami(db, h.malzemeId, adim.statuId)) - baskasinin));
    const secilen: { konumId: number; partiId: number | null; miktar: bigint; kaliteDurumu?: 'sartli' }[] = [];
    let kalan = enAz(istenen, bos);
    for (const n of alinacak) {
      if (kalan <= 0n) break;
      const b = await sorgular.bakiyeKilitle(db, h.malzemeId, n.konumId, n.partiId, adim.statuId, 'serbest');
      const m = enAz(kalan, n.net, sifirdan(binde(b?.miktar ?? '0')));
      if (m > 0n) secilen.push({ konumId: n.konumId, partiId: n.partiId, miktar: m });
      kalan -= m;
    }
    // Serbesti yetmeyen hurdanın parçası, ailede kalan şartlı kabul edilmiş parçadır (5731).
    const serbestten = secilen.reduce((t, x) => t + x.miktar, 0n);
    kalan = istenen - serbestten;
    for (const { konumId, partiId, serbest } of sartlilar) {
      if (kalan <= 0n) break;
      if (sayilmis.includes(konumId)) continue;
      // Kilit beklenirken açılan satır sıralı kilide girmemiştir.
      const b = await sorgular.bakiyeKilitle(db, h.malzemeId, konumId, partiId, adim.statuId, 'sartli');
      const m = enAz(kalan, binde(serbest), sifirdan(binde(b?.miktar ?? '0')));
      if (m > 0n) secilen.push({ konumId, partiId, miktar: m, kaliteDurumu: 'sartli' });
      kalan -= m;
    }
    const alinan = secilen.reduce((t, x) => t + x.miktar, 0n);
    if (alinan <= 0n) continue;
    const y = yazim(h, kisiId);
    await geriAl(db, y, h, istenen - alinan < adim.birim / 100n ? istenen : alinan);
    for (const x of secilen) {
      await cikar(db, { ...y, aciklama: y.aciklama + sorgular.HURDA_TAKASI }, { ...x, statuId: adim.statuId });
    }
    await ayrilaniIndir(db, h.malzemeId, adim.statuId, [h.uretimEmriId, ...emirler], serbestten);
  }
}

// Biten parti yeniden açılınca kardeşin hurdasına verilen parça geri döner, hurda yine hammaddeden düşer. Hammadde kalmadıysa eksiye yazılır:
// parti açılmazlık etmez.
export async function kardesinHurdasiniGeriVer(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  const emirler = (await bolunmeAilesi(db, uretimEmriId)).map((x) => x.emirId);
  if (emirler.length === 1) return;
  const kalanlar = new Map<string, bigint>();
  for (const h of await sorgular.ailedenHurdalar(db, emirler, true)) {
    if (h.uretimEmriId === uretimEmriId) continue;
    const adim = await gelenHal(db, h), ham = await sorgular.tasinanHurdaninYeri(db, h, null);
    if (adim === null || adim.statuId === null || ham === null) continue;
    const anahtar = `${String(h.malzemeId)}/${String(adim.statuId)}`;
    if (!kalanlar.has(anahtar)) {
      const [hedef] = await adimHedefleri(db, [uretimEmriId], adim.opNo);
      const sayilan = [...(await adimSayilanlari(db, [uretimEmriId], adim.opNo)).values()].reduce((t, s) => t + s.saglam + s.hurda, 0n);
      const duran = toplam((await sorgular.emirlerinSatirNetleri(db, [h.malzemeId], emirler)).filter((n) => n.statuId === adim.statuId));
      const sartli = (await sorgular.islerinSartlisi(db, { malzemeId: h.malzemeId, statuId: adim.statuId, isler: emirler })).reduce((t, x) => t + binde(x.serbest), 0n);
      kalanlar.set(anahtar, (sifirdan((hedef?.adet ?? 0n) - sayilan) * adim.birim) / 1000n - sifirdan(duran) - sartli);
    }
    const m = enAz(binde(h.miktar), sifirdan(kalanlar.get(anahtar)!));
    if (m <= 0n) continue;
    kalanlar.set(anahtar, kalanlar.get(anahtar)! - m);
    const y = yazim(h, kisiId);
    await geriAl(db, y, h, m);
    const bos = await kullanilabilirStatu(db, h.malzemeId, null, null, m, { icin: y.uretimEmriId });
    const yer = { malzemeId: h.malzemeId, konumId: ham.konumId, partiId: ham.partiId, statuId: null };
    const b = await sorgular.bakiyeKilitle(db, h.malzemeId, ham.konumId, ham.partiId, null, 'serbest');
    const olan = enAz(m, sifirdan(bos), sifirdan(binde(b?.miktar ?? '0')));
    if (olan > 0n) await cikar(db, y, { ...yer, miktar: olan });
    if (m > olan) await cikar(db, y, { konumId: ham.konumId, partiId: null, statuId: null, miktar: m - olan, eksi: true });
  }
}
// Kapanmış işte düzeltilen sayım, sonradan verilen kalite kararı ve geç alınan teslim de kardeşin parçasını boşa çıkarır.
export async function sayimdanSonraHurdayiDus(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  const emir = await emirOzeti(db, uretimEmriId);
  if (emir !== null && emir.malzemeNo !== null && !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(emir.durum)) await hurdayiKardestenDus(db, kisiId, uretimEmriId);
}
