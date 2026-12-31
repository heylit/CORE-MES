// 5737: payından fazla sayan parti, kardeşi parçasını sayacak olabilir diye reddedilmiş parçayı almış olabilir. Partiler operasyonu bitirince kardeşte
// sağlam arttıysa sayılan o sağlamdır: kırmızılık, sayılmış parçadan sayılmamış parçaya geçer. Adetler ve yerler değişmez.
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { adimGecisi, bolunmeAileleri, emirAdimlari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { kaliteDegistir } from './hareket.ts';
import { type Hal, halleriKilitle, isinHalleri } from './isin-halleri.ts';
import { enAzi, sifirdan } from './miras.ts';
import { sayimDonusumleriniYaz, tutmaHareketiniYaz } from './tutan.ts';
import { lotaDevret, lotPartisiSagla } from './uretim-lotu.ts';
import { reddedenKaydi } from './urun-hesabi.ts';
import { acikUygunsuzlukTutar } from './uygunsuzluk-tutar.ts';

const ACIKLAMA = 'Reddedilen parça sayılmamış, sağlamı sayılmıştır';
// isEmriId: biten operasyon; null (geç gelen ret): partilerin hepsinin bitirdiği operasyonlar.
export async function partilerinKirmizisiniGeriKoy(db: Db, g: { uretimEmriId: number; isEmriId: number | null; kisiId: number }): Promise<void> {
  const aile = await bolunmeAileleri(db, [g.uretimEmriId], true), ben = aile.find((x) => x.id === g.uretimEmriId);
  if (ben === undefined || ben.ayrildigiEmirId !== null) return;
  const kok = ben.ustId ?? ben.id, partiler = aile.filter((x) => x.ustId === kok && x.ayrildigiEmirId === null && !x.iptal).map((x) => x.id);
  if (partiler.length < 2) return;
  const adimlar = (await emirAdimlari(db, partiler)).filter((a) => a.durum !== 'iptal'), biten = (opNo: number): boolean => adimlar.every((a) => a.opNo !== opNo || a.durum === 'tamam');
  const bitenler = [...new Set(adimlar.filter((a) => g.isEmriId === null || a.isEmriId === g.isEmriId).map((a) => a.opNo))].filter(biten).sort((a, b) => a - b);
  if (bitenler.length === 0) return;
  await islemKilidiAl(db, 'stok_kardes_kapanisi', kok);
  for (const opNo of bitenler) await operasyondanGeriKoy(db, g.kisiId, adimlar.find((a) => a.opNo === opNo)!);
}
async function operasyondanGeriKoy(db: Db, kisiId: number, g: { uretimEmriId: number; isEmriId: number }): Promise<void> {
  const gecis = await adimGecisi(db, g.uretimEmriId, { verilmisler: true });
  if (gecis === null || !gecis.duzRota()) return;
  const haller = await isinHalleri(db, gecis, null, gecis.butunAdimlar()), uyeler = gecis.emirler();
  const asil = gecis.asilAdim(g.isEmriId), i = haller.findIndex((h) => h.adimlar.includes(asil));
  if (i < 1) return;
  await halleriKilitle(db, haller);
  // Açık uygunsuzluğun tuttuğu kırmızı onun kararını bekler; partinin lotunu tutuyorsa sağlama dönen parça da o lota girmez.
  const oku = async (h: Hal, kalite: 'serbest' | 'red') => {
    const netler = (await sorgular.kaliteNetleri(db, h.malzemeId, h.statuId, kalite)).filter((n) => uyeler.includes(n.uretimEmriId));
    if (kalite === 'serbest' || netler.length === 0) return netler;
    const partileri = new Map<number, number[]>();
    for (const id of new Set(netler.map((n) => n.uretimEmriId))) {
      const [lotId] = await sorgular.islerinAcikLotlari(db, [id]);
      partileri.set(id, lotId === undefined ? [] : (await sorgular.lotPartileri(db, lotId)).map((p) => p.partiId));
    }
    const lotlari = (n: { uretimEmriId: number; partiId: number | null }): number[] => [...(n.partiId === null ? [] : [n.partiId]), ...partileri.get(n.uretimEmriId)!];
    const tutulan = await acikUygunsuzlukTutar(db, netler.flatMap((n) => lotlari(n).map((partiId) => ({ partiId }))));
    return netler.filter((n) => !lotlari(n).some((x) => tutulan.has(x)));
  };
  const adet = (h: Hal, l: readonly { net: string }[]): number => h.olcek.adede(l.reduce((t, n) => t + binde(n.net), 0n));
  const hesapta = (h: Hal): number => gecis.yerler().filter((y) => h.adimlar.includes(y.adim) && y.hal === 'red').reduce((t, y) => t + y.adet, 0);
  const cevir = async (h: Hal, kaynak: 'serbest' | 'red', n: number): Promise<{ hareketId: number; miktar: bigint }[]> => {
    const yazilan: { hareketId: number; miktar: bigint }[] = [];
    let kalan = h.olcek.birim(n);
    const satirlar = await oku(h, kaynak), duran = new Map<string, bigint>(), yer = (r: { konumId: number; partiId: number | null }): string => `${String(r.konumId)}:${String(r.partiId)}`;
    // Kardeşin sayımı ana işin giriş yazdığı parçadan düşer: satırda duran, ailenin netlerinin toplamıdır.
    for (const r of satirlar) duran.set(yer(r), (duran.get(yer(r)) ?? 0n) + binde(r.net));
    for (const r of satirlar) {
      const m = enAzi(enAzi(kalan, sifirdan(binde(r.net))), sifirdan(duran.get(yer(r))!));
      if (m <= 0n) continue;
      kalan -= m;
      duran.set(yer(r), duran.get(yer(r))! - m);
      const hareketId = await kaliteDegistir(db, kisiId, { malzemeId: h.malzemeId, statuId: h.statuId, konumId: r.konumId, partiId: r.partiId, kaynak, hedef: kaynak === 'red' ? 'serbest' : 'red', miktar: m, uretimEmriId: r.uretimEmriId, aciklama: ACIKLAMA, payKendi: r.uretimEmriId });
      yazilan.push({ hareketId, miktar: m });
      if (kaynak === 'red' && r.partiId !== null) await sayanaVer(db, kisiId, h, { ...r, partiId: r.partiId }, m);
    }
    return yazilan;
  };
  const once = haller[i - 1]!, kirmizidan = await sorgular.kirmizidanHarcanan(db, { malzemeId: once.malzemeId, statuId: once.statuId, emirler: uyeler, duzeltme: ACIKLAMA });
  // Elle ya da kararla serbest bırakılan, kişinin gördüğü parçadır: kırmızıya dönmez.
  let n = Math.min(once.olcek.adede(binde(kirmizidan.harcanan)), adet(once, await oku(once, 'serbest')) - once.olcek.adede(binde(kirmizidan.birakilan)));
  const tutan = n <= 0 ? null : reddedenKaydi(gecis, { uretimEmriId: g.uretimEmriId, isEmriId: once.adimlar[0]! });
  for (const h of haller.slice(i)) {
    const m = Math.min(n, adet(h, await oku(h, 'red')) - hesapta(h));
    if (m <= 0) continue;
    // Kırmızılığı bırakan parça önce yazılır: onu tutan kayıtlar yerine kırmızı olan parçaya geçer (5563).
    const birakan = await cevir(h, 'red', m), alan = await cevir(once, 'serbest', m), birimi = (x: bigint): bigint => x * once.olcek.birim(m) / h.olcek.birim(m);
    // Önceki hâlin malzemesinden yapılmış ürünün tutanı geri taşınamaz (malzemeler sırayla işlenir): reddeden karar üründen bırakır, kalanı tutar.
    if (tutan === null || h.malzemeId === once.malzemeId) await sayimDonusumleriniYaz(db, birakan.map((x) => ({ ...x, kalite: 'red', urun: birimi(x.miktar) })), alan.map((x) => ({ ...x, kalite: 'red' })));
    else for (const [olay, l] of [['birak', birakan], ['tut', alan]] as const) for (const { hareketId } of l) await tutmaHareketiniYaz(db, { ...tutan, olay, hareketId, kisiId });
    n -= m;
  }
  // Hurdaya çıkan sağlamdı: çıkmıştır, yalnız geride kalan kırmızı olur.
  const hurda = Math.min(n, once.olcek.adede(binde(kirmizidan.hurda)));
  if (hurda <= 0) return;
  for (const { hareketId } of await cevir(once, 'serbest', hurda)) if (tutan !== null) await tutmaHareketiniYaz(db, { ...tutan, olay: 'tut', hareketId, kisiId });
}

// Ana işin lotundaki kırmızıyı sayan parti, sağlama dönen parçayı kendi lotunda bulur: sonraki operasyonda onu sayar.
async function sayanaVer(db: Db, kisiId: number, h: Hal, r: { uretimEmriId: number; konumId: number; partiId: number }, miktar: bigint): Promise<void> {
  const [lotId] = await sorgular.islerinAcikLotlari(db, [r.uretimEmriId]);
  if (lotId === undefined || (await sorgular.lotPartileri(db, lotId)).some((p) => p.partiId === r.partiId)) return;
  const lot = (await sorgular.refakatPartisiBul(db, lotId))!, hedef = { id: lot.id, lotNo: lot.uretimLotNo!, uretimEmriId: lot.uretimEmriId, malzemeId: lot.malzemeId };
  await lotaDevret(db, kisiId, {
    malzemeId: h.malzemeId, konumId: r.konumId, kaynakParti: r.partiId, hedefParti: await lotPartisiSagla(db, kisiId, hedef, h.malzemeId), miktar: bindenMetin(miktar),
    uretimEmriId: lot.uretimEmriId, aciklama: ACIKLAMA, statuId: h.statuId, kalite: 'serbest',
  });
}
