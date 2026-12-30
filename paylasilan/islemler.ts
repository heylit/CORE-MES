import { AKIS_ISLEMLERI } from './islemler/akis.ts';
import { ARKON_ISLEMLERI } from './islemler/arkon.ts';
import { ATOLYE_ISLEMLERI } from './islemler/atolye.ts';
import { AYARLAR_ISLEMLERI } from './islemler/ayarlar.ts';
import { BELGE_MERKEZI_ISLEMLERI } from './islemler/belge-merkezi.ts';
import { BILDIRIM_ISLEMLERI } from './islemler/bildirim.ts';
import { CNC_KURULUM_ISLEMLERI } from './islemler/cnc-kurulum.ts';
import { RECETE_ROTA_ISLEMLERI } from './islemler/recete-rota.ts';
import { DEGISIKLIK_YONETIMI_ISLEMLERI } from './islemler/degisiklik-yonetimi.ts';
import { DENETIM_ISLEMLERI } from './islemler/denetim.ts';
import { DENETIM_HAZIRLIK_ISLEMLERI } from './islemler/denetim-hazirlik.ts';
import { DURUS_NEDENLERI_ISLEMLERI } from './islemler/durus-nedenleri.ts';
import { ETIKET_MERKEZI_ISLEMLERI } from './islemler/etiket-merkezi.ts';
import { FINANS_ISLEMLERI } from './islemler/finans.ts';
import { GEOMETRI_ISLEMLERI } from './islemler/geometri.ts';
import { GUVENLIK_ISLEMLERI } from './islemler/guvenlik.ts';
import { IDARI_ISLER_ISLEMLERI } from './islemler/idari-isler.ts';
import { IK_ISLEMLERI } from './islemler/ik.ts';
import { ISTASYONLAR_ISLEMLERI } from './islemler/istasyonlar.ts';
import { KALIBRASYON_ISLEMLERI } from './islemler/kalibrasyon.ts';
import { KALITE_MERKEZI_ISLEMLERI } from './islemler/kalite-merkezi.ts';
import { KISILER_ISLEMLERI } from './islemler/kisiler.ts';
import { LOGO_ISLEMLERI } from './islemler/logo.ts';
import { MALZEMELER_ISLEMLERI } from './islemler/malzemeler.ts';
import { MARKALAMA_ISLEMLERI } from './islemler/markalama.ts';
import { MESAJ_ISLEMLERI } from './islemler/mesaj.ts';
import { MUSTERI_TEDARIKCI_ISLEMLERI } from './islemler/musteri-tedarikci.ts';
import { NIZAMIYE_ISLEMLERI } from './islemler/nizamiye.ts';
import { OEE_ISLEMLERI } from './islemler/oee.ts';
import { PROSES_ISLEMLERI } from './islemler/proses.ts';
import { ORTAK_DOSYALAR_ISLEMLERI } from './islemler/ortak-dosyalar.ts';
import { OTURUM_ISLEMLERI } from './islemler/oturum.ts';
import { PANO_ISLEMLERI } from './islemler/pano.ts';
import { PLAN_ISLEMLERI } from './islemler/plan.ts';
import { PROJELER_ISLEMLERI } from './islemler/projeler.ts';
import { ROTA_ISLEMLERI } from './islemler/rota.ts';
import { SAAT_ISLEMLERI } from './islemler/saat.ts';
import { SAGLIK_ISLEMLERI } from './islemler/saglik.ts';
import { SATIN_ALMA_ISLEMLERI } from './islemler/satin-alma.ts';
import { SEVKIYAT_ISLEMLERI } from './islemler/sevkiyat.ts';
import { SIPARISLER_ISLEMLERI } from './islemler/siparisler.ts';
import { SMARTES_ISLEMLERI } from './islemler/smartes.ts';
import { STOK_ESKI_ISLEMLERI, STOK_FIS_ISLEMLERI, STOK_ISLEMLERI, STOK_ISTEK_ISLEMLERI } from './islemler/stok.ts';
import { STOK_ARTAN_ISLEMLERI, STOK_FASON_DONUS_ISLEMLERI, STOK_SAYIM_ONAY_ISLEMLERI } from './islemler/stok.ts';
import { TAKVIM_ISLEMLERI } from './islemler/takvim.ts';
import { TAKIMHANE_ISLEMLERI } from './islemler/takimhane.ts';
import { FORMLAR_ISLEMLERI } from './islemler/formlar.ts';
import { TOPLANTILAR_ISLEMLERI } from './islemler/toplantilar.ts';
import { TERMINAL_ISLEMLERI } from './islemler/terminal.ts';
import { URETIM_EMIRLERI_ISLEMLERI } from './islemler/uretim-emirleri.ts';
import { VARDIYA_ISLEMLERI } from './islemler/vardiya.ts';
import { PORTAL_ISLEMLERI } from './islemler/portal.ts';
import { PROFIL_ISLEMLERI } from './islemler/profil.ts';
import { SAYFA_ISLEMLERI } from './sayfalar.ts';
import type { SayfaIslemi } from './sayfalar.ts';

// İşlem yetki birimidir: `<modül>.<eylem>`. Modül kendi işlemlerini `islemler/<modül>.ts` dosyasında bildirir;
// buraya girmeyen işlem kayıtlı değildir, uç tanımı onu kabul etmez. Yetki role verilir (rol_islemi).
export const VERI_ISLEMLERI = [
  ...ARKON_ISLEMLERI,
  ...ATOLYE_ISLEMLERI,
  ...AYARLAR_ISLEMLERI,
  ...BELGE_MERKEZI_ISLEMLERI,
  ...BILDIRIM_ISLEMLERI,
  ...CNC_KURULUM_ISLEMLERI,
  ...RECETE_ROTA_ISLEMLERI,
  ...DEGISIKLIK_YONETIMI_ISLEMLERI,
  ...DENETIM_ISLEMLERI,
  ...DENETIM_HAZIRLIK_ISLEMLERI,
  ...DURUS_NEDENLERI_ISLEMLERI,
  ...ETIKET_MERKEZI_ISLEMLERI,
  ...IK_ISLEMLERI,
  ...FINANS_ISLEMLERI,
  ...GEOMETRI_ISLEMLERI,
  ...GUVENLIK_ISLEMLERI,
  ...IDARI_ISLER_ISLEMLERI,
  ...ISTASYONLAR_ISLEMLERI,
  ...KALIBRASYON_ISLEMLERI,
  ...KALITE_MERKEZI_ISLEMLERI,
  ...KISILER_ISLEMLERI,
  ...LOGO_ISLEMLERI,
  ...MALZEMELER_ISLEMLERI,
  ...MARKALAMA_ISLEMLERI,
  ...MESAJ_ISLEMLERI,
  ...MUSTERI_TEDARIKCI_ISLEMLERI,
  ...NIZAMIYE_ISLEMLERI,
  ...OEE_ISLEMLERI,
  ...PROSES_ISLEMLERI,
  ...ORTAK_DOSYALAR_ISLEMLERI,
  ...AKIS_ISLEMLERI,
  ...OTURUM_ISLEMLERI,
  ...PANO_ISLEMLERI,
  ...PLAN_ISLEMLERI,
  ...PROJELER_ISLEMLERI,
  ...ROTA_ISLEMLERI,
  ...SAAT_ISLEMLERI,
  ...SAGLIK_ISLEMLERI,
  ...SATIN_ALMA_ISLEMLERI,
  ...SEVKIYAT_ISLEMLERI,
  ...SIPARISLER_ISLEMLERI,
  ...SMARTES_ISLEMLERI,
  ...STOK_ISLEMLERI,
  ...STOK_ESKI_ISLEMLERI,
  ...STOK_ISTEK_ISLEMLERI,
  ...STOK_FIS_ISLEMLERI,
  ...STOK_SAYIM_ONAY_ISLEMLERI,
  ...STOK_FASON_DONUS_ISLEMLERI,
  ...STOK_ARTAN_ISLEMLERI,
  ...TAKVIM_ISLEMLERI,
  ...TAKIMHANE_ISLEMLERI,
  ...TOPLANTILAR_ISLEMLERI,
  ...FORMLAR_ISLEMLERI,
  ...TERMINAL_ISLEMLERI,
  ...URETIM_EMIRLERI_ISLEMLERI,
  ...VARDIYA_ISLEMLERI,
  ...PORTAL_ISLEMLERI,
  ...PROFIL_ISLEMLERI,
] as const;

// Uç yalnız veri işlemi ister; sayfa işlemi yalnız menü görünürlüğüdür.
export type VeriIslemi = (typeof VERI_ISLEMLERI)[number];
export type Islem = VeriIslemi | SayfaIslemi;

export const ISLEMLER: readonly Islem[] = [...VERI_ISLEMLERI, ...SAYFA_ISLEMLERI];

export const veriIslemiMi = (deger: unknown): deger is VeriIslemi => VERI_ISLEMLERI.some((i) => i === deger);
export const islemMi = (deger: unknown): deger is Islem => ISLEMLER.some((i) => i === deger);

// İstasyon tanım yazımının sekiz eylemi (3165 a). Okuma uçları yazanın da okuması için bunlardan birini kabul eder.
export const ISTASYON_YAZMA_ISLEMLERI = [
  'istasyonlar.istasyon-yaz', 'istasyonlar.makine-yaz', 'istasyonlar.is-merkezi-yaz', 'istasyonlar.kisi-ata',
  'istasyonlar.ekip-yaz', 'istasyonlar.yetkinlik-yaz', 'istasyonlar.aparat-yaz', 'istasyonlar.tanim-yaz',
] as const satisfies readonly VeriIslemi[];
// Kişi listesini (bütün kişilerin adı) yalnız kişi seçen eylemler okur.
export const ISTASYON_KISI_SECEN_ISLEMLER = ['istasyonlar.kisi-ata', 'istasyonlar.ekip-yaz', 'istasyonlar.yetkinlik-yaz'] as const satisfies readonly VeriIslemi[];

// Rota yazımı beş eyleme bölündü (3165 a); okuma uçları hepsini tanır.
export const ROTA_YAZMA_ISLEMLERI = [
  'rota.revizyon-yaz', 'rota.onaya-gonder', 'rota.sablon-yaz', 'rota.taslak-ac', 'rota.sure-kabul',
] as const satisfies readonly VeriIslemi[];

// Fabrika haritası yazımı beş eyleme bölündü (3165 a).
export const ATOLYE_YAZMA_ISLEMLERI = [
  'atolye.salon-yaz', 'atolye.fabrika-yaz', 'atolye.kroki-yaz', 'atolye.model-yaz', 'atolye.kalem-yaz',
] as const satisfies readonly VeriIslemi[];

// Üretim emri yazımı sekiz eyleme bölündü (3165 a, 3207 a).
export const URETIM_EMRI_YAZMA_ISLEMLERI = [
  'uretim-emirleri.emir-ac', 'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.duzenle', 'uretim-emirleri.adim-yaz',
  'uretim-emirleri.bol-birlestir', 'uretim-emirleri.plana-al', 'uretim-emirleri.beklet', 'uretim-emirleri.iptal',
] as const satisfies readonly VeriIslemi[];
// Arkon rolü veren işlemler: kişinin terminaldeki işlerini okuyan uç yalnız bunlardan biriyle cevap verir.
export const ARKON_ROL_ISLEMLERI = [
  'arkon.yonetici', 'arkon.planlama', 'arkon.hazirlik', 'arkon.kalite', 'arkon.bakim', 'arkon.amir', 'arkon.operator',
] as const satisfies readonly VeriIslemi[];
// İş emirli emri okuyan işlemler (sözleşmede anlatılır); hatalı parça listesini kalite de okur.
export const ADIMLI_OKUMA_ISLEMLERI = ['sayfa.uretim-emirleri', 'sayfa.rota', ...URETIM_EMRI_YAZMA_ISLEMLERI, 'uretim-emirleri.fason', 'plan.yaz'] as const satisfies readonly Islem[];
export const HATALI_OKUMA_ISLEMLERI = [...ADIMLI_OKUMA_ISLEMLERI, 'kalite-merkezi.oku'] as const satisfies readonly Islem[];
// Terminaldeki kişi yalnız bir emrin hatalı kayıtlarını okur; bütün liste ona kapalıdır.
export const EMRIN_HATALILARI_OKUMA = [...HATALI_OKUMA_ISLEMLERI, 'terminal.uret'] as const satisfies readonly Islem[];

// Finans yönetimi sekiz eyleme bölündü (3165 a).
export const FINANS_YONETIM_YAZMA_ISLEMLERI = [
  'finans.iptal', 'finans.cek-yonet', 'finans.hesap-yonet', 'finans.oran-yaz', 'finans.sabit-kiymet', 'finans.maliyet-yaz', 'finans.duzenli-odeme', 'finans.ayar',
] as const satisfies readonly VeriIslemi[];
// Stok tanım yazımı dört eyleme bölündü (3165 a).
export const STOK_TANIM_YAZMA_ISLEMLERI = ['stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari'] as const satisfies readonly VeriIslemi[];
// Haritadan eşleme raf, konum ya da depo haritası yazımının ardından koşar; üçünden biri yeter.
export const STOK_ESLEME_ISLEMLERI = ['stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz'] as const satisfies readonly VeriIslemi[];

// Bölünmüş eski anahtarlar: hiçbir ucu açmaz, satırı ayrı kartla silinene dek katalogda kalır (3165 a). Sayfa yetkileri ekranı bunları göstermez.
export const ETKISIZ_ISLEMLER: readonly Islem[] = ['istasyonlar.yaz', 'rota.yaz', 'uretim-emirleri.yaz', 'atolye.yaz', 'stok.tanim', 'finans.yonet'];
