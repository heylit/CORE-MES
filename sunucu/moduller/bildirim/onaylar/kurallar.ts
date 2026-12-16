import { BILDIRIM_TURLERI, KADEME_TURLERI, type BildirimTuruTanimi } from '#paylasilan/sozlesme/bildirim.ts';
import { ONAY_ISLEMLERI } from '#paylasilan/sozlesme/bildirim-onaylar.ts';

// 4455 varsayım 7: Onaylar sayfasına giren görev türleri kuraldan türer: sınıf görev ve alıcı işlemi onay işlemlerinden biri.
// Görev olup onay olmayan türler adıyla dışarıdadır; yeni görev türü iki listeden birine girmeden eklenirse test kırılır.
export const ONAY_DISI_GOREV_TURLERI: readonly string[] = [
  // Operatörün anlık izin çağrısı; kararı Adım Durumu'nda.
  'uretim-emirleri.kartsiz-izin-istendi',
  // ECN bölüm teyidi; onay işlemi değil, kendi ekranında.
  'degisiklik-yonetimi.ecn-uretim', 'degisiklik-yonetimi.ecn-kalite', 'degisiklik-yonetimi.ecn-takimhane',
  'degisiklik-yonetimi.ecn-satin-alma', 'degisiklik-yonetimi.ecn-depo',
  // Proje hazırlık gecikmesi: iş görevi, onay değil (alıcısında görev kontrolü olsa da).
  'projeler.hazirlik-gecikti', 'projeler.hazirlik-yoneticiye', 'projeler.hazirlik-devret',
  'toplantilar.aksiyon', 'stok.teslim-yolda',
  // 4507 (6.1): yeni talep satın almaya iş görevidir, onay değil; talep işleme alınınca kapanır.
  'satin-alma.talep-acildi',
  // 4509: sipariş değerlendirmesi satın almanın iş görevidir, onay değil; değerlendirilince kapanır.
  'satin-alma.siparis-degerlendirme-bekliyor',
];

// Alıcısı onay işlemi taşımayan, kayda bağlı kişiye giden onay türleri (4445 form kaydı onayı).
const EK_ONAY_TURLERI: readonly string[] = ['formlar.kayit-onay-bekliyor'];

const onayIslemleri = (t: BildirimTuruTanimi): string[] => t.alanIslemler.filter((i) => (ONAY_ISLEMLERI as readonly string[]).includes(i));

function onayTuruMu(tur: string, t: BildirimTuruTanimi): boolean {
  if (t.sinif !== 'gorev') return false;
  if (EK_ONAY_TURLERI.includes(tur)) return true;
  // Kademe gecikmesi aynı kaydın hatırlatmasıdır; kayıt zaten bekleyende.
  if (ONAY_DISI_GOREV_TURLERI.includes(tur) || (KADEME_TURLERI as readonly string[]).includes(tur)) return false;
  return onayIslemleri(t).length > 0;
}

const TANIMLAR = BILDIRIM_TURLERI as Readonly<Record<string, BildirimTuruTanimi>>;

export const ONAY_TURLERI: readonly string[] = Object.keys(TANIMLAR).filter((tur) => onayTuruMu(tur, TANIMLAR[tur] as BildirimTuruTanimi));

// Bekleyende yalnız kişinin bugün kararını verebildiği görev görünür (vekaleti biten, rolü değişen görmez). Ek türler kayda bağlı
// kişiye gider; alıcı işlemi yoktur, görünür.
export function bugunGorurMu(tur: string, islemler: readonly string[]): boolean {
  const t = TANIMLAR[tur];
  if (t === undefined) return false;
  const gereken = onayIslemleri(t);
  return gereken.length === 0 || gereken.some((i) => islemler.includes(i));
}

export const turunModulu = (tur: string): string => tur.slice(0, tur.indexOf('.'));
