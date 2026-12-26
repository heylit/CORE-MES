import type { Db } from '#cekirdek/db.ts';
import { FAZLA_MESAI_TURLERI, resmiTatilTarihleri } from './kurallar.ts';
import { calisanPersonelSatirlari, departmanSatirlari, gunDevamKisiNolari, hesapsizGunKayitlari, izinliKisiNolari, kisilerinCikisSatirlari, kisilerinDepartmanSatirlari, kisilerinIsEpostaSatirlari, resmiTatilListesi } from './sorgular.ts';

// IK-54: o gün onaylı izinde ya da raporda olan kişilerin kimlikleri (kisi.id); anomali hesabında bu kişiler beklenene girmez.
// Eşleme personel kartındaki "TMI kullanıcısı" alanıdır (ik_personel.kisi_id); bu alanı boş personelin izni sayılmaz.
export function izinliKisiler(db: Db, tarih: string): Promise<number[]> {
  return izinliKisiNolari(db, tarih);
}

// IK-76 (İdari İşler yemek sayısı): o gün fazla mesai, hafta tatili ya da resmi tatil çalışması kaydı olan kişilerin kimlikleri (kisi.id).
// Onay beklemede olan da sayılır (yemek önceden planlanır); eşleme ve bağsız personel IK-54 ile aynı.
export function gununFazlaMesaisi(db: Db, tarih: string): Promise<number[]> {
  return gunDevamKisiNolari(db, tarih, FAZLA_MESAI_TURLERI);
}

// IK-80 (soru 142 b): resmî tatillerin sahibi İK'dır. Vardiya takvimi tatil günlerini buradan okur; bordro aynı listeyi kullanır.
// İK ayarı hiç kaydedilmediyse liste boştur: bordro motorunun varsayılan listesi kimsenin girmediği günleri takvimde kapatmasın.
// Tarihler YYYY-AA-GG, aralık iki ucu dahil, tarih sırasıyla. Yetki denetlemez.
export async function resmiTatilGunleri(db: Db, baslangic: string, bitis: string): Promise<{ tarih: string; ad: string | null }[]> {
  return resmiTatilTarihleri((await resmiTatilListesi(db)) ?? [], baslangic, bitis);
}

// 4931: aralığa değen, bordrosu kesinleşmiş aylar (YYYY-AA); vardiya düzeltmesinin uyarısı. Yalnız ay döner. Yetki denetlemez.
export { bordrosuKesinAylar } from './sorgular.ts';

// W8 (18.1): işten çıkan kişi çıkış tarihinden sonra takvimde ve kapasitede yoktur; Vardiya bu tarihi buradan okur. Çıkış günü çalışma
// günüdür (puantaj da yalnız sonrasını reddeder). Personel kaydı olmayan kişi haritada yoktur; çıkışı girilmemiş personel null. Tek sorgu,
// boş dizide sorgu atılmaz. Yetki denetlemez.
export async function kisilerinCikisTarihleri(db: Db, kisiIdleri: readonly number[]): Promise<Map<number, string | null>> {
  const tekil = [...new Set(kisiIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await kisilerinCikisSatirlari(db, tekil)).map((r) => [r.kisi_id, r.cikis_tarihi]));
}

// 4932: Nizamiye'nin acil durum yoklaması; yalnız ad ve sicil çıkar. Bağı kablolama kurar. Yetki denetlemez.
export { calisanPersonelSatirlari as calisanPersonel } from './sorgular.ts';

export interface HesapsizCalisan { no: number; ad: string; sicilNo: string | null; departmanNo: number | null; izinli: boolean; calismaKaydi: boolean }
// 4956 (İdari İşler yemek sayısı): o gün çalışan, hesabı bağlı olmayan personel; aynı çalışan listesinden. Hesabı olan kişi IK-54 ve IK-76
// işlevlerindedir, burada yoktur. `calismaKaydi`: o gün fazla mesai ya da tatil çalışması kaydı var, onay beklese de. Yetki denetlemez.
export async function hesapsizCalisanlar(db: Db, tarih: string): Promise<HesapsizCalisan[]> {
  const calisan = (await calisanPersonelSatirlari(db, tarih)).filter((p) => p.kisiId === null && (p.iseGiris === null || p.iseGiris <= tarih));
  if (calisan.length === 0) return [];
  const kayit = new Map((await hesapsizGunKayitlari(db, tarih, FAZLA_MESAI_TURLERI)).map((k) => [k.no, k]));
  return calisan.map(({ no, ad, sicilNo, departmanNo }) => ({ no, ad, sicilNo, departmanNo, izinli: kayit.get(no)?.izinli ?? false, calismaKaydi: kayit.get(no)?.calismaKaydi ?? false }));
}

// 2452: Vardiya iş günü sorgusu kişinin departmanını (departman varsayılan vardiyası), vardiya ekranı departman listesini okur. Personel
// kaydı olmayan kişi haritada yoktur; departmanı boş ya da iptal ise null. Tek sorgu, boş dizide sorgu atılmaz. Yetki denetlemez.
export async function kisilerinDepartmanlari(db: Db, kisiIdleri: readonly number[]): Promise<Map<number, number | null>> {
  const tekil = [...new Set(kisiIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await kisilerinDepartmanSatirlari(db, tekil)).map((r) => [r.kisi_id, r.departman_no]));
}
export { departmanButceKaynagi } from './servis.ts';
export type { DepartmanButceKaynagi } from './servis.ts';
export const departmanListesi = (db: Db): Promise<{ no: number; ad: string }[]> => departmanSatirlari(db);
// 4947 madde 22 (Soru 1 a): birim müdürü yalnız yöneticisi olduğu departmanın bütçe sonucunu görür. Yetki denetlemez.
export { yonetilenDepartmanSatirlari as yonettigiDepartmanlar } from './sorgular.ts';
// 2452 (S3 a): vardiyası bulunamayan kişinin iş günü İK ayarıyla sayılır (pazartesi-cuma, ayar açıksa cumartesi).
export { cumartesiIsGunu } from './servis.ts';

// Kart #1322 (Arkon Operatör Özetim): kişinin fazla mesaisi, izinleri ve kalan yıllık izni. Kişi `ik_personel.kisi_id` ile eşleşir; bağı yoksa
// null döner. Yetki ve kapsam çağıranın ucundadır. Tarihler YYYY-AA-GG, aralıklar iki ucu dahil.
export { genelIzinTuru } from './kurallar.ts';
export { kisininFazlaMesaisi, kisininIzinleri, kisininKalanIzni } from './servis.ts';
// kisininIzinleri'nin toplu hâli (Vardiya takvimi, yük testi 2026-10-18): tek sorgu; personel kaydı olmayan kişi haritada yoktur.
export { kisilerinIzinleri } from './servis.ts';
export type { FazlaMesaiOzeti, KalanIzin, KisiIzni } from './servis.ts';
// Takvim (891): aralıkta başlayan izinler, personel adıyla; reddedilen ve iptal gelmez. Yetki denetlemez; çağıran ik.oku'yu denetler.
export { takvimKayitlari } from './servis.ts';

// Profil sayfası (her çalışan, kendi kaydı): İK kartından çalışana açık alanlar; ücret, kimlik, banka ve sağlık alanı dönmez. Bağ yoksa null.
export { kisininPersonelKarti } from './servis.ts';
export type { PersonelKarti } from './servis.ts';
// Puantaj planı (kart #1571) ve kişi sayfasının Vardiya bölümü (soru 75): Vardiya İK'yı okuduğu için ters yöndedir; çözücüleri sunucu/kablolama.ts bağlar (ADR 0006).
export { isGunuCozucusu, puantajAralikCozucusu, puantajTakvimCozucusu, vardiyaMatrisCozucusu, vardiyaTanimCozucusu } from './servis.ts';
export type { IsGunuCozucusu, PuantajAralikCozucusu, PuantajTakvimCozucusu, VardiyaMatrisCozucusu, VardiyaTanimCozucusu } from './servis.ts';
// IK-74 çıkış uyarısı (244 a): açık zimmetler İdari İşler'den, aynı ters bağla.
export { acikZimmetCozucusu } from './servis.ts';
export type { AcikZimmetCozucusu } from './servis.ts';
// 2602-a (2603 a, 2606 a): departman başına, çalışılan saatle ağırlıklı grup saat maliyeti; kişi başı değer ve brüt İK dışına çıkmaz.
// Ay "YYYY-MM". Küçük grupta (3 kişiden az) ekrana gidebilen iki işlev null verir; `...YalnizHesapIcin` gerçek değeri yalnız sunucu içi
// toplam hesabı için verir (cevaba konmaz). Aynı istekte aynı ay için bir kez çağrılır (her çağrı ayın puantajını okur). Yetki denetlemez.
export { grupSaatMaliyetleri, kisilerinGrupSaatMaliyeti, kisilerinGrupSaatMaliyetiYalnizHesapIcin } from './saat-maliyeti/servis.ts';
export type { GrupDegeri, KisiGrupDegeri } from './saat-maliyeti/servis.ts';
// IK-87 (2653, 2657 a): küçük grupların tek havuz değeri, YALNIZ SUNUCU İÇİ TOPLAM İÇİN (cevaba konmaz); havuz 3 kişiden azsa null.
export { kucukGrupHavuzuYalnizHesapIcin } from './saat-maliyeti/servis.ts';
export type { HavuzDegeri } from './saat-maliyeti/servis.ts';
// IK-88 (2647 a) ve IK-89 (2659): genel gider personel bileşenleri; yalnız toplam, kişi değeri ve brüt dışarı çıkmaz. Ay "YYYY-MM".
// Ekran işlevleri küçük birleşik grupta (3 kişiden az) tutarı null verir; `...YalnizHesapIcin` gerçek tutarı yalnız sunucu içi toplam için
// verir (cevaba ayrı alan olarak konmaz). Katılım kaynağını kablolama verir (uretim-emirleri katilimSureleri). Yetki denetlemez.
export { dogrudanEmilmeyenToplami, dogrudanEmilmeyenToplamiYalnizHesapIcin, dolayliPersonelToplami, dolayliPersonelToplamiYalnizHesapIcin } from './saat-maliyeti/servis.ts';
export type { KatilimKaynagi, PersonelToplami } from './saat-maliyeti/servis.ts';

// 3397: bildirim e-postasının alıcı adresi personel kartındaki iş e-postasıdır (kişisel e-posta kullanılmaz). Bağı kablolama kurar.
// Personel kaydı, adresi olmayan, iptal ya da çıkmış kişi haritada yoktur. Tek sorgu, boş dizide sorgu atılmaz. Yetki denetlemez.
export async function kisilerinIsEpostalari(db: Db, kisiIdleri: readonly number[]): Promise<Map<number, string>> {
  const tekil = [...new Set(kisiIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await kisilerinIsEpostaSatirlari(db, tekil)).map((r) => [r.kisi_id, r.eposta]));
}
