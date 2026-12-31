import type { Db } from '#cekirdek/db.ts';
import { cakisma, cokBuyuk, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type {
  DegisiklikDefteriCevabi, DurumCevabi, DuzenleyenCevabi, KapasiteCevabi, PlanlamaCalismasiCevabi, PlanlamaSilGovdesi, PlanlamaYazGovdesi, SatinAlmaEkiCevabi,
} from '#paylasilan/sozlesme/planlama.ts';
import { DEFTER_SAYFASI, KAPASITE_GUNU } from '#paylasilan/sozlesme/planlama.ts';
import type { KayitlarCevabi, SilCevabi, YazCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { ekipler, ekiplerinUyeleri, isMerkezleri, istasyonlar, kapasiteKaynaklari, makineDurumlari } from '../istasyonlar/disari.ts';
import { kisiAdlari, kisiGorevleri } from '../kisiler/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import {
  aktifMalzemeListesi, DURUM_ANAHTARI, degerBicimeUyarMi, degerCokBuyukMu, durumVeEmirler, KAYNAK_OKUMA, nulKarakteriVarMi, receteRotaDurumu, surumUyarMi,
} from '../recete-rota/disari.ts';
import {
  malzemeBirimFiyatlari, malzemeGelisTarihleri, onayliTalepGelisleri, ortalamaAlisFiyatlari, tedarikIhtiyaclariniYaz, tedarikTerminleri,
} from '../satin-alma/disari.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { hesapSuresiMs } from './hesap-suresi.ts';
import { kurlar } from '../finans/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { musteriArzlari } from '../stok/disari.ts';
import { ADIM_DURUMU_OKUMA_ISLEMLERI, dagitilmamisTakvimler, emirIsaretleri, emirlerinProjeleri, emirlerinSonDurumu, emirSiparisBaglari, kontrolLotluAdimlar, planAcikEmirleri, rotadanAdimAdetleri } from '../uretim-emirleri/disari.ts';
import { projeKodAdlari } from '../projeler/disari.ts';
import { calismaTakvimleri, isMerkeziKisiPaylari, makinePlanliDuruslari, planDuzenleri } from '../vardiya/disari.ts';
import { bakimAraliklariOku } from './bakim/servis.ts';
import { defterSatirlari } from './degisiklik-defteri-kurallar.ts';
import { ikincilEkiOku } from './girdi/ikincil.ts';
import { takvimEki, takvimVardiyalari, type PlanDuzenleri } from './girdi/duzenler.ts';
import { kaynakDilimiOku } from './girdi/kaynaklar.ts';
import { kapasitedenIzinler, type KaynakDilimiOkumasi } from './girdi/kaynaklar-kurallar.ts';
import { motorMalzemeKalani } from './malzeme-kalani.ts';
import { musteriArziGirdisi } from './mrp.ts';
import { hedefMotorAyari } from './motor-ayari.ts';
import { brutAlanlariniCikar, calismayaMotorAyari, mesaiSaatiniCikar, saklanmayanAlanlariCikar, saklanmayanKayitDegeri, type MotorOlcegi } from './motor-ayari-kurallar.ts';
import { sureOgrenmesi } from './ogrenme.ts';
import { planGirdisi, yeniCalisma, type KaynakOkumasi } from './plan-girdisi.ts';
import {
  acikSiparisSatirlari, adimAdetleriMotora, motorAnahtarlari, type AcikSiparisGelisi, ayarCevir, gelisleriBirlestir, bitisAkisiEkle, calisanAdimlariCevir, durusOkumaSonuYaz, gerekenTarihler, planAni, planGunu,
  kaldirilanKilitler, kilitliRotaFarkliMi, planSaati,
} from './planlama-kurallar.ts';
import { type Gorunum, ayrintiyiSuz, maliyetiGeriKoy, maliyetsizCalisma } from './maliyet-gizleme.ts';
import { satinAlmaCalismasi } from './satin-alma-gorunumu.ts';
import { emirTutari, satirKuru } from './kurallar.ts';
import { dugumAnahtari, emirRotalariniAyir } from './emir-rotasi-kurallar.ts';
import { aqlNumuneleri, calisanAdimlar, canliOzeti, dugumRevizyonlari, gelirAdetleriOku, istekBellegi, okumaBellegiyle, motorNumaralariOku, planFinansmanOrani, planGenelGiderSaatBasi, planlanacakIsler, acikEkAdimlar, TAKVIM_GUN, tutarAdedi, type PlanGenelGideri } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { teklifDenemesi, type DenemeSonucu, type TeklifTaslagi } from './teklif-denemesi.ts';

// Planlama sayfası, çalışma kaydı ve sunucu plan motorunun girdisi (658 b): planı plan modülü yapar, Reçete ve Rota yalnız besler (bağlı
// durum, ana kayıt). Akış: yetkiyi uç verir; burada biçim, sürüm ve planlama kaydının ek yazma denetimi.

// Planlama sayfasının ortak çalışma kaydı (S): plan, senaryolar, kilitler, ağırlıklar. Anahtar Reçete ve Rota kaydının önekini taşır
// (sayfanın yerel deposu); kayıt bu modülün tablosundadır.
export const PLANLAMA_ANAHTARI = `${DURUM_ANAHTARI}:planlama`;

const CAKISMA_ILETISI = 'Planlama kaydı siz açtıktan sonra başka bir kişi tarafından değiştirildi; sayfayı yenileyin.';
const BUYUK_ILETISI = 'Planlama kaydı 1 MB sınırını aşıyor ve kaydedilmedi; eski kayıtları silip yeniden deneyin.';
const PLANLAMA_YETKI_ILETISI = 'Planlama çalışmasını değiştirme yetkiniz yok.';
const KAYIT_YETKI_ILETISI = 'Reçete ve Rota kaydını değiştirme yetkiniz yok.';

// Planlama çalışması (tercih, ağırlık, karar, sayfa içi kilit) yalnız plan.yaz ister (287 a, 925 a); öteki anahtarlar (Reçete ve Rota'nın
// ana kaydı, sayfa tercihleri `:planlama-ui4` ...) recete-rota.yaz ister. Uç ikisinden birini ister; hangisinin gerektiği anahtardan belli olur.
export function planlamaYazmaDenetimi(kullanici: Kullanici, anahtar: string): void {
  if (anahtar === PLANLAMA_ANAHTARI) {
    if (!islemVarMi(kullanici, 'plan.yaz')) throw yetkiYok(PLANLAMA_YETKI_ILETISI);
  } else if (!islemVarMi(kullanici, 'recete-rota.yaz')) throw yetkiYok(KAYIT_YETKI_ILETISI);
}

// Fiyat ve maliyet görünümü (223 a, 2601 a): maliyet okumayana planlama çalışmasının para alanları gitmez, yazarken kayıttakiler geri konur.
// 2897: sipariş geliri ve gelirden türeyen TL ayrıca sipariş fiyatını okuma yetkisini ister (siparisler 180).
const MALIYET_OKUMA = 'finans.maliyet-oku';
const FIYAT_OKUMA = 'siparisler.fiyat-oku';
export const gorunum = (kullanici: Kullanici): Gorunum => {
  const maliyet = islemVarMi(kullanici, MALIYET_OKUMA);
  return { maliyet, gelir: maliyet && islemVarMi(kullanici, FIYAT_OKUMA) };
};
const hepsiniGorur = (g: Gorunum): boolean => g.maliyet && g.gelir;

// Kayıt metin biçimliyse (yerel depo değeri) JSON'u süzülüp yeniden metne çevrilir; okunamayan metin olduğu gibi kalmaz, düşer.
function kayitSuz<T extends { anahtar: string; bicim: string; deger?: unknown }>(k: T, g: Gorunum): T {
  if (k.bicim === 'metin') {
    const d = kayitDegeri(k);
    return { ...k, deger: d === null ? null : JSON.stringify(maliyetsizCalisma(d, g)) };
  }
  return { ...k, deger: maliyetsizCalisma(k.deger, g) };
}

// Maliyet okumayanın yazdığı çalışmaya kayıttaki para alanları geri konur (yazma yalnız json'dur, 2747).
const paraAlanlariniKoru = (deger: unknown, eski: unknown, g: Gorunum): unknown => maliyetiGeriKoy(deger, eski, g);

export async function planlamaKayitlari(db: Db, kullanici: Kullanici): Promise<KayitlarCevabi> {
  const kayitlar = await sorgular.planlamaKayitlari(db);
  const g = gorunum(kullanici);
  return {
    kayitlar: kayitlar.map((k) => {
      if (k.anahtar !== PLANLAMA_ANAHTARI) return k;
      const s = { ...k, deger: saklanmayanKayitDegeri(k.bicim, k.deger) };
      return hepsiniGorur(g) ? s : kayitSuz(s, g);
    }),
  };
}

// Çalışmaya giden her yazma (kayıt, sürüme dönüş) aynı denetimden geçer; yoksa kilit sürüme dönüşle yetkisiz kalkardı.
// Kilitli emrin rotası iki değerde ayrıysa (5557) kilit bugünkü rotadaki operasyonuyla aranır; bugünkü rota ancak o zaman okunur.
export async function kilitKaldirmaDenetimi(db: Db, kullanici: Kullanici, onceki: unknown, yeni: unknown): Promise<void> {
  if (islemVarMi(kullanici, 'plan.kilitle')) return;
  const bugun = kilitliRotaFarkliMi(onceki, yeni) ? (await planlamaCalismasi(db, PLAN_MOTORU_OKUYUCUSU)).calisma : null;
  if (kaldirilanKilitler(onceki, yeni, bugun).length > 0) throw yetkiYok('Kilidi kaldırmak plan kilitleme yetkisi ister.');
}

export async function planlamaYaz(db: Db, kullanici: Kullanici, g: PlanlamaYazGovdesi, gonderim = false): Promise<YazCevabi> {
  planlamaYazmaDenetimi(kullanici, g.anahtar);
  if (!degerBicimeUyarMi(g.bicim, g.deger)) throw dogrulama('Metin biçimli değer dize olmalıdır.', 'deger');
  // 2747: çalışma yalnız json yazılır; metin biçimi süzgeçten (2601 a, 2728 a) geçmeden saklanırdı.
  if (g.anahtar === PLANLAMA_ANAHTARI && g.bicim !== 'json') throw dogrulama('Planlama çalışması yalnız JSON biçiminde yazılır.', 'bicim');
  if (nulKarakteriVarMi(g.deger)) throw dogrulama('Değer boş karakter (U+0000) içeremez.', 'deger');
  if (degerCokBuyukMu(g.deger)) throw cokBuyuk(BUYUK_ILETISI);
  const mevcut = await sorgular.planlamaSurumKilitle(db, g.anahtar);
  if (!surumUyarMi(mevcut, g.beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  // Bitiş tarihi akışını sunucu yazar (455/2 a); eklenen satırlarla değer yeniden boyut denetiminden geçer.
  const calisma = g.anahtar === PLANLAMA_ANAHTARI && g.bicim === 'json';
  const onceki = calisma && mevcut !== null ? (await sorgular.planlamaKaydi(db, g.anahtar))?.deger : null;
  if (calisma && onceki != null) await kilitKaldirmaDenetimi(db, kullanici, onceki, g.deger);
  const gor = gorunum(kullanici);
  const gelen = calisma && !hepsiniGorur(gor) ? paraAlanlariniKoru(g.deger, onceki ?? null, gor) : g.deger;
  const deger = calisma ? bitisAkisiEkle(saklanmayanAlanlariCikar(gelen), onceki, kullanici.ad, Date.now()) : g.deger;
  if (deger !== g.deger && degerCokBuyukMu(deger)) throw cokBuyuk(BUYUK_ILETISI);
  const satir = { anahtar: g.anahtar, bicim: g.bicim, deger, kisiId: kullanici.id };
  const kayit = mevcut === null ? await sorgular.planlamaKaydiEkle(db, satir) : await sorgular.planlamaKaydiGuncelle(db, { ...satir, gonderim });
  // Eşzamanlı ilk yazmada öteki kazandı.
  if (kayit === null) throw cakisma(CAKISMA_ILETISI);
  if (calisma) {
    await sorgular.defterYaz(db, kullanici.id, defterSatirlari(onceki, deger, g.kararlar));
    await gerekenTarihleriBildir(db, deger);
  }
  return { kayit };
}

// 2129-2 b: değişiklik defteri, en yeni önde; kişi adı kisiler modülünden.
// 3947: para olayının ayrıntısı (tutar) okuyan o kümeyi göremiyorsa boş gider (maliyet-gizleme.ts ayrintiyiSuz).
export async function degisiklikDefteri(db: Db, kullanici: Kullanici, once: number | null): Promise<DegisiklikDefteriCevabi> {
  const l = await sorgular.defterOku(db, once, DEFTER_SAYFASI + 1);
  const sayfa = l.slice(0, DEFTER_SAYFASI);
  const adlar = await kisiAdlari(db, [...new Set(sayfa.map((x) => x.kisiId))]);
  const g = gorunum(kullanici);
  return {
    satirlar: sayfa.map(({ kisiId, zaman, ...x }) => ayrintiyiSuz({ ...x, kisi: adlar.get(kisiId) ?? null, zaman: zaman.toISOString() }, g)),
    dahaVar: l.length > DEFTER_SAYFASI,
  };
}

// 2311 S1: "şu an X düzenliyor" şeridi. Yalnız planlama çalışmasının kaydı; içerik dönmez, yalnız son yazan, zaman ve sürüm.
export async function planlamaDuzenleyen(db: Db): Promise<DuzenleyenCevabi> {
  const r = await sorgular.planlamaDuzenleyen(db, PLANLAMA_ANAHTARI);
  if (r === null) return { kisiId: null, kisi: null, zaman: null, surum: null };
  const adlar = await kisiAdlari(db, [r.kisiId]);
  return { kisiId: r.kisiId, kisi: adlar.get(r.kisiId) ?? null, zaman: r.zaman, surum: r.surum };
}

export async function planlamaSil(db: Db, kullanici: Kullanici, g: PlanlamaSilGovdesi): Promise<SilCevabi> {
  planlamaYazmaDenetimi(kullanici, g.anahtar);
  const mevcut = await sorgular.planlamaSurumKilitle(db, g.anahtar);
  if (mevcut === null) return { silindi: false };
  if (!surumUyarMi(mevcut, g.beklenenSurum)) throw cakisma(CAKISMA_ILETISI);
  return { silindi: await sorgular.planlamaKaydiSil(db, g.anahtar) };
}

// 2216-1 a: kaynak her okumada bütün olarak gider; kapalı emirlerden yalnız son KAPALI_EMIR_GUNU günde kapananlar ve kayıtlı planlama
// çalışmasının andıkları gelir (çalışmanın siparişleri kaynaktaki emirlerden kurulur; andığı emir kaynakta kalır). Daha eskileri Üretim
// Emirleri sayfasının sayfalı biten listesindedir.
export const KAPALI_EMIR_GUNU = 30;
async function planinAndigiEmirler(db: Db): Promise<number[]> {
  const c = kayitDegeri(await sorgular.planlamaKaydi(db, PLANLAMA_ANAHTARI)) as { D?: { siparisler?: unknown } } | null;
  const siparisler: unknown[] = Array.isArray(c?.D?.siparisler) ? c.D.siparisler : [];
  // Sipariş kimliği emir kimliğidir; çok katmanlı emrin düğümü "<emir>-Y<n>" biçimindedir, sayfada eklenen acil iş ("SP-") emir değildir.
  return [...new Set(siparisler.flatMap((x) => {
    const m = /^(\d+)(?:-|$)/.exec(String((x as { id?: unknown } | null)?.id ?? ''));
    return m ? [Number(m[1])] : [];
  }))];
}

// Planlama sayfasının ve Reçete ve Rota ekranının okuduğu birleşik durum: Reçete ve Rota'nın bağlı durumu ve planın alanları (canlı plan
// ayarı, canlı özeti, başlamış adımlar). Yetkiyi uç verir; dilimlerin kapsamı Reçete ve Rota'nınkidir.
export function planlamaKaynagi(db: Db, kullanici: Kullanici): Promise<DurumCevabi> {
  return okumaBellegiyle(db, () => istekBellegi(db, `planlamaKaynagi|${String(kullanici.id)}`, () => planlamaKaynagiKur(db, kullanici)));
}
async function planlamaKaynagiKur(db: Db, kullanici: Kullanici): Promise<DurumCevabi> {
  const { durum, emirKayitlari } = await durumVeEmirler(db, kullanici, undefined, { kapaliGun: KAPALI_EMIR_GUNU, dahil: await planinAndigiEmirler(db) });
  return {
    ...durum,
    calisanAdimlar: emirKayitlari === null ? null : calisanAdimlariCevir(await calisanAdimlar(db), emirKayitlari, durum.adimAdetleri ?? {}),
    settings: ayarCevir(await sorgular.ayarOku(db, null)),
    planCanli: await canliOzeti(db),
    siparisBaglari: await siparisBaglari(db, kullanici, emirKayitlari?.map((e) => e.id) ?? null),
    sonDurumlar: await sonDurumlar(db, kullanici, emirKayitlari?.map((e) => e.id) ?? null),
    emirProjeleri: await emirProjeleri(db, emirKayitlari?.map((e) => e.id) ?? null),
    emirIsaretleri: emirKayitlari === null ? null : Object.fromEntries(await emirIsaretleri(db, emirKayitlari.map((e) => e.id))),
  };
}

// 4293-2: Kokpit'te emrin notları kişinin yazdığı son durumla başlar. Not Adım Durumu'yla aynı yetkiyle okunur (Risk s5); emir dilimini
// okuyamayana (emirler null) da gelmez. Yalnız kaynaktaki emirler; temizlenmiş not listede yoktur.
export async function sonDurumlar(db: Db, kullanici: Kullanici, emirIdleri: readonly number[] | null): Promise<DurumCevabi['sonDurumlar']> {
  if (emirIdleri === null || !yetkiliMi(kullanici, ADIM_DURUMU_OKUMA_ISLEMLERI)) return null;
  return Object.fromEntries([...await emirlerinSonDurumu(db, emirIdleri)].map(([id, d]) => [String(id), d]));
}

// 4361: Kokpit plan sırasında emrin projesi (kod, ad). Terminal başlığındaki proje gibi (664) emri okuyan görür; emir dilimini okuyamayana
// (emirler null) gelmez. Projesiz emir listede yoktur.
export async function emirProjeleri(db: Db, emirIdleri: readonly number[] | null): Promise<DurumCevabi['emirProjeleri']> {
  if (emirIdleri === null) return null;
  const bag = await emirlerinProjeleri(db, [...emirIdleri]);
  const adlar = await projeKodAdlari(db, [...new Set(bag.values())]);
  return Object.fromEntries([...bag].flatMap(([id, p]) => { const x = adlar.get(p); return x ? [[String(id), x]] : []; }));
}

// 3297-5 a: Kokpit kartları müşteri siparişine göre toplanır. Bağ yalnız gruplama içindir: motorun okuduğu `ek`e girmez (kişiye göre değişen
// ad plan girdisini değiştirmesin), veri sürümünü artırmaz. Sipariş no, müşteri adı ve kalem sırası yalnız siparişi okuyabilene gelir;
// okuyamayan kişi yalnız hangi emirlerin aynı siparişte olduğunu görür. Siparişe bağlı olmayan emir listede yoktur. Bağ adıma bakmaz (5121):
// kaynaktaki her emirde gelir, kalan adımı yalnız fason olan emir siparişsiz görünmesin.
const SIPARIS_OKUMA: readonly Islem[] = ['siparisler.oku'];
export async function siparisBaglari(db: Db, kullanici: Kullanici, emirIdleri: readonly number[] | null): Promise<DurumCevabi['siparisBaglari']> {
  if (emirIdleri === null || !yetkiliMi(kullanici, KAYNAK_OKUMA.emir)) return null;
  const emirler = new Map((await emirSiparisBaglari(db, emirIdleri)).map((e) => [e.id, e.siparisSatiriId]));
  const satirlar = await siparisSatiriOzetleri(db, [...emirler.values()]);
  const takvimler = await dagitilmamisTakvimler(db, [...emirler.keys()]);
  const okur = yetkiliMi(kullanici, SIPARIS_OKUMA);
  const adlar = okur ? await firmaAdlari(db, [...satirlar.values()].map((x) => x.firmaId)) : new Map<number, string>();
  return Object.fromEntries([...emirler].flatMap(([id, satirId]) => {
    const satir = satirlar.get(satirId);
    if (!satir) return [];
    return [[String(id), {
      siparis: String(satir.siparisId), no: okur ? satir.siparisNo : null, musteri: okur ? adlar.get(satir.firmaId) ?? null : null, kalem: okur ? satir.sira : null,
      miktar: okur ? satir.miktar : null, takvim: takvimler.get(id) ?? null,
    }]];
  }));
}

const ISTASYON_OKUMA = KAYNAK_OKUMA.istasyon;
const KISI_OKUMA = KAYNAK_OKUMA.kisi;
const yetkiliMi = (k: Kullanici, islemler: readonly Islem[]): boolean => islemler.some((i) => islemVarMi(k, i));

// Açık satın alma siparişinin gelişi (525 1 a): satın almayı okuyan ya da depoda mal kabul eden görür (stoktaki açık sipariş satırlarıyla aynı kapsam).
const ACIK_SIPARIS_OKUMA: readonly Islem[] = ['satin-alma.oku', 'satin-alma.yaz', 'stok.giris'];
// 1280 a, 1329: malzeme fiyatı planın maliyet ekranıyla aynı işlemle görünür (değerlendirmenin TL alanları gibi).
const MALZEME_FIYATI_OKUMA: readonly Islem[] = ['finans.maliyet-oku'];
// 1460 a, 1461 a: siparişin tutarı ve gecikme cezası planın gelirine girer; sipariş fiyatını gören görür (planın bedel satırı gibi).
const SIPARIS_FIYATI_OKUMA: readonly Islem[] = ['siparisler.fiyat-oku'];

// Plan kapasitesi (kart #1324): Vardiya'nın iş merkezi, istasyon ve kişi takvimlerinden prototipin kendi vardiya hesabına eklediği farklar
// tek okumada. Kişi ve payı Vardiya'nın tek tanımıdır (`isMerkeziKisiPaylari`, Plan da bunu okur: aktif kişi; istasyon, makine ve ekip
// ataması); takvimi okunamayan (iş merkezine bağlanamayan) kaynak gelmez. W8: işten ayrıldığı günler (VR-29) izinli gibi 0 gider.
export async function kapasite(db: Db, kullanici: Kullanici, simdi = Date.now()): Promise<KapasiteCevabi> {
  const istasyonOkur = yetkiliMi(kullanici, ISTASYON_OKUMA);
  const kisiOkur = yetkiliMi(kullanici, KISI_OKUMA) && istasyonOkur;
  const baslangic = tesisGunu(simdi);
  const bitis = new Date(Date.parse(`${baslangic}T00:00:00Z`) + (KAPASITE_GUNU - 1) * 86_400_000).toISOString().slice(0, 10);
  const merkezler = istasyonOkur ? await isMerkezleri(db, { pasiflerDahil: false }) : [];
  const istasyonListesi = istasyonOkur ? await istasyonlar(db, { pasiflerDahil: false }) : [];
  const paylar = new Map<number, Map<number, number>>();
  for (const [m, kisiler] of kisiOkur ? await isMerkeziKisiPaylari(db) : []) {
    for (const [kisiId, sent] of kisiler) {
      const l = paylar.get(kisiId) ?? new Map<number, number>();
      l.set(m, sent);
      paylar.set(kisiId, l);
    }
  }
  const takvimler = await calismaTakvimleri(db, [
    ...merkezler.map((m) => ({ tur: 'is-merkezi' as const, id: m.id })),
    ...istasyonListesi.map((i) => ({ tur: 'istasyon' as const, id: i.id })),
    ...[...paylar.keys()].map((id) => ({ tur: 'kisi' as const, id })),
  ], { baslangic, bitis });
  const fazlaMesai = (anahtar: string) =>
    (takvimler.get(anahtar)?.gunler ?? []).flatMap((g) => ((g.fazlaMesaiDakika ?? 0) > 0 ? [{ tarih: g.tarih, dakika: g.fazlaMesaiDakika! }] : []));
  const ayni = (a: { tarih: string; dakika: number }[], b: { tarih: string; dakika: number }[]) =>
    a.length === b.length && a.every((x, i) => x.tarih === b[i]!.tarih && x.dakika === b[i]!.dakika);
  return {
    baslangic,
    isMerkezleri: istasyonOkur ? merkezler.map((m) => ({ id: String(m.id), fazlaMesai: fazlaMesai(`is-merkezi:${m.id}`) })) : null,
    istasyonlar: istasyonOkur
      ? istasyonListesi.flatMap((i) => {
        const kendi = fazlaMesai(`istasyon:${i.id}`);
        return i.isMerkeziId === null || ayni(kendi, fazlaMesai(`is-merkezi:${i.isMerkeziId}`)) ? [] : [{ id: String(i.id), fazlaMesai: kendi }];
      })
      : null,
    kisiler: kisiOkur
      ? [...paylar].flatMap(([kisiId, l]) => {
        const t = takvimler.get(`kisi:${kisiId}`) ?? null;
        if (t === null) return [];
        return [{
          id: String(kisiId),
          izinli: t.gunler.filter((g) => g.izinli === true || g.ayrildi === true).map((g) => g.tarih),
          fazlaMesai: fazlaMesai(`kisi:${kisiId}`),
          paylar: [...l].filter(([, sent]) => sent > 0).map(([m, sent]) => ({ wcId: String(m), pay: sent / 10000 })),
        }];
      })
      : null,
  };
}

// Satış teklifi denemesi (Y4). Planın girdisi çerçevenin açılışındaki gibi kurulur: ortak çalışma kaydı, Reçete ve Rota kaydı ve çağıranın
// yetkisiyle kaynak okuması. kaynakOku takvim eki taşımaz; ekleyen çağırandır (planlamaGirdisi, teklifDene: 1769 a).
const PLANLAMA_SURUMU = 2;

// Çok katmanlı açık emirlerin düğüm revizyonları (emirRotalariniAyir); düğümlü emir yoksa okuma yapılmaz.
async function dugumRevizyonHaritasi(db: Db, emirler: NonNullable<DurumCevabi['emirler']>['orders']): Promise<Map<string, number>> {
  const katmanli = emirler.filter((o) => o.dugumler !== undefined && o.status !== 'tamam' && o.status !== 'iptal').map((o) => o.kayitNo);
  if (katmanli.length === 0) return new Map();
  return new Map([...await dugumRevizyonlari(db, katmanli)].flatMap(([id, l]) => [...l].map(([dugum, x]) => [dugumAnahtari(String(id), dugum), x.revizyonId] as const)));
}

export function kaynakOku(db: Db, kullanici: Kullanici): Promise<KaynakOkumasi> {
  return okumaBellegiyle(db, () => kaynakOkuKur(db, kullanici));
}
async function kaynakOkuKur(db: Db, kullanici: Kullanici): Promise<KaynakOkumasi> {
  const d = await planlamaKaynagi(db, kullanici);
  const makineNotu = yetkiliMi(kullanici, ISTASYON_OKUMA)
    ? Object.fromEntries((await makineDurumlari(db)).map((x) => [String(x.makineId), x.aciklama ?? null])) : null;
  let gorev: Record<string, string | null> | null = null;
  if (yetkiliMi(kullanici, KISI_OKUMA) && d.people !== null) {
    const gorevler = await kisiGorevleri(db, d.people.map((k) => Number(k.id)));
    gorev = Object.fromEntries(d.people.map((k) => [k.id, gorevler.get(Number(k.id)) ?? null]));
  }
  // 1952 (1891 A b): insanlı istasyonun tezgâhları kişilerdir; girdi.betik istasyonun kapasite kaynağını bu listeden bilir.
  const insanliIstasyonlar = yetkiliMi(kullanici, ISTASYON_OKUMA) && d.stations !== null
    ? [...await kapasiteKaynaklari(db, d.stations.map((x) => Number(x.id)))].flatMap(([id, k]) => (k === 'insan' ? [String(id)] : []))
    : null;
  // 1952 (1955 a): paralel bölünen insanlı adım önce istasyonun aktif ekibinin üyelerine verilir; istasyon -> üye kişiler.
  let ekipUyeleriEki: Record<string, string[]> | null = null;
  if (yetkiliMi(kullanici, ISTASYON_OKUMA)) {
    ekipUyeleriEki = {};
    const bagli = (await ekipler(db)).filter((e) => e.aktif && e.istasyonId !== null);
    const uyeler = await ekiplerinUyeleri(db, bagli.map((e) => e.id));
    for (const e of bagli) {
      const l = (ekipUyeleriEki[String(e.istasyonId)] ??= []);
      for (const u of uyeler.get(e.id) ?? []) if (!l.includes(String(u.kisiId))) l.push(String(u.kisiId));
    }
  }
  // 13.4: onaylı izin ve atama payı çerçevedeki gibi kapasite okumasından; motor izinli günü devamsızlık sayar
  const sa = await satinAlmaEkiKur(db, kullanici, d.items);
  // 2319 (2311 S10): bayrak (plan.bakim-girdisi) açık ve kişi makineleri okuyabiliyorsa Arkon'un periyodik bakımı girdi.betik'te duruş olur.
  // Kapalıyken null: girdi.betik bakım satırına dokunmaz.
  const bakimlar = yetkiliMi(kullanici, ISTASYON_OKUMA) && (await sistemAyariOku(db, 'plan.bakim-girdisi')) ? await bakimAraliklariOku(db) : null;
  // Vardiya'nın planlı duruşları makineye inmiş hâliyle (tesis, iş merkezi ve istasyon duruşu): girdi.betik'te tezgâhın duruş satırı olur.
  // Makineleri okuyamayan kişide null: duruş satırlarına dokunulmaz. Pencere canlı planın takvimiyle aynıdır (TAKVIM_GUN), planlama ufkuyla
  // değil: takvime sığmayan iş ufkun ötesine yerleşir; oradaki duruş okunmazsa iş duruşun içine konur, canlı plan aynı günü kapalı görür.
  let planliDuruslar: { anahtar: string; m: string; bas: string; bit: string; baslik: string }[] | null = null;
  // Duruşu okunmayan ilk gün (tesis günü): bugün ve pencerenin son günü dahildir, son günün gece vardiyası için bir gün daha okunur (vardiya
  // durusAraliklari). Sayfa bitişi bu günden sonraya düşen emirde duruşların hesaba katılmadığını söyler; sınırı okumanın kendisi verir ki
  // sayfa ayrı bir sabitle ve kendi saatinin günüyle hesaplamasın. Okunmadıysa null.
  let planliDurusSonu: string | null = null;
  if (yetkiliMi(kullanici, ISTASYON_OKUMA)) {
    const bugun = tesisGunu(Date.now());
    const gunSonra = (n: number): string => new Date(Date.parse(`${bugun}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    planliDuruslar = (await makinePlanliDuruslari(db, { baslangic: bugun, bitis: gunSonra(TAKVIM_GUN) }))
      .map((d) => ({ anahtar: `vd:${String(d.durusId)}|${String(d.makineId)}|${d.bas}|${d.bit}`, m: String(d.makineId), bas: d.bas, bit: d.bit, baslik: d.baslik }));
    planliDurusSonu = gunSonra(TAKVIM_GUN + 2);
  }
  // 3199 (A + D): aparat ve özel takım ikincil kaynaktır; tanımı İstasyonlar'da, adımın isteği iş emrinin ekipman listesinde.
  const emirOkur = yetkiliMi(kullanici, KAYNAK_OKUMA.emir);
  // 3615: adım adedi ve ikincil kaynak isteği emrin numarasıyla gelir; motor adımı rotanın numarasıyla tanır, anahtar sınırda çevrilir.
  const acik = emirOkur ? await planlanacakIsler(db, { taslakDahil: true }) : [];
  const motorNo = await motorNumaralariOku(db, acik);
  const esle = motorAnahtarlari(acik, motorNo);
  const ikincil = await ikincilEkiOku(db, { istasyon: yetkiliMi(kullanici, ISTASYON_OKUMA), emir: emirOkur, alet: true },
    acik.map((i) => ({ id: i.id, emirNo: i.emirNo, opNo: motorNo.get(i.id) ?? i.opNo })));
  // 4367: AQL kurallı kalite adımının numunesi; motor süreyi numune başına sayar (girdi.js tmiNumuneler). Anahtar adım adedi gibi
  // emir no|op no, motora rotanın numarasıyla. Emri okuyamayanda null: girdi.betik alana dokunmaz.
  const numuneAdetleri = emirOkur ? Object.fromEntries([...await aqlNumuneleri(db, acik)].flatMap(([id, x]) => {
    const i = acik.find((a) => a.id === id);
    if (i === undefined) return [];
    const a = `${i.emirNo}|${String(i.opNo)}`;
    return [[esle.get(a) ?? a, { n: x.n, N: x.N, siddet: x.siddet, ...x.ayar, kaynak: x.kaynak, basamaklar: x.basamaklar }]];
  })) : null;
  const lotlu = emirOkur ? await kontrolLotluAdimlar(db, acik.map((i) => i.id)) : null;
  const lotluAdimlar = lotlu === null ? null : acik.filter((i) => lotlu.has(i.id)).map((i) => { const a = `${i.emirNo}|${String(i.opNo)}`; return esle.get(a) ?? a; });
  // 4744: emre sonradan eklenen adım (rework, tamir, ek) rotada yoktur; girdi.js onu tezgâhın dolu saati ve ardılının beklemesi yapar. Bağlam okuması
  // pahalı olduğundan yalnız ek adım varsa. Emri ya da makineyi okuyamayanda null: çalışmadaki satırlara dokunulmaz.
  const ekAdimlar = !emirOkur || !yetkiliMi(kullanici, ISTASYON_OKUMA) ? null
    : acik.some((i) => (i.tur ?? 'rota') !== 'rota' || motorNo.get(i.id) === -i.id)
      ? (await acikEkAdimlar(db, kullanici)).map(({ kaynak, yazilir: _, ...e }) => ({ ...e, anahtar: esle.get(e.anahtar) ?? e.anahtar, m: String(kaynak.id), onculler: e.onculler.map((a) => esle.get(a) ?? a), ardillar: e.ardillar.map((a) => esle.get(a) ?? a) }))
      : [];
  const beklenen = (d.emirler?.orders ?? []).filter((e) => e.status !== 'tamam' && e.status !== 'iptal').map((e) => e.kayitNo);
  // Stok okuması yoksa kartın stoğu null'dır, müşterinin payı da okunmaz.
  const musteriMallari = await musteriArzlari(db, (d.items ?? []).flatMap((x) => (x.stock === null ? [] : [x.kayitNo])));
  const { musteriArzi } = await musteriArziGirdisi(db, musteriMallari.map((x) => ({ malzemeId: x.malzemeId, firmaId: x.firmaId, miktar: Number(x.serbest) + Number(x.disarida) })), beklenen);
  const onlarin = (no: number, alan: 'serbest' | 'disarida'): number => musteriMallari.reduce((t, x) => (x.malzemeId === no ? t + Number(x[alan]) : t), 0);
  const malzemeKalan = await motorMalzemeKalani(db, beklenen, musteriArzi);
  // 1329: fiyat alanı birleştirmede hep bulunur (malzemeyi okuyamayanda null): girdi.betik önceki kayıttaki fiyatı taşımaz.
  return {
    // Ekrana giden okuma (planlamaKaynagi) emrin numarasını korur; yalnız motora giden kopya rotanın numarasına çevrilir.
    durum: emirRotalariniAyir({ ...d,
      ...(musteriArzi === undefined ? {} : { items: d.items!.map((x) => (x.stock === null ? x
        : { ...x, stock: x.stock - onlarin(x.kayitNo, 'serbest'), ...(x.disarida === undefined ? {} : { disarida: x.disarida - onlarin(x.kayitNo, 'disarida') }) })) }),
      ...(d.adimAdetleri == null ? {} : { adimAdetleri: adimAdetleriMotora(d.adimAdetleri, esle) }),
      ...(d.calisanAdimlar == null ? {} : { calisanAdimlar: d.calisanAdimlar.map((c) => ({ ...c, anahtar: esle.get(c.anahtar) ?? c.anahtar })) }),
      ...(d.emirler == null ? {} : { emirler: { ...d.emirler, malzemeKalan } }) }, await dugumRevizyonHaritasi(db, d.emirler?.orders ?? [])),
    ek: { takvim: null, makineNotu, kisiGorevi: gorev, insanliIstasyonlar, ekipUyeleri: ekipUyeleriEki, kapasite: await kapasite(db, kullanici), malzemeFiyatlari: null, ...sa, siparisBedelleri: await siparisBedelleri(db, kullanici), siparisBedeliGizli: !yetkiliMi(kullanici, KAYNAK_OKUMA.emir) || !yetkiliMi(kullanici, SIPARIS_FIYATI_OKUMA), bakimlar, planliDuruslar, planliDurusSonu, ikincil, numuneAdetleri, lotluAdimlar, ekAdimlar },
  };
}

// 1460 a, 1461 a: emrin geliri sipariş satırındaki payıdır (birim fiyat × emir adedi), plan gününün kuruyla TL; ceza siparişin günlük oranı
// ve tavanı (yüzde). Anahtar motorun sipariş kimliği (emir kimliği). Plana girecek her emir listededir (kalan adımı yalnız fason olan da, 5143): fiyatı görmeyende ve satırı olmayan
// emirde değerler null'dır, girdi.betik sayfada elle girilmiş değeri taşımaz. Kuru girilmemiş döviz satırda gelir null (bilinmez); ceza oranı
// yine gelir, motor tutarsız cezayı hesaplamaz.
export interface SiparisBedeli { gelir: number | null; cezaOran: number | null; cezaTavan: number | null }
const BEDELSIZ: SiparisBedeli = { gelir: null, cezaOran: null, cezaTavan: null };
async function siparisBedelleri(db: Db, kullanici: Kullanici): Promise<Record<string, SiparisBedeli> | null> {
  if (!yetkiliMi(kullanici, KAYNAK_OKUMA.emir)) return null;
  const emirler = new Map((await planAcikEmirleri(db)).map((e) => [e.id, e]));
  if (!yetkiliMi(kullanici, SIPARIS_FIYATI_OKUMA)) return Object.fromEntries([...emirler.keys()].map((id) => [String(id), BEDELSIZ]));
  const satirlar = await siparisSatiriOzetleri(db, [...emirler.values()].flatMap((e) => (e.siparisSatiriId === null ? [] : [e.siparisSatiriId])));
  const kur = new Map([...await kurlar(db, tesisGunu(Date.now()))].map(([pb, k]) => [pb, Number(k.kur)]));
  // 4370 D2: emrin geliri kalemdeki gelir payıyla (PM-36a, en ilerideki emirden); kalemi aşan emrin fazlası, eksik kapatmayan telafi ve rework gelir taşımaz (5146).
  const gelirler = await gelirAdetleriOku(db, [...satirlar.keys()]);
  const sayi = (x: string | null): number | null => (x == null ? null : Number(x));
  return Object.fromEntries([...emirler].map(([id, e]) => {
    const satir = e.siparisSatiriId === null ? null : satirlar.get(e.siparisSatiriId) ?? null;
    if (satir === null) return [String(id), BEDELSIZ];
    const tutar = sayi(emirTutari(satir, tutarAdedi(gelirler, id, e.adet)));
    const k = satirKuru({ paraBirimi: satir.paraBirimi, kur: kur.get(satir.paraBirimi) ?? null });
    return [String(id), { gelir: tutar === null || k === null ? null : tutar * k, cezaOran: sayi(satir.cezaOraniGun), cezaTavan: sayi(satir.cezaTavaniOrani) }];
  }));
}

// 525 1 a, 533 a: planın satın alma eki. Açık sipariş satın almayı okuyana; tedarik termini planlamada her malzeme satırında görünür
// (yazma ucu satın almanın). Çerçeve bunu kaynak okumasıyla birlikte ayrı uçtan alır; sunucunun birleştirmesi kaynakOku'dan.
export async function satinAlmaEki(db: Db, kullanici: Kullanici): Promise<SatinAlmaEkiCevabi> {
  return satinAlmaEkiKur(db, kullanici, await aktifMalzemeListesi(db, kullanici));
}
// Malzeme listesi kaynak okumasının (planlamaKaynagi) aktif malzeme listesiyle aynıdır (aynı sayfa sınırı); bu yüzden istekte bir kez kurulur.
function satinAlmaEkiKur(db: Db, kullanici: Kullanici, malzemeler: DurumCevabi['items']): Promise<SatinAlmaEkiCevabi> {
  return istekBellegi(db, `satinAlmaEki|${String(kullanici.id)}`, () => satinAlmaEkiOku(db, kullanici, malzemeler));
}
async function satinAlmaEkiOku(db: Db, kullanici: Kullanici, malzemeler: DurumCevabi['items']): Promise<SatinAlmaEkiCevabi> {
  if (malzemeler === null) return { acikSiparisler: null, tedarikTerminleri: null };
  return {
    acikSiparisler: yetkiliMi(kullanici, ACIK_SIPARIS_OKUMA) ? await acikSiparisGelisleri(db, malzemeler) : null,
    tedarikTerminleri: await malzemeTerminleri(db, malzemeler),
    malzemeFiyatlari: yetkiliMi(kullanici, MALZEME_FIYATI_OKUMA) ? await malzemeFiyatlari(db, malzemeler) : null,
  };
}

// 1280 a, 1329, 4675: ham malzemenin fiyatları (girdi.betik plandaki malzemenin birim fiyatına yazar). Finans maliyeti, alışı ve kg fiyatı
// olmayan malzeme listede yoktur. Ortalama bütün teslimlerindir.
type MalzemeFiyati = NonNullable<SatinAlmaEkiCevabi['malzemeFiyatlari']>[number];
const sayi = (x: string | null): number | null => (x === null ? null : Number(x));
async function malzemeFiyatlari(db: Db, malzemeler: NonNullable<DurumCevabi['items']>): Promise<MalzemeFiyati[]> {
  const ham = malzemeler.filter((m) => m.type === 'ham');
  const nolar = ham.map((m) => m.kayitNo);
  const alis = await ortalamaAlisFiyatlari(db, nolar);
  const birim = await malzemeBirimFiyatlari(db, nolar);
  return ham.flatMap((m) => {
    const a = alis.get(m.kayitNo);
    const b = birim.get(m.kayitNo);
    const k = b?.kg ?? undefined;
    // Müşterinin gönderdiği malzemenin bedeli yoktur: kesin 0'dır, bilinmeyen fiyat sayılıp kg fiyatına düşmez.
    const finansFiyati = b?.kaynak === 'finans' ? sayi(b.tryBirimFiyati) : b?.kaynak === 'musteri' ? 0 : null;
    const alisFiyati = sayi(a?.tryBirimFiyat ?? null);
    if (alisFiyati === null && finansFiyati === null && k === undefined) return [];
    return [{
      kod: m.id, finansFiyati, alisFiyati, teslimSayisi: a?.teslimSayisi ?? 0,
      kg: k === undefined ? null : {
        kaliteKodu: k.kaliteKodu, form: k.form, gecerlilik: k.gecerlilik, kgFiyati: Number(k.kgFiyati), paraBirimi: k.paraBirimi,
        tlKgFiyati: sayi(k.tryKgFiyati), tlBirimFiyati: sayi(k.tryBirimFiyati),
      },
    }];
  });
}

// 533 a: plan kaydedilince malzemenin olması gereken tarihi Satın Alma'ya aynı transaction'da gider (tam liste: planın artık istemediğinin tarihi
// boşalır). Katalogda olmayan kod (silinmiş kart, sayfanın yerel malzemesi) bildirilmez: Satın Alma bilinmeyen malzemeyi reddeder.
async function gerekenTarihleriBildir(db: Db, calisma: unknown): Promise<void> {
  const l = gerekenTarihler(calisma).flatMap((x) => (/^\d+$/.test(x.kod) ? [{ malzemeNo: Number(x.kod), gerekenTarih: x.gerekenTarih }] : []));
  const kartlar = await malzemeOzetleri(db, l.map((x) => x.malzemeNo));
  await tedarikIhtiyaclariniYaz(db, l.filter((x) => kartlar.has(x.malzemeNo)));
}

// 533 a: ham malzemenin tedarik termini ve sürümü (girdi.betik plandaki malzemeye yazar). Satırı olmayan malzeme listede yoktur.
async function malzemeTerminleri(db: Db, malzemeler: NonNullable<DurumCevabi['items']>): Promise<{ kod: string; termin: string | null; surum: number; aciklama: string }[]> {
  const ham = malzemeler.filter((m) => m.type === 'ham');
  const t = await tedarikTerminleri(db, ham.map((m) => m.kayitNo));
  return ham.flatMap((m) => { const x = t.get(m.kayitNo); return x ? [{ kod: m.id, termin: x.termin, surum: x.surum, aciklama: x.aciklama }] : []; });
}

// 525 1 a: ham malzemenin açık satın alma siparişleri (girdi.betik bunları plana satın alma satırı olarak yazar). 3256-2: onaylanmış,
// siparişi verilmemiş talep de gelecek malzemedir; numarası talep numarası, sipariş satırlarından sonra gelir.
async function acikSiparisGelisleri(db: Db, malzemeler: NonNullable<DurumCevabi['items']>): Promise<AcikSiparisGelisi[]> {
  const ham = malzemeler.filter((m) => m.type === 'ham');
  const nolar = ham.map((m) => m.kayitNo);
  const siparisler = await malzemeGelisTarihleri(db, nolar);
  return acikSiparisSatirlari(ham, gelisleriBirlestir(siparisler, await onayliTalepGelisleri(db, nolar, tesisGunu(Date.now()))));
}

// Çerçeve kaydı metin olarak da yazabilir (yerel depo değeri); metin biçimli değer JSON olarak okunur.
export const kayitDegeri = (k: { bicim: string; deger?: unknown } | null): unknown => {
  if (k === null || k.deger === undefined) return null;
  if (k.bicim !== 'metin' || typeof k.deger !== 'string') return k.deger;
  try { return JSON.parse(k.deger) as unknown; } catch { return null; }
};

// Planlama çalışmasının kayıtlı hâli (birleştirilmeden); kayıt yoksa null. Veri sağlığı raporu çalışmadaki elle değerleri buradan sayar.
export async function planlamaCalismaKaydi(db: Db): Promise<unknown> {
  return kayitDegeri(await sorgular.planlamaKaydi(db, PLANLAMA_ANAHTARI));
}

// ADR 0018: sunucu plan motoru bir kullanıcı adına değil sunucunun içinde okur (Soru 150 a): aynı girdi her kullanıcıda aynı planı verir.
// Okunan veri kimseye dönmez; çözücü yalnız saat verir. Yazma işlemi taşımaz.
const PLAN_MOTORU_OKUYUCUSU: Kullanici = {
  id: 0, ad: 'plan motoru',
  islemler: [...new Set([...Object.values(KAYNAK_OKUMA).flat(), ...ACIK_SIPARIS_OKUMA, ...SIPARIS_FIYATI_OKUMA])],
};
export interface PlanCozumKaynagi { calisma: unknown; kayit: unknown; kaynak: KaynakOkumasi; kaynakDilimi?: KaynakDilimiOkumasi | null }
// Girdi planlama sayfasınınkiyle aynı yoldan kurulur (takvim eki dahil): iş merkezinin haftalık vardiyası olmadan sunucu başka takvimle çözerdi.
// 1408: planlama sayfası hiç kaydetmemişse (ya da kaydın sürümü eskiyse) çözücü sayfanın ilk açılışında kuracağı boş çalışmayla (657 a)
// bellekte çözer, kayıt yazılmaz: eski motor kalkınca motor yerleşimi, önizleme ve hızlı deneme sayfa kaydı olmadan da çalışır.
export async function planCozumKaynagi(db: Db, simdi: number = Date.now()): Promise<PlanCozumKaynagi> {
  return (await okumaBellegiyle(db, () => planlamaGirdisi(db, PLAN_MOTORU_OKUYUCUSU, simdi), true)).girdi!;
}

// Planlama sayfasının açılışı (288 a). Eski çerçeve çalışmayı, Reçete ve Rota kaydını ve kaynak okumasını tarayıcıda girdi.betik ile
// birleştirirdi; aynı betik burada aynı girdiyle koşar, sayfa birleşmiş çalışmayı okur. Kaynak okuması çağıranın yetkisiyledir (çerçevedeki
// gibi: okuyamadığı dilim kayıttaki gibi kalır). Takvim eki çerçevenin okuduğu vardiya takviminden kurulur (o uç yalnız oturum ister).
export async function planlamaCalismasi(db: Db, kullanici: Kullanici, simdi: number = Date.now()): Promise<PlanlamaCalismasiCevabi> {
  return (await planlamaCalismasiVeGirdisi(db, kullanici, simdi)).cevap;
}

// 3725: sayfanın açılışı çalışmayla birlikte planlama kaynağını ve satın alma ekini de ister. Çalışmanın girdisi ikisini zaten okur;
// ayrı uçlardan istenince aynı okumalar iki kez daha yapılırdı. İkisi ayrı uçlarındaki yetkiyle verilir: kaynağı okuyamayana null
// (ayrı uçta yetki hatası, sayfa o dilimsiz açılır). Aynı okuma transaction'ında oldukları için çalışmayla aynı anı gösterirler.
export const KAYNAK_OKUMA_ISLEMLERI: readonly Islem[] = ['sayfa.recete-rota', 'recete-rota.oku', 'recete-rota.yaz'];
export function planlamaAcilisi(db: Db, kullanici: Kullanici, simdi: number = Date.now()): Promise<PlanlamaCalismasiCevabi> {
  return okumaBellegiyle(db, async () => {
    const cevap = await planlamaCalismasi(db, kullanici, simdi);
    if (!yetkiliMi(kullanici, KAYNAK_OKUMA_ISLEMLERI)) return { ...cevap, kaynak: null, satinAlmaEki: null };
    const kaynak = await planlamaKaynagi(db, kullanici);
    return { ...cevap, kaynak, satinAlmaEki: await satinAlmaEkiKur(db, kullanici, kaynak.items) };
  });
}

// Sahada biten adımların ve bütün adımları biten emirlerin kimliği: motorun girdisinden düşerler, çalışmada dururlar (5527).
function bitenIsler(g: { S: Record<string, unknown>; st: unknown }): ReadonlySet<string> {
  const emirler = (x: unknown) => (x as { D?: { siparisler?: { id: string; iptal?: boolean }[] } }).D?.siparisler ?? [];
  const kalan = new Set(emirler(g.st).map((s) => s.id));
  return new Set([...Object.keys((g.st as { bitti?: Record<string, unknown> }).bitti ?? {}), ...emirler(g.S).filter((s) => s.iptal !== true && !kalan.has(s.id)).map((s) => s.id)]);
}

// 3664: çalışmayı ve değerlendirmenin girdisini tek okumadan verir; girdi okuması Reçete ve Rota, kaynak ve takvim okumalarını içerir
// (yüzlerce ms), Kokpit'te bir hamlenin her adımında yeniden okunması Uygula'dan sonraki beklemenin çoğuydu.
export async function planlamaCalismasiVeGirdisi(db: Db, kullanici: Kullanici, simdi: number = Date.now()): Promise<{ cevap: PlanlamaCalismasiCevabi; okunan: { surum: number | null; girdi: PlanCozumKaynagi | null }; biten: ReadonlySet<string> }> {
  const k = await planlamaGirdisiOkumasi(db, kullanici);
  const okunan = { surum: k.surum, girdi: k.girdi };
  if (k.girdi === null) return { cevap: { calisma: null, surum: k.surum }, okunan, biten: new Set() };
  const g = planGirdisi({ ...k.girdi, bugun: tesisGunu(simdi) }, simdi);
  if (g === null) return { cevap: { calisma: null, surum: k.surum }, okunan, biten: new Set() };
  // Birleşme kayıtta olmayan planTL'yi düşürebilir; sayfanın gördüğü ve geri yazdığı da aynı amacı taşır (yazıp okuma eşit kalır).
  // Motor ayarı, ölçek ve finansman oranı girdi kurulurken aynı istekte okundu; oran gününe bağlıdır, gün başkaysa yeniden okunur.
  const { degerler, olcek, finansman, genelGider } = k.okunan!;
  const gun = tesisGunu(simdi);
  const fin = finansman.gun === gun ? finansman.oran : await planFinansmanOrani(db, gun);
  const gg = genelGider.gun === gun ? genelGider.oran : await planGenelGideri(db, kullanici, gun);
  // 2728 a: brüt (göçten önceki kayıtta kalmış olsa da) sayfaya gitmez.
  const calisma = durusOkumaSonuYaz(mesaiSaatiniCikar(brutAlanlariniCikar(calismayaMotorAyari(g.S, degerler, fin, olcek, undefined, gg))),
    (k.girdi.kaynak.ek as { planliDurusSonu?: unknown } | null)?.planliDurusSonu);
  return {
    cevap: {
      calisma: maliyetsizCalisma(calisma, gorunum(kullanici)) as PlanlamaCalismasiCevabi['calisma'],
      surum: k.surum, kaynakDegisikligi: g.kaynakDegisikligi ?? null,
    },
    okunan, biten: bitenIsler(g),
  };
}

// 657 a: kayıt yoksa sayfa boş çalışmayı kendisi açar ve düzenlenebilir başlar. Çalışma çerçevenin ilk açılışındaki gibi Reçete ve Rota
// kaydından ve çağıranın kaynak okumasından kurulur, kayıt yazma yolundan geçer (plan.yaz denetimi, sürüm, geçmiş). Kayıt varsa (başkası
// arada açtıysa da) dokunulmaz, var olan döner; böylece iki kişi aynı anda açınca ikinci yazma çakışma vermez.
export async function planlamaCalismasiOlustur(db: Db, kullanici: Kullanici, simdi: number = Date.now()): Promise<PlanlamaCalismasiCevabi> {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  if ((await sorgular.planlamaSurumKilitle(db, PLANLAMA_ANAHTARI)) === null) {
    const calisma = yeniCalisma(kayitDegeri(await receteRotaDurumu(db)), await kaynakOku(db, kullanici), tesisGunu(simdi));
    const satir = { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: calisma, kisiId: kullanici.id };
    if ((await sorgular.planlamaKaydiEkle(db, satir)) === null) throw cakisma(CAKISMA_ILETISI);
  }
  return planlamaCalismasi(db, kullanici, simdi);
}

// 542 a, 546 a, 549 a: Satın Alma'nın malzeme ve fason planı sayfaları. Çalışma planlama sayfasıyla aynı girdiyle birleşir; kaynak sunucunun
// iç okuyucusuyla okunur (çağıranın yetkisiyle okunsa satın almanın göremediği dilim düşer, hesap planlamadan ayrılırdı) ve giden çalışma
// beyaz listeyle daraltılır (satin-alma-gorunumu.ts). Biten iş canlı emir durumundandır, okunamazsa Reçete ve Rota kaydındaki kopyası.
export async function satinAlmaPlanCalismasi(db: Db, simdi: number = Date.now()): Promise<PlanlamaCalismasiCevabi> {
  const k = await planlamaGirdisi(db, PLAN_MOTORU_OKUYUCUSU);
  if (k.girdi === null) return { calisma: null, surum: k.surum };
  const g = planGirdisi({ ...k.girdi, bugun: tesisGunu(simdi) }, simdi);
  if (g === null) return { calisma: null, surum: k.surum };
  const emirler = (k.girdi.kaynak.durum as { emirler?: unknown } | null)?.emirler ?? k.girdi.kayit;
  return { calisma: satinAlmaCalismasi(g.S, emirler, k.girdi.kayit), surum: k.surum };
}

// Planlama sayfasının birleştirilecek girdisi: çalışma kaydı, Reçete ve Rota kaydı ve çağıranın yetkisiyle kaynak okuması (takvim eki
// dahil). Değerlendirme ucu (Soru 357 a) aynı girdiyle hesaplar. Çalışma yoksa (ya da kaydın biçimi eskiyse) girdi null; sürüm kaydınındır.
// Plan amacı kayıttan değil güncel motor ayarından gelir (kart 811, 771 a): sayfa, değerlendirme ve sunucu motoru aynı amaçla hesaplar.
// bosCalismaAni verilirse kayıt yokken girdi null olmaz: çalışma o günün boş çalışmasıdır (yalnız bellekte).
export async function planlamaGirdisi(db: Db, kullanici: Kullanici, bosCalismaAni?: number): Promise<{ surum: number | null; girdi: PlanCozumKaynagi | null }> {
  const { surum, girdi } = await planlamaGirdisiOkumasi(db, kullanici, bosCalismaAni);
  return { surum, girdi };
}

interface GirdiOkumasi {
  degerler: Awaited<ReturnType<typeof hedefMotorAyari>>['degerler'];
  olcek: MotorOlcegi;
  finansman: { gun: string; oran: Awaited<ReturnType<typeof planFinansmanOrani>> };
  genelGider: { gun: string; oran: PlanGenelGideri };
}
// 2601 a: genel gider finans rakamıdır; finans.maliyet-oku olmayan okuyucu için okunmaz (istasyon maliyeti gibi, kaynaklar.ts).
// Güvenlik K1: okuyamayana kayıttaki değer de gitmez; genelGider null, ekran "gizli" gösterir.
const GENEL_GIDER_OKUMA = 'finans.maliyet-oku';
const OKUNAMAYAN_GENEL_GIDER: PlanGenelGideri = { saatBasi: null, gizli: true };
const planGenelGideri = async (db: Db, kullanici: Kullanici, gun: string): Promise<PlanGenelGideri> =>
  (islemVarMi(kullanici, GENEL_GIDER_OKUMA) ? planGenelGiderSaatBasi(db, gun) : OKUNAMAYAN_GENEL_GIDER);
async function planlamaGirdisiOkumasi(db: Db, kullanici: Kullanici, bosCalismaAni?: number): Promise<{ surum: number | null; girdi: PlanCozumKaynagi | null; okunan?: GirdiOkumasi }> {
  const satir = await sorgular.planlamaKaydi(db, PLANLAMA_ANAHTARI);
  const kayitli = kayitDegeri(satir) as { surum?: unknown; D?: unknown } | null;
  const surum = satir?.surum ?? null;
  const gecerli = kayitli !== null && kayitli.surum === PLANLAMA_SURUMU && !!kayitli.D;
  if (!gecerli && bosCalismaAni === undefined) return { surum, girdi: null };
  const kayit = kayitDegeri(await receteRotaDurumu(db));
  const duzenler = await planDuzenleri(db);
  const kaynak = takvimliKaynak(await kaynakOku(db, kullanici), duzenler);
  const calisma = gecerli ? kayitli : yeniCalisma(kayit, kaynak, tesisGunu(bosCalismaAni!));
  const { degerler } = await hedefMotorAyari(db, null);
  const finGunu = tesisGunu(bosCalismaAni ?? Date.now());
  const fin = await planFinansmanOrani(db, finGunu);
  const gg = await planGenelGideri(db, kullanici, finGunu);
  // 1714: öğrenme kapalıyken okunmaz; değer hep açıkça verilir ki kayıtta kalmış eski değer kullanılmasın.
  const ogren = degerler.ogrenme === 'acik' ? await sureOgrenmesi(db) : null;
  const kaynakDilimi = await tipliKaynakOkumasi(db, kullanici, kaynak, duzenler);
  const olcek = await motorOlcegi(db);
  return {
    surum,
    girdi: { calisma: calismayaMotorAyari(calisma, degerler, fin, olcek, ogren, gg), kayit, kaynak, kaynakDilimi },
    okunan: { degerler, olcek, finansman: { gun: finGunu, oran: fin }, genelGider: { gun: finGunu, oran: gg } },
  };
}

// 1720 kaynak: bayrak (plan.tipli-girdi) açıksa kaynak alanlarını tipli dilim kurar (girdi/birlestirme.ts); kapalıyken okunmaz (null).
// İzinli günler aynı kapasite okumasındandır.
async function tipliKaynakOkumasi(db: Db, kullanici: Kullanici, kaynak: KaynakOkumasi, duzenler: PlanDuzenleri): Promise<KaynakDilimiOkumasi | null> {
  if (!(await sistemAyariOku(db, 'plan.tipli-girdi'))) return null;
  return kaynakDilimiOku(db, kullanici, kapasitedenIzinler((kaynak.ek as { kapasite?: Parameters<typeof kapasitedenIzinler>[0] }).kapasite), duzenler);
}

// 1477 a: motorun ufku ve dilimi (sistem ayarı); sayfa, değerlendirme ve sunucu motoru aynı ölçekle hesaplar.
async function motorOlcegi(db: Db): Promise<MotorOlcegi> {
  return { ufukGun: (await sistemAyariOku(db, 'plan.motor-ufuk-gun')) ?? 120, dilimDk: Number(await sistemAyariOku(db, 'plan.motor-dilim-dk')) };
}

// Kaynak okumasına takvim: vardiya saatleri, haftalar, kişi vardiyaları ve dönemler aynı düzen okumasındandır (4931).
function takvimliKaynak(kaynak: KaynakOkumasi, duzenler: PlanDuzenleri): KaynakOkumasi {
  const durum = kaynak.durum as { cal: object };
  return {
    durum: { ...durum, cal: { ...durum.cal, shifts: takvimVardiyalari(duzenler.bugunku) } },
    ek: { ...(kaynak.ek as Record<string, unknown>), takvim: takvimEki(duzenler) },
  };
}

export interface TeklifKalemiGirdisi { malzemeNo: number; adet: number }
// Satış taslağı siparişlerin kaydıdır; kilitli yeri adım başına makine ve başlangıç anı. Süresi dolan taslak verilmez ya da süzülür.
export interface SatisTaslagiGirdisi {
  id: string;
  gecerlilik: string;
  kalemler: Array<TeklifKalemiGirdisi & { termin: string; yerlesim: Record<string, { makineId: string; baslangic: string }> }>;
}
export interface TeklifDenemeGirdisi {
  kalemler: TeklifKalemiGirdisi[];
  gecerlilik: string;
  istenenTermin: string | null;
  // 3301: 'arkaya' plan dondurulur, istenen termin yalnız yetişme ölçüsü; 'geriye' terminden geriye yeniden dağıtılır. Verilmezse
  // istenen terminden çıkar (boş: arkaya, dolu: geriye). 3326: 'baslat' arkaya gibidir, kalem başlangıç gününden önce başlamaz.
  yerlesim?: 'arkaya' | 'geriye' | 'baslat';
  baslangic?: string | null;
  taslakId: string | null;
  taslaklar: SatisTaslagiGirdisi[];
  // Plan termini için bitişe eklenen gün; verilmezse canlı plan ayarının tamponu (plan modülü).
  tamponGun?: number;
}
export interface TeklifIslemi { adim: string; makineId: string; fason: boolean; baslangic: string; bitis: string; ayarSaat: number; islemeSaat: number; tl: number | null }
export interface TeklifKalemiSonucu {
  malzemeNo: number;
  adet: number;
  tamam: boolean;
  bitis: string | null;
  planTermini: string | null;
  ulasir: boolean | null;
  malzeme: Array<{ kod: string; birim: string; miktar: number; kaynak: string; gelis: string | null }>;
  satinalma: Array<{ kod: string; birim: string; miktar: number; gelis: string; tedarikGun: number | null }>;
  islemler: TeklifIslemi[];
  malzemeTl: number | null;
  eksik: string[];
  // 3355 a: firması belirlenmemiş fason adımın notu; varsa termin tahminidir.
  fasonNotu: string[];
  // satış taslağı olarak kaydedilirse kilitlenecek yer: adım -> makine ve başlangıç
  yerlesim: Record<string, { makineId: string; baslangic: string }>;
}
export interface TeklifDenemeSonucu {
  kalemler: TeklifKalemiSonucu[];
  kayan: Array<{ siparis: string; emirNo: string | null; once: string; sonra: string; termin: string | null }>;
  taslakYerlesimi: Array<{ taslakId: string; kalem: number; adim: string; makineId: string; baslangic: string }>;
  // Plan şeridi: pencere planın şimdisinden max(termin, geçerlilik) + 2 günün sonuna; termin istenen termin, yoksa kalemlerin en geç plan
  // termini. Pencere kurulamazsa null.
  plan: TeklifPlani | null;
}
export interface TeklifPlani {
  baslangic: string;
  bitis: string;
  kapaliGunler: string[];
  hatlar: Array<{ makineId: string; ad: string; fason: boolean }>;
  bloklar: Array<{
    makineId: string;
    tur: 'siparis' | 'satis-taslagi' | 'teklif';
    is: string;
    emirNo: string | null;
    kalem: number | null;
    adim: string;
    baslangic: string;
    bitis: string;
    gecikir: boolean;
  }>;
}

const fasonMu = (m: string): boolean => m.startsWith('@');

// 1527: teklif kaleminin adım adetleri, motorun ürün rotasıyla aynı sırada (seq): rota motora kaynak okumasından (yoksa kayıttan) gelir.
// Dal adımı bir mamul için çarpan kadar parça işler (1257 a); adet gerçek emirdeki gibi uretim-emirleri'nin kuralından, plan çarpanı
// kendisi uygulamaz. Rotası okunamayan ürünün kalemi alansız gider (motor her adımı kalem adedi sayar).
type RotaAdimKaydi = { seq: number; opNo: number; adetCarpani?: number | null };
type RotaKayitlari = Record<string, { steps?: RotaAdimKaydi[] } | undefined> | null | undefined;
export function teklifAdimAdetleri(kaynak: KaynakOkumasi | null, kayit: unknown): (urun: string, adet: number) => { adimAdetleri?: number[] } {
  const rotalar = (x: unknown): RotaKayitlari => (typeof x === 'object' && x !== null ? (x as { routes?: RotaKayitlari }).routes : null);
  const kaynakta = rotalar(kaynak?.durum), kayitta = rotalar(kayit);
  return (urun, adet) => {
    const adimlar = (kaynakta?.[urun] ?? kayitta?.[urun])?.steps;
    if (!adimlar?.length) return {};
    const sirali = [...adimlar].sort((a, b) => a.seq - b.seq);
    const n = rotadanAdimAdetleri(adet, sirali);
    return { adimAdetleri: sirali.map((a) => n.get(a.opNo) ?? adet) };
  };
}

// Çalışma yoksa null (planlama sayfası hiç açılıp kaydedilmemiş). Süre sınırı aşılırsa hata.
export async function teklifDene(
  db: Db, kullanici: Kullanici, g: TeklifDenemeGirdisi, simdi: number = Date.now(), deneme: typeof teklifDenemesi = teklifDenemesi,
): Promise<TeklifDenemeSonucu | null> {
  const calisma = kayitDegeri(await sorgular.planlamaKaydi(db, PLANLAMA_ANAHTARI)) as { surum?: unknown; D?: { meta?: { baslangic?: unknown } } } | null;
  if (calisma === null || calisma.surum !== PLANLAMA_SURUMU || !calisma.D) return null;
  const kayit = kayitDegeri(await receteRotaDurumu(db)) as { orders?: Array<{ id: string; no?: string }> } | null;
  // 1769 a: teklif planlama sayfasıyla aynı takvimi görür (Vardiya'nın iş merkezi haftası ve kişi vardiyası). Ek yokken çalışma günleri
  // Reçete ve Rota kaydındaki kopyadan, o da yoksa boş kurulurdu.
  const duzenler = await planDuzenleri(db);
  const kaynak = takvimliKaynak(await kaynakOku(db, kullanici), duzenler);
  const bugun = tesisGunu(simdi);
  const baslangic = typeof calisma.D.meta?.baslangic === 'string' ? calisma.D.meta.baslangic : bugun;
  const saat = (an: string): number => planSaati(baslangic, an);
  const adimlar = teklifAdimAdetleri(kaynak, kayit);
  const taslaklar: TeklifTaslagi[] = g.taslaklar.filter((t) => t.gecerlilik >= bugun).map((t) => ({
    id: t.id,
    kalemler: t.kalemler.map((k, i) => ({
      id: `${t.id}-${String(i + 1)}`, urun: String(k.malzemeNo), adet: k.adet, termin: `${k.termin} 23:00`, ...adimlar(String(k.malzemeNo), k.adet),
    })),
    yerlesim: Object.fromEntries(t.kalemler.flatMap((k, i) => Object.entries(k.yerlesim).map(([adim, y]) => [`${t.id}-${String(i + 1)}.${adim}`, { m: y.makineId, S: saat(y.baslangic) }]))),
  }));
  const sureMs = await hesapSuresiMs(db);
  const r: DenemeSonucu | null = await deneme({
    calisma, kayit, kaynak, bugun, kaynakDilimi: await tipliKaynakOkumasi(db, kullanici, kaynak, duzenler),
    kalemler: g.kalemler.map((k, i) => ({ id: `TK-${String(i + 1)}`, urun: String(k.malzemeNo), adet: k.adet, ...adimlar(String(k.malzemeNo), k.adet) })),
    termin: g.istenenTermin === null ? null : `${g.istenenTermin} 23:00`,
    yerlesim: g.yerlesim ?? (g.istenenTermin === null ? 'arkaya' : 'geriye'), baslangic: g.baslangic ?? null,
    taslaklar, haric: g.taslakId, tamponGun: g.tamponGun ?? (await sorgular.ayarOku(db, null)).tamponGun, gecerlilik: g.gecerlilik,
  }, sureMs);
  if (r === null) return null;
  const an = (h: number): string => planAni(r.baslangic, h);
  const makine = (m: string): string => (fasonMu(m) ? m.slice(1) : m);
  const emirNo = new Map((kayit?.orders ?? []).map((o) => [o.id, o.no ?? null]));
  return {
    kalemler: r.kalemler.map((k, i) => ({
      malzemeNo: g.kalemler[i]!.malzemeNo,
      adet: g.kalemler[i]!.adet,
      tamam: k.tamam,
      bitis: k.bitis === null ? null : an(k.bitis),
      planTermini: k.planTerminGun === null ? null : planGunu(r.baslangic, k.planTerminGun),
      ulasir: k.ulasir,
      malzeme: k.malzeme.map((m) => ({ ...m, gelis: m.gelis === null || !Number.isFinite(m.gelis) ? null : an(m.gelis) })),
      satinalma: k.satinalma.map((s) => ({ kod: s.kod, birim: s.birim, miktar: s.miktar, gelis: an(s.gelis), tedarikGun: s.gun })),
      islemler: k.islemler.map((o) => ({ adim: o.adim, makineId: makine(o.m), fason: o.fason, baslangic: an(o.S), bitis: an(o.C), ayarSaat: o.ayarSaat, islemeSaat: o.islemeSaat, tl: o.tl })),
      malzemeTl: k.malzemeTl,
      eksik: k.eksik,
      fasonNotu: k.fasonNotu ?? [],
      yerlesim: Object.fromEntries(Object.entries(k.kilit).map(([id, y]) => [id.slice(id.lastIndexOf('.') + 1), { makineId: makine(y.m), baslangic: an(y.S) }])),
    })),
    kayan: r.kayan.map((x) => ({ siparis: x.siparis, emirNo: emirNo.get(x.siparis) ?? null, once: an(x.once), sonra: an(x.sonra), termin: x.termin === null ? null : an(x.termin) })),
    taslakYerlesimi: Object.entries(r.taslakYeri).map(([id, y]) => {
      const nokta = id.lastIndexOf('.'); const kalemId = id.slice(0, nokta); const tire = kalemId.lastIndexOf('-');
      return { taslakId: kalemId.slice(0, tire), kalem: Number(kalemId.slice(tire + 1)), adim: id.slice(nokta + 1), makineId: makine(y.m), baslangic: an(y.S) };
    }),
    plan: r.plan === null ? null : {
      baslangic: an(r.plan.bas),
      bitis: an(r.plan.bit),
      kapaliGunler: r.plan.kapaliGunler,
      hatlar: r.plan.hatlar.map((h) => ({ makineId: makine(h.m), ad: h.ad, fason: h.fason })),
      bloklar: r.plan.bloklar.map((b) => ({
        makineId: makine(b.m), tur: b.tur, is: b.is, emirNo: b.tur === 'siparis' ? emirNo.get(b.is) ?? null : null, kalem: b.kalem,
        adim: b.adim, baslangic: an(b.S), bitis: an(b.C), gecikir: b.gecikir,
      })),
    },
  };
}


// 525 2 b: haftalık ek mesai bütçesinin tek kaynağı planlama çalışmasıdır (Kısıtlar sayfası, param.mesaiHafta). Girilmemişse motorun
// varsayılanı (motor/engine.betik W0.mesaiHafta, 8 saat); 0 sınırsızdır (525 3 a). Hafta, motordaki gibi çalışmanın başlangıç gününden
// 7 günlük dilimdir. Çalışma yoksa ya da başlangıcı okunamazsa null: plan kendi varsayılanını kullanır.
const MOTOR_MESAI_HAFTA = 8;
export async function ekMesaiButcesi(db: Db): Promise<{ saat: number; haftaBasi: string } | null> {
  const x = kayitDegeri(await sorgular.planlamaKaydi(db, PLANLAMA_ANAHTARI)) as { param?: { mesaiHafta?: unknown }; D?: { meta?: { baslangic?: unknown } } } | null;
  const haftaBasi = x?.D?.meta?.baslangic;
  if (typeof haftaBasi !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(haftaBasi)) return null;
  const b = x?.param?.mesaiHafta;
  // Motorla aynı okuma (girdi.betik stKur): yoksa varsayılan, sayı değilse 0.
  const saat = b === undefined || b === null ? MOTOR_MESAI_HAFTA : Number(b);
  return { saat: Number.isFinite(saat) && saat > 0 ? saat : 0, haftaBasi };
}
