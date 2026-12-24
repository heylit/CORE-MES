import { createHash } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, cokBuyuk, dogrulama, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { EMIR_ANAHTARI, EMIR_ANLIK_ONEKI, IS_EMRI_ANLIK_ONEKI, KAYIT_GECMISI_SINIRI, SECIM_ANAHTARI } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import type { KayitGecmisiCevabi } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import type {
  BenCevabi, EmirSecCevabi, EmirSecenegi, EmirSecGovdesi, EmirlerCevabi, HazirlikCevabi, HazirlikOnayGovdesi, KayitlarCevabi,
  KurulumDurumu, KurulumTamamCevabi, KurulumTamamGovdesi, SilCevabi, StokDusCevabi, StokDusGovdesi, StokKarti, StokKartiBaglaCevabi, StokKartiBaglaGovdesi,
  StokKartlariCevabi, StokKartlariSorgusu, TakimOlaylariCevabi, TakimOlaylariGovdesi, TezgahAyarCevabi, TezgahAyarGovdesi, TezgahlarCevabi, ModelBaglaCevabi, ModelBaglaGovdesi, ModellerCevabi, ModelSecenekleriCevabi,
  HamAnaliziCevabi,
  YazCevabi, YazGovdesi,
} from '#paylasilan/sozlesme/cnc-kurulum.ts';
import { cncKimligiBagla, cncKimlikliMalzemeler, malzemeAra } from '../malzemeler/disari.ts';
import { cncTakimCikisi, stokMiktarlari } from '../stok/disari.ts';
import { kaydaBagla, kaydaBagliBelgeler, kayitlaraBagliBelgeler, kayittakiBelgeDosyasi, kayittanKaldir, yayindakiBelgeDosyasi, yayindakiBelgeler } from '../belge-merkezi/disari.ts';
import { istasyonAdlari, istasyonlar, makineGetir, makineler } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { DURUM_ANAHTARI } from './disari.ts';
import {
  AZAMI_OLAY, KURULUM_ADIMI, asinmaBindir, degerBicimeUyarMi, elleUretimKaydiVarMi, emirAnligi, emirDurumu, hazirlikAyniMi, hazirlikOlaylari, hazirlikOnaylariDegistiMi,
  hazirlikOnaylariniBindir, kurulumEksikAdimlari, kurulumIzi, kurulumTezgahEngeli, kurulumYukleri, degerCokBuyukMu, nulKarakteriVarMi, onayVarMi, sayimKullanimi, sonOnaySiraDisiMi, stokBindir, surumUyarMi, takimDurumu, takimOlayiSatirlari,
  paraAlanlariniCikar, paraAlanlariniKoru, hedefSutunu, modelBelgesiSec, modelDosyasiMi, modelKaydi, tezgahKaydi, tezgahListesi, tezgahOlabilirMi, tezgahliDurum,
} from './kurallar.ts';
import type { StokKalemi, TakimDurumu } from './kurallar.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { acikEmir, acikIsEmri, acikIsEmirleri, emirlerinParcaRevizyonlari } from '../uretim-emirleri/disari.ts';
import { malzemeGeometrisi } from '../geometri/disari.ts';
import type { AcikIsEmri } from '../uretim-emirleri/disari.ts';
import * as sorgular from './sorgular.ts';

// Akış: yetkiyi uç verir; burada biçim ve sürüm denetimi uygulanır.

const ISLEM_YAZ = 'cnc-kurulum.yaz';
const ISLEM_HAZIRLIK = 'cnc-kurulum.hazirlik-onayla';
const ISLEM_TAKIM = 'cnc-kurulum.takim-degistir';
const ISLEM_STOK_DUS = 'cnc-kurulum.stok-dus';
const ISLEM_KART_YAZ = 'malzemeler.yaz';
const ISLEM_MALIYET = 'finans.maliyet-oku';
const CAKISMA_ILETISI = 'Kurulum kayıtları siz açtıktan sonra başka bir kişi tarafından değiştirildi; sayfayı yenileyin.';
const BUYUK_ILETISI = 'Kurulum kaydı 1 MB sınırını aşıyor ve kaydedilmedi; eski kayıtları silip yeniden deneyin.';
const ONAY_UCU_ILETISI = 'Hazırlık onayları yalnız hazırlık onayıyla değiştirilir.';
const URETIM_ADEDI_ILETISI = 'Üretim adedi yalnız Üretim Terminali\'nden girilir.';
const SIRA_ILETISI = 'Son onay için hazırlığın bütün adımları onaylanmış olmalıdır.';
const KURULUM_EKSIK_ILETISI = 'Kurulum tamam için kurulum kartındaki bütün adımlar seçilmiş olmalıdır.';
const EMIR_ILETISI = 'Üretim emri ve emirlerin kurulumları yalnız emir seçimiyle değişir.';
const KART_ILETISI = 'Takımı stok kartına bağlamak için malzeme kartı yazma yetkisi gerekir.';
// CNC-7 a: bağ, CNC kaydını yazan ve kartı yazan kişidedir (uç cnc-kurulum.yaz ister; kart yazma burada).
const kartBaglayabilirMi = (k: Kullanici): boolean => k.islemler.includes(ISLEM_YAZ) && k.islemler.includes(ISLEM_KART_YAZ);
// Emir ve emirlerin saklanan kurulumları genel uçtan yazılmaz, silinmez: emir değişince kurulum emre saklanmadan değişirdi.
const emirKaydiMi = (anahtar: string): boolean => anahtar === EMIR_ANAHTARI || anahtar.startsWith(EMIR_ANLIK_ONEKI);

export function ben(kullanici: Kullanici): BenCevabi {
  const yazabilir = kullanici.islemler.includes(ISLEM_YAZ);
  return {
    kisi: { id: kullanici.id, ad: kullanici.ad }, yazabilir, hazirlikOnaylayabilir: !yazabilir && kullanici.islemler.includes(ISLEM_HAZIRLIK),
    takimDegistirebilir: kullanici.islemler.includes(ISLEM_TAKIM),
    stokDusebilir: kullanici.islemler.includes(ISLEM_STOK_DUS), stokKartiBaglayabilir: kartBaglayabilirMi(kullanici),
    emirGorebilir: emirGorebilirMi(kullanici),
  };
}

// 3401-1 a: elle girilen kg fiyatı, takım fiyatı, tezgâh ücreti yalnız maliyet görene gider ve yalnız o yazar; öbürü sunucuda
// kayıttaki eski değeri korur. Prototipin durumu opak gövdedir: alanlar PARA_ALANLARI ile adıyla süzülür.
const maliyetGorebilirMi = (k: Kullanici): boolean => k.islemler.includes(ISLEM_MALIYET);
const kullaniciyaGoster = <T extends { anahtar: string; deger: unknown }>(k: T, kullanici: Kullanici): T =>
  k.anahtar === DURUM_ANAHTARI && !maliyetGorebilirMi(kullanici) ? { ...k, deger: paraAlanlariniCikar(k.deger) } : k;

export async function kayitlar(db: Db, kullanici: Kullanici): Promise<KayitlarCevabi> {
  const liste = await sorgular.kayitlar(db);
  const secili = await seciliIsEmri(db);
  const istasyonId = secili === null ? null : (await acikIsEmri(db, secili.isEmriId))?.istasyonId ?? null;
  const sayaclar = istasyonId === null ? [] : await takimOmruDurumlari(db, [istasyonId]);
  const stok = await stokKalemleri(db);
  return { kayitlar: liste.map((k) => kullaniciyaGoster(k.anahtar === DURUM_ANAHTARI && k.bicim === 'json' ? { ...k, deger: stokBindir(asinmaBindir(k.deger, sayaclar), stok) } : k, kullanici)) };
}

// ---- Takım stoğu (153 a, 163 b, 164 b): kalemin adedi stoktan okunur, azalan adet stoktan düşer, bağı kart yazan kurar.
async function stokKalemleri(db: Db): Promise<StokKalemi[]> {
  const kartlar = await cncKimlikliMalzemeler(db);
  const miktarlar = await stokMiktarlari(db, [...kartlar.values()].map((k) => k.malzemeId));
  return [...kartlar].map(([kimlik, k]) => ({ kimlik, malzemeId: k.malzemeId, kod: k.kod, ad: k.ad, miktar: miktarlar.get(k.malzemeId)?.kullanilabilir ?? null }));
}

const stokKarti = (k: { malzemeId: number; kod: string; ad: string | null; birim: string | null }): StokKarti =>
  ({ malzemeId: k.malzemeId, kod: k.kod, ad: k.ad, birim: k.birim });

// Bağlı olmayan kalem stoktan düşmez (prototipin kendi adedidir); stok yetmezse hiç düşmez, eksiye inilmez.
export async function stokDus(db: Db, kullanici: Kullanici, g: StokDusGovdesi): Promise<StokDusCevabi> {
  const kart = (await cncKimlikliMalzemeler(db, [g.kimlik])).get(g.kimlik);
  if (kart === undefined) throw gecersiz('Bu kalem stok kartına bağlı değil.');
  const emir = await seciliIsEmri(db);
  const aciklama = `CNC kurulum · ${g.kimlik}${emir === null ? '' : ` · iş emri ${String(emir.isEmriId)}`}`;
  // K2 (3613): takım önce tezgâhtaki (istasyon konumundaki) bakiyeden düşer; iş emri biliniyorsa yalnız onun istasyonundan.
  const istasyonId = emir === null ? null : (await acikIsEmri(db, emir.isEmriId))?.istasyonId ?? null;
  const r = await cncTakimCikisi(db, kullanici.id, { malzemeId: kart.malzemeId, miktar: String(g.miktar), aciklama, istasyonId });
  if (!r.yeterli) throw gecersiz(`Stokta yeterli ${kart.kod} yok (kullanılabilir: ${r.mevcut}); stoktan düşülmedi.`);
  return { hareketSayisi: r.hareketIdler.length };
}

// Bağlanabilen kartlar: aktif sarf ve demirbaş (takım, tutucu, bağlama).
export async function stokKartlari(db: Db, kullanici: Kullanici, s: StokKartlariSorgusu): Promise<StokKartlariCevabi> {
  if (!kartBaglayabilirMi(kullanici)) throw yetkiYok(KART_ILETISI);
  const r = await malzemeAra(db, { metin: s.metin ?? null, turler: ['sarf', 'demirbas'], yalnizAktif: true, sayfa: s.sayfa, sayfaBoyu: 20 });
  return { kartlar: r.satirlar.map((k) => stokKarti({ malzemeId: k.id, kod: k.kod, ad: k.ad, birim: k.birim })), toplam: r.toplam };
}

// Bağ kart verisidir (malzemeler.yaz); kim, ne zaman uç denetiminde.
export async function stokKartiBagla(db: Db, kullanici: Kullanici, g: StokKartiBaglaGovdesi): Promise<StokKartiBaglaCevabi> {
  if (!kartBaglayabilirMi(kullanici)) throw yetkiYok(KART_ILETISI);
  if (g.malzemeId === null) {
    const kart = (await cncKimlikliMalzemeler(db, [g.kimlik])).get(g.kimlik);
    if (kart !== undefined) await cncKimligiBagla(db, kart.malzemeId, null);
    return { kart: null };
  }
  await cncKimligiBagla(db, g.malzemeId, g.kimlik);
  const kart = (await cncKimlikliMalzemeler(db, [g.kimlik])).get(g.kimlik);
  return { kart: kart === undefined ? null : stokKarti(kart) };
}

// Emir listesini üretim emirleri ekranında görebilen görür (GET /uretim-emirleri ile aynı işlemler): CNC okuma yetkisi tek
// başına emir listesini açmaz.
const EMIR_OKUMA: readonly string[] = [...ADIMLI_OKUMA_ISLEMLERI, 'sayfa.stok', 'sayfa.atolye'];
// `ben` aynı denetimi bildirir: çerçeve göremeyeceği listeyi istemez (reddedilen istek sayfa açılışında hata gibi görünüyordu).
const emirGorebilirMi = (kullanici: Kullanici): boolean => kullanici.islemler.some((i) => EMIR_OKUMA.includes(i));

// Seçenek iş emridir (266 a); istasyonu olmayan (atanmamış ya da fason) iş emri kurulumda seçilmez.
const secenek = (i: AcikIsEmri, istasyon: string): EmirSecenegi => ({
  id: i.id, uretimEmriId: i.uretimEmriId, emirNo: i.emirNo, opNo: i.opNo, ad: i.ad, parcaNo: i.parcaNo, parcaAd: i.parcaAd, adet: i.adet, istasyon,
});

// CNC kurulumu yalnız talaşlı istasyondaki iş emrine açılır (tezgâh listesiyle aynı süzgeç): kalite ya da montaj istasyonundaki
// operasyon kurulumda seçilmez.
export async function emirler(db: Db, kullanici: Kullanici): Promise<EmirlerCevabi> {
  if (!emirGorebilirMi(kullanici)) throw yetkiYok();
  const talasli = await talasliIstasyonlar(db);
  const liste = (await acikIsEmirleri(db)).filter((i) => i.istasyonId !== null && talasli.has(i.istasyonId));
  const adlar = await istasyonAdlari(db, [...new Set(liste.map((i) => i.istasyonId ?? 0))]);
  const revler = await emirlerinParcaRevizyonlari(db, [...new Set(liste.map((i) => i.uretimEmriId))]);
  return { emirler: liste.map((i) => ({ ...secenek(i, adlar.get(i.istasyonId ?? 0) ?? ''), parcaRevizyonu: revler.get(i.uretimEmriId)?.kod ?? null })) };
}

export async function yaz(db: Db, kullanici: Kullanici, g: YazGovdesi): Promise<YazCevabi> {
  const c = await kaydet(db, kullanici, g, false);
  return { kayit: kullaniciyaGoster(c.kayit, kullanici) };
}

// Onay ucu: yalnız onay alanları gelir ve alınır; kayıt açılamaz, durum anahtarı dışına yazılamaz. Yazma işlemi olan kişi de
// onayını buradan verir (köprü önce bunu, sonra bütün durumu yazar); defterdeki kişi ve zaman sunucunundur.
export async function hazirlikOnayla(db: Db, kullanici: Kullanici, g: HazirlikOnayGovdesi): Promise<YazCevabi> {
  const c = await kaydet(db, kullanici, { anahtar: DURUM_ANAHTARI, bicim: 'json', deger: { prep: g.hazirlik }, beklenenSurum: g.beklenenSurum }, true);
  return { kayit: kullaniciyaGoster(c.kayit, kullanici) };
}

async function kaydet(db: Db, kullanici: Kullanici, g: YazGovdesi, yalnizHazirlik: boolean): Promise<YazCevabi> {
  if (emirKaydiMi(g.anahtar)) throw yetkiYok(EMIR_ILETISI);
  if (!degerBicimeUyarMi(g.bicim, g.deger)) throw dogrulama('Metin biçimli değer dize olmalıdır.', 'deger');
  if (nulKarakteriVarMi(g.deger)) throw dogrulama('Değer boş karakter (U+0000) içeremez.', 'deger');
  if (degerCokBuyukMu(g.deger)) throw cokBuyuk(BUYUK_ILETISI);
  const mevcut = await sorgular.surumKilitle(db, g.anahtar);
  if (!surumUyarMi(mevcut, g.beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  const onceki = g.anahtar === DURUM_ANAHTARI && mevcut !== null ? (await sorgular.kayitGetir(db, g.anahtar))?.deger ?? null : null;
  if (yalnizHazirlik && onceki === null) throw yetkiYok();
  const gelen = yalnizHazirlik ? hazirlikOnaylariniBindir(onceki, g.deger) : g.deger;
  const deger = g.anahtar === DURUM_ANAHTARI && !maliyetGorebilirMi(kullanici) ? paraAlanlariniKoru(onceki, gelen) : gelen;
  if (deger === null) throw dogrulama('Hazırlık onayı okunamadı.', 'deger');
  if (yalnizHazirlik && sonOnaySiraDisiMi(onceki, deger)) throw gecersiz(SIRA_ILETISI);
  if (!yalnizHazirlik && g.anahtar === DURUM_ANAHTARI && hazirlikOnaylariDegistiMi(onceki, deger)) throw yetkiYok(ONAY_UCU_ILETISI);
  if (!yalnizHazirlik && g.anahtar === DURUM_ANAHTARI && elleUretimKaydiVarMi(onceki, deger)) throw yetkiYok(URETIM_ADEDI_ILETISI);
  if (yalnizHazirlik && hazirlikAyniMi(onceki, deger)) {
    const kayitli = await sorgular.kayitGetir(db, g.anahtar);
    if (kayitli !== null) return { kayit: kayitli };
  }
  const satir = { anahtar: g.anahtar, bicim: g.bicim, deger, kisiId: kullanici.id };
  const kayit = mevcut === null ? await sorgular.kayitEkle(db, satir) : await sorgular.kayitGuncelle(db, satir);
  // Eşzamanlı ilk yazmada öteki kazandı.
  if (kayit === null) throw cakisma(CAKISMA_ILETISI);
  if (g.anahtar === DURUM_ANAHTARI) await hazirlikDefterineYaz(db, kullanici, onceki, deger);
  return { kayit };
}

// Kimin ne zaman onayladığı prototipin durumunda yoktur: önceki ve yeni durum karşılaştırılıp deftere yazılır. Olay, onay
// anında kurulumda seçili iş emriyle kaydedilir.
async function hazirlikDefterineYaz(db: Db, kullanici: Kullanici, onceki: unknown, yeni: unknown): Promise<void> {
  const olaylar = hazirlikOlaylari(onceki, yeni);
  if (olaylar.length === 0) return;
  if (olaylar.length > AZAMI_OLAY) throw dogrulama('Hazırlık adımı sayısı sınırı aşıyor.', 'deger');
  await sorgular.hazirlikOlaylariEkle(db, olaylar, await seciliIsEmri(db), kullanici.id);
}

// 266 a öncesinin seçili kaydı üretim emri kimliği taşır (uretimEmriId alanı yok): seçim yok sayılır, iş emri yeniden seçilir.
async function seciliIsEmri(db: Db): Promise<{ isEmriId: number; uretimEmriId: number } | null> {
  const emir = (await sorgular.kayitGetir(db, EMIR_ANAHTARI))?.deger;
  if (emir === null || typeof emir !== 'object') return null;
  const { id, uretimEmriId } = emir as { id?: unknown; uretimEmriId?: unknown };
  return typeof id === 'number' && typeof uretimEmriId === 'number' ? { isEmriId: id, uretimEmriId } : null;
}

const kurulumImzasi = (durum: unknown): string => createHash('sha256').update(kurulumIzi(durum)).digest('hex');

async function kurulumDurumu(db: Db, isEmriId: number | null, durum: unknown): Promise<KurulumDurumu | null> {
  if (isEmriId === null) return null;
  const son = await sorgular.kurulumSonu(db, isEmriId);
  if (son === null) return null;
  const ad = (await kisiAdlari(db, [son.kisiId])).get(son.kisiId) ?? '';
  return { kisi: { id: son.kisiId, ad }, zaman: son.zaman, gecerli: son.imza === kurulumImzasi(durum) };
}

// Seçili iş emrinin hazırlık onayları ve "kurulum tamam" kaydı.
export async function hazirlik(db: Db): Promise<HazirlikCevabi> {
  const isEmriId = (await seciliIsEmri(db))?.isEmriId ?? null;
  const satirlar = await sorgular.hazirlikSonOnaylari(db, isEmriId);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((s) => s.kisiId))]);
  return {
    onaylar: satirlar.map((s) => ({ adim: s.adim, olay: s.olay, imza: s.imza, kisi: { id: s.kisiId, ad: adlar.get(s.kisiId) ?? '' }, zaman: s.zaman })),
    kurulum: await kurulumDurumu(db, isEmriId, (await sorgular.kayitGetir(db, DURUM_ANAHTARI))?.deger ?? null),
    istasyon: isEmriId === null ? null : await isEmriIstasyonu(db, isEmriId),
  };
}

async function isEmriIstasyonu(db: Db, isEmriId: number): Promise<{ id: number; ad: string } | null> {
  const id = (await acikIsEmri(db, isEmriId))?.istasyonId ?? null;
  return id === null ? null : { id, ad: (await istasyonAdlari(db, [id])).get(id) ?? '' };
}

// Kaydı kilitli okunmuş anahtara yazar (yoksa açar, değer null ise siler).
async function sunucuYazar(db: Db, anahtar: string, deger: unknown, kisiId: number): Promise<number | null> {
  const mevcut = await sorgular.surumKilitle(db, anahtar);
  if (deger === null) {
    if (mevcut !== null) await sorgular.kayitSil(db, anahtar);
    return null;
  }
  const satir = { anahtar, bicim: 'json', deger, kisiId };
  const kayit = mevcut === null ? await sorgular.kayitEkle(db, satir) : await sorgular.kayitGuncelle(db, satir);
  if (kayit === null) throw cakisma(CAKISMA_ILETISI);
  return kayit.surum;
}

// İş emri değişince kurulum iş emrine saklanır ve yeni iş emrinin kurulumu açılır (kurulum iş emri başınadır, kullanıcı kararları
// 17.10.2026 ve 266 a). Durum sürümü kilitli denetlenir: eşzamanlı iki seçimden ikincisi çakışır. İş emrine geri dönüşte defter
// olayı yazılmaz: onaylar iş emirleriyle defterdedir.
export async function emirSec(db: Db, kullanici: Kullanici, g: EmirSecGovdesi): Promise<EmirSecCevabi> {
  const e = await acikIsEmri(db, g.isEmriId);
  if (e === null || e.istasyonId === null) throw dogrulama('İş emri açık değil ya da istasyonu yok.', 'isEmriId');
  if (!(await talasliIstasyonlar(db)).has(e.istasyonId)) throw dogrulama('İş emrinin istasyonu talaşlı değil; CNC kurulumu açılmaz.', 'isEmriId');
  const emir = secenek(e, (await istasyonAdlari(db, [e.istasyonId])).get(e.istasyonId) ?? '');
  const mevcut = await sorgular.surumKilitle(db, DURUM_ANAHTARI);
  if (!surumUyarMi(mevcut, g.beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  await sorgular.surumKilitle(db, EMIR_ANAHTARI);
  const oncekiId = (await seciliIsEmri(db))?.isEmriId ?? null;
  if (oncekiId !== emir.id) {
    const durum = mevcut === null ? null : (await sorgular.kayitGetir(db, DURUM_ANAHTARI))?.deger ?? null;
    const secim = (await sorgular.kayitGetir(db, SECIM_ANAHTARI))?.deger ?? null;
    if (oncekiId !== null) await sunucuYazar(db, `${IS_EMRI_ANLIK_ONEKI}${String(oncekiId)}`, emirAnligi(durum, secim), kullanici.id);
    const hedef = (await sorgular.kayitGetir(db, `${IS_EMRI_ANLIK_ONEKI}${String(emir.id)}`))?.deger ?? null;
    const yeni = emirDurumu(durum, secim, hedef, oncekiId !== null, emir.parcaNo);
    // Emirsiz verilen onaylar ilk emre geçmez; düşüşleri kişisiyle deftere girer.
    if (oncekiId === null) await sorgular.hazirlikOlaylariEkle(db, hazirlikOlaylari(durum, yeni.durum), null, kullanici.id);
    await sunucuYazar(db, DURUM_ANAHTARI, tezgahliDurum(yeni.durum, (await tezgahlar(db)).tezgahlar, e.istasyonId), kullanici.id);
    await sunucuYazar(db, SECIM_ANAHTARI, yeni.secim, kullanici.id);
  }
  await sunucuYazar(db, EMIR_ANAHTARI, emir, kullanici.id);
  return { emir };
}

// "Kurulum tamam": seçili iş emrinin kurulumunu kişi ve saatle deftere yazar; imza seçimlerin izidir (sonra değişirse eskir).
export async function kurulumTamam(db: Db, kullanici: Kullanici, g: KurulumTamamGovdesi): Promise<KurulumTamamCevabi> {
  const mevcut = await sorgular.surumKilitle(db, DURUM_ANAHTARI);
  if (!surumUyarMi(mevcut, g.beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  const secili = await seciliIsEmri(db);
  if (secili === null) throw dogrulama('Önce iş emrini seçin.', 'emir');
  const durum = (await sorgular.kayitGetir(db, DURUM_ANAHTARI))?.deger ?? null;
  const eksik = kurulumEksikAdimlari(durum, (await sorgular.kayitGetir(db, SECIM_ANAHTARI))?.deger ?? null);
  if (eksik.length > 0) throw gecersiz(`${KURULUM_EKSIK_ILETISI} Eksik: ${eksik.slice(0, 5).join(', ')}${eksik.length > 5 ? ` ve ${String(eksik.length - 5)} adım daha` : ''}.`);
  const imza = kurulumImzasi(durum);
  // Defterden ve yinelenen istek dönüşünden önce: iş emri arada kapandıysa ya da istasyonu değiştiyse karar o anki haline göredir.
  const istasyon = await isEmriIstasyonu(db, secili.isEmriId);
  if (istasyon === null) throw gecersiz('İş emri artık açık değil ya da istasyonu yok; kurulum tamamlanmadı.');
  const engel = kurulumTezgahEngeli(durum, await makineler(db, { pasiflerDahil: true }), istasyon);
  if (engel !== null) throw gecersiz(engel);
  // Takım ömrü (295 a): kurulan magazin iş emrinin istasyonuna yük olarak yazılır. Yinelenen istekte de yazılır: iş emri tamamlandıktan
  // sonra başka istasyona alındıysa yük orada yoktur.
  await sorgular.takimYukleriniYaz(db, istasyon.id, kurulumYukleri(durum), kullanici.id);
  // Aynı seçimlerle ikinci "kurulum tamam" (çift tıklama, yinelenen istek) deftere ikinci satır yazmaz: kayıt zaten geçerlidir.
  if ((await sorgular.kurulumSonu(db, secili.isEmriId))?.imza === imza) {
    const mevcut = await kurulumDurumu(db, secili.isEmriId, durum);
    if (mevcut !== null) return { kurulum: mevcut };
  }
  await sorgular.hazirlikOlaylariEkle(db, [{ adim: KURULUM_ADIMI, olay: 'tamam', imza }], secili, kullanici.id);
  const kurulum = await kurulumDurumu(db, secili.isEmriId, durum);
  if (kurulum === null) throw new Error('Kurulum kaydı okunamadı.');
  return { kurulum };
}

export async function sil(db: Db, anahtar: string, beklenenSurum: number): Promise<SilCevabi> {
  if (emirKaydiMi(anahtar)) throw yetkiYok(EMIR_ILETISI);
  const mevcut = await sorgular.surumKilitle(db, anahtar);
  if (mevcut === null) return { silindi: false };
  if (!surumUyarMi(mevcut, beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  // Silme onayları defter olayı olmadan düşürürdü; onaylar önce onay ucundan geri alınır.
  if (anahtar === DURUM_ANAHTARI && onayVarMi((await sorgular.kayitGetir(db, anahtar))?.deger ?? null)) throw yetkiYok(ONAY_UCU_ILETISI);
  return { silindi: await sorgular.kayitSil(db, anahtar) };
}

// ---- Takım ömrü (295 a): üretim sayımı istasyondaki her yüklü cebe kullanım yazar. Sayımla aynı işlemde koşar; yükü olmayan
// istasyonda iz bırakmaz, sayımı da reddetmez.
export interface TakimSayimOlayi { uretimEmriId: number; isEmriId: number | null; istasyonId: number; kisiId: number; fark: string }

export async function takimSayimiYansit(db: Db, olay: TakimSayimOlayi): Promise<void> {
  const fark = Number(olay.fark);
  if (!Number.isFinite(fark) || fark === 0) return;
  const yukler = await sorgular.istasyonTakimYukleri(db, [olay.istasyonId]);
  await sorgular.takimOlaylariEkle(
    db,
    yukler.map((y) => ({ istasyonId: y.istasyonId, cep: y.cep, takimKimligi: y.takimKimligi, tur: 'sayim' as const, ...sayimKullanimi(y, fark) })),
    { uretimEmriId: olay.uretimEmriId, isEmriId: olay.isEmriId, neden: null, kisiId: olay.kisiId },
  );
}

// Değişim ve düzeltme kurulumda seçili iş emrinin istasyonuna yazılır (sayım gibi); seçim yoksa ya da iş emri kapandıysa iz
// bırakılmaz: ömür yalnız açık kurulumda tutulur.
export async function takimOlaylari(db: Db, kullanici: Kullanici, g: TakimOlaylariGovdesi): Promise<TakimOlaylariCevabi> {
  const secili = await seciliIsEmri(db);
  const istasyonId = secili === null ? null : (await acikIsEmri(db, secili.isEmriId))?.istasyonId ?? null;
  if (secili === null || istasyonId === null) return { yazilan: 0 };
  const [yukler, kullanimlar] = [await sorgular.istasyonTakimYukleri(db, [istasyonId]), await sorgular.takimKullanimlari(db, [istasyonId])];
  const satirlar = takimOlayiSatirlari(g.olaylar, yukler, kullanimlar);
  await sorgular.takimOlaylariEkle(
    db,
    satirlar.map((s) => ({ istasyonId, ...s })),
    { uretimEmriId: secili.uretimEmriId, isEmriId: secili.isEmriId, neden: null, kisiId: kullanici.id },
  );
  return { yazilan: satirlar.length };
}

export interface TakimOmruDurumu {
  istasyonId: number; cep: number; takimKimligi: string; takimAd: string;
  kullanilanDk: number; kullanilanAdet: number; kalanPay: number | null; durum: TakimDurumu | null;
}

export async function takimOmruDurumlari(db: Db, istasyonIdler: readonly number[]): Promise<TakimOmruDurumu[]> {
  const idler = [...new Set(istasyonIdler)];
  const [yukler, kullanimlar] = [await sorgular.istasyonTakimYukleri(db, idler), await sorgular.takimKullanimlari(db, idler)];
  const kullanim = new Map(kullanimlar.map((k) => [`${k.istasyonId}/${k.cep}`, k]));
  return yukler.map((y) => {
    const k = kullanim.get(`${y.istasyonId}/${y.cep}`) ?? { dk: 0, adet: 0 };
    const d = takimDurumu(k, y);
    return {
      istasyonId: y.istasyonId, cep: y.cep, takimKimligi: y.takimKimligi, takimAd: y.takimAd,
      kullanilanDk: k.dk, kullanilanAdet: k.adet, kalanPay: d?.kalanPay ?? null, durum: d?.durum ?? null,
    };
  });
}

// ---- Tezgâh ayarı (1091 a, 1139 b): liste İstasyonlar'ın makine kayıtlarından okunur, kopyalanmaz; burada yalnız motorun alanları yazılır.
async function talasliIstasyonlar(db: Db): Promise<Set<number>> {
  return new Set((await istasyonlar(db, { pasiflerDahil: true })).filter((i) => i.tip === 'talasli').map((i) => i.id));
}

export async function tezgahlar(db: Db): Promise<TezgahlarCevabi> {
  const liste = await makineler(db, { pasiflerDahil: true });
  const talasli = await talasliIstasyonlar(db);
  return { tezgahlar: tezgahListesi(liste, talasli, await sorgular.tezgahAyarlari(db)) };
}

export async function tezgahAyarYaz(db: Db, kullanici: Kullanici, makineId: number, g: TezgahAyarGovdesi): Promise<TezgahAyarCevabi> {
  const makine = await makineGetir(db, makineId);
  if (makine === null) throw bulunamadi('Makine bulunamadı.');
  if (!makine.aktif) throw dogrulama('Pasif makinenin tezgâh ayarı değiştirilmez.', 'makineId');
  if (!tezgahOlabilirMi(makine, await talasliIstasyonlar(db))) throw dogrulama('Talaşlı olmayan istasyondaki makine CNC tezgâhı olmaz.', 'makineId');
  const { beklenenSurum, ...ayar } = g;
  const satir = await sorgular.tezgahAyariYaz(db, makineId, ayar, beklenenSurum, kullanici.id);
  if (satir === null) throw eskiSurum();
  return { tezgah: tezgahKaydi(makine, satir) };
}

// ---- 3B modeller (1212 a): dosya Çizim Merkezi'ndedir; bağ bu modülün komutuyla kurulur ve dosya bu modülün ucundan verilir (atölyenin
// istasyon modeli ucuyla aynı: okuma yetkisi bağlayan modülündür, Çizim Merkezi yetkisi sorulmaz).
const MODEL_HEDEFI = 'cnc-kurulum';

export async function modeller(db: Db): Promise<ModellerCevabi> {
  const satirlar = await sorgular.modelSatirlari(db);
  const baglar = await kayitlaraBagliBelgeler(db, MODEL_HEDEFI, satirlar.map((s) => s.id));
  return { modeller: satirlar.map((s) => modelKaydi(s, modelBelgesiSec(baglar.get(s.id) ?? []))) };
}

export async function modelSecenekleri(db: Db, ara: string | undefined): Promise<ModelSecenekleriCevabi> {
  const belgeler = await yayindakiBelgeler(db, { tur: '3b-model', ...(ara === undefined ? {} : { ara }) });
  return { belgeler: belgeler.flatMap((b) => (modelDosyasiMi(b.dosyaTuru) ? [{ belgeId: b.id, ad: b.ad, harf: b.harf, revKodu: b.revKodu, ozet: b.ozet, dosyaTuru: b.dosyaTuru }] : [])) };
}

// Hedefe tek model: seçilen belge bağlanır, öbür 3B model bağları kaldırılır; null bağı kaldırır (ekran çizilen gövdeye döner).
export async function modelBagla(db: Db, kullanici: Kullanici, g: ModelBaglaGovdesi): Promise<ModelBaglaCevabi> {
  if (g.hedef.tur === 'makine') {
    const makine = await makineGetir(db, g.hedef.makineId);
    if (makine === null) throw bulunamadi('Makine bulunamadı.');
    if (!makine.aktif) throw dogrulama('Pasif makineye model bağlanmaz.', 'hedef');
    if (!tezgahOlabilirMi(makine, await talasliIstasyonlar(db))) throw dogrulama('Talaşlı olmayan istasyondaki makine CNC tezgâhı olmaz.', 'hedef');
  }
  if (g.belgeId !== null) {
    const kaynak = await yayindakiBelgeDosyasi(db, g.belgeId);
    if (kaynak === null) throw bulunamadi('Çizim Merkezi\'nde bu belgenin yayında revizyonu yok.');
    if (kaynak.tur !== '3b-model' || !modelDosyasiMi(kaynak.dosyaTuru)) throw dogrulama('Yalnız GLB, glTF, STEP, IGES ya da STL 3B model belgesi bağlanır.', 'belgeId');
  }
  const hedef = hedefSutunu(g.hedef);
  const kilitli = await sorgular.modelSatiriKilitle(db, hedef);
  if ((kilitli?.surum ?? 0) !== g.beklenenSurum) throw eskiSurum();
  const satir = kilitli === null ? await sorgular.modelSatiriAc(db, hedef, kullanici.id) : await sorgular.modelSurumuIlerlet(db, kilitli.id, kullanici.id);
  if (satir === null) throw eskiSurum();
  const bagli = (await kaydaBagliBelgeler(db, MODEL_HEDEFI, satir.id)).filter((b) => b.tur === '3b-model');
  for (const b of bagli) if (b.id !== g.belgeId) await kayittanKaldir(db, b.id, MODEL_HEDEFI, satir.id);
  if (g.belgeId !== null && !bagli.some((b) => b.id === g.belgeId)) await kaydaBagla(db, kullanici, g.belgeId, MODEL_HEDEFI, satir.id);
  return { model: modelKaydi(satir, modelBelgesiSec(await kaydaBagliBelgeler(db, MODEL_HEDEFI, satir.id))) };
}

// Modeli olmayan bağ satırı hata değildir (null: gövdesiz 204).
export async function modelDosyasi(db: Db, id: number): Promise<IkiliCevap | null> {
  if ((await sorgular.modelSatiri(db, id)) === null) throw bulunamadi('Model bağı bulunamadı.');
  const belge = modelBelgesiSec(await kaydaBagliBelgeler(db, MODEL_HEDEFI, id));
  return belge === null ? null : kayittakiBelgeDosyasi(db, MODEL_HEDEFI, id, belge.belgeId);
}

// Ham malzeme analizden (1705 a): seçili iş emrinin üretim emrinin ürün kartı, onun yayındaki en yeni modeli ve analizi. Ölçü
// geometri modülünündür; burada yalnız kurulumun istediği alanlar seçilir.
export async function hamAnalizi(db: Db): Promise<HamAnaliziCevabi> {
  const bos = (neden: NonNullable<HamAnaliziCevabi['neden']>, model: HamAnaliziCevabi['model'] = null): HamAnaliziCevabi => ({ neden, model, olcu: null });
  const secili = await seciliIsEmri(db);
  if (secili === null) return bos('emir-yok');
  const malzemeNo = (await acikEmir(db, secili.uretimEmriId))?.malzemeNo ?? null;
  if (malzemeNo === null) return bos('malzeme-yok');
  const g = await malzemeGeometrisi(db, malzemeNo);
  if (g === null) return bos('model-yok');
  const model = { belgeAdi: g.belgeAdi, harf: g.harf, revKodu: g.revKodu };
  const a = g.analiz.analiz;
  if (a === null) return bos('analiz-yok', model);
  return { neden: null, model, olcu: { a: a.obb.a, b: a.obb.b, c: a.obb.c, hacimMm3: a.hacimMm3 } };
}

// Kayıt geçmişi (CNC-7 a): anahtar verilmezse ana durum kaydı.
export async function kayitGecmisi(db: Db, anahtar: string = DURUM_ANAHTARI): Promise<KayitGecmisiCevabi> {
  const anahtarlar = await sorgular.gecmisAnahtarlari(db);
  const satirlar = await sorgular.kayitGecmisi(db, anahtar, KAYIT_GECMISI_SINIRI);
  const guncel = await sorgular.kayitUstBilgisi(db, anahtar);
  const idler = satirlar.flatMap((s) => (s.degistirenId === null ? [s.yazanId] : [s.yazanId, s.degistirenId]));
  if (guncel !== null) idler.push(guncel.yazanId);
  const adlar = await kisiAdlari(db, idler);
  const kisi = (id: number) => ({ id, ad: adlar.get(id) ?? null });
  return {
    anahtarlar,
    anahtar,
    guncel: guncel === null ? null : { surum: guncel.surum, yazan: kisi(guncel.yazanId), yazildi: guncel.yazildi },
    satirlar: satirlar.map((s) => ({
      surum: s.surum, yazan: kisi(s.yazanId), yazildi: s.yazildi, degistiren: s.degistirenId === null ? null : kisi(s.degistirenId),
      degisti: s.degisti, silindi: s.degistirenId === null, alanlar: s.alanlar,
    })),
  };
}
