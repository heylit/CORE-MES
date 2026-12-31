import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { bulunamadi, cakisma, cokBuyuk, dogrulama, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ETKISIZ_ISLEMLER, ISTASYON_YAZMA_ISLEMLERI, type Islem } from '#paylasilan/islemler.ts';
import { ROTA_ISLEMLERI } from '#paylasilan/islemler/rota.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import type {
  BenCevabi, FasonTahminCevabi, MalzemeIhtiyaciCevabi, KayitlarCevabi, ReceteRotaDurumCevabi, SilCevabi, Statu, StatulerCevabi, StatuTanimiCevabi, StatuTanimiKaydetGovdesi, YazCevabi, YazGovdesi,
} from '#paylasilan/sozlesme/recete-rota.ts';
import type { KatalogMalzemeOzeti } from '#paylasilan/sozlesme/malzemeler.ts';
import { planlamaAnahtariMi } from '#paylasilan/sozlesme/recete-rota.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bekleyenHatalilar, bilesenIkameleri, emirAdimlari, emirDilimi, emirlerinMalzemeIhtiyaci, emirlerinMusterileri, emirlerinTasinanGirdisi, emrinPatlatmasi, isEmriDugumleri, isEmriOperasyonKimlikleri, isEmriRotaBaglari, kapanisSonuclari, planlanacakIsEmirleri, uretimEmriOzeti, type UretimEmriOzeti, uretimEmriOzetleri } from '../uretim-emirleri/disari.ts';
import {
  aktifMakineler, istasyonKisileri, istasyonYetkinlikleri, istasyonlar, isMerkezleri, kisiTezgahSinirlari, makineDurumlari, makineYetkinlikleri, operasyonTipleri, planAyarlari,
} from '../istasyonlar/disari.ts';
import { birimMaliyetleri } from '../finans/disari.ts';
import { kisiSecenekleri } from '../kisiler/disari.ts';
import { firmaAra } from '../musteri-tedarikci/disari.ts';
import { emrinSatinAlmaDurumlari, fasonSiparisTarihleri, fasonSuresiTahminleri, malzemeBirimFiyatlari } from '../satin-alma/disari.ts';
import { ADIM_YERI_TURLERI, durumRevizyonlari, patlatmaDugumleri, patlatmaRevizyonu, patlatmaTuketenleri, revizyonKunyeleri, revizyonOperasyonKimlikleri, revizyonlarinOperasyonKimlikleri, yururluktekiRevizyonId, yururluktekiRevizyonIdleri } from '../rota/disari.ts';
import type { AraHalCozumu, DurumRotaRevizyonu, OpNumaralariDizildi } from '../rota/disari.ts';
import type { malzemeAra } from '../malzemeler/disari.ts';
import { aktifMalzemelerSinirli, malzemeOzetleri, olcuBirimleri, yariMamulTipleri } from '../malzemeler/disari.ts';
import { emirlerinZincirdekiMiktari, emrinRezerveleri, ihtiyacaVerilen, islerinDisaridakiMalzemesi, malzemeStokDurumlari, musteriArzlari, sonHareketler, statuluStoklar, statuStoklari, stokMiktarlari, turdekiAktifKonumlar } from '../stok/disari.ts';
import { takvimGunleri, vardiyaTanimlari } from '../vardiya/disari.ts';
import {
  adimCiktisiBul, adimKimligi, araStokHavuzuKur, bagFarklari, emirMalzemeIhtiyaclari, KOPYA_OKUNAMADI, bagiDegisenUrunler, jsondanSatirlar, degerBicimeUyarMi, emirleriCevir, adimAdetleriCevir, hareketleriCevir, isMerkeziCevir, malzemeMaliyetHaritasi, maliyetCevir,
  istasyonCevir, kisiCevir, makineCevir, malzemeCevir, degerCokBuyukMu, nulKarakteriVarMi, operasyonCevir, statuleriTuret, rotadaOlmayanAdiminOncesi, emirAdiminiRotayaCevir, oncekiRotaAdimi, type EmirAdimiRotada, type EmirAdimininBagi, type RevizyonAdimlari, sunucuRevizyonlariyla, planAlanlariniKoru,
  bagliDilimleriAyikla, beslemeKoku, beslemeleriCevir, eskiCiktilariYerlestir, kayitMaliyetiniKoru, kayitMaliyetiniSuz, fasonSiparisiSorulacaklar, fasonSiparisleriniYaz, rotaDilimiCevir, rotadakiYerleriYaz, sayimBelgesiTablodan, sayimKartKimlikleri, sunucuKaynaklariyla, surumUyarMi, tatilTarihleri, vardiyaCevir, type EmirKaydi, type AdimBagiSatiri,
} from './kurallar.ts';
import { DURUM_ANAHTARI } from './disari.ts';
import { statuAdimi, surectekiMalzeme, type Surec } from './surec-kurallar.ts';
import * as sorgular from './sorgular.ts';

// Akış: yetkiyi uç verir; burada biçim ve sürüm denetimi uygulanır.

const ISLEM_YAZ = 'recete-rota.yaz';
const CAKISMA_ILETISI = 'Reçete ve rota kayıtları siz açtıktan sonra başka bir kişi tarafından değiştirildi; sayfayı yenileyin.';
const BUYUK_ILETISI = 'Reçete ve rota kaydı 1 MB sınırını aşıyor ve kaydedilmedi; eski kayıtları silip yeniden deneyin.';
const PLANLAMA_ILETISI = 'Planlama kaydı plan modülündedir; bu uçtan yazılamaz.';

// Planlama çalışması ve sayfa tercihleri plan modülünün tablosundadır (658 b, 662 a); buradan yazılmaz, silinmez. Tablodaki denetim de reddeder.
export function planlamaAnahtariniReddet(anahtar: string): void {
  if (planlamaAnahtariMi(anahtar)) throw dogrulama(PLANLAMA_ILETISI, 'anahtar');
}

// Ana durum kaydı komutla yazılmaz, silinmez (B-2484-2): yeni ekran yazmaz (204 a); eski çerçevenin bütün-belge yazımı taşıma tablolarında
// belgede olmayan bütün bağları siliyordu. Reçete ve rota sahiplerinin komutlarıyla değişir; kayıt yalnız örnek veri yüklemesinde yazılır.
const ANA_KAYIT_ILETISI = 'Reçete ve rota ana kaydı salt okunurdur; reçete ve rota kendi ekranlarından değiştirilir.';
export function anaKaydiReddet(anahtar: string): void {
  if (anahtar === DURUM_ANAHTARI) throw dogrulama(ANA_KAYIT_ILETISI, 'anahtar');
}

export function ben(kullanici: Kullanici): BenCevabi {
  return { kisi: { id: kullanici.id, ad: kullanici.ad }, yazabilir: kullanici.islemler.includes(ISLEM_YAZ) };
}

// Ham kayıt okuması ve yazmanın geri dönen kaydı maliyet görmeyene kalem maliyetsiz döner (2783, 2601 a; kurallar.ts kayitMaliyetiniSuz).
const gorunenKayit = <T extends { bicim: string; deger: unknown }>(k: Kullanici, kayit: T): T => (yetkiliMi(k, MALIYET_OKUMA) ? kayit : kayitMaliyetiniSuz(kayit));

export async function kayitlar(db: Db, kullanici: Kullanici): Promise<KayitlarCevabi> {
  return { kayitlar: (await sorgular.kayitlar(db)).map((k) => gorunenKayit(kullanici, k)) };
}

// Komut ucu: ana kayıt dışındaki anahtarlar.
export async function komutlaYaz(db: Db, kullanici: Kullanici, g: YazGovdesi, gunluk?: Gunluk): Promise<YazCevabi> {
  anaKaydiReddet(g.anahtar);
  // Maliyet görmeyenin gönderdiği maliyet yok sayılır, kayıttaki kalır (kurallar.ts kayitMaliyetiniKoru). Satır kilitlenip okunur:
  // korunan değer yazmanın sürüm denetimindeki kayıttandır.
  const korunmus = yetkiliMi(kullanici, MALIYET_OKUMA)
    ? g
    : kayitMaliyetiniKoru(g, (await sorgular.surumKilitle(db, g.anahtar)) === null ? null : await sorgular.kayitGetir(db, g.anahtar));
  const { kayit } = await yaz(db, kullanici, korunmus, gunluk);
  return { kayit: gorunenKayit(kullanici, kayit) };
}

export async function komutlaSil(db: Db, anahtar: string, beklenenSurum: number): Promise<SilCevabi> {
  anaKaydiReddet(anahtar);
  return sil(db, anahtar, beklenenSurum);
}

export async function yaz(db: Db, kullanici: Kullanici, g: YazGovdesi, gunluk?: Gunluk): Promise<YazCevabi> {
  planlamaAnahtariniReddet(g.anahtar);
  if (!degerBicimeUyarMi(g.bicim, g.deger)) throw dogrulama('Metin biçimli değer dize olmalıdır.', 'deger');
  if (nulKarakteriVarMi(g.deger)) throw dogrulama('Değer boş karakter (U+0000) içeremez.', 'deger');
  if (degerCokBuyukMu(g.deger)) throw cokBuyuk(BUYUK_ILETISI);
  const mevcut = await sorgular.surumKilitle(db, g.anahtar);
  if (!surumUyarMi(mevcut, g.beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  const anaKayit = g.anahtar === DURUM_ANAHTARI && g.bicim === 'json';
  const eskiDeger = anaKayit && mevcut !== null ? (await sorgular.kayitGetir(db, g.anahtar))?.deger : undefined;
  const deger = anaKayit ? bagliDilimleriAyikla(planAlanlariniKoru(g.deger, mevcut === null ? null : eskiDeger)) : g.deger;
  const satir = { anahtar: g.anahtar, bicim: g.bicim, deger, kisiId: kullanici.id };
  const kayit = mevcut === null ? await sorgular.kayitEkle(db, satir) : await sorgular.kayitGuncelle(db, satir);
  // Eşzamanlı ilk yazmada öteki kazandı.
  if (kayit === null) throw cakisma(CAKISMA_ILETISI);
  // Ana durum kaydında statülü adımların statüleri aynı transaction'da eşitlenir (kart #1107).
  if (anaKayit) {
    await sorgular.statuEsitle(db, await yururluktekiRevizyonla(db, statuleriTuret(g.deger)));
    // Geçiş süresince tablolar belgeyle aynı transaction'da eşitlenir (geçiş planı adım 3); okumalar tablolara geçince JSON salt okunur olur.
    const belgeden = jsondanSatirlar(g.deger);
    const revizyonIdleri = [...new Set([...belgeden.adimBaglari, ...belgeden.girenStatuleri].map((x) => x.revizyonId))];
    const satirlar = sunucuRevizyonlariyla(belgeden, revizyonIdleri.length === 0 ? [] : (await revizyonKunyeleri(db, revizyonIdleri)).revizyonlar);
    await sorgular.tasimaTablolariniEsitle(db, satirlar, kullanici.id);
    // Gölge karşılaştırma: sayım tablodan okur; belgede olup tabloya yazılamayan bağ günlüğe düşer. Yalnız bağı belgede değişen ürüne
    // bakılır: değişmeyenin farkı önceki yazmada zaten günlüğe düştü, bütün bağ tablosu her yazmada okunmaz.
    const degisen = bagiDegisenUrunler(eskiDeger === undefined ? null : jsondanSatirlar(eskiDeger), belgeden);
    const bakilan = { ...satirlar, adimBaglari: satirlar.adimBaglari.filter((b) => degisen.has(b.malzemeId)) };
    const fark = bagFarklari(bakilan, degisen.size === 0 ? [] : await sorgular.urunlerinAdimBaglari(db, [...degisen]));
    if (fark.length > 0) gunluk?.uyar(`Reçete ve Rota: ${String(fark.length)} bağ tabloda belgeden farklı; sayım tabloyu okur. ${fark.slice(0, 10).join('; ')}`);
  }
  return { kayit };
}

// Statü tanımı komutları: tablo tek kaynaktır; cevap güncel listedir (ekran listesini onunla değiştirir).
export async function statuTanimiKaydet(db: Db, kullanici: Kullanici, kimlik: string, g: StatuTanimiKaydetGovdesi): Promise<StatuTanimiCevabi> {
  const mevcut = await sorgular.statuTanimiSurumu(db, kimlik);
  if (g.beklenenSurum === null) {
    if (mevcut !== null || !(await sorgular.statuTanimiEkle(db, kimlik, g, kullanici.id))) throw cakisma(`${kimlik} kimlikli statü zaten var; sayfayı yenileyin.`);
  } else {
    if (mevcut === null) throw bulunamadi('Statü bulunamadı; başka bir kişi silmiş olabilir.');
    if (mevcut !== g.beklenenSurum) throw eskiSurum();
    await sorgular.statuTanimiGuncelle(db, kimlik, g, kullanici.id);
  }
  return { statuses: await sorgular.statuTanimlari(db) };
}

export async function statuTanimiSil(db: Db, kimlik: string, beklenenSurum: number): Promise<StatuTanimiCevabi> {
  const mevcut = await sorgular.statuTanimiSurumu(db, kimlik);
  if (mevcut === null) throw bulunamadi('Statü bulunamadı; başka bir kişi silmiş olabilir.');
  if (mevcut !== beklenenSurum) throw eskiSurum();
  await sorgular.statuTanimiSil(db, kimlik);
  return { statuses: await sorgular.statuTanimlari(db) };
}

// 4498 D2: 4309 alt emirlerini kökün patlatmasındaki tüketen adıma bağlar (kurallar beslemeleriCevir); yalnız bağı olan emir okuma yapar.
async function beslemeEkle(db: Db, emirler: EmirKaydi[]): Promise<EmirKaydi[]> {
  const kimlige = new Map(emirler.map((e) => [e.id, e]));
  const kokler = [...new Set(emirler.flatMap((e) => (e.besledigiEmirId == null ? [] : [beslemeKoku(e, kimlige)?.id ?? null]).filter((x): x is number => x !== null)))];
  if (kokler.length === 0) return emirler;
  const kokPatlatmasi = new Map<number, number>();
  for (const id of kokler) {
    const p = await emrinPatlatmasi(db, id);
    if (p !== null) kokPatlatmasi.set(id, p);
  }
  const satirlar = await patlatmaTuketenleri(db, [...kokPatlatmasi.values()]);
  const bag = beslemeleriCevir(emirler, new Map([...kokPatlatmasi].flatMap(([kok, p]) => { const l = satirlar.get(p); return l === undefined ? [] : [[kok, l] as const]; })));
  return emirler.map((e) => { const b = bag.get(e.id); return b === undefined ? e : { ...e, besleme: b }; });
}

// B-2483-11: termini girilmemiş bitmemiş fason adıma Satın Alma'nın tahmini (tek okumada); plan motoru termin yoksa onu, o da yoksa 7 günü alır.
// Adet emrin adedidir (VARSAYIM: adımın kalan adedi değil; tahmin adetle az değişir).
async function fasonTahminiEkle(db: Db, emirler: EmirKaydi[]): Promise<EmirKaydi[]> {
  const sorulacak = emirler.flatMap((e) => (e.kaynakRotaRevizyonId === null ? [] : e.isEmirleri
    .filter((i) => i.durum !== 'tamam' && i.kaynak?.tur === 'fason' && i.terminGun == null)
    .map((i) => ({ e, i, q: { malzemeNo: e.malzemeNo, operasyonTipiId: i.operasyonTipiId, firmaId: i.kaynak!.id, adet: e.adet } }))));
  if (sorulacak.length === 0) return emirler;
  const gunler = await fasonSuresiTahminleri(db, sorulacak.map((x) => x.q));
  const tahmin = new Map(sorulacak.map((x, n) => [x.i, gunler[n] ?? null]));
  return emirler.map((e) => ({ ...e, isEmirleri: e.isEmirleri.map((i) => (tahmin.has(i) ? { ...i, tahminGun: tahmin.get(i)! } : i)) }));
}

// 5528: adımın yeri emrin kendi revizyonundan, okuyanın rota yetkisine bakmadan; kişiye yalnız yer sayısı gider, aynı emir herkeste aynı
// adımı gösterir.
async function yerleriEkle(db: Db, emirler: EmirKaydi[]): Promise<EmirKaydi[]> {
  const rotali = emirler.filter((e) => e.kaynakRotaRevizyonId !== null);
  if (rotali.length === 0) return emirler;
  return rotadakiYerleriYaz(
    emirler, await revizyonlarinOperasyonKimlikleri(db, [...new Set(rotali.map((e) => e.kaynakRotaRevizyonId!))]),
    await isEmriOperasyonKimlikleri(db, rotali.flatMap((e) => e.isEmirleri.flatMap((i) => (i.id === undefined ? [] : [i.id])))),
  );
}

// 3330 a: bitmemiş fason adımın açık siparişindeki firma tarihi (tek okuma; bitmemiş fason adım yoksa sorgu yok).
async function fasonSiparisEkle(db: Db, emirler: EmirKaydi[], noGorunur: boolean): Promise<EmirKaydi[]> {
  const idler = fasonSiparisiSorulacaklar(emirler);
  return idler.length === 0 ? emirler : fasonSiparisleriniYaz(emirler, await fasonSiparisTarihleri(db, idler), noGorunur);
}

export async function fasonTahminleri(
  db: Db, sorgu: readonly { malzemeNo: number; operasyonTipiId: number; firmaId: number; adet: number }[],
): Promise<FasonTahminCevabi> {
  return { gunler: await fasonSuresiTahminleri(db, sorgu) };
}
export async function statuler(db: Db): Promise<StatulerCevabi> {
  return { statuler: await statuListesi(db) };
}
const urunu = (s: { kaynakAdim: string }): number | null => { const m = /^(\d+)-o\d+$/.exec(s.kaynakAdim); return m ? Number(m[1]) : null; };
// Kaynak adım `<ürün no>-o<OP>`: ürünün stok kodu malzemelerden, revizyon harfi rotadan okunur.
export async function statuListesi(db: Db): Promise<Statu[]> {
  const liste = await sorgular.statuler(db);
  const ozet = await malzemeOzetleri(db, liste.map(urunu).filter((x): x is number => x !== null));
  const revizyonIdleri = [...new Set(liste.flatMap((s) => (s.rotaRevizyonuId === null ? [] : [s.rotaRevizyonuId])))];
  const harf = new Map((revizyonIdleri.length === 0 ? [] : (await revizyonKunyeleri(db, revizyonIdleri)).revizyonlar).map((r) => [r.id, r.harf]));
  return liste.map(({ rotaRevizyonuId, ...s }) => {
    const no = urunu(s);
    const urun = no === null ? undefined : ozet.get(no);
    return { ...s, urunKodu: urun?.kod ?? null, urunAd: urun?.ad ?? null, revizyon: rotaRevizyonuId === null ? null : harf.get(rotaRevizyonuId) ?? null };
  });
}
// Çerçevenin yazdığı statüler ürünün yürürlükteki revizyonuna açılır; eski revizyonun statüsü (ve ondaki stok) olduğu gibi kalır.
async function yururluktekiRevizyonla<T extends { kaynakAdim: string }>(db: Db, liste: readonly T[]): Promise<(T & { rotaRevizyonuId: number | null })[]> {
  const rev = await yururluktekiRevizyonIdleri(db, [...new Set(liste.map(urunu).filter((x): x is number => x !== null))]);
  return liste.map((s) => { const no = urunu(s); return { ...s, rotaRevizyonuId: no === null ? null : rev.get(no) ?? null }; });
}

export async function sil(db: Db, anahtar: string, beklenenSurum: number): Promise<SilCevabi> {
  planlamaAnahtariniReddet(anahtar);
  const mevcut = await sorgular.surumKilitle(db, anahtar);
  if (mevcut === null) return { silindi: false };
  if (!surumUyarMi(mevcut, beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  return { silindi: await sorgular.kayitSil(db, anahtar) };
}

// Bağlı durum (kart #1104): sahibi modüllerin `disari.ts` okumaları prototipin `st` biçimine çevrilir (kurallar.ts). Yetkiyi uç verir;
// sahip modüllerin kapsam kuralları burada uygulanmaz (yalnız okuma).
const MALZEME_SAYFA_BOYU = 200;
const MALZEME_AZAMI_SAYFA = 10;
const HAREKET_SAYISI = 100;

export interface MalzemeSiniri { sayfaBoyu: number; azamiSayfa: number }
type MalzemeOzeti = Awaited<ReturnType<typeof malzemeAra>>['satirlar'][number];

async function aktifMalzemeler(db: Db, sinir: MalzemeSiniri): Promise<{ kartlar: MalzemeOzeti[]; kesildi: boolean }> {
  return aktifMalzemelerSinirli(db, sinir.sayfaBoyu * sinir.azamiSayfa);
}

// Her dilim sahibinin kendi okuma ucundaki yetkiyi ister; yetkisi olmayana o dilim null gelir (kart #1104, VARSAYIM: kullanıcı kararı bekliyor).
// Birim maliyetler finanstan gelir ve finans.maliyet-oku ister (kullanıcı kararı 14.10.2026, kart #1187).
// Vardiya takvimi sahibinde yalnız oturum ister (vardiya/uclar.ts), burada da açık. Stok yetkisi yoksa malzemenin stok ve kritik seviyesi null.
const MALZEME_OKUMA: readonly Islem[] = ['sayfa.malzemeler'];
const ISTASYON_OKUMA: readonly Islem[] = ['sayfa.istasyonlar', ...ISTASYON_YAZMA_ISLEMLERI];
const KISI_OKUMA: readonly Islem[] = ['kisiler.oku'];
// Rotanın kendi uçları oturumla açıktır; okuma işlemi olarak rota sayfası ve rota işlemleri sayılır (kart #1184, VARSAYIM).
// Bölünmüş eski anahtar (ETKISIZ_ISLEMLER) okumayı açmaz: ekranda görünmediği için yönetici onu geri alamaz.
const ROTA_OKUMA: readonly Islem[] = ['sayfa.rota', ...ROTA_ISLEMLERI.filter((i) => !ETKISIZ_ISLEMLER.includes(i))];
const MALIYET_OKUMA: readonly Islem[] = ['finans.maliyet-oku'];
const MALIYET_YAZMA: readonly Islem[] = ['finans.maliyet-yaz'];
const STOK_OKUMA: readonly Islem[] = ['sayfa.stok', ...STOK_ISLEMLERI];
const EMIR_OKUMA: readonly Islem[] = ADIMLI_OKUMA_ISLEMLERI;
// Risk D1 (3175): satın alma durumu satın alma okuyabilene ya da açık sipariş okuyabilene (stok/uclar.ts ACIK_SIPARIS_OKUMA) görünür.
const SATIN_ALMA_OKUMA: readonly Islem[] = ['satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.yaz', 'stok.giris', 'plan.planlama-oku'];
// Rota modülünün fason seçicisiyle aynı sınır (rota/servis.ts); süzgeç aramada uygulanır, yalnız aktif fason firmalar gelir.
const FASON_ARAMA_SINIRI = 200;
const yetkiliMi = (k: Kullanici, islemler: readonly Islem[]): boolean => islemler.some((i) => islemVarMi(k, i));

export async function durum(
  db: Db, kullanici: Kullanici, sinir: MalzemeSiniri = { sayfaBoyu: MALZEME_SAYFA_BOYU, azamiSayfa: MALZEME_AZAMI_SAYFA },
): Promise<ReceteRotaDurumCevabi> {
  return (await durumVeEmirler(db, kullanici, sinir)).durum;
}

// Plan modülü bağlı durumu kendi alanlarıyla birleştirir (658 b). Başlamış adımların çevirisi emir kayıtlarını ister; ikinci kez okunmasın
// diye durumla birlikte döner. Emir okuma yetkisi yoksa null.
// emirSecimi verilirse kapalı emirlerin yalnız bir kısmı gelir (plan modülünün planlama kaynağı, 2216-1 a); verilmezse hepsi.
export async function durumVeEmirler(
  db: Db, kullanici: Kullanici, sinir: MalzemeSiniri = { sayfaBoyu: MALZEME_SAYFA_BOYU, azamiSayfa: MALZEME_AZAMI_SAYFA },
  emirSecimi?: { kapaliGun: number; dahil: readonly number[] },
): Promise<{ durum: ReceteRotaDurumCevabi; emirKayitlari: EmirKaydi[] | null }> {
  const malzemeOkur = yetkiliMi(kullanici, MALZEME_OKUMA);
  const istasyonOkur = yetkiliMi(kullanici, ISTASYON_OKUMA);
  const kisiOkur = yetkiliMi(kullanici, KISI_OKUMA);
  const stokOkur = yetkiliMi(kullanici, STOK_OKUMA);
  const rotaOkur = yetkiliMi(kullanici, ROTA_OKUMA);
  const emirOkur = yetkiliMi(kullanici, EMIR_OKUMA);
  const maliyetOkur = yetkiliMi(kullanici, MALIYET_OKUMA);

  const { kartlar, kesildi } = malzemeOkur ? await aktifMalzemeler(db, sinir) : { kartlar: [], kesildi: false };
  const stoklar = malzemeOkur && stokOkur ? await malzemeStokDurumlari(db, kartlar.map((k) => k.id)) : new Map();
  const disarida = malzemeOkur && stokOkur ? await islerinDisaridakiMalzemesi(db, kartlar.map((k) => k.id)) : new Map<number, string>();
  const parcaTipleri = malzemeOkur ? await yariMamulTipleri(db) : new Map<number, string>();
  const birimler = malzemeOkur ? await olcuBirimleri(db) : null;
  const tipler = istasyonOkur ? await operasyonTipleri(db) : [];
  const merkezler = istasyonOkur ? await isMerkezleri(db, { pasiflerDahil: false }) : [];
  const istasyonListesi = istasyonOkur ? await istasyonlar(db, { pasiflerDahil: false }) : [];
  const makineler = istasyonOkur ? await aktifMakineler(db) : [];
  const ayarlar = istasyonOkur ? await planAyarlari(db) : [];
  const durumlar = istasyonOkur ? await makineDurumlari(db) : [];
  const kisiler = kisiOkur ? await kisiSecenekleri(db) : [];
  const kisiIstasyonlari = kisiOkur && istasyonOkur ? await istasyonKisileri(db) : [];
  const yetkinlikler = kisiOkur && istasyonOkur ? await istasyonYetkinlikleri(db) : [];
  const makineYetkinlik = kisiOkur && istasyonOkur ? await makineYetkinlikleri(db) : [];
  const tezgahSinirlari = kisiOkur && istasyonOkur ? await kisiTezgahSinirlari(db) : [];
  const malzemeMaliyetleri = maliyetOkur ? await birimMaliyetleri(db, 'malzeme') : null;
  const maliyet = malzemeMaliyetleri !== null
    ? maliyetCevir(
      malzemeMaliyetHaritasi(malzemeMaliyetleri, await malzemeBirimFiyatlari(db, [...new Set([...malzemeMaliyetleri.keys(), ...kartlar.map((k) => k.id)])])),
      await birimMaliyetleri(db, 'istasyon'), await birimMaliyetleri(db, 'kisi'),
      yetkiliMi(kullanici, MALIYET_YAZMA))
    : null;
  const vardiyalar = await vardiyaTanimlari(db);
  const gunler = await takvimGunleri(db);
  const hareketler = stokOkur ? await sonHareketler(db, HAREKET_SAYISI) : null;
  const statuAnahtari = hareketler === null ? new Map<number, string>() : new Map((await sorgular.statuler(db)).map((x) => [x.id, `step:${x.kaynakAdim}`]));
  const rotaRevizyonlari = rotaOkur ? await rotaRevizyonlariEskiCiktiyla(db) : [];
  const fasonFirmalari = rotaOkur ? await firmaAra(db, { metin: '', sinir: FASON_ARAMA_SINIRI, fason: true }) : null;
  const adimYerleri = rotaOkur ? await turdekiAktifKonumlar(db, ADIM_YERI_TURLERI) : null;
  const emirDilimleri = emirOkur ? await beslemeEkle(db, await fasonSiparisEkle(db, await fasonTahminiEkle(db, await yerleriEkle(db, await emirDilimi(db, emirSecimi))), yetkiliMi(kullanici, SATIN_ALMA_OKUMA))) : null;
  const bitenIdler = (emirDilimleri ?? []).filter((e) => e.durum === 'bitti').map((e) => e.id);
  const kapanislar = await kapanisSonuclari(db, bitenIdler), bekleyenler = await bekleyenHatalilar(db, bitenIdler);
  const adimAdetleri = emirOkur ? adimAdetleriCevir(await planlanacakIsEmirleri(db, { taslakDahil: true, muayeneDahil: true })) : null;

  const ayarHaritasi = new Map(ayarlar.map((a) => [a.istasyonId, a]));
  const makineDurumu = new Map(durumlar.map((d) => [d.makineId, d.durum]));
  const makineSayilari = new Map<number, number>();
  for (const m of makineler) if (m.istasyonId !== null) makineSayilari.set(m.istasyonId, (makineSayilari.get(m.istasyonId) ?? 0) + 1);
  const makineIstasyonu = new Map(makineler.flatMap((m) => (m.istasyonId === null ? [] : [[m.id, m.istasyonId] as const])));
  const rota = rotaDilimiCevir(rotaRevizyonlari, makineIstasyonu);
  const istasyonMerkezi = new Map(istasyonListesi.map((i) => [i.id, i.isMerkeziId]));
  const kisiIstasyonu = new Map(kisiIstasyonlari.map((k) => [k.kisiId, k.istasyonId]));
  const kisiYetkinlikleri = new Map<number, number[]>();
  for (const y of yetkinlikler) kisiYetkinlikleri.set(y.kisiId, [...(kisiYetkinlikleri.get(y.kisiId) ?? []), y.istasyonId]);
  const kisiMakineleri = new Map<number, number[]>();
  for (const y of makineYetkinlik) kisiMakineleri.set(y.kisiId, [...(kisiMakineleri.get(y.kisiId) ?? []), y.makineId]);
  const kisiSiniri = new Map(tezgahSinirlari.map((t) => [t.kisiId, t.enCok]));

  const durum: ReceteRotaDurumCevabi = {
    items: malzemeOkur ? kartlar.map((k) => malzemeCevir(k, stoklar.get(k.id), disarida.get(k.id), parcaTipleri.get(k.id))) : null,
    units: birimler,
    opdefs: istasyonOkur ? tipler.map(operasyonCevir) : null,
    wcs: istasyonOkur ? merkezler.map(isMerkeziCevir) : null,
    stations: istasyonOkur ? istasyonListesi.map((i) => istasyonCevir(i, ayarHaritasi.get(i.id), makineSayilari.get(i.id) ?? 0)) : null,
    machines: istasyonOkur ? makineler.map((m) => makineCevir(m, makineDurumu.get(m.id))) : null,
    people: kisiOkur
      ? kisiler.map((k) => kisiCevir(k, kisiIstasyonu.get(k.id), istasyonMerkezi, kisiYetkinlikleri.get(k.id) ?? [],
        { makineler: kisiMakineleri.get(k.id) ?? [], enCok: kisiSiniri.get(k.id) ?? null }))
      : null,
    routes: rotaOkur ? rota.routes : null,
    routeRevs: rotaOkur ? rota.routeRevs : null,
    fasonFirms: fasonFirmalari === null ? null : fasonFirmalari.map((f) => ({ id: String(f.id), code: f.kod, name: f.ad })),
    adimYerleri: adimYerleri === null ? null : adimYerleri.map((k) => ({ id: String(k.id), code: k.kod, name: k.ad, tur: k.tur })),
    cal: { shifts: vardiyalar.filter((v) => v.aktif).map(vardiyaCevir), holidays: tatilTarihleri(gunler) },
    emirler: emirDilimleri === null ? null : emirleriCevir(emirDilimleri, kapanislar, bekleyenler),
    adimAdetleri,
    maliyet,
    statuses: await sorgular.statuTanimlari(db),
    moves: hareketler === null ? null : hareketleriCevir(hareketler, statuAnahtari),
    malzemeKesildi: kesildi,
  };
  return { durum, emirKayitlari: emirDilimleri };
}

// Depodaki statülü stoğun karşılaştırıldığı emir tarafı (4967 RT-1); bağı kablolama kurar. Statü listesi stok okuyana açıktır, emir miktarı
// yalnız emir okuyana: yetkisi yoksa surec null döner.
export async function statuluKarsilastirmaKaynagi(db: Db, kullanici: Kullanici): Promise<{
  statuler: { id: number; ad: string; adim: { malzemeNo: number; opNo: number } | null }[]; surec: Surec | null;
}> {
  const revizyonlar = await durumRevizyonlari(db, null, true);
  const statuler = (await sorgular.statuler(db)).map((x) => ({ id: x.id, ad: x.ad, adim: statuAdimi(revizyonlar, x.kaynakAdim) }));
  if (!yetkiliMi(kullanici, EMIR_OKUMA)) return { statuler, surec: null };
  const kayitlar = await yerleriEkle(db, await emirDilimi(db));
  const adimAdetleri = adimAdetleriCevir(await planlanacakIsEmirleri(db, { muayeneDahil: true }));
  const tasinanlar = await emirlerinTasinanGirdisi(db, kayitlar.filter((e) => e.durum === 'planli' || e.durum === 'basladi').map((e) => e.id));
  return { statuler, surec: surectekiMalzeme({ kayitlar, tasinanlar, orders: emirleriCevir(kayitlar).orders, revizyonlar, adimAdetleri }) };
}

// Planın satın alma eki ve sunucu çözücüsü aktif malzemeleri durumdaki biçimiyle okur; malzeme okuma yetkisi yoksa null (stok alanları boş).
export async function aktifMalzemeListesi(db: Db, kullanici: Kullanici): Promise<ReceteRotaDurumCevabi['items']> {
  if (!yetkiliMi(kullanici, MALZEME_OKUMA)) return null;
  const { kartlar } = await aktifMalzemeler(db, { sayfaBoyu: MALZEME_SAYFA_BOYU, azamiSayfa: MALZEME_AZAMI_SAYFA });
  return kartlar.map((k) => malzemeCevir(k, undefined));
}

async function ihtiyacHesabi(db: Db, kullanici: Kullanici, emirId?: number) {
  const { durum: d, emirKayitlari } = await durumVeEmirler(db, kullanici);
  const emirler = d.emirler?.orders ?? [];
  if (emirId !== undefined && !emirler.some((o) => o.kayitNo === emirId)) throw bulunamadi('Üretim emri bulunamadı.');
  const kayitlar = emirler.map((o) => o.kayitNo);
  const stokGorunur = yetkiliMi(kullanici, STOK_OKUMA);
  const statuler = stokGorunur ? await sorgular.statuler(db) : [];
  const kartNo = new Map((d.items ?? []).map((i) => [i.code.trim().toLocaleUpperCase('tr-TR'), i.kayitNo]));
  const statuKartlari = [...new Set(statuler.flatMap((x) => { const no = kartNo.get(x.malzemeNo.trim().toLocaleUpperCase('tr-TR')); return no === undefined ? [] : [no]; }))];
  const sarflar = await ihtiyacaVerilen(db, kayitlar);
  // Çıktısı kart olan adım yoksa okunmaz; taşınan girdi yalnız statülü satırlar içindir.
  const kartli = [...(d.routeRevs ?? []).map((r) => r.data.steps), ...Object.values(d.routes ?? {}).map((r) => r.steps)].some((l) => l.some((s) => (s.ciktiId ?? null) !== null));
  const kartUretimi = stokGorunur && kartli && emirKayitlari !== null
    ? surectekiMalzeme({ kayitlar: emirKayitlari, tasinanlar: new Map(), orders: emirler, revizyonlar: await durumRevizyonlari(db, null, true), adimAdetleri: d.adimAdetleri ?? {} }).kartlar : undefined;
  const arzlar = stokGorunur ? (await musteriArzlari(db, (d.items ?? []).map((i) => i.kayitNo))).map((x) => ({ ...x, serbest: Number(x.serbest), disarida: Number(x.disarida) })) : [];
  // Müşterinin malı yalnız tek müşterisi olan işe verilir.
  const musteriler = arzlar.length === 0 ? new Map<number, number>() : new Map([...await emirlerinMusterileri(db, kayitlar)].flatMap(([id, l]) => (l.length === 1 ? [[id, l[0]!] as const] : [])));
  const sonuclar = emirMalzemeIhtiyaclari({
    durum: d,
    kopyalar: await emirlerinMalzemeIhtiyaci(db, kayitlar),
    sarflar,
    araStok: stokGorunur ? araStokHavuzuKur(statuler, await statuluStoklar(db, statuKartlari)) : new Map(),
    ...(kartUretimi === undefined ? {} : { kartUretimi }),
    ...(arzlar.length === 0 ? {} : { musteriArzi: { arzlar, musteriler } }),
  });
  // Çeken adım bittiği için artık istenmeyen kısım (fire payı) alınacaktan düşer, verilen diye yazılmaz.
  const gercek = new Map(sarflar.filter((x) => Number(x.kapanan) > 0).map((x) => [`${String(x.emirId)}:${String(x.malzemeId)}`, Number((Number(x.miktar) - Number(x.kapanan)).toFixed(3))]));
  const verilen = (emir: number, no: number, miktar: number): number => Math.min(miktar, gercek.get(`${String(emir)}:${String(no)}`) ?? miktar);
  return { sonuclar: sonuclar.map((x) => ({ ...x, hammadde: x.hammadde.map((h) => ({ ...h, verilen: verilen(x.emirId, h.malzemeNo, h.verilen) })) })), stokGorunur };
}

// Emir malzeme ihtiyacı (2486-8, 461 b): kural kurallar.ts emirMalzemeIhtiyaclari'ndadır. Emir okuma yetkisi şarttır (durumun emir dilimi);
// stok okuma yetkisi yoksa ara adım stoğu okunmaz, serbest stok durumdaki kuralla gelir. Emir verilip planda değilse boş liste döner.
export async function malzemeIhtiyaci(db: Db, kullanici: Kullanici, emirId?: number): Promise<MalzemeIhtiyaciCevabi> {
  if (!yetkiliMi(kullanici, EMIR_OKUMA)) throw yetkiYok();
  const hesap = await ihtiyacHesabi(db, kullanici, emirId);
  const { stokGorunur } = hesap;
  const sonuclar = hesap.sonuclar.filter((x) => emirId === undefined || x.emirId === emirId);
  const kartlar = await malzemeOzetleri(db, [...new Set(sonuclar.flatMap((x) => [...x.hammadde.map((h) => h.malzemeNo), ...x.yanUrun.map((y) => y.malzemeNo)]))]);
  const kart = (no: number) => { const k = kartlar.get(no); return { malzemeNo: no, kod: k?.kod ?? null, ad: k?.ad ?? null, birim: k?.birim ?? null }; };
  const metin = (n: number): string => String(n);
  // 3175: rezerve ve satın alma yalnız tek emir okunurken gelir (emir ekranı); stok okuması yoksa rezerve, satın alma ya da açık sipariş
  // okuması yoksa satın alma null (Risk D1). Emir verilmezse ikisi de null.
  const satinAlmaGorunur = emirId !== undefined && yetkiliMi(kullanici, SATIN_ALMA_OKUMA);
  const rezerveler = emirId !== undefined && stokGorunur ? await emrinRezerveleri(db, emirId) : null;
  // İşlenmiş hâlde ayrılan zaten verilendedir; rezerve sütunu yalnız ham hâlde ayrılanı yazar.
  const islenmis = new Map(rezerveler === null || emirId === undefined ? [] : (await emirlerinZincirdekiMiktari(db, [emirId])).map((x) => [x.malzemeId, Number(x.miktar)]));
  const emirNo = satinAlmaGorunur ? (await uretimEmriOzeti(db, emirId))?.emirNo ?? null : null;
  const satinAlmalar = satinAlmaGorunur && emirNo !== null ? await emrinSatinAlmaDurumlari(db, emirId, emirNo) : null;
  // Stok okunurken ayrılanı olmayan malzemenin rezervesi bilinen sıfırdır; okunmadıysa null.
  const rezerve = (no: number): string | null => (rezerveler === null ? null : metin(Number(Math.max(0, Number(rezerveler.get(no) ?? '0') - (islenmis.get(no) ?? 0)).toFixed(3))));
  const satinAlma = (no: number) => {
    const d = satinAlmalar?.get(no);
    return d === undefined ? null : { asama: d.asama, no: d.no, talepDurumu: d.talepDurumu, termin: d.termin, ...(d.digerleri ? { digerleri: d.digerleri } : {}) };
  };
  const ikameler = emirId === undefined ? [] : await bilesenIkameleri(db, [emirId]);
  const ikameKartlari = await malzemeOzetleri(db, ikameler.flatMap((k) => [k.anaMalzemeNo, k.alternatifMalzemeNo]));
  const ikame = (no: number) => {
    const k = ikameler.find((x) => x.alternatifMalzemeNo === no);
    const kod = k === undefined ? undefined : ikameKartlari.get(k.alternatifMalzemeNo)?.kod;
    const istenenKod = k === undefined ? undefined : ikameKartlari.get(k.anaMalzemeNo)?.kod;
    return kod === undefined || istenenKod === undefined ? {} : { ikame: { kod, istenenKod } };
  };
  return {
    stokGorunur,
    satinAlmaGorunur,
    emirler: sonuclar.map((x) => {
      const hammadde = x.hammadde.map((h) => ({
        ...kart(h.malzemeNo), brut: metin(h.brut), verilen: metin(h.verilen), stoktan: metin(h.stoktan), disaridan: metin(h.disaridan), alinacak: metin(h.alinacak),
        rezerve: rezerve(h.malzemeNo), satinAlma: satinAlma(h.malzemeNo), ...ikame(h.malzemeNo),
      }));
      return {
        emirId: x.emirId, hammadde, eksikler: hammadde.filter((h) => Number(h.alinacak) > 1e-6),
        yanUrun: x.yanUrun.map((y) => ({ ...kart(y.malzemeNo), miktar: metin(y.miktar) })), uyarilar: x.uyarilar,
      };
    }),
  };
}

// Ekranın rota revizyonları; çıktısı hiç yazılmamış revizyonda eski adım bağının çıktı kartıyla (eskiCiktilariYerlestir).
async function rotaRevizyonlariEskiCiktiyla(db: Db) {
  const revizyonlar = await durumRevizyonlari(db, null, true);
  const yazilmamis = revizyonlar.filter((r) => r.adimlar.length > 1 && !r.adimlar.some((a) => a.ciktiYazili)).map((r) => r.id);
  return eskiCiktilariYerlestir(revizyonlar, await sorgular.revizyonlarinAdimBaglari(db, yazilmamis));
}

// Durumun dilimlerini açan okuma işlemleri; plan modülünün sunucu okuyucusu ve kapasite okuması aynı kapsamı kullanır.
export const KAYNAK_OKUMA = {
  malzeme: MALZEME_OKUMA, istasyon: ISTASYON_OKUMA, kisi: KISI_OKUMA, stok: STOK_OKUMA, rota: ROTA_OKUMA, emir: EMIR_OKUMA, maliyet: MALIYET_OKUMA,
} as const;

// 5442: planlı bütün emirlerin ihtiyacı, malzemeIhtiyaci ile aynı hesaptan. Kişinin görmediği rota ya da stok miktarı değiştirmesin diye tam
// yetkiyle okunur; neyin gösterileceğini çağıran belirler. `hesaplandi` yanlışsa emrin kopyası okunamamıştır, kalemleri eksiktir.
const IHTIYAC_OKUYUCUSU: Kullanici = { id: 0, ad: 'ihtiyaç hesabı', islemler: [...new Set(Object.values(KAYNAK_OKUMA).flat())] };
export interface EmirIhtiyaci {
  emirId: number; hesaplandi: boolean; uyarilar: string[];
  kalemler: { malzemeNo: number; gereken: number; verilen: number; stoktan: number; alinacak: number }[];
}
export async function emirIhtiyaclari(db: Db): Promise<EmirIhtiyaci[]> {
  return (await ihtiyacHesabi(db, IHTIYAC_OKUYUCUSU)).sonuclar.map((x) => ({
    emirId: x.emirId, hesaplandi: !x.uyarilar.includes(KOPYA_OKUNAMADI), uyarilar: x.uyarilar,
    kalemler: x.hammadde.map((h) => ({ malzemeNo: h.malzemeNo, gereken: h.brut, verilen: h.verilen, stoktan: h.stoktan, alinacak: h.alinacak })),
  }));
}

// Sayımın okuduğu belge: kayıtlı durum, ürünün rotası rota modülünün yürürlükteki hâliyle, adımın "çıkan" kalemi ve statü bağı taşıma
// tablosundan (sayimBelgesiTablodan). Revizyon verilirse rota o
// revizyonun hâlidir: eski revizyonla açılmış emir, yeni revizyonda kalkmış adımında da kendi rotasıyla sayılır. Yeni ekran ana kaydı yazmaz:
// kayıt yoksa sayım boş belgeyle yürür (rota ve bağ tablodan okunur); yoksa ara adımın çıktısı statüsüz stoğa düşer (B-2484-1).
// Salt okunur işlemde sonuç işlem boyunca saklanır (3449): Teslim al listesi istasyondaki her adım ve önceki adım için statü ve çıktı sorar;
// bellek olmadan her soru kaydı, rotayı, bağları ve kartları baştan okur. Bellek işlem nesnesine bağlıdır, işlem bitince
// düşer. Yazma işleminde saklanmaz: aynı işlemde rota ya da bağ değişebilir. Yalnız sayimCozumKapsaminda çağrı süresince saklar.
const islemBellekleri = new WeakMap<Db, Promise<Map<string, Promise<unknown>> | null>>();
function saltOkunurBellek(db: Db): Promise<Map<string, Promise<unknown>> | null> {
  let bellek = islemBellekleri.get(db);
  if (bellek === undefined) {
    const yeni = sorgular.saltOkunurMu(db).then((salt) => (salt ? new Map<string, Promise<unknown>>() : null));
    bellek = yeni;
    islemBellekleri.set(db, yeni);
    // Hata saklanmaz: soru iptal olmuş kayıt noktasında sorulduysa geri dönüldükten sonra yeniden sorulur.
    yeni.catch(() => { if (islemBellekleri.get(db) === yeni) islemBellekleri.delete(db); });
  }
  return bellek;
}
// Üretim sayımının stoğa yansıması (yazma işlemi) aynı adımların statüsünü ve çıktısını defalarca sorar. Yansıma rota, bağ, kart ve emir
// tanımı yazmaz; girdiler çağrı süresince saklanır, en dıştaki çağrı bitince ya da hata verince düşer. Statü satırının kimliği saklanmaz:
// satır çağrı içinde açılabilir. Salt okunur işlem kapsam içinde de kendi belleğini kullanır.
const cozumKapsamlari = new WeakMap<Db, { bellek: Map<string, Promise<unknown>>; acik: number }>();
export async function sayimCozumKapsaminda<T>(db: Db, is: () => Promise<T>): Promise<T> {
  const kapsam = cozumKapsamlari.get(db) ?? { bellek: new Map<string, Promise<unknown>>(), acik: 0 };
  cozumKapsamlari.set(db, kapsam);
  kapsam.acik += 1;
  try {
    return await is();
  } finally {
    kapsam.acik -= 1;
    if (kapsam.acik === 0) cozumKapsamlari.delete(db);
  }
}
const islemBellegi = async (db: Db): Promise<Map<string, Promise<unknown>> | null> => await saltOkunurBellek(db) ?? cozumKapsamlari.get(db)?.bellek ?? null;
async function islemdeBirKez<T>(db: Db, anahtar: string, hesapla: () => Promise<T>): Promise<T> {
  const bellek = await islemBellegi(db);
  if (bellek === null) return hesapla();
  const onceki = bellek.get(anahtar) as Promise<T> | undefined;
  if (onceki !== undefined) return onceki;
  const yeni = hesapla();
  bellek.set(anahtar, yeni);
  // Hata saklanmaz: çağıran hatayı kayıt noktasında yutup sürerse aynı soru yeniden okunur.
  yeni.catch(() => { if (bellek.get(anahtar) === yeni) bellek.delete(anahtar); });
  return yeni;
}

function sayimDurumu(db: Db, malzemeNo: number, revizyonId: number | null = null): Promise<unknown> {
  return islemdeBirKez(db, `sayim-durumu:${String(malzemeNo)}:${String(revizyonId)}`, () => sayimDurumuOku(db, malzemeNo, revizyonId));
}
// Aynı işlemde ürünler arasında değişmeyen girdiler.
const durumKaydi = (db: Db) => islemdeBirKez(db, 'durum-kaydi', () => sorgular.kayitGetir(db, DURUM_ANAHTARI));
const sayimOperasyonlari = (db: Db) => islemdeBirKez(db, 'sayim-operasyonlari', async () => (await operasyonTipleri(db)).map((t) => ({ id: String(t.id), name: t.ad })));
// Ürün, revizyon ve kart başına girdiler; sayimCozumunuHazirla hepsini tek seferde doldurur.
const urunRevizyonlariAnahtari = (malzemeNo: number) => `urun-revizyonlari:${String(malzemeNo)}`;
const urunRevizyonlari = (db: Db, malzemeNo: number): Promise<DurumRotaRevizyonu[]> =>
  islemdeBirKez(db, urunRevizyonlariAnahtari(malzemeNo), () => durumRevizyonlari(db, malzemeNo, true));
const revizyonBaglariAnahtari = (revizyonId: number) => `revizyon-baglari:${String(revizyonId)}`;
const revizyonBaglari = (db: Db, revizyonId: number): Promise<AdimBagiSatiri[]> =>
  islemdeBirKez(db, revizyonBaglariAnahtari(revizyonId), () => sorgular.adimBaglari(db, revizyonId));
const kartAnahtari = (malzemeNo: number) => `sayim-karti:${String(malzemeNo)}`;
async function sayimKartlari(db: Db, idler: readonly number[]): Promise<KatalogMalzemeOzeti[]> {
  const bellek = await islemBellegi(db);
  const eksik = [...new Set(idler)].filter((id) => bellek?.has(kartAnahtari(id)) !== true);
  const okunan = eksik.length === 0 ? new Map<number, KatalogMalzemeOzeti>() : await malzemeOzetleri(db, eksik);
  if (bellek === null) return [...okunan.values()];
  for (const id of eksik) bellek.set(kartAnahtari(id), Promise.resolve(okunan.get(id) ?? null));
  const kartlar = await Promise.all([...new Set(idler)].map((id) => bellek.get(kartAnahtari(id)) as Promise<KatalogMalzemeOzeti | null>));
  return kartlar.filter((k) => k !== null);
}
// 3247 a: emrin revizyonu Standart dışı bir rotada olabilir; bütün rotalar okunur, emir yoksa yalnız Standart rota sayılır.
const sayimRevizyonlari = (revizyonlar: DurumRotaRevizyonu[], revizyonId: number | null): DurumRotaRevizyonu[] =>
  (revizyonId !== null && revizyonlar.some((r) => r.id === revizyonId)
    ? revizyonlar.map((r) => (r.id === revizyonId ? { ...r, durum: 'yururlukte' as const, rotaStandart: true }
      : r.durum === 'yururlukte' ? { ...r, durum: 'onayli' as const } : r))
    : revizyonlar.filter((r) => r.rotaStandart));
async function sayimDurumuOku(db: Db, malzemeNo: number, revizyonId: number | null): Promise<unknown> {
  const belge = await sayimBelgesi(db, malzemeNo, revizyonId);
  if (belge === null) return null;
  const kartlar = (await sayimKartlari(db, sayimKartKimlikleri(belge, malzemeNo))).map((o) => { const m = malzemeCevir(o, undefined); return { id: m.id, code: m.code, type: m.type }; });
  return sunucuKaynaklariyla(belge, kartlar, await sayimOperasyonlari(db));
}
async function sayimBelgesi(db: Db, malzemeNo: number, revizyonId: number | null): Promise<unknown> {
  const kayit = await durumKaydi(db);
  if (kayit !== null && kayit.bicim !== 'json') return null;
  const kayitliBelge: unknown = kayit === null ? {} : kayit.deger;
  const revizyonlar = await urunRevizyonlari(db, malzemeNo);
  // Kayıt da rota da yoksa okunacak adım yoktur: sayım her adımda bu çözücüyü çağırır, gerisi okunmaz.
  if (kayit === null && revizyonlar.every((r) => r.adimlar.length === 0)) return null;
  const secilen = sayimRevizyonlari(revizyonlar, revizyonId);
  const rota = rotaDilimiCevir(secilen, new Map());
  // Bağ, rotası okunan revizyonundur: emrin revizyonu, yoksa yürürlükteki. Taslaktaki bağ yürürlüğe alınana kadar sayıma girmez. Yürürlükte
  // revizyonu olmayan ürünün (rota modülüne geçmemiş yerel rota) bağı tabloya yazılamaz; belge olduğu gibi okunur. Rotalı emir her zaman
  // revizyonludur (uretim_emri_rotali), yani üretim sayımı bu yola düşmez.
  const bagRevizyonu = secilen.find((r) => r.durum === 'yururlukte')?.id ?? null;
  return bagRevizyonu === null ? kayitliBelge
    : sayimBelgesiTablodan(kayitliBelge, malzemeNo, rota.routes[String(malzemeNo)], await revizyonBaglari(db, bagRevizyonu));
}

const emirOzetiAnahtari = (uretimEmriId: number) => `emir-ozeti:${String(uretimEmriId)}`;
const emirOzeti = async (db: Db, uretimEmriId: number | null | undefined) =>
  (uretimEmriId === undefined || uretimEmriId === null ? null : islemdeBirKez(db, emirOzetiAnahtari(uretimEmriId), () => uretimEmriOzeti(db, uretimEmriId)));

const emirdekiAdimlarAnahtari = (uretimEmriId: number) => `emirdeki-adimlar:${String(uretimEmriId)}`;
interface EmirdekiAdim { isEmriId: number; opNo: number; operasyonId: number | null; statuRevizyonId: number | null; sira: number }
const emirdekiAdimlar = (db: Db, uretimEmriId: number): Promise<EmirdekiAdim[]> =>
  islemdeBirKez(db, emirdekiAdimlarAnahtari(uretimEmriId), async () => (await emirlerdekiAdimlar(db, [uretimEmriId])).get(uretimEmriId) ?? []);
async function emirlerdekiAdimlar(db: Db, uretimEmriIdleri: readonly number[]): Promise<Map<number, EmirdekiAdim[]>> {
  const sonuc = new Map(uretimEmriIdleri.map((id) => [id, [] as EmirdekiAdim[]]));
  const adimlar = (await emirAdimlari(db, [...uretimEmriIdleri])).filter((a) => sonuc.has(a.uretimEmriId));
  const baglar = await isEmriRotaBaglari(db, adimlar.map((a) => a.isEmriId));
  for (const a of adimlar) sonuc.get(a.uretimEmriId)!.push({ isEmriId: a.isEmriId, opNo: a.opNo, ...(baglar.get(a.isEmriId) ?? { operasyonId: null, statuRevizyonId: null, sira: 0 }) });
  return sonuc;
}

const rotadakiAdimlarAnahtari = (revizyonId: number) => `rotadaki-adimlar:${String(revizyonId)}`;
const rotadakiAdimlar = (db: Db, revizyonId: number): Promise<ReadonlyMap<number, number>> =>
  islemdeBirKez(db, rotadakiAdimlarAnahtari(revizyonId), () => revizyonOperasyonKimlikleri(db, revizyonId));

// Revizyonun statü satırları yalnız sayimCozumunuHazirla ile okunmuşsa bellektedir; yoksa null döner ve satır tek sorulur.
const revizyonStatuleriAnahtari = (revizyonId: number) => `revizyon-statuleri:${String(revizyonId)}`;
async function statuKimligi(db: Db, kaynakAdim: string, revizyonId: number | null): Promise<number | null> {
  const okunan = revizyonId === null ? undefined
    : (await islemBellegi(db))?.get(revizyonStatuleriAnahtari(revizyonId)) as Promise<ReadonlyMap<string, number>> | undefined;
  const id = okunan === undefined ? undefined : (await okunan).get(kaynakAdim);
  // Yazma işleminde satır toplu okumadan sonra açılmış olabilir.
  return id ?? (okunan !== undefined && await saltOkunurBellek(db) !== null ? null : sorgular.statuKimligi(db, kaynakAdim, revizyonId));
}

// Çok emrin adım statüsünü ve çıktısını soracak okuma, emirleri baştan tek seferde okutur: yoksa her emir özetini, adımlarını, rotasını ve
// statüsünü ayrı sorar ve sorgu sayısı emir sayısıyla büyür. İşlem ya da kapsam belleğini doldurur; bellek yoksa bir şey yapmaz.
export async function sayimCozumunuHazirla(db: Db, uretimEmriIdleri: readonly number[]): Promise<void> {
  const bellek = await islemBellegi(db);
  if (bellek === null) return;
  const okunmayan = (idler: readonly number[]): number[] => [...new Set(idler)].filter((id) => !bellek.has(emirOzetiAnahtari(id)));
  const ozetler = new Map<number, UretimEmriOzeti>();
  const adimlar = new Map<number, EmirdekiAdim[]>();
  // Kolun önceki adımı üst emirdedir (emirAdimiRotada): üst emirler de aynı okumaya girer.
  for (let yeni = okunmayan(uretimEmriIdleri); yeni.length > 0;) {
    const okunan = await uretimEmriOzetleri(db, yeni);
    const kendi = await emirlerdekiAdimlar(db, yeni);
    for (const id of yeni) {
      const ozet = okunan.get(id);
      if (ozet !== undefined) ozetler.set(id, ozet);
      adimlar.set(id, kendi.get(id) ?? []);
      bellek.set(emirOzetiAnahtari(id), Promise.resolve(ozet ?? null));
      bellek.set(emirdekiAdimlarAnahtari(id), Promise.resolve(kendi.get(id) ?? []));
    }
    yeni = okunmayan([...okunan.values()].flatMap((e) => (e.ustEmirId === null ? [] : [e.ustEmirId])));
  }
  if (adimlar.size === 0) return;
  // Sayılacak ürün ve revizyonlar: emrin ürünü açıldığı revizyonla, çok katmanlı emrin alt parçaları patlatmada donmuş revizyonla (sayimRevizyonu).
  // Rota yeniden uygulanmış emirde sayılmış adımın hâli önceki revizyondadır.
  const urunler = [...ozetler.values()].flatMap((e) => (e.malzemeNo === null ? [] : [
    { malzemeNo: e.malzemeNo, revizyonId: e.kaynakRotaRevizyonId },
    ...[...new Set((adimlar.get(e.id) ?? []).flatMap((a) => (a.statuRevizyonId === null ? [] : [a.statuRevizyonId])))].map((revizyonId) => ({ malzemeNo: e.malzemeNo!, revizyonId })),
  ]));
  const emirOf = new Map([...adimlar].flatMap(([id, l]) => l.map((a) => [a.isEmriId, id] as const)));
  const altlar = [...(await isEmriDugumleri(db, [...emirOf.keys()])).values()].flatMap((d) => {
    const emirId = emirOf.get(d.isEmriId)!;
    return d.patlatmaId === null || d.dugumMalzemeNo === ozetler.get(emirId)?.malzemeNo ? []
      : [{ emirId, patlatmaId: d.patlatmaId, malzemeNo: d.dugumMalzemeNo }];
  });
  const patlatmalar = await patlatmaDugumleri(db, altlar.map((x) => x.patlatmaId));
  for (const { emirId, patlatmaId, malzemeNo } of altlar) {
    const revizyonId = [...(patlatmalar.get(patlatmaId)?.values() ?? [])].find((x) => x.malzemeId === malzemeNo)?.revizyonId ?? null;
    bellek.set(sayimRevizyonuAnahtari(malzemeNo, emirId), Promise.resolve(revizyonId));
    urunler.push({ malzemeNo, revizyonId });
  }
  await sayimDurumlariniHazirla(db, bellek, urunler);
  const revizyonlar = [...new Set(urunler.map((x) => x.revizyonId))].filter((id): id is number => id !== null && !bellek.has(revizyonStatuleriAnahtari(id)));
  if (revizyonlar.length === 0) return;
  const kimlikler = await revizyonlarinOperasyonKimlikleri(db, revizyonlar);
  const statuler = new Map(revizyonlar.map((id) => [id, new Map<string, number>()]));
  for (const x of await sorgular.revizyonStatuleri(db, revizyonlar)) statuler.get(x.rotaRevizyonuId)!.set(x.kaynakAdim, x.id);
  for (const id of revizyonlar) {
    bellek.set(rotadakiAdimlarAnahtari(id), Promise.resolve(kimlikler.get(id)!));
    bellek.set(revizyonStatuleriAnahtari(id), Promise.resolve(statuler.get(id)!));
  }
}

// Sayım belgesinin ürün, revizyon ve kart girdilerini toplu okur; belgeyi yine sayimDurumu kurar.
async function sayimDurumlariniHazirla(db: Db, bellek: Map<string, Promise<unknown>>, urunler: readonly { malzemeNo: number; revizyonId: number | null }[]): Promise<void> {
  const yeniUrunler = [...new Set(urunler.map((x) => x.malzemeNo))].filter((id) => !bellek.has(urunRevizyonlariAnahtari(id)));
  if (yeniUrunler.length > 0) {
    const okunan = new Map(yeniUrunler.map((id) => [id, [] as DurumRotaRevizyonu[]]));
    for (const r of await durumRevizyonlari(db, yeniUrunler, true)) okunan.get(r.malzemeId)!.push(r);
    for (const [id, l] of okunan) bellek.set(urunRevizyonlariAnahtari(id), Promise.resolve(l));
  }
  const baglar = new Map<number, AdimBagiSatiri[]>();
  for (const x of urunler) {
    const id = sayimRevizyonlari(await urunRevizyonlari(db, x.malzemeNo), x.revizyonId).find((r) => r.durum === 'yururlukte')?.id;
    if (id !== undefined && !bellek.has(revizyonBaglariAnahtari(id))) baglar.set(id, []);
  }
  for (const b of await sorgular.revizyonlarinAdimBaglari(db, [...baglar.keys()])) baglar.get(b.revizyonId)!.push(b);
  for (const [id, l] of baglar) bellek.set(revizyonBaglariAnahtari(id), Promise.resolve(l));
  const kartlar = new Set<number>();
  for (const x of urunler) {
    const belge = await sayimBelgesi(db, x.malzemeNo, x.revizyonId);
    if (belge !== null) for (const id of sayimKartKimlikleri(belge, x.malzemeNo)) kartlar.add(id);
  }
  await sayimKartlari(db, [...kartlar]);
}

// Sayımın rota revizyonu; null ise yürürlükteki okunur. Emir yoksa null. Çok katmanlı emrin alt düğümünde (malzeme emrin ürünü değil) revizyon
// patlatmada donmuş olandır (1558 a, 1481 a): emir açıldıktan sonra alt parçanın yeni revizyonu yürürlüğe girse de açık emir kendi rotasıyla
// sayılır. Patlatmada bulunmayan malzeme yürürlükteki revizyondan okunur. Kökte ve tek katmanlı emirde emrin açıldığı revizyondur.
const sayimRevizyonuAnahtari = (malzemeNo: number, uretimEmriId: number | null | undefined): string => `sayim-revizyonu:${String(malzemeNo)}:${String(uretimEmriId)}`;
function sayimRevizyonu(db: Db, malzemeNo: number, uretimEmriId: number | null | undefined): Promise<number | null> {
  return islemdeBirKez(db, sayimRevizyonuAnahtari(malzemeNo, uretimEmriId), () => sayimRevizyonuOku(db, malzemeNo, uretimEmriId));
}
async function sayimRevizyonuOku(db: Db, malzemeNo: number, uretimEmriId: number | null | undefined): Promise<number | null> {
  const emir = await emirOzeti(db, uretimEmriId);
  if (emir === null) return null;
  const patlatma = emir.malzemeNo === malzemeNo ? null : await emrinPatlatmasi(db, emir.id);
  return patlatma === null ? emir.kaynakRotaRevizyonId : patlatmaRevizyonu(db, patlatma, malzemeNo);
}

// Üretim sayımında stok girişinin statüsü (kart #1289): adımın statüsü, rotanın şimdiki hâlinde statü açıyorsa (son adım değilse, başka
// karta ya da tanımlı statüye bağlı değilse) kimliği döner; yoksa null. Rotadan kalkmış adımın eski statü satırı kullanılmaz. Statü rota
// revizyonuna aittir: emir verilirse adım ve statü emrin açıldığı revizyondandır (alt düğümde patlatmadaki), verilmezse (ya da emir rotasızsa)
// yürürlükteki revizyondan. Satır henüz yoksa yazma işleminde burada açılır (çerçevenin yazımındaki eşitlemeyle aynı); okuma (salt okunur
// işlem) açamaz, 'acilmamis' döner: o statüde henüz stok yoktur, statüsüz (null) sayılmaz.
// Rota taslağında OP numaraları yeniden dizilince (3252 b) revizyonun adım bağları adımlarını izler; bağı kablolama.ts kurar.
export async function opNumaralariDizildiYansit(db: Db, olay: OpNumaralariDizildi): Promise<void> {
  await sorgular.revizyonBaglariniDiz(db, olay.revizyonId, olay.esle);
}

// Adımın hâlinin okunacağı belge ve revizyon: emrin revizyonu, adım başka revizyonda sayıldıysa o. Ürünün belgesi yoksa emrin adımları okunmaz
// (iş listesi emir başına sorar).
async function adimBelgesi(
  db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null | undefined },
): Promise<{ belge: unknown; rotada: EmirAdimiRotada | null; revizyon: number | null } | null> {
  const emrin = await sayimRevizyonu(db, g.malzemeNo, g.uretimEmriId);
  const emrinBelgesi = await sayimDurumu(db, g.malzemeNo, emrin);
  if (emrinBelgesi === null) return null;
  const rotada = await emirAdimiRotada(db, g);
  const revizyon = rotada?.revizyonId ?? emrin;
  const belge = revizyon === emrin ? emrinBelgesi : await sayimDurumu(db, g.malzemeNo, revizyon);
  return belge === null ? null : { belge, rotada, revizyon };
}

export async function adimStatusu(db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null | undefined }): Promise<number | null | 'acilmamis'> {
  const adim = await adimBelgesi(db, g);
  if (adim === null) return null;
  const { belge, rotada, revizyon: emirRevizyonu } = adim;
  const turetilen = statuleriTuret(belge);
  const statulu = (op: number | null): op is number => op !== null && turetilen.some((x) => x.kaynakAdim === adimKimligi(g.malzemeNo, op));
  const emirli = g.uretimEmriId !== undefined && g.uretimEmriId !== null;
  const aday = rotada !== null ? rotada.opNo : statulu(g.opNo) ? g.opNo : emirli ? rotadaOlmayanAdiminOncesi(belge, g.malzemeNo, g.opNo) : null;
  if (!statulu(aday)) return null;
  const kimlik = adimKimligi(g.malzemeNo, aday);
  const revizyon = emirRevizyonu ?? await yururluktekiRevizyonId(db, g.malzemeNo);
  const id = await statuKimligi(db, kimlik, revizyon);
  if (id !== null) return id;
  if (await sorgular.saltOkunurMu(db)) return 'acilmamis';
  await sorgular.statuEsitle(db, turetilen.filter((x) => urunu(x) === g.malzemeNo).map((x) => ({ ...x, rotaRevizyonuId: revizyon })));
  return sorgular.statuKimligi(db, kimlik, revizyon);
}

// 4481: emirli çözümde emrin OP numarası emrin revizyonundaki rota numarasına çevrilir (emirAdiminiRotayaCevir); statü, çıktı kartı, önceki
// adım ve fason bu tek çeviriden geçer. Yalnız kökte ve tek katmanlı emirde: çok katmanlı emrin alt düğümünde stok rotadaki numarayı (kaynak OP)
// verir. Emir yoksa, rotasızsa ya da adım emirde yoksa null: numara olduğu gibi okunur.
// Kolda olmayan adım (kolun parçasının geldiği önceki adım) ve 5103: rotada olmayan adımdan (rework, tekrar) bölünen partinin önceki rota adımı
// üst emirdedir; adım orada aynı numarayla aranır. Üstte de yoksa adım kolun kendi ek adımıdır: parça, kolun ayrıldığı adımdan önceki rota
// adımının hâlindedir.
async function emirAdimiRotada(
  db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null | undefined },
): Promise<EmirAdimiRotada | null> {
  let sonuc: EmirAdimiRotada | null = null;
  let sinir: number | null = null;
  for (let emir = await emirOzeti(db, g.uretimEmriId); emir !== null; emir = await emirOzeti(db, emir.ustEmirId)) {
    if (emir.malzemeNo !== g.malzemeNo) return sonuc;
    const { adimlar, rotalar } = await emirinRotaBaglari(db, emir);
    if (rotalar.size === 0) return sonuc;
    const ayrilma = sinir;
    const bulunan = emirAdiminiRotayaCevir(adimlar, rotalar, g.opNo);
    sonuc = bulunan ?? (sonuc === null || ayrilma === null ? sonuc : oncekiRotaAdimi(adimlar, rotalar, adimlar.filter((a) => a.sira < ayrilma).length));
    if (sonuc !== null && sonuc.opNo !== null) return sonuc;
    sinir = emir.bolunmeSira;
  }
  return sonuc;
}
async function emirinRotaBaglari(db: Db, emir: UretimEmriOzeti): Promise<{ adimlar: (EmirdekiAdim & EmirAdimininBagi)[]; rotalar: RevizyonAdimlari }> {
  const adimlar = (await emirdekiAdimlar(db, emir.id)).map((a) => ({ ...a, revizyonId: a.statuRevizyonId ?? emir.kaynakRotaRevizyonId }));
  const rotalar = new Map<number, { opNo: number; operasyonId: number }[]>();
  for (const id of new Set([...adimlar.map((a) => a.revizyonId), emir.kaynakRotaRevizyonId])) {
    if (id !== null) rotalar.set(id, [...(await rotadakiAdimlar(db, id))].map(([opNo, operasyonId]) => ({ opNo, operasyonId })));
  }
  return { adimlar, rotalar };
}

// 4481: emrin adımının rotadaki numarası (numune planı gibi rota numarasıyla yazan okuyucular için); çeviri sayımla aynıdır. Rotada olmayan
// adımda tur 'onceki'dir. Emirsiz, rotasız ya da emirde olmayan adımda null. Yetki denetlemez.
export const emirAdimininRotaNumarasi = (db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId: number }): Promise<EmirAdimiRotada | null> => emirAdimiRotada(db, g);

// Patlamış rota önizlemesinde ara adımların çıktısı (2610 a): adımStatusu ve adimCiktisi ile aynı belge ve kural, ama yazmaz (GET okur; statü
// satırı yoksa açılmaz, statu null). Çıktı kartlı adımda stok kartın statüsüz stoğudur (kullanılabilir plana sayılandır); statülü adımda
// taşınan malzemenin o statüdeki stoğu. Statünün taşınanı belgede stok koduyla durur; kart kimliği sayımın okuduğu kartlardan bulunur.
export async function adimAraHalleri(
  db: Db, g: { malzemeNo: number; revizyonId: number; opNolari: readonly number[] },
): Promise<Map<number, AraHalCozumu>> {
  const sonuc = new Map<number, AraHalCozumu>();
  const belge = await sayimDurumu(db, g.malzemeNo, g.revizyonId);
  if (belge === null) return sonuc;
  const turetilen = statuleriTuret(belge);
  const kodlar = new Map([...(await malzemeOzetleri(db, sayimKartKimlikleri(belge, g.malzemeNo))).values()].map((o) => [malzemeCevir(o, undefined).code, o.id]));
  const satirlar: { opNo: number; kartId: number | null; statu: { id: number; ad: string } | null; ciktiKarti: boolean }[] = [];
  for (const opNo of g.opNolari) {
    const cikti = adimCiktisiBul(belge, g.malzemeNo, opNo);
    if (cikti !== null) { satirlar.push({ opNo, kartId: cikti, statu: null, ciktiKarti: true }); continue; }
    const kimlik = adimKimligi(g.malzemeNo, opNo);
    const t = turetilen.find((x) => x.kaynakAdim === kimlik);
    if (t === undefined) continue;
    const id = await sorgular.statuKimligi(db, kimlik, g.revizyonId);
    satirlar.push({ opNo, kartId: kodlar.get(t.malzemeNo) ?? null, statu: id === null ? null : { id, ad: t.ad }, ciktiKarti: false });
  }
  const statuStogu = new Map((await statuStoklari(db, satirlar.flatMap((x) => (x.kartId === null || x.statu === null ? [] : [{ malzemeId: x.kartId, statuId: x.statu.id }]))))
    .map((r) => [`${String(r.malzemeId)}:${String(r.statuId)}`, { toplam: r.toplam, planaSayilan: r.planaSayilan }]));
  const kartStogu = await stokMiktarlari(db, satirlar.flatMap((x) => (x.ciktiKarti && x.kartId !== null ? [x.kartId] : [])));
  for (const x of satirlar) {
    const k = x.kartId === null ? undefined : x.ciktiKarti ? kartStogu.get(x.kartId) : undefined;
    const stok = x.kartId === null ? null
      : x.ciktiKarti ? (k === undefined ? null : { toplam: k.toplam, planaSayilan: k.kullanilabilir })
      : x.statu === null ? null : statuStogu.get(`${String(x.kartId)}:${String(x.statu.id)}`) ?? null;
    sonuc.set(x.opNo, { statu: x.statu, kartId: x.kartId, stok });
  }
  return sonuc;
}

// Üretim sayımında adımın çıktı kartı (kart #1289): rotada ara adımın "çıkan" kalemi; yoksa null. Statüyle aynı revizyondan okunur
// (kart #1214): emir verilirse emrin açıldığı revizyonun bağı (alt düğümde patlatmadaki), verilmezse (ya da emir rotasızsa) yürürlükteki;
// ikisi ayrı revizyondan okunursa revizyon sonrası açık emirde çıktı yeni, statü eski rotadan gelir.
export async function adimCiktisi(db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null | undefined }): Promise<number | null> {
  const adim = await adimBelgesi(db, g);
  if (adim === null) return null;
  const { belge, rotada } = adim;
  const opNo = rotada === null ? g.opNo : rotada.tur === 'rota' ? rotada.opNo : null;
  return opNo === null ? null : adimCiktisiBul(belge, g.malzemeNo, opNo);
}
