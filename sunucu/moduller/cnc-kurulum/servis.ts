import { createHash } from 'node:crypto';
import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, cokBuyuk, dogrulama, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ALAN_CAKISMASI, alanOku, ayniMi, BASKA_IS_EMRI } from '#paylasilan/sozlesme/cnc-alan-farki.ts';
import { EMIR_ANAHTARI, EMIR_ANLIK_ONEKI, IS_EMRI_ANLIK_ONEKI, KAYIT_GECMISI_SINIRI, KISI_EMRI_ONEKI, SECIM_ANAHTARI } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import type { Kayit, KayitGecmisiCevabi } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import type {
  BenCevabi, EmirSecCevabi, EmirSecenegi, EmirSecGovdesi, EmirlerCevabi, HazirlikCevabi, HazirlikOnayGovdesi, KayitlarCevabi,
  KurulumDurumu, KurulumTamamCevabi, KurulumTamamGovdesi, SilCevabi, StokDusCevabi, StokDusGovdesi, StokKarti, StokKartiBaglaCevabi, StokKartiBaglaGovdesi,
  StokKartlariCevabi, StokKartlariSorgusu, TakimOlaylariCevabi, TakimOlaylariGovdesi, TakimStokSonucu, TezgahAyarCevabi, TezgahAyarGovdesi, TezgahlarCevabi, ModelBaglaCevabi, ModelBaglaGovdesi, ModellerCevabi, ModelSecenekleriCevabi,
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
  hazirlikOnaylariniBindir, kurulumEksikAdimlari, kurulumIzi, kurulumTezgahEngeli, kurulumYukleri, degerCokBuyukMu, nulKarakteriVarMi, onayVarMi, sayimKullanimi, dususIstekleri, sonOnaySiraDisiMi, stokBindir, surumUyarMi, takimDurumu, takimOlayiSatirlari,
  paraAlanlariniCikar, paraAlanlariniKoru, kurulumAlanlari, ortakAlanlar, ortakBirlestir, programAlanlari, hedefSutunu, modelBelgesiSec, modelDosyasiMi, modelKaydi, tezgahKaydi, tezgahListesi, tezgahOlabilirMi, tezgahliDurum,
} from './kurallar.ts';
import type { DususIstegi, StokKalemi, TakimDurumu } from './kurallar.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { acikEmir, acikIsEmri, acikIsEmirleri, emirlerinParcaRevizyonlari, makinelerdekiIsler } from '../uretim-emirleri/disari.ts';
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
const BASKA_EMIR_ILETISI = 'Seçili iş emri değişti; bu değişiklik kaydedilmedi. Sayfayı yenileyin.';
const baskaEmir = () => cakisma(BASKA_EMIR_ILETISI, { neden: BASKA_IS_EMRI });
const ALAN_CAKISMASI_ILETISI = 'Aynı bilgiyi siz yazarken başka bir kişi değiştirdi; sizin değeriniz kaydedilmedi.';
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

// Durum, işaretler ve seçim kişinin iş emrine göre kurulur; öteki kayıtlar olduğu gibi gelir.
const kisiyeGoreMi = (anahtar: string): boolean => anahtar === DURUM_ANAHTARI || anahtar === SECIM_ANAHTARI || anahtar === EMIR_ANAHTARI;
export async function kayitlar(db: Db, kullanici: Kullanici): Promise<KayitlarCevabi> {
  const oteki = (await sorgular.kayitlar(db)).filter((k) => !kisiyeGoreMi(k.anahtar));
  const g = await ekranDurumu(db, kullanici);
  const liste = [...oteki];
  const durum = durumKaydi(g);
  if (durum !== null) liste.push(durum.bicim === 'json' ? { ...durum, deger: await sayaclariBindir(db, g, durum.deger) } : durum);
  if (g.secim !== null) liste.push({ anahtar: SECIM_ANAHTARI, bicim: 'json', ...g.secim });
  if (g.secimKaydi !== null) liste.push({ ...g.secimKaydi, anahtar: EMIR_ANAHTARI });
  return { kayitlar: liste.map((k) => kullaniciyaGoster(k, kullanici)) };
}

// Tezgâhtaki takımların kullanımı ve kütüphane adetleri kayıtta değil kendi defterlerindedir.
async function sayaclariBindir(db: Db, g: EkranDurumu, deger: unknown): Promise<unknown> {
  const istasyonId = g.secili === null ? null : (await acikIsEmri(db, g.secili.isEmriId))?.istasyonId ?? null;
  const sayaclar = istasyonId === null ? [] : await takimOmruDurumlari(db, [istasyonId]);
  return stokBindir(asinmaBindir(deger, sayaclar), await stokKalemleri(db));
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
  const emir = await gorunenIsEmri(db, kullanici, g.isEmriId);
  const kart = (await cncKimlikliMalzemeler(db, [g.kimlik])).get(g.kimlik);
  if (kart === undefined) throw gecersiz('Bu kalem stok kartına bağlı değil.');
  const istasyonId = emir === null ? null : (await acikIsEmri(db, emir.isEmriId))?.istasyonId ?? null;
  return { hareketSayisi: await karttanDus(db, kullanici.id, kart, g.miktar, `CNC kurulum · ${g.kimlik}${emir === null ? '' : ` · iş emri ${String(emir.isEmriId)}`}`, istasyonId) };
}

// K2 (3613): takım önce tezgâhtaki (istasyon konumundaki) bakiyeden düşer; iş emri biliniyorsa yalnız onun istasyonundan.
async function karttanDus(db: Db, kisiId: number, kart: { malzemeId: number; kod: string }, miktar: number, aciklama: string, istasyonId: number | null): Promise<number> {
  const r = await cncTakimCikisi(db, kisiId, { malzemeId: kart.malzemeId, miktar: String(miktar), aciklama, istasyonId });
  if (!r.yeterli) {
    // Bakiye satırı sıfırda silinir: satırsız kartın stoğu hiç girilmemiş de olabilir, "kullanılabilir: 0" bunu gizlerdi.
    const bakiyeli = (await stokMiktarlari(db, [kart.malzemeId])).has(kart.malzemeId);
    throw gecersiz(bakiyeli ? `Stokta yeterli ${kart.kod} yok (kullanılabilir: ${r.mevcut}).` : `Stokta ${kart.kod} yok; stok girilmemiş ya da bitmiş.`);
  }
  return r.hareketIdler.length;
}

// Depodan düşmesi istenen değişimler (5316, 5333): yalnız deftere giren değişim düşer, yoksa stok kişisi ve takımı belli bir değişim
// olmadan azalırdı. Her düşüş ara noktadadır: stok yetmezse, ayrılmışsa ya da lotu engelliyse değişim yine kalır. Takımlar ve uçlar tek
// listede malzeme sırasıyla düşülür: iki kişi aynı kalemleri ters sırada değiştirince kilitlenme olmaz.
async function degisimleriDus(
  db: Db, kullanici: Kullanici, istenen: readonly DususIstegi[], yazilanCepler: ReadonlySet<number>, yer: { isEmriId: number; istasyonId: number } | null,
): Promise<{ stok?: TakimStokSonucu[] }> {
  if (istenen.length === 0) return {};
  const kartlar = await cncKimlikliMalzemeler(db, [...new Set(istenen.flatMap((o) => o.kimlik ?? []))]);
  const isler = istenen.map((o) => ({ o, kart: o.kimlik === null ? undefined : kartlar.get(o.kimlik) }))
    .sort((a, b) => (a.kart?.malzemeId ?? 0) - (b.kart?.malzemeId ?? 0) || a.o.cep - b.o.cep);
  const sonuclar: { s: Omit<TakimStokSonucu, 'mevcut'>; kart: (typeof isler)[number]['kart'] }[] = [];
  for (const { o, kart } of isler) {
    const kimlik = { cep: o.cep, takimKimligi: o.takimKimligi, ...(o.uc ? { uc: { kimlik: o.kimlik, adet: o.adet } } : {}) };
    const ekle = (kod: TakimStokSonucu['kod'], neden: string | null): void => { sonuclar.push({ s: { ...kimlik, kod, neden }, kart }); };
    if (yer === null) ekle('yazilmadi', 'Seçili iş emri yok ya da kapandı.');
    else if (!yazilanCepler.has(o.cep)) ekle('yazilmadi', 'Takım, seçili iş emrinin tamamlanmış kurulumunda yok.');
    else if (o.kimlik === null) ekle('bagsiz', 'Takımın ucu kütüphanede eşleşmiyor; stoktan ayrıca düşülür.');
    else if (kart === undefined) ekle('bagsiz', `${o.uc ? 'Uç' : 'Takım'} stok kartına bağlı değil.`);
    // Kutuyla stoklanan uçta adet kadar kutu düşerdi.
    else if (o.uc && kart.birim !== 'adet') ekle('dusmedi', `Uç kartının birimi adet değil (${kart.birim ?? 'girilmemiş'}); stoktan ayrıca düşülür.`);
    else {
      const aciklama = `CNC kurulum · ${o.kimlik} · T${String(o.cep + 1)} ${o.uc ? 'yeni uç seti' : 'değişimi'} · iş emri ${String(yer.isEmriId)}`;
      const r = await kayitNoktasi(db, () => karttanDus(db, kullanici.id, kart, o.adet, aciklama, yer.istasyonId));
      ekle(r.tamam ? 'dustu' : 'dusmedi', r.tamam ? null : r.hata.message);
    }
  }
  const miktarlar = await stokMiktarlari(db, [...kartlar.values()].map((k) => k.malzemeId));
  return { stok: sonuclar.sort((a, b) => a.s.cep - b.s.cep).map(({ s, kart }) => ({ ...s, mevcut: kart === undefined ? null : miktarlar.get(kart.malzemeId)?.kullanilabilir ?? '0' })) };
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
  if (g.anahtar === DURUM_ANAHTARI) return durumYaz(db, kullanici, g, false);
  if (g.anahtar === SECIM_ANAHTARI) return isaretYaz(db, kullanici, g);
  if (emirKaydiMi(g.anahtar)) throw yetkiYok(EMIR_ILETISI);
  degerDenetle(g.bicim, g.deger);
  return { kayit: await kaydaYaz(db, g.anahtar, g, kullanici.id) };
}

function degerDenetle(bicim: YazGovdesi['bicim'], deger: unknown): void {
  if (!degerBicimeUyarMi(bicim, deger)) throw dogrulama('Metin biçimli değer dize olmalıdır.', 'deger');
  if (nulKarakteriVarMi(deger)) throw dogrulama('Değer boş karakter (U+0000) içeremez.', 'deger');
  if (degerCokBuyukMu(deger)) throw cokBuyuk(BUYUK_ILETISI);
}

async function kaydaYaz(db: Db, anahtar: string, g: Pick<YazGovdesi, 'bicim' | 'deger' | 'beklenenSurum'>, kisiId: number): Promise<Kayit> {
  const mevcut = await sorgular.surumKilitle(db, anahtar);
  if (!surumUyarMi(mevcut, g.beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  const satir = { anahtar, bicim: g.bicim, deger: g.deger, kisiId };
  const kayit = mevcut === null ? await sorgular.kayitEkle(db, satir) : await sorgular.kayitGuncelle(db, satir);
  // Eşzamanlı ilk yazmada öteki kazandı.
  if (kayit === null) throw cakisma(CAKISMA_ILETISI);
  return kayit;
}

// "Seçildi" işaretleri iş emrinin kurulumuyla saklanır.
async function isaretYaz(db: Db, kullanici: Kullanici, g: YazGovdesi): Promise<YazCevabi> {
  degerDenetle(g.bicim, g.deger);
  const e = await yazmayaAc(db, kullanici);
  if (e.secili === null) return { kayit: await kaydaYaz(db, SECIM_ANAHTARI, g, kullanici.id) };
  emirDenetle(e, g.isEmriId);
  if (!surumUyarMi(e.secim?.surum ?? null, g.beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  const surum = await sunucuYazar(db, isaretAnahtari(e.secili.isEmriId), g.deger, kullanici.id);
  if (surum === null) throw dogrulama('Seçim işaretleri okunamadı.', 'deger');
  return { kayit: { anahtar: SECIM_ANAHTARI, bicim: g.bicim, deger: g.deger, surum } };
}

// Onay ucu: yalnız onay alanları gelir ve alınır; kayıt açılamaz, durum anahtarı dışına yazılamaz. Yazma işlemi olan kişi de
// onayını buradan verir (köprü önce bunu, sonra bütün durumu yazar); defterdeki kişi ve zaman sunucunundur.
export async function hazirlikOnayla(db: Db, kullanici: Kullanici, g: HazirlikOnayGovdesi): Promise<YazCevabi> {
  const { hazirlik: prep, ...gorunen } = g;
  return durumYaz(db, kullanici, { anahtar: DURUM_ANAHTARI, bicim: 'json', deger: { prep }, ...gorunen }, true);
}

async function durumYaz(db: Db, kullanici: Kullanici, g: YazGovdesi, yalnizHazirlik: boolean): Promise<YazCevabi> {
  degerDenetle(g.bicim, g.deger);
  const e = await yazmayaAc(db, kullanici);
  surumDenetle(e, g);
  if (yalnizHazirlik && e.durum === null) throw yetkiYok();
  const onceki = e.durum;
  const gelen = yalnizHazirlik ? hazirlikOnaylariniBindir(onceki, g.deger) : g.deger;
  const deger = maliyetGorebilirMi(kullanici) ? gelen : paraAlanlariniKoru(onceki, gelen);
  if (deger === null) throw dogrulama('Hazırlık onayı okunamadı.', 'deger');
  if (yalnizHazirlik && sonOnaySiraDisiMi(onceki, deger)) throw gecersiz(SIRA_ILETISI);
  if (!yalnizHazirlik && hazirlikOnaylariDegistiMi(onceki, deger)) throw yetkiYok(ONAY_UCU_ILETISI);
  if (!yalnizHazirlik && elleUretimKaydiVarMi(onceki, deger)) throw yetkiYok(URETIM_ADEDI_ILETISI);
  if (yalnizHazirlik && hazirlikAyniMi(onceki, deger)) return { kayit: kullaniciyaGoster(durumKaydiZorunlu(e), kullanici) };
  const baskasi = await durumuSakla(db, kullanici, e, g, deger, yalnizHazirlik);
  await hazirlikDefterineYaz(db, kullanici, onceki, deger, e.secili);
  const kayit = kullaniciyaGoster(durumKaydiZorunlu(await ekranDurumu(db, kullanici)), kullanici);
  return baskasi.length === 0 ? { kayit } : { kayit, baskasi };
}

// Ortak alanlar atölyenin kaydına, kurulum ve program iş emrinin kayıtlarına gider; değişmeyen kayıt yazılmaz (iş emrini değiştiren
// kişi, ayrı iş emrindeki kişinin sürümünü eskitmez). Döner: ekranın görmediği, başkasının değiştirdiği ortak alanlar.
async function durumuSakla(
  db: Db, kullanici: Kullanici, e: EkranDurumu, g: YazGovdesi, deger: unknown, yalnizHazirlik: boolean,
): Promise<NonNullable<YazCevabi['baskasi']>> {
  if (e.secili === null || e.emir === null) {
    await sunucuYazar(db, DURUM_ANAHTARI, deger, kullanici.id, g.bicim);
    return [];
  }
  if (deger === null || typeof deger !== 'object' || Array.isArray(deger)) throw dogrulama('Kurulum durumu nesne olmalıdır.', 'deger');
  const kurulum = kurulumAlanlari(deger), program = programAlanlari(deger);
  if (!e.emir.kayitli || !ayniMi(kurulum, e.emir.durum)) {
    await sunucuYazar(db, emirAnahtari(e.secili.isEmriId), emirAnligi(kurulum, e.emir.gomuluIsaret), kullanici.id);
  }
  // İş emrinin ilk kaydında program da açılır (boşsa boş): yoksa eski ortak program bu iş emrininmiş gibi görünürdü.
  if (!e.emir.kayitli || !ayniMi(program, e.emir.program)) await sunucuYazar(db, programAnahtari(e.secili.isEmriId), program, kullanici.id);
  if (yalnizHazirlik) return [];
  const guncel = ortakAlanlar(e.ortak?.deger);
  if (g.ortak === undefined) {
    const yeni = ortakAlanlar(deger);
    if (!ayniMi(yeni, guncel)) await ortagiYaz(db, e, yeni, kullanici.id);
    return [];
  }
  const taban = g.ortak.surum === (e.ortak?.surum ?? null) ? guncel : await gorulenOrtak(db, g.ortak.surum);
  const b = ortakBirlestir(taban, guncel, ortakAlanlar(deger), g.ortak.alanlar);
  if (b.cakisan.length > 0) throw cakisma(ALAN_CAKISMASI_ILETISI, { neden: ALAN_CAKISMASI });
  if (!ayniMi(b.deger, guncel)) await ortagiYaz(db, e, b.deger, kullanici.id);
  if (b.baskasi.length === 0) return [];
  const gorunen = paraAlanlariniCikar(await sayaclariBindir(db, e, b.deger));
  return b.baskasi.map((alan) => ({ alan: [...alan], deger: alanOku(gorunen, alan) }));
}

async function gorulenOrtak(db: Db, surum: number | null): Promise<Record<string, unknown>> {
  const eski = surum === null ? null : await sorgular.eskiDeger(db, DURUM_ANAHTARI, surum);
  if (eski === null) throw cakisma(CAKISMA_ILETISI);
  return ortakAlanlar(eski);
}

// Ayrılmadan önceki son program ortak kayıtta kalır: programı ayrılmamış eski iş emirleri onu gösterir.
const ortagiYaz = (db: Db, e: EkranDurumu, ortak: Record<string, unknown>, kisiId: number): Promise<number | null> =>
  sunucuYazar(db, DURUM_ANAHTARI, { ...programAlanlari(e.ortak?.deger), ...ortak }, kisiId);

// Kimin ne zaman onayladığı prototipin durumunda yoktur: önceki ve yeni durum karşılaştırılıp deftere yazılır. Olay, onay
// anında kurulumda seçili iş emriyle kaydedilir.
async function hazirlikDefterineYaz(db: Db, kullanici: Kullanici, onceki: unknown, yeni: unknown, secili: SeciliIsEmri | null): Promise<void> {
  const olaylar = hazirlikOlaylari(onceki, yeni);
  if (olaylar.length === 0) return;
  if (olaylar.length > AZAMI_OLAY) throw dogrulama('Hazırlık adımı sayısı sınırı aşıyor.', 'deger');
  await sorgular.hazirlikOlaylariEkle(db, olaylar, secili, kullanici.id);
}

// ---- Kişinin ekranı: seçtiği iş emrinin kurulumu ve atölyenin ortak alanları. Kurulum iş emri başınadır (266 a), seçim kişiye göredir.
interface SeciliIsEmri { isEmriId: number; uretimEmriId: number }
interface EkranDurumu {
  secili: SeciliIsEmri | null;
  secimKaydi: Kayit | null;
  ortak: Kayit | null;
  // kayitli değilse iş emrinin kurulumu henüz yazılmamıştır; başlangıç hâli görünür. gomuluIsaret: işaretlerin kurulumla aynı
  // kayıtta durduğu eski biçim.
  emir: { durum: Record<string, unknown>; program: Record<string, unknown>; surum: number | null; kayitli: boolean; gomuluIsaret: unknown } | null;
  secim: { deger: unknown; surum: number } | null;
  durum: unknown;
}
const emirAnahtari = (isEmriId: number): string => `${IS_EMRI_ANLIK_ONEKI}${String(isEmriId)}`;
const isaretAnahtari = (isEmriId: number): string => `${emirAnahtari(isEmriId)}.secim`;
const programAnahtari = (isEmriId: number): string => `${emirAnahtari(isEmriId)}.program`;
const alan = (d: unknown, ad: string): unknown => (d !== null && typeof d === 'object' ? (d as Record<string, unknown>)[ad] : undefined);

// 266 a öncesinin seçili kaydı üretim emri kimliği taşır (uretimEmriId alanı yok): seçim yok sayılır, iş emri yeniden seçilir.
function secimOku(k: Kayit | null): SeciliIsEmri | null {
  const id = alan(k?.deger, 'id'), uretimEmriId = alan(k?.deger, 'uretimEmriId');
  return typeof id === 'number' && typeof uretimEmriId === 'number' ? { isEmriId: id, uretimEmriId } : null;
}
// Kişiye ayrılmadan önceki seçimin kurulumu ortak durumun içindedir; `ayri` işareti taşındığını söyler.
const eskiSecimMi = (k: Kayit | null): boolean => secimOku(k) !== null && alan(k?.deger, 'ayri') !== true;

async function kisininSecimi(db: Db, kullanici: Kullanici): Promise<Kayit | null> {
  const kendi = await sorgular.kayitGetir(db, `${KISI_EMRI_ONEKI}${String(kullanici.id)}`);
  return secimOku(kendi) === null ? sorgular.kayitGetir(db, EMIR_ANAHTARI) : kendi;
}

async function ekranDurumu(db: Db, kullanici: Kullanici): Promise<EkranDurumu> {
  const kayit = await kisininSecimi(db, kullanici), secili = secimOku(kayit);
  const ortak = await sorgular.kayitGetir(db, DURUM_ANAHTARI);
  const secimKaydi = kayit === null ? null : { ...kayit, deger: ayriCikar(kayit.deger) };
  if (secili === null || eskiSecimMi(kayit)) {
    const secim = await sorgular.kayitGetir(db, SECIM_ANAHTARI);
    const emir = secili === null ? null : {
      durum: kurulumAlanlari(ortak?.deger), program: programAlanlari(ortak?.deger), surum: ortak?.surum ?? null, kayitli: true, gomuluIsaret: null,
    };
    return { secili, secimKaydi, ortak, emir, secim, durum: ortak?.deger ?? null };
  }
  const [anlik, isaret, program] = [
    await sorgular.kayitGetir(db, emirAnahtari(secili.isEmriId)), await sorgular.kayitGetir(db, isaretAnahtari(secili.isEmriId)),
    await sorgular.kayitGetir(db, programAnahtari(secili.isEmriId)),
  ];
  const gomuluIsaret = alan(anlik?.deger, 'secim') ?? null;
  const emir = {
    durum: anlik === null ? await baslangicKurulumu(db, secili.isEmriId, alan(kayit?.deger, 'parcaNo')) : kurulumAlanlari(alan(anlik.deger, 'durum')),
    program: program === null ? (anlik === null ? {} : programAlanlari(ortak?.deger)) : programAlanlari(program.deger),
    // Yazmalar ortak kaydın kilidiyle sıralanır, sürüm tek sayaçtandır: büyük olan, ikisinden son değişendir.
    surum: anlik === null ? null : Math.max(anlik.surum, program?.surum ?? 0), kayitli: anlik !== null, gomuluIsaret,
  };
  const secim = isaret !== null ? { deger: isaret.deger, surum: isaret.surum } : gomuluIsaret === null ? null : { deger: gomuluIsaret, surum: 0 };
  return { secili, secimKaydi, ortak, emir, secim, durum: { ...ortakAlanlar(ortak?.deger), ...emir.durum, ...emir.program } };
}
function ayriCikar(deger: unknown): unknown {
  if (deger === null || typeof deger !== 'object') return deger;
  const { ayri: _ayri, ...kalan } = deger as Record<string, unknown>;
  return kalan;
}

// Kurulumu hiç yazılmamış iş emri: Parça No emirden, tezgâh istasyonun ilk hazır tezgâhı.
async function baslangicKurulumu(db: Db, isEmriId: number, parcaNo: unknown): Promise<Record<string, unknown>> {
  const { durum } = emirDurumu(null, null, null, true, typeof parcaNo === 'string' ? parcaNo : '');
  const istasyonId = (await acikIsEmri(db, isEmriId))?.istasyonId ?? null;
  return istasyonId === null ? durum : tezgahliDurum(durum, (await tezgahlar(db)).tezgahlar, istasyonId);
}

const ekranSurumu = (e: EkranDurumu): number | null => (e.ortak === null && e.emir === null ? null : Math.max(e.ortak?.surum ?? 0, e.emir?.surum ?? 0));

function durumKaydi(e: EkranDurumu): Kayit | null {
  const surum = ekranSurumu(e);
  if (surum === null) return null;
  return {
    anahtar: DURUM_ANAHTARI, bicim: e.emir === null ? e.ortak?.bicim ?? 'json' : 'json', deger: e.durum, surum,
    ortakSurum: e.ortak?.surum ?? null, emirSurum: e.emir === null ? e.ortak?.surum ?? null : e.emir.surum,
  };
}
function durumKaydiZorunlu(e: EkranDurumu): Kayit {
  const k = durumKaydi(e);
  if (k === null) throw new Error('Kurulum durumu okunamadı.');
  return k;
}

function emirDenetle(e: EkranDurumu, isEmriId: number | null | undefined): void {
  if (isEmriId !== undefined && isEmriId !== (e.secili?.isEmriId ?? null)) throw baskaEmir();
}
// Ekran iş emrini bildirirse yalnız o iş emrinin sürümüne bakılır; ortak alanlar ayrıca alan alan denetlenir. Bildirmezse durum
// bütünüyle beklenen sürümde olmalıdır.
function surumDenetle(e: EkranDurumu, g: { isEmriId?: number | null | undefined; emirSurum?: number | null | undefined; beklenenSurum: number | null }): void {
  emirDenetle(e, g.isEmriId);
  const [mevcut, beklenen] = g.isEmriId === undefined ? [ekranSurumu(e), g.beklenenSurum] : [durumKaydi(e)?.emirSurum ?? null, g.emirSurum ?? null];
  if (!surumUyarMi(mevcut, beklenen)) throw cakisma(CAKISMA_ILETISI);
}

// Bütün yazmalar ortak kaydın kilidinde sıralanır; eski ortak seçim ilk yazmada iş emrine taşınır.
async function yazmayaAc(db: Db, kullanici: Kullanici): Promise<EkranDurumu> {
  await sorgular.surumKilitle(db, DURUM_ANAHTARI);
  await eskiSecimiTasi(db, kullanici.id);
  await secimiBagla(db, kullanici);
  return ekranDurumu(db, kullanici);
}

// Kendisi seçmeden son seçilen iş emrinde çalışan kişi ilk yazmasıyla o iş emrine bağlanır: başkasının sonraki seçimi ekranını
// değiştirmez. İş emri seçemeyen ya da listeyi göremeyen kişi bağlanmaz, başka iş emrine kendisi geçemezdi.
async function secimiBagla(db: Db, kullanici: Kullanici): Promise<void> {
  if (!kullanici.islemler.includes(ISLEM_YAZ) || !emirGorebilirMi(kullanici)) return;
  const kendi = `${KISI_EMRI_ONEKI}${String(kullanici.id)}`, son = await sorgular.kayitGetir(db, EMIR_ANAHTARI);
  if (secimOku(son) !== null && secimOku(await sorgular.kayitGetir(db, kendi)) === null) await sunucuYazar(db, kendi, son?.deger, kullanici.id);
}

async function eskiSecimiTasi(db: Db, kisiId: number): Promise<void> {
  const secim = await sorgular.kayitGetir(db, EMIR_ANAHTARI), secili = secimOku(secim);
  if (secim === null || secili === null || !eskiSecimMi(secim)) return;
  const ortak = await sorgular.kayitGetir(db, DURUM_ANAHTARI);
  if (ortak !== null) {
    const surum = ortak.surum, isaret = await sorgular.kayitGetir(db, SECIM_ANAHTARI);
    await sorgular.kayitTasi(db, { anahtar: emirAnahtari(secili.isEmriId), deger: emirAnligi(ortak.deger, null), surum, kisiId });
    await sorgular.kayitTasi(db, { anahtar: programAnahtari(secili.isEmriId), deger: programAlanlari(ortak.deger), surum, kisiId });
    if (isaret !== null) await sorgular.kayitTasi(db, { anahtar: isaretAnahtari(secili.isEmriId), deger: isaret.deger, surum: isaret.surum, kisiId });
    await sorgular.kayitTasi(db, { anahtar: DURUM_ANAHTARI, deger: { ...programAlanlari(ortak.deger), ...ortakAlanlar(ortak.deger) }, surum, kisiId });
  }
  await sunucuYazar(db, EMIR_ANAHTARI, { ...(secim.deger as Record<string, unknown>), ayri: true }, kisiId);
}

// Yazılan iz (takım olayı, stok çıkışı) ekranda görünen iş emrinindir; seçim arada değiştiyse yazılmaz.
async function gorunenIsEmri(db: Db, kullanici: Kullanici, isEmriId: number | null | undefined): Promise<SeciliIsEmri | null> {
  const secili = secimOku(await kisininSecimi(db, kullanici));
  if (isEmriId !== undefined && isEmriId !== (secili?.isEmriId ?? null)) throw baskaEmir();
  return secili;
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
export async function hazirlik(db: Db, kullanici: Kullanici): Promise<HazirlikCevabi> {
  const e = await ekranDurumu(db, kullanici);
  const isEmriId = e.secili?.isEmriId ?? null;
  const satirlar = await sorgular.hazirlikSonOnaylari(db, isEmriId);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((s) => s.kisiId))]);
  return {
    onaylar: satirlar.map((s) => ({ adim: s.adim, olay: s.olay, imza: s.imza, kisi: { id: s.kisiId, ad: adlar.get(s.kisiId) ?? '' }, zaman: s.zaman })),
    kurulum: await kurulumDurumu(db, isEmriId, e.durum),
    istasyon: isEmriId === null ? null : await isEmriIstasyonu(db, isEmriId),
  };
}

async function isEmriIstasyonu(db: Db, isEmriId: number): Promise<{ id: number; ad: string } | null> {
  const id = (await acikIsEmri(db, isEmriId))?.istasyonId ?? null;
  return id === null ? null : { id, ad: (await istasyonAdlari(db, [id])).get(id) ?? '' };
}

// Kaydı kilitli okunmuş anahtara yazar (yoksa açar, değer null ise siler).
async function sunucuYazar(db: Db, anahtar: string, deger: unknown, kisiId: number, bicim: Kayit['bicim'] = 'json'): Promise<number | null> {
  const mevcut = await sorgular.surumKilitle(db, anahtar);
  if (deger === null) {
    if (mevcut !== null) await sorgular.kayitSil(db, anahtar);
    return null;
  }
  const satir = { anahtar, bicim, deger, kisiId };
  const kayit = mevcut === null ? await sorgular.kayitEkle(db, satir) : await sorgular.kayitGuncelle(db, satir);
  if (kayit === null) throw cakisma(CAKISMA_ILETISI);
  return kayit.surum;
}

// Seçim kişiye yazılır: başkasının ekranı ve seçimi değişmez. Kurulum iş emri başınadır (kullanıcı kararları 17.10.2026 ve 266 a), her
// yazma doğrudan iş emrinin kaydına gider; iş emrine geri dönüşte defter olayı yazılmaz. Hiç iş emri seçilmemişken yapılan seçimler ilk
// seçilen iş emrine geçer. Son seçim ortak kayıtta da durur: iş emri seçemeyen onaylayan onu görür.
export async function emirSec(db: Db, kullanici: Kullanici, g: EmirSecGovdesi): Promise<EmirSecCevabi> {
  const e = await acikIsEmri(db, g.isEmriId);
  if (e === null || e.istasyonId === null) throw dogrulama('İş emri açık değil ya da istasyonu yok.', 'isEmriId');
  if (!(await talasliIstasyonlar(db)).has(e.istasyonId)) throw dogrulama('İş emrinin istasyonu talaşlı değil; CNC kurulumu açılmaz.', 'isEmriId');
  const emir = secenek(e, (await istasyonAdlari(db, [e.istasyonId])).get(e.istasyonId) ?? '');
  const once = await yazmayaAc(db, kullanici);
  if (g.beklenenSurum !== undefined && !surumUyarMi(ekranSurumu(once), g.beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  if (once.secili === null) await ilkEmreGec(db, kullanici, once, emir.id, emir.parcaNo);
  for (const anahtar of [`${KISI_EMRI_ONEKI}${String(kullanici.id)}`, EMIR_ANAHTARI]) await sunucuYazar(db, anahtar, { ...emir, ayri: true }, kullanici.id);
  return { emir };
}

async function ilkEmreGec(db: Db, kullanici: Kullanici, once: EkranDurumu, isEmriId: number, parcaNo: string): Promise<void> {
  const secim = once.secim?.deger ?? null;
  const hedef = (await sorgular.kayitGetir(db, emirAnahtari(isEmriId)))?.deger ?? null;
  const yeni = emirDurumu(once.durum, secim, hedef, false, parcaNo);
  // Emirsiz verilen onaylar ilk emre geçmez; düşüşleri kişisiyle deftere girer.
  await sorgular.hazirlikOlaylariEkle(db, hazirlikOlaylari(once.durum, yeni.durum), null, kullanici.id);
  if (hedef === null && Object.keys(kurulumAlanlari(once.durum)).length > 0) {
    await sunucuYazar(db, emirAnahtari(isEmriId), emirAnligi(yeni.durum, null), kullanici.id);
    await sunucuYazar(db, programAnahtari(isEmriId), programAlanlari(once.durum), kullanici.id);
    if (yeni.secim !== null) await sunucuYazar(db, isaretAnahtari(isEmriId), yeni.secim, kullanici.id);
  }
  await sunucuYazar(db, DURUM_ANAHTARI, { ...programAlanlari(once.durum), ...ortakAlanlar(once.durum) }, kullanici.id);
}

// "Kurulum tamam": seçili iş emrinin kurulumunu kişi ve saatle deftere yazar; imza seçimlerin izidir (sonra değişirse eskir).
export async function kurulumTamam(db: Db, kullanici: Kullanici, g: KurulumTamamGovdesi): Promise<KurulumTamamCevabi> {
  const e = await yazmayaAc(db, kullanici);
  surumDenetle(e, g);
  const { secili, durum } = e;
  if (secili === null) throw dogrulama('Önce iş emrini seçin.', 'emir');
  const eksik = kurulumEksikAdimlari(durum, e.secim?.deger ?? null);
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

export async function sil(db: Db, kullanici: Kullanici, anahtar: string, beklenenSurum: number): Promise<SilCevabi> {
  if (emirKaydiMi(anahtar)) throw yetkiYok(EMIR_ILETISI);
  if (anahtar === DURUM_ANAHTARI) return durumSil(db, kullanici, beklenenSurum);
  if (anahtar === SECIM_ANAHTARI) {
    const e = await yazmayaAc(db, kullanici);
    if (e.secili !== null) {
      if (e.secim === null) return { silindi: false };
      if (!surumUyarMi(e.secim.surum, beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
      await sunucuYazar(db, isaretAnahtari(e.secili.isEmriId), { adimlar: {} }, kullanici.id);
      return { silindi: true };
    }
  }
  const mevcut = await sorgular.surumKilitle(db, anahtar);
  if (mevcut === null) return { silindi: false };
  if (!surumUyarMi(mevcut, beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  return { silindi: await sorgular.kayitSil(db, anahtar) };
}

async function durumSil(db: Db, kullanici: Kullanici, beklenenSurum: number): Promise<SilCevabi> {
  const e = await yazmayaAc(db, kullanici), surum = ekranSurumu(e);
  if (surum === null) return { silindi: false };
  if (!surumUyarMi(surum, beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  // Silme onayları defter olayı olmadan düşürürdü; onaylar önce onay ucundan geri alınır.
  if (onayVarMi(e.durum)) throw yetkiYok(ONAY_UCU_ILETISI);
  if (e.secili !== null) for (const a of [emirAnahtari, programAnahtari]) await sorgular.kayitSil(db, a(e.secili.isEmriId));
  await sorgular.kayitSil(db, DURUM_ANAHTARI);
  return { silindi: true };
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
  const secili = await gorunenIsEmri(db, kullanici, g.isEmriId);
  const istasyonId = secili === null ? null : (await acikIsEmri(db, secili.isEmriId))?.istasyonId ?? null;
  const dusecek = dususIstekleri(g.olaylar);
  if (secili === null || istasyonId === null) return { yazilan: 0, ...await degisimleriDus(db, kullanici, dusecek, new Set(), null) };
  const [yukler, kullanimlar] = [await sorgular.istasyonTakimYukleri(db, [istasyonId]), await sorgular.takimKullanimlari(db, [istasyonId])];
  const satirlar = takimOlayiSatirlari(g.olaylar, yukler, kullanimlar);
  await sorgular.takimOlaylariEkle(
    db,
    satirlar.map((s) => ({ istasyonId, ...s })),
    { uretimEmriId: secili.uretimEmriId, isEmriId: secili.isEmriId, neden: null, kisiId: kullanici.id },
  );
  const degisenler = new Set(satirlar.flatMap((s) => (s.tur === 'degisim' ? [s.cep] : [])));
  return { yazilan: satirlar.length, ...await degisimleriDus(db, kullanici, dusecek, degisenler, { isEmriId: secili.isEmriId, istasyonId }) };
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
  const satirlar = tezgahListesi(liste, talasli, await sorgular.tezgahAyarlari(db));
  return { tezgahlar: satirlar, calisanMakineler: [...(await makinelerdekiIsler(db, satirlar.map((t) => t.makineId))).keys()] };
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
export async function hamAnalizi(db: Db, kullanici: Kullanici): Promise<HamAnaliziCevabi> {
  const bos = (neden: NonNullable<HamAnaliziCevabi['neden']>, model: HamAnaliziCevabi['model'] = null): HamAnaliziCevabi => ({ neden, model, olcu: null });
  const secili = secimOku(await kisininSecimi(db, kullanici));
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
