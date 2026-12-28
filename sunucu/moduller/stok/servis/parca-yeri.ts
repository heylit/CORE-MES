import type { Db } from '#cekirdek/db.ts';
import { depoBekleyenleri } from '../../sevkiyat/disari.ts';
import { emirMalzemeleri, emirlerinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { bindenMetin, birimSayisi, YERI_BILINMIYOR, gidecekYerleri, parcaYerleri, yerMetni } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { EmirParcaYeri } from '../sorgular.ts';
import { fasonaGidenParcalar } from './dis-akis.ts';
import { FASON_KALITELERI } from './fason-payi.ts';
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

// Biten ürünün yeri, emir başına. Firmaya bağlı yerdeki (yolda, fason) ürün depodan çıkacak ürün değildir.
export async function urunYerMetinleri(db: Db, l: readonly { uretimEmriId: number | null; malzemeNo: number | null }[]): Promise<Map<number, string>> {
  const urunler = new Map(l.flatMap((x) => (x.uretimEmriId === null || x.malzemeNo === null ? [] : [[x.uretimEmriId, x.malzemeNo] as const])));
  const yerler = await emirYerleri(db, [...urunler.keys()]);
  return new Map([...urunler].map(([emir, urun]) => [emir, yerMetni((yerler.get(emir) ?? []).filter((y) => y.malzemeId === urun && !y.firmada))]));
}

// Fasona gidecek parçanın yeri, adım başına: gidişin aradığı parça (önceki adımın çıktı kartı ya da statüsü). Statüsü çözülemeyen satın
// alma malında yer yazılmaz: ham malzemenin yeri parçanınmış gibi görünürdü.
// alanDisinda (5031): taşınabilir parçadan haritada çizili sevkiyat alanında olmayan var. Çizili alan yoksa taşınacak yer de yoktur (5415).
export interface FasonaGidecekYeri { metin: string; alanDisinda: boolean }
export async function fasonaGidecekYerleri(db: Db, l: readonly { uretimEmriId: number; isEmriId: number; gidecek: number }[]): Promise<Map<number, FasonaGidecekYeri>> {
  if (l.length === 0) return new Map();
  const emirIdleri = [...new Set(l.map((x) => x.uretimEmriId))];
  const urunler = await emirMalzemeleri(db, emirIdleri);
  const yerler = await emirYerleri(db, emirIdleri);
  const birimler = await emirlerinParcaBirimleri(db, emirIdleri);
  const sonuc = new Map<number, FasonaGidecekYeri>();
  const cizili = new Set((await sorgular.sevkiyatKonumlari(db)).flatMap((k) => (k.alanId === null ? [] : [k.id])));
  for (const x of l) {
    let alanDisinda = false;
    const urun = urunler.get(x.uretimEmriId)?.malzemeNo ?? null;
    const metinler = (urun === null ? [] : await fasonaGidenParcalar(db, x.uretimEmriId, urun, x.isEmriId)).map((p) => {
      if (!p.emirPartisi && p.statuId === null) return YERI_BILINMIYOR;
      // Birleştirmede adet, birleşen adettir: iki parça veren dalın 18'i 9 yazılır.
      const birAdet = (p.dallar.length > 0 ? null : parcaBirimi(p, birimler.get(x.uretimEmriId) ?? [])) ?? birimSayisi(p.birim);
      const yerleri = gidecekYerleri((yerler.get(x.uretimEmriId) ?? [])
        .filter((y) => y.malzemeId === p.malzemeId && y.statuId === p.statuId && !y.firmada && !y.hataliPayi).map((y) => ({ ...y, birAdet })), x.gidecek);
      alanDisinda ||= cizili.size > 0 && yerleri.some((y) => !cizili.has(y.konumId) && FASON_KALITELERI.includes(y.kalite) && Number(y.miktar) > Number(y.yolda));
      const yer = yerMetni(yerleri);
      return p.dallar.length === 0 ? yer : `OP ${p.dallar.join(', ')}: ${yer}`;
    });
    sonuc.set(x.isEmriId, { metin: metinler.join(' · ') || YERI_BILINMIYOR, alanDisinda });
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
