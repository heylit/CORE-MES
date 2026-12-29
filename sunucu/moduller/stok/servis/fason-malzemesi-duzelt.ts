import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { FasonMalzemesiDuzeltGovdesi, Hareket, HareketCevabi } from '#paylasilan/sozlesme/stok.ts';
import { KAPANIS_KILITLI, isEmriOzetleri, kapanisSonuclari } from '../../uretim-emirleri/disari.ts';
import { SERBEST_YERLER, binde, bindenMetin, malzemeDuzeltmesi, malzemeDuzeltmesiAciklamasi, sonradanDusmeMetni, type MalzemeDuzeltmesi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { fasonMalzemesiniSor, malzemeSorusu, malzemeyiSec } from './fason-malzemesi.ts';
import { geriDonenLotuKilitle, geriDoneniAyir } from './geri-donen.ts';
import { bakiyeDegistir, emirNoHaritasi, hareket, kilitliOlan, korumali, siraliKilitle } from './ortak.ts';

// 5464: ilk operasyonu fason olan işin dönüşünde yanlış verilen malzeme cevabı iş bittikten sonra da düzeltilir. Dönüşün kendi hareketleri
// yerinde kalır (parça o malzemeden çıktı); yalnız stokun malzeme sayısı düzelir. Düşülen, seçilen lottan; geri konan, düştüğü lota.
export const DUZELTILECEK_DEGIL = 'Bu kayıtta düzeltilecek fason malzemesi yok.';
export const MALZEME_ZATEN_DUZELDI = 'Bu kaydın malzemesi zaten düzeltilmiş.';
export const DUSULECEK_YOK = 'Stokta bu işe düşülebilecek malzeme yok; önce malzemeyi stoğa girin ya da sayın.';
export const GERI_KONACAK_YER = 'Malzemenin geri konacağı yeri seçin.';

export async function fasonMalzemesiDuzelt(db: Db, kisiId: number, hareketId: number, g: FasonMalzemesiDuzeltGovdesi): Promise<HareketCevabi> {
  return korumali(async () => {
    const ilk = await sorgular.hareketBul(db, hareketId);
    if (ilk === null) throw bulunamadi('Hareket bulunamadı.');
    if (malzemeDuzeltmesi(ilk) === 'geri_koy') await geriDonenLotuKilitle(db, [dusen(ilk)]);
    // Aynı satırın iki düzeltmesi malzemenin kilidinde sıraya girer; kalan ondan sonra okunur.
    await sorgular.rezerveKilidi(db, ilk.malzemeId);
    const h = (await sorgular.hareketBul(db, hareketId))!;
    const eylem = malzemeDuzeltmesi(h);
    if (eylem === null || h.uretimEmriId === null) throw cakisma(DUZELTILECEK_DEGIL);
    if ((await kapanisSonuclari(db, [h.uretimEmriId])).get(h.uretimEmriId) != null) throw cakisma(KAPANIS_KILITLI);
    const kalan = binde(h.miktar) - ((await duzeltilenler(db, [h.id])).get(h.id) ?? 0n);
    if (kalan <= 0n) throw cakisma(MALZEME_ZATEN_DUZELDI);
    const isEmriId = await sorgular.hareketinIsEmri(db, h.id);
    const opNo = isEmriId === null ? null : (await isEmriOzetleri(db, [isEmriId])).get(isEmriId)?.opNo ?? null;
    const is = { uretimEmriId: h.uretimEmriId, isEmriId, emirNo: (await emirNoHaritasi(db, [h.uretimEmriId])).get(h.uretimEmriId) ?? '', opNo };
    const aciklama = malzemeDuzeltmesiAciklamasi(eylem, is.emirNo, opNo, h.id);
    if (eylem === 'dus') return { hareketIdler: await dus(db, kisiId, { ...is, malzemeId: h.malzemeId, miktar: kalan, aciklama }, g), onayliEksi: false };
    return geriDoneniAyir(db, kisiId, [dusen(h)], { hareketIdler: [await geriKoy(db, kisiId, h, { ...is, miktar: kalan, aciklama }, g.konumId)], onayliEksi: false });
  });
}

// Dönüş, düşülen malzemeyi ürünün satırına çeviren tek harekettir; malzeme yönünden lottan çıkıştır.
const dusen = (h: sorgular.HareketHam): sorgular.HareketHam => ({ ...h, hedefKonumId: null });

interface Is { uretimEmriId: number; isEmriId: number | null; emirNo: string; opNo: number | null; miktar: bigint; aciklama: string }
async function dus(db: Db, kisiId: number, d: Is & { malzemeId: number }, g: FasonMalzemesiDuzeltGovdesi): Promise<number[]> {
  const { isEmriId, opNo } = d;
  if (isEmriId === null || opNo === null) throw cakisma(DUZELTILECEK_DEGIL);
  if (g.malzemeler?.some((m) => m.karar !== 'dussun' || Number(m.malzemeId) !== d.malzemeId) === true) throw dogrulama('Düşülecek malzemeyi onaylayın.', 'malzemeler');
  const soru = malzemeSorusu(g.malzemeler);
  const { satirlar } = await malzemeyiSec(db, { uretimEmriId: d.uretimEmriId, malzemeId: d.malzemeId, miktar: d.miktar }, soru);
  if (satirlar.length === 0) throw cakisma(DUSULECEK_YOK);
  fasonMalzemesiniSor([{ satir: 0, isEmriId, emirNo: d.emirNo, opNo, adet: null, malzemeler: soru.sorulan }], sonradanDusmeMetni);
  const yazilan: number[] = [];
  for (const s of satirlar) {
    const anahtar = { malzemeId: d.malzemeId, konumId: s.konumId, partiId: s.partiId, statuId: null, kaliteDurumu: s.kaliteDurumu };
    const miktar = await kilitliOlan(db, anahtar, bindenMetin(s.miktar), s.miktar);
    if (miktar <= 0n) continue;
    // İşin harcadığı malzeme dönüşte zaten yazılıdır; bu çıkış emre bağlanırsa iki kez harcanmış görünür.
    yazilan.push(await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', cikisNedeni: 'diger', malzemeId: d.malzemeId, miktar: bindenMetin(miktar), kisiId, partiId: s.partiId, partiSecimi: s.partiId === null ? null : 'kisi', kaynakKonumId: s.konumId,
      kaynakKaliteDurumu: s.kaliteDurumu, aciklama: d.aciklama,
    })));
    await bakiyeDegistir(db, { ...anahtar, fark: -miktar });
  }
  return yazilan;
}

async function geriKoy(db: Db, kisiId: number, h: sorgular.HareketHam, d: Is, secilen: number | undefined): Promise<number> {
  const konumId = secilen ?? h.kaynakKonumId;
  const yer = konumId === null ? null : await sorgular.konumBul(db, konumId, true);
  if (yer === null || !yer.aktif || !SERBEST_YERLER[yer.tur]) throw dogrulama(GERI_KONACAK_YER, 'konumId');
  const kaliteDurumu = h.kaynakKaliteDurumu ?? 'serbest';
  const anahtar = { malzemeId: h.malzemeId, konumId: yer.id, partiId: h.partiId, statuId: null, kaliteDurumu };
  await siraliKilitle(db, anahtar);
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'giris', girisKaynagi: 'uretim', malzemeId: h.malzemeId, miktar: bindenMetin(d.miktar), kisiId, partiId: h.partiId, partiSecimi: h.partiId === null ? null : 'kisi', hedefKonumId: yer.id,
    hedefKaliteDurumu: kaliteDurumu, uretimEmriId: d.uretimEmriId, isEmriId: d.isEmriId, aciklama: d.aciklama,
  }));
  await bakiyeDegistir(db, { ...anahtar, fark: d.miktar, ilkGiris: new Date().toISOString() });
  return id;
}

const duzeltilenler = async (db: Db, idler: readonly number[]): Promise<Map<number, bigint>> =>
  new Map((await sorgular.fasonMalzemeDuzeltmeleri(db, idler)).map((x) => [x.hareketId, binde(x.miktar)]));

// Hareket listesinde hangi satırın hangi yönde düzeltilebileceği.
export async function malzemeDuzeltmeleriniEkle(db: Db, l: readonly Hareket[]): Promise<Hareket[]> {
  const eylemler = new Map(l.flatMap((h): [number, MalzemeDuzeltmesi][] => { const e = malzemeDuzeltmesi(h); return e === null ? [] : [[h.id, e]]; }));
  if (eylemler.size === 0) return [...l];
  const duzelen = await duzeltilenler(db, [...eylemler.keys()]);
  return l.map((h) => {
    const eylem = eylemler.get(h.id);
    const kalan = binde(h.miktar) - (duzelen.get(h.id) ?? 0n);
    return eylem === undefined || kalan <= 0n ? h : { ...h, fasonMalzemesi: { eylem, kalan: bindenMetin(kalan) } };
  });
}
