import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { aralikAdetleri, emirlerinIsEmriIdleri, emrinBirlesmisKollari, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { art, depodakiDonenler, donenAilesiniKilitle, donenHavuzu, type DonenHavuzu, enAz, kabuldekiDonenler, lotlari } from './donen-parca.ts';
import { FASON_KALITELERI } from './fason-payi.ts';
import { bakiyeDegistir, hareket, kilitliOlan, siraliKilitle } from './ortak.ts';
import { oncekiSayilan } from './uretim.ts';

// 5235: girdisiz rotada fasondan dönen parça stoktadır ve rotanın girdisi değildir; iç adımda hurda sayılınca kendisi düşer. Kaç adedin düşeceğini
// son adımın sayımındaki gibi toplam söyler (donenHavuzu): sayılmamış parça kalmadıysa hurda stoğa hiç girmemiş fazladır. Parça yoldaysa düşmez, uyarılır.
export interface DonenHurdasi {
  malzemeId: number; uretimEmriId: number; isEmriId: number; kisiId: number; konumId: number; statuId: number | null; aciklama: string;
  // Kalite kararında parçanın hatalı ayrıldığı adım.
  hataliAdim: number | null;
}
const TAM = 1000n;
const adet = (x: bigint): string => String((x + TAM - 1n) / TAM);
const serbestOnce = <T extends { kaliteDurumu: KaliteDurumu }>(l: readonly T[]): T[] => [...l].sort((a, b) => FASON_KALITELERI.indexOf(a.kaliteDurumu) - FASON_KALITELERI.indexOf(b.kaliteDurumu));
const toplam = (l: readonly { miktar: string }[]): bigint => l.reduce((t, x) => t + binde(x.miktar), 0n);

// İşin ve ondan hatalı ayrılan kolların (rework, kalite kararı) henüz düşmemiş hurdası; elle fire çıkışı yazılmış olan düşmüş sayılır.
async function dusmemisHurda(db: Db, h: DonenHurdasi, havuz: DonenHavuzu): Promise<bigint> {
  let kok = h.uretimEmriId;
  for (let k = havuz.aile.hatalisi(kok); k !== null; k = havuz.aile.hatalisi(kok)) kok = k;
  const kume = new Set([kok]);
  for (let boy = 0; boy !== kume.size;) {
    boy = kume.size;
    for (const { id } of havuz.uyeler) if (kume.has(havuz.aile.hatalisi(id) ?? 0)) kume.add(id);
  }
  const adimlar = [...(await emirlerinIsEmriIdleri(db, [...kume])).values()].flat();
  const sayilan = [...(await aralikAdetleri(db, 'is_emri', adimlar, '-infinity', 'infinity')).values()].reduce((t, x) => t + BigInt(x.hurda) * TAM, 0n);
  return art(sayilan - toplam(havuz.fireler.filter((f) => f.tur !== 'diger' && kume.has(f.uretimEmriId))));
}

// azalan: verilirse hurda yeni sayılmamıştır; sağlamı bu kadar azaltılan adımın düşmemiş hurdası düşer (parça zaten hurdadır).
export async function donenHurdayiDus(db: Db, h: DonenHurdasi, miktar: bigint, azalan = false): Promise<{ uyari: string | null }> {
  const emirler = [h.uretimEmriId, ...await emrinBirlesmisKollari(db, h.uretimEmriId)];
  await donenAilesiniKilitle(db, emirler);
  const d = { malzemeId: h.malzemeId, uretimEmriId: h.uretimEmriId, emirler };
  // Düzeltmede adımın düşmemiş hurdası sağlamdan çıkan parçayı harcamış sayılmaz: hangisinin o parça olduğunu şimdi sağlam söyler.
  const yazilmamis = !azalan ? miktar : art(await oncekiSayilan(db, h.uretimEmriId, h.isEmriId, 'hurda', 0n)
    - toplam(await sorgular.geriAlinmamisHurdaCikislari(db, h.uretimEmriId, h.isEmriId, h.malzemeId, sorgular.HURDA_ACIKLAMASI)));
  const istenen = enAz(miktar, yazilmamis);
  if (istenen <= 0n) return { uyari: null };
  const havuz = await donenHavuzu(db, d, { isEmriId: h.isEmriId, fark: yazilmamis, gecilen: h.hataliAdim ?? h.isEmriId });
  if (havuz === null) return { uyari: null };
  let kalan = enAz(istenen, havuz.sayilmamis, await dusmemisHurda(db, h, havuz));
  if (kalan <= 0n) return { uyari: null };

  const dus = async (b: { konumId: number; partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }, sinir: bigint): Promise<void> => {
    if (sinir <= 0n) return;
    const anahtar = { malzemeId: h.malzemeId, konumId: b.konumId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu };
    await siraliKilitle(db, anahtar);
    const alinan = await kilitliOlan(db, anahtar, b.miktar, sinir);
    if (alinan <= 0n) return;
    await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', malzemeId: h.malzemeId, miktar: bindenMetin(alinan), kisiId: h.kisiId, partiId: b.partiId, partiSecimi: 'en_eski', kaynakKonumId: b.konumId, kaynakStatuId: b.statuId,
      kaynakKaliteDurumu: b.kaliteDurumu, cikisNedeni: 'fire', uretimEmriId: h.uretimEmriId, isEmriId: h.isEmriId, aciklama: h.aciklama,
    }));
    await bakiyeDegistir(db, { ...anahtar, fark: -alinan });
    kalan -= alinan;
  };
  const ustler = havuz.aile.ustleri(h.uretimEmriId);
  const soy = [...emirler, ...ustler];
  // Son adımı bu yerde sayan üyelerin bitirdiği parça, yerinden çıkmadıysa oradadır; hurda ondan düşülmez.
  const istasyonlar = await isEmriOzetleri(db, havuz.uyeler.flatMap((u) => (u.sonIsEmriId === null ? [] : [u.sonIsEmriId])));
  const sonKonumlari = new Map<number, number | null>();
  for (const u of havuz.uyeler) {
    const istasyonId = u.sonIsEmriId === null ? null : istasyonlar.get(u.sonIsEmriId)?.istasyonId ?? null;
    sonKonumlari.set(u.id, istasyonId === null ? null : await sorgular.istasyonKonumu(db, istasyonId));
  }
  const cikan = new Map<number, { konumId: number; giden: string }[]>();
  for (const u of havuz.uyeler) {
    const konumId = sonKonumlari.get(u.id) ?? null;
    if (konumId !== null) cikan.set(u.id, await sorgular.istasyonaGelenler(db, h.malzemeId, konumId, [u.id]));
  }
  const sonKonumMu = (konumId: number): boolean => [...sonKonumlari.values()].includes(konumId);
  const istasyondan = async (konumId: number): Promise<void> => {
    const bitiren = havuz.uyeler.filter((u) => sonKonumlari.get(u.id) === konumId);
    let bitmis = art(bitiren.reduce((t, u) => t + u.saglam - (cikan.get(u.id) ?? []).reduce((s, x) => s + binde(x.giden), 0n), 0n));
    const statuler = h.statuId === null ? [null] : [h.statuId, null];
    const satirlar = [];
    for (const statuId of statuler) for (const b of await sorgular.konumdakiParcaBakiyeleri(db, konumId, h.malzemeId, statuId, FASON_KALITELERI)) satirlar.push({ ...b, konumId, statuId });
    // Aynı kaliteli satırlarda bitmiş parça ayırt edilemez; sayılan önce adımın hâlindeki satırdan karşılanır.
    for (const b of satirlar.filter((x) => havuz.uyeler.some((u) => u.id === x.partiEmriId))) {
      const olan = art(binde(b.miktar) - binde(b.ayrilan));
      const bitmisi = enAz(olan, bitmis);
      bitmis -= bitmisi;
      if (lotlari(soy)(b)) await dus({ ...b, partiId: b.partiId! }, enAz(kalan, olan - bitmisi));
    }
  };
  await istasyondan(h.konumId);
  for (const adiyla of [emirler, ...ustler.map((u) => [u])]) {
    if (kalan > 0n) for (const b of serbestOnce(await kabuldekiDonenler(db, d, adiyla, soy))) await dus(b, enAz(kalan, art(binde(b.miktar) - binde(b.ayrilan)), b.pay));
    for (const emirId of kalan > 0n ? adiyla : []) {
      const saglam = havuz.uyeler.find((u) => u.id === emirId)?.saglam ?? 0n;
      const biten = new Map((cikan.get(emirId) ?? []).map((g) => [g.konumId, enAz(binde(g.giden), saglam)]));
      for (const b of await depodakiDonenler(db, h.malzemeId, emirId)) {
        if (sonKonumMu(b.konumId)) { await istasyondan(b.konumId); continue; }
        await dus(b, enAz(kalan, art(binde(b.miktar) - binde(b.ayrilan)), art(b.pay - (biten.get(b.konumId) ?? 0n))));
      }
    }
  }
  return kalan <= 0n || azalan ? { uyari: null } : { uyari: `Hurda sayılan ${adet(kalan)} parça yolda ya da yeri bulunamadığı için stoktan düşülmedi. Teslim alınınca hurda sayımını geri alıp yeniden girin.` };
}

// Hurda geri alınınca önce düşmemiş olanı, sonra düşmüş olanı geri gelir; parça düştüğü yere ve kalitesine döner.
// Hurdanın yerine sayılan sağlam yeni ürün yazılmışsa dönen parça odur: yeni girişin fazla kalan kadarı döner, çağıran onu dönen parçayla değiştirir.
export async function donenHurdayiGeriAl(db: Db, h: DonenHurdasi, azalan: bigint): Promise<bigint> {
  const emirler = [h.uretimEmriId, ...await emrinBirlesmisKollari(db, h.uretimEmriId)];
  await donenAilesiniKilitle(db, emirler);
  const cikislar = await sorgular.geriAlinmamisHurdaCikislari(db, h.uretimEmriId, h.isEmriId, h.malzemeId, sorgular.HURDA_ACIKLAMASI);
  if (cikislar.length === 0) return 0n;
  const elle = toplam((await sorgular.urunFireleri(db, h.malzemeId, [h.uretimEmriId])).filter((f) => f.tur === 'elle'));
  const geri = enAz(azalan, art(toplam(cikislar) - art(await oncekiSayilan(db, h.uretimEmriId, h.isEmriId, 'hurda', 0n) - elle)));
  let kalan = geri;
  for (const c of cikislar) {
    if (kalan <= 0n) break;
    const donen = enAz(binde(c.miktar), kalan);
    const artan = binde(c.miktar) - donen;
    const anahtar = { malzemeId: h.malzemeId, konumId: c.konumId, partiId: c.partiId, statuId: c.statuId, kaliteDurumu: c.kaliteDurumu };
    const ortak = { malzemeId: h.malzemeId, kisiId: h.kisiId, partiId: c.partiId, uretimEmriId: h.uretimEmriId, aciklama: h.aciklama };
    await siraliKilitle(db, anahtar);
    await sorgular.hareketYaz(db, hareket({ ...ortak, tur: 'geri_alma', miktar: c.miktar, partiSecimi: 'kisi', hedefKonumId: c.konumId, hedefStatuId: c.statuId, hedefKaliteDurumu: c.kaliteDurumu, geriAlinanId: c.id }));
    if (artan > 0n) {
      await sorgular.hareketYaz(db, hareket({
        ...ortak, tur: 'cikis', miktar: bindenMetin(artan), partiSecimi: 'en_eski', kaynakKonumId: c.konumId, kaynakStatuId: c.statuId, kaynakKaliteDurumu: c.kaliteDurumu, cikisNedeni: 'fire', isEmriId: h.isEmriId,
      }));
    }
    await bakiyeDegistir(db, { ...anahtar, fark: donen });
    kalan -= donen;
  }
  const havuz = await donenHavuzu(db, { malzemeId: h.malzemeId, uretimEmriId: h.uretimEmriId, emirler });
  if (havuz === null) return 0n;
  const duran = (await sorgular.istasyondakiEmirBakiyeleri(db, h.konumId, h.malzemeId, emirler)).reduce((x, b) => x + binde(b.miktar), 0n);
  return enAz(geri, havuz.sayilmamis, binde(await sorgular.sayimGirisleri(db, h.malzemeId, emirler)), art(duran));
}
