import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AkisDuzeltGovdesi, AkisDuzeltYerleriCevabi } from '#paylasilan/sozlesme/stok-akis-duzelt.ts';
import type { HareketCevabi, KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import type { UretimAkisiStokDuzeltmeTuru } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import { KAPANIS_KILITLI, kapanisSonuclari } from '../../uretim-emirleri/disari.ts';
import { akisDuzeltBilgisi, binde, bindenMetin, elleHedefEngeli, EMIRSIZ_FASON_DUZELTILMEZ, emirsizFasonHareketiMi } from '../kurallar.ts';
import type { AkisDuzeltBilgisi, AkisDuzeltEylemi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import * as ua from '../sorgular/uretim-akisi/sorgular.ts';
import type { HareketHam } from '../sorgular/depo/sorgular.ts';
import { kararAlaniKoru } from './eksi-kalite.ts';
import { elleGeriAlmayla } from './elle-geri-al.ts';
import { geriDonenLotuKilitle, geriDoneniAyir } from './geri-donen.ts';
import { geriAlinmazKapanislar } from './geri-alma-engeli.ts';
import { hataliyiKoru } from './hatali-koruma.ts';
import { dusumDenetle, geriAlinandaYoldakiniKoru, tersCevir } from './hareket.ts';
import { bakiyeDegistir, hareket, korumali, siraliKilitle } from './ortak.ts';
import { tersFarklari, yoldakiniKoru } from './yoldaki.ts';
import { istegiYenidenDene, teslimGonder, teslimIptal } from './uretim.ts';

// 4500 D3: üretim akışından stok hareketi ve yoldaki teslim düzeltmesi. Hiçbir kayıt silinmez: eski hareket ters çevrilir (tersCevir,
// geri_alinan_id tekil: eş zamanlı ikinci düzeltme 409), doğrusu aynı malzeme, parti, statü, kalite, emir ve adımla aynı işlemde yazılır
// (U1, U2). Teslimin taşıması yeniden teslim olarak (bırakılmış) yazılır: emir ve parti bağı teslimde kalır (4401 D3 ile aynı yol).
export const AKIS_DUZELT_AKISTA_DEGIL = 'Bu hareket üretim emirlerinin Kayıtlar sayfasında görünmüyor; Stok Merkezi\'nden düzeltin.';
export const AKIS_DUZELT_EYLEM_YOK = 'Bu satırda bu düzeltme yapılamaz.';
export const AKIS_DUZELT_AYNI_YER = 'Zaten bu yerde.';
export const AKIS_DUZELT_CIKTIGI_YER = 'Bu yer taşımanın öteki ucu; Geri al yeter.';
export const AKIS_DUZELT_AYNI_MIKTAR = 'Miktar aynı.';
export const AKIS_DUZELT_PARTI_YOK = 'Bu parti orada yok.';
export const AKIS_DUZELT_YER_YOK = 'Bu yer seçilemez.';
export const AKIS_DUZELT_TESLIM_KAPANDI = 'Teslim bu arada kapandı; listeyi yenileyin.';

interface Baglam { h: HareketHam; bilgi: AkisDuzeltBilgisi; teslimId: number | null; isEmriId: number | null }

async function hareketBaglami(db: Db, hareketId: number): Promise<Baglam> {
  const h = await sorgular.hareketBul(db, hareketId);
  const b = await ua.akisDuzeltBaglami(db, hareketId);
  if (!h || !b) throw bulunamadi('Hareket bulunamadı.');
  if (!b.akista) throw cakisma(AKIS_DUZELT_AKISTA_DEGIL);
  if (emirsizFasonHareketiMi(h)) throw cakisma(EMIRSIZ_FASON_DUZELTILMEZ);
  const kaliteKarari = h.kaynakKaliteDurumu !== null && h.hedefKaliteDurumu !== null && h.kaynakKaliteDurumu !== h.hedefKaliteDurumu;
  const bilgi = akisDuzeltBilgisi({
    hareketId: h.id, teslimId: b.teslimId, teslimDurumu: b.teslimDurumu, hareketTuru: h.tur, cikisNedeni: h.cikisNedeni, girisKaynagi: h.girisKaynagi,
    statuDegisti: h.tur === 'transfer' && h.kaynakKonumId === h.hedefKonumId && h.kaynakStatuId !== h.hedefStatuId,
    geriAlindi: h.geriAlindi, malKabulSatiriMi: h.malKabulSatiriMi, kaliteKarari, eksiKapanisi: (await geriAlinmazKapanislar(db, [h])).has(h.id),
  });
  if (bilgi === null || bilgi.tur !== 'hareket') throw cakisma(AKIS_DUZELT_EYLEM_YOK);
  return { h, bilgi, teslimId: b.teslimId, isEmriId: b.isEmriId };
}
// 1080 a: kapanışı tamamlanan emrin kaydı değişmez (emirsiz satırda kilit yok).
async function kapanisDenetle(db: Db, uretimEmriId: number | null): Promise<void> {
  if (uretimEmriId !== null && ((await kapanisSonuclari(db, [uretimEmriId])).get(uretimEmriId) ?? null) !== null) throw cakisma(KAPANIS_KILITLI);
}
function eylemDenetle(bilgi: AkisDuzeltBilgisi, eylem: AkisDuzeltEylemi): void {
  if (bilgi.engel !== null) throw cakisma(bilgi.engel);
  if (!bilgi.eylemler.includes(eylem)) throw dogrulama(AKIS_DUZELT_EYLEM_YOK, 'eylem');
}
// Yetki (yeni işlem yok): taşıma stok.transfer, teslimin taşıması stok.istek (akıştan gönderen), sarf stok.cikis; uç stok.geri-al ister.
function yetkiDenetle(k: Kullanici, h: HareketHam, teslimli: boolean): void {
  const islem = h.tur === 'cikis' ? 'stok.cikis' : teslimli ? 'stok.istek' : 'stok.transfer';
  if (!islemVarMi(k, islem)) throw yetkiYok('Bu düzeltme için yetkiniz yok.');
}

interface Yeni { kaynak: number | null; hedef: number | null; miktar: string }
function yeniHal(h: HareketHam, g: AkisDuzeltGovdesi): Yeni {
  const eski: Yeni = { kaynak: h.kaynakKonumId, hedef: h.hedefKonumId, miktar: h.miktar };
  if (g.eylem === 'miktar') {
    if (g.miktar === undefined) throw dogrulama('Yeni miktarı yazın.', 'miktar');
    if (binde(g.miktar) <= 0n) throw dogrulama('Miktar sıfır olamaz; Geri al kullanın.', 'miktar');
    if (binde(g.miktar) === binde(h.miktar)) throw dogrulama(AKIS_DUZELT_AYNI_MIKTAR, 'miktar');
    return { ...eski, miktar: bindenMetin(binde(g.miktar)) };
  }
  if (g.konumId === undefined) throw dogrulama('Yeni yeri seçin.', 'konumId');
  const yer = g.konumId;
  if (g.eylem === 'nereye') {
    if (yer === h.hedefKonumId) throw dogrulama(AKIS_DUZELT_AYNI_YER, 'konumId');
    if (yer === h.kaynakKonumId) throw dogrulama(AKIS_DUZELT_CIKTIGI_YER, 'konumId');
    return { ...eski, hedef: yer };
  }
  if (yer === h.kaynakKonumId) throw dogrulama(AKIS_DUZELT_AYNI_YER, 'konumId');
  if (yer === h.hedefKonumId) throw dogrulama(AKIS_DUZELT_CIKTIGI_YER, 'konumId');
  return { ...eski, kaynak: yer };
}
const anahtar = (h: HareketHam): ua.AkisDuzeltAnahtari => ({
  malzemeId: h.malzemeId, partiId: h.partiId, statuId: h.kaynakStatuId, kalite: h.kaynakKaliteDurumu ?? 'serbest',
});
// Listede olmayan yer: fason konumuysa kişiye doğru yol söylenir (4731).
const yerYok = async (db: Db, konumId: number): Promise<Error> => {
  const k = await sorgular.konumBul(db, konumId);
  return dogrulama((k ? elleHedefEngeli(k.tur) : null) ?? AKIS_DUZELT_YER_YOK, 'konumId');
};
async function yerDenetle(db: Db, h: HareketHam, eylem: 'nereye' | 'nereden', konumId: number): Promise<void> {
  if (!(await ua.akisDuzeltYerleriOku(db, anahtar(h), eylem)).some((y) => y.konumId === konumId)) {
    throw eylem === 'nereden' ? cakisma(AKIS_DUZELT_PARTI_YOK) : await yerYok(db, konumId);
  }
}

// Doğru hareket (taşıma ya da sarf): eski hareketin bağlarıyla; kaynakta parti satırı yoksa 409 (U3), yetmezse eksi onayı.
async function dogrusunuYaz(db: Db, kisiId: number, h: HareketHam, isEmriId: number | null, y: Yeni, eksiOnay: boolean, aciklama: string): Promise<number> {
  const statu = h.kaynakStatuId, kalite: KaliteDurumu = h.kaynakKaliteDurumu ?? 'serbest';
  let onayliEksi = false;
  if (y.kaynak !== null) {
    const b = await sorgular.bakiyeKilitle(db, h.malzemeId, y.kaynak, h.partiId, statu, kalite);
    if (b === null) throw cakisma(AKIS_DUZELT_PARTI_YOK);
    await hataliyiKoru(db, { malzemeId: h.malzemeId, konumId: y.kaynak, partiId: h.partiId, statuId: statu, kaliteDurumu: kalite }, binde(y.miktar), y.hedef === null ? 'çıkarılamaz' : 'taşınamaz', y.hedef);
    onayliEksi = dusumDenetle(b.miktar, y.miktar, eksiOnay);
  }
  const id = await sorgular.hareketYaz(db, hareket({
    tur: h.tur, malzemeId: h.malzemeId, miktar: y.miktar, kisiId, partiId: h.partiId, partiSecimi: h.partiId === null ? null : 'kisi',
    kaynakKonumId: y.kaynak, hedefKonumId: y.hedef, onayliEksi, cikisNedeni: h.cikisNedeni, girisKaynagi: h.girisKaynagi, uretimEmriId: h.uretimEmriId, isEmriId,
    kaynakStatuId: y.kaynak === null ? null : statu, hedefStatuId: y.hedef === null ? null : h.hedefStatuId,
    kaynakKaliteDurumu: y.kaynak === null ? null : h.kaynakKaliteDurumu, hedefKaliteDurumu: y.hedef === null ? null : h.hedefKaliteDurumu, aciklama,
  }));
  if (y.kaynak !== null) await bakiyeDegistir(db, { malzemeId: h.malzemeId, konumId: y.kaynak, partiId: h.partiId, statuId: statu, kaliteDurumu: kalite, fark: -binde(y.miktar) });
  if (y.hedef !== null) {
    await bakiyeDegistir(db, { malzemeId: h.malzemeId, konumId: y.hedef, partiId: h.partiId, statuId: h.hedefStatuId, kaliteDurumu: h.hedefKaliteDurumu ?? 'serbest', fark: binde(y.miktar) });
  }
  return id;
}

export async function akisHareketiDuzelt(db: Db, k: Kullanici, hareketId: number, g: AkisDuzeltGovdesi): Promise<HareketCevabi> {
  const b = await hareketBaglami(db, hareketId);
  await geriDonenLotuKilitle(db, [b.h]);
  return geriDoneniAyir(db, k.id, [b.h], await elleGeriAlmayla(db, k.id, b.isEmriId === null ? [b.h] : [], () => baglamiDuzelt(db, k, b, g)));
}
async function baglamiDuzelt(db: Db, k: Kullanici, { h, bilgi, teslimId, isEmriId }: Baglam, g: AkisDuzeltGovdesi): Promise<HareketCevabi> {
  eylemDenetle(bilgi, g.eylem);
  yetkiDenetle(k, h, teslimId !== null);
  await kapanisDenetle(db, h.uretimEmriId);
  const aciklama = `Akıştan düzeltildi: ${g.neden}`.slice(0, 200);
  const eksiOnay = g.eksiOnay === true;
  if (g.eylem === 'geri_al') {
    await geriAlinandaYoldakiniKoru(db, [h], 'uretim-akisi');
    const id = await tersCevir(db, k.id, h.id, eksiOnay, aciklama, false, 'uretim-akisi');
    return { hareketIdler: [id], onayliEksi: (await sorgular.hareketBul(db, id))?.onayliEksi ?? false };
  }
  // 4620 D2: lot devri (aynı konumda parti değişimi) yer ya da miktarla düzeltilmez; yalnız geri alınır.
  if (h.hedefPartiId !== null) throw cakisma('Lot devri düzeltilmez; geri alın.');
  const y = yeniHal(h, g);
  if (g.eylem === 'nereye' || g.eylem === 'nereden') await yerDenetle(db, h, g.eylem, g.konumId!);
  const kalite: KaliteDurumu = h.kaynakKaliteDurumu ?? 'serbest';
  // Risk k4: eski ve yeni uçların satırları işlem başında tek sırayla kilitlenir; ters ve doğru hareket aynı satırları yeniden ister.
  await siraliKilitle(db, ...[h.kaynakKonumId, h.hedefKonumId, y.kaynak, y.hedef].map((konumId) => ({
    malzemeId: h.malzemeId, konumId, partiId: h.partiId, statuId: h.kaynakStatuId, kaliteDurumu: kalite,
  })));
  // Durum kilitten sonra okunur: aynı hareketi aynı anda düzelten ikinci istek ilkinin ters hareketini görür (U1).
  if ((await sorgular.hareketBul(db, h.id))?.geriAlindi !== false) throw cakisma('Bu hareket bu arada düzeltildi; listeyi yenileyin.');
  const yeni = tersFarklari({ ...h, kaynakKonumId: y.kaynak, hedefKonumId: y.hedef, miktar: y.miktar }).map((x) => ({ ...x, fark: -x.fark }));
  await yoldakiniKoru(db, [...tersFarklari(h), ...yeni]);
  await kararAlaniKoru(db, [h], yeni);
  return korumali(async () => {
    const ters = await tersCevir(db, k.id, h.id, eksiOnay, aciklama, false, 'uretim-akisi');
    if (teslimId === null) {
      const yeni = await dogrusunuYaz(db, k.id, h, isEmriId, y, eksiOnay, aciklama);
      const onayliEksi = (await sorgular.hareketBul(db, ters))?.onayliEksi === true || (await sorgular.hareketBul(db, yeni))?.onayliEksi === true;
      return { hareketIdler: [ters, yeni], onayliEksi };
    }
    // Teslimin taşıması: eski teslim tersle iptal oldu; doğrusu aynı emir ve partiyle bırakılmış teslimdir (kaynaktaki yer kontrolü teslimde).
    const t = await sorgular.teslimBul(db, teslimId);
    if (!t) throw bulunamadi('Teslim bulunamadı.');
    if (y.kaynak !== null) {
      const b = await sorgular.bakiyeKilitle(db, h.malzemeId, y.kaynak, h.partiId, h.kaynakStatuId, kalite);
      if (b === null) throw cakisma(AKIS_DUZELT_PARTI_YOK);
    }
    const c = await teslimGonder(db, k, {
      malzemeId: h.malzemeId, miktar: y.miktar, partiId: h.partiId, statuId: t.statuId, kaliteDurumu: t.kaliteDurumu,
      kaynak: { konumId: y.kaynak! }, hedef: { konumId: y.hedef! }, birak: true, not: aciklama, kaynakKimligi: `akis-duzelt:${String(h.id)}`,
      ...(await emirBagi(db, t.uretimEmriId, h.partiId)),
    });
    await istegeBagla(db, k.id, t.istekId, c.teslim.id, y.hedef!, true);
    const yeni = (await sorgular.teslimBul(db, c.teslim.id))?.hareketId ?? null;
    return { hareketIdler: yeni === null ? [ters] : [ters, yeni], onayliEksi: (await sorgular.hareketBul(db, ters))?.onayliEksi === true };
  });
}

// Emre giden lotlu malzeme kartla gider (3337): düzeltmenin yeni teslimi emrin o lottaki açık refakat kartıyla yazılır; kart yoksa
// (lotsuz ya da kart gerekmeyen) emirle. Emirsiz teslim emirsiz kalır.
async function emirBagi(db: Db, uretimEmriId: number | null, partiId: number | null): Promise<{ emirsiz: true } | { uretimEmriId: number; refakatPartisiId?: number }> {
  if (uretimEmriId === null) return { emirsiz: true };
  const kart = partiId === null ? null : await sorgular.acikRefakatPartisi(db, uretimEmriId, partiId);
  return kart === null ? { uretimEmriId } : { uretimEmriId, refakatPartisiId: kart.id };
}

// Risk D3 U4: düzeltilen teslim bir isteği karşılıyorduysa yerine yazılan teslim, isteğin istasyonuna gidiyorsa aynı isteğe bağlanır ve
// istek (alınmışsa) yeniden kapanır; depo ikinci kez göndermez. Yeni yer başka bir yerse malzeme istenen istasyona gitmemiştir: istek
// bilerek açık kalır. Bağ teslimGonder'in istek denetiminden geçmez: düzelten kişinin depo yetkisi olmayabilir, istek zaten bu teslimindi.
async function istegeBagla(db: Db, kisiId: number, istekId: number | null, teslimId: number, hedefKonumId: number, kapat: boolean): Promise<void> {
  if (istekId === null) return;
  const istek = await sorgular.istekBul(db, istekId, true);
  if (!istek || istek.istasyonId === null) return;
  const [u] = await sorgular.teslimUclari(db, [hedefKonumId]);
  if (u?.istasyonId !== istek.istasyonId) return;
  await ua.teslimIstegeBagla(db, teslimId, istekId);
  if (kapat) await istegiYenidenDene(db, kisiId, istekId);
}

// Yoldaki teslim: Geri çek bugünkü iptal; Hedefi düzelt iptal ve aynı kaynaktan yeni hedefe gönderim, tek işlemde. İptal kuralı aynı
// (yalnız gönderen); alıcı aynı anda aldıysa kilitten sonra okunan durum 409 verir.
export async function akisTeslimiDuzelt(db: Db, k: Kullanici, teslimId: number, g: AkisDuzeltGovdesi): Promise<HareketCevabi> {
  const t = await sorgular.teslimBul(db, teslimId, true);
  if (!t) throw bulunamadi('Teslim bulunamadı.');
  if (!(await ua.teslimAkistaMi(db, teslimId))) throw cakisma(AKIS_DUZELT_AKISTA_DEGIL);
  if (t.durum !== 'yolda') throw cakisma(AKIS_DUZELT_TESLIM_KAPANDI);
  if (g.eylem !== 'nereye' && g.eylem !== 'geri_cek') throw dogrulama(AKIS_DUZELT_EYLEM_YOK, 'eylem');
  await kapanisDenetle(db, t.uretimEmriId);
  if (g.eylem === 'nereye') {
    if (g.konumId === undefined) throw dogrulama('Yeni yeri seçin.', 'konumId');
    if (g.konumId === t.hedefKonumId) throw dogrulama(AKIS_DUZELT_AYNI_YER, 'konumId');
    if (g.konumId === t.kaynakKonumId) throw dogrulama('Bu yer teslimin çıktığı yer; Geri çek yeter.', 'konumId');
    const a = { malzemeId: t.malzemeId, partiId: t.partiId, statuId: t.statuId, kalite: t.kaliteDurumu };
    if (!(await ua.akisDuzeltYerleriOku(db, a, 'nereye')).some((y) => y.konumId === g.konumId)) throw await yerYok(db, g.konumId);
  }
  await teslimIptal(db, k, teslimId, { surum: t.surum });
  if (g.eylem === 'geri_cek') return { hareketIdler: [], onayliEksi: false };
  const c = await teslimGonder(db, k, {
    malzemeId: t.malzemeId, miktar: t.miktar, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: t.kaliteDurumu,
    kaynak: { konumId: t.kaynakKonumId }, hedef: { konumId: g.konumId! }, not: `Akıştan düzeltildi: ${g.neden}`.slice(0, 200),
    kaynakKimligi: `akis-duzelt-teslim:${String(t.id)}`, ...(await emirBagi(db, t.uretimEmriId, t.partiId)),
  });
  await istegeBagla(db, k.id, t.istekId, c.teslim.id, g.konumId!, false);
  return { hareketIdler: [], onayliEksi: false };
}

// Pencerenin yer listesi: düzeltilecek kaydın partisi, statüsü ve kalitesiyle; bugünkü yer pasif (neden yazılı).
export async function akisDuzeltYerleri(
  db: Db, _k: Kullanici, s: { tur: UretimAkisiStokDuzeltmeTuru; id: number; eylem: 'nereye' | 'nereden' },
): Promise<AkisDuzeltYerleriCevabi> {
  let a: ua.AkisDuzeltAnahtari, simdiki: number | null, oteki: number | null;
  if (s.tur === 'teslim') {
    const t = await sorgular.teslimBul(db, s.id);
    if (!t) throw bulunamadi('Teslim bulunamadı.');
    if (s.eylem !== 'nereye') throw dogrulama('Yoldaki teslimde yalnız hedef düzeltilir.', 'eylem');
    a = { malzemeId: t.malzemeId, partiId: t.partiId, statuId: t.statuId, kalite: t.kaliteDurumu };
    [simdiki, oteki] = [t.hedefKonumId, t.kaynakKonumId];
  } else {
    const { h } = await hareketBaglami(db, s.id);
    a = anahtar(h);
    [simdiki, oteki] = s.eylem === 'nereye' ? [h.hedefKonumId, h.kaynakKonumId] : [h.kaynakKonumId, h.hedefKonumId];
  }
  const yon = s.tur === 'teslim' ? 'nereye' : s.eylem;
  return {
    yerler: (await ua.akisDuzeltYerleriOku(db, a, yon)).map((y) => ({
      konumId: y.konumId, ad: y.ad, tur: y.tur, serbest: y.miktar,
      pasif: y.konumId === simdiki ? AKIS_DUZELT_AYNI_YER : y.konumId === oteki ? AKIS_DUZELT_CIKTIGI_YER : null,
    })),
  };
}
