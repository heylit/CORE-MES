import type { Db } from '#cekirdek/db.ts';
import type { TeslimDurumu } from '#paylasilan/sozlesme/stok.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { fasonIsEmirleri } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, KULLANILABILIR_KONUM_TURLERI, teslimEtiketAdimlari } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { sevkiyatAlanlari } from './depo.ts';
import { emirNoHaritasi } from './ortak.ts';
import { teslimRotasi } from './teslim-rotasi.ts';
import { statuler } from './uretim.ts';

// 4404: teslimde basılan malzeme etiketinin değerleri. Yapıldığı kaynak, sonraki hedef yerdir; adım no emrin rotasından gelir.
// Lot yalnız teslimin partisinden; parti boşsa boş kalır (uydurulmaz).
export interface TeslimEtiketi {
  id: number; no: string; durum: TeslimDurumu; malzemeKod: string | null; malzemeAd: string | null; miktar: string; birim: string | null; statuAd: string | null;
  // 5415: fasona gidecek parçada birakildi, parçanın bırakıldığı yerdir; firma null ise iş açıktır ama firması seçilmemiştir.
  kaynak: { ad: string; opNo: number | null; depo: boolean; birakildi?: string }; hedef: { ad: string; opNo: number | null; depo: boolean; sevk: boolean; fason?: boolean; firma?: string | null };
  uretimEmriId: number | null; emirNo: string | null; lotNo: string | null; gonderenAd: string | null; gonderim: string;
  // 4706: parça bir üretim lotunun; etiket o lotun malzeme kartıdır.
  uretimLotu: boolean;
  // 5702: parçanın stoktaki kendisi; ham madde lotu bununla bulunur (etiketHammaddeleri).
  malzemeId: number; statuId: number | null; partiId: number | null;
}

// 4475: depo rafı, kabul alanı ya da zemini etikette "DEPO" yazar; istasyon, ara alan ve kalite alanı yazmaz.
export const depoMu = (u: { tur: string } | undefined): boolean => u !== undefined && (KULLANILABILIR_KONUM_TURLERI as readonly string[]).includes(u.tur);

// Fasona gidecek parçanın firması (seçilmediyse null, işi artık açık değilse yok) ve sevkiyat alanının haritadaki yeri, o anki hâliyle: "Yeniden bas" da
// bugünkünü yazar.
async function fasonBilgisi(db: Db): Promise<{ firma: (isEmriId: number) => { firma?: string | null }; adimi: (uretimEmriId: number, opNo: number) => number | null; alan: (konumId: number, ad: string) => string }> {
  const isler = await fasonIsEmirleri(db);
  const firmalar = await firmaAdlari(db, isler.flatMap((f) => (f.firmaId === null ? [] : [f.firmaId])));
  const alanlar = new Map((await sevkiyatAlanlari(db)).map((a) => [a.konumId, a]));
  return {
    firma: (isEmriId) => { const f = isler.find((x) => x.isEmriId === isEmriId); return f === undefined ? {} : { firma: f.firmaId === null ? null : firmalar.get(f.firmaId) ?? null }; },
    adimi: (uretimEmriId, opNo) => isler.find((x) => x.uretimEmriId === uretimEmriId && x.opNo === opNo)?.isEmriId ?? null,
    alan: (konumId, ad) => { const a = alanlar.get(konumId); return a?.yer == null ? `Sevkiyat alanı: ${ad}` : `Sevkiyat alanı: ${ad}, ${a.yer}`; },
  };
}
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
  const lotlu = await sorgular.partiLotlari(db, satirlar.flatMap((t) => (t.partiId === null ? [] : [t.partiId])));
  const sonuc: TeslimEtiketi[] = [];
  const fason = satirlar.some((t) => uclar.get(t.hedefKonumId)?.tur === 'sevkiyat' && t.isEmriId !== null) ? await fasonBilgisi(db) : null;
  for (const t of satirlar) {
    const k = uclar.get(t.kaynakKonumId);
    const h = uclar.get(t.hedefKonumId);
    const adimlar = t.uretimEmriId === null ? [] : await teslimRotasi(db, t.uretimEmriId, t.statuId !== null);
    const op = teslimEtiketAdimlari(adimlar, k?.istasyonId ?? null, t.isEmriId, t.statuId);
    // 4666: adıma bağlanmamış teslimde sonraki rotadaki adımdır, bırakılan yer değil: etiket "OP 20 Isıl işlem" yazar.
    // 5031: fason için sevkiyat alanına taşınan parça müşteriye değil firmaya gidecek: "FASON · OP 20 Kaplama".
    const fasona = op.bagli && op.hedef !== null && op.hedef.istasyonId === null && h?.tur === 'sevkiyat';
    const hedef = op.hedef !== null && (!op.bagli || fasona)
      ? { ad: op.hedef.ad, opNo: op.hedef.opNo, depo: false, sevk: false, ...(fasona ? { fason: true, ...(t.isEmriId === null ? {} : fason?.firma(t.isEmriId)) } : {}) }
      : { ad: h?.ad ?? h?.kod ?? '', opNo: op.hedef?.opNo ?? null, depo: depoMu(h), sevk: h?.tur === 'sevkiyat' };
    const m = malzemeler.get(t.malzemeId);
    sonuc.push({
      id: t.id, no: t.no, durum: t.durum, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, miktar: etiketsiz(t), birim: m?.birim ?? null,
      statuAd: t.statuId === null ? null : statuAdlari.get(t.statuId) ?? null,
      kaynak: { ad: k?.ad ?? k?.kod ?? '', opNo: op.kaynak?.opNo ?? null, depo: depoMu(k), ...(fasona && fason !== null ? { birakildi: fason.alan(t.hedefKonumId, h?.ad ?? h?.kod ?? '') } : {}) }, hedef,
      uretimEmriId: t.uretimEmriId, emirNo: t.uretimEmriId === null ? null : nolar.get(t.uretimEmriId) ?? null,
      lotNo: await teslimLotu(db, t.partiId), gonderenAd: kisiler.get(t.gonderenKisiId) ?? null, gonderim: t.gonderim, uretimLotu: t.partiId !== null && lotlu.has(t.partiId),
      malzemeId: t.malzemeId, statuId: t.statuId, partiId: t.partiId,
    });
  }
  return sonuc;
}

// Etikette yazan lot numarası. 5703: partisi boş parçanın lotu bilinmiyordur; emrin açık kartı başka lotun ya da başka malzemenin olabilir.
export async function teslimLotu(db: Db, partiId: number | null): Promise<string | null> {
  if (partiId === null) return null;
  // 4694: üretim lotunun işlenmiş parçası kendi LT parti numarasıyla durur; etikette lotun numarası yazılır (bölünen lotta yeni numara).
  return await sorgular.partininUretimLotNo(db, partiId) ?? (await sorgular.partiLotEtiketi(db, partiId))?.lotNo ?? null;
}

// 4570: teslimsiz üretim etiketi teslim etiketinin alanlarıyla basılır. Yapıldığı istasyonun çıkış adımı, sonraki aynı istasyondaki adım ya
// da fason adımdır; değerler yalnız etiket kaydından ve kaydın bağlı olduğu emir, parti ve statüden okunur.
export interface UretimEtiketi extends Omit<TeslimEtiketi, 'durum' | 'hedef'> { hedef: TeslimEtiketi['hedef'] & { fason: boolean } }
export async function uretimEtiketleri(db: Db, idler: readonly number[]): Promise<UretimEtiketi[]> {
  const satirlar = await sorgular.uretimEtiketleriBul(db, [...new Set(idler)]);
  if (satirlar.length === 0) return [];
  const malzemeler = await malzemeOzetleri(db, satirlar.map((t) => t.malzemeId));
  const uclar = new Map((await sorgular.teslimUclari(db, [...new Set(satirlar.map((t) => t.konumId))])).map((u) => [u.konumId, u]));
  const kisiler = await kisiAdlari(db, [...new Set(satirlar.map((t) => t.kisiId))]);
  const nolar = await emirNoHaritasi(db, satirlar.map((t) => t.uretimEmriId));
  const statuAdlari = new Map((await statuler(db)).statuler.map((s) => [s.id, s.ad]));
  const lotlu = await sorgular.partiLotlari(db, satirlar.flatMap((t) => (t.partiId === null ? [] : [t.partiId])));
  const fason = satirlar.some((e) => e.fason) ? await fasonBilgisi(db) : null;
  const birakmalar = new Map((await sorgular.etiketlerinDevirleri(db, satirlar.filter((e) => e.fason).map((e) => e.id))).map((d) => [d.etiketId, d]));
  const birakmaYerleri = new Map((await sorgular.teslimUclari(db, [...birakmalar.values()].flatMap((d) => (d.hedefKonumId === null ? [] : [d.hedefKonumId])))).map((u) => [u.konumId, u]));
  const sonuc: UretimEtiketi[] = [];
  for (const e of satirlar) {
    const k = uclar.get(e.konumId);
    const m = malzemeler.get(e.malzemeId);
    const ad = k?.ad ?? k?.kod ?? '';
    const b = birakmalar.get(e.id);
    const hedef = b?.hedefKonumId == null ? null : birakmaYerleri.get(b.hedefKonumId);
    const isEmriId = b?.isEmriId ?? fason?.adimi(e.uretimEmriId, e.hedefOpNo) ?? null;
    sonuc.push({
      id: e.id, no: e.no, malzemeId: e.malzemeId, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, miktar: e.miktar, birim: m?.birim ?? null,
      statuAd: e.statuId === null ? null : statuAdlari.get(e.statuId) ?? null,
      kaynak: { ad, opNo: e.cikisOpNo, depo: false, ...(b === undefined ? {} : { birakildi: hedef == null ? `Çıkış alanı: ${ad}` : fason!.alan(hedef.konumId, hedef.ad ?? hedef.kod) }) },
      hedef: { ad: e.hedefAd ?? '', opNo: e.hedefOpNo, depo: false, sevk: false, fason: e.fason, ...(isEmriId === null || !e.fason ? {} : fason?.firma(isEmriId)) },
      uretimEmriId: e.uretimEmriId, emirNo: nolar.get(e.uretimEmriId) ?? null,
      lotNo: await teslimLotu(db, e.partiId), gonderenAd: kisiler.get(e.kisiId) ?? null, gonderim: e.zaman, uretimLotu: e.partiId !== null && lotlu.has(e.partiId),
      statuId: e.statuId, partiId: e.partiId,
    });
  }
  return sonuc;
}
