
import { randomUUID } from 'node:crypto';
import { kayitNoktasi } from '#cekirdek/db.ts';
import type { Db } from '#cekirdek/db.ts';
import type { LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { bagimliKayit, bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz, UygulamaHatasi, yetkiYok } from '#cekirdek/hata.ts';
import { bagliTablolariSay, yerAdi } from '#cekirdek/kullanim-yerleri.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import { denemeIsaretiKalkmaAni, denemeIsaretliKimlikler, firmaKoduSecenekleri, firmaKoduSecimi, sistemAyariOku, varsayilanFirmaKodu } from '../ayarlar/disari.ts';
import { firmaAra, firmaOzeti, musteriOlabilirMi, tedarikciOlabilirMi, tumFirmalar } from '../musteri-tedarikci/disari.ts';
import { aletKimlikleri, aletNoIleGetir } from '../kalibrasyon/disari.ts';
import { aparatKapasiteleri, istasyonlar as istasyonListesi, makineGetir, makineler, operasyonTipleri } from '../istasyonlar/disari.ts';
import { OPERASYON_GRUP_ADLARI } from '#paylasilan/sozlesme/istasyonlar.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { KATALOG_TURLERI, LOGO_GECIS_SAYFA_BOYU, LOGO_TUR_KARSILIGI_TURLERI, LOGO_GELEN_DURUMLARI, LOGO_GELEN_SAYFA_BOYU, LOGO_KART_TURLERI, MALZEME_SECIM_SAYFA_BOYU } from '#paylasilan/sozlesme/malzemeler.ts';
import type {
  DemirbasMakineSecenekleriCevabi, DemirbasTeknikCevabi, demirbasTeknikKaydetGovdesi,
  HizmetYonu, LogoDurumuCevabi, LogoEksik, LogoKarsiligi,
  KatalogAyarlariCevabi, KatalogKartiKaydetCevabi, MalzemelerOzetiCevabi, KatalogKartlariCevabi, KatalogMalzemeOzeti, KatalogSablonlariCevabi, KatalogTuru, MalzemeSecimCevabi,
  OlcuAletiSecenekleriCevabi, OlcuBirimleriCevabi, katalogKartiKaydetGovdesi, katalogOnayaGonderGovdesi, KatalogOnayaGonderCevabi, KatalogKartiRotasiCevabi,
  LogoGecisCevabi, logoGecisSorgusu, LogoGelenCevabi, LogoGeriAlCevabi, logoTopluAlGovdesi, logoTopluBaglaGovdesi, LogoTopluCevabi, logoyaGonderGovdesi, LogoyaGonderCevabi, LogoGecisKartiCevabi, LogodanAlCevabi, LogoEslestirCevabi, ErpKoduDoldurCevabi, ErpKoduOzetiCevabi, ErpKoduSonucu, LogoYeniKodCevabi, logodanAlGovdesi, logoGelenSorgusu,
  ArsivKarti, ArsivKartiCevabi, LogoKodKontrolCevabi, ArsivKartlariCevabi, KatalogKartiIptalCevabi,
} from '#paylasilan/sozlesme/malzemeler.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { bellekteSirala, sayfaliListe } from '#cekirdek/liste.ts';
import type { z } from 'zod';
import { bildirimGonder, bildirimKapat, epostaDevret, kararMetni, type EpostaEki } from '../bildirim/disari.ts';
import { olayAlanlari } from '#paylasilan/sozlesme/bildirim-kural-sabitleri.ts';
import { kayitIzleri, kayitOnaylari, kisiAdlari, kisiBayrakliMi } from '../kisiler/disari.ts';
import {
  katalogAnahtarCakismalari, katalogAnahtarZorunluMu, katalogOnayEksigi, katalogCakismaAlanlari, katalogKuralAnahtari, katalogKurallariGecerliMi, katalogYeniAnahtar, katalogGecisiDenetle, katalogGecmisiDenetle, katalogGecmisiniBas, katalogIcerigiDegistiMi, katalogSilinirMi,
  kartFirmaKodu, onekFirmaKodu, katalogIptalYetkiliMi, katalogHicOnaylanmadiMi, katalogKodDegisebilirMi, katalogYeniOnek, katalogFirmaKodu, katalogFirmaKoduTurleriGecerliMi, katalogKodOneki, katalogFirmaOneki, katalogOnayAkisiAcikMi, katalogStokKodu,
  katalogAgirlikAlanlari, logoAynasiTazeMi, katalogGkkAyari, katalogNetAgirlikKg, katalogOnayiBas, katalogOnekiTureUyarMi, katalogRolu, katalogSurumUyarMi, katalogTalebiBas, katalogTalepBicimiGecerliMi, katalogTalepYokMu, kartOnayi,
  katalogTalepDenetle, katalogTalepUygulamaDenetle, katalogKaydiAlanlari, ayarBirimleri, ayarKaliteYogunluklari, ayarKategorileri, kartBilesenKimlikleri, kartOperasyonlari, kartRotaIcerigiDegistiMi, ROTALI_KART_ILETISI, hammaddeOlcuHatasi, hammaddeTanimHatasi, kartZorunluAlanEksigi, kartYerlilikHatasi, katalogSunucuAnahtari, katalogTipsizKaydi, yerTutucuAnahtarMi, kartSahipDenetimleri, kartSahipFirmaId, kartinTekSahibi, SAHIP_NEDENI_EN_AZ, type SahipDenetimi, kartTedarikciFirmaId, katalogAciklamalari, kartBirimDonusumu, kartBirimDonusumleri, kartBirimi, kartTedarikciKimlikleri, tedarikciDegistiMi, kartAletNo, kartAletNolari, kartAletNoYaz, eskiKalibrasyonAlanlariniKoru, denetlenecekKategoriler, MUKERRER_GEREKCE_ILETISI, mukerrerGerekcesiKisaMi, logoAciklamasiDegistiMi, logoAdiDegistiMi, logoBirimiDegistiMi, logoGuncellemeSonucuDurumu, logoKarsiligiHatasi, logoBirimSetiGecersizHatasi, logoDurumSirasi, logoEksikleri, logoHataMetni, ornekKartKimligi,
} from './kurallar.ts';
import type { BirimDonusumu, KimlikliKartOperasyonu, LogoFarkAlani, LogoGuncellemeSonucu, OrnekMalzemeAnahtari } from './kurallar.ts';
import { musteriMalzemesiMi } from '#paylasilan/tedarik-tipi.ts';
import { katalogGenelOneki, kalkmaSonradirMi, kartOperasyonKimlikleri, OPERASYON_AYARI_ILETISI } from './kurallar.ts';
import { smartesKoduCakismaIletisi, smartesKoduEtkinMi, smartesKoduKirp } from './kurallar.ts';
import { demirbasTeknikYazilabilirMi, demirbasTeknikYazimi, tekrarlananOzellik } from './kurallar.ts';
import { katalogGeriCekildiMi, katalogKartAdi, katalogRetNedeni, katalogTalepGorevi, type KatalogTalepGorevi, katalogTalepSonucu, kategoriAgaciKur, olcuListesi, olcuMetni } from './kurallar.ts';
import { katalogOnayaGonderilen, onayTalebiAni, topluOnayEngeli } from './kurallar.ts';
import type { OlcuDegeri } from './kurallar.ts';
import type { KategoriAgaciDugumu, KategoriAgaciTuru } from '#paylasilan/sozlesme/kategori-agaci-sabitleri.ts';
import { arsivdenDonusDurumu, arsivIzAdetleri, arsivKaliciSilmeEngeli, type ArsivIzi } from './kurallar.ts';
import { kartKullanimAyrintisiKur, kartKullanimIletisi, type KartKullanimOkumasi } from './kurallar.ts';
import { BIRIM_KILITLEMEYEN_TABLOLAR, birimKilidiAyrintisi, birimKilidiIletisi, stokBirimiDegisimi, talepDortGozEngeli } from './kurallar.ts';
import type { MalzemeKartiKullanimOkumasi } from '#paylasilan/malzeme-karti-kullanimi.ts';
import type { MalzemeKartiAnahtari, MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';
import { logoEslestirmeReddi, logoGecisAdayligi, logoGelenDurumu, logoKullanimEsigi, logoKullanimNedenleri, logoKartFarklari, logoKodBicimi, logoKoduTureUyar, logoyaGidecekFarklar, logoyaGonderilebilirMi } from './kurallar.ts';
import * as s from './sorgular.ts';
import { setSayilariniTazele } from './alternatif/servis.ts';

// Dört göz ayarının tek kaynağı: Sistem Ayarları. Satır yokken ayar açıktır.
export function dortGozAcikMi(db: Db): Promise<boolean> {
  return sistemAyariOku(db, 'malzemeler.dort-goz');
}

/* ---------------- başka modüllere ---------------- */

// Stok, satın alma, rota gibi modüller kartı sayı kimliğiyle (`no`) gösterir; tablo okumazlar.
// `birim` kartta (`kayit.com.birim`) varsa değeri, yoksa null.
export function malzemeOzeti(db: Db, id: number): Promise<KatalogMalzemeOzeti | null> {
  return s.katalogMalzemeOzeti(db, id);
}

// 3215 c: mal kabulde kesit çizimi için yalnız biçim ve sıfırdan büyük sayı ölçüler; yetki denetlemez (tek çağıran stok kod çözümü,
// o uç kendi kapısından sonra çağırır). Ölçü yoksa null.
export async function malzemeKesiti(db: Db, no: number): Promise<{ form: string; olcu: Record<string, number> } | null> {
  const r = await s.hammaddeBicimOlcusu(db, no);
  if (!r || !/^[a-z0-9_-]{1,40}$/.test(r.form) || typeof r.dims !== 'object' || r.dims === null) return null;
  const olcu: Record<string, number> = {};
  for (const [k, v] of Object.entries(r.dims as Record<string, unknown>)) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(',', '.')) : Number.NaN;
    if (Number.isFinite(n) && n > 0 && /^[A-Za-z0-9]{1,10}$/.test(k)) olcu[k] = n;
  }
  return Object.keys(olcu).length ? { form: r.form, olcu } : null;
}

// Boş dizide sorgu atılmaz; yinelenen kimlik tek kayıt; olmayan kimlik haritada yok.
// 3313: Logo'ya giden belgenin satır kartları: Logo'da kaydı var mı (gönderildi, bağlandı ya da Logo'dan alındı) ve hizmet mi.
// Boş dizide sorgu atılmaz; CORE'da olmayan kod haritada yoktur.
export async function logoKartDurumlari(db: Db, kodlar: readonly string[]): Promise<Map<string, { logoKayitli: boolean; hizmet: boolean }>> {
  const benzersiz = [...new Set(kodlar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.logoKartDurumlari(db, benzersiz)).map((k) => [k.stokKodu, { logoKayitli: k.logoKayitli, hizmet: k.hizmet }]));
}

// 4947: kodun kart kimliği (Katalog'daki yeri için); kartı olmayan kod haritada yoktur.
export async function koddanKartKimlikleri(db: Db, kodlar: readonly string[]): Promise<Map<string, string>> {
  const benzersiz = [...new Set(kodlar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.koddanKartKimlikleri(db, benzersiz)).map((k) => [k.kod, k.kimlik]));
}

export async function logoKayitNolari(db: Db, nolar: readonly number[]): Promise<Map<number, string>> {
  const benzersiz = [...new Set(nolar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.logoKayitNolari(db, benzersiz)).map((k) => [k.no, k.logoKayitNo]));
}

export async function malzemeOzetleri(db: Db, idler: number[]): Promise<Map<number, KatalogMalzemeOzeti>> {
  const benzersiz = [...new Set(idler)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.katalogMalzemeOzetleri(db, benzersiz)).map((o) => [o.id, o]));
}

// 1247 d: satın alma kabulünde lotu karantinaya alınacak kartlar (giriş kalite kontrolü). Boş dizide sorgu atılmaz; olmayan kart kümede yok.
export async function gkkGerekenKartlar(db: Db, idler: readonly number[]): Promise<ReadonlySet<number>> {
  const benzersiz = [...new Set(idler)];
  return new Set(benzersiz.length === 0 ? [] : await s.gkkGerekenKartlar(db, benzersiz));
}

// 2099-3 b: mal kabulde son kullanma tarihi istenecek kartlar. Boş dizide sorgu atılmaz; olmayan kart kümede yok.
export async function sktTakipliKartlar(db: Db, idler: readonly number[]): Promise<ReadonlySet<number>> {
  const benzersiz = [...new Set(idler)];
  return new Set(benzersiz.length === 0 ? [] : await s.sktTakipliKartlar(db, benzersiz));
}

// 2099-6 a: bir türün bir kategorisindeki kartlar (silinmiş hariç), no sırasıyla.
export function kategoriKartlari(db: Db, tur: KatalogTuru, kategori: string): Promise<number[]> {
  return s.kategoriKartlari(db, tur, kategori);
}

// 2099: kartın türe özel alan değerleri (anahtar ekranın alan kodu: `tur`, `marka`, `ambalaj`, `raf` ...). Değer biçimi ekranın yazdığıdır;
// metin dizisi dışındaki diziler ve nesneler atlanır. Olmayan kart ya da alanı olmayan kart haritada yok.
export type KartAlanDegeri = string | number | boolean | string[];
export async function kartAlanDegerleri(db: Db, idler: readonly number[]): Promise<Map<number, Record<string, KartAlanDegeri>>> {
  const benzersiz = [...new Set(idler)];
  if (benzersiz.length === 0) return new Map();
  const sonuc = new Map<number, Record<string, KartAlanDegeri>>();
  for (const r of await s.kartAlanSatirlari(db, benzersiz)) {
    const alanlar: Record<string, KartAlanDegeri> = {};
    for (const [k, v] of Object.entries(r.alanlar)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') alanlar[k] = v;
      else if (Array.isArray(v) && v.every((x) => typeof x === 'string')) alanlar[k] = v;
    }
    sonuc.set(r.no, alanlar);
  }
  return sonuc;
}

// Satın almanın kg fiyatı için (19.10.2026): kartın kalitesi, ailesi, formu ve stok birimi. Olmayan kart haritada yok.
// birimKg (stok birimi başına kg), kaliteAdi ve formAdi hammaddede ekranın kayıtta yazdığı değerdir; ekran hesaplayamadıysa null, uydurulmaz.
// netKg yalnız mamul ve yarı mamulde, parçanın net ağırlığı: talaş = kütük ağırlığı - netKg (214 a).
export interface MalzemeMaliyetBilgisi {
  kaliteKodu: string | null; kaliteAdi: string | null; aile: string | null; form: string | null; formAdi: string | null;
  stokBirimi: string | null; birimKg: number | null; netKg: number | null;
}

export async function malzemeMaliyetBilgileri(db: Db, nolar: number[]): Promise<Map<number, MalzemeMaliyetBilgisi>> {
  const benzersiz = [...new Set(nolar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.katalogMaliyetSatirlari(db, benzersiz)).map((r) => [r.no, {
    kaliteKodu: r.kaliteKodu, kaliteAdi: r.kaliteAdi, aile: r.aile, form: r.form, formAdi: r.formAdi, stokBirimi: r.stokBirimi, birimKg: r.birimKg, netKg: r.netKg,
  }]));
}

// 2478: kart başına kategori (tür, kod); anahtar kategori ağacının düğümüyle aynıdır. Kategorisiz tür ve boş kategori null; olmayan
// kart haritada yok; iptal ve pasif kart da döner (süzmek çağıranda). Yetki denetlemez.
export async function malzemeKategorileri(db: Db, malzemeIdler: readonly number[]): Promise<Map<number, { tur: KategoriAgaciTuru; kod: string } | null>> {
  const benzersiz = [...new Set(malzemeIdler)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.katalogKategoriSatirlari(db, benzersiz)).map((r) => [r.no, r.kod === null ? null : { tur: r.tur as KategoriAgaciTuru, kod: r.kod }]));
}

// 1104 a: satın almanın kart ayrıntısı. Olmayan ve iptal kart haritada yok. Yetki denetlemez; neyin tedarikçiye gideceğine satın alma karar verir.
// 3121: işlem ve ölçü de taşınır (satın almanın sipariş kopyası bunlarla alınır; eski kopyada yoktur).
export type MalzemeSatinAlmaAyrintisi = Omit<s.KatalogSatinAlmaSatiri, 'no'> & { islem: string | null; olcu: string | null };
export async function malzemeSatinAlmaAyrintilari(db: Db, nolar: readonly number[]): Promise<Map<number, MalzemeSatinAlmaAyrintisi>> {
  const benzersiz = [...new Set(nolar)];
  if (benzersiz.length === 0) return new Map();
  const ozellikler = await malzemeOzellikleri(db, benzersiz);
  return new Map((await s.katalogSatinAlmaSatirlari(db, benzersiz)).map(({ no, ...r }) => {
    const o = ozellikler.get(no);
    return [no, { ...r, islem: o?.islem ?? null, olcu: o?.olcu ?? null }];
  }));
}

// MLZ-EP-1 (4686): kart onayı e-postasının tek kalemi; teknik notlar verilmez, boş özellik tiredir.
const KART_EPOSTA_BASLIKLARI = ['Malzeme', 'Kalite', 'Ölçü'];
const kartEpostaSatiri = (kod: string, ad: string | null, o: MalzemeOzelligi | undefined) => ({ kod, ad, hucreler: [o?.kalite ?? '-', o?.olcu ?? '-'] });
const kartEpostaKalemi = (kod: string, ad: string | null, o: MalzemeOzelligi | undefined) => ({ basliklar: KART_EPOSTA_BASLIKLARI, satirlar: [kartEpostaSatiri(kod, ad, o)] });

// 3121: satın alma tablolarındaki kalite, durum, işlem ve ölçü sütunları; boş alan null, işlemler virgülle. Olmayan ya da iptal kart haritada yok.
export interface MalzemeOzelligi { kalite: string | null; durum: string | null; islem: string | null; olcu: string | null }
export async function malzemeOzellikleri(db: Db, nolar: readonly number[]): Promise<Map<number, MalzemeOzelligi>> {
  const benzersiz = [...new Set(nolar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.katalogOzellikSatirlari(db, benzersiz)).map((r) => [r.no, {
    kalite: r.kaliteAdi, durum: r.durum, islem: r.islemler.length ? [...new Set(r.islemler)].join(', ') : null,
    olcu: r.tur === 'hammadde' ? olcuMetni(r.form, r.dims) : r.olcuAlani,
  }]));
}

// 3118: GKK formunun ölçü satırları (ad ve birimli değer); hammadde dışı ya da ölçüsüz kartta boş liste. Olmayan ya da iptal kart haritada yok.
export async function malzemeOlculeri(db: Db, nolar: readonly number[]): Promise<Map<number, OlcuDegeri[]>> {
  const benzersiz = [...new Set(nolar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.katalogOzellikSatirlari(db, benzersiz)).map((r) => [r.no, r.tur === 'hammadde' ? olcuListesi(r.form, r.dims) : []]));
}

// Kart #688: çizim merkezinin resim eşleşmesi. Değer kırpılır, boş metin null; olmayan kart haritada yok. Yetki denetlemez.
export interface MalzemeResimAnahtari { resimNo: string | null; revizyon: string | null }
export async function malzemeResimAnahtarlari(db: Db, nolar: readonly number[]): Promise<Map<number, MalzemeResimAnahtari>> {
  const benzersiz = [...new Set(nolar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.katalogResimSatirlari(db, benzersiz)).map((r) => [r.no, { resimNo: r.resimNo, revizyon: r.revizyon }]));
}

// 323 b: tedarikçinin biriminde girilen miktar stok birimine `miktar * katsayi` ile çevrilir. Olmayan ya da dönüşümsüz kart haritada yok.
export interface MalzemeBirimDonusumu { stokBirimi: string | null; alisBirimi: string; katsayi: string }
export async function malzemeBirimDonusumleri(db: Db, nolar: number[]): Promise<Map<number, MalzemeBirimDonusumu>> {
  const benzersiz = [...new Set(nolar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.katalogBirimDonusumleri(db, benzersiz)).map((r) => [r.no, { stokBirimi: r.stokBirimi, alisBirimi: r.alisBirimi, katsayi: r.katsayi }]));
}

export function kullanilanKaliteler(db: Db): Promise<s.KullanilanKaliteSatiri[]> {
  return s.kullanilanKaliteSatirlari(db);
}

export const ARAMA_SAYFA_BOYU = 50;
// İptal edilmiş kart aranmaz; boş metin bütün kartları sayfalar. Sayfa 1'den başlar, sayfa boyu 1-200.
// `hizmetYonu` verilirse yalnız o yöndeki hizmet kartları döner (satın alma alınan hizmeti seçer).
// `once` verilirse bu kimlikler listenin başına gelir (stoğu olanlar önce); süzmez. `haric` verilirse bu kimlikler listede ve toplamda yoktur.
export async function malzemeAra(
  db: Db, g: { metin: string | null; turler?: readonly KatalogTuru[]; yalnizAktif?: boolean; hizmetYonu?: HizmetYonu; once?: readonly number[]; haric?: readonly number[]; sayfa: number; sayfaBoyu?: number },
): Promise<SayfaliListe<KatalogMalzemeOzeti>> {
  const sayfa = Math.max(1, Math.trunc(g.sayfa));
  const sayfaBoyu = Math.min(200, Math.max(1, Math.trunc(g.sayfaBoyu ?? ARAMA_SAYFA_BOYU)));
  const metin = g.metin?.trim() || null;
  // Deneme işaretli kart seçicide ve aramada çıkmaz: gerçek kayıt deneme kartına bağlanmasın (3395 madde 2).
  const r = await s.katalogMalzemeAra(db, {
    metin, turler: g.turler ?? [], yalnizAktif: g.yalnizAktif ?? false, hizmetYonu: g.hizmetYonu ?? null,
    gizli: [...await denemeIsaretliKimlikler(db, 'malzeme'), ...g.haric ?? []], sinir: sayfaBoyu, atla: (sayfa - 1) * sayfaBoyu,
    ...(g.once ? { once: g.once } : {}),
  });
  return { satirlar: r.satirlar, toplam: r.toplam, sayfa, sayfaBoyu };
}

// 5353: etiketi basılabilen (aktif, deneme olmayan) kartların türleri; Etiket Merkezi'nin süzgeci.
export const aktifMalzemeTurleri = async (db: Db): Promise<KatalogTuru[]> =>
  (await s.aktifKartTurleri(db, await denemeIsaretliKimlikler(db, 'malzeme'))) as KatalogTuru[];

// 4515 (2 a): satış kalemine uyarıyla giren Logo taslağı kartlar. Durum haritası: Logo'dan alınmış ve onay bekleyen kart "bekliyor",
// onaydan reddedilen "reddedildi"; ötekiler haritada yok (aktif kart ya da başka kural). Arama yalnız bu kartları döner (deneme kart gizli).
export async function logoTaslakKartDurumlari(db: Db, nolar: readonly number[]): Promise<Map<number, 'bekliyor' | 'reddedildi'>> {
  const benzersiz = [...new Set(nolar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.logoTaslakKartlari(db, benzersiz)).map((k) => [k.no, k.reddedildi ? 'reddedildi' : 'bekliyor']));
}
export async function logoTaslakKartAra(db: Db, g: { metin: string; turler: readonly KatalogTuru[]; sinir: number }): Promise<KatalogMalzemeOzeti[]> {
  const metin = g.metin.trim();
  if (metin === '') return [];
  return s.logoTaslakKartAra(db, { metin, turler: g.turler, gizli: await denemeIsaretliKimlikler(db, 'malzeme'), sinir: g.sinir });
}

// 4701 a: satın alma talebindeki kartın onay durumu. Haritada olmayan kart en az bir kez onaylanmıştır (ya da silinmiştir). "bekliyor" kaleme
// seçilir (Logo taslağı, onaya gönderilmiş hizmet kartı); "taslak" seçilmez. Arama yalnız seçilebilenleri döner (deneme kart gizli).
export type OnaysizKartDurumu = 'bekliyor' | 'reddedildi' | 'taslak';
export async function onaysizKartDurumlari(db: Db, nolar: readonly number[]): Promise<Map<number, OnaysizKartDurumu>> {
  const benzersiz = [...new Set(nolar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.onaysizKartlar(db, benzersiz)).map((k) => [k.no, k.durum]));
}
export async function onayBekleyenKartAra(
  db: Db, g: { metin: string; turler: readonly KatalogTuru[]; hizmetYonu?: HizmetYonu | undefined; once?: readonly number[]; sinir: number },
): Promise<KatalogMalzemeOzeti[]> {
  const metin = g.metin.trim();
  if (metin === '') return [];
  return s.onayBekleyenKartAra(db, { metin, turler: g.turler, hizmetYonu: g.hizmetYonu ?? null, gizli: await denemeIsaretliKimlikler(db, 'malzeme'), once: g.once ?? [], sinir: g.sinir });
}

// 5441: yazılan kodun aynısını taşıyan kartların kimlikleri, stok kodu tutan önde (`malzemeAra` ve `onayBekleyenKartAra` için "once").
export const tamKodluKartlar = (db: Db, kod: string): Promise<number[]> => (kod.trim() === '' ? Promise.resolve([]) : s.tamKodluKartlar(db, kod.trim()));

// Ortak seçici (kart #1319): aktif kart onaylanmış ve kullanımdaki karttır; taslak, onayda, pasif ve iptal yalnız istenirse gelir.
export async function malzemeSecimAra(
  db: Db, g: { q: string; tur?: KatalogTuru | undefined; pasifler: boolean; sayfa: number },
): Promise<MalzemeSecimCevabi> {
  const r = await malzemeAra(db, {
    metin: g.q, turler: g.tur ? [g.tur] : [], yalnizAktif: !g.pasifler, sayfa: g.sayfa, sayfaBoyu: MALZEME_SECIM_SAYFA_BOYU,
  });
  return {
    sonuclar: r.satirlar.map((m) => ({ id: m.id, kod: m.kod, ad: m.ad ?? '', aktif: m.onayDurumu === 'aktif', ust: null })),
    dahaVar: g.sayfa * MALZEME_SECIM_SAYFA_BOYU < (r.toplam ?? 0),
  };
}

// 3400-2: satış kaleminde seçilen birimler (aktif); Logo karşılığı olmayan birimde logoBirimSeti null.
export function satisBirimleri(db: Db): Promise<{ kod: string; logoBirimSeti: string | null }[]> {
  return s.satisBirimleri(db);
}

// 3400-3: kartın yerlilik oranı (yüzde, metin); oranı olmayan, mamul ya da yarı mamul olmayan kart haritada yok.
export async function malzemeYerlilikOranlari(db: Db, nolar: readonly number[]): Promise<Map<number, string>> {
  const benzersiz = [...new Set(nolar)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.yerlilikOranlari(db, benzersiz)).map((r) => [r.no, r.oran]));
}

// Pasifler de döner (eski kartın birimi gösterilir); seçim listesi yalnız aktifleri sunar.
export function olcuBirimleri(db: Db): Promise<{ kod: string; aktif: boolean }[]> {
  return s.olcuBirimleri(db);
}

export async function olcuBirimleriniGetir(db: Db): Promise<OlcuBirimleriCevabi> {
  return { birimler: await s.olcuBirimleri(db) };
}

// Yeni hareket, sipariş ya da rota satırı yalnız aktif karta bağlanır.
export async function malzemeKullanilabilirMi(db: Db, id: number): Promise<boolean> {
  return (await s.katalogMalzemeOzeti(db, id))?.onayDurumu === 'aktif';
}

// Kart yoksa null; operasyonu olmayan kartta boş dizi. Yetki denetlemez, çağıran modül kendi yetkisiyle çağırır.
// C1: satır, operasyon tipinin ve (eski merkez metninden) istasyonun kimliğini de taşır; çözülemeyen null.
export async function malzemeOperasyonlari(db: Db, id: number): Promise<KimlikliKartOperasyonu[] | null> {
  const k = await s.katalogKartKaydiNoIle(db, id);
  if (k === null) return null;
  if (kartOperasyonlari(k.kayit).length === 0) return [];
  const tipler = await operasyonTipleri(db, { pasiflerDahil: true });
  const istasyonlar = await istasyonListesi(db, { pasiflerDahil: true });
  return kartOperasyonKimlikleri(k.kayit, tipler, istasyonlar);
}

// 233 a: kartın rotası Rota modülündedir; Rota bu modülü ithal ettiği için tersini sunucu/kablolama.ts kaydeder. Kayıt yokken kartın
// rotası yok sayılır (kablolama eksik bağda süreci zaten açmaz).
export type RotaRevizyonlariCozucusu = (db: Db, malzemeNo: number) => Promise<readonly unknown[]>;
let rotaRevizyonlari: RotaRevizyonlariCozucusu | null = null;
export function rotaRevizyonlariCozucusuKaydet(cozucu: RotaRevizyonlariCozucusu): void { rotaRevizyonlari = cozucu; }
async function rotasiVarMi(db: Db, no: number): Promise<boolean> {
  return rotaRevizyonlari !== null && (await rotaRevizyonlari(db, no)).length > 0;
}

// Ekran kartın Operasyonlar ve Reçete adımını rotası varsa salt okunur gösterir; kart yoksa 404.
export async function katalogKartiRotasi(db: Db, kimlik: string): Promise<KatalogKartiRotasiCevabi> {
  const no = await s.katalogKartNoKimlikten(db, kimlik);
  if (no === null) throw bulunamadi('Malzeme kataloğu kartı bulunamadı.');
  return { rotali: await rotasiVarMi(db, no) };
}

// Rota'nın taslak açma işi için: kodlu operasyonu olan aktif mamul ve yarı mamul kartlar. kisiId, kartı onaya gönderen; onaysız
// aktif olan kartta açan (soru 520 2 b: taslağı açan rota yetkisi olmayan onaylayıcı görünmesin).
export async function operasyonluAktifKartlar(db: Db): Promise<{ no: number; kisiId: number }[]> {
  return (await s.operasyonluAktifKartKayitlari(db))
    .filter((k) => kartOperasyonlari(k.kayit).length > 0)
    .map(({ no, kisiId }) => ({ no, kisiId }));
}

// Boş dizide sorgu atılmaz; yinelenen kimlik tek kayıt; olmayan kimlik haritada yok; adı olmayan kart koduyla yer alır;
// pasif kart da adıyla döner.
export async function malzemeAdlari(db: Db, idler: number[]): Promise<Map<number, string>> {
  const benzersiz = [...new Set(idler)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.katalogMalzemeAdlari(db, benzersiz)).map((k) => [k.id, k.ad]));
}

/* ---------------- Logo'ya gönderime hazırlık (kart #232): bağlantı modülüne ---------------- */

export interface LogoyaGidecekMalzeme {
  no: number;
  stokKodu: string;
  ad: string | null;
  birim: string | null;
  tur: string;
  // Yalnız hizmette dolu; Logo'da kart türü yönden çıkar (alınan, verilen).
  hizmetYonu: HizmetYonu | null;
  // O anki karşılık; boşsa `eksikler` içinde.
  logoKartTuru: string | null;
  logoBirimSeti: string | null;
  // Kartın Açıklama 1, 2, 3'ü (334 a); kart yeniden kaydedilene kadar boş olabilir.
  aciklama1: string | null;
  aciklama2: string | null;
  aciklama3: string | null;
  durum: 'bekliyor' | 'hata';
  sonHata: string | null;
  // Boş değilse kart gönderilmez (MKL-4).
  eksikler: LogoEksik[];
}

// Bekleyen ve hatalı kartlar, en eski aktiflik önce, en çok `sinir` kart. Yetki denetlemez: çağıranın işidir.
// Hizmet kartı yalnız `hizmetDahil` ile gelir: Logo hizmet gönderimini yazana kadar hizmet malzeme olarak gitmesin (Logo planı madde 5).
// hizmetDahil iki yönü birden alır; hizmetYonleri verilirse yalnız o yönler. malzemeDahil false ise hizmet dışı kart gelmez.
export async function logoyaGidecekMalzemeler(
  db: Db, sinir: number, secenek: { hizmetDahil?: boolean; hizmetYonleri?: readonly HizmetYonu[]; malzemeDahil?: boolean } = {},
): Promise<LogoyaGidecekMalzeme[]> {
  if (!Number.isSafeInteger(sinir) || sinir < 1) throw new Error(`Logo kuyruğu sınırı pozitif tam sayı olmalı: ${sinir}`);
  const yonler: readonly HizmetYonu[] = secenek.hizmetYonleri ?? (secenek.hizmetDahil ? ['alinan', 'verilen'] : []);
  return (await s.logoKuyrugu(db, sinir, secenek.malzemeDahil ?? true, yonler)).map((k) => ({
    no: k.id, stokKodu: k.kod, ad: k.ad, birim: k.birim, tur: k.tur, hizmetYonu: k.hizmetYonu, logoKartTuru: k.logoKartTuru, logoBirimSeti: k.logoBirimSeti,
    aciklama1: k.aciklama1, aciklama2: k.aciklama2, aciklama3: k.aciklama3,
    durum: k.durum === 'hata' ? 'hata' : 'bekliyor', sonHata: k.hata,
    eksikler: logoEksikleri({ tur: k.tur, stokKodu: k.kod, ad: k.ad, birim: k.birim, logoKartTuru: k.logoKartTuru, logoBirimSeti: k.logoBirimSeti }),
  }));
}

// `logoKartTuru` ve `logoBirimSeti`: Logo'ya giden değerler (kuyruktaki `logoKartTuru`, `logoBirimSeti`). Verilmezse karta o anki karşılık yazılır.
export type MalzemeLogoSonucu = { kayitNo: string; logoKartTuru?: string | null; logoBirimSeti?: string | null } | { hata: string };

// MKL-5: Logo'nun cevabı. `{ kayitNo }`: kart "gonderildi" olur, zaman ve gönderilen (verilmezse o anki) tür/birim karşılığı yazılır; `{ hata }`: "hata" olur,
// metin saklanır (yeniden gönderilebilir). Aynı kayıt numarası ikinci karta yazılamaz (409); gönderilmiş ya da kuyrukta olmayan kart 422.
// Gönderilen karşılık boş ya da dolu metindir; boşluklu metin tablonun kısıtına takılmadan reddedilir.
function gonderilenDeger(deger: string | null | undefined, alan: string): string | null {
  if (deger === undefined || deger === null) return null;
  const d = deger.trim();
  if (d === '' || d.length > 40) throw dogrulama('Logo karşılığı 1-40 karakter olmalı.', alan);
  return d;
}

export async function malzemeLogoSonucu(db: Db, no: number, sonuc: MalzemeLogoSonucu): Promise<void> {
  const kart = await s.logoKartiKilitle(db, no);
  if (!kart) throw bulunamadi('Malzeme kartı bulunamadı.');
  if (kart.durum === null) throw gecersiz('Kart Logo gönderim kuyruğunda değil.');
  if (kart.durum === 'gonderildi') throw gecersiz('Kart Logo\'ya zaten gönderilmiş; sonucu değişmez.');
  if ('kayitNo' in sonuc) {
    const kayitNo = sonuc.kayitNo.trim();
    if (kayitNo === '' || kayitNo.length > 64) throw dogrulama('Logo kayıt numarası 1-64 karakter olmalı.', 'kayitNo');
    const verildi = sonuc.logoKartTuru !== undefined || sonuc.logoBirimSeti !== undefined;
    const gonderilen = verildi
      ? { logoKartTuru: gonderilenDeger(sonuc.logoKartTuru, 'logoKartTuru'), logoBirimSeti: gonderilenDeger(sonuc.logoBirimSeti, 'logoBirimSeti') }
      : undefined;
    await kisitKorumali(
      { malzeme_katalog_karti_logo_kayit_no_tek: { ileti: 'Bu Logo kayıt numarası başka bir karta yazılmış.', alan: 'kayitNo' } },
      () => s.logoGonderildiYaz(db, no, kayitNo, gonderilen),
    );
    // Gönderim yarışı (2114b): istek yoldayken kart silindiyse Logo'da açılan kart da pasife alınmak üzere kuyruğa girer; silen, isteyendir.
    if (kart.iptal) await s.logoPasifIste(db, no, kart.silenId);
    return;
  }
  const hata = logoHataMetni(sonuc.hata);
  if (hata === null) throw dogrulama('Logo hata metni boş olamaz.', 'hata');
  await s.logoHataYaz(db, no, hata);
}

/* ---------------- Logo'da ad güncellemesi (kart #783, S4 b) ---------------- */

export type LogoyaGuncellemeGidecekMalzeme = s.LogoGuncellemeSatiri;

// Logo'ya gitmiş ve adı değişmiş kartlar (bekleyen ve hatalı), en eski önce. Yetki denetlemez; çağıran Logo işidir.
export async function logoyaGuncellemeGidecekMalzemeler(db: Db, sinir: number): Promise<LogoyaGuncellemeGidecekMalzeme[]> {
  if (!Number.isSafeInteger(sinir) || sinir < 1) throw new Error(`Logo güncelleme kuyruğu sınırı pozitif tam sayı olmalı: ${sinir}`);
  return s.logoGuncellemeKuyrugu(db, sinir);
}

// `ad` ve açıklamalar: Logo'ya gönderilenler (kuyruktan alınan). Bu arada yine değiştiyse güncelleme bekliyor kalır. Kuyrukta olmayan kart 422.
export async function malzemeLogoGuncellemeSonucu(db: Db, no: number, sonuc: LogoGuncellemeSonucu): Promise<void> {
  const kart = await s.logoGuncellemeKilitle(db, no);
  if (!kart) throw bulunamadi('Malzeme kartı bulunamadı.');
  if (kart.durum !== 'bekliyor' && kart.durum !== 'hata') throw gecersiz('Kart Logo güncelleme kuyruğunda değil.');
  const yazilacak = logoGuncellemeSonucuDurumu(sonuc, kart);
  if (yazilacak === 'bos-hata') throw dogrulama('Logo hata metni boş olamaz.', 'hata');
  if (yazilacak !== null) await s.logoGuncellemeSonucuYaz(db, no, yazilacak.durum, yazilacak.hata);
}

/* ---------------- Logo'da pasife alma (2114b, 2114-7, ADR 0017 eki 8) ---------------- */

export type LogoyaPasifGidecekMalzeme = s.LogoPasifSatiri;
// `kalici`: Logo reddetti (kart yok ya da kod uyuşmuyor); yeniden denenmez, kart pasif kalır. Değilse (ulaşılamadı, belirsiz) iş yeniden dener.
export type LogoPasifSonucu = { tamam: true } | { hata: string; kalici: boolean };

// Logo'da pasife alınması istenen kartlar (bekleyen ve hatalı), en eski önce. Yetki denetlemez; çağıran Logo işidir.
export async function logoyaPasifGidecekMalzemeler(db: Db, sinir: number): Promise<LogoyaPasifGidecekMalzeme[]> {
  if (!Number.isSafeInteger(sinir) || sinir < 1) throw new Error(`Logo pasife alma kuyruğu sınırı pozitif tam sayı olmalı: ${sinir}`);
  return s.logoPasifKuyrugu(db, sinir);
}

export async function malzemeLogoPasifSonucu(db: Db, no: number, sonuc: LogoPasifSonucu): Promise<void> {
  const kart = await s.logoPasifKilitle(db, no);
  if (!kart) throw bulunamadi('Malzeme kartı bulunamadı.');
  if (kart.durum !== 'bekliyor' && kart.durum !== 'hata') throw gecersiz('Kart Logo pasife alma kuyruğunda değil.');
  if ('tamam' in sonuc) {
    await s.logodaPasifYaz(db, no);
    return;
  }
  const hata = logoHataMetni(sonuc.hata);
  if (hata === null) throw dogrulama('Logo hata metni boş olamaz.', 'hata');
  await s.logoPasifHataYaz(db, no, sonuc.kalici ? 'reddedildi' : 'hata', hata);
}

/* ---------------- Logo durumu ekranı ve karşılık tablosu ---------------- */

// LOG-1 a: geçerli Logo birim seti kodlarının listesi Logo modülündedir; Logo bu modülü ithal ettiği için tersini sunucu/kablolama.ts
// kaydeder. Kayıt yokken (yalnız birim testleri; kablolama eksik bağda süreci açmaz) birim karşılığı denetlenmez.
export type LogoBirimSetiCozucusu = (db: Db) => Promise<ReadonlySet<string>>;
let logoBirimSetleri: LogoBirimSetiCozucusu | null = null;
export function logoBirimSetiCozucusuKaydet(cozucu: LogoBirimSetiCozucusu): void { logoBirimSetleri = cozucu; }

export async function logoDurumunuGetir(db: Db, kullanici: Kullanici): Promise<LogoDurumuCevabi> {
  const gecerli = logoBirimSetleri === null ? null : await logoBirimSetleri(db);
  const kartlar = (await s.logoDurumluKartlar(db)).map((k) => ({
    id: k.id, kod: k.kod, ad: k.ad, tur: k.tur, birim: k.birim, durum: k.durum, hata: k.hata, zaman: k.zaman, kayitNo: k.kayitNo,
    guncelleme: k.guncellemeDurumu === null || k.guncellemeZamani === null ? null : { durum: k.guncellemeDurumu, hata: k.guncellemeHata, zaman: k.guncellemeZamani },
    pasif: k.pasifDurumu === null || k.pasifZamani === null ? null : { durum: k.pasifDurumu, hata: k.pasifHata, zaman: k.pasifZamani },
    eksikler: k.durum === 'gonderildi' ? [] : logoEksikleri({ tur: k.tur, stokKodu: k.kod, ad: k.ad, birim: k.birim, logoKartTuru: k.logoKartTuru, logoBirimSeti: k.logoBirimSeti }, gecerli),
  }));
  return {
    kartlar: kartlar.sort(logoDurumSirasi),
    karsiliklar: await s.logoKarsiliklari(db),
    kartTuruSecenekleri: LOGO_KART_TURLERI.map((t) => ({ kod: t.kod, ad: t.ad })),
    karsilikYazabilir: kullanici.islemler.includes('malzemeler.tanim-yaz'),
  };
}

export async function logoKarsiligiKaydet(db: Db, kullanici: Kullanici, k: LogoKarsiligi): Promise<{ id: string }> {
  const izinsiz = logoKarsiligiHatasi(k) ?? (k.cesit === 'birim' && k.logoDegeri !== null && logoBirimSetleri !== null
    ? logoBirimSetiGecersizHatasi(k.logoDegeri, await logoBirimSetleri(db))
    : null);
  if (izinsiz) throw gecersiz(izinsiz);
  await kisitKorumali(
    {
      malzeme_logo_karsiligi_tur: { ileti: 'Tür karşılığı yalnız altı malzeme türü için yazılır.', alan: 'tmiDegeri' },
      malzeme_logo_karsiligi_izinli: { ileti: 'Logo karşılığı izinli değerlerin dışında.', alan: 'logoDegeri' },
      malzeme_logo_karsiligi_birim: { ileti: 'Birim, birim listesinde yok.', alan: 'tmiDegeri' },
    },
    () => s.logoKarsiligiYaz(db, k.cesit, k.tmiDegeri, k.logoDegeri, kullanici.id),
  );
  return { id: `${k.cesit}:${k.tmiDegeri}` };
}

/* ---------------- Malzeme Kataloğu (prototip) kartları ---------------- */

export async function malzemelerOzeti(db: Db, islemler: readonly string[]): Promise<MalzemelerOzetiCevabi> {
  return { onayBekleyen: islemler.includes('malzemeler.onayla') ? await s.onayBekleyenKartSayisi(db, await denemeIsaretliKimlikler(db, 'malzeme')) : null };
}

// Kartın tam kaydı büyüktür: sayfa boyu cevabı birkaç yüz KB'ta tutar (bir kart birkaç KB, VARSAYIM: ölçülmedi).
export async function katalogKartlariniGetir(
  db: Db, sorgu: { sayfa: number; sayfaBoyu?: number | undefined; sonra?: string | undefined },
): Promise<KatalogKartlariCevabi> {
  const an = await s.okumaAni(db);
  const gizli = await denemeIsaretliKimlikler(db, 'malzeme');
  // İşareti kalkan kart değişenlere girmez (güncelleme anı eski): son okumadan sonra işaret kalktıysa tam okunur.
  const kalkma = sorgu.sonra === undefined ? null : await denemeIsaretiKalkmaAni(db, 'malzeme');
  const sonra = sorgu.sonra === undefined || (kalkma !== null && kalkmaSonradirMi(kalkma, sorgu.sonra)) ? null : sorgu.sonra;
  const liste = await sayfaliListe(sorgu, {
    say: () => s.katalogKartSayisi(db, sonra, gizli),
    satirlar: async (d) => {
      const satirlar = await s.katalogKartlari(db, sonra, gizli, d);
      const izler = await kayitIzleri(db, satirlar);
      const onaylar = await kayitOnaylari(db, satirlar.map((k) => { const o = kartOnayi(k); return o === null ? [] : [o]; }));
      return satirlar.map((k, i) => ({ kimlik: k.kimlik, no: k.no, kayit: k.kayit, surum: k.surum, ...(k.kayit === null ? {} : { iz: izler[i], onaylar: onaylar[i] }) }));
    },
    sayfaBoyu: { varsayilan: 200, azami: 500 },
  });
  return { ...liste, an };
}

async function katalogGenelAyari(db: Db): Promise<Record<string, unknown> | null> {
  return (await s.katalogAyarlari(db)).find((a) => a.anahtar === 'genel')?.deger ?? null;
}

async function katalogMalzemeAyari(db: Db): Promise<Record<string, unknown> | null> {
  return (await s.katalogAyarlari(db)).find((a) => a.anahtar === 'malzeme')?.deger ?? null;
}

// MKK-16: türün çakışma alanları değişince o türün kartlarının anahtarı aynı işlemde yeniden kurulur. Liste boşalırsa kart ekranın
// varsayılan anahtarına döner. Yeni kural etkin kartları birbirine çakıştırıyorsa ayar yazılmaz: önce kartlar birleştirilmeli.
async function cakismaAnahtarlariniYenile(db: Db, onceki: Record<string, unknown> | null, yeni: Record<string, unknown>): Promise<void> {
  for (const tur of KATALOG_TURLERI) {
    const alanlar = katalogCakismaAlanlari(yeni, tur);
    if (JSON.stringify(alanlar) === JSON.stringify(katalogCakismaAlanlari(onceki, tur))) continue;
    const kartlar = (await s.katalogTurAnahtarKartlari(db, tur)).map((k) => ({ ...k, anahtar: katalogYeniAnahtar(tur, alanlar, k) }));
    const gruplar = katalogAnahtarCakismalari(kartlar);
    if (gruplar.length) {
      throw cakisma(`Bu çakışma kuralıyla var olan kartlar birbirine çakışıyor: ${gruplar.slice(0, 5).map((g) => g.join(' = ')).join('; ')}. Önce kartları birleştirin ya da pasife alın.`, { gruplar });
    }
    await s.katalogAnahtarlariYaz(db, kartlar.map((k) => ({ kimlik: k.kimlik, anahtar: k.anahtar })));
  }
}

// Stok kodundan kart sayı kimliği (büyük-küçük harf ve boşluk farkı yok sayılır); kart yoksa null. Başka modüller kartı koddan bulur (kart #906).
export function malzemeNoKoddan(db: Db, stokKodu: string): Promise<number | null> {
  const kod = stokKodu.trim().toUpperCase();
  return kod === '' ? Promise.resolve(null) : s.katalogKartNoKoddan(db, kod);
}

// Örnek veri kartının sayı kimliği; örnek veri yüklenmemişse null (kart #906).
export function ornekMalzemeNo(db: Db, anahtar: OrnekMalzemeAnahtari): Promise<number | null> {
  return s.katalogKartNoKimlikten(db, ornekKartKimligi(anahtar));
}

export const ornekKartVarMi = (db: Db): Promise<boolean> => s.ornekKartVarMi(db);

// Varsayılan firma kodu (3399 a: Sistem Ayarları > Firma kodları); yoksa null.
export function firmaKodu(db: Db): Promise<string | null> {
  return varsayilanFirmaKodu(db);
}

// 3399 a: firma kodu artık Sistem Ayarları'ndadır; genel ayardaki eski `firmaKodu` okunmaz. Firma kodlu önek ve Logo kod biçimi
// bu birleşik nesneden kurulur: verilen kod (kartın seçimi) ya da varsayılan.
async function firmaliGenel(db: Db, kod?: string | null): Promise<Record<string, unknown>> {
  return { ...(await katalogGenelAyari(db)), firmaKodu: kod ?? (await varsayilanFirmaKodu(db)) ?? '' };
}

// 2089-2 a: Logo'da kullanılan malzeme kodları Logo modülündedir; Logo bu modülü ithal ettiği için tersini sunucu/kablolama.ts kaydeder.
// Çözücü verilen kodlardan Logo'da olanları döner (Logo'nun yerel aynası, ağ yok). Kayıt yokken (yalnız birim testleri) atlama yapılmaz.
export type LogoKodCozucusu = (db: Db, kodlar: readonly string[]) => Promise<string[]>;
let logodaKullanilanKodlar: LogoKodCozucusu | null = null;
export function logoKodCozucusuKaydet(cozucu: LogoKodCozucusu): void { logodaKullanilanKodlar = cozucu; }

// Logo'da art arda bu kadar dolu numaradan sonra durulur (3316 Risk K1): dolu kod verilmez, Logo'daki başka kartla karışmasın.
export const LOGO_KOD_ATLAMA_EN_COK = 1000;

// Kod Logo'da başka bir kayıtta kullanılıyor mu: kod listesi okumasına ve kart aynasına birlikte bakılır. Sıfırlama ikisini de boşaltır,
// ikisi ayrı okunur; biri henüz dolmadıysa öteki dolu kodu yine gösterir (3629). Eşlemedeki kod ilgili Logo kaydının kendi kodu değildir
// (eşleme yalnız kod farklıyken yazılır), bu yüzden kaydı hariç tutmak gerekmez.
async function logodaKullanilanKodMu(db: Db, kod: string): Promise<boolean> {
  if (logoKartAynasi) {
    const kartlar = await logoKartAynasi(db, { kodlar: [kod], sinir: 1, sonra: 0 });
    if (kartlar.some((k) => k.kod === kod)) return true;
  }
  return logodaKullanilanKodlar !== null && (await logodaKullanilanKodlar(db, [kod])).length > 0;
}

// 3747: Sistem Ayarları > Numara kuralları önek başına son sırayı gösterir.
export async function katalogKodSiralari(db: Db): Promise<{ siralar: { onek: string; sonSira: number }[] }> {
  return { siralar: await s.katalogSiralari(db) };
}

// Sıradaki numara; Logo'da kullanılıyorsa atlanır, atlanan numara bu önekte bir daha verilmez (2089-2 a).
async function logoyuAtlayanSira(db: Db, onek: string): Promise<number> {
  let sira = await s.katalogSiraAl(db, onek);
  if (logodaKullanilanKodlar === null && logoKartAynasi === null) return sira;
  const dolu = (n: number): Promise<boolean> => logodaKullanilanKodMu(db, katalogStokKodu(onek, n));
  for (let atlanan = 0; await dolu(sira); atlanan += 1) {
    if (atlanan >= LOGO_KOD_ATLAMA_EN_COK) {
      throw cakisma(`${onek} önekinde Logo'da art arda ${String(LOGO_KOD_ATLAMA_EN_COK)}'den çok dolu kod var; boş kod bulunamadı. Logo'daki kodları kontrol edin.`);
    }
    sira = await s.katalogSiraAl(db, onek);
  }
  return sira;
}

// Yeni kart ve taslakta tür değişimi: önek ekranın kodundan (yalnız standart biçim), sıra sunucudan; boşalan eski kod yeniden verilmez.
// Firma kodu ayarlıysa firma kodlu türün (varsayılan mamul ve yarı mamul) önekini ayar verir; ekranın gönderdiği önek yok sayılır.
async function yeniStokKodu(
  db: Db, gelenKod: string | null, tur: string, firma: string | null = null,
): Promise<{ onek: string; sira: number; stokKodu: string }> {
  const firmaOneki = katalogFirmaOneki(await firmaliGenel(db, firma), tur);
  if (firmaOneki) {
    const sira = await logoyuAtlayanSira(db, firmaOneki);
    return { onek: firmaOneki, sira, stokKodu: katalogStokKodu(firmaOneki, sira) };
  }
  const onek = katalogKodOneki(gelenKod);
  if (!onek) throw dogrulama('Stok kodu öneki tür-grup-sıra biçiminde olmalı (ör. HM-PAS-00001); kodu sunucu verir.', 'kayit.com.kod');
  if (!katalogOnekiTureUyarMi(onek, tur)) throw dogrulama('Stok kodu öneki malzeme türüne uymuyor.', 'kayit.com.kod');
  const sira = await logoyuAtlayanSira(db, onek);
  return { onek, sira, stokKodu: katalogStokKodu(onek, sira) };
}

// Servis bu kuralları yazmadan önce de denetler; kısıt yalnız eşzamanlı yazmada ya da servisi atlayan yolda tetiklenir.
// Anahtar dizini: iki kişi aynı malzemeyi aynı anda açarsa ön denetim kaydedilmemiş kartı göremez, kaybeden buraya düşer.
const KART_KISITLARI = {
  malzeme_katalog_karti_anahtar_tek: {
    ileti: 'Bu malzemenin kartı az önce başka biri tarafından açıldı. Listeyi yenileyip mevcut kartı kullan ya da gerekçe yaz.',
    alan: 'ozet.benzersiz_anahtar',
  },
  malzeme_katalog_karti_tedarikci_firma: { ileti: 'Kartın tedarikçi firması bulunamadı; tedarikçiyi yeniden seçin.', alan: 'kayit.com.tedId' },
  malzeme_katalog_karti_sahip_firma: { ileti: 'Malzemenin sahibi olan müşteri bulunamadı; müşteriyi yeniden seçin.', alan: 'kayit.g.sahipId' },
  malzeme_katalog_karti_dort_goz: 'Dört göz açıkken kartı onaya gönderen kişi onaylayamaz.',
  malzeme_katalog_karti_degismez: 'Kartın türü ve stok kodu yalnız hiç aktif olmamış taslakta değişir.',
} as const;

// Stok malzemeleri ithal eder, ters yön olmaz: kartın stokta miktarı, başka müşterinin işine ayrılmış miktarı ve lotlarının sahibi
// kablolamadan gelir. baskaninLotu: eldeki, sahibi başka yazılı lot. lotsuz: sahibi yazılamayacak miktar.
export interface KartSahibiEngeli { stokta: boolean; tersEmirler: readonly string[]; baskaninLotu: string | null; lotsuz: boolean }
export type KartSahibiEngeliCozucusu = (db: Db, kartNo: number, yeniSahip: number | null) => Promise<KartSahibiEngeli>;
let kartSahibiEngeli: KartSahibiEngeliCozucusu | null = null;
export function kartSahibiEngeliCozucusuKaydet(c: KartSahibiEngeliCozucusu): void { kartSahibiEngeli = c; }
// Bütün miktarı müşterinin olan kart bizim malı da alabilir hâle gelince eldeki lotların sahibi artık kartta yazmaz: lotlara yazılır.
export type LotSahibiYazicisi = (db: Db, kartNo: number, sahipFirmaId: number, kisiId: number) => Promise<void>;
let lotSahibiYaz: LotSahibiYazicisi | null = null;
export function lotSahibiYazicisiKaydet(y: LotSahibiYazicisi): void { lotSahibiYaz = y; }

async function kartSahibiniDenetle(db: Db, kullanici: Kullanici, kayitli: s.KatalogKartiSatiri | null, sahipler: readonly SahipDenetimi[]): Promise<void> {
  const eskiFirma = kayitli === null ? null : kartSahipFirmaId(kayitli.kayit);
  for (const [i, x] of sahipler.entries()) {
    // Kayıtlı sahip değişmeden kalıyorsa firma sonradan pasif olsa da kart yeniden kaydedilir.
    if (x.firmaId !== null && x.firmaId !== eskiFirma) {
      const firma = await firmaOzeti(db, x.firmaId);
      if (!firma) throw dogrulama('Malzemenin sahibi olan müşteri bulunamadı; müşteriyi yeniden seçin.', 'kayit.g.sahipId');
      if (!firma.aktif || !musteriOlabilirMi(firma.tur)) throw dogrulama(`${firma.ad} aktif bir müşteri değil; Müşteriler ve Tedarikçiler'de müşteri olarak açılmış aktif firmayı seçin.`, 'kayit.g.sahipId');
    }
    if (kayitli === null || !x.tekSahipDegisti) continue;
    if (kartSahibiEngeli === null) throw new Error('Kart sahibi bağı kurulmamış (sunucu/kablolama/malzemeler.ts).');
    const engel = await kartSahibiEngeli(db, kayitli.no, x.tekSahip);
    if (engel.tersEmirler.length > 0) {
      throw cakisma(`Bu malzeme başka müşterinin işine ayrılmış: ${engel.tersEmirler.slice(0, 5).join(', ')}. Önce ayırmayı kaldırın, sonra sahibini değiştirin.`);
    }
    if (engel.baskaninLotu !== null) throw cakisma(`${engel.baskaninLotu} lotunun sahibi başka müşteri olarak yazılı. Lot elden çıkmadan kart tek müşteriye verilemez.`);
    if (x.birlikte && engel.lotsuz) {
      throw cakisma('Bu malzemenin lotsuz stoğu var; kimin olduğu lota yazılamaz. Önce "Müşteriye iade" çıkışını yazın, sonra mal kabulle yeniden girin.');
    }
    if (!engel.stokta || x.ilkYazim) continue;
    // Talebin önerdiği kart (i > 0) onaylanınca yeniden denetlenir; yetki o zaman onaylayandan aranır.
    if (i === 0 && !kullanici.islemler.includes('malzemeler.onayla')) throw yetkiYok('Stokta miktarı olan malzemenin sahibini yalnız malzeme kartını onaylayan değiştirir.');
    if (x.neden.length < SAHIP_NEDENI_EN_AZ) {
      throw dogrulama(x.eskiSahip === null && x.tekSahip !== null ? 'Stokta duran miktar, bizim olan da, bu müşterinin sayılacak; seçimi geri alsanız da öyle kalır. Nedenini yazın.'
        : 'Stokta miktarı olan malzemenin sahibi değişiyor; nedenini yazın.', 'kayit.g.sahipNedeni');
    }
  }
  const [x] = sahipler;
  if (kayitli === null || x === undefined || !x.birlikte || x.eskiSahip === null) return;
  if (lotSahibiYaz === null) throw new Error('Lot sahibi bağı kurulmamış (sunucu/kablolama/malzemeler.ts).');
  await lotSahibiYaz(db, kayitli.no, x.eskiSahip, kullanici.id);
}

// Verilen kartlardan bütün miktarı müşterinin olanlar: kart numarası -> müşteri firma. Kendi malımızın da durabildiği ya da sahibi
// yazılmamış kart haritada yoktur. `kilitle` kartı işlem sonuna kadar paylaşımlı tutar: sahibi o sırada değişemez.
export async function musterininKartlari(db: Db, nolar: readonly number[], kilitle = false): Promise<Map<number, number>> {
  const benzersiz = [...new Set(nolar)].sort((a, b) => a - b);
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.kartSahipleri(db, benzersiz, kilitle)).flatMap((k) => {
    const sahip = kartinTekSahibi(k);
    return sahip === null ? [] : [[k.no, sahip] as const];
  }));
}
// Mal kabulün sorusu: kartta müşteri malzemesi seçili mi, bütün miktarı kimin, sahibi yazılı mı. Kart işlem sonuna kadar paylaşımlı kilitlenir:
// seçimi o sırada değişemez, girenin sahibi boşta kalmaz.
export interface KartSahipligi { musteriMalzemesi: boolean; tekSahip: number | null; sahip: number | null }
export async function kartSahiplikleri(db: Db, nolar: readonly number[]): Promise<Map<number, KartSahipligi>> {
  return new Map((await s.kartSahipleri(db, [...new Set(nolar)].sort((a, b) => a - b), true))
    .map((k) => [k.no, { musteriMalzemesi: musteriMalzemesiMi(k.tedarik), tekSahip: kartinTekSahibi(k), sahip: k.sahipFirmaId }]));
}
// Sahibi yazılı, bütün miktarı müşterinin olan kartların hepsi.
export async function musteriKartlari(db: Db): Promise<Map<number, number>> {
  return musterininKartlari(db, await s.sahipliKartNolari(db));
}
// Hem bizim hem müşterinin malı durabilen kartlar: mal kabul kimin olduğunu sorar. Sahibi yazılmamış olabilir (null).
export async function birlikteKartlar(db: Db, nolar: readonly number[]): Promise<Map<number, number | null>> {
  return new Map((await s.kartSecimleri(db, nolar)).flatMap((k) => (musteriMalzemesiMi(k.tedarik) && kartinTekSahibi(k) === null ? [[k.no, k.sahipFirmaId] as const] : [])));
}
export async function kartMusterileri(db: Db): Promise<{ id: number; ad: string; kod: string | null }[]> {
  const sahipler = new Set((await s.sahipFirmalar(db)));
  return (await tumFirmalar(db)).filter((f) => sahipler.has(f.id) || (f.aktif && musteriOlabilirMi(f.tur)))
    .map((f) => ({ id: f.id, ad: f.ad, kod: f.kod })).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
}

function kayitBirimDonusumu(kayit: Record<string, unknown>): BirimDonusumu | null {
  const d = kartBirimDonusumu(kayit);
  return d === null || 'mesaj' in d ? null : d;
}

export async function katalogKartiKaydet(
  db: Db, kullanici: Kullanici, kimlik: string, g: z.output<typeof katalogKartiKaydetGovdesi>,
  // 5370: toplu göndermede bütün kartların talep damgası ortaktır; görevleri ve tek e-postayı sonda çağıran yazar.
  toplu?: { t: number },
): Promise<KatalogKartiKaydetCevabi> {
  if (g.kayit['id'] !== kimlik) throw dogrulama('Kartın kimliği adresle aynı olmalı.', 'kayit.id');
  const com = g.kayit['com'];
  if (com === null || typeof com !== 'object' || Array.isArray(com)) throw dogrulama('Kartın ortak alanları (com) nesne olmalı.', 'kayit.com');
  const alanlar = katalogKaydiAlanlari(g.kayit, g.ozet);
  if ('alan' in alanlar) throw dogrulama(alanlar.mesaj, alanlar.alan);
  const { tur, onayDurumu: yeniDurum, hizmetYonu } = alanlar;
  const kayitli = await s.katalogKartiKilitle(db, kimlik);
  if (kayitli && !katalogSurumUyarMi(kayitli.surum, g.surum)) {
    throw cakisma('Bu kartı başka biri değiştirdi; listeyi yenileyip yeniden dene.', { stokKodu: kayitli.stokKodu, surum: kayitli.surum });
  }
  if (!kayitli && g.surum !== null) throw bulunamadi('Malzeme kataloğu kartı bulunamadı.');
  // Tür yalnız hiç aktif olmamış taslakta değişir (kayıtlı durum esastır; aynı yazımda taslaktan çıkış serbest) ve yeni kod alır.
  // Kodu sunucu verir: gelen kod yalnız hiç aktif olmamış taslakta öneki için okunur (Kural 1a), sayısı hiç okunmaz; öteki durumlarda kayıtlı kod kalır.
  const turDegisti = kayitli !== null && kayitli.tur !== tur;
  if (kayitli && turDegisti && !katalogKodDegisebilirMi(kayitli.onayDurumu, kayitli.aktifOlmus)) {
    throw gecersiz('Kartın türü ve stok kodu yalnız hiç aktif olmamış taslakta değişir.');
  }
  // 3631 (Risk S1): Logo kaydı (eşlemesi) olan kartın kodu taslakta da değişmez; eşleme eski kodda kalır, belgeler Logo'da başka kayıtla eşleşir.
  if (kayitli?.logoKayitNo && turDegisti) throw gecersiz('Logo\'dan alınan kartın türü değişmez; kodu Logo eşlemesinde yaşıyor.');
  if (kayitli && kayitli.hizmetYonu !== hizmetYonu && !katalogKodDegisebilirMi(kayitli.onayDurumu, kayitli.aktifOlmus)) {
    throw gecersiz('Hizmet kartının yönü yalnız hiç aktif olmamış taslakta değişir; öteki yön için yeni kart açın.');
  }
  if (kayitli && kartRotaIcerigiDegistiMi(kayitli.kayit, g.kayit) && await rotasiVarMi(db, kayitli.no)) throw cakisma(ROTALI_KART_ILETISI);
  const tanimHatasi = hammaddeTanimHatasi(kayitli?.kayit ?? null, g.kayit);
  if (tanimHatasi) throw dogrulama(tanimHatasi.mesaj, tanimHatasi.alan);
  const olcuHatasi = hammaddeOlcuHatasi(kayitli?.kayit ?? null, g.kayit);
  if (olcuHatasi) throw dogrulama(olcuHatasi, 'kayit.dims');
  // 323 b: alış birimi, stok birimi gibi (SH4 a) yalnız yeni ya da değişmişse listede aranır.
  for (const { onek, donusum } of kartBirimDonusumleri(g.kayit)) {
    if (donusum === null) continue;
    if ('mesaj' in donusum) throw dogrulama(donusum.mesaj, onek + donusum.alan);
    const eski = kayitli ? kartBirimDonusumu(kayitli.kayit) : null;
    if ((eski === null || 'mesaj' in eski || eski.alisBirimi !== donusum.alisBirimi) && !(await s.birimSecilebilirMi(db, donusum.alisBirimi))) {
      throw dogrulama(`"${donusum.alisBirimi}" birim listesinde yok; Ayarlar'daki birim listesinden seçin.`, `${onek}alisBirimi`);
    }
  }
  // Madde 6 ve TM3: hizmet ve ticari mal reçete bileşeni ya da operasyon sarfı olamaz.
  const yasakBilesenler = await s.katalogBilesenOlamayanKodlar(db, kartBilesenKimlikleri(g.kayit));
  if (yasakBilesenler.length) throw gecersiz(`Hizmet ve ticari mal kartı reçeteye ya da operasyon sarfına girmez: ${yasakBilesenler.join(', ')}.`);
  // Kart #466: yeni seçilen tedarikçi Müşteriler ve Tedarikçiler'de aktif bir tedarikçi firma olmalı (aramanın süzgeci); kayıtlı bağ değişmeden
  // kalıyorsa firma sonradan pasif olsa da kart yeniden kaydedilir.
  for (const tedId of kartTedarikciKimlikleri(g.kayit)) {
    if (tedId === 'gecersiz') throw dogrulama('Tedarikçi firma kimliği geçersiz.', 'kayit.com.tedId');
    if (!tedarikciDegistiMi(kayitli?.kayit ?? null, tedId)) continue;
    const firma = await firmaOzeti(db, tedId);
    if (!firma) throw gecersiz('Seçilen tedarikçi firma finansta bulunamadı.');
    if (!firma.aktif || !tedarikciOlabilirMi(firma.tur)) throw gecersiz(`${firma.ad} aktif bir tedarikçi firma değil; Müşteriler ve Tedarikçiler sayfasında tedarikçi olarak açılmış aktif firmayı seçin.`);
  }
  const sahipler = kartSahipDenetimleri(kayitli?.kayit ?? null, g.kayit, tur, yeniDurum);
  if (!Array.isArray(sahipler)) throw dogrulama(sahipler.mesaj, sahipler.alan);
  await kartSahibiniDenetle(db, kullanici, kayitli, sahipler);
  // 885 a: ölçü aleti yalnız demirbaşa bağlanır ve Kalibrasyon'da kayıtlı olmalıdır (talebin önerdiği bağ da). Kullanım dışı alet de bağlanır;
  // kart aletin durumunu gösterir.
  for (const no of kartAletNolari(g.kayit)) {
    if (no === 'gecersiz') throw dogrulama('Ölçü aleti numarası geçersiz.', 'kayit.g.aletNo');
    if (tur !== 'demirbas') throw dogrulama('Ölçü aleti yalnız demirbaş kartına bağlanır.', 'kayit.g.aletNo');
    if (!(await aletNoIleGetir(db, no))) throw dogrulama(`"${no}" numaralı ölçü aleti Kalibrasyon'da yok.`, 'kayit.g.aletNo');
  }
  // Malzeme denetimi 1/5: yeni ya da değişen kategori listede açık olmalı; ekran bu alanla kategori açmaya yönlendirir.
  for (const kat of denetlenecekKategoriler(g.kayit, tur, kayitli)) {
    if (!(await s.kategoriAcikMi(db, tur, kat))) {
      throw dogrulama(`"${kat}" kategorisi listede yok ya da kapalı; listedeki bir kategoriyi seçin ya da kategoriyi Malzeme ayarlarından açın.`, 'kayit.g.kat');
    }
  }
  const yerlilikHatasi = kartYerlilikHatasi(g.kayit, tur);
  if (yerlilikHatasi) throw dogrulama(yerlilikHatasi, 'kayit.g.yerlilik');
  const malzemeAyari = await katalogMalzemeAyari(db);
  const zorunluEksigi = kartZorunluAlanEksigi(kayitli, g.kayit, tur, malzemeAyari);
  if (zorunluEksigi) throw dogrulama(zorunluEksigi.mesaj, zorunluEksigi.alan);
  const dortGozAcik = await dortGozAcikMi(db);
  // Türün varsayılan anahtarını sunucu ekranın kuralıyla kurar (B11); yalnız hizmette ekranınki kalır. Türün çakışma alanı seçiliyse
  // geçerli anahtar o alanlardan kurulur (MKK-16). Kuraldan önce anahtarı kurulamayan içerikle kaydolmuş kart (ör. ölçüsüz hammadde)
  // kayıtlı anahtarını korur: eski kayıt kilitlenmez.
  const cakismaAlanlari = katalogCakismaAlanlari(malzemeAyari, tur);
  const sunucuAnahtari = katalogSunucuAnahtari(tur, g.kayit);
  const eskiAnahtar = kayitli && kayitli.tur === tur && !cakismaAlanlari && !yerTutucuAnahtarMi(kayitli.benzersizAnahtar) ? kayitli.benzersizAnahtar : null;
  const anahtarKur = (k: Record<string, unknown>) => (cakismaAlanlari ? katalogKuralAnahtari(tur, cakismaAlanlari, k) : katalogSunucuAnahtari(tur, k) ?? null);
  const tipsizKayit = katalogTipsizKaydi(tur, g.kayit);
  const tipsizAnahtar = tipsizKayit && anahtarKur(tipsizKayit);
  const varsayilanAnahtar = sunucuAnahtari === undefined ? g.ozet.benzersiz_anahtar?.trim() || null
    : tipsizAnahtar !== null && tipsizAnahtar === eskiAnahtar ? eskiAnahtar : sunucuAnahtari ?? eskiAnahtar;
  const guncelAnahtar = anahtarKur(g.kayit);
  const anahtar = !cakismaAlanlari ? varsayilanAnahtar : tipsizAnahtar !== null && tipsizAnahtar === kayitli?.benzersizAnahtar ? tipsizAnahtar : guncelAnahtar;
  // Ekranın değişiklik talebi uygulanınca `mukerrerOnay` düşer (`talepOlustur`); anahtar aynıysa kayıtlı gerekçe korunur,
  // yoksa gerekçeli mükerrer kart bir daha güncellenemezdi.
  const gerekce = g.ozet.mukerrer_gerekcesi?.trim() || (kayitli && kayitli.benzersizAnahtar === anahtar ? kayitli.mukerrerGerekcesi : null) || null;
  const onaylar = kullanici.islemler.includes('malzemeler.onayla');
  const gelen = { kayit: g.kayit, benzersizAnahtar: anahtar, mukerrerGerekcesi: gerekce };
  const onaysizIcerikDegisti = kayitli ? katalogIcerigiDegistiMi(kayitli, gelen, false) : false;
  const onceki = kayitli?.onayDurumu ?? null;
  const gonderildi = yeniDurum === 'onayda' && (onceki !== 'onayda' || onaysizIcerikDegisti);
  const kim = { by: kullanici.id, byAd: (await kisiAdlari(db, [kullanici.id])).get(kullanici.id) ?? kullanici.ad, t: toplu?.t ?? Date.now() };
  const talepOnaylandi = onceki === 'aktif' && yeniDurum === 'aktif' && onaysizIcerikDegisti
    && !katalogTalepYokMu(kayitli?.kayit ?? {}) && katalogTalepYokMu(g.kayit);
  if (!katalogTalepBicimiGecerliMi(g.kayit)) throw dogrulama('Değişiklik talebinin önerilen içeriği (yeni) nesne olmalı.', 'kayit.talep.yeni');
  if (talepOnaylandi && kayitli) {
    const uygulamaHatasi = katalogTalepUygulamaDenetle(kayitli.kayit, g.kayit);
    if (uygulamaHatasi) throw uygulamaHatasi.kod === 'CAKISMA' ? cakisma(uygulamaHatasi.mesaj) : gecersiz(uygulamaHatasi.mesaj);
  }
  const gecmisHatasi = katalogGecmisiDenetle(kayitli?.kayit ?? null, g.kayit);
  if (gecmisHatasi) throw gecmisHatasi.kod === 'YETKI_YOK' ? yetkiYok(gecmisHatasi.mesaj) : dogrulama(gecmisHatasi.mesaj, 'kayit.rev');
  const talepHatasi = katalogTalepDenetle(kayitli?.kayit ?? null, g.kayit, kullanici.id, onaylar);
  if (talepHatasi) throw yetkiYok(talepHatasi);
  const aletNo = kartAletNo(g.kayit);
  const alet = aletNo === null ? null : await aletNoIleGetir(db, aletNo);
  const kayit = kartAletNoYaz(eskiKalibrasyonAlanlariniKoru(katalogGecmisiniBas(
    kayitli?.kayit ?? null,
    katalogTalebiBas(
      katalogOnayiBas({ kayit: g.kayit, kayitli: kayitli?.kayit ?? null, onceki, yeni: yeniDurum, gonderildi, talepOnaylandi, kim }),
      kayitli?.kayit ?? null, kim,
    ),
    kim,
  ), kayitli?.kayit ?? null), alet?.no ?? null);
  const onayAkisiAcik = katalogOnayAkisiAcikMi(await katalogGenelAyari(db));
  const hata = katalogGecisiDenetle({
    onceki, yeni: yeniDurum, islemler: kullanici.islemler, kisiId: kullanici.id,
    acanKisiId: kayitli?.acanKisiId ?? null, gonderenKisiId: kayitli?.gonderenKisiId ?? null, dortGozAcik,
    onayAkisiAcik,
    icerikDegisti: kayitli ? katalogIcerigiDegistiMi(kayitli, { ...gelen, kayit }, true) : false, onaysizIcerikDegisti,
    hicOnaylanmadi: kayitli ? katalogHicOnaylanmadiMi(kayitli.kayit) : true,
  });
  if (hata) throw hata.kod === 'YETKI_YOK' ? yetkiYok(hata.mesaj) : gecersiz(hata.mesaj);
  const dortGozEngeli = kayitli && talepDortGozEngeli({ kayitli: kayitli.kayit, talepOnaylandi, kisiId: kullanici.id, dortGozAcik, onayAkisiAcik });
  if (dortGozEngeli) throw yetkiYok(dortGozEngeli);
  if (kayitli && !smartesKoduEtkinMi(kayitli.onayDurumu) && smartesKoduEtkinMi(yeniDurum)) await smartesKoduEngeli(db, kimlik);
  if (gonderildi || (yeniDurum === 'aktif' && onceki !== 'aktif')) {
    const eksik = katalogOnayEksigi(kayit, malzemeAyari, tur, g.ozet.uygulanmayan_zorunlu ?? []);
    if (eksik) throw dogrulama(eksik.mesaj, eksik.alan);
  }
  // MKL-3: Logo'ya gitmiş kartın birimi değişmez (stok kodu ve tür aktif kilidinde; üçünü tetikleyici de tutar).
  const birimDegisimi = kayitli ? stokBirimiDegisimi(kayitli.kayit, kayit) : null;
  if (kayitli?.logoKayitNo && (birimDegisimi || logoBirimiDegistiMi(kayitli.kayit, kayit))) throw gecersiz('Logo\'ya gönderilmiş kartın birimi değişmez.');
  if (kayitli && birimDegisimi) await birimKilidiDenetle(db, kullanici, kayitli, birimDegisimi);
  // SH4 a: yeni kart ya da birimi değişen kart yalnız listedeki seçilebilir birimi alır; birimi değişmeyen eski kart olduğu gibi kaydedilir.
  const birim = kartBirimi(kayit);
  if (birim !== null && (!kayitli || kartBirimi(kayitli.kayit) !== birim) && !(await s.birimSecilebilirMi(db, birim))) {
    throw gecersiz(`"${birim}" birim listesinde yok; Ayarlar'daki birim listesinden seçin.`);
  }
  if (!cakismaAlanlari && !anahtar && katalogAnahtarZorunluMu(tur)) throw dogrulama('Bu malzeme türünde benzersiz anahtar zorunludur.', 'ozet.benzersiz_anahtar');
  if (mukerrerGerekcesiKisaMi(gerekce, kayitli?.mukerrerGerekcesi ?? null)) throw dogrulama(MUKERRER_GEREKCE_ILETISI, 'ozet.mukerrer_gerekcesi');
  if (anahtar && !gerekce && yeniDurum !== 'pasif') {
    const aranan = tipsizAnahtar === null ? [anahtar] : [...new Set([guncelAnahtar ?? anahtar, tipsizAnahtar])];
    const ayni = (await s.katalogAyniAnahtarli(db, aranan, kimlik))
      .filter((k) => k.anahtar !== tipsizAnahtar || guncelAnahtar === tipsizAnahtar || anahtarKur(k.kayit) === guncelAnahtar)
      .map((k) => ({ kimlik: k.kimlik, stokKodu: k.stokKodu }));
    if (ayni.length) throw cakisma(`Bu malzemenin kartı zaten var: ${ayni.map((k) => k.stokKodu).join(', ')}. Mevcut kartı kullan ya da gerekçe yaz.`, { kartlar: ayni });
  }
  const gkk = katalogGkkAyari(tur, g.ozet.gkk_gerekli);
  if ('hata' in gkk) throw dogrulama(gkk.hata, 'ozet.gkk_gerekli');
  const onaylandi = yeniDurum === 'aktif' && kayitli?.onayDurumu !== 'aktif';
  const yazim: s.KatalogKartiYazimi = {
    kimlik, tur: tur, hizmetYonu, benzersizAnahtar: anahtar, varsayilanAnahtar, mukerrerGerekcesi: gerekce, onayDurumu: yeniDurum, kayit,
    kisiId: kullanici.id, gonderenKisiId: gonderildi ? kullanici.id : kayitli?.gonderenKisiId ?? null,
    onaylayanKisiId: onaylandi ? kullanici.id : null, onaylandi, dortGozsuz: onaylandi && !dortGozAcik,
    logoAdGuncellemesi: !!kayitli?.logoKayitNo
      && (logoAdiDegistiMi(kayitli.kayit, kayit) || logoAciklamasiDegistiMi(kayitli.aciklamalar, katalogAciklamalari(g.ozet))),
    agirlik: katalogAgirlikAlanlari(tur, g.ozet),
    netAgirlikKg: katalogNetAgirlikKg(tur, kayit),
    tedarikciFirmaId: kartTedarikciFirmaId(kayit),
    sahipFirmaId: kartSahipFirmaId(kayit),
    olcuAletiId: alet?.id ?? null,
    aciklamalar: katalogAciklamalari(g.ozet),
    birimDonusumu: kayitBirimDonusumu(kayit),
    gkk,
  };
  // Firma kodlu türde önek ayardan gelir, gelen kod okunmaz.
  const onekDegisti = kayitli !== null && !kayitli.logoKayitNo && !turDegisti && katalogFirmaOneki(await firmaliGenel(db), tur) === null
    && katalogYeniOnek({ durum: kayitli.onayDurumu, aktifOlmus: kayitli.aktifOlmus, kayitliOnek: kayitli.onek, tur, gelenKod: alanlar.stokKodu }) !== null;
  let r: { stokKodu: string; surum: number };
  if (kayitli && !turDegisti && !onekDegisti) {
    r = await kisitKorumali(KART_KISITLARI, () => s.katalogKartiGuncelle(db, yazim, null));
  } else {
    // 3399 a: yeni kartta ve tür değişiminde seçilen firma kodu (boşsa varsayılan) firma kodlu türün önekidir; kayıtlı kartın kodu değişmez.
    const firma = await firmaKoduSecimi(db, kartFirmaKodu(kayit), 'kayit.com.firmaKodu', onekFirmaKodu(kayitli?.onek ?? null));
    const { onek, sira, stokKodu } = await yeniStokKodu(db, alanlar.stokKodu, tur, firma);
    r = kayitli
      ? await kisitKorumali(KART_KISITLARI, () => s.katalogKartiGuncelle(db, yazim, { tur: tur, onek, sira, stokKodu }))
      : await kisitKorumali(KART_KISITLARI, () => s.katalogKartiEkle(db, yazim, onek, sira));
  }
  // Taslak ve onaydaki kart sete aday değildir, gönderilen kartın değişiklik talebi olmaz: aşağıdakilerin hiçbiri toplu göndermede gerekmez.
  if (toplu !== undefined) return { id: kimlik, stok_kodu: r.stokKodu, surum: r.surum };
  // 3572 a (K5): hammadde kartı değişince setlerin uyan sayısı tazelenir.
  if (tur === 'hammadde' || kayitli?.tur === 'hammadde') await setSayilariniTazele(db);
  // 4596 D2: kart onaylanınca onu bekleyen işler (açılış sayımının bekleyen palet satırları) aynı işlemde yazılır.
  if (onaylandi && kayitli) await kartOnayiDinleyicisi(db, kullanici, kayitli.no);
  await kartOnayiBildir(db, {
    kimlik, stokKodu: r.stokKodu, ad: katalogKartAdi(kayit), gonderildi, onceki, yeni: yeniDurum,
    geriCekildi: katalogGeriCekildiMi(kayit), neden: katalogRetNedeni(kayit), gonderenKisiId: kayitli?.gonderenKisiId ?? null, kisiId: kullanici.id,
    oncekiTalepAni: kayitli === null ? null : onayTalebiAni(kayitli.kayit),
  });
  await talepGoreviniYaz(db, { kimlik, stokKodu: r.stokKodu, ad: katalogKartAdi(kayit), kisiId: kullanici.id, gorev: katalogTalepGorevi(kayitli?.kayit ?? null, kayit, kim) });
  const talepSonucu = katalogTalepSonucu(kayitli?.kayit ?? null, kayit, talepOnaylandi);
  if (talepSonucu !== null) {
    const { sonuc, acanKisiId, neden } = talepSonucu;
    const ad = katalogKartAdi(kayit);
    await bildirimGonder(db, {
      tur: `malzemeler.degisiklik-talebi-${sonuc}`, kayitNo: r.stokKodu, baslik: `Değişiklik talebin ${sonuc === 'onaylandi' ? 'onaylandı' : 'reddedildi'}: ${r.stokKodu}`,
      metin: kararMetni(ad === null ? r.stokKodu : `${r.stokKodu} · ${ad}`, neden), yol: `/malzemeler?kart=${encodeURIComponent(kimlik)}`, kaynakKimlik: talepKaynagi(kimlik),
      kisiler: [acanKisiId], haric: kullanici.id,
    });
  }
  return { id: kimlik, stok_kodu: r.stokKodu, surum: r.surum };
}

// MLZ-5 a: onaya gönderilen kart onaycılara, reddedilen kart gönderene bildirilir; onaydan çıkan kartın bekleyen bildirimi kapanır; yazımla aynı transaction'da (ADR 0006).
// Onay bildirimi kartı açar (`?kart=`, 3431 a). Kaynak kimlik kartın kimliğidir; okunmamış bildirim yinelenmez.
async function kartOnayiBildir(db: Db, g: {
  kimlik: string; stokKodu: string; ad: string | null; gonderildi: boolean; onceki: string | null; yeni: string;
  geriCekildi: boolean; neden: string | null; gonderenKisiId: number | null; kisiId: number; oncekiTalepAni: number | null;
}): Promise<void> {
  if (!g.gonderildi && g.onceki !== 'onayda') return;
  const metin = g.ad ? `${g.stokKodu} · ${g.ad}` : g.stokKodu;
  const no = await s.kartNoKimlikle(db, g.kimlik);
  const ozellik = no === null ? undefined : (await malzemeOzellikleri(db, [no])).get(no);
  const eposta = { ayrinti: { islemYapan: (await kisiAdlari(db, [g.kisiId])).get(g.kisiId) ?? null, kalemler: kartEpostaKalemi(g.stokKodu, g.ad, ozellik) } };
  // Onaydan çıkan kart (onay, ret, geri çekme) artık onay beklemez: açık bildirimi bütün onaycılarda kapanır.
  if (g.onceki === 'onayda' && g.yeni !== 'onayda') {
    await onayEpostasiniDevret(db, g);
    const sonuc = g.yeni === 'aktif' ? 'onaylandi' : g.yeni === 'taslak' && !g.geriCekildi ? 'reddedildi' : 'geri-cekildi';
    await bildirimKapat(db, { tur: 'malzemeler.kart-onay-bekliyor', kaynakKimlik: g.kimlik, karar: { sonuc, kisiId: g.kisiId } });
  }
  if (g.gonderildi) {
    // Onay beklerken düzenlenen kart yeni damga alıp gruptan ayrılır; ortak e-posta kalanlarla gider, görev yenilenir ki kartın kendi e-postası olsun.
    if (g.onceki === 'onayda' && await onayEpostasiniDevret(db, g)) {
      await bildirimKapat(db, { tur: 'malzemeler.kart-onay-bekliyor', kaynakKimlik: g.kimlik, karar: { sonuc: 'geri-cekildi', kisiId: g.kisiId } });
    }
    await onayGoreviAc(db, g, { eposta });
  }
  // Geri çekme (ret damgasında `geri`) ret değildir; gönderen kendi kartını taslağa aldıysa `haric` onu düşürür.
  if (g.onceki === 'onayda' && g.yeni === 'taslak' && !g.geriCekildi && g.gonderenKisiId !== null) {
    await bildirimGonder(db, {
      tur: 'malzemeler.kart-reddedildi', kayitNo: g.stokKodu, baslik: `Malzeme kartın reddedildi: ${g.stokKodu}`, metin: kararMetni(metin, g.neden),
      yol: `/malzemeler?kart=${encodeURIComponent(g.kimlik)}`, kaynakKimlik: g.kimlik,
      kisiler: [g.gonderenKisiId], haric: g.kisiId, eposta,
    });
  }
  // 3478: onaylanan kart onaya göndereni haberdar eder (olay varsayılan kapalı).
  if (g.onceki === 'onayda' && g.yeni === 'aktif' && g.gonderenKisiId !== null) {
    await bildirimGonder(db, {
      tur: 'malzemeler.kart-onaylandi', kayitNo: g.stokKodu, baslik: `Malzeme kartın onaylandı: ${g.stokKodu}`, metin, yol: `/malzemeler?kart=${encodeURIComponent(g.kimlik)}`, kaynakKimlik: g.kimlik,
      kisiler: [g.gonderenKisiId], haric: g.kisiId, eposta,
    });
  }
}

const onayGoreviAc = (db: Db, k: { kimlik: string; stokKodu: string; ad: string | null; kisiId: number }, ek: { eposta: EpostaEki; epostaYok?: boolean }): Promise<number> =>
  bildirimGonder(db, {
    tur: 'malzemeler.kart-onay-bekliyor', kayitNo: k.stokKodu, baslik: `Onay bekleyen malzeme kartı: ${k.stokKodu}`, metin: k.ad ? `${k.stokKodu} · ${k.ad}` : k.stokKodu,
    yol: `/malzemeler?kart=${encodeURIComponent(k.kimlik)}`, kaynakKimlik: k.kimlik, haric: k.kisiId,
    alanlar: olayAlanlari('malzemeler.kart-onay-bekliyor', { stok_kodu: k.stokKodu }), ...ek,
  });

type OnayGrubuKarti = Awaited<ReturnType<typeof s.onayGrubu>>[number];
async function onayGrubuAyrintisi(db: Db, kartlar: readonly OnayGrubuKarti[], gonderenKisiId: number) {
  const ozellikler = await malzemeOzellikleri(db, kartlar.map((k) => k.no));
  return {
    varyant: 'toplu', islemYapan: (await kisiAdlari(db, [gonderenKisiId])).get(gonderenKisiId) ?? null,
    kalemler: { basliklar: KART_EPOSTA_BASLIKLARI, satirlar: kartlar.map((k) => kartEpostaSatiri(k.stokKodu, k.ad, ozellikler.get(k.no))) },
  };
}

// S6 (5370): topluca gönderilen kartın görevi kapanınca grubun gitmemiş e-postası (ilk gönderim, üst kademe) hâlâ bekleyen kartlardan
// birine geçer, kart listesi yeniden kurulur. Kilit: aynı grubun iki kartına aynı anda karar verilince e-posta kapanan karta geçip düşmesin.
async function onayEpostasiniDevret(db: Db, g: { kimlik: string; gonderenKisiId: number | null; oncekiTalepAni: number | null }): Promise<boolean> {
  if (g.gonderenKisiId === null || g.oncekiTalepAni === null) return false;
  await islemKilidiAl(db, 'malzeme-onay-grubu', g.gonderenKisiId);
  const kalan = (await s.onayGrubu(db, g.gonderenKisiId, g.oncekiTalepAni)).filter((k) => k.kimlik !== g.kimlik);
  if (kalan[0] === undefined) return false;
  await epostaDevret(db, {
    tur: 'malzemeler.kart-onay-bekliyor', grup: [g.kimlik, ...kalan.map((k) => k.kimlik)], yerine: kalan[0].kimlik, ayrinti: await onayGrubuAyrintisi(db, kalan, g.gonderenKisiId),
  });
  return true;
}

// 5370 (M6): taslaklar topluca onaya gider. Kart sunucudaki kaydından kurulur ve tek kartla aynı kaydetme yolundan, kendi kayıt noktasında
// geçer: biri reddedilince ötekiler kalmaz. Kilit sırası kimliktir; örtüşen iki istek birbirini kilitlemez. Görev kart başınadır, e-posta tektir.
export async function katalogKartlariniOnayaGonder(
  db: Db, kullanici: Kullanici, g: z.output<typeof katalogOnayaGonderGovdesi>,
): Promise<KatalogOnayaGonderCevabi> {
  if (!katalogOnayAkisiAcikMi(await katalogGenelAyari(db))) throw gecersiz('Onay akışı kapalı: taslak kart onaya gitmez, kendi sayfasından kullanıma açılır.');
  const istenen = new Map(g.kartlar.toReversed().map((k) => [k.kimlik, k]));
  const kim = { by: kullanici.id, byAd: (await kisiAdlari(db, [kullanici.id])).get(kullanici.id) ?? kullanici.ad, t: Date.now() };
  const sonuclar = new Map<string, KatalogOnayaGonderCevabi['kartlar'][number]>();
  for (const k of [...istenen.values()].sort((a, b) => (a.kimlik < b.kimlik ? -1 : 1))) {
    const kayitli = await s.katalogKartiKilitle(db, k.kimlik);
    const yaz = (neden: string | null) => { sonuclar.set(k.kimlik, { kimlik: k.kimlik, stok_kodu: kayitli?.stokKodu ?? null, gonderildi: neden === null, neden }); };
    const engel = kayitli === null ? 'Kart bulunamadı; silinmiş olabilir.' : topluOnayEngeli(kayitli.onayDurumu);
    if (kayitli === null || engel !== null) { yaz(engel); continue; }
    const r = await kayitNoktasi(db, () => katalogKartiKaydet(db, kullanici, k.kimlik, {
      kayit: katalogOnayaGonderilen(kayitli.kayit, kim), surum: k.surum,
      ozet: { benzersiz_anahtar: kayitli.benzersizAnahtar, mukerrer_gerekcesi: kayitli.mukerrerGerekcesi, uygulanmayan_zorunlu: k.uygulanmayan_zorunlu },
    }, { t: kim.t }));
    yaz(r.tamam ? null : r.hata.message);
  }
  const giden = await s.onayGrubu(db, kullanici.id, kim.t);
  const ozellikler = await malzemeOzellikleri(db, giden.map((k) => k.no));
  const toplu = giden.length > 1 ? { yol: '/malzemeler?onay=bekleyen', ayrinti: await onayGrubuAyrintisi(db, giden, kullanici.id) } : null;
  for (const [i, k] of giden.entries()) {
    const ayrinti = { islemYapan: kim.byAd, kalemler: kartEpostaKalemi(k.stokKodu, k.ad, ozellikler.get(k.no)) };
    await onayGoreviAc(db, { ...k, kisiId: kullanici.id }, { eposta: { ayrinti, ...(toplu === null ? {} : { toplu }) }, epostaYok: i > 0 });
  }
  return { kartlar: [...new Set(g.kartlar.map((k) => k.kimlik))].map((k) => sonuclar.get(k)!) };
}

// 4628 a: bekleyen değişiklik talebi onaycılara görevdir (Onaylar); talebi açan almaz. Kaynak kimliği kartınkinden ayrıdır: kartın onay görevi
// ayrı kapanır. Değişen talepte eski görev kapanıp yenisi açılır (onaycı son içeriği görür).
const talepKaynagi = (kimlik: string) => `${kimlik}:talep`;
async function talepGoreviniYaz(db: Db, g: { kimlik: string; stokKodu: string; ad: string | null; kisiId: number; gorev: KatalogTalepGorevi }): Promise<void> {
  if (g.gorev.kapat) {
    await bildirimKapat(db, {
      tur: 'malzemeler.degisiklik-talebi-bekliyor', kaynakKimlik: talepKaynagi(g.kimlik), ...(g.gorev.sonuc === null ? {} : { karar: { sonuc: g.gorev.sonuc, kisiId: g.kisiId } }),
    });
  }
  if (!g.gorev.ac) return;
  await bildirimGonder(db, {
    tur: 'malzemeler.degisiklik-talebi-bekliyor', kayitNo: g.stokKodu, baslik: `Değişiklik talebi onay bekliyor: ${g.stokKodu}`, metin: g.ad ? `${g.stokKodu} · ${g.ad}` : g.stokKodu,
    yol: `/malzemeler?kart=${encodeURIComponent(g.kimlik)}`, kaynakKimlik: talepKaynagi(g.kimlik), haric: g.kisiId,
  });
}

const LOGO_PASIF_KAPALI = 'Logo\'da kullanım dışı bırakma Sistem Ayarları\'nda kapalı ("Logo: silinen kartı Logo\'da kullanım dışı bırakma"); Logo\'ya gönderilmiş kart şimdi silinemez, pasife alın.';
// Silme denemesinin başarı işareti: kayıt noktası bununla geri döner, kart satırı kalır.
const DENEME_BITTI = gecersiz('Silme denemesi geri alındı.');

// TMI'nin Logo'da açtığı kart Logo'dan silinmez, Logo'da kullanım dışı bırakılır (2114-7): istek kuyruğa girer, kart o sürede pasiftir; Logo
// bağlantısı ya da kendi ayarı (3073 a, varsayılan kapalı) kapalıyken istek alınmaz. Logo onaylayınca kart iptal olur, reddederse pasif kalır (Logo işi, malzemeLogoPasifSonucu).
// "Al" ya da "Bağla" ile Logo'dan gelen kart Logo'nun kendi kartıdır (2114b yalnız TMI'nin gönderdiği kart içindir): silinince yalnız TMI'de
// iptal olur, Logo'ya istek yazılmaz. Hangisi olduğunu Logo bağlantısının gönderim izi söyler (çözücü yoksa istek yazılmaz).
// Kullanılmamış kart silinir (2114-1 a): katalogdan ve seçimlerden kalkar, satırı iptal olarak kalır (2114-3 a). Kullanımı
// başka modüllerin yabancı anahtarı bir silme denemesiyle söyler; aparat kapasitesi karta anahtarsız bağlı olduğundan ayrıca
// sorulur (yön malzemeler -> istasyonlar). Satır kaldığı için anahtarsız bağlar ve kayıtlardaki kart izi kopmaz.
export type LogoAcilisCozucusu = (db: Db, kartNo: number) => Promise<boolean>;
let logoAcilisi: LogoAcilisCozucusu | null = null;
export function logoAcilisCozucusuKaydet(c: LogoAcilisCozucusu): void { logoAcilisi = c; }

// 4359: kullanılan kart silinemeyince ret kartın nerede kullanıldığını söyler. Her modül kendi kullanımını disari.ts'ten verir; bağ
// sunucu/kablolama/malzemeler.ts'tedir. Okuma yalnız retten sonra yapılır (başarılı silme yavaşlamaz); her okuyucu kendi kayıt noktasında
// koşar: birinin hatası işlemi bozmaz, o modül "diğer kayıtlar"a düşer.
export type KartKullanimiOkuyucusu = (db: Db, kartNo: number) => Promise<MalzemeKartiKullanimOkumasi>;
export type KartKullanimiOkuyuculari = () => Readonly<Record<string, KartKullanimiOkuyucusu>>;
let kartKullanimOkuyuculari: KartKullanimiOkuyuculari = () => ({});
// Kart onayını dinleyen (ters yön, ADR 0006): bağ kablolamadadır. Dinleyici kendi satır sorununu kaydeder, onayı düşürmez.
export type KartOnayiDinleyicisi = (db: Db, kullanici: Kullanici, malzemeId: number) => Promise<void>;
// 4763: Logo kartının CORE karşılığı oluştu (alındı, bağlandı, eşlendi); bu kodu bekleyen Logo belgeleri aynı işlemde haber alır.
export type LogoKartiHazirDinleyicisi = (db: Db, logoKodu: string) => Promise<void>;
let logoKartiHazir: LogoKartiHazirDinleyicisi = async () => {};
export function logoKartiHazirDinleyicisiKaydet(d: LogoKartiHazirDinleyicisi): void { logoKartiHazir = d; }

let kartOnayiDinleyicisi: KartOnayiDinleyicisi = async () => {};
export function kartOnayiDinleyicisiKaydet(d: KartOnayiDinleyicisi): void { kartOnayiDinleyicisi = d; }
export function kartKullanimiCozucusuKaydet(okuyucular: KartKullanimiOkuyuculari): void { kartKullanimOkuyuculari = okuyucular; }

async function kayitNoktasindaOku<T>(db: Db, oku: () => Promise<T>): Promise<T | null> {
  try {
    const r = await kayitNoktasi(db, oku);
    return r.tamam ? r.deger : null;
  } catch {
    return null;
  }
}

async function kartKullanimOkumalari(db: Db, kartNo: number): Promise<KartKullanimOkumasi[]> {
  const okumalar: KartKullanimOkumasi[] = [];
  for (const [modul, oku] of Object.entries(kartKullanimOkuyuculari())) okumalar.push({ modul, okuma: await kayitNoktasindaOku(db, () => oku(db, kartNo)) });
  return okumalar;
}

// 4946: kartın satırı kilitliyken koşar. Bitmemiş bir stok girişi yabancı anahtarıyla satırı tuttuğundan önce o beklenir, sonra sayılır.
// Kararı veritabanındaki bağlar verir (hiçbir modülün listesine bağlı değildir); modül okuyucuları yalnız iletiyi adlandırır. Bağlar
// okunamazsa hata yutulmaz: istek geri alınır, süre aşımında kullanıcı "yeniden deneyin" görür, neden günlüğe düşer.
async function birimKilidiDenetle(db: Db, kullanici: Kullanici, kart: s.KatalogKartiSatiri, degisim: { eski: string; yeni: string | null }): Promise<void> {
  const bagli = await bagliTablolariSay(db, { tablo: 'malzeme_katalog_karti', sutun: 'no', deger: kart.no, haric: BIRIM_KILITLEMEYEN_TABLOLAR });
  if (bagli.length === 0) return;
  const ayrinti = birimKilidiAyrintisi({ okumalar: await kartKullanimOkumalari(db, kart.no), bagli, yerAdi, islemler: kullanici.islemler });
  throw new UygulamaHatasi('BAGIMLI_KAYIT', birimKilidiIletisi(kart.stokKodu, degisim, ayrinti), { alan: 'kayit.com.birim', ayrinti });
}

async function kartKullanimdaHatasi(db: Db, kullanici: Kullanici, kart: s.KatalogKartiSatiri, ek: readonly { tur: string; adet: number }[] = []): Promise<UygulamaHatasi> {
  const okumalar = await kartKullanimOkumalari(db, kart.no);
  const sayim = kartIzleri;
  const izler = sayim === null ? null : await kayitNoktasindaOku(db, () => sayim(db, [{ no: kart.no, kimlik: kart.kimlik, stokKodu: kart.stokKodu }]));
  const ayrinti = kartKullanimAyrintisiKur({ okumalar, izler, islemler: kullanici.islemler, ek });
  return new UygulamaHatasi('BAGIMLI_KAYIT', kartKullanimIletisi(ayrinti), { ayrinti });
}

export async function katalogKartiIptal(db: Db, kullanici: Kullanici, kimlik: string): Promise<KatalogKartiIptalCevabi> {
  const kayitli = await s.katalogKartiKilitle(db, kimlik);
  if (!kayitli || kayitli.onayDurumu === 'iptal') throw bulunamadi('Malzeme kataloğu kartı bulunamadı.');
  if (!katalogIptalYetkiliMi({ islemler: kullanici.islemler, kisiId: kullanici.id, acanKisiId: kayitli.acanKisiId })) {
    throw yetkiYok('Onay yetkisi olmayan yalnız kendi açtığı kartı siler.');
  }
  const logoda = !katalogSilinirMi(kayitli.logoKayitNo);
  if (logoda && (kayitli.logoPasifDurumu === 'bekliyor' || kayitli.logoPasifDurumu === 'hata')) throw gecersiz('Kart Logo\'da pasife alınmayı bekliyor.');
  const logodaPasif = logoda && logoAcilisi !== null && (await logoAcilisi(db, kayitli.no));
  if (logodaPasif && !(await sistemAyariOku(db, 'logo.baglanti'))) throw gecersiz('Logo bağlantısı kapalı; Logo\'ya gönderilmiş kart şimdi silinemez, pasife alın.');
  if (logodaPasif && !(await sistemAyariOku(db, 'logo.malzeme-pasif-gonderimi'))) throw gecersiz(LOGO_PASIF_KAPALI);
  const aparat = (await aparatKapasiteleri(db)).filter((a) => a.aparatKartiId === kayitli.no).length;
  if (aparat > 0) throw await kartKullanimdaHatasi(db, kullanici, kayitli, [{ tur: 'aparat kapasitesi', adet: aparat }]);
  // Logo'daki kartın pasife alma isteği denemeden önce yazılır: tetik Logo kaydı olan kartın silme denemesine yalnız bekleyen istekte izin
  // verir. Kullanılan kartta hata transaction'ı, istekle birlikte geri alır. Logo'dan gelen kartta istek denemenin içindedir ve onunla geri alınır.
  if (logodaPasif) await s.logoPasifIste(db, kayitli.no, kullanici.id);
  const deneme = await kayitNoktasi(db, async () => {
    if (logoda && !logodaPasif) await s.logoPasifIste(db, kayitli.no, kullanici.id);
    await s.katalogKartiSilmeyiDene(db, kimlik);
    throw DENEME_BITTI;
  });
  if (!deneme.tamam && deneme.hata !== DENEME_BITTI) throw deneme.hata.kod === 'BAGIMLI_KAYIT' ? await kartKullanimdaHatasi(db, kullanici, kayitli) : deneme.hata;
  if (logodaPasif) return { id: kimlik, logodaPasifeAliniyor: true };
  await s.katalogKartiIptal(db, kimlik, kullanici.id);
  if (kayitli.onayDurumu === 'onayda') await onayEpostasiniDevret(db, { kimlik, gonderenKisiId: kayitli.gonderenKisiId, oncekiTalepAni: onayTalebiAni(kayitli.kayit) });
  // 4628: silinen kartın açık onay ve talep görevi Onaylar'da kalmaz.
  await bildirimKapat(db, { tur: 'malzemeler.kart-onay-bekliyor', kaynakKimlik: kimlik, karar: { sonuc: 'geri-cekildi', kisiId: kullanici.id } });
  await bildirimKapat(db, { tur: 'malzemeler.degisiklik-talebi-bekliyor', kaynakKimlik: talepKaynagi(kimlik), karar: { sonuc: 'geri-cekildi', kisiId: kullanici.id } });
  if (kayitli.tur === 'hammadde') await setSayilariniTazele(db);
  return { id: kimlik, logodaPasifeAliniyor: false };
}

// Arşiv (2114c): kartın başka modüllerdeki izi. Modüller kendi tablolarını sayar; ters yöndeki bağ sunucu/kablolama.ts'tedir.
export type KartIzleriCozucusu = (db: Db, kartlar: readonly MalzemeKartiAnahtari[]) => Promise<readonly (MalzemeKartiIzi & { modul: string })[]>;
let kartIzleri: KartIzleriCozucusu | null = null;
export function kartIzleriCozucusuKaydet(cozucu: KartIzleriCozucusu): void { kartIzleri = cozucu; }

async function arsivIzleri(db: Db, satirlar: readonly s.ArsivSatiri[]): Promise<Map<number, ArsivIzi[]> | null> {
  if (!kartIzleri) return null;
  const izler = new Map<number, ArsivIzi[]>(satirlar.map((k) => [k.no, []]));
  if (satirlar.length === 0) return izler;
  for (const iz of await kartIzleri(db, satirlar.map((k) => ({ no: k.no, kimlik: k.kimlik, stokKodu: k.stokKodu })))) {
    izler.get(iz.no)?.push({ modul: iz.modul, kayit: iz.kayit, tur: iz.tur, adet: iz.adet, ornek: iz.ornek });
  }
  return izler;
}

function arsivKartiCevabi(k: s.ArsivSatiri, adlar: ReadonlyMap<number, string>, izler: readonly ArsivIzi[] | null): ArsivKarti {
  const adet = arsivIzAdetleri(izler);
  const silenAd = adlar.get(k.silenId);
  return {
    kimlik: k.kimlik, no: k.no, stokKodu: k.stokKodu, ad: k.ad, tur: k.tur, silinme: k.silinme, logoyaGitti: k.logoyaGitti,
    silen: silenAd === undefined ? null : { id: k.silenId, ad: silenAd }, kesinAdet: adet.kesin, olasiAdet: adet.olasi,
  };
}

export async function arsivKartlariniGetir(db: Db): Promise<ArsivKartlariCevabi> {
  const satirlar = await s.arsivKartlari(db);
  const adlar = await kisiAdlari(db, satirlar.map((k) => k.silenId));
  const izler = await arsivIzleri(db, satirlar);
  return { kartlar: satirlar.map((k) => arsivKartiCevabi(k, adlar, izler?.get(k.no) ?? null)) };
}

export async function arsivKartiniGetir(db: Db, kimlik: string): Promise<ArsivKartiCevabi> {
  const k = await s.arsivKarti(db, kimlik, false);
  if (!k) throw bulunamadi('Arşivde bu kart yok.');
  const adlar = await kisiAdlari(db, [k.silenId]);
  const izler = await arsivIzleri(db, [k]);
  const kartIzi = izler?.get(k.no) ?? null;
  return { kart: arsivKartiCevabi(k, adlar, kartIzi), izler: kartIzi };
}

export async function arsivdenGeriGetir(db: Db, kullanici: Kullanici, kimlik: string): Promise<{ id: string }> {
  const k = await s.arsivKarti(db, kimlik, true);
  if (!k) throw bulunamadi('Arşivde bu kart yok.');
  await smartesKoduEngeli(db, kimlik);
  await s.arsivdenGeriGetir(db, kimlik, arsivdenDonusDurumu(k.aktifOlmus), kullanici.id);
  return { id: kimlik };
}

// Kalıcı silme: izler kilitli satırla yeniden sayılır; sayımın görmediği yabancı anahtarlı bağı silmenin kendisi reddeder.
export async function arsivdenKaliciSil(db: Db, kimlik: string, girilenKod: string): Promise<{ id: string }> {
  const k = await s.arsivKarti(db, kimlik, true);
  if (!k) throw bulunamadi('Arşivde bu kart yok.');
  const izler = (await arsivIzleri(db, [k]))?.get(k.no) ?? null;
  const engel = arsivKaliciSilmeEngeli({ izler, logoyaGitti: k.logoyaGitti, stokKodu: k.stokKodu, girilenKod });
  if (engel !== null) throw izler !== null && izler.length > 0 ? bagimliKayit(engel) : gecersiz(engel);
  const silme = await kayitNoktasi(db, () => s.katalogKartiSilmeyiDene(db, kimlik));
  if (!silme.tamam) throw silme.hata.kod === 'BAGIMLI_KAYIT' ? bagimliKayit('Kart başka kayıtlarda kullanılıyor; kalıcı silinemez.') : silme.hata;
  return { id: kimlik };
}

export async function katalogSablonlariniGetir(db: Db, kullanici: Kullanici): Promise<KatalogSablonlariCevabi> {
  const satirlar = await s.katalogSablonlari(db);
  // Ekran kaldırma düğmesini yalnız bunlarda gösterir; asıl denetim kaldırma ucundaki koşullu silmededir.
  const yazar = kullanici.islemler.includes('malzemeler.yaz');
  const onayci = kullanici.islemler.includes('malzemeler.onayla');
  return {
    sablonlar: satirlar.map((x) => x.sablon),
    surumler: Object.fromEntries(satirlar.map((x) => [x.kimlik, x.surum])),
    kaldirabilir: satirlar.filter((x) => yazar && (onayci || x.kaydedenKisiId === kullanici.id)).map((x) => x.kimlik),
  };
}

export async function katalogSablonuKaydet(
  db: Db, kullanici: Kullanici, kimlik: string, sablon: Record<string, unknown>, surum: number | null,
): Promise<{ id: string; surum: number }> {
  if (sablon['id'] !== kimlik) throw dogrulama('Şablonun kimliği adresle aynı olmalı.', 'sablon.id');
  const r = await s.katalogSablonuYaz(db, kimlik, sablon, kullanici.id, kullanici.islemler.includes('malzemeler.onayla'), surum);
  if (r === 'yetkisiz') throw yetkiYok('Başkasının şablonunun üstüne yalnız onay yetkilisi yazar.');
  if (r === 'cakisma') throw eskiSurum();
  return { id: kimlik, surum: r.surum };
}

export async function katalogSablonuKaldir(db: Db, kullanici: Kullanici, kimlik: string): Promise<{ id: string }> {
  const sonuc = await s.katalogSablonuKaldir(db, kimlik, kullanici.id, kullanici.islemler.includes('malzemeler.onayla'));
  if (sonuc === 'yok') throw bulunamadi('Şablon bulunamadı.');
  if (sonuc === 'yetkisiz') throw yetkiYok('Şablonu yalnız kaydeden ya da onay yetkilisi kaldırır.');
  return { id: kimlik };
}

export async function katalogAyarlariniGetir(db: Db, kullanici: Kullanici): Promise<KatalogAyarlariCevabi> {
  const satirlar = await s.katalogAyarlari(db);
  const a = new Map(satirlar.map((x) => [x.anahtar, x.deger]));
  const surum = (anahtar: string) => satirlar.find((x) => x.anahtar === anahtar)?.surum ?? null;
  return {
    surumler: { malzeme: surum('malzeme'), operasyonlar: surum('operasyonlar'), genel: surum('genel') },
    // 3399 a: ekran firma kodunu ve seçilebilen kodları genel ayarla alır; kaynak Sistem Ayarları > Firma kodları'dır.
    malzeme: a.get('malzeme') ?? null, operasyonlar: a.get('operasyonlar') ?? null,
    genel: await firmaliGenelGorunumu(db, a.get('genel') ?? null),
    operasyonTipleri: (await operasyonTipleri(db, { pasiflerDahil: true }))
      .map((t) => ({ kod: t.kod, ad: t.ad, grup: t.grup, grupAdi: OPERASYON_GRUP_ADLARI[t.grup], aktif: t.aktif })),
    dortGoz: await dortGozAcikMi(db), rol: katalogRolu(kullanici.islemler), ayarYazabilir: kullanici.islemler.includes('malzemeler.tanim-yaz'),
  };
}

// 3399 a: ekran firma kodunu ve seçim listesini genel ayarla alır; kod yoksa ikisi de eklenmez (kayıtlı ayar olduğu gibi döner).
async function firmaliGenelGorunumu(db: Db, genel: Record<string, unknown> | null): Promise<Record<string, unknown> | null> {
  const varsayilan = await varsayilanFirmaKodu(db);
  if (varsayilan === null) return genel;
  return { ...genel, firmaKodu: varsayilan, firmaKodlari: await firmaKoduSecenekleri(db) };
}

export async function katalogAyariKaydet(
  db: Db, kullanici: Kullanici, anahtar: string, deger: Record<string, unknown>, surum: number | null,
): Promise<{ id: string; surum: number }> {
  if (anahtar === 'operasyonlar') throw gecersiz(OPERASYON_AYARI_ILETISI);
  // Onay akışını yalnız bayraklı yönetici açıp kapatır (#227 madde 1): tanım ve onay işlemlerini birlikte taşıyan rol (müdür) ya da iki rollü kişi
  // onay adımını kapatıp dört gözü dolanamaz. İşlem listesi bayrağı söylemez (iki rol aynı listeyi verir); bayrak kişiden sorulur.
  if (anahtar === 'genel' && katalogOnayAkisiAcikMi(deger) !== katalogOnayAkisiAcikMi(await katalogGenelAyari(db)) && !(await kisiBayrakliMi(db, kullanici.id))) {
    throw yetkiYok('Onay akışını yalnız yönetici açıp kapatır.');
  }
  // 3399 a: firma kodu artık Sistem Ayarları'nda; okumada eklenen kod ve liste ayara yazılmaz, kayıtlı eski değer olduğu gibi kalır.
  if (anahtar === 'genel') {
    const kalan = Object.fromEntries(Object.entries(deger).filter(([alan]) => alan !== 'firmaKodu' && alan !== 'firmaKodlari'));
    const eskiKod = (await katalogGenelAyari(db))?.['firmaKodu'];
    deger = eskiKod === undefined ? kalan : { ...kalan, firmaKodu: eskiKod };
  }
  if (anahtar === 'genel' && !katalogFirmaKoduTurleriGecerliMi(deger['firmaKoduTurleri'])) {
    throw dogrulama('Firma kodlu türler, malzeme türlerinden tekrarsız bir liste olmalı.', 'deger.firmaKoduTurleri');
  }
  // Ekran genel ayarı bütün olarak yazar; alan eklenmeden önce açılmış bir sekme onu göndermez ve kayıtlı değeri silmemeli. Boş metin siler.
  if (anahtar === 'genel') {
    const kayitliGenel = await katalogGenelAyari(db);
    for (const alan of ['firmaKoduTurleri']) {
      if (deger[alan] === undefined && kayitliGenel?.[alan] !== undefined) deger = { ...deger, [alan]: kayitliGenel[alan] };
    }
  }
  if (anahtar === 'malzeme' && !katalogKurallariGecerliMi(deger['kurallar'])) {
    throw dogrulama('Çakışma alanları, alan adlarından oluşan bir liste olmalı.', 'deger.kurallar');
  }
  const oncekiMalzeme = anahtar === 'malzeme' ? await katalogMalzemeAyari(db) : null;
  // Tür kuralları eklenmeden önce açılmış sekme `kurallar` göndermez; çakışma alanları sessizce silinip anahtarlar değişmemeli.
  if (anahtar === 'malzeme' && deger['kurallar'] === undefined && oncekiMalzeme?.['kurallar'] !== undefined) deger = { ...deger, kurallar: oncekiMalzeme['kurallar'] };
  const yazilan = await s.katalogAyariYaz(db, anahtar, deger, kullanici.id, surum);
  if (yazilan === 'cakisma') throw eskiSurum();
  if (anahtar === 'malzeme') await cakismaAnahtarlariniYenile(db, oncekiMalzeme, deger);
  // ML2 b: birim ve kategori listesi prototipin ayarında düzenlenir; tablolar aynı işlemde ayardan yeniden hesaplanır.
  if (anahtar === 'malzeme') {
    const birimler = ayarBirimleri(deger, await s.birimTablosu(db));
    if ('hata' in birimler) throw dogrulama(birimler.hata, 'deger.listeler');
    await s.birimleriYaz(db, birimler);
    const kategoriler = ayarKategorileri(deger, await s.kategoriTablosu(db));
    if ('hata' in kategoriler) throw dogrulama(kategoriler.hata, 'deger.kategoriler');
    await s.kategorileriYaz(db, kategoriler);
  }
  return { id: anahtar, surum: yazilan.surum };
}

// 2465 (2459 a): kategori ağacı; ailelerin eki ve gizlisi Malzeme ayarından. Yetki denetlemez.
export async function kategoriAgaci(db: Db): Promise<KategoriAgaciDugumu[]> {
  return kategoriAgaciKur(await katalogMalzemeAyari(db), await s.kategoriSatirlari(db));
}

// Logo modülü bir birim setini kaldırmadan önce sorar (kart #207 isteği madde 4): bütün birim karşılıklarına bakar, kuyruktakilere değil.
export async function logoBirimSetiKullaniliyorMu(db: Db, kod: string): Promise<boolean> {
  return s.logoBirimSetiKullanimda(db, kod);
}

// Kart #466: tedarikçi alanı Müşteriler ve Tedarikçiler'in aktif tedarikçi firmalarından seçilir (satın almanın firma seçimiyle aynı süzgeç).
export async function firmaSecenekleri(db: Db, ara: string): Promise<{ id: number; ad: string; kod: string | null }[]> {
  return firmaAra(db, { metin: ara, sinir: FIRMA_SECENEK_SINIRI, yalnizAktif: true, tur: 'tedarikci' });
}
const FIRMA_SECENEK_SINIRI = 50;

// 885 a: kart ekranı alet seçicisini ve bağlı aletin vadesini Kalibrasyon'dan bu yolla okur; kartı okuyan Kalibrasyon yetkisi istemez.
export async function olcuAletiSecenekleri(db: Db): Promise<OlcuAletiSecenekleriCevabi> {
  return { aletler: (await aletKimlikleri(db)).map((a) => ({ no: a.no, tur: a.tur, vade: a.vade, durum: a.durum })) };
}

// 1469 a: ham önerisinin stok listesi (aktif hammadde kartları, istenen formlarda). Yetki denetlemez.
// 1480: yogunluk (g/cm³) sunucunun bildiği yerden: kartın özel kalitesi, yoksa Malzeme ayarlarında eklenen kalite. Yerleşik kalitenin
// yoğunluğu yalnız istemcinin Malzemeler tablosundadır: burada null, `aile` ve `kaliteKodu` ile istemci bulur.
export interface HammaddeStokOlcusu {
  malzemeNo: number; kod: string; ad: string | null; kalite: string | null; form: string; olcu: Record<string, unknown>;
  aile: string | null; kaliteKodu: string | null; yogunluk: number | null;
}
export async function hammaddeStokOlculeri(db: Db, formlar: readonly string[], kalite: string | null = null): Promise<HammaddeStokOlcusu[]> {
  if (formlar.length === 0) return [];
  const satirlar = await s.hammaddeStokSatirlari(db, formlar, kalite);
  const eklenen = ayarKaliteYogunluklari(await katalogMalzemeAyari(db));
  return satirlar.map(({ no, ozelYogunluk, ...r }) => ({
    malzemeNo: no, ...r,
    yogunluk: ozelYogunluk ?? (r.aile !== null && r.kaliteKodu !== null ? eklenen.get(`${r.aile}|${r.kaliteKodu}`) ?? null : null),
  }));
}

// 3321-2: rota girdisi kartlarının kalitesi ve sınıfı; makinenin demirbaş kartındaki iş mili gücü. Yetki denetlemez.
export function hammaddeKaliteleri(db: Db, nolar: readonly number[]): Promise<s.HammaddeKaliteSatiri[]> {
  return nolar.length === 0 ? Promise.resolve([]) : s.hammaddeKaliteSatirlari(db, nolar);
}
export async function makineIsMiliGucu(db: Db, makineId: number): Promise<number | null> {
  return (await s.makineIsMiliGucleri(db, [makineId]))[0]?.gucKw ?? null;
}

/* ---------------- Demirbaş teknik bilgisi (1595) ---------------- */
const DEMIRBAS_KISITLARI = {
  malzemeler_demirbas_teknik_makine_tek: { ileti: 'Bu makine başka bir demirbaş kartına bağlı.', alan: 'makineId' },
  malzemeler_demirbas_teknik_makine: { ileti: 'Makine bulunamadı.', alan: 'makineId' },
} as const;

async function demirbasMakinesi(db: Db, makineId: number | null): Promise<{ id: number; kod: string; ad: string; aktif: boolean } | null> {
  if (makineId === null) return null;
  const m = await makineGetir(db, makineId);
  return m ? { id: m.id, kod: m.kod, ad: m.ad, aktif: m.aktif } : null;
}

export async function demirbasTeknikOku(db: Db, kimlik: string): Promise<DemirbasTeknikCevabi> {
  if (!(await s.katalogKartTuru(db, kimlik))) throw bulunamadi('Malzeme kataloğu kartı bulunamadı.');
  const t = await s.demirbasTeknikGetir(db, kimlik);
  if (!t) return { teknik: null };
  return {
    teknik: {
      surum: t.surum, alanlar: t.alanlar, ozellikler: await s.demirbasOzellikleri(db, kimlik),
      makine: await demirbasMakinesi(db, t.makineId), guncelleme: t.guncelleme,
    },
  };
}

// Teknik kayıt ve özellik listesi birlikte yazılır; kart satırı kilitlenir ki kart aynı anda iptal edilemesin.
export function demirbasTeknikKaydet(db: Db, kullanici: Kullanici, kimlik: string, g: z.output<typeof demirbasTeknikKaydetGovdesi>): Promise<DemirbasTeknikCevabi> {
  return kisitKorumali(DEMIRBAS_KISITLARI, async () => {
    const kart = await s.katalogKartiKilitle(db, kimlik);
    if (!kart) throw bulunamadi('Malzeme kataloğu kartı bulunamadı.');
    const red = demirbasTeknikYazilabilirMi(kart.tur, kart.onayDurumu);
    if (red) throw gecersiz(red);
    const tekrar = tekrarlananOzellik(g.ozellikler.map((o) => o.ad));
    if (tekrar !== null) throw dogrulama(`"${tekrar}" özelliği iki kez yazılmış.`, 'ozellikler');
    if (g.makineId !== null && !(await makineGetir(db, g.makineId))) throw dogrulama('Makine bulunamadı.', 'makineId');
    const mevcut = await s.demirbasTeknikGetir(db, kimlik, true);
    const yazim = demirbasTeknikYazimi(mevcut?.surum ?? null, g.surum);
    if (yazim === 'eski-surum') throw eskiSurum();
    if (yazim === 'ekle') await s.demirbasTeknikEkle(db, kimlik, g.makineId, g.alanlar, kullanici.id);
    else if ((await s.demirbasTeknikGuncelle(db, kimlik, g.surum!, g.makineId, g.alanlar, kullanici.id)) === null) throw eskiSurum();
    await s.demirbasOzellikleriYaz(db, kimlik, g.ozellikler);
    return demirbasTeknikOku(db, kimlik);
  });
}

export async function demirbasMakineSecenekleri(db: Db): Promise<DemirbasMakineSecenekleriCevabi> {
  const liste = await makineler(db, { pasiflerDahil: true });
  const bagli = await s.makineBagliKartlari(db);
  return { makineler: liste.map((m) => ({ id: m.id, kod: m.kod, ad: m.ad, aktif: m.aktif, bagliKart: bagli.get(m.id) ?? null })) };
}

/* ---------------- Logo'dan gelen kartlar (2116; kararlar 2116-2 a, 2116-3 c, 2116-4 a) ---------------- */

// Logo'daki kartların aynası, kod eşlemesi ve ters çevirisi logo modülündedir; logo bu modülü ithal ettiği için sunucu/kablolama.ts kaydeder.
// Kayıt yokken (bağ kurulmamış) liste boş döner, alma ve bağlama reddedilir. Ağ yok: hepsi logo modülünün yerel tablosu.
export interface LogoAynaKarti {
  logoKayitNo: number; kod: string; ad: string | null; aciklama2: string | null; aciklama3: string | null;
  kartTuru: number | null; birimSeti: string | null; aktif: boolean; sonOkuma: string;
}
export type LogoKartAynasiCozucusu = (db: Db, o: { kodlar?: readonly string[]; ara?: string; sinir: number; sonra: number }) => Promise<LogoAynaKarti[]>;
export type LogoEslemeYazici = (db: Db, e: { stokKodu: string; logoKodu: string; logoKayitNo: number }) => Promise<void>;
export type LogoTmiKodCozucusu = (db: Db, logoKodlari: readonly string[]) => Promise<Map<string, string>>;
let logoKartAynasi: LogoKartAynasiCozucusu | null = null;
let logoEslemeYazici: LogoEslemeYazici | null = null;
let logoTmiKodlari: LogoTmiKodCozucusu | null = null;
export function logoKartAynasiKaydet(c: LogoKartAynasiCozucusu): void { logoKartAynasi = c; }
// 3068: geçiş sayfası aynanın hafif özetini (süzgeç, sayaç) ve okuma durumunu logo modülünden alır; sunucu/kablolama.ts bağlar.
export interface LogoAynaOzeti {
  kartlar: { logoKayitNo: number; kod: string; aktif: boolean; stok: string | null; sonHareket: string | null; acikSiparis: boolean | null }[];
  okuma: { acik: boolean; suruyor: boolean; okunan: number | null; sonTamam: string | null };
  kullanim: { acik: boolean; sonTamam: string | null };
  arama: { acik: boolean };
}
export type LogoAynaOzetiCozucusu = (db: Db, o: { ara?: string }) => Promise<LogoAynaOzeti>;
let logoAynaOzeti: LogoAynaOzetiCozucusu | null = null;
export function logoAynaOzetiKaydet(c: LogoAynaOzetiCozucusu): void { logoAynaOzeti = c; }
export function logoEslemeYaziciKaydet(c: LogoEslemeYazici): void { logoEslemeYazici = c; }
export function logoTmiKodCozucusuKaydet(c: LogoTmiKodCozucusu): void { logoTmiKodlari = c; }

// 5370: toplu eklemede ERP kodu denetimi. Ayna hiç okunmadıysa ya da bayatsa `bakildi` false'tur: bulunanlar yine döner, bulunmayan "yok" sayılmaz.
export type LogoKodKontroluCozucusu = (db: Db, kodlar: readonly string[]) => Promise<{ sonOkuma: Date | null; kartlar: { istenen: string; kod: string; ad: string | null }[] }>;
let logoKodKontrolu: LogoKodKontroluCozucusu | null = null;
export function logoKodKontroluKaydet(c: LogoKodKontroluCozucusu): void { logoKodKontrolu = c; }
export async function logoKodlariniDenetle(db: Db, kodlar: readonly string[]): Promise<LogoKodKontrolCevabi> {
  if (logoKodKontrolu === null) return { bakildi: false, kartlar: [] };
  const { sonOkuma, kartlar } = await logoKodKontrolu(db, kodlar);
  return { bakildi: logoAynasiTazeMi(sonOkuma, new Date()), kartlar };
}

const LOGO_BAGI_YOK = 'Logo malzeme okuması bağlı değil; Sistem Ayarları\'nda "Logo: malzeme kartı okuması"nı açın.';

async function logoGelenTmiKartlari(db: Db, kartlar: readonly LogoAynaKarti[]) {
  const esleme = kartlar.length && logoTmiKodlari ? await logoTmiKodlari(db, kartlar.map((k) => k.kod)) : new Map<string, string>();
  const tmi = await s.logoIcinTmiKartlari(db, kartlar.map((k) => String(k.logoKayitNo)), [...kartlar.map((k) => k.kod), ...esleme.values()]);
  return {
    esleme,
    refle: new Map(tmi.filter((k) => k.logoKayitNo !== null).map((k) => [k.logoKayitNo!, k])),
    kodla: new Map(tmi.map((k) => [k.stokKodu, k])),
  };
}

// 4463: seçicideki Logo araması logo modülünden gelir (kablolama); dönen kartın CORE durumu burada, her istekte okunur.
export interface LogoCanliKart { logoKayitNo: number; kod: string; ad: string | null; aciklama2: string | null; aciklama3: string | null; kartTuru: number | null; birimSeti: string | null; aktif: boolean }
export type LogoCanliAramaSonucu = { tur: 'tamam'; veri: LogoCanliKart[] } | { tur: 'kapali' | 'ortam-degiskeni-yok' | 'hata' | 'mesgul'; ileti: string };
export type LogoCanliAramaCozucusu = (vt: { tx: <T>(f: (db: Db) => Promise<T>) => Promise<T> }, kisiId: number, metin: string) => Promise<LogoCanliAramaSonucu>;
let logoCanliArama: LogoCanliAramaCozucusu | null = null;
export function logoCanliAramaKaydet(c: LogoCanliAramaCozucusu): void { logoCanliArama = c; }

// 4540 (5): seçicide malzeme cinsi Logo kart türünün adıyla görünür; listede olmayan tür numarasıyla yazılır.
export function logoKartTuruAdi(t: number | null): string | null {
  if (t === null) return null;
  return LOGO_KART_TURLERI.find((x) => x.kod === String(t))?.ad ?? `Logo türü ${String(t)}`;
}

export async function logoSeciciAramasi(db: Db, kisiId: number, q: string): Promise<LogoSeciciAramaCevabi> {
  if (!logoCanliArama) return { durum: 'kapali', ileti: LOGO_BAGI_YOK, kartlar: [] };
  const r = await logoCanliArama({ tx: (f) => f(db) }, kisiId, q);
  if (r.tur !== 'tamam') return { durum: r.tur, ileti: r.ileti, kartlar: [] };
  const ayna = r.veri.map((k) => ({ ...k, sonOkuma: '' }));
  const { esleme, refle, kodla } = await logoGelenTmiKartlari(db, ayna);
  const firma = katalogFirmaKodu(await firmaliGenel(db));
  return {
    durum: 'tamam',
    ileti: r.veri.length === 0 ? 'Logo\'da bu metinle kullanımda kart yok.' : null,
    kartlar: ayna.map((k) => {
      const { durum, tmi } = logoGelenDurumu(k, refle, kodla, esleme);
      return {
        logoKayitNo: k.logoKayitNo, kod: k.kod, ad: k.ad, birimSeti: k.birimSeti, kartTuru: k.kartTuru === null ? null : String(k.kartTuru),
        kartTuruAdi: logoKartTuruAdi(k.kartTuru), aktif: k.aktif, durum, koduUyar: logoKodBicimi(k.kod, firma) !== null,
        tmi: tmi && { kimlik: tmi.kimlik, stokKodu: tmi.stokKodu, onayDurumu: tmi.onayDurumu, surum: tmi.surum },
      };
    }),
  };
}

export async function logodanGelenler(db: Db, q: z.output<typeof logoGelenSorgusu>): Promise<LogoGelenCevabi> {
  if (!logoKartAynasi) return { baglanti: false, kartlar: [], sonraki: null };
  const kartlar = await logoKartAynasi(db, { ...(q.ara ? { ara: q.ara } : {}), sinir: LOGO_GELEN_SAYFA_BOYU, sonra: q.sonra });
  const { esleme, refle, kodla } = await logoGelenTmiKartlari(db, kartlar);
  const firma = katalogFirmaKodu(await firmaliGenel(db));
  return {
    baglanti: true,
    kartlar: kartlar.map((k) => {
      const { durum, tmi } = logoGelenDurumu(k, refle, kodla, esleme);
      return {
        logoKayitNo: k.logoKayitNo, kod: k.kod, ad: k.ad, aciklama2: k.aciklama2, aciklama3: k.aciklama3,
        kartTuru: k.kartTuru === null ? null : String(k.kartTuru), birimSeti: k.birimSeti, aktif: k.aktif, sonOkuma: k.sonOkuma, durum,
        koduUyar: logoKodBicimi(k.kod, firma) !== null,
        tmi: tmi && { kimlik: tmi.kimlik, stokKodu: tmi.stokKodu, ad: tmi.ad, onayDurumu: tmi.onayDurumu, surum: tmi.surum, logoKayitli: tmi.logoKayitNo !== null },
        farklar: durum === 'bagli' && tmi ? logoKartFarklari(k, tmi) : [],
      };
    }),
    sonraki: kartlar.length < LOGO_GELEN_SAYFA_BOYU ? null : kartlar.at(-1)!.logoKayitNo,
  };
}

const stokVar = (stok: string | null): boolean => stok !== null && Number(stok) > 0;

// 3068: Logo geçişi. Süzgeç ve sayaçlar bütün aynanın hafif özetinden, sayfa satırları yalnız o sayfanın kartlarından kurulur;
// sayaçlar aramadan bağımsızdır (aynanın tamamı), süzgece uyan sayı aramayla birlikte.
export async function logoGecisi(db: Db, q: z.output<typeof logoGecisSorgusu>, bugun = new Date()): Promise<LogoGecisCevabi> {
  const bos = { toplam: 0, stoklu: 0, yeni: 0, bagsiz: 0, bagli: 0, kodCakismasi: 0, kullanimDisi: 0, kullanilan: null, kararBekleyen: 0 };
  if (!logoKartAynasi || !logoAynaOzeti) {
    return {
      baglanti: false, okuma: { acik: false, suruyor: false, okunan: null, sonTamam: null }, sayilar: bos, suzgec: q.suzgec ?? 'stoklu', kullanim: false, canliArama: false,
      uyan: 0, kartlar: [], sayfa: 0, sonrakiSayfa: null, logoyaGonderim: await logoyaGonderimDurumu(db),
    };
  }
  const ozet = await logoAynaOzeti(db, {});
  // 3079 a: kullanım izi bir tam turda okunduysa süzgeç ve nedenler kurulur; ayar sonradan kapansa da okunmuş iz geçerlidir.
  const kullanim = ozet.kullanim.sonTamam !== null;
  const suzgec = q.suzgec ?? (kullanim ? 'kullanilan' : 'stoklu');
  const esik = logoKullanimEsigi(bugun.toISOString().slice(0, 10));
  const nedenler = (k: { stok: string | null; sonHareket: string | null; acikSiparis: boolean | null }) =>
    (kullanim ? logoKullanimNedenleri(k, esik) : null);
  const firma = katalogFirmaKodu(await firmaliGenel(db));
  const birimKarsiliklari = (await s.logoKarsiliklari(db)).filter((k) => k.cesit === 'birim');
  const tumKartlar = ozet.kartlar.map((k) => ({ ...k, ad: null, aciklama2: null, aciklama3: null, kartTuru: null, birimSeti: null, sonOkuma: '' }));
  const { esleme, refle, kodla } = await logoGelenTmiKartlari(db, tumKartlar);
  const satirlar = ozet.kartlar.map((k) => {
    const { durum, tmi } = logoGelenDurumu(k, refle, kodla, esleme);
    return { k, durum, tmi, koduUyar: logoKodBicimi(k.kod, firma) !== null };
  });
  const sayilar: LogoGecisCevabi['sayilar'] = { ...bos, toplam: satirlar.length, kullanilan: kullanim ? 0 : null };
  for (const r of satirlar) {
    if (stokVar(r.k.stok)) sayilar.stoklu += 1;
    if (sayilar.kullanilan !== null && nedenler(r.k)!.length > 0) sayilar.kullanilan += 1;
    if (!r.k.aktif) sayilar.kullanimDisi += 1;
    if (r.durum === 'yeni') sayilar.yeni += 1;
    else if (r.durum === 'bagsiz') sayilar.bagsiz += 1;
    else if (r.durum === 'kod-cakismasi') sayilar.kodCakismasi += 1;
    else sayilar.bagli += 1;
  }
  const arananlar = q.ara ? new Set((await logoAynaOzeti(db, { ara: q.ara })).kartlar.map((k) => k.logoKayitNo)) : null;
  const istenenler = q.kayitlar ? new Set(q.kayitlar) : null;
  const uyanlar = istenenler !== null ? satirlar.filter((r) => istenenler.has(r.k.logoKayitNo)) : satirlar.filter((r) => (arananlar === null || arananlar.has(r.k.logoKayitNo)) && (
    suzgec === 'tumu' ? true
      : suzgec === 'stoklu' ? stokVar(r.k.stok)
        : suzgec === 'kullanilan' ? (nedenler(r.k) ?? []).length > 0 || (!kullanim && stokVar(r.k.stok))
          : suzgec === 'kullanim-disi' ? !r.k.aktif
            : r.durum === suzgec));
  const sirali = bellekteSirala(uyanlar, q, {
    logo: (r) => r.k.kod, durum: (r) => LOGO_GELEN_DURUMLARI.indexOf(r.durum), core: (r) => r.tmi?.stokKodu ?? null,
  });
  const sayfaSatirlari = sirali.slice(q.sayfa * LOGO_GECIS_SAYFA_BOYU, (q.sayfa + 1) * LOGO_GECIS_SAYFA_BOYU);
  const tam = new Map((sayfaSatirlari.length === 0 ? [] : await logoKartAynasi(db, {
    kodlar: sayfaSatirlari.map((r) => r.k.kod), sinir: sayfaSatirlari.length, sonra: 0,
  })).map((k) => [k.logoKayitNo, k]));
  const kartlar = sayfaSatirlari.map((r) => {
    const t = tam.get(r.k.logoKayitNo);
    const farklar = r.durum === 'bagli' && r.tmi && t ? logoKartFarklari(t, r.tmi) : [];
    const birimSeti = t?.birimSeti ?? null;
    const aday = logoGecisAdayligi({ durum: r.durum, aktif: r.k.aktif, koduUyar: r.koduUyar, logoBirimSeti: birimSeti, tmi: r.tmi, birimKarsiliklari });
    return {
      logoKayitNo: r.k.logoKayitNo, kod: r.k.kod, ad: t?.ad ?? null, birimSeti, kartTuru: t?.kartTuru == null ? null : String(t.kartTuru),
      aktif: r.k.aktif, stok: r.k.stok, sonHareket: r.k.sonHareket, kullanimNedenleri: nedenler(r.k), durum: r.durum, koduUyar: r.koduUyar, ...aday,
      tmi: r.tmi && {
        kimlik: r.tmi.kimlik, stokKodu: r.tmi.stokKodu, ad: r.tmi.ad, birim: r.tmi.birim, onayDurumu: r.tmi.onayDurumu, surum: r.tmi.surum, logoKayitli: r.tmi.logoKayitNo !== null,
      },
      farklar,
      logoyaGonder: {
        gonderilebilir: r.durum === 'bagli' && r.tmi !== null && logoyaGonderilebilirMi({ logoKayitli: r.tmi.logoKayitNo !== null, onayDurumu: r.tmi.onayDurumu, farklar }),
        durum: r.tmi?.logoGuncellemeDurumu === 'bekliyor' ? 'bekliyor' as const : r.tmi?.logoGuncellemeDurumu === 'hata' ? 'hata' as const : null,
        hata: r.tmi?.logoGuncellemeDurumu === 'hata' ? r.tmi.logoGuncellemeHata : null,
      },
    };
  });
  // Karar bekleyen sayısı yalnız birim farkı dışındakiler için bütün aynadan sayılır; birim için tam kart gerekir, sayfa kadarı yazılır.
  sayilar.kararBekleyen = satirlar.filter((r) => r.k.aktif && ((r.durum === 'yeni' && !r.koduUyar) || (r.durum === 'bagsiz' && r.tmi?.onayDurumu === 'iptal') || r.durum === 'kod-cakismasi')).length
    + kartlar.filter((k) => k.kararNedeni === 'birim-farki').length;
  return {
    baglanti: true, okuma: ozet.okuma, sayilar, suzgec, kullanim, canliArama: ozet.arama.acik, uyan: uyanlar.length, kartlar, sayfa: q.sayfa,
    sonrakiSayfa: (q.sayfa + 1) * LOGO_GECIS_SAYFA_BOYU < uyanlar.length ? q.sayfa + 1 : null, logoyaGonderim: await logoyaGonderimDurumu(db),
  };
}

// 3632: elle gönderim, Logo işinin ad güncellemesi koşuluyla aynıdır: "Logo bağlantısı" ve "Logo: malzeme adı güncellemesi" açık.
async function logoyaGonderimDurumu(db: Db): Promise<{ acik: boolean; neden: string | null }> {
  if (!(await sistemAyariOku(db, 'logo.baglanti'))) return { acik: false, neden: 'Sistem Ayarları\'nda "Logo bağlantısı" kapalı' };
  if (!(await sistemAyariOku(db, 'logo.malzeme-guncelleme-gonderimi'))) return { acik: false, neden: 'Sistem Ayarları\'nda "Logo: malzeme adı güncellemesi" kapalı' };
  return { acik: true, neden: null };
}

// 3632: CORE'daki Açıklama 1-3'ü Logo'ya gönder. Yeni yazma yolu yok: kart var olan ad güncellemesi kuyruğuna alınır, istek Logo işinden çıkar
// (malzemeGuncellemeGovdesi: ad = Açıklama 1 ya da kart adı, NAME3 = Açıklama 2, NAME4 = Açıklama 3; boş açıklama Logo'daki metni silmez).
// Kart değeri değişmez, sürüm artmaz. Kapalıyken hiçbir kart kuyruğa girmez. Her kart kendi kayıt noktasında; olmayan atlanır ve nedeni döner.
export async function logoyaGonder(
  db: Db, g: z.output<typeof logoyaGonderGovdesi>, denetimEki: (satirlar: readonly DenetimSecimi[]) => void = () => undefined,
): Promise<LogoyaGonderCevabi> {
  if (!logoKartAynasi) throw gecersiz(LOGO_BAGI_YOK);
  const durum = await logoyaGonderimDurumu(db);
  if (!durum.acik) throw gecersiz(`Logo'ya gönderilemez: ${durum.neden}.`);
  const kuyrugaAlinan: LogoyaGonderCevabi['kuyrugaAlinan'] = [];
  const atlanan: LogoyaGonderCevabi['atlanan'] = [];
  const iz: DenetimSecimi[] = [];
  for (const istek of g.kartlar) {
    const r = await kayitNoktasi(db, async () => {
      const k = await aynadakiKart(db, istek.logoKayitNo);
      const { refle, kodla, esleme } = await logoGelenTmiKartlari(db, [k]);
      const { durum: eslesme, tmi } = logoGelenDurumu(k, refle, kodla, esleme);
      if (eslesme !== 'bagli' || !tmi) throw gecersiz('Kart Logo kaydına bağlı değil.');
      if (tmi.onayDurumu !== 'aktif') throw gecersiz('Yalnız aktif kart Logo\'ya gönderilir.');
      if (tmi.logoGuncellemeDurumu === 'bekliyor') throw gecersiz('Gönderim zaten sırada.');
      if (tmi.logoKayitNo === null) throw gecersiz('Kart Logo\'ya gönderilmemiş; önce Logo kaydıyla bağlanmalı.');
      if (logoyaGidecekFarklar(logoKartFarklari(k, tmi)).length === 0) throw gecersiz('Gönderilecek fark yok.');
      const y = await s.logoGuncellemeIste(db, tmi.kimlik, istek.surum);
      if (!y) throw eskiSurum();
      // Logo'daki eski metin geri getirilemez; deftere kartın "Logo'da şimdi" değerleri girer (baytı sınırlı, kısalırsa işaretli).
      const a1 = denetimMetni(k, 'aciklama_1'), a2 = denetimMetni(k, 'aciklama_2'), a3 = denetimMetni(k, 'aciklama_3');
      iz.push({ logoKayitNo: istek.logoKayitNo, kod: kisalt(k.kod, 40).metin, simdi1: a1.metin, simdi2: a2.metin, simdi3: a3.metin, kisaldi: a1.kisaldi || a2.kisaldi || a3.kisaldi });
      return { kod: k.kod, stokKodu: tmi.stokKodu };
    });
    if (r.tamam) kuyrugaAlinan.push({ logoKayitNo: istek.logoKayitNo, ...r.deger });
    else atlanan.push({ logoKayitNo: istek.logoKayitNo, kod: await aynadaKodu(db, istek.logoKayitNo), neden: r.hata.message });
  }
  if (iz.length > 0) denetimEki(iz);
  return { kuyrugaAlinan, atlanan };
}

// Denetim satırı 512 bayt ile sınırlıdır; kırpılan metin kısaldi işaretiyle yazılır, hiçbir zaman sessizce kırpılmaz.
function kisalt(m: string | null, bayt: number): { metin: string | null; kisaldi: boolean } {
  if (m === null) return { metin: null, kisaldi: false };
  let metin = m;
  while (Buffer.byteLength(metin, 'utf8') > bayt) metin = metin.slice(0, -1);
  return { metin, kisaldi: metin.length !== m.length };
}
function denetimMetni(k: LogoAynaKarti, alan: LogoFarkAlani): { metin: string | null; kisaldi: boolean } {
  const m = alan === 'aciklama_1' ? k.ad : alan === 'aciklama_2' ? k.aciklama2 : k.aciklama3;
  return kisalt(m, 100);
}

// 3632: katalog kartı açılınca "Logo'ya gönder" bölümü için kartın Logo'daki açıklama farkı; Logo'ya istek yok, ayna okunur.
export async function logoGecisKarti(db: Db, kimlik: string): Promise<LogoGecisKartiCevabi> {
  const logoyaGonderim = await logoyaGonderimDurumu(db);
  const tmi = await s.logoKartiKimlikle(db, kimlik);
  const ref = tmi?.logoKayitNo == null ? null : Number(tmi.logoKayitNo);
  if (!tmi || ref === null || !Number.isSafeInteger(ref) || !logoKartAynasi) return { logoyaGonderim, satir: null };
  const k = (await logoKartAynasi(db, { sinir: 1, sonra: ref - 1 }))[0];
  if (!k || k.logoKayitNo !== ref) return { logoyaGonderim, satir: null };
  const farklar = logoKartFarklari(k, tmi);
  return {
    logoyaGonderim,
    satir: {
      logoKayitNo: ref, kod: k.kod, stokKodu: tmi.stokKodu, surum: tmi.surum, farklar,
      logoyaGonder: {
        gonderilebilir: logoyaGonderilebilirMi({ logoKayitli: true, onayDurumu: tmi.onayDurumu, farklar }),
        durum: tmi.logoGuncellemeDurumu === 'bekliyor' ? 'bekliyor' : tmi.logoGuncellemeDurumu === 'hata' ? 'hata' : null,
        hata: tmi.logoGuncellemeDurumu === 'hata' ? tmi.logoGuncellemeHata : null,
      },
    },
  };
}

async function aynadaKodu(db: Db, ref: number): Promise<string> {
  const k = logoKartAynasi ? (await logoKartAynasi(db, { sinir: 1, sonra: ref - 1 }))[0] : undefined;
  return k?.logoKayitNo === ref ? k.kod : String(ref);
}

async function aynadakiKart(db: Db, ref: number): Promise<LogoAynaKarti> {
  if (!logoKartAynasi) throw gecersiz(LOGO_BAGI_YOK);
  const k = (await logoKartAynasi(db, { sinir: 1, sonra: ref - 1 }))[0];
  if (!k || k.logoKayitNo !== ref) throw bulunamadi('Logo kartı okunan listede yok; Logo malzeme okumasını bekleyin.');
  return k;
}

// 2116-4 a: Logo'daki kart TMI'de taslak açılır; tür ve birim seçilir, öteki zorunlu alanlar onaydan önce sihirbazda tamamlanır.
// Kart Logo'da olduğu için gönderilmiş sayılır (yeniden gönderilmez). 3316 a: kart her zaman CORE'un kendi kodunu alır, Logo kodu
// eşlemede ERP kodu olarak kalır (Logo'ya giden belgeler eşlemeyle Logo koduna çevrilir). Logo kodu CORE biçimine uyuyorsa yeni kod
// aynı önekten, uymuyorsa seçilen önekten sıradaki boş koddur. Eşleme değişmez: geri alınıp yeniden alınan kart eşlemedeki kodu yeniden alır.
// 3474-3: alınan kartın "Eski / ERP kodu" Logo'daki koddur; aynı ERP kodlu başka canlı kart varsa boş kalır.
export async function logodanKartAl(
  db: Db, kullanici: Kullanici, ref: number, g: z.output<typeof logodanAlGovdesi>, secenek: { yalnizKendiKodu?: boolean } = {},
): Promise<LogodanAlCevabi> {
  const r = await logodanKartAlIc(db, kullanici, ref, g, secenek);
  return { id: r.id, stok_kodu: r.stok_kodu, eslendi: r.eslendi };
}

async function logodanKartAlIc(
  db: Db, kullanici: Kullanici, ref: number, g: z.output<typeof logodanAlGovdesi>, secenek: { yalnizKendiKodu?: boolean },
): Promise<LogodanAlCevabi & { erp: ErpKoduSonucu }> {
  const k = await aynadakiKart(db, ref);
  if (!k.aktif) throw gecersiz('Logo\'da kullanım dışı kart alınmaz.');
  const { refle, kodla, esleme } = await logoGelenTmiKartlari(db, [k]);
  const { durum, tmi } = logoGelenDurumu(k, refle, kodla, esleme);
  if (durum === 'bagli') throw cakisma(`Bu Logo kartı TMI'de zaten var: ${tmi!.stokKodu}.`);
  if (durum === 'bagsiz') throw cakisma(`TMI'de aynı kodlu kart var: ${tmi!.stokKodu}. Yeni kart açmak yerine bağlayın.`);
  if (durum === 'kod-cakismasi') throw cakisma(`Bu kod CORE'da başka bir Logo kaydına (${tmi!.logoKayitNo ?? ''}) bağlı ${tmi!.stokKodu} kartında; önce kod çakışmasını çözün.`);
  if (!(await s.birimSecilebilirMi(db, g.birim))) throw dogrulama(`"${g.birim}" birim listesinde yok; Ayarlar'daki birim listesinden seçin.`, 'birim');
  if (!logoEslemeYazici) throw gecersiz(LOGO_BAGI_YOK);
  const genel = await firmaliGenel(db);
  const firmaOneki = katalogFirmaOneki(genel, g.tur);
  const firmaKodu = katalogFirmaKodu(genel);
  const eskiKod = esleme.get(k.kod) ?? null;
  let kod: { onek: string; sira: number; stokKodu: string };
  if (eskiKod !== null) {
    const b = logoKodBicimi(eskiKod, firmaKodu);
    if (!b || !logoKoduTureUyar(b, g.tur, firmaOneki)) throw gecersiz(`Bu Logo kartı daha önce ${eskiKod} koduyla eşlendi; kod korunur, bu koda uyan türü seçin.`);
    // Eşleme değişmez (tetik); eşlemedeki kod Logo'da başka bir kayıtta kullanılıyorsa kopya kod verilmez, alma durur (3629).
    if (await logodaKullanilanKodMu(db, eskiKod)) {
      throw cakisma(`Bu Logo kartının eşlemedeki kodu ${eskiKod} Logo'da başka bir kayıtta kullanılıyor; kod korunamaz. Kod eşlemesi için yöneticiye bildirin.`);
    }
    kod = { ...b, stokKodu: eskiKod };
  } else {
    const bicim = logoKodBicimi(k.kod, firmaKodu);
    if (bicim && logoKoduTureUyar(bicim, g.tur, firmaOneki)) {
      await s.katalogSirasiniIlerlet(db, bicim.onek, bicim.sira);
      kod = await yeniStokKodu(db, firmaOneki ? null : k.kod, g.tur);
    } else {
      if (secenek.yalnizKendiKodu) throw gecersiz('Logo kodu seçilen türün koduna uymuyor; tek tek alın.');
      const onek = g.onek || katalogGenelOneki(g.tur);
      if (!firmaOneki && !onek) throw dogrulama('Logo kodu TMI kod biçimine ya da seçilen türe uymuyor; yeni kodun önekini girin (ör. HM-GEN-).', 'onek');
      kod = await yeniStokKodu(db, firmaOneki ? null : `${onek!.toUpperCase()}1`, g.tur);
    }
  }
  if (kodla.has(kod.stokKodu)) throw cakisma(`TMI'de ${kod.stokKodu} kodlu kart var.`);
  const ad = k.ad ?? k.kod;
  const kimlik = `logo-${ref}`;
  const erp: ErpKoduSonucu = (await s.erpKoduKullananKart(db, k.kod, null)) === null ? 'yazildi' : 'mukerrer';
  const com = { kod: kod.stokKodu, ad, birim: g.birim, ...(erp === 'yazildi' ? { eskiKod: k.kod } : {}) };
  const kayit = { id: kimlik, tur: g.tur, com, onay: { durum: 'taslak' } };
  const yazim: s.KatalogKartiYazimi = {
    kimlik, tur: g.tur, hizmetYonu: null, benzersizAnahtar: null, varsayilanAnahtar: null, mukerrerGerekcesi: null, onayDurumu: 'taslak', kayit,
    kisiId: kullanici.id, gonderenKisiId: null, onaylayanKisiId: null, onaylandi: false, dortGozsuz: false, logoAdGuncellemesi: false,
    agirlik: null, netAgirlikKg: null, tedarikciFirmaId: null, sahipFirmaId: null, olcuAletiId: null, aciklamalar: [k.ad, k.aciklama2, k.aciklama3],
    birimDonusumu: null, gkk: { yaz: false, deger: null },
  };
  const r = await kisitKorumali(KART_KISITLARI, () => s.katalogKartiEkle(db, yazim, kod.onek, kod.sira));
  await s.logoKaydiYaz(db, kimlik, { kayitNo: String(ref), kartTuru: k.kartTuru === null ? null : String(k.kartTuru), birimSeti: k.birimSeti }, { surum: null, kisiId: kullanici.id });
  const eslendi = r.stokKodu !== k.kod;
  if (eslendi && eskiKod === null) await logoEslemeYazici(db, { stokKodu: r.stokKodu, logoKodu: k.kod, logoKayitNo: ref });
  await logoKartiHazir(db, k.kod);
  return { id: kimlik, stok_kodu: r.stokKodu, eslendi, erp };
}

// 2116-2 a: aynı kodlu bağsız kart bağlanır: Logo kayıt numarası yazılır, kart yeniden gönderilmez; TMI'deki alanlar ezilmez.
// 2116h (kullanıcı onayı 05.11): aynı kod aynı malzeme demek değildir. Aynı kodlu TMI kartı Logo'dakinden farklı malzemeyse aynı
// önekte sıradaki boş koda geçer (Logo'da kullanılanlar atlanır); eski kod önceki kod olarak kalır. Bağlar kartın iç numarasıyla
// olduğu için başka kayıt değişmez. Logo kaydı olan kartın kodu Logo'da yaşadığı için değişmez.
export async function logoKartiYeniKodaGec(db: Db, kullanici: Kullanici, ref: number, surum: number): Promise<LogoYeniKodCevabi> {
  const k = await aynadakiKart(db, ref);
  const { refle, kodla, esleme } = await logoGelenTmiKartlari(db, [k]);
  const { durum, tmi } = logoGelenDurumu(k, refle, kodla, esleme);
  if (durum === 'bagli') throw cakisma(`Bu Logo kartı ${tmi!.stokKodu} kartına bağlı; aynı malzeme sayılıyor.`);
  if (!tmi) throw bulunamadi('TMI\'de aynı kodlu kart yok; değiştirilecek kod yok.');
  if (tmi.logoKayitNo !== null) throw gecersiz(`${tmi.stokKodu} Logo'ya gönderilmiş; kodu Logo'da yaşadığı için değişmez.`);
  if (tmi.onayDurumu === 'iptal') throw gecersiz('Silinmiş kartın kodu değişmez.');
  const onek = await s.kartinOneki(db, tmi.kimlik);
  if (onek === null) throw bulunamadi('Kart bulunamadı.');
  const r = await s.yeniKodaGec(db, tmi.kimlik, await logoyuAtlayanSira(db, onek), { surum, kisiId: kullanici.id });
  if (!r) throw eskiSurum();
  return { id: tmi.kimlik, stok_kodu: r.stokKodu, eski_kod: r.eskiKod, surum: r.surum };
}

const kartLogoyaBagli = (kayitNo: string): string => `Kart zaten Logo kaydı ${kayitNo}'ya bağlı.`;

// 3474-3: bağlanan kartın boş "Eski / ERP kodu" alanına Logo'daki kod yazılır; dolu alan ezilmez.
export async function logoKartiBagla(db: Db, kullanici: Kullanici, ref: number, surum: number): Promise<{ id: string; surum: number }> {
  const { id, surum: yeni } = await logoKartiBaglaIc(db, kullanici, ref, surum);
  return { id, surum: yeni };
}

async function logoKartiBaglaIc(
  db: Db, kullanici: Kullanici, ref: number, surum: number,
): Promise<{ id: string; surum: number; kod: string; erp: { sonuc: ErpKoduSonucu; mevcut: string | null } }> {
  const k = await aynadakiKart(db, ref);
  const { refle, kodla, esleme } = await logoGelenTmiKartlari(db, [k]);
  const { durum, tmi } = logoGelenDurumu(k, refle, kodla, esleme);
  if (durum === 'bagli') throw cakisma(`Bu Logo kartı zaten ${tmi!.stokKodu} kartına bağlı.`);
  if (!tmi) throw bulunamadi('TMI\'de aynı kodlu kart yok; kartı Logo\'dan alın.');
  if (tmi.logoKayitNo !== null) throw cakisma(kartLogoyaBagli(tmi.logoKayitNo));
  if (tmi.onayDurumu === 'iptal') throw gecersiz('Silinmiş kart bağlanmaz.');
  const r = await s.logoKaydiYaz(db, tmi.kimlik, { kayitNo: String(ref), kartTuru: k.kartTuru === null ? null : String(k.kartTuru), birimSeti: k.birimSeti }, { surum, kisiId: kullanici.id });
  if (!r) {
    // Boş dönüş sürüm farkı ya da başkasının az önce bağlaması demektir; ikincisi sessiz kalmaz.
    const bagli = await s.kartinLogoKayitNosu(db, tmi.kimlik);
    if (bagli !== null) throw cakisma(kartLogoyaBagli(bagli));
    throw eskiSurum();
  }
  const erp = await s.erpKoduDoldur(db, tmi.kimlik, k.kod, kullanici.id);
  if (!erp) throw bulunamadi('Kart bulunamadı.');
  await logoKartiHazir(db, k.kod);
  return { id: tmi.kimlik, surum: erp.surum, kod: k.kod, erp: { sonuc: erp.sonuc, mevcut: erp.mevcut } };
}

// 4540 a: Logo kartı var olan başka kodlu CORE kartına eşlenir: kartın Logo kaydı yazılır (Logo'ya yeniden gönderilmez), Logo kodu
// eşlemeye girer (Logo'dan gelen belgeler bu karta çevrilir) ve boş ERP kodu dolar. Eşleme değişmez, silinmez; kural logoEslestirmeReddi.
export async function logoKartiEslestir(db: Db, kullanici: Kullanici, ref: number, stokKodu: string): Promise<LogoEslestirCevabi> {
  if (!logoEslemeYazici) throw gecersiz(LOGO_BAGI_YOK);
  const k = await aynadakiKart(db, ref);
  const { refle, kodla, esleme } = await logoGelenTmiKartlari(db, [k]);
  const { durum, tmi } = logoGelenDurumu(k, refle, kodla, esleme);
  const [core] = await s.logoIcinTmiKartlari(db, [], [stokKodu.trim()]);
  const red = logoEslestirmeReddi({
    logo: { durum, aktif: k.aktif, bagliKod: tmi?.stokKodu ?? null },
    core: core === undefined ? null : { stokKodu: core.stokKodu, onayDurumu: core.onayDurumu, logoKayitNo: core.logoKayitNo, eslemesiVar: false },
  });
  if (red !== null) throw (core === undefined ? bulunamadi(red) : cakisma(red));
  const r = await s.logoKaydiYaz(db, core!.kimlik, { kayitNo: String(ref), kartTuru: k.kartTuru === null ? null : String(k.kartTuru), birimSeti: k.birimSeti }, { surum: core!.surum, kisiId: kullanici.id });
  if (!r) {
    const bagli = await s.kartinLogoKayitNosu(db, core!.kimlik);
    if (bagli !== null) throw cakisma(kartLogoyaBagli(bagli));
    throw eskiSurum();
  }
  await kisitKorumali(ESLEME_KISITLARI, () => logoEslemeYazici!(db, { stokKodu: core!.stokKodu, logoKodu: k.kod, logoKayitNo: ref }));
  const erp = await s.erpKoduDoldur(db, core!.kimlik, k.kod, kullanici.id);
  if (!erp) throw bulunamadi('Kart bulunamadı.');
  await logoKartiHazir(db, k.kod);
  return { id: core!.kimlik, stok_kodu: core!.stokKodu, logo_kodu: k.kod, surum: erp.surum };
}
const ESLEME_KISITLARI = {
  logo_malzeme_eslemesi_pkey: 'Bu CORE kartı başka bir Logo koduyla eşleşmiş; eşleme değişmez.',
  logo_malzeme_eslemesi_logo_kodu_tek: 'Bu Logo kodu başka bir CORE kartıyla eşleşmiş; eşleme değişmez.',
  logo_malzeme_eslemesi_ref_tek: 'Bu Logo kartı başka bir CORE kartıyla eşleşmiş; eşleme değişmez.',
};

// 2116-2 a: bağlı kartta kullanıcı isterse Logo'daki açıklamalar alınır (kart kart). Logo'ya geri gönderilmez.
export async function logoFarkiniAl(db: Db, kullanici: Kullanici, ref: number, surum: number): Promise<{ id: string; surum: number }> {
  const k = await aynadakiKart(db, ref);
  const { refle, kodla, esleme } = await logoGelenTmiKartlari(db, [k]);
  const { durum, tmi } = logoGelenDurumu(k, refle, kodla, esleme);
  if (durum !== 'bagli' || !tmi) throw gecersiz('Logo\'dakini almak için kart önce bağlanmalı.');
  if (tmi.onayDurumu === 'iptal') throw gecersiz('Silinmiş kart değiştirilmez.');
  const r = await s.logoAciklamalariniYaz(db, tmi.kimlik, [k.ad, k.aciklama2, k.aciklama3], { surum, kisiId: kullanici.id });
  if (!r) throw eskiSurum();
  return { id: tmi.kimlik, surum: r.surum };
}

// 3068 a: toplu bağla ve al. Her kart kendi kayıt noktasında tek kart işlemiyle (aynı kurallar) işlenir; olmayan atlanır ve nedeni döner.
// İşlenen kart izle yazılır; "Bu işlemi geri al" yalnız bu izle ve yalnız CORE'da geri döner. Logo'ya hiçbir şey gitmez.
export async function logoTopluBagla(db: Db, kullanici: Kullanici, g: z.output<typeof logoTopluBaglaGovdesi>): Promise<LogoTopluCevabi> {
  return topluIsle(db, kullanici, 'bagla', g.kartlar, async (ref, surum) => {
    if (surum === null) throw gecersiz('CORE kartının sürümü yok; listeyi yenileyin.');
    const k = await aynadakiKart(db, ref);
    const { refle, kodla, esleme } = await logoGelenTmiKartlari(db, [k]);
    const { tmi } = logoGelenDurumu(k, refle, kodla, esleme);
    const birimKarsiliklari = (await s.logoKarsiliklari(db)).filter((x) => x.cesit === 'birim');
    const aday = logoGecisAdayligi({ durum: logoGelenDurumu(k, refle, kodla, esleme).durum, aktif: k.aktif, koduUyar: true, logoBirimSeti: k.birimSeti, tmi, birimKarsiliklari });
    if (!aday.topluBaglanir) throw gecersiz(tmi?.logoKayitNo != null ? kartLogoyaBagli(tmi.logoKayitNo) : aday.kararNedeni === 'birim-farki' ? 'Birim farklı; tek tek bağlayın.' : 'Toplu bağlanamaz; satırdan işleyin.');
    const onceki = tmi ? await s.logoGonderimAlanlari(db, tmi.kimlik) : null;
    const r = await logoKartiBaglaIc(db, kullanici, ref, surum);
    return {
      kimlik: r.id, kod: k.kod, stokKodu: tmi!.stokKodu, onceki: onceki && { ...onceki, erpKodu: r.erp.sonuc === 'yazildi' ? r.kod : null },
      erp: r.erp.sonuc, mevcutErpKodu: r.erp.sonuc === 'farkli' ? r.erp.mevcut : null,
    };
  });
}

export async function logoTopluAl(db: Db, kullanici: Kullanici, g: z.output<typeof logoTopluAlGovdesi>): Promise<LogoTopluCevabi> {
  const karsiliklar = await s.logoKarsiliklari(db);
  const tek = (cesit: 'tur' | 'birim', logo: string | null): string | null => {
    const uyan = karsiliklar.filter((x) => x.cesit === cesit && logo !== null && x.logoDegeri === logo);
    return uyan.length === 1 ? uyan[0]!.tmiDegeri : null;
  };
  return topluIsle(db, kullanici, 'al', g.kartlar, async (ref) => {
    const k = await aynadakiKart(db, ref);
    const tur = g.tur ?? tek('tur', k.kartTuru === null ? null : String(k.kartTuru));
    const birim = g.birim ?? tek('birim', k.birimSeti);
    if (tur === null) throw gecersiz('Türün Logo karşılığı yok; türü seçin ya da tek tek alın.');
    if (birim === null) throw gecersiz('Birimin Logo karşılığı yok; birimi seçin ya da tek tek alın.');
    const turu = LOGO_TUR_KARSILIGI_TURLERI.find((x) => x === tur);
    if (!turu) throw gecersiz('Türün Logo karşılığı alınabilen bir tür değil; tek tek alın.');
    const r = await logodanKartAlIc(db, kullanici, ref, { tur: turu, birim, onek: null }, { yalnizKendiKodu: true });
    return { kimlik: r.id, kod: k.kod, stokKodu: r.stok_kodu, onceki: null, erp: r.erp, mevcutErpKodu: null };
  });
}

async function topluIsle(
  db: Db, kullanici: Kullanici, tur: 'al' | 'bagla', kartlar: readonly { logoKayitNo: number; surum: number | null }[],
  isle: (ref: number, surum: number | null) => Promise<{
    kimlik: string; kod: string; stokKodu: string; onceki: s.LogoGonderimAlanlari | null; erp: ErpKoduSonucu; mevcutErpKodu: string | null;
  }>,
): Promise<LogoTopluCevabi> {
  if (!logoKartAynasi) throw gecersiz(LOGO_BAGI_YOK);
  const islem = randomUUID();
  const basarili: LogoTopluCevabi['basarili'] = [];
  const atlanan: LogoTopluCevabi['atlanan'] = [];
  const aynadaKod = async (ref: number): Promise<string> => {
    const k = (await logoKartAynasi!(db, { sinir: 1, sonra: ref - 1 }))[0];
    return k?.logoKayitNo === ref ? k.kod : String(ref);
  };
  for (const k of kartlar) {
    const r = await kayitNoktasi(db, async () => {
      const sonuc = await isle(k.logoKayitNo, k.surum);
      await s.gecisIziYaz(db, { islem, kimlik: sonuc.kimlik, tur, logoKayitNo: String(k.logoKayitNo), onceki: sonuc.onceki, kisiId: kullanici.id });
      return sonuc;
    });
    if (r.tamam) basarili.push({ logoKayitNo: k.logoKayitNo, kod: r.deger.kod, stokKodu: r.deger.stokKodu, erp: r.deger.erp, mevcutErpKodu: r.deger.mevcutErpKodu });
    else atlanan.push({ logoKayitNo: k.logoKayitNo, kod: await aynadaKod(k.logoKayitNo), neden: r.hata.message });
  }
  return { islem, tur, basarili, atlanan };
}

// Geri alma: işlemi yapan kişi, işlemden sonra değişmemiş kartta. Bağ boşaltılır ve önceki gönderim alanları döner; alınan taslak silinir.
// Logo'ya istek gitmez; koruma tetiği yalnız geri alınan kart için gevşer (göç 20261112083200).
export async function logoGecisiGeriAl(db: Db, kullanici: Kullanici, islem: string): Promise<LogoGeriAlCevabi> {
  const izler = await s.gecisIzleri(db, islem, kullanici.id);
  if (izler.length === 0) throw bulunamadi('Geri alınacak işlem yok ya da başkasının işlemi.');
  let geriAlinan = 0;
  const atlanan: LogoGeriAlCevabi['atlanan'] = [];
  for (const iz of izler) {
    if (iz.surum !== iz.izSurumu) { atlanan.push({ stokKodu: iz.stokKodu, neden: 'Kart işlemden sonra değişti.' }); continue; }
    if (iz.logoKayitNo !== iz.izKayitNo || iz.logoPasifDurumu !== null) { atlanan.push({ stokKodu: iz.stokKodu, neden: 'Kartın Logo bağı değişti.' }); continue; }
    const r = await kayitNoktasi(db, async () => {
      await s.geriAlinanKart(db, iz.kimlik);
      try {
        if (iz.tur === 'bagla') {
          await s.logoBaginiGeriAl(db, iz.kimlik, iz.onceki!, kullanici.id);
          if (iz.onceki?.erpKodu) await s.erpKoduSil(db, iz.kimlik, iz.onceki.erpKodu);
          await s.gecisIziSil(db, islem, iz.kartNo);
        } else {
          await s.katalogKartiSilmeyiDene(db, iz.kimlik);
        }
      } finally {
        await s.geriAlinanKart(db, null);
      }
    });
    if (r.tamam) geriAlinan += 1;
    else atlanan.push({ stokKodu: iz.stokKodu, neden: r.hata.kod === 'BAGIMLI_KAYIT' ? 'Kart başka kayıtta kullanılıyor.' : r.hata.message });
  }
  return { geriAlinan, atlanan };
}

// 3474-3: Logo'ya bağlı kartlarda boş ERP kodu Logo'daki kodla doldurulur (kart kart, kendi kayıt noktasında). Dolu ve farklı alan
// ezilmez, listelenir; aynı ERP kodlu başka kart varsa ya da kart Logo okumasında yoksa atlanır. Logo'ya istek gitmez.
export async function erpKoduOzeti(db: Db): Promise<ErpKoduOzetiCevabi> {
  return { bos: await s.erpKoduBosBagliSayisi(db) };
}

export async function erpKodlariniDoldur(db: Db, kullanici: Kullanici): Promise<ErpKoduDoldurCevabi> {
  if (!logoAynaOzeti) throw gecersiz(LOGO_BAGI_YOK);
  const logoKodu = new Map((await logoAynaOzeti(db, {})).kartlar.map((k) => [String(k.logoKayitNo), k.kod]));
  const cevap: ErpKoduDoldurCevabi = { doldurulan: 0, ayni: 0, yazilan: [], farkli: [], atlanan: [] };
  for (const kart of await s.logoyaBagliKartlarinErpKodlari(db)) {
    // Kartta kırpılmış kod durur; karşılaştırma, uyarı ve yazım aynı değeri kullanır.
    const kod = logoKodu.get(kart.logoKayitNo)?.trim();
    if (kod === undefined) {
      if (kart.erpKodu === null) cevap.atlanan.push({ stokKodu: kart.stokKodu, neden: 'Logo okumasında yok; okuma bitince yeniden deneyin.' });
      continue;
    }
    if (kart.erpKodu !== null) {
      if (kart.erpKodu.toUpperCase() === kod.toUpperCase()) cevap.ayni += 1;
      else cevap.farkli.push({ kimlik: kart.kimlik, stokKodu: kart.stokKodu, erpKodu: kart.erpKodu, logoKodu: kod });
      continue;
    }
    const r = await kayitNoktasi(db, () => s.erpKoduDoldur(db, kart.kimlik, kod, kullanici.id));
    if (!r.tamam) cevap.atlanan.push({ stokKodu: kart.stokKodu, neden: r.hata.message });
    else if (r.deger?.sonuc === 'yazildi') { cevap.doldurulan += 1; cevap.yazilan.push({ kimlik: kart.kimlik, stokKodu: kart.stokKodu, erpKodu: kod }); }
    else if (r.deger?.sonuc === 'mukerrer') cevap.atlanan.push({ stokKodu: kart.stokKodu, neden: `${kod} ERP kodu başka kartta var.` });
    else if (r.deger?.sonuc === 'ayni') cevap.ayni += 1;
    else if (r.deger?.sonuc === 'farkli') cevap.farkli.push({ kimlik: kart.kimlik, stokKodu: kart.stokKodu, erpKodu: r.deger.mevcut!, logoKodu: kod });
  }
  return cevap;
}

// Aktif kartların sayfasız, sınırlı okuması (Reçete-Rota ve planlama bağlı durumu): stok kodu ve no sırasıyla en çok `sinir` kart;
// sınırdan fazlası varsa `kesildi`. Sayfa sayfa okumak her sayfada kataloğu baştan sayardı; burada tek okuma ve tek sayım vardır.
export async function aktifMalzemelerSinirli(db: Db, sinir: number): Promise<{ kartlar: KatalogMalzemeOzeti[]; kesildi: boolean }> {
  // Seçici değil (bağlı durum okuması): tek okuma sözü (iki sorgu) korunur, işaretli kart süzülmez.
  const r = await s.katalogMalzemeAra(db, { metin: null, turler: [], yalnizAktif: true, hizmetYonu: null, gizli: [], sinir: sinir + 1, atla: 0 });
  return { kartlar: r.satirlar.slice(0, sinir), kesildi: r.satirlar.length > sinir };
}

// 3762 (fark 1 a): Takımhane kütüphane kaleminden kesici takım kartı açar. Kart Malzemeler'in kendi kaydetme yolundan geçer (kural,
// kod, anahtar, onay bildirimi aynı); onay akışı açıksa kart onayda açılır, kapalıysa aktif. Kod sarf önekiyle SF-TKM-sıra olur.
// Kütüphane kimliği karta bağlanır; kimlik iptal olmayan başka karta bağlıysa açılmaz. Yetki denetlemez: uç Malzemeler yazma yetkisini ister.
export interface TakimKartiAcimi { ad: string; takimTuru: string; isoKodu: string | null; capMm: number | null; kutuphaneKimligi: string }
export async function takimKartiAc(db: Db, kullanici: Kullanici, g: TakimKartiAcimi): Promise<{ malzemeId: number; stokKodu: string; onayDurumu: 'onayda' | 'aktif' }> {
  // İptal kart listede görünmez; bağı yeni karta geçer (cncKimligiYaz eski karttan kaldırır).
  if ((await s.cncKimlikliKartlar(db, [g.kutuphaneKimligi])).some((k) => k.onayDurumu !== 'iptal')) throw cakisma('Bu kütüphane kalemine bağlı bir kart var.');
  const onayDurumu = katalogOnayAkisiAcikMi(await katalogGenelAyari(db)) ? 'onayda' : 'aktif';
  const kimlik = `tkh-${randomUUID()}`;
  const ad = g.ad.trim();
  const kayit = {
    id: kimlik, tur: 'sarf', onay: { durum: onayDurumu },
    com: { kod: 'SF-TKM-1', ad, birim: 'adet' },
    g: { kat: 'takim', tur: g.takimTuru, ...(g.capMm === null ? {} : { cap: g.capMm }), ...(g.isoKodu === null ? {} : { iso: g.isoKodu }) },
  };
  const r = await katalogKartiKaydet(db, kullanici, kimlik, {
    kayit, surum: null, ozet: { benzersiz_anahtar: null, mukerrer_gerekcesi: null, aciklama_1: ad.slice(0, 200), aciklama_2: null, aciklama_3: null },
  });
  const kart = await s.katalogKartiKilitle(db, r.id);
  await cncKimligiYazBagla(db, kart!.no, g.kutuphaneKimligi);
  return { malzemeId: kart!.no, stokKodu: r.stok_kodu, onayDurumu };
}
async function cncKimligiYazBagla(db: Db, malzemeId: number, kimlik: string): Promise<void> {
  if (!(await s.cncKimligiYaz(db, malzemeId, kimlik)).bagli) throw gecersiz('Kart kütüphane kalemine bağlanamadı.');
}

/* ---------------- 4530: kartın SmartES stok kodu ---------------- */

// Pasif ya da arşivdeki kart yeniden etkinleşirken kodu bu arada başka etkin karta verilmiş olabilir: tekil dizin de reddeder,
// bu denetim iletide öteki kartı adlandırmak içindir.
async function smartesKoduEngeli(db: Db, kimlik: string): Promise<void> {
  const kart = await s.smartesKoduKarti(db, { kimlik });
  if (kart?.smartesKodu == null) return;
  const diger = await s.smartesKodundanKart(db, kart.smartesKodu, kart.no);
  if (diger) throw cakisma(smartesKoduCakismaIletisi(kart.smartesKodu, diger), { stokKodu: diger.stokKodu });
}

export async function smartesKodu(db: Db, malzemeId: number): Promise<string | null> {
  return (await s.smartesKoduKarti(db, { no: malzemeId }))?.smartesKodu ?? null;
}

// 4531: toplu okuma (gönderim turu); kodu olmayan kart haritada yok.
export async function smartesKodlari(db: Db, malzemeIdleri: readonly number[]): Promise<Map<number, string>> {
  const benzersiz = [...new Set(malzemeIdleri)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await s.smartesKodlari(db, benzersiz)).map((k) => [k.no, k.smartesKodu]));
}

export async function smartesKodundanKart(db: Db, kod: string): Promise<{ malzemeId: number; stokKodu: string; ad: string | null } | null> {
  const k = smartesKoduKirp(kod);
  if ('hata' in k || k.kod === null) return null;
  const kart = await s.smartesKodundanKart(db, k.kod);
  return kart && { malzemeId: kart.no, stokKodu: kart.stokKodu, ad: kart.ad };
}

// 4584: SmartES'ten alınan emirde elle seçilen kart (genel stoklu aparat grupları); yalnız etkin kart, yoksa null. Kodu okunmaz, yazılmaz.
export async function smartesIcinKart(db: Db, malzemeId: number): Promise<{ malzemeId: number; stokKodu: string; ad: string | null } | null> {
  const k = await s.smartesKoduKarti(db, { no: malzemeId });
  return k === null || !['taslak', 'onayda', 'aktif'].includes(k.onayDurumu) ? null : { malzemeId: k.no, stokKodu: k.stokKodu, ad: k.ad };
}

// 4531: SmartES'e stok tanımı olarak giden kartın kodu yazılır; yalnız kodu boş karta. Elle girilmiş kod ezilmez, başka etkin kartta olan
// kod yazılmaz (ret yerine sonuç döner: tanım turu düşmez).
export async function smartesKoduBosaYaz(db: Db, malzemeId: number, kod: string): Promise<'yazildi' | 'dolu' | 'cakisma' | 'gecersiz'> {
  const k = smartesKoduKirp(kod);
  if ('hata' in k || k.kod === null) return 'gecersiz';
  const yeni = k.kod;
  const kayitli = await s.smartesKoduKarti(db, { no: malzemeId }, true);
  if (!kayitli) return 'gecersiz';
  if (kayitli.smartesKodu !== null) return 'dolu';
  if (smartesKoduEtkinMi(kayitli.onayDurumu) && await s.smartesKodundanKart(db, yeni, kayitli.no)) return 'cakisma';
  const r = await kayitNoktasi(db, () => s.smartesKoduBosaYaz(db, kayitli.no, yeni));
  return !r.tamam ? 'cakisma' : r.deger === null ? 'dolu' : 'yazildi';
}

// Kod yazılır ya da (null, boş metin) kaldırılır; değişiklik izine kartın güncelleme tetikleyicisiyle düşer. surum verilirse kayıtlı
// sürümle aynı olmalı (ekran); otomatik eşleme null verir.
export async function smartesKoduYaz(
  db: Db, kisiId: number, kart: { no: number } | { kimlik: string }, kod: string | null, surum: number | null,
): Promise<{ malzemeId: number; smartesKodu: string | null; surum: number }> {
  const k = smartesKoduKirp(kod);
  if ('hata' in k) throw dogrulama(k.hata, 'smartesKodu');
  const kayitli = await s.smartesKoduKarti(db, kart, true);
  if (!kayitli) throw bulunamadi('Malzeme kartı bulunamadı.');
  if (surum !== null && kayitli.surum !== surum) {
    throw cakisma('Bu kartı başka biri değiştirdi; kartı yenileyip yeniden deneyin.', { stokKodu: kayitli.stokKodu, surum: kayitli.surum });
  }
  if (k.kod === kayitli.smartesKodu) return { malzemeId: kayitli.no, smartesKodu: kayitli.smartesKodu, surum: kayitli.surum };
  if (k.kod !== null && smartesKoduEtkinMi(kayitli.onayDurumu)) {
    const diger = await s.smartesKodundanKart(db, k.kod, kayitli.no);
    if (diger) throw cakisma(smartesKoduCakismaIletisi(k.kod, diger), { stokKodu: diger.stokKodu });
  }
  const r = await s.smartesKoduYaz(db, kayitli.no, k.kod, kisiId);
  if (!r) throw bulunamadi('Malzeme kartı bulunamadı.');
  return { malzemeId: kayitli.no, smartesKodu: k.kod, surum: r.surum };
}

export async function smartesKoduGetir(db: Db, kimlik: string): Promise<{ malzemeId: number; smartesKodu: string | null; surum: number }> {
  const k = await s.smartesKoduKarti(db, { kimlik });
  if (!k) throw bulunamadi('Malzeme kartı bulunamadı.');
  return { malzemeId: k.no, smartesKodu: k.smartesKodu, surum: k.surum };
}
