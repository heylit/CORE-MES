// 5843: üst iş alt parçayı alt iş saymadan almışsa parça lotsuz eksiye sağlam yazılır. Alt iş onu kararını bekler diye sayınca alınan ve ürünü de bekler;
// karar sonra 5834'ün yolundan işler.
import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type AdimGecisi, adimGecisi, adimKararSayaclari, emirlerinKatildigi, emirleriStoktanOnceKilitle, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { ALT_IS_SONRA_SAYDI, MALZEMENIN_KARARINI_BEKLER, MALZEMESI_REDDEDILMIS, SARTLI_GELDI } from '../gecen-karar-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { sonradanBekleyen } from '../ust-ise-karar-kurallar.ts';
import { alanIsler, altParcaGirdileri, eksidenDuran, eksideninKarari } from './alt-parca-bugun.ts';
import { altIsleri } from './girdi-kaynaklari.ts';
import { hareket, korumali } from './ortak.ts';
import { statuTasi } from './rezerve.ts';
import { bulunamayanKusur, isle, kokununBesledigi, type Kusur } from './ust-ise-karar.ts';

const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);

// Alt işin kararını bekleyen sayımı ve azaltması, alt iş saymadan alınmış parçaya da işler. Sayımın stok yazımından önce çağrılır: üst işler stok
// satırlarından önce kilitlenir. isle, yazımdan sonradır. Kararsız sayımda hiçbir üst iş okunmaz, kilitlenmez.
interface Sayim { uretimEmriId: number; kisiId: number; fark: string; kaliteDurumu?: KaliteDurumu }
type Sonrasi = (() => Promise<string[]>) | null;
export async function sonradanSayilaniHazirla(db: Db, g: Sayim): Promise<Sonrasi> {
  const azaldi = g.fark.startsWith('-'), ustune = await altSayiminiHazirla(db, g, azaldi), kendine = azaldi ? await ustunAzalmasiniHazirla(db, g) : null;
  return ustune === null || kendine === null ? ustune ?? kendine : async () => [...await ustune(), ...await kendine()];
}
async function altSayiminiHazirla(db: Db, g: Sayim, azaldi: boolean): Promise<Sonrasi> {
  if (!azaldi && g.kaliteDurumu !== 'karar_bekliyor' && !((await adimKararSayaclari(db, [g.uretimEmriId])).get(g.uretimEmriId) ?? []).some((x) => x.kararBekliyor > 0)) return null;
  const zincir: { alt: number; malzemeId: number; aile: number[]; onceki: ReadonlyMap<number, bigint> }[] = [];
  for (let alt = g.uretimEmriId; zincir.length < UST_SINIRI;) {
    const emir = await uretimEmriOzeti(db, alt), kok = emir?.besledigiEmirId ?? (emir === null ? null : await kokununBesledigi(db, alt));
    if (emir === null || emir.malzemeNo === null || kok === null) break;
    zincir.push({ alt, malzemeId: emir.malzemeNo, aile: await alanIsler(db, [kok]), onceki: new Map() });
    alt = kok;
  }
  if (zincir.length === 0) return null;
  await emirleriStoktanOnceKilitle(db, zincir.flatMap((x) => x.aile));
  if (!azaldi) for (const x of zincir) await verilmisKararlariYaz(db, g.kisiId, x);
  for (const x of zincir) x.onceki = await bekleyenleri(db, x);
  return async () => {
    const iletiler: string[] = [];
    for (const x of zincir) if (!await sonradanSayilaniYaz(db, { ...x, kisiId: g.kisiId, azaldi }, iletiler)) break;
    return iletiler;
  };
}
const UST_SINIRI = 10;
async function bekleyenleri(db: Db, g: { malzemeId: number; aile: number[] }): Promise<Map<number, bigint>> {
  const sonuc = new Map<number, bigint>();
  for (const x of await altParcaGirdileri(db, g.aile, g.malzemeId, await altIsleri(db, g.aile, g.malzemeId))) sonuc.set(x.emirId, (sonuc.get(x.emirId) ?? 0n) + x.bekleyen);
  return sonuc;
}
// Alınanın kararı her okumada alt işin elindekinden çıkarılır; yeni bekleyen gelince hangisinin karar aldığı artık seçilemez. Bilinen karar önce yazılır.
async function verilmisKararlariYaz(db: Db, kisiId: number, g: { alt: number; malzemeId: number; aile: number[] }): Promise<void> {
  const alinan = await eksidenDuran(db, g.aile, g.malzemeId);
  if (alinan.karar_bekliyor <= 0n) return;
  const { karar } = await eksideninKarari(db, g.malzemeId, await altIsleri(db, g.aile, g.malzemeId), g.aile, alinan);
  for (const [istenen, isaret] of [[karar.red, MALZEMESI_REDDEDILMIS], [karar.sartli, SARTLI_GELDI], [karar.kabul, '']] as const) await isaretle(db, kisiId, { ...g, istenen, isaret }, (x) => x.bekler);
}
// Üst işin kendi sayımı azalınca: alınanı azalır, dönen parça önceki operasyona girdiği sağlam hâliyle yazılır. Kalan alınanın ve dönenin bekleyeni ile
// kırmızısı yeniden yazılır. Lotsuz eksiden bekleyen almamış işte hiçbir satır kilitlenmez.
async function ustunAzalmasiniHazirla(db: Db, { uretimEmriId, kisiId }: Sayim): Promise<Sonrasi> {
  const aile = await alanIsler(db, [uretimEmriId]), malzemeler = await sorgular.beklerkenAlinanlar(db, aile);
  if (malzemeler.length === 0) return null;
  await emirleriStoktanOnceKilitle(db, aile);
  const ust = (await emirlerinKatildigi(db, [uretimEmriId])).get(uretimEmriId)?.emirId ?? uretimEmriId, onceki: { malzemeId: number; alt: number; altNo: string; kayip: Kusur }[] = [];
  for (const malzemeId of malzemeler) {
    const [alt] = await altIsleri(db, aile, malzemeId), gecis = await adimGecisi(db, ust, { kararsiz: true });
    if (alt === undefined || gecis === null) continue;
    const altNo = (await uretimEmriOzeti(db, alt))!.emirNo;
    onceki.push({ malzemeId, alt, altNo, kayip: await bulunamayanKusur(db, { kisiId, ust, malzemeId, gecis, altNo }) });
  }
  return async () => {
    const iletiler: string[] = [];
    for (const { malzemeId, alt, altNo, kayip } of onceki) {
      const alinan = await eksidenDuran(db, aile, malzemeId), { karar, duran } = await eksideninKarari(db, malzemeId, await altIsleri(db, aile, malzemeId), aile, alinan);
      await isaretle(db, kisiId, { malzemeId, alt, aile, istenen: sonradanBekleyen(alinan, karar, duran).beklet, isaret: ALT_IS_SONRA_SAYDI }, (x) => !x.bekler);
      const gecis = await adimGecisi(db, ust, { kararsiz: true });
      if (gecis !== null) iletiler.push(...await korumali(() => isle(db, { kisiId, ust, malzemeId, gecis, altNo, kayip })));
    }
    return iletiler;
  };
}
// Döner: üst işin bekleyeni değişti mi.
async function sonradanSayilaniYaz(db: Db, g: { malzemeId: number; aile: number[]; alt: number; kisiId: number; azaldi: boolean; onceki: ReadonlyMap<number, bigint> }, iletiler: string[]): Promise<boolean> {
  const alinan = await eksidenDuran(db, g.aile, g.malzemeId);
  if (alinan.serbest + alinan.karar_bekliyor <= 0n) return false;
  const { karar, duran } = await eksideninKarari(db, g.malzemeId, await altIsleri(db, g.aile, g.malzemeId), g.aile, alinan);
  const { beklet, birak } = sonradanBekleyen(alinan, karar, duran), bekler = beklet > 0n;
  if (bekler) await isaretle(db, g.kisiId, { ...g, istenen: beklet, isaret: ALT_IS_SONRA_SAYDI }, (x) => !x.bekler);
  else if (g.azaldi) await isaretle(db, g.kisiId, { ...g, istenen: birak, isaret: '' }, (x) => x.sonradan);
  const simdi = await bekleyenleri(db, g), farki = (e: number): bigint => (simdi.get(e) ?? 0n) - (g.onceki.get(e) ?? 0n), isler = [...new Set([...simdi.keys(), ...g.onceki.keys()])].filter((e) => farki(e) !== 0n);
  const altNo = (await uretimEmriOzeti(db, g.alt))!.emirNo, katildigi = await emirlerinKatildigi(db, isler), hesaplar = new Map<number, { ust: number; gecis: AdimGecisi; artan: bigint }>();
  for (const e of isler) {
    const ust = katildigi.get(e)?.emirId ?? e, gecis = await adimGecisi(db, ust, { kararsiz: true });
    if (gecis !== null) hesaplar.set(gecis.kok, { ust, gecis, artan: farki(e) + (hesaplar.get(gecis.kok)?.artan ?? 0n) });
  }
  for (const { ust, gecis, artan } of hesaplar.values()) iletiler.push(...await korumali(() => isle(db, { kisiId: g.kisiId, ust, malzemeId: g.malzemeId, gecis, altNo, ...(artan > 0n ? { beklet: artan } : {}) })));
  return hesaplar.size > 0;
}
// Lotsuz alınanın kalitesini açıklaması söyler: aynı yerde geri alınıp yeni işaretiyle yeniden yazılır, stok değişmez.
async function isaretle(db: Db, kisiId: number, g: { malzemeId: number; aile: number[]; alt: number; istenen: bigint; isaret: string }, hangisi: (x: sorgular.SonradanBekleyen) => boolean): Promise<void> {
  if (g.istenen <= 0n) return;
  const altNo = (await uretimEmriOzeti(db, g.alt))!.emirNo;
  let kalan = g.istenen;
  for (const x of (await sorgular.eksidenSaglamAlinan(db, g.aile, g.malzemeId)).filter(hangisi)) {
    const miktar = enAzi(kalan, binde(x.miktar));
    if (miktar <= 0n) break;
    await eksideniYenidenYaz(db, kisiId, { malzemeId: g.malzemeId, x, miktar, altNo, isaret: g.isaret });
    kalan -= miktar;
  }
}
async function eksideniYenidenYaz(db: Db, kisiId: number, g: { malzemeId: number; x: sorgular.SonradanBekleyen; miktar: bigint; altNo: string; isaret: string }): Promise<void> {
  const { malzemeId, x, miktar } = g, metin = (isaret: string): string => `Alt parça · ${g.altNo}${isaret}`, eski = x.sonradan ? ALT_IS_SONRA_SAYDI : '';
  if (x.cikisId === null) {
    const yer = { malzemeId, partiId: null, kaynakKonumId: x.konumId, hedefKonumId: x.konumId, miktar, uretimEmriId: x.emirId };
    await statuTasi(db, kisiId, { ...yer, kaynakStatuId: null, hedefStatuId: x.hedefStatuId, kaynakKalite: 'serbest', hedefKalite: x.kalite, eksiden: true, aciklama: metin(g.isaret) });
    await statuTasi(db, kisiId, { ...yer, kaynakStatuId: x.hedefStatuId, hedefStatuId: null, kaynakKalite: x.kalite, hedefKalite: 'serbest', eksiden: true, aciklama: metin(eski) });
    return;
  }
  const ortak = { malzemeId, kisiId, uretimEmriId: x.emirId }, sade = [ALT_IS_SONRA_SAYDI, MALZEMENIN_KARARINI_BEKLER].reduce((m, ek) => m.replace(ek, ''), x.aciklama ?? '');
  await sorgular.hareketYaz(db, hareket({ ...ortak, tur: 'geri_alma', miktar: x.miktar, hedefKonumId: x.konumId, hedefStatuId: null, hedefKaliteDurumu: 'serbest', geriAlinanId: x.cikisId, aciklama: metin(eski) }));
  for (const [m, aciklama] of [[miktar, `${sade}${g.isaret}`], [binde(x.miktar) - miktar, x.aciklama]] as const) {
    if (m > 0n) await sorgular.hareketYaz(db, hareket({ ...ortak, tur: 'cikis', miktar: bindenMetin(m), partiId: null, partiSecimi: null, kaynakKonumId: x.konumId, kaynakStatuId: null, kaynakKaliteDurumu: 'serbest', onayliEksi: true, cikisNedeni: 'uretime_sarf', isEmriId: x.isEmriId, aciklama }));
  }
}
