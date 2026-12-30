import type { Db } from '#cekirdek/db.ts';
import { depoBekleyenleri } from '../../sevkiyat/disari.ts';
import { bolunmeAileleri, emirMalzemeleri, emirlerinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { bindenMetin, birimSayisi, kararBekleyenAdet, YERI_BILINMIYOR, gidecekYerleri, parcaYerleri, yerMetni } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { EmirParcaYeri } from '../sorgular.ts';
import { fasonaGidenParcalar } from './dis-akis.ts';
import { fasonaHazirAdet, kotuHalOkuyucu } from './fason-adet.ts';
import { FASON_KALITELERI } from './fason-payi.ts';
import { alanPaylari, type AlanPaylari, duruslar } from './fason-tasima.ts';
import { sartliPaylari } from './sartli-pay.ts';
import { emirlerinParcaBirimleri, parcaBirimi } from './uretim.ts';

// 4746: emrin parçaları nerede. Depo işlerinin "Nereden"i ile Üretim emri işlerinin "Adetlerin yeri" aynı okumadandır. Birleşmiş kolun
// parçası ana emrindir.
export async function emirYerleri(db: Db, emirIdleri: readonly number[]): Promise<Map<number, EmirParcaYeri[]>> {
  const idler = [...new Set(emirIdleri)];
  if (idler.length === 0) return new Map();
  const ust = new Map([...await emirlerinBirlesmisKollari(db, idler)].flatMap(([ana, kollar]) => kollar.map((kol) => [kol, ana] as const)));
  const sonuc = new Map<number, EmirParcaYeri[]>();
  for (const y of await sartliPayiyla(db, await sorgular.emirlerinParcaYerleri(db, [...idler, ...ust.keys()]))) {
    const emir = ust.get(y.uretimEmriId) ?? y.uretimEmriId;
    sonuc.set(emir, [...(sonuc.get(emir) ?? []), y]);
  }
  return sonuc;
}

// Emirsiz lottaki statülü şartlı parça, istasyon ekranındaki payla aynı hesaptan (4835); payı kalmayan satır düşer.
async function sartliPayiyla(db: Db, yerler: readonly EmirParcaYeri[]): Promise<EmirParcaYeri[]> {
  const sartliMi = (y: EmirParcaYeri): boolean => y.emirsizLot && y.kalite === 'sartli' && y.statuId !== null;
  const p = await sartliPaylari(db, yerler.filter(sartliMi).map((y) => y.malzemeId));
  return yerler.flatMap((y) => {
    if (!sartliMi(y)) return [y];
    const duran = p.satirda(y)?.find((x) => x.uretimEmriId === y.uretimEmriId)?.duran ?? 0n;
    return duran > 0n ? [{ ...y, miktar: bindenMetin(duran) }] : [];
  });
}

// kararBekleyen (5416): bu yerlerde kalite kararı bekleyen adet.
export interface ParcaYeriOzeti { metin: string; kararBekleyen: number }
// Biten ürünün yeri, emir başına. Firmaya bağlı yerdeki (yolda, fason) ürün depodan çıkacak ürün değildir.
export async function urunYerMetinleri(db: Db, l: readonly { uretimEmriId: number | null; malzemeNo: number | null }[]): Promise<Map<number, ParcaYeriOzeti>> {
  const urunler = new Map(l.flatMap((x) => (x.uretimEmriId === null || x.malzemeNo === null ? [] : [[x.uretimEmriId, x.malzemeNo] as const])));
  const yerler = await emirYerleri(db, [...urunler.keys()]);
  return new Map([...urunler].map(([emir, urun]) => {
    const l = (yerler.get(emir) ?? []).filter((y) => y.malzemeId === urun && !y.firmada);
    return [emir, { metin: yerMetni(l), kararBekleyen: kararBekleyenAdet(l) }];
  }));
}

type PayYeri = Pick<EmirParcaYeri, 'malzemeId' | 'statuId' | 'kalite' | 'konumId' | 'yer' | 'miktar' | 'yolda' | 'hedef'>;
async function payYerleri(db: Db, f: { uretimEmriId: number; isEmriId: number; malzemeNo: number }, alan: AlanPaylari): Promise<PayYeri[]> {
  const l = await duruslar(db, f, alan);
  const uclar = new Map((await sorgular.teslimUclari(db, [...new Set(l.map((d) => d.konumId))])).map((u) => [u.konumId, u]));
  return l.flatMap((d) => d.lotlar.map((x) => ({
    malzemeId: d.malzemeId, statuId: d.statuId, kalite: x.kaliteDurumu, konumId: d.konumId, yer: uclar.get(d.konumId)?.ad ?? uclar.get(d.konumId)?.kod ?? YERI_BILINMIYOR,
    miktar: bindenMetin(x.miktar), yolda: '0', hedef: null,
  })));
}

// Fasona gidecek parçanın yeri, adım başına: gidişin aradığı parça (önceki adımın çıktı kartı ya da statüsü). Statüsü çözülemeyen satın
// alma malında yer yazılmaz: ham malzemenin yeri parçanınmış gibi görünürdü.
// alanDisinda (5031): taşınabilir parçadan haritada çizili sevkiyat alanında olmayan var. Çizili alan yoksa taşınacak yer de yoktur (5415).
// hazir (5695): gidecek adedin şimdi gönderilebilen sağlam kısmı.
export interface FasonaGidecekYeri extends ParcaYeriOzeti { alanDisinda: boolean; hazir: number }
export async function fasonaGidecekYerleri(db: Db, l: readonly { uretimEmriId: number; isEmriId: number; gidecek: number }[]): Promise<Map<number, FasonaGidecekYeri>> {
  if (l.length === 0) return new Map();
  const emirIdleri = [...new Set(l.map((x) => x.uretimEmriId))];
  const urunler = await emirMalzemeleri(db, emirIdleri);
  const yerler = await emirYerleri(db, emirIdleri);
  const birimler = await emirlerinParcaBirimleri(db, emirIdleri);
  const sonuc = new Map<number, FasonaGidecekYeri>();
  const sevkiyat = await sorgular.sevkiyatKonumlari(db);
  const bolunen = new Set((await bolunmeAileleri(db, emirIdleri, true)).map((b) => b.id));
  const alan = bolunen.size === 0 ? null : await alanPaylari(db);
  const cizili = new Set(sevkiyat.flatMap((k) => (k.alanId === null ? [] : [k.id])));
  const gidenler = new Map<number, Awaited<ReturnType<typeof fasonaGidenParcalar>>>();
  for (const x of l) {
    const urun = urunler.get(x.uretimEmriId)?.malzemeNo ?? null;
    gidenler.set(x.isEmriId, urun === null ? [] : await fasonaGidenParcalar(db, x.uretimEmriId, urun, x.isEmriId));
  }
  const kotuHalMi = await kotuHalOkuyucu(db, [...gidenler.values()].flatMap((p) => p.map((y) => y.malzemeId)), bolunen);
  for (const x of l) {
    let alanDisinda = false;
    let kararBekleyen = 0;
    const urun = urunler.get(x.uretimEmriId)?.malzemeNo ?? null;
    const parcalar = gidenler.get(x.isEmriId)!;
    // 5415: bölünen işte parça üst işin lotunda ya da adındadır; payı, gönderimin alacağı satırlardan okunur.
    const paylar = urun !== null && alan !== null && bolunen.has(x.uretimEmriId) ? await payYerleri(db, { ...x, malzemeNo: urun }, alan) : [];
    const metinler = parcalar.map((p) => {
      if (!p.emirPartisi && p.statuId === null) return YERI_BILINMIYOR;
      // Birleştirmede adet, birleşen adettir: iki parça veren dalın 18'i 9 yazılır.
      const birAdet = (p.dallar.length > 0 ? null : parcaBirimi(p, birimler.get(x.uretimEmriId) ?? [])) ?? birimSayisi(p.birim);
      const kendi = gidecekYerleri((yerler.get(x.uretimEmriId) ?? [])
        .filter((y) => y.malzemeId === p.malzemeId && y.statuId === p.statuId && !y.firmada && !y.hataliPayi).map((y) => ({ ...y, birAdet })), x.gidecek);
      // Ortak satırdaki pay rezervle bölünür, kesirli olabilir; yazılan tam adettir ve gidecek adedi aşmaz.
      let kalan = x.gidecek;
      const payi = paylar.filter((y) => y.malzemeId === p.malzemeId && y.statuId === p.statuId).map((y) => {
        const adet = Math.min(Math.ceil(Number(y.miktar) / birAdet - 0.001), kalan);
        kalan -= adet;
        return { ...y, birAdet, miktar: (adet * birAdet).toFixed(3) };
      }).filter((y) => Number(y.miktar) > 0);
      const yerleri = payi.length > 0 && Math.abs(kendi.reduce((t, y) => t + Number(y.miktar) / birAdet, 0) - x.gidecek) > 0.001 ? payi : kendi;
      alanDisinda ||= cizili.size > 0 && yerleri.some((y) => !cizili.has(y.konumId) && FASON_KALITELERI.includes(y.kalite) && Number(y.miktar) > Number(y.yolda));
      const yer = yerMetni(yerleri);
      kararBekleyen += kararBekleyenAdet(yerleri);
      return p.dallar.length === 0 ? yer : `OP ${p.dallar.join(', ')}: ${yer}`;
    });
    // İlk operasyonu fason işte burada ürün görünür, giden malzemedir: onun hazırına ayrıca bakılır.
    const hazir = urun !== null && parcalar.some((p) => p.dallar.length > 0 || (p.malzemeId === urun && p.statuId === null) || kotuHalMi(p.malzemeId, undefined, x.uretimEmriId)) ? await fasonaHazirAdet(db, { ...x, malzemeNo: urun }, kotuHalMi) : x.gidecek;
    sonuc.set(x.isEmriId, { metin: metinler.join(' · ') || YERI_BILINMIYOR, alanDisinda, kararBekleyen, hazir });
  }
  return sonuc;
}

// Gidişi yazılmış, depodan çıkmayı bekleyen fason kaleminin yeri, kalem başına: parçanın alındığı yer. Bakiyeden okunsaydı firmanın Yolda'sı
// ya da emrin henüz gönderilmemiş öteki parçasının yeri yazardı.
export async function yazilmisGidisYerleri(db: Db, kalemIdleri: readonly number[]): Promise<Map<number, string>> {
  if (kalemIdleri.length === 0) return new Map();
  const l = (await depoBekleyenleri(db)).flatMap((k) => (!kalemIdleri.includes(k.kalemId) || k.fasonHareketId === null || k.uretimEmriId === null ? []
    : [{ kalemId: k.kalemId, gidisId: k.fasonHareketId, uretimEmriId: k.uretimEmriId }]));
  const yerler = await sorgular.fasonGidisKaynaklari(db, l.map((x) => x.uretimEmriId), l.map((x) => x.gidisId));
  return new Map(l.map((x) => [x.kalemId, yerler.filter((y) => y.gidisId === x.gidisId).map((y) => y.yer).join(' · ') || YERI_BILINMIYOR]));
}

// Emrin parçalarının yeri, emir toplamı ve son bitirdiği adım başına. Parça, emrin ürünü ya da bir adımın çıktısıdır; henüz işlenmemiş
// malzeme girmez.
export interface EmirAdetYerleri { op: Map<number, { yer: string; adet: number }[]>; emir: { yer: string; adet: number }[] }
export async function emirAdetYerleri(db: Db, emirler: readonly { id: number; malzemeNo: number | null }[]): Promise<Map<number, EmirAdetYerleri>> {
  const yerler = await emirYerleri(db, emirler.map((e) => e.id));
  const birimler = await emirlerinParcaBirimleri(db, [...yerler.keys()]);
  const sonuc = new Map<number, EmirAdetYerleri>();
  for (const e of emirler) {
    const parcalar = (yerler.get(e.id) ?? []).flatMap((y) => {
      const b = (birimler.get(e.id) ?? []).find((x) => x.malzemeId === y.malzemeId && x.statuId === y.statuId);
      if (b === undefined && y.malzemeId !== e.malzemeNo) return [];
      return [{ ...y, birAdet: b?.birAdet ?? 1, opNo: b?.opNo ?? null }];
    });
    if (parcalar.length === 0) continue;
    const adetli = (l: typeof parcalar) => parcaYerleri(l).map((k) => ({ yer: k.yer, adet: Math.round(k.adet) }));
    const oplar = [...new Set(parcalar.flatMap((p) => (p.opNo === null ? [] : [p.opNo])))];
    sonuc.set(e.id, { emir: adetli(parcalar), op: new Map(oplar.map((op) => [op, adetli(parcalar.filter((p) => p.opNo === op))])) });
  }
  return sonuc;
}
