// 5843: üst iş alt parçayı alt iş saymadan almışsa parça lotsuz eksiye sağlam yazılır. Alt iş onu kararını bekler diye sayınca alınan ve ürünü de bekler;
// karar sonra 5834'ün yolundan işler.
import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type AdimGecisi, adimGecisi, adimKararSayaclari, emirlerinKatildigi, emirleriStoktanOnceKilitle, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { ALT_IS_SONRA_SAYDI } from '../gecen-karar-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { sonradanBekleyen } from '../ust-ise-karar-kurallar.ts';
import { alanIsler, altParcaGirdileri, eksidenDuran, eksideninKarari } from './alt-parca-bugun.ts';
import { altIsleri } from './girdi-kaynaklari.ts';
import { hareket, korumali } from './ortak.ts';
import { statuTasi } from './rezerve.ts';
import { isle, kokununBesledigi } from './ust-ise-karar.ts';

const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);

// Alt işin kararını bekleyen sayımı ve azaltması, alt iş saymadan alınmış parçaya da işler. Sayımın stok yazımından önce çağrılır: üst işler stok
// satırlarından önce kilitlenir. isle, yazımdan sonradır. Kararsız sayımda hiçbir üst iş okunmaz, kilitlenmez.
export async function sonradanSayilaniHazirla(db: Db, g: { uretimEmriId: number; kisiId: number; fark: string; kaliteDurumu?: KaliteDurumu }): Promise<(() => Promise<string[]>) | null> {
  const azaldi = g.fark.startsWith('-');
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
// Döner: üst işin bekleyeni değişti mi.
async function sonradanSayilaniYaz(db: Db, g: { malzemeId: number; aile: number[]; alt: number; kisiId: number; azaldi: boolean; onceki: ReadonlyMap<number, bigint> }, iletiler: string[]): Promise<boolean> {
  const alinan = await eksidenDuran(db, g.aile, g.malzemeId);
  if (alinan.serbest + alinan.karar_bekliyor <= 0n) return false;
  const { karar, duran } = await eksideninKarari(db, g.malzemeId, await altIsleri(db, g.aile, g.malzemeId), g.aile, alinan);
  const { beklet, birak } = sonradanBekleyen(alinan, karar, duran), bekler = beklet > 0n;
  let kalan = bekler ? beklet : g.azaldi ? birak : 0n;
  if (kalan > 0n) for (const x of (await sorgular.eksidenSaglamAlinan(db, g.aile, g.malzemeId)).filter((y) => y.bekler !== bekler)) {
    const miktar = enAzi(kalan, binde(x.miktar));
    if (miktar <= 0n) break;
    await eksideniYenidenYaz(db, g.kisiId, g.malzemeId, x, miktar, g.alt);
    kalan -= miktar;
  }
  const simdi = await bekleyenleri(db, g), farki = (e: number): bigint => (simdi.get(e) ?? 0n) - (g.onceki.get(e) ?? 0n), isler = [...new Set([...simdi.keys(), ...g.onceki.keys()])].filter((e) => farki(e) !== 0n);
  const altNo = (await uretimEmriOzeti(db, g.alt))!.emirNo, katildigi = await emirlerinKatildigi(db, isler), hesaplar = new Map<number, { ust: number; gecis: AdimGecisi; artan: bigint }>();
  for (const e of isler) {
    const ust = katildigi.get(e)?.emirId ?? e, gecis = await adimGecisi(db, ust, { kararsiz: true });
    if (gecis !== null) hesaplar.set(gecis.kok, { ust, gecis, artan: farki(e) + (hesaplar.get(gecis.kok)?.artan ?? 0n) });
  }
  for (const { ust, gecis, artan } of hesaplar.values()) iletiler.push(...await korumali(() => isle(db, { kisiId: g.kisiId, ust, malzemeId: g.malzemeId, gecis, altNo, ...(artan > 0n ? { beklet: artan } : {}) })));
  return hesaplar.size > 0;
}
// Alınanın kalitesini açıklaması söyler: aynı yerde geri alınıp yeni açıklamasıyla yeniden yazılır, stok değişmez.
async function eksideniYenidenYaz(db: Db, kisiId: number, malzemeId: number, x: sorgular.SonradanBekleyen, miktar: bigint, alt: number): Promise<void> {
  const bekledi = `Alt parça · ${(await uretimEmriOzeti(db, alt))!.emirNo}${ALT_IS_SONRA_SAYDI}`, sade = `Alt parçanın sayısı azaldı · ${(await uretimEmriOzeti(db, alt))!.emirNo}`;
  if (x.cikisId === null) {
    const yer = { malzemeId, partiId: null, kaynakKonumId: x.konumId, hedefKonumId: x.konumId, miktar, uretimEmriId: x.emirId };
    await statuTasi(db, kisiId, { ...yer, kaynakStatuId: null, hedefStatuId: x.hedefStatuId, kaynakKalite: 'serbest', hedefKalite: x.kalite, eksiden: true, aciklama: x.bekler ? sade : bekledi });
    await statuTasi(db, kisiId, { ...yer, kaynakStatuId: x.hedefStatuId, hedefStatuId: null, kaynakKalite: x.kalite, hedefKalite: 'serbest', eksiden: true, aciklama: x.bekler ? bekledi : sade });
    return;
  }
  const ortak = { malzemeId, kisiId, uretimEmriId: x.emirId }, metni = (x.aciklama ?? '').replace(ALT_IS_SONRA_SAYDI, '');
  await sorgular.hareketYaz(db, hareket({ ...ortak, tur: 'geri_alma', miktar: x.miktar, hedefKonumId: x.konumId, hedefStatuId: null, hedefKaliteDurumu: 'serbest', geriAlinanId: x.cikisId, aciklama: bekledi }));
  for (const [m, bekler] of [[miktar, !x.bekler], [binde(x.miktar) - miktar, x.bekler]] as const) {
    if (m > 0n) await sorgular.hareketYaz(db, hareket({ ...ortak, tur: 'cikis', miktar: bindenMetin(m), partiId: null, partiSecimi: null, kaynakKonumId: x.konumId, kaynakStatuId: null, kaynakKaliteDurumu: 'serbest', onayliEksi: true, cikisNedeni: 'uretime_sarf', isEmriId: x.isEmriId, aciklama: `${metni}${bekler ? ALT_IS_SONRA_SAYDI : ''}` }));
  }
}
