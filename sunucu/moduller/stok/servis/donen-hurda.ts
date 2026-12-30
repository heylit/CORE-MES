import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { aralikAdetleri, emirlerinIsEmriIdleri, emrinBirlesmisKollari, hataliKayitlari, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { art, depoPaylari, donenAilesiniKilitle, donenHavuzu, type DonenHavuzu, enAz, istasyonaGelenler, kabuldekiDonenler, lotlari } from './donen-parca.ts';
import { FASON_KALITELERI } from './fason-payi.ts';
import { emirAilesi } from './kol-emri.ts';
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

// Yerdeki parçadan başkalarının payı: lot başına, benim dışındaki üyelerin oraya getirdiği eksi çıkardığı. Getirdiğinden fazlasını çıkaranın eksiği
// parçayı aldığı üst işindir.
async function baskalarininki(db: Db, malzemeId: number, konumId: number, havuz: DonenHavuzu, benim: readonly number[]): Promise<Map<number, Map<number, bigint>>> {
  const sonuc = new Map<number, Map<number, bigint>>();
  for (const n of await sorgular.emirlerinYerdekiNetleri(db, malzemeId, konumId, havuz.uyeler.map((u) => u.id))) {
    const l = sonuc.get(n.partiId) ?? new Map<number, bigint>();
    sonuc.set(n.partiId, l.set(n.uretimEmriId, binde(n.net)));
  }
  for (const l of sonuc.values()) {
    const alttan = [...l.keys()].sort((a, b) => havuz.aile.ustleri(b).length - havuz.aile.ustleri(a).length);
    for (const u of alttan) {
      let eksik = -(l.get(u) ?? 0n);
      for (const ust of havuz.aile.ustleri(u)) {
        const al = enAz(art(eksik), art(l.get(ust) ?? 0n));
        l.set(ust, (l.get(ust) ?? 0n) - al);
        eksik -= al;
      }
      if (benim.includes(u)) l.delete(u); else l.set(u, art(l.get(u) ?? 0n));
    }
  }
  return sonuc;
}

// azalan: verilirse hurda yeni sayılmamıştır; sağlamı bu kadar azaltılan adımın düşmemiş hurdası düşer (parça zaten hurdadır).
export async function donenHurdayiDus(db: Db, h: DonenHurdasi, miktar: bigint, azalan = false): Promise<{ uyari: string | null; dusen: bigint }> {
  const emirler = [h.uretimEmriId, ...await emrinBirlesmisKollari(db, h.uretimEmriId)];
  await donenAilesiniKilitle(db, emirler);
  const d = { malzemeId: h.malzemeId, uretimEmriId: h.uretimEmriId, emirler };
  // Düzeltmede adımın düşmemiş hurdası sağlamdan çıkan parçayı harcamış sayılmaz: hangisinin o parça olduğunu şimdi sağlam söyler.
  const yazilmamis = !azalan ? miktar : art(await oncekiSayilan(db, h.uretimEmriId, h.isEmriId, 'hurda', 0n)
    - toplam(await sorgular.geriAlinmamisHurdaCikislari(db, h.uretimEmriId, h.isEmriId, h.malzemeId, sorgular.HURDA_ACIKLAMASI)));
  const istenen = enAz(miktar, yazilmamis);
  if (istenen <= 0n) return { uyari: null, dusen: 0n };
  const havuz = await donenHavuzu(db, d, { isEmriId: h.isEmriId, fark: yazilmamis, gecilen: h.hataliAdim ?? h.isEmriId, duzeltme: azalan });
  if (havuz === null) return { uyari: null, dusen: 0n };
  const dusecek = enAz(istenen, havuz.sayilmamis, await dusmemisHurda(db, h, havuz));
  let kalan = dusecek;
  if (kalan <= 0n) return { uyari: null, dusen: 0n };
  // Parça birkaç yerden düşebilir: satırları tek sırayla kilitlenir, yoksa aynı anda taşıyan istekle birbirini bekler.
  await sorgular.lotSatirlariniKilitle(db, h.malzemeId, havuz.uyeler.map((u) => u.id));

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
  const cikan = new Map<number, { konumId: number; giden: bigint }[]>();
  for (const u of havuz.uyeler) {
    const konumId = sonKonumlari.get(u.id) ?? null;
    if (konumId !== null) cikan.set(u.id, await istasyonaGelenler(db, h.malzemeId, konumId, [u.id]));
  }
  // 5564: istasyondan işin adıyla giden, onun saydığından fazlaysa aynı istasyonda sayan başka üyenin bitirdiğidir.
  const gideni = (u: { id: number }): bigint => (cikan.get(u.id) ?? []).reduce((t, x) => t + x.giden, 0n);
  const sayanlar = (konumId: number): typeof havuz.uyeler => havuz.uyeler.filter((x) => sonKonumlari.get(x.id) === konumId);
  const sonKonumMu = (konumId: number): boolean => [...sonKonumlari.values()].includes(konumId);
  // Ailenin parçası istasyonda tek satırda durur: başkalarının oraya getirdiği (net) onlarındır, hurda ondan düşülmez.
  const istasyondan = async (konumId: number, benim: readonly number[]): Promise<void> => {
    const netler = await baskalarininki(db, h.malzemeId, konumId, havuz, benim);
    let bitmis = 0n, fazlaGiden = sayanlar(konumId).reduce((t, u) => t + art(gideni(u) - u.saglam), 0n);
    for (const u of sayanlar(konumId)) {
      const bitirdigi = art(u.saglam - gideni(u)), giden = enAz(bitirdigi, fazlaGiden), duran = bitirdigi - giden;
      fazlaGiden -= giden;
      bitmis += art(duran - (benim.includes(u.id) ? 0n : [...netler].reduce((t, [, l]) => t + (l.get(u.id) ?? 0n), 0n)));
    }
    const baskasinin = new Map([...netler].map(([partiId, l]) => [partiId, [...l.values()].reduce((t, x) => t + x, 0n)]));
    const statuler = h.statuId === null ? [null] : [h.statuId, null];
    const satirlar = [];
    for (const statuId of statuler) for (const b of await sorgular.konumdakiParcaBakiyeleri(db, konumId, h.malzemeId, statuId, FASON_KALITELERI)) satirlar.push({ ...b, konumId, statuId });
    // Aynı kaliteli satırlarda bitmiş parça ayırt edilemez; sayılan önce adımın hâlindeki satırdan karşılanır.
    for (const b of satirlar.filter((x) => havuz.uyeler.some((u) => u.id === x.partiEmriId))) {
      let olan = art(binde(b.miktar) - binde(b.ayrilan));
      const onlarin = enAz(olan, baskasinin.get(b.partiId!) ?? 0n);
      baskasinin.set(b.partiId!, (baskasinin.get(b.partiId!) ?? 0n) - onlarin);
      olan -= onlarin;
      const bitmisi = enAz(olan, bitmis);
      bitmis -= bitmisi;
      if (lotlari(soy)(b)) await dus({ ...b, partiId: b.partiId! }, enAz(kalan, olan - bitmisi));
    }
  };
  const benim: number[] = [];
  // 5268: üst işin paylaşılmamış parçasını kardeş kendi adıyla taşımış olabilir; başka yerde kalmadıysa oradan düşer.
  const ortaklar = havuz.uyeler.filter((u) => !u.dondu && !soy.includes(u.id)).map((u) => u.id);
  for (const adiyla of [emirler, ...ustler.map((u) => [u]), ortaklar]) {
    benim.push(...adiyla);
    if (kalan > 0n) await istasyondan(h.konumId, benim);
    if (kalan > 0n) for (const b of await kabuldekiDonenler(db, d, adiyla, soy)) await dus(b, enAz(kalan, art(binde(b.miktar) - binde(b.ayrilan)), b.pay));
    for (const emirId of kalan > 0n ? adiyla : []) {
      const konumId = sonKonumlari.get(emirId) ?? null;
      let biten = konumId === null ? 0n : sayanlar(konumId).reduce((t, u) => t + u.saglam, 0n);
      for (const b of await depoPaylari(db, { malzemeId: h.malzemeId, konumId: 0 }, [emirId], cikan.get(emirId) ?? [])) {
        if (sonKonumMu(b.konumId)) { await istasyondan(b.konumId, benim); continue; }
        const bitmis = enAz(b.gideni, biten);
        biten -= bitmis;
        await dus(b, enAz(kalan, art(binde(b.miktar) - binde(b.ayrilan)), b.pay - bitmis));
      }
    }
  }
  const dusen = dusecek - kalan;
  return kalan <= 0n || azalan ? { uyari: null, dusen } : { dusen, uyari: `Hurda sayılan ${adet(kalan)} parça yolda ya da yeri bulunamadığı için stoktan düşülmedi. Teslim alınınca hurda sayımını geri alıp yeniden girin.` };
}

// Sayım azaltılınca boşa çıkan parça düşmemiş hurdanındır: önce adımın kendisinin, sonra emirden hatalı ayrılıp hurda olanın, sonra ailenin
// ötekilerinin (kardeşin fazla sayımı sürerken girilmiş hurda düşmemiştir). Düşen miktar döner.
export async function azalaninHurdasiniDus(db: Db, h: DonenHurdasi, azalan: bigint): Promise<bigint> {
  let kalan = azalan - (await donenHurdayiDus(db, h, azalan, true)).dusen;
  const havuz = kalan <= 0n ? null : await donenHavuzu(db, { malzemeId: h.malzemeId, uretimEmriId: h.uretimEmriId, emirler: [h.uretimEmriId] });
  if (havuz === null) return azalan - kalan;
  const sira = [h.uretimEmriId];
  for (const id of sira) sira.push(...havuz.uyeler.map((u) => u.id).filter((x) => havuz.aile.hatalisi(x) === id && !sira.includes(x)));
  sira.push(...havuz.uyeler.map((u) => u.id).filter((x) => !sira.includes(x)));
  const adimlar = await emirlerinIsEmriIdleri(db, sira);
  const sayilan = await aralikAdetleri(db, 'is_emri', [...adimlar.values()].flat(), '-infinity', 'infinity');
  for (const uretimEmriId of sira) for (const isEmriId of adimlar.get(uretimEmriId) ?? []) {
    if (kalan <= 0n) return azalan;
    if (isEmriId === h.isEmriId || (sayilan.get(isEmriId)?.hurda ?? 0) <= 0) continue;
    const kayit = (await hataliKayitlari(db, { acik: false, emirId: uretimEmriId, kararli: true })).find((k) => k.kaliteIsEmriId === isEmriId);
    const hataliAdim = kayit?.isEmri.id ?? null;
    const istasyonId = (await isEmriOzetleri(db, [hataliAdim ?? isEmriId])).get(hataliAdim ?? isEmriId)?.istasyonId ?? null;
    const konumId = istasyonId === null ? null : await sorgular.istasyonKonumu(db, istasyonId);
    kalan -= (await donenHurdayiDus(db, { ...h, uretimEmriId, isEmriId, hataliAdim, konumId: konumId ?? h.konumId }, kalan, true)).dusen;
  }
  return azalan - kalan;
}

// Hurda geri alınınca önce düşmemiş olanı, sonra düşmüş olanı geri gelir; parça düştüğü yere ve kalitesine döner.
// Stoğa geri gelen miktar döner; hurdanın yerine yeni ürün yazılmışsa çağıran onu gelen parçayla değiştirir (fazlaGirisleriKaldir).
export async function donenHurdayiGeriAl(db: Db, h: DonenHurdasi, azalan: bigint): Promise<bigint> {
  const emirler = [h.uretimEmriId, ...await emrinBirlesmisKollari(db, h.uretimEmriId)];
  await donenAilesiniKilitle(db, emirler);
  const cikislar = await sorgular.geriAlinmamisHurdaCikislari(db, h.uretimEmriId, h.isEmriId, h.malzemeId, sorgular.HURDA_ACIKLAMASI);
  if (cikislar.length === 0) return 0n;
  await sorgular.lotSatirlariniKilitle(db, h.malzemeId, (await emirAilesi(db, emirler)).uyeler.concat(emirler));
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
  return geri - kalan;
}
