import type { Db } from '#cekirdek/db.ts';
import { kayitNoktasi } from '#cekirdek/db.ts';
import type { KayitNoktasiSonucu } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz, onayGerekli } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { KisitEslemesi } from '#cekirdek/kisit.ts';
import { bellekteSirala, sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import {
  DEGERLENDIRME_SINIRI, HIZMET_PUANI_SINIRI, KARNE_AGIRLIK_GECMISI_SINIRI, KARNE_ONCEKI_DONEM_GUNU, YILLIK_KARNE_SINIRI, karneOlayKaynagi,
  karneOlayi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type {
  DegerlendirmeCevabi, EllePuanTuru, HataliParca, HizmetPuaniGovdesi, KarneAgirlikCevabi, KarneAgirlikGovdesi, KarneAgirlikSurumu, KarneCevabi,
  KarneOlayKaynagi, KarneOlayi, KarneOzeti, LotKarari, YillikKarneGovdesi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { TESIS_SAAT_DILIMI, tesisGunu } from '#paylasilan/zaman.ts';
import { numaraAl } from '../ayarlar/disari.ts';
import { izleriEkle, kisiAdlari } from '../kisiler/disari.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { FIRMA_LISTESI_SINIRI, HARITA_FIRMA_SINIRI, LOGO_CARI_SONUC_SINIRI, firmaKimligi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type {
  LogoCariAramaCevabi, LogoCariCevabi, LogoCariGeriAlCevabi, LogoCariKartlariCevabi, LogoCariListeCevabi, LogoCariSatiri, LogoCariSonIslemCevabi,
  LogoCariTopluCevabi, LogoCariTopluSonucu, logoCariListeSorgusu, logoCariTopluGovdesi, LogodanFirmaAlGovdesi, LogoyaBaglaGovdesi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { LOGO_CARI_LISTE_DURUMLARI, LOGO_CARI_SAYFA_BOYU, LOGO_CARI_TOPLU_SINIRI } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { randomUUID } from 'node:crypto';
import type {
  Adres, AdresKimligi, Firma, FirmaAyrintiCevabi, FirmaDuzeltmesi, FirmaKimligi, FirmaHaritasiCevabi, FirmaKayitlariCevabi, FirmaSatiri, FirmaSecimCevabi, FirmaTuru, HaritaFirmasi, MusteriSinifi, firmaListeSorgusu,
  firmaSecimSorgusu, SiniflandirmaCevabi, SiniflandirmaIcerigi, SiniflandirmaSecenekleriCevabi, SiniflandirmaYazimi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { KategoriAgaciDugumu as KategoriDugumu } from '#paylasilan/sozlesme/kategori-agaci-sabitleri.ts';
import type { z } from 'zod';
import {
  FASON_SECIM_SINIRI, FASON_TUR_ILETISI, LOGO_KILIDI_ILETISI, tedarikciOlabilirMi, adresSiniriHatasi, gecikmeOzetleri, agirlikSurumHatasi, karneDonemi, hataliParcaOrani, karneHesapla, karneYazmaHatasi, zamanindaMi, aramaSiniri, defterFarki, durumGecisiHatasi, firmaAramaSonucu, firmaKaydiHatasi, koordinatHatasi, logoKilidiIhlali, logoKoduCakismasi, musteriSinifiTuru, turKapsami,
} from './kurallar.ts';
import type { DefterSatiri, FirmaDurumu, GecikmeOrnegi, GecikmeOzeti, KarneSayilari, LogoCariBilgisi, LotAdedi } from './kurallar.ts';
import { benzerFirmalar, faaliyetTurleriHatasi, faaliyetZorunluMu, siniflandirmaFarki, siniflandirmaHatasi } from './kurallar.ts';
import { aynaCariDurumu, aynadaAranir, firmaCrmDurumu, logoCariBellegiGecerliMi, logoCariEslesmesi, logoCariKoduHatasi, logoCariOnerisi, logoyaBaglanabilir } from './kurallar.ts';
import { firmaDegistiBildir } from './firma-olaylari.ts';
import * as sorgular from './sorgular.ts';

// Uç katmanının denetim eki (çekirdek `denetimEki`): komut başına bir kez çağrılır.
export type DefterEki = (satirlar: readonly DefterSatiri[]) => void;
function farkYaz(ek: DefterEki, kayit: string, onceki: object, sonraki: object): void {
  const satirlar = defterFarki(kayit, onceki as Record<string, unknown>, sonraki as Record<string, unknown>);
  if (satirlar.length > 0) ek(satirlar);
}

// Kısıt adı -> kullanıcıya gösterilecek ileti. Kuralı veritabanı tutar; servis yalnız iletiye çevirir.
const FIRMA_KISITLARI: KisitEslemesi = {
  musteri_tedarikci_firma_kod_tekil: { ileti: 'Bu firma kodu başka bir firmada kullanılıyor.', alan: 'kod' },
  musteri_tedarikci_firma_kisaltma_tekil: { ileti: 'Bu kısaltma başka bir firmada kullanılıyor.', alan: 'kisaltma' },
  musteri_tedarikci_firma_kisaltma_bicim: { ileti: 'Kısaltma 2-5 büyük harf ya da rakamdır ve proje kategori kodu olamaz.', alan: 'kisaltma' },
  musteri_tedarikci_firma_kisaltma_dolu: { ileti: 'Bu ad için boş kısaltma bulunamadı; kısaltmayı elle girin.', alan: 'kisaltma' },
  musteri_tedarikci_firma_vergi_no_tekil: { ileti: 'Bu vergi numarası başka bir firmada kayıtlı.', alan: 'vergiNo' },
  musteri_tedarikci_firma_logo_cari_kodu_tekil: { ileti: 'Bu Logo cari kodu başka bir firmada kullanılıyor.', alan: 'logoCariKodu' },
  musteri_tedarikci_firma_logo_kayit_no_tekil: 'Bu Logo kayıt numarası başka bir firmada kayıtlı.',
  musteri_tedarikci_firma_logo_kilidi: { ileti: LOGO_KILIDI_ILETISI, alan: 'kod' },
  musteri_tedarikci_firma_vergi_no_bicim: { ileti: 'Vergi numarası biçimi geçersiz.', alan: 'vergiNo' },
  musteri_tedarikci_firma_ad_bos: { ileti: 'Firma adı boş olamaz.', alan: 'ad' },
  musteri_tedarikci_firma_koordinat_butun: { ileti: 'Enlem ve boylam birlikte girilir.', alan: 'enlem' },
};
const ADRES_KISITLARI: KisitEslemesi = {
  musteri_tedarikci_adres_ad_tekil: { ileti: 'Bu firmada aynı adlı bir adres var.', alan: 'ad' },
  musteri_tedarikci_adres_koordinat_butun: { ileti: 'Enlem ve boylam birlikte girilir.', alan: 'enlem' },
};

type ListeSorgusu = z.output<typeof firmaListeSorgusu>;
type SecimSorgusu = z.output<typeof firmaSecimSorgusu>;

export function firmalariListele(db: Db, sorgu: ListeSorgusu): Promise<SayfaliListe<FirmaSatiri>> {
  const suzgec: sorgular.FirmaSuzgeci = {
    ara: sorgu.ara ? sorgu.ara : null,
    turler: turKapsami(sorgu.tur),
    fason: sorgu.fason ?? null,
    aktif: sorgu.aktif ?? null,
  };
  const kategori = sorgu.kategori === undefined ? null : sorgu.kategori.split('|');
  if (kategori !== null) suzgec.kategori = { tur: kategori[0]!, kod: kategori[1]! };
  if (sorgu.sektor !== undefined) suzgec.sektor = sorgu.sektor;
  const siralama = sorgular.firmaSiralamasi(sorgu);
  return sayfaliListe(sorgu, {
    say: () => sorgular.firmaSay(db, suzgec),
    satirlar: async (dilim) => {
      const satirlar = await kategoriOzetiEkle(db, await sorgular.firmaSatirlari(db, suzgec, siralama, dilim));
      return izleriEkle(db, satirlar, await sorgular.firmaIzleri(db, satirlar.map((f) => f.id)));
    },
  });
}

// ---- Sınıflandırma (4466) ----

// Kategori ağacı Malzemeler'dedir (üst katman, ADR 0006): kablolamada malzemeler bağlar. Bağlı değilse ağaç yoktur, kayıt reddedilir.
export type KategoriAgaciCozucusu = (db: Db) => Promise<readonly KategoriDugumu[]>;
let kategoriAgaciCozucusu: KategoriAgaciCozucusu | null = null;
export function kategoriAgaciCozucusuKaydet(c: KategoriAgaciCozucusu | null): void { kategoriAgaciCozucusu = c; }
const agacOku = async (db: Db): Promise<readonly KategoriDugumu[] | null> => (kategoriAgaciCozucusu === null ? null : kategoriAgaciCozucusu(db));
const ANAHTAR = (tur: string, kod: string): string => `${tur}|${kod}`;
const OZET_ILK = 2;

async function kategoriOzetiEkle(db: Db, satirlar: FirmaSatiri[]): Promise<FirmaSatiri[]> {
  if (satirlar.length === 0) return satirlar;
  const kategoriler = await sorgular.firmaKategorileri(db, satirlar.map((f) => f.id));
  const adlar = new Map((await agacOku(db) ?? []).map((d) => [ANAHTAR(d.tur, d.kod), d.ad]));
  return satirlar.map((f) => {
    const kendi = kategoriler.filter((k) => k.firmaId === f.id);
    return {
      ...f,
      kategoriOzeti: { ilkler: kendi.slice(0, OZET_ILK).map((k) => ({ tur: k.tur, kod: k.kod, ad: adlar.get(ANAHTAR(k.tur, k.kod)) ?? null })), toplam: kendi.length },
    };
  });
}

function firmaBazinda<T extends { firmaId: number }>(satirlar: readonly T[]): Map<number, T[]> {
  const m = new Map<number, T[]>();
  for (const s of satirlar) {
    const kendi = m.get(s.firmaId);
    if (kendi === undefined) m.set(s.firmaId, [s]); else kendi.push(s);
  }
  return m;
}

export async function firmaKayitlari(db: Db, sinir = FIRMA_LISTESI_SINIRI): Promise<FirmaKayitlariCevabi> {
  const l = await sorgular.firmaKayitlari(db, sinir);
  const idler = l.map((f) => f.id);
  const adlar = new Map((await agacOku(db) ?? []).map((d) => [ANAHTAR(d.tur, d.kod), d.ad]));
  const kategoriler = firmaBazinda(await sorgular.firmaKategorileri(db, idler));
  const sektorler = firmaBazinda(await sorgular.firmalarinSektorleri(db, idler));
  const satirlar = l.map(({ toplam: _, ...f }) => ({
    ...f,
    kategoriler: (kategoriler.get(f.id) ?? []).map((k) => ({ tur: k.tur, kod: k.kod, ad: adlar.get(ANAHTAR(k.tur, k.kod)) ?? null })),
    sektorler: (sektorler.get(f.id) ?? []).map((x) => ({ kod: x.kod, ad: x.ad })),
  }));
  return { firmalar: await izleriEkle(db, satirlar, await sorgular.firmaIzleri(db, idler)), toplam: l[0]?.toplam ?? 0 };
}

export async function siniflandirmaSecenekleri(db: Db): Promise<SiniflandirmaSecenekleriCevabi> {
  const agac = await agacOku(db);
  return { agacVar: agac !== null, kategoriler: agac === null ? [] : [...agac], sektorler: await sorgular.sektorler(db) };
}

export async function firmaSiniflandirmasi(db: Db, id: number): Promise<SiniflandirmaCevabi> {
  const firma = await firmaGetir(db, id);
  const dugumler = new Map((await agacOku(db) ?? []).map((d) => [ANAHTAR(d.tur, d.kod), d]));
  const kategoriler = (await sorgular.firmaKategorileri(db, [id])).map((k) => {
    const d = dugumler.get(ANAHTAR(k.tur, k.kod));
    return { tur: k.tur, kod: k.kod, ad: d?.ad ?? null, aciklama: k.aciklama, aktif: d?.aktif ?? false };
  });
  return {
    kategoriler, sektorler: await sorgular.firmaSektorleri(db, id),
    faaliyetTurleri: (await sorgular.firmaFaaliyetTurleri(db, id)).map((x) => x.tur), faaliyetZorunlu: faaliyetZorunluMu(firma.tur), surum: firma.surum,
  };
}

// Kart sürümüyle (firma kartıyla aynı iyimser kilit). firmaDegistiBildir çağrılmaz: dinleyiciler (sevkiyat noktası, klasör eşitleme)
// kartın kimlik ve adres alanlarıyla ilgilidir, sınıflandırmayla değil (Risk 4466 U1).
export async function siniflandirmaKaydet(db: Db, kullanici: Kullanici, id: number, g: SiniflandirmaYazimi): Promise<SiniflandirmaCevabi> {
  const firma = await kilitliGetir(db, id, g.surum);
  await siniflandirmaYaz(db, firma, g);
  if (!(await sorgular.firmaSurumuArtir(db, id, g.surum, kullanici.id))) throw eskiSurum();
  return firmaSiniflandirmasi(db, id);
}

// Sürümü artırmaz: firma kartıyla birlikte yazılırken (5360) sürüm kart yazmasında bir kez artar.
async function siniflandirmaYaz(db: Db, firma: Pick<Firma, 'id' | 'tur'>, g: SiniflandirmaIcerigi): Promise<void> {
  const { id } = firma;
  const agac = await agacOku(db);
  if (agac === null) throw gecersiz('Kategori listesi okunamadı; sınıflandırma kaydedilemedi.');
  const faaliyet = faaliyetTurleriHatasi(g.faaliyetTurleri, firma.tur);
  if ('hata' in faaliyet) throw dogrulama(faaliyet.hata.ileti, faaliyet.hata.alan);
  const eskiKategori = await sorgular.firmaKategorileri(db, [id]);
  const eskiSektor = (await sorgular.firmaSektorleri(db, id)).map((x) => x.kod);
  const sonuc = siniflandirmaHatasi(g, agac, await sorgular.sektorler(db), {
    kategoriler: eskiKategori.map((k) => ANAHTAR(k.tur, k.kod)), sektorler: eskiSektor,
  });
  if ('hata' in sonuc) throw dogrulama(sonuc.hata.ileti, sonuc.hata.alan);
  const t = sonuc.temiz;
  await sorgular.kategoriYaz(db, id, siniflandirmaFarki(eskiKategori, t.kategoriler));
  await sorgular.sektorYaz(db, id, eskiSektor.filter((k) => !t.sektorler.includes(k)), t.sektorler.filter((k) => !eskiSektor.includes(k)));
  if (faaliyet.temiz !== null) {
    const yeni = faaliyet.temiz;
    const eskiFaaliyet = (await sorgular.firmaFaaliyetTurleri(db, id)).map((x) => x.tur);
    await sorgular.faaliyetTuruYaz(db, id, eskiFaaliyet.filter((x) => !yeni.includes(x)), yeni.filter((x) => !eskiFaaliyet.includes(x)));
  }
}

// Satın alma önerisi için: yalnız (tür, kod), not verilmez (Risk 4466). Yetki denetlemez.
export async function firmaKategoriAnahtarlari(db: Db, idler: readonly number[]): Promise<Map<number, string[]>> {
  const sonuc = new Map<number, string[]>();
  if (idler.length === 0) return sonuc;
  for (const k of await sorgular.firmaKategorileri(db, idler)) sonuc.set(k.firmaId, [...(sonuc.get(k.firmaId) ?? []), ANAHTAR(k.tur, k.kod)]);
  return sonuc;
}

export async function firmaGetir(db: Db, id: number): Promise<Firma> {
  const firma = await sorgular.firmaGetir(db, id);
  if (!firma) throw bulunamadi('Firma bulunamadı.');
  return firma;
}

export async function firmaAyrintisi(db: Db, id: number): Promise<FirmaAyrintiCevabi> {
  const firma = await firmaGetir(db, id);
  return { firma, adresler: await sorgular.adresleriGetir(db, id) };
}

export async function firmaSecimi(db: Db, sorgu: SecimSorgusu): Promise<FirmaSecimCevabi> {
  const sinir = aramaSiniri(Infinity);
  const yalnizVar = sorgu.crm === 'var';
  // CRM süzgeci arama sınırından önce uygulanır: sınırın ötesinde kalan CRM'li firma da bulunur, bilinmeyen sayısı bütün eşleşenlerindir.
  const firmalar = await sorgular.firmaAra(db, {
    metin: sorgu.ara === '' ? null : sorgu.ara, turler: turKapsami(sorgu.tur), yalnizAktif: true, sinir: yalnizVar ? null : sinir,
  });
  if (sorgu.crm === undefined) return { firmalar };
  const kodlar = new Map((await sorgular.firmaLogoKodlariniBul(db, firmalar.map((f) => f.id))).map((f) => [f.id, f.logoKodu]));
  const crm = await cariCrmOku(db, [...kodlar.values()].filter((k) => k !== null));
  const satirlar = firmalar.map((f) => ({ ...f, logoCrm: firmaCrmDurumu(kodlar.get(f.id) ?? null, crm.durumlar) }));
  return {
    firmalar: yalnizVar ? satirlar.filter((f) => f.logoCrm === 'var').slice(0, sinir) : satirlar,
    crm: { neden: crm.neden, sonOkuma: crm.sonOkuma, bilinmeyen: yalnizVar ? satirlar.filter((f) => f.logoCrm === 'bilinmiyor').length : null },
  };
}

function kimligiDenetle(k: FirmaKimligi): void {
  const hata = firmaKaydiHatasi(k);
  if (hata) throw dogrulama(hata.ileti, hata.alan);
}

// Kayıt zamanı ve kişi sunucudan yazılır (MT-4): gövdede gelse de şema onları geçirmez.
export async function firmaEkle(db: Db, kullanici: Kullanici, govde: FirmaKimligi & { benzerOnayi?: number[] | undefined; siniflandirma?: SiniflandirmaIcerigi | undefined }): Promise<Firma> {
  const { benzerOnayi, siniflandirma, ...kimlik } = govde;
  const k = { ...kimlik, musteriSinifi: musteriSinifiTuru(govde.tur, govde.musteriSinifi) };
  kimligiDenetle(k);
  if (k.kod === null || k.kod.trim() === '') k.kod = await firmaKoduVer(db, k.tur);
  // Koddan sonra bakılır: kod sayacı işlem bitene kadar kilitlidir, aynı anda aynı adla ve kodsuz açılan ikinci firma öncekini görür.
  const benzerler = benzerFirmalar(k.ad, await sorgular.firmaAdListesi(db));
  if (benzerler.some((f) => !(benzerOnayi ?? []).includes(f.id))) {
    throw onayGerekli(`Bu adla kayıtlı firma var: ${benzerler.map((f) => (f.kod === null ? f.ad : `${f.kod} ${f.ad}`)).join(', ')}.`, { benzerFirmalar: benzerler });
  }
  const firma = await firmaKaydet(db, k, kullanici.id);
  if (!firma) throw new Error('Firma eklenemedi.');
  if (siniflandirma !== undefined) await siniflandirmaYaz(db, firma, siniflandirma);
  await firmaDegistiBildir(db, { firmaId: firma.id, kaldirilanAdresId: null, kisiId: kullanici.id });
  return firma;
}

// Kısaltma yazılmadıysa veritabanı önerir; öneri başka işlemin henüz bitmemiş kaydını göremez, aynısını seçip tekil kısıta takılabilir.
// Kişinin yazmadığı kısaltma için ret gösterilmez: öteki kayıt işlenmiştir, yeni denemede öneri sıradaki boş kısaltmayı verir.
// Her turda yarışanlardan en az biri kaydolur; sınır aynı anda aynı adla açılan firma sayısından büyük tutulur.
const KISALTMA_DENEMESI = 20;
async function firmaKaydet(db: Db, k: FirmaKimligi, kisiId: number): Promise<Firma | null> {
  const kaydet = (): Promise<Firma | null> => kisitKorumali(FIRMA_KISITLARI, () => sorgular.firmaEkle(db, k, kisiId));
  if ((k.kisaltma ?? null) !== null) return kaydet();
  for (let i = 1; ; i += 1) {
    const r = await kayitNoktasi(db, kaydet);
    if (r.tamam) return r.deger;
    if (r.hata.kod !== 'CAKISMA' || r.hata.alan !== 'kisaltma' || i === KISALTMA_DENEMESI) throw r.hata;
  }
}

// Kart 1936: kodu boş gelen yeni firmaya kod ayardaki kalıptan verilir; elle yazılan kod olduğu gibi kalır.
// Numara bu işlemde alınır: kayıt geri alınırsa sıra da geri alınır. Kalıp kodun sınırını aşarsa kayıt açılmaz.
const FIRMA_KODU_EN_COK = 40;
async function firmaKoduVer(db: Db, tur: FirmaTuru): Promise<string> {
  const anahtar = tur === 'tedarikci' ? 'musteri-tedarikci.tedarikci-kodu' : 'musteri-tedarikci.musteri-kodu';
  const kod = await numaraAl(db, anahtar, { varMi: (x) => sorgular.firmaKoduVarMi(db, x) });
  if (kod.length > FIRMA_KODU_EN_COK || kod.trim() !== kod) {
    throw gecersiz(`Ayarlardaki firma kodu kalıbı ${FIRMA_KODU_EN_COK} karakterden uzun ya da boşlukla başlayıp bitiyor; kodu elle girin ya da kalıbı düzeltin.`);
  }
  return kod;
}

// Sıra: kilit, sürüm, kural. Eski sürümle gelen istek kural iletisi değil 409 alır.
async function kilitliGetir(db: Db, id: number, surum: number): Promise<Firma> {
  const firma = await sorgular.firmaGetir(db, id, true);
  if (!firma) throw bulunamadi('Firma bulunamadı.');
  if (firma.surum !== surum) throw eskiSurum();
  return firma;
}

export async function firmaGuncelle(db: Db, kullanici: Kullanici, id: number, d: FirmaDuzeltmesi, ek: DefterEki): Promise<Firma> {
  const eski = await kilitliGetir(db, id, d.surum);
  const koordinatYok = d.enlem === undefined && d.boylam === undefined;
  const k = {
    ...d, enlem: koordinatYok ? eski.enlem : (d.enlem ?? null), boylam: koordinatYok ? eski.boylam : (d.boylam ?? null),
    musteriSinifi: musteriSinifiTuru(d.tur, d.musteriSinifi === undefined ? (eski.musteriSinifi ?? null) : d.musteriSinifi),
  };
  kimligiDenetle(k);
  if (logoKilidiIhlali(eski, k)) throw gecersiz(LOGO_KILIDI_ILETISI);
  const yeni = await kisitKorumali(FIRMA_KISITLARI, () => surumluGuncelle({
    guncelle: () => sorgular.firmaGuncelle(db, id, k.surum, k, kullanici.id),
    varMi: async () => (await sorgular.firmaVarMi(db, id)) !== null,
    bulunamadiIletisi: 'Firma bulunamadı.',
  }));
  if (d.siniflandirma !== undefined) await siniflandirmaYaz(db, yeni, d.siniflandirma);
  farkYaz(ek, `firma:${id}`, eski, yeni);
  await firmaDegistiBildir(db, { firmaId: id, kaldirilanAdresId: null, kisiId: kullanici.id });
  return yeni;
}

// Aktiflik geçişi (MT-8). Pasife almayı engelleyen öteki modül kuralı (finansın açık kayıtları, FNS-60) çağıranın ucundadır:
// akışı üstteki modül başlatır ve engeli kendi kaydından sorar (ADR 0006); bu fonksiyon engeli aynı transaction'da, kilitten sonra çağırır.
export async function firmaDurumuDegistir(
  db: Db, kisiId: number, id: number, surum: number, hedef: FirmaDurumu, pasifEngeli?: (firmaId: number) => Promise<string | null>,
): Promise<Firma> {
  const eski = await kilitliGetir(db, id, surum);
  const hata = durumGecisiHatasi(eski.aktif, hedef);
  if (hata) throw gecersiz(hata);
  if (hedef === 'pasif' && pasifEngeli) {
    const engel = await pasifEngeli(id);
    if (engel) throw gecersiz(engel);
  }
  const yeni = await surumluGuncelle({
    guncelle: () => sorgular.firmaAktiflikYaz(db, id, surum, hedef === 'aktif', kisiId),
    varMi: async () => (await sorgular.firmaVarMi(db, id)) !== null,
    bulunamadiIletisi: 'Firma bulunamadı.',
  });
  await firmaDegistiBildir(db, { firmaId: id, kaldirilanAdresId: null, kisiId });
  return yeni;
}

// 4668: Üretim akışında fason adımına seçilen işaretsiz tedarikçi, gidişle aynı işlemde fason işaretlenir. Yetkiyi (musteri-tedarikci.yaz)
// çağıranın ucu denetler; değişiklik firma defterine yazılır. Pasif ya da müşteri türündeki firma işaretlenmez; zaten işaretliyse yazılmaz.
export async function firmayiFasonIsaretle(db: Db, kisiId: number, id: number, ek: DefterEki): Promise<void> {
  const eski = await sorgular.firmaGetir(db, id, true);
  if (!eski) throw bulunamadi('Firma bulunamadı.');
  if (eski.fason) return;
  if (!eski.aktif) throw gecersiz('Pasif firma fason olarak işaretlenmez.');
  if (!tedarikciOlabilirMi(eski.tur)) throw gecersiz(FASON_TUR_ILETISI);
  const yeni = await sorgular.firmaFasonIsaretle(db, id, kisiId);
  if (yeni === null) throw bulunamadi('Firma bulunamadı.');
  farkYaz(ek, `firma:${id}`, eski, yeni);
  await firmaDegistiBildir(db, { firmaId: id, kaldirilanAdresId: null, kisiId });
}

// ---- Adresler (MT-9, MT-10, MT-11) ----

function adresiDenetle(a: AdresKimligi): void {
  const hata = koordinatHatasi(a);
  if (hata) throw dogrulama(hata.ileti, hata.alan);
}

// Adres yazması önce kartı kilitler ve sürümünü artırır: eski sürümle gelen adres isteği 409 alır.
async function karttanSonra(db: Db, kisiId: number, id: number, surum: number): Promise<Firma> {
  await kilitliGetir(db, id, surum);
  const firma = await sorgular.firmaSurumuArtir(db, id, surum, kisiId);
  if (!firma) throw eskiSurum();
  return firma;
}

export async function adresEkle(db: Db, kullanici: Kullanici, id: number, a: AdresKimligi & { surum: number }): Promise<FirmaAyrintiCevabi> {
  adresiDenetle(a);
  const firma = await karttanSonra(db, kullanici.id, id, a.surum);
  const sinir = adresSiniriHatasi(await sorgular.adresSayisi(db, id));
  if (sinir) throw gecersiz(sinir);
  await kisitKorumali(ADRES_KISITLARI, () => sorgular.adresEkle(db, id, a, kullanici.id));
  await firmaDegistiBildir(db, { firmaId: id, kaldirilanAdresId: null, kisiId: kullanici.id });
  return { firma, adresler: await sorgular.adresleriGetir(db, id) };
}

export async function adresGuncelle(
  db: Db, kullanici: Kullanici, id: number, adresId: number, a: AdresKimligi & { surum: number }, ek: DefterEki,
): Promise<FirmaAyrintiCevabi> {
  adresiDenetle(a);
  const firma = await karttanSonra(db, kullanici.id, id, a.surum);
  const eski = (await sorgular.adresleriGetir(db, id)).find((x) => x.id === adresId);
  if (!eski) throw bulunamadi('Adres bulunamadı.');
  const yeni = await kisitKorumali(ADRES_KISITLARI, () => sorgular.adresGuncelle(db, id, adresId, a, kullanici.id));
  if (!yeni) throw bulunamadi('Adres bulunamadı.');
  farkYaz(ek, `adres:${adresId}`, eski, yeni);
  await firmaDegistiBildir(db, { firmaId: id, kaldirilanAdresId: null, kisiId: kullanici.id });
  return { firma, adresler: await sorgular.adresleriGetir(db, id) };
}

export async function adresKaldir(db: Db, kullanici: Kullanici, id: number, adresId: number, surum: number): Promise<FirmaAyrintiCevabi> {
  const firma = await karttanSonra(db, kullanici.id, id, surum);
  if (!(await sorgular.adresleriGetir(db, id)).some((x) => x.id === adresId)) throw bulunamadi('Adres bulunamadı.');
  // Adrese bağlı kayıt (sevkiyat noktası) silmeden önce başka adrese taşınır; yoksa bağ silmeyi engellerdi.
  await firmaDegistiBildir(db, { firmaId: id, kaldirilanAdresId: adresId, kisiId: kullanici.id });
  if (!(await sorgular.adresSil(db, id, adresId))) throw bulunamadi('Adres bulunamadı.');
  return { firma, adresler: await sorgular.adresleriGetir(db, id) };
}

// ---- disari.ts için (yetki denetlemez, finans rakamı döndürmez) ----

export async function firmaAdlari(db: Db, idler: number[]): Promise<Map<number, string>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgular.firmaAdlariniBul(db, tekil)).map((s) => [s.id, s.ad]));
}

// 4814: firma adı gösteren listelerin sunucuda sıralanması için bütün firma kimlikleri, ada göre.
export const firmaAdSirasi = (db: Db): Promise<number[]> => sorgular.firmaAdSirasi(db);

// 3675 D2: Logo faturası eşleşmesi için firmanın adı ve Logo cari kodu (yetki çağıranın ucundadır).
export async function firmaLogoKodlari(db: Db, idler: number[]): Promise<Map<number, { ad: string; logoKodu: string | null }>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgular.firmaLogoKodlariniBul(db, tekil)).map((s) => [s.id, { ad: s.ad, logoKodu: s.logoKodu }]));
}

// 4174: Logo cari kodu (büyük harfle) -> firma. Boş listede sorgu atılmaz.
export async function logoCarisiOlanFirmalar(db: Db, kodlar: readonly string[]): Promise<Map<string, { id: number; ad: string; aktif: boolean }>> {
  const tekil = [...new Set(kodlar.map((k) => k.trim().toUpperCase()).filter((k) => k !== ''))];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgular.logoCarisiOlanFirmalar(db, tekil)).map((f) => [f.logoCariKodu.toUpperCase(), { id: f.id, ad: f.ad, aktif: f.aktif }]));
}

export function firmaNoKoddan(db: Db, kod: string): Promise<number | null> {
  return sorgular.firmaNoKoddan(db, kod.trim());
}

export async function firmaVarMi(db: Db, id: number): Promise<{ var: boolean; aktif: boolean }> {
  const satir = await sorgular.firmaVarMi(db, id);
  return satir === null ? { var: false, aktif: false } : { var: true, aktif: satir.aktif };
}

export const tumFirmalar = (db: Db) => sorgular.tumFirmalar(db);

// fason: true yalnız fason işaretli firmaları döner (rota fason adımı seçicisi); verilmezse süzmez.
export async function firmaAra(
  db: Db, secenek: { metin: string; sinir: number; yalnizAktif?: boolean; tur?: FirmaTuru; fason?: boolean },
): Promise<{ id: number; ad: string; kod: string | null }[]> {
  const metin = secenek.metin.trim();
  const satirlar = await sorgular.firmaAra(db, {
    metin: metin === '' ? null : metin, turler: turKapsami(secenek.tur), yalnizAktif: secenek.yalnizAktif ?? true, sinir: aramaSiniri(secenek.sinir),
    fason: secenek.fason ?? null,
  });
  return satirlar.map(({ id, ad, kod }) => ({ id, ad, kod }));
}

// MT-22: fason seçicisinin listesi. Yalnız aktif, fason işaretli ve tedarikçi ya da ikisi türündeki firmalar; ad sırasıyla.
export async function fasonFirmalari(db: Db): Promise<{ id: number; ad: string; kod: string | null }[]> {
  const satirlar = await sorgular.firmaAra(db, { metin: null, turler: turKapsami('tedarikci'), yalnizAktif: true, sinir: FASON_SECIM_SINIRI, fason: true });
  return satirlar.map(({ id, ad, kod }) => ({ id, ad, kod }));
}

// Ctrl K firma kaynağı (kart 1235, sözleşme 1233). Kartı okuyabilen bütün firmaları (pasif dahil) bulur; çekirdek
// işlemi olmayanı kaynağa hiç sokmaz.
export const firmaKayitKaynagi: KayitAramaKaynagi<Db> = {
  tur: 'firma',
  yetki: ['musteri-tedarikci.oku'],
  ara: async (db, istek) =>
    (await sorgular.kayitAra(db, { sade: istek.sade, icinde: istek.icindeDeseni, bas: istek.basDeseni, sinir: istek.sinir })).map(firmaAramaSonucu),
};

export interface FirmaOzeti {
  id: number; kod: string | null; ad: string; tur: FirmaTuru; fason: boolean; vergiNo: string | null; vergiDairesi: string | null;
  paraBirimi: string; vadeGunu: number | null; aktif: boolean; logoCariKodu: string | null; logoCrmKodu: string | null;
  telefon: string | null; ePosta: string | null; adres: string | null; ilce: string | null; il: string | null;
  postaKodu: string | null; enlem: number | null; boylam: number | null; surum: number;
}
const ozetle = (f: Firma): FirmaOzeti => ({
  id: f.id, kod: f.kod, ad: f.ad, tur: f.tur, fason: f.fason, vergiNo: f.vergiNo, vergiDairesi: f.vergiDairesi, paraBirimi: f.paraBirimi,
  vadeGunu: f.vadeGunu, aktif: f.aktif, logoCariKodu: f.logoCariKodu, logoCrmKodu: f.logoCrmKodu ?? null, telefon: f.telefon, ePosta: f.ePosta,
  adres: f.adres, ilce: f.ilce, il: f.il, postaKodu: f.postaKodu, enlem: f.enlem, boylam: f.boylam, surum: f.surum,
});
export async function firmaOzeti(db: Db, id: number): Promise<FirmaOzeti | null> {
  const f = await sorgular.firmaGetir(db, id);
  return f ? ozetle(f) : null;
}
// Satın alma tedarikçi başına çağırmaz; tek sorgu. Pasif firma da döner, olmayan kimlik haritada yoktur.
export async function firmaOzetleri(db: Db, idler: number[]): Promise<Map<number, FirmaOzeti>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgular.firmalariGetir(db, tekil)).map((f) => [f.id, ozetle(f)]));
}

// Sevkiyat ve harita için: firmanın koordinatlı adresleri (kartın merkez adresi "merkez" türüyle başta). Olmayan kimlik haritada yoktur.
export interface FirmaKonumu { adresId: number | null; tur: 'merkez' | Adres['tur']; ad: string; adres: string | null; enlem: number; boylam: number }
export async function firmaKonumlari(db: Db, idler: number[]): Promise<Map<number, FirmaKonumu[]>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  const sonuc = new Map<number, FirmaKonumu[]>();
  for (const f of await sorgular.firmalariGetir(db, tekil)) {
    sonuc.set(f.id, f.enlem !== null && f.boylam !== null
      ? [{ adresId: null, tur: 'merkez', ad: 'Merkez', adres: f.adres, enlem: f.enlem, boylam: f.boylam }] : []);
  }
  for (const a of await sorgular.firmalarinAdresleri(db, tekil)) {
    if (a.enlem === null || a.boylam === null) continue;
    sonuc.get(a.firmaId)?.push({ adresId: a.id, tur: a.tur, ad: a.ad, adres: a.adres, enlem: a.enlem, boylam: a.boylam });
  }
  return sonuc;
}

// 4707: Türkiye haritasının firmaları; uç aktifleri, stok yalnız dışarıda işi olanları (kimlikle, pasif dahil) okur.
export async function firmaHaritasi(db: Db): Promise<FirmaHaritasiCevabi> {
  const l = await sorgular.haritaFirmalari(db, null, HARITA_FIRMA_SINIRI);
  return { firmalar: l.map(({ toplam: _, ...f }) => f), toplam: l[0]?.toplam ?? 0 };
}
export async function haritaFirmalari(db: Db, idler: readonly number[]): Promise<Map<number, HaritaFirmasi>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgular.haritaFirmalari(db, tekil, tekil.length)).map(({ toplam: _, ...f }) => [f.id, f]));
}

// Plan bedelinin müşteri sınıfı (265 a): tek sorgu; boş dizide sorgu yok; olmayan kimlik haritada yok, sınıfsız firma null.
export async function musteriSiniflari(db: Db, idler: readonly number[]): Promise<Map<number, MusteriSinifi | null>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgular.musteriSiniflariniBul(db, tekil)).map((s) => [s.id, s.sinif]));
}

// ---- Tedarikçi karnesi (1259 c, 1260 a) ----

const YILLIK_KARNE_KISITLARI: KisitEslemesi = {
  musteri_tedarikci_yillik_karne_tekil: { ileti: 'Bu firmanın bu yıl için karnesi kayıtlı.', alan: 'yil' },
};

// disari.ts: satın alma teslimi, Kalite Merkezi lot kararını kendi transaction'ında bildirir; olay kaynağın kaydıyla birlikte
// yazılır ya da birlikte geri alınır. Aynı kaynak ve anahtar önceki olayın yerine geçer.
export async function karneOlayiYaz(db: Db, girdi: KarneOlayi): Promise<void> {
  const o = karneOlayi.parse(girdi);
  if ((await sorgular.firmaVarMi(db, o.firmaId)) === null) throw bulunamadi('Firma bulunamadı.');
  await sorgular.karneOlayiYaz(db, {
    firmaId: o.firmaId, kaynak: o.kaynak, anahtar: o.anahtar, tur: o.tur, zaman: o.zaman,
    termin: o.tur === 'teslim' ? o.termin : null, teslimGunu: o.tur === 'teslim' ? o.teslimGunu : null,
    tam: o.tur === 'teslim' ? o.tam : null, lotKarari: o.tur === 'lot' ? o.karar : null,
  });
}

// Kart 1474: kaynağın kaydı geri alınınca olay kalkar (ör. mal kabul düzeltmesiyle teslimin tamamı geri alındı). Çağıranın işlemindedir.
const OLAY_ANAHTARI_EN_COK = 120;
export async function karneOlayiKaldir(db: Db, girdi: { kaynak: KarneOlayKaynagi; anahtar: string }): Promise<void> {
  const kaynak = karneOlayKaynagi.parse(girdi.kaynak);
  const anahtar = girdi.anahtar.trim();
  if (anahtar.length === 0 || anahtar.length > OLAY_ANAHTARI_EN_COK) throw gecersiz('Karne olayı anahtarı geçersiz.');
  await sorgular.karneOlayiKaldir(db, kaynak, anahtar);
}

// Kart 1474: tedarikçinin teslim gecikmesi, kayan 12 ay (karneyle aynı dönem; teslim gününe göre). Plan motoru ve malzeme
// planlaması okur. Tam teslimi olmayan firma haritada yoktur (sıfır uydurulmaz); kaynaklar ayrı özetlenir.
export interface TeslimGecikmesi { firmaId: number; donemBasi: string; donemSonu: string; kaynaklar: GecikmeOzeti[] }
export async function teslimGecikmeleri(db: Db, idler: readonly number[], an: number = Date.now()): Promise<Map<number, TeslimGecikmesi>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  const { donemBasi, donemSonu } = karneDonemi(tesisGunu(an));
  const firmalar = new Map<number, GecikmeOrnegi[]>();
  for (const { firmaId, ...o } of await sorgular.gecikmeGruplari(db, tekil, donemBasi, donemSonu)) firmalar.set(firmaId, [...(firmalar.get(firmaId) ?? []), o]);
  return new Map([...firmalar].map(([firmaId, l]) => [firmaId, { firmaId, donemBasi, donemSonu, kaynaklar: gecikmeOzetleri(l) }]));
}

// Geçerli ağırlık sürümü (2456-2 c): en büyük numaralı satır. Göç başlangıç sürümünü yazdığı için hep vardır.
async function gecerliAgirlik(db: Db): Promise<sorgular.AgirlikSatiri> {
  const a = await sorgular.gecerliAgirlik(db);
  if (!a) throw new Error('Karne ağırlıkları bulunamadı.');
  return a;
}

async function karneHesapla2(db: Db, tekil: readonly number[], an: number, agirlik: sorgular.AgirlikSatiri): Promise<Map<number, KarneOzeti>> {
  const { donemBasi, donemSonu } = karneDonemi(tesisGunu(an));
  const teslimler = await sorgular.teslimGruplari(db, tekil, donemBasi, donemSonu);
  const lotlar = await sorgular.lotGruplari(db, tekil, donemBasi, donemSonu, TESIS_SAAT_DILIMI);
  const elleler = await sorgular.hizmetGruplari(db, tekil, donemBasi, donemSonu, TESIS_SAAT_DILIMI);
  const sayilar = new Map<number, KarneSayilari>(tekil.map((id) => [id, {
    teslimToplam: 0, teslimZamaninda: 0, teslimTam: 0, lotKararlari: {} as Partial<Record<LotKarari, number>>,
    satinAlma: { sayi: 0, toplam: 0 }, kalite: { sayi: 0, toplam: 0 },
  }]));
  for (const t of teslimler) {
    const s = sayilar.get(t.firmaId);
    if (!s) continue;
    s.teslimToplam += t.sayi;
    if (zamanindaMi(t)) s.teslimZamaninda += t.sayi;
    if (t.tam) s.teslimTam += t.sayi;
  }
  for (const l of lotlar) {
    const s = sayilar.get(l.firmaId);
    if (s) s.lotKararlari[l.lotKarari] = (s.lotKararlari[l.lotKarari] ?? 0) + l.sayi;
  }
  for (const h of elleler) {
    const s = sayilar.get(h.firmaId);
    if (s) s[h.tur === 'kalite' ? 'kalite' : 'satinAlma'] = { sayi: h.sayi, toplam: h.toplam };
  }
  return new Map([...sayilar].map(([id, s]) => [id, { firmaId: id, donemBasi, donemSonu, ...karneHesapla(s, agirlik.agirliklar, agirlik.surum) }]));
}

// Kayan 12 aylık karne (hesap sürümü 2, 2456); dönem sunucunun tesis gününde biter. Teklif kıyası ve firma kartı buradan okur.
export async function karneOzetleri(db: Db, idler: readonly number[], an: number = Date.now()): Promise<Map<number, KarneOzeti>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return karneHesapla2(db, tekil, an, await gecerliAgirlik(db));
}

// 5579: lotun gelen ve hatalı adedi Kalite Merkezi'ndedir (o modül bunu ithal eder); sunucu/kablolama bağlar. Bağ yoksa oran null kalır.
export type LotAdediCozucusu = (db: Db, anahtarlar: readonly string[]) => Promise<ReadonlyMap<string, LotAdedi>>;
let lotAdetleri: LotAdediCozucusu | null = null;
export function lotAdediCozucusuKaydet(c: LotAdediCozucusu | null): void { lotAdetleri = c; }
async function hataliParcalar(db: Db, idler: readonly number[], an: number): Promise<Map<number, HataliParca | null>> {
  if (lotAdetleri === null || idler.length === 0) return new Map();
  const { donemBasi, donemSonu } = karneDonemi(tesisGunu(an));
  const lotlar = await sorgular.kaliteLotlari(db, idler, donemBasi, donemSonu, TESIS_SAAT_DILIMI);
  const adetler = await lotAdetleri(db, lotlar.map((l) => l.anahtar));
  const firmalar = new Map<number, LotAdedi[]>();
  for (const { firmaId, anahtar } of lotlar) {
    const a = adetler.get(anahtar);
    if (a) firmalar.set(firmaId, [...(firmalar.get(firmaId) ?? []), a]);
  }
  return new Map([...firmalar].map(([id, l]) => [id, hataliParcaOrani(l)]));
}
// Kalite Merkezi göstergesi ve karnesi firma kartıyla aynı sayıyı okur. Oranı çıkmayan firma listede yoktur, sıfır sayılmaz.
export async function tedarikciHataliParcalari(db: Db, an: number = Date.now()): Promise<(HataliParca & { firmaId: number })[]> {
  const idler = (await sorgular.tumFirmalar(db)).filter((f) => tedarikciOlabilirMi(f.tur)).map((f) => f.id);
  return [...await hataliParcalar(db, idler, an)].flatMap(([firmaId, h]) => (h === null ? [] : [{ firmaId, ...h }]));
}

export async function firmaKarnesi(db: Db, id: number): Promise<KarneCevabi> {
  await firmaGetir(db, id);
  const ozet = await karneOzetleri(db, [id]);
  const yillik = await sorgular.yillikKarneler(db, id, YILLIK_KARNE_SINIRI);
  const hizmet = await sorgular.hizmetPuanlari(db, id, HIZMET_PUANI_SINIRI);
  const karne = ozet.get(id);
  if (!karne) throw new Error('Karne hesaplanamadı.');
  const adlar = await kisiAdlari(db, [...yillik.map((y) => y.degerlendirenId), ...hizmet.map((h) => h.girenId)]);
  const ad = (kisiId: number): string => adlar.get(kisiId) ?? `#${kisiId}`;
  return {
    karne,
    hataliParca: (await hataliParcalar(db, [id], Date.now())).get(id) ?? null,
    yillikKarneler: yillik.map(({ degerlendirenId, ...y }) => ({ ...y, degerlendiren: ad(degerlendirenId) })),
    hizmetPuanlari: hizmet.map(({ girenId, ...h }) => ({ ...h, giren: ad(girenId) })),
  };
}

async function karneYazilabilir(db: Db, id: number): Promise<void> {
  const firma = await sorgular.firmaGetir(db, id, true);
  if (!firma) throw bulunamadi('Firma bulunamadı.');
  const hata = karneYazmaHatasi(firma.tur);
  if (hata) throw gecersiz(hata);
}

// Kişi ve zaman sunucudan yazılır; gövde yalnız puanı ve notu taşır. Tür uçtan gelir: satın alma değerlendirmesi satin-alma.yaz,
// Kalite değerlendirmesi kalite-merkezi.onayla ister (2456-3 a).
export async function ellePuanEkle(db: Db, kullanici: Kullanici, id: number, tur: EllePuanTuru, g: HizmetPuaniGovdesi): Promise<KarneCevabi> {
  await karneYazilabilir(db, id);
  await sorgular.hizmetPuaniEkle(db, id, tur, g.puan, g.not ?? null, kullanici.id);
  return firmaKarnesi(db, id);
}

// Yıllık karne o anki kayan karnenin kaydıdır; puanı, sınıfı, hesap sürümü ve bileşenleri sunucu yazar. Eski sütunlar grup değerini taşır.
export async function yillikKarneEkle(db: Db, kullanici: Kullanici, id: number, g: YillikKarneGovdesi): Promise<KarneCevabi> {
  await karneYazilabilir(db, id);
  const karne = (await karneOzetleri(db, [id])).get(id);
  if (!karne) throw new Error('Karne hesaplanamadı.');
  await kisitKorumali(YILLIK_KARNE_KISITLARI, () => sorgular.yillikKarneEkle(db, {
    firmaId: id, yil: g.yil, teslimOrani: karne.teslim.oran, kalitePuani: karne.kalite.puan, hizmetPuani: karne.hizmet.puan,
    // Az veride karne puanı gösterilir ama sınıfsızdır; kayıt (ISO 9001 8.4.1) yalnız sınıflı puanı tutar, bileşenler yine saklanır.
    puan: karne.sinif === null ? null : karne.puan, sinif: karne.sinif, not: g.not ?? null, degerlendirenId: kullanici.id, hesapSurumu: karne.hesapSurumu,
    bilesenler: karne.bilesenler,
  }));
  return firmaKarnesi(db, id);
}

// ---- Değerlendirme matrisi ve ağırlıklar (2456) ----

async function agirlikSurumu(db: Db, a: sorgular.AgirlikSatiri): Promise<KarneAgirlikSurumu> {
  const adlar = a.degistirenId === null ? new Map<number, string>() : await kisiAdlari(db, [a.degistirenId]);
  return { surum: a.surum, agirliklar: a.agirliklar, gerekce: a.gerekce, olusturma: a.olusturma,
    degistiren: a.degistirenId === null ? null : (adlar.get(a.degistirenId) ?? `#${a.degistirenId}`) };
}

export async function karneAgirliklari(db: Db): Promise<KarneAgirlikCevabi> {
  const gecmis = await sorgular.agirlikGecmisi(db, KARNE_AGIRLIK_GECMISI_SINIRI);
  const adlar = await kisiAdlari(db, gecmis.flatMap((a) => (a.degistirenId === null ? [] : [a.degistirenId])));
  const cevir = (a: sorgular.AgirlikSatiri): KarneAgirlikSurumu => ({ surum: a.surum, agirliklar: a.agirliklar, gerekce: a.gerekce,
    olusturma: a.olusturma, degistiren: a.degistirenId === null ? null : (adlar.get(a.degistirenId) ?? `#${a.degistirenId}`) });
  const gecerli = gecmis[0];
  if (!gecerli) throw new Error('Karne ağırlıkları bulunamadı.');
  return { gecerli: cevir(gecerli), gecmis: gecmis.map(cevir) };
}

// 2456-2 c: yalnız yönetici (musteri-tedarikci.karne-agirlik) değiştirir; her değişiklik yeni sürümdür, kişi ve zaman sunucudan.
// Geçerli sürüm satırı kilitlenir; iki eş zamanlı değişiklikten ikincisi çakışma alır (MT-33).
export async function karneAgirlikDegistir(db: Db, kullanici: Kullanici, g: KarneAgirlikGovdesi): Promise<KarneAgirlikCevabi> {
  const gecerli = await sorgular.gecerliAgirlik(db, true);
  if (!gecerli) throw new Error('Karne ağırlıkları bulunamadı.');
  const hata = agirlikSurumHatasi(g.surum, gecerli.surum);
  if (hata) throw cakisma(hata);
  await sorgular.agirlikEkle(db, gecerli.surum + 1, g.agirliklar, g.gerekce, kullanici.id);
  return karneAgirliklari(db);
}

// Matris: aktif tedarikçi ve "ikisi" türündeki firmalar; puana göre değil ada göre sıralı gelir, ekran sıralar.
export async function degerlendirmeMatrisi(db: Db, an: number = Date.now()): Promise<DegerlendirmeCevabi> {
  const firmalar = await sorgular.degerlendirilecekFirmalar(db, DEGERLENDIRME_SINIRI + 1);
  const kesildi = firmalar.length > DEGERLENDIRME_SINIRI;
  const liste = firmalar.slice(0, DEGERLENDIRME_SINIRI);
  const agirlik = await gecerliAgirlik(db);
  const idler = liste.map((f) => f.id);
  const simdi = idler.length === 0 ? new Map<number, KarneOzeti>() : await karneHesapla2(db, idler, an, agirlik);
  const onceki = idler.length === 0 ? new Map<number, KarneOzeti>() : await karneHesapla2(db, idler, an - KARNE_ONCEKI_DONEM_GUNU * 86_400_000, agirlik);
  const hatali = await hataliParcalar(db, idler, an);
  return {
    satirlar: liste.map((f) => ({ firmaId: f.id, kod: f.kod, ad: f.ad, fason: f.fason, karne: simdi.get(f.id)!, hataliParca: hatali.get(f.id) ?? null, oncekiPuan: onceki.get(f.id)?.puan ?? null })),
    agirliklar: await agirlikSurumu(db, agirlik),
    kesildi,
  };
}

// ---- Logo'dan cari (2118; 2118-1 a, 2118-2 a, 2118-3 a) ----

// Logo modülü bu modülü ithal eder; ters yöndeki okuma sunucu/kablolama.ts'nin bağladığı çözücülerledir. Bağlanmamışsa okuma "kapalı" döner.
export type LogoCariSonucu<T> = { tur: 'tamam'; veri: T } | { tur: 'kapali' | 'ortam-degiskeni-yok' | 'hata'; ileti: string };
export type LogoCariAramaCozucusu = (db: Db, kisiId: number, metin: string) => Promise<LogoCariSonucu<LogoCariBilgisi[]> | { tur: 'mesgul'; ileti: string }>;
export type LogoCariOkumaCozucusu = (db: Db, kod: string) => Promise<LogoCariSonucu<LogoCariBilgisi | null>>;
let logoCariAramasi: LogoCariAramaCozucusu | null = null;
let logoCariOkumasi: LogoCariOkumaCozucusu | null = null;
export function logoCariCozuculeriKaydet(c: { ara: LogoCariAramaCozucusu; oku: LogoCariOkumaCozucusu } | null): void {
  logoCariAramasi = c?.ara ?? null;
  logoCariOkumasi = c?.oku ?? null;
}
// 3391-2 a: CRM kodu seçimi Logo'daki bağları okur (logo modülü kaydeder). Bağ yoksa veri null.
export type LogoCrmKodCozucusu = (db: Db, cariKodu: string) => Promise<LogoCariSonucu<{ kodlar: string[]; secilebilir: boolean } | null>>;
let logoCrmKodlari: LogoCrmKodCozucusu | null = null;
export function logoCrmCozucusuKaydet(c: LogoCrmKodCozucusu | null): void { logoCrmKodlari = c; }

// 4764: Logo carilerinin saklanan CRM durumu (logo modülü kaydeder); haritada olmayan kod bilinmiyordur.
export type LogoCariCrmCozucusu = (db: Db, kodlar: readonly string[]) => Promise<{ neden: string | null; sonOkuma: string | null; durumlar: ReadonlyMap<string, 'var' | 'yok'> }>;
let logoCariCrm: LogoCariCrmCozucusu | null = null;
export function logoCariCrmKaydet(c: LogoCariCrmCozucusu | null): void { logoCariCrm = c; }
const cariCrmOku: LogoCariCrmCozucusu = async (db, kodlar) =>
  (logoCariCrm ? logoCariCrm(db, kodlar) : { neden: 'Logo CRM durumu bu sunucuda bağlı değil.', sonOkuma: null, durumlar: new Map() });

// 3474-1: Logo geçişi tam listesi Logo cari aynasını okur (logo modülü kaydeder); bağlı değilse liste boştur.
export type LogoCariAynasiCozucusu = (db: Db) => Promise<{ acik: boolean; sonOkuma: string | null; cariler: { kod: string; ad: string | null }[] }>;
let logoCariAynasi: LogoCariAynasiCozucusu | null = null;
export function logoCariAynasiKaydet(c: LogoCariAynasiCozucusu | null): void { logoCariAynasi = c; }
// Geri almada açılan firma pasife alınır; pasife almayı engelleyen finans kuralı (FNS-60) finansın kaydettiği çözücüyle sorulur.
export type FirmaPasifEngeliCozucusu = (db: Db, firmaId: number, kullanici: Kullanici) => Promise<string | null>;
let firmaPasifEngeli: FirmaPasifEngeliCozucusu | null = null;
export function firmaPasifEngeliKaydet(c: FirmaPasifEngeliCozucusu | null): void { firmaPasifEngeli = c; }

const BAGLI_DEGIL: LogoCariSonucu<never> = { tur: 'kapali', ileti: 'Logo cari okuması bu sunucuda bağlı değil.' };

// Alma ve bağlama komutu köprüye gitmez: kişinin aramada ya da tek okumada gördüğü cari süreç belleğinde tutulur (tek sunucu).
// Bellek sınırlıdır; dolunca en eski girdi düşer. Sunucu yeniden başlarsa kullanıcı yeniden arar.
const BELLEK_EN_COK = 2000;
const cariBellegi = new Map<string, { cari: LogoCariBilgisi; zaman: number }>();
const bellekAnahtari = (kisiId: number, kod: string) => `${kisiId}:${kod.toUpperCase()}`;
let saat: () => number = Date.now;
export function logoCariSaatiKur(s: (() => number) | null): void { saat = s ?? Date.now; }
function bellegeYaz(kisiId: number, cariler: readonly LogoCariBilgisi[]): void {
  const simdi = saat();
  for (const cari of cariler) {
    const anahtar = bellekAnahtari(kisiId, cari.kod);
    cariBellegi.delete(anahtar);
    cariBellegi.set(anahtar, { cari, zaman: simdi });
  }
  for (const anahtar of cariBellegi.keys()) {
    if (cariBellegi.size <= BELLEK_EN_COK) break;
    cariBellegi.delete(anahtar);
  }
}
function bellektenOku(kisiId: number, kod: string): LogoCariBilgisi {
  const girdi = cariBellegi.get(bellekAnahtari(kisiId, kod));
  if (!girdi || !logoCariBellegiGecerliMi(girdi.zaman, saat())) {
    throw cakisma('Logo carisinin bilgisi eskidi ya da bulunamadı; cariyi Logo\'da yeniden arayın.');
  }
  return girdi.cari;
}

async function logoCariSatirlari(db: Db, cariler: readonly LogoCariBilgisi[]): Promise<LogoCariSatiri[]> {
  if (cariler.length === 0) return [];
  const oneriler = cariler.map(logoCariOnerisi);
  const adaylar = await sorgular.logoCariAdaylari(db, {
    kayitNolar: cariler.map((c) => c.logoKayitNo),
    kodlar: cariler.map((c) => c.kod.toUpperCase()),
    vergiNolar: oneriler.flatMap((o) => (o.vergiNo === null ? [] : [o.vergiNo])),
  });
  const crm = await cariCrmOku(db, cariler.map((c) => c.kod));
  return cariler.map((c, i) => ({
    logoCrm: crm.durumlar.get(c.kod) ?? 'bilinmiyor',
    logoKayitNo: c.logoKayitNo, kod: c.kod, ad: c.ad, aktif: c.aktif, vergiNo: c.vergiNo ?? c.tcKimlikNo, il: c.il, telefon: c.telefon,
    eslesme: logoCariEslesmesi(c, adaylar), alinamaz: logoCariKoduHatasi(c.kod), oneri: oneriler[i]!,
  }));
}

// Okuma transaction dışındadır (uç txDisi): köprü 60 saniyeye kadar bekleyebilir; eşleşme sorgusu doğrudan veritabanıyla koşar.
export async function logodaCariAra(db: Db, kullanici: Kullanici, metin: string): Promise<LogoCariAramaCevabi> {
  const r = logoCariAramasi ? await logoCariAramasi(db, kullanici.id, metin) : BAGLI_DEGIL;
  if (r.tur !== 'tamam') return { durum: r.tur, ileti: r.ileti, cariler: [] };
  const cariler = r.veri.slice(0, LOGO_CARI_SONUC_SINIRI);
  bellegeYaz(kullanici.id, cariler);
  return { durum: 'tamam', ileti: r.veri.length > cariler.length ? `İlk ${LOGO_CARI_SONUC_SINIRI} cari gösteriliyor; aramayı daraltın.` : null, cariler: await logoCariSatirlari(db, cariler) };
}

export async function logodanCariOku(db: Db, kullanici: Kullanici, kod: string): Promise<LogoCariCevabi> {
  const r = logoCariOkumasi ? await logoCariOkumasi(db, kod) : BAGLI_DEGIL;
  if (r.tur !== 'tamam') return { durum: r.tur, ileti: r.ileti, cari: null };
  if (r.veri === null) return { durum: 'tamam', ileti: 'Bu kodla Logo\'da cari yok.', cari: null };
  bellegeYaz(kullanici.id, [r.veri]);
  return { durum: 'tamam', ileti: null, cari: (await logoCariSatirlari(db, [r.veri]))[0]! };
}

// 2118-2 a: TMI'de eşleşen firma varsa yeni kart açılmaz. Kod ve Logo cari kodu Logo kodudur (2118-1 a); kalan alanlar formdan gelir.
export async function logodanFirmaAl(db: Db, kullanici: Kullanici, g: LogodanFirmaAlGovdesi & FirmaKimligi & { siniflandirma?: SiniflandirmaIcerigi | undefined }): Promise<Firma> {
  const cari = bellektenOku(kullanici.id, g.logoKodu);
  const kodHatasi = logoCariKoduHatasi(cari.kod);
  if (kodHatasi) throw gecersiz(kodHatasi);
  const oneri = logoCariOnerisi(cari);
  const eslesme = logoCariEslesmesi(cari, await sorgular.logoCariAdaylari(db, {
    kayitNolar: [cari.logoKayitNo], kodlar: [cari.kod.toUpperCase()], vergiNolar: oneri.vergiNo === null ? [] : [oneri.vergiNo],
  }));
  if (eslesme) {
    const ad = eslesme.kod === null ? eslesme.ad : `${eslesme.kod} ${eslesme.ad}`;
    throw cakisma(`Bu cari TMI'de var: ${ad}. Yeni kart açılmaz; firmayı Logo'ya bağlayın.`, { firmaId: eslesme.firmaId });
  }
  const { logoKodu: _, ...kimlik } = g;
  const firma = await firmaEkle(db, kullanici, { ...kimlik, kod: cari.kod, logoCariKodu: cari.kod });
  const bagli = await kisitKorumali(FIRMA_KISITLARI, () => sorgular.logoBagiYaz(db, firma.id, firma.surum, { logoCariKodu: cari.kod, logoKayitNo: cari.logoKayitNo }, kullanici.id));
  if (!bagli) throw new Error('Logo bağı yazılamadı.');
  return bagli;
}

// Bağlama Logo kayıt numarasını, cari kodunu ve firma kodunu (3473: Logo cari kodu) yazar; öteki alanlara dokunmaz (2116-2 a).
export async function firmayiLogoyaBagla(db: Db, kullanici: Kullanici, id: number, g: LogoyaBaglaGovdesi & { surum: number }): Promise<Firma> {
  const cari = bellektenOku(kullanici.id, g.logoKodu);
  const eski = await kilitliGetir(db, id, g.surum);
  if (!logoyaBaglanabilir(eski, cari.kod)) {
    throw gecersiz(eski.logoKayitNo !== null
      ? 'Firma zaten Logo\'ya bağlı.'
      : logoCariKoduHatasi(cari.kod) ?? 'Firmanın Logo cari kodu bu cariyle aynı değil; bağlanamaz.');
  }
  const cakisan = await sorgular.koduKullananFirma(db, cari.kod, id);
  if (cakisan !== null) throw gecersiz(logoKoduCakismasi(cari.kod, cakisan));
  const yeni = await kisitKorumali(FIRMA_KISITLARI, () => sorgular.logoBagiYaz(db, id, g.surum, { logoCariKodu: cari.kod, logoKayitNo: cari.logoKayitNo }, kullanici.id));
  if (!yeni) throw eskiSurum();
  return yeni;
}

// 3391-2 a: tekliflerde kullanılacak CRM satış müşterisi. Seçilen kod Logo'da bu cariye bağlı olmalı ve yardımcı seçimi desteklemeli;
// seçimi kaldırmak Logo'ya sormaz. Logo'ya yazılmaz. Okuma transaction içindedir (yardımcı GET; kısa).
export async function firmaLogoCrmSec(db: Db, kullanici: Kullanici, id: number, g: { kod: string | null; surum: number }): Promise<Firma> {
  const eski = await kilitliGetir(db, id, g.surum);
  const cari = eski.logoCariKodu?.trim() ?? '';
  if (cari === '') throw gecersiz('Firmanın Logo cari kodu yok; CRM satış müşterisi seçilemez.');
  let kod: string | null = null;
  if (g.kod !== null) {
    if (logoCrmKodlari === null) throw gecersiz('Logo CRM okuması bu sunucuda bağlı değil.');
    const r = await logoCrmKodlari(db, cari);
    if (r.tur !== 'tamam') throw gecersiz(r.ileti);
    if (r.veri === null) throw gecersiz(`Cari ${cari} Logo'da hiçbir CRM satış müşterisine bağlı değil; bağ Logo'da kurulur.`);
    if (!r.veri.secilebilir) throw gecersiz('Logo yardımcısı CRM satış müşterisi seçimini desteklemiyor; yardımcı güncellenince seçilebilir.');
    const bulunan = r.veri.kodlar.find((k) => k.toUpperCase() === g.kod?.toUpperCase());
    if (bulunan === undefined) throw gecersiz(`CRM satış müşterisi ${g.kod} Logo'da cari ${cari} ile bağlı değil.`);
    kod = bulunan;
  }
  const yeni = await kisitKorumali(FIRMA_KISITLARI, () => sorgular.firmaLogoCrmYaz(db, id, g.surum, { cariKodu: cari, kod }, kullanici.id));
  if (!yeni) throw eskiSurum();
  return yeni;
}

// 3343: toplu bağlama ve alma. Her cari kendi ara noktasında işlenir: reddedilen satırın yazıları geri alınır, ötekiler kalır.
// Kural reddi dışındaki hata (süre aşımı, kilitlenme) bütün komutu durdurur; yarım kalan iş "reddedildi" diye bildirilmez.
// Toplu almada form yoktur: aramadaki öneri olduğu gibi yazılır; öneri kart kurallarına uymuyorsa satır reddedilir, cari tek tek alınır.
export async function logoCarileriniTopluIsle(db: Db, kullanici: Kullanici, g: z.output<typeof logoCariTopluGovdesi>): Promise<LogoCariTopluCevabi> {
  const sonuclar: LogoCariTopluSonucu[] = [];
  const izler: sorgular.LogoGecisIzi[] = [];
  const izle = (s: LogoCariTopluSonucu, r: KayitNoktasiSonucu<Firma>, onceki: sorgular.LogoBagOncesi | null) => {
    izler.push({
      sira: izler.length, tur: s.islem, logoKodu: s.logoKodu, tamam: s.tamam, firmaId: r.tamam ? r.deger.id : null, ileti: s.ileti,
      firmaSurumu: r.tamam ? r.deger.surum : null, onceki: r.tamam && s.islem === 'bagla' ? onceki : null,
    });
  };
  for (const b of g.bagla) {
    const once = await sorgular.firmaGetir(db, b.firmaId);
    const onceki = once && { kod: once.kod, logoCariKodu: once.logoCariKodu, logoGonderimDurumu: once.logoGonderimDurumu };
    const r = await kayitNoktasi(db, () => firmayiLogoyaBagla(db, kullanici, b.firmaId, { logoKodu: b.logoKodu, surum: b.surum }));
    const s = topluSonucu(b.logoKodu, 'bagla', r);
    sonuclar.push(s);
    izle(s, r, onceki);
  }
  for (const a of g.al) {
    const r = await kayitNoktasi(db, () => {
      const kimlik = firmaKimligi.safeParse(logoCariOnerisi(bellektenOku(kullanici.id, a.logoKodu)));
      if (!kimlik.success) {
        throw gecersiz(`Logo bilgisi firma kartına uymuyor (${kimlik.error.issues[0]?.message ?? 'geçersiz alan'}); cariyi tek tek alın.`);
      }
      return logodanFirmaAl(db, kullanici, { ...kimlik.data, logoKodu: a.logoKodu });
    });
    const s = topluSonucu(a.logoKodu, 'al', r);
    sonuclar.push(s);
    izle(s, r, null);
  }
  const islem = randomUUID();
  await sorgular.logoGecisIziYaz(db, islem, kullanici.id, izler);
  return { islem, sonuclar };
}

// 3474-1: Logo geçişi tam listesi. Sayılar ve süzgeç bütün aynadan, sayfa yalnız süzgece uyanlardan; Logo'ya istek gitmez.
export async function logoCariListesi(db: Db, q: z.output<typeof logoCariListeSorgusu>): Promise<LogoCariListeCevabi> {
  const sayilar = { tumu: 0, yeni: 0, baglanabilir: 0, bagli: 0, eslesik: 0, alinamaz: 0 };
  if (!logoCariAynasi) {
    return { baglanti: false, okuma: { acik: false, sonOkuma: null }, sayilar, suzgec: q.suzgec, uyan: 0, sayfa: 0, sonrakiSayfa: null, satirlar: [], secilebilir: [] };
  }
  const ayna = await logoCariAynasi(db);
  const adaylar = ayna.cariler.length === 0 ? [] : await sorgular.aynaAdaylari(db, ayna.cariler.map((c) => c.kod));
  const satirlar = ayna.cariler.map((c) => ({ ...c, ...aynaCariDurumu(c.kod, adaylar) }));
  for (const s of satirlar) { sayilar.tumu += 1; sayilar[s.durum] += 1; }
  const uyanlar = bellekteSirala(satirlar.filter((s) => (q.suzgec === 'tumu' || s.durum === q.suzgec) && (q.ara === undefined || aynadaAranir(s, q.ara)
    || s.adaylar.some((a) => a.kod !== null && aynadaAranir({ kod: a.kod, ad: a.ad }, q.ara!)))), q, { logo: (s) => s.kod, core: (s) => LOGO_CARI_LISTE_DURUMLARI.indexOf(s.durum) });
  const sayfa = uyanlar.slice(q.sayfa * LOGO_CARI_SAYFA_BOYU, (q.sayfa + 1) * LOGO_CARI_SAYFA_BOYU);
  return {
    baglanti: true, okuma: { acik: ayna.acik, sonOkuma: ayna.sonOkuma }, sayilar, suzgec: q.suzgec, uyan: uyanlar.length, sayfa: q.sayfa,
    sonrakiSayfa: (q.sayfa + 1) * LOGO_CARI_SAYFA_BOYU < uyanlar.length ? q.sayfa + 1 : null,
    satirlar: sayfa.map((s) => ({ kod: s.kod, ad: s.ad, durum: s.durum, alinamaz: s.alinamaz, adaylar: s.adaylar.slice(0, 10) })),
    secilebilir: uyanlar.filter((s) => s.durum === 'yeni' || s.durum === 'baglanabilir').slice(0, LOGO_CARI_TOPLU_SINIRI).map((s) => {
      const a = s.durum === 'baglanabilir' ? s.adaylar[0]! : null;
      return { kod: s.kod, islem: a ? 'bagla' as const : 'al' as const, firmaId: a?.firmaId ?? null, surum: a?.surum ?? null };
    }),
  };
}

// 3474-1: ön kontrol. Seçilen cariler sırayla Logo'dan okunur (uç transaction dışında, köprü tek sıradan); okunan kişinin belleğine
// yazılır ve vergi no dahil bugünkü eşleşmeyle döner. Okunamayan cari atlanır, ötekiler sürer; bağlantı kapalıysa ilk okumada durur.
export async function logoCariKartlariOku(db: Db, kullanici: Kullanici, kodlar: readonly string[]): Promise<LogoCariKartlariCevabi> {
  if (!logoCariOkumasi) return { durum: 'kapali', ileti: 'Logo cari okuması bu sunucuda bağlı değil.', cariler: [], okunamayan: [] };
  const okunan: LogoCariBilgisi[] = [];
  const okunamayan: { kod: string; ileti: string }[] = [];
  for (const kod of kodlar) {
    const r = await logoCariOkumasi(db, kod);
    if (r.tur === 'kapali' || r.tur === 'ortam-degiskeni-yok') return { durum: r.tur, ileti: r.ileti, cariler: [], okunamayan: [] };
    if (r.tur !== 'tamam') okunamayan.push({ kod, ileti: r.ileti });
    else if (r.veri === null) okunamayan.push({ kod, ileti: 'Logo\'da bu kodla cari yok.' });
    else okunan.push(r.veri);
  }
  bellegeYaz(kullanici.id, okunan);
  return { durum: 'tamam', ileti: null, cariler: await logoCariSatirlari(db, okunan), okunamayan };
}

function izSonucu(i: sorgular.LogoGecisIziSatiri) {
  return {
    logoKodu: i.logoKodu, islem: i.tur, tamam: i.tamam, ileti: i.ileti, geriAlindi: i.geriAlindi !== null, geriIleti: i.geriIleti,
    firma: i.firma && { id: i.firma.id, kod: i.firma.kod, ad: i.firma.ad },
  };
}
export async function logoCariSonIslem(db: Db, kullanici: Kullanici): Promise<LogoCariSonIslemCevabi> {
  const izler = await sorgular.logoGecisIzleri(db, kullanici.id, null);
  if (izler.length === 0) return { islem: null };
  return {
    islem: {
      islem: izler[0]!.islem, zaman: izler[0]!.zaman.toISOString(), satirlar: izler.map(izSonucu),
      // Atlanan satır (sonradan değişmiş firma) yeniden denenmez; şerit yalnız bekleyen satır varken geri al sunar.
      geriAlinabilir: izler.some((i) => i.tamam && i.geriAlindi === null && i.geriIleti === null),
    },
  };
}

// 3474-1 (fark 3): geri al yalnız CORE'da ve yalnız işlemden sonra değişmemiş firmada. Açılan firma silinmez, pasife alınır (MT-6);
// bağlama çözülür, önceki kod ve Logo cari kodu geri yazılır. Her satır kendi kayıt noktasındadır; olmayan atlanır ve nedeni izde kalır.
export async function logoCariGeriAl(db: Db, kullanici: Kullanici, islem: string): Promise<LogoCariGeriAlCevabi> {
  const izler = await sorgular.logoGecisIzleri(db, kullanici.id, islem, true);
  if (izler.length === 0) throw bulunamadi('Toplu işlem bulunamadı.');
  let geriAlinan = 0;
  const atlanan: LogoCariGeriAlCevabi['atlanan'] = [];
  const atla = async (i: sorgular.LogoGecisIziSatiri, neden: string) => {
    atlanan.push({ logoKodu: i.logoKodu, neden });
    await sorgular.logoGecisIziGeriAlindi(db, i.id, neden);
  };
  for (const i of izler) {
    if (!i.tamam || i.geriAlindi !== null) continue;
    const f = i.firma;
    if (f === null || f.surum !== i.firmaSurumu) { await atla(i, 'Firma işlemden sonra değişti.'); continue; }
    const r = await kayitNoktasi(db, async () => {
      if (i.tur === 'bagla') {
        const eskiKod = i.onceki!.kod;
        const kullanan = eskiKod === null ? null : await sorgular.koduKullananFirma(db, eskiKod, f.id);
        if (kullanan) throw gecersiz(`Eski kod ${eskiKod} artık ${kullanan.kod} ${kullanan.ad} firmasında; bağlama çözülmedi.`);
        if (!(await sorgular.logoBaginiGeriAl(db, f.id, f.surum, i.onceki!, kullanici.id, i.zaman))) throw eskiSurum();
      } else {
        const engel = firmaPasifEngeli ? await firmaPasifEngeli(db, f.id, kullanici) : null;
        if (engel) throw gecersiz(engel);
        if (f.aktif && !(await sorgular.firmaAktiflikYaz(db, f.id, f.surum, false, kullanici.id))) throw eskiSurum();
      }
      await firmaDegistiBildir(db, { firmaId: f.id, kaldirilanAdresId: null, kisiId: kullanici.id });
    });
    if (r.tamam) { geriAlinan += 1; await sorgular.logoGecisIziGeriAlindi(db, i.id, null); }
    else await atla(i, r.hata.message);
  }
  return { geriAlinan, atlanan };
}
function topluSonucu(logoKodu: string, islem: LogoCariTopluSonucu['islem'], r: KayitNoktasiSonucu<Firma>): LogoCariTopluSonucu {
  return r.tamam
    ? { logoKodu, islem, tamam: true, firma: { id: r.deger.id, kod: r.deger.kod, ad: r.deger.ad }, ileti: null }
    : { logoKodu, islem, tamam: false, firma: null, ileti: r.hata.message };
}

// 4612 a: proje kodu öneki (projeler okur); firma yoksa null.
export function firmaKisaltmasi(db: Db, id: number): Promise<string | null> {
  return sorgular.firmaKisaltmasi(db, id);
}
