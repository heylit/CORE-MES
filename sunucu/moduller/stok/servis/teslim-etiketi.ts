import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Db } from '#cekirdek/db.ts';
import type { TeslimDurumu } from '#paylasilan/sozlesme/stok.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { adimliEmirAyrintisi } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, KULLANILABILIR_KONUM_TURLERI, teslimEtiketAdimlari } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirNoHaritasi } from './ortak.ts';
import { statuler } from './uretim.ts';

// 4404: teslimde basılan malzeme etiketinin değerleri. Yapıldığı kaynak, sonraki hedef yerdir; adım no emrin rotasından gelir.
// Lot teslimin partisinden; parti boşsa emrin tek açık refakat partisinden (Risk k2), birden çoksa boş kalır (uydurulmaz).
export interface TeslimEtiketi {
  id: number; no: string; durum: TeslimDurumu; malzemeKod: string | null; malzemeAd: string | null; miktar: string; birim: string | null; statuAd: string | null;
  kaynak: { ad: string; opNo: number | null; depo: boolean }; hedef: { ad: string; opNo: number | null; depo: boolean; sevk: boolean };
  uretimEmriId: number | null; emirNo: string | null; lotNo: string | null; gonderenAd: string | null; gonderim: string;
}

// 4475: depo rafı, kabul alanı ya da zemini etikette "DEPO" yazar; istasyon, ara alan ve kalite alanı yazmaz.
const depoMu = (u: { tur: string } | undefined): boolean => u !== undefined && (KULLANILABILIR_KONUM_TURLERI as readonly string[]).includes(u.tur);

// Sorgular sırayla gider (aynı istemciye eşzamanlı sorgu verilmez). Olmayan kimlik sonuçta yoktur.
export async function teslimEtiketleri(db: Db, idler: readonly number[]): Promise<TeslimEtiketi[]> {
  const satirlar: sorgular.TeslimHam[] = [];
  for (const id of new Set(idler)) { const t = await sorgular.teslimBul(db, id); if (t) satirlar.push(t); }
  if (satirlar.length === 0) return [];
  const malzemeler = await malzemeOzetleri(db, satirlar.map((t) => t.malzemeId));
  const uclar = new Map((await sorgular.teslimUclari(db, [...new Set(satirlar.flatMap((t) => [t.kaynakKonumId, t.hedefKonumId]))])).map((u) => [u.konumId, u]));
  const kisiler = await kisiAdlari(db, [...new Set(satirlar.map((t) => t.gonderenKisiId))]);
  const nolar = await emirNoHaritasi(db, satirlar.map((t) => t.uretimEmriId));
  const statuAdlari = new Map((await statuler(db)).statuler.map((s) => [s.id, s.ad]));
  // 4570: teslimsiz üretim etiketiyle zaten etiketli pay bu etikete girmez; etiket yalnız etiketsiz kısmın adedini taşır.
  const baglar = await sorgular.teslimEtiketBaglari(db, satirlar.map((t) => t.id));
  const etiketsiz = (t: sorgular.TeslimHam): string => {
    const bagli = baglar.filter((b) => b.teslimId === t.id).reduce((s, b) => s + binde(b.miktar), 0n);
    return bagli === 0n ? t.miktar : bindenMetin(binde(t.miktar) - bagli);
  };
  const sonuc: TeslimEtiketi[] = [];
  for (const t of satirlar) {
    const k = uclar.get(t.kaynakKonumId);
    const h = uclar.get(t.hedefKonumId);
    const adimlar = t.uretimEmriId === null ? [] : await emirAdimlariOku(db, t.uretimEmriId);
    const op = teslimEtiketAdimlari(adimlar, k?.istasyonId ?? null, h?.istasyonId ?? null, t.isEmriId);
    const m = malzemeler.get(t.malzemeId);
    sonuc.push({
      id: t.id, no: t.no, durum: t.durum, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, miktar: etiketsiz(t), birim: m?.birim ?? null,
      statuAd: t.statuId === null ? null : statuAdlari.get(t.statuId) ?? null,
      kaynak: { ad: k?.ad ?? k?.kod ?? '', opNo: op.kaynak, depo: depoMu(k) }, hedef: { ad: h?.ad ?? h?.kod ?? '', opNo: op.hedef, depo: depoMu(h), sevk: h?.tur === 'sevkiyat' },
      uretimEmriId: t.uretimEmriId, emirNo: t.uretimEmriId === null ? null : nolar.get(t.uretimEmriId) ?? null,
      lotNo: await teslimLotu(db, t), gonderenAd: kisiler.get(t.gonderenKisiId) ?? null, gonderim: t.gonderim,
    });
  }
  return sonuc;
}

async function emirAdimlariOku(db: Db, uretimEmriId: number): Promise<{ id: number; opNo: number; sira: number; istasyonId: number | null; tamam: boolean }[]> {
  const e = await adimliEmirAyrintisi(db, uretimEmriId).catch((h: unknown) => { if (h instanceof UygulamaHatasi) return null; throw h; });
  return (e?.isEmirleri ?? []).map((i) => ({ id: i.id, opNo: i.opNo, sira: i.sira, istasyonId: i.istasyon?.id ?? null, tamam: i.durum === 'tamam' }));
}

async function teslimLotu(db: Db, t: Pick<sorgular.TeslimHam, 'partiId' | 'uretimEmriId'>): Promise<string | null> {
  if (t.partiId !== null) return (await sorgular.partiLotEtiketi(db, t.partiId))?.lotNo ?? null;
  if (t.uretimEmriId === null) return null;
  const acik = (await sorgular.emrinRefakatPartileri(db, t.uretimEmriId)).filter((r) => r.durum === 'acik' && r.lotNo !== null);
  return acik.length === 1 ? acik[0]!.lotNo : null;
}

// 4570: teslimsiz üretim etiketi teslim etiketinin alanlarıyla basılır. Yapıldığı istasyonun çıkış adımı, sonraki aynı istasyondaki adım ya
// da fason adımdır; değerler yalnız etiket kaydından ve kaydın bağlı olduğu emir, parti ve statüden okunur.
export interface UretimEtiketi extends Omit<TeslimEtiketi, 'durum' | 'hedef'> { malzemeId: number; hedef: TeslimEtiketi['hedef'] & { fason: boolean } }
export async function uretimEtiketleri(db: Db, idler: readonly number[]): Promise<UretimEtiketi[]> {
  const satirlar = await sorgular.uretimEtiketleriBul(db, [...new Set(idler)]);
  if (satirlar.length === 0) return [];
  const malzemeler = await malzemeOzetleri(db, satirlar.map((t) => t.malzemeId));
  const uclar = new Map((await sorgular.teslimUclari(db, [...new Set(satirlar.map((t) => t.konumId))])).map((u) => [u.konumId, u]));
  const kisiler = await kisiAdlari(db, [...new Set(satirlar.map((t) => t.kisiId))]);
  const nolar = await emirNoHaritasi(db, satirlar.map((t) => t.uretimEmriId));
  const statuAdlari = new Map((await statuler(db)).statuler.map((s) => [s.id, s.ad]));
  const sonuc: UretimEtiketi[] = [];
  for (const e of satirlar) {
    const k = uclar.get(e.konumId);
    const m = malzemeler.get(e.malzemeId);
    sonuc.push({
      id: e.id, no: e.no, malzemeId: e.malzemeId, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, miktar: e.miktar, birim: m?.birim ?? null,
      statuAd: e.statuId === null ? null : statuAdlari.get(e.statuId) ?? null,
      kaynak: { ad: k?.ad ?? k?.kod ?? '', opNo: e.cikisOpNo, depo: false },
      hedef: { ad: e.hedefAd ?? '', opNo: e.hedefOpNo, depo: false, sevk: false, fason: e.fason },
      uretimEmriId: e.uretimEmriId, emirNo: nolar.get(e.uretimEmriId) ?? null,
      lotNo: await teslimLotu(db, { partiId: e.partiId, uretimEmriId: e.uretimEmriId }), gonderenAd: kisiler.get(e.kisiId) ?? null, gonderim: e.zaman,
    });
  }
  return sonuc;
}
