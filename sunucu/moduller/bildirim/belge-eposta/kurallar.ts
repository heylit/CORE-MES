import { BELGE_TURLERI, type BelgeTuru } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';

// Belge e-postası (4425) saf kuralları: veritabanı, ortam ve saat yok.

// BEP-01: şablon satırı yoksa bu varsayılan geçer.
export const VARSAYILAN_BELGE_SABLONLARI: Readonly<Record<BelgeTuru, { konu: string; metin: string; cc: readonly string[] }>> = {
  'teklif-talebi': {
    konu: 'Teklif Talebi - {RFQ no}',
    metin: 'Sayın {tedarikçi},\n\nEkteki Teklif Talep Formu\'nda yer alan kalemler için fiyat ve termin teklifinizi {son gün} tarihine kadar iletmenizi rica ederiz.\n\nSaygılarımızla,\n{gönderen}\n{kurum}',
    cc: [],
  },
  'siparis-emri': {
    konu: 'Satınalma Sipariş Emri - {sipariş no}',
    metin: 'Sayın {tedarikçi},\n\nEkteki Satınalma Sipariş Emri\'ni 7 gün içinde teyit etmenizi rica ederiz.\n\nSaygılarımızla,\n{gönderen}\n{kurum}',
    cc: [],
  },
  'satis-teklifi': {
    konu: 'Teklif - {teklif no}',
    metin: 'Sayın {müşteri},\n\nTalebiniz üzerine hazırladığımız {teklif no} numaralı teklifimiz ektedir. Teklifimiz {geçerlilik} tarihine kadar geçerlidir.\n\nSaygılarımızla,\n{gönderen}\n{kurum}',
    cc: [],
  },
};

export const belgeTuruMu = (t: string): t is BelgeTuru => (BELGE_TURLERI as readonly string[]).includes(t);

// Şablonun sabit eklerinin dosya bağı kaydı.
export const sablonEkKaydi = (tur: BelgeTuru): string => `belge-sablonu:${tur}`;

// BEP-02: özellik ancak ayar açık, hesap şifreleme anahtarı geçerli ve seçili kipin posta adresi tanımlıyken açıktır.
export function ozellikDurumu(g: { ayarAcik: boolean; anahtar: 'tamam' | 'yok' | 'gecersiz'; postaVar: boolean }): { acik: boolean; neden: string | null } {
  if (g.anahtar === 'yok') return { acik: false, neden: 'Posta hesabı şifreleme anahtarı sunucuda tanımlı değil; bilgi işlem tanımlar.' };
  if (g.anahtar === 'gecersiz') return { acik: false, neden: 'Posta hesabı şifreleme anahtarı geçersiz; bilgi işlem düzeltir.' };
  if (!g.postaVar) return { acik: false, neden: 'Posta sunucusu adresi sunucuda tanımlı değil; bilgi işlem tanımlar.' };
  if (!g.ayarAcik) return { acik: false, neden: 'Belge e-postası kapalı (Bildirim ayarları > E-posta > Belge e-postası).' };
  return { acik: true, neden: null };
}

// BEP-03: e-posta hesabı yalnız satın almada yazan kişiye açılır (belgeyi gönderen odur, 4425 md 8); başkasının parolası tutulmaz.
// Belgeyi gönderen kişi: satın almada (Teklif Talep Formu, Sipariş Emri) ya da satışta (satış teklifi; 4519 a) yazan. Hesap yalnız kendisinindir.
export const HESAP_ISLEMLERI = ['satin-alma.yaz', 'siparisler.yaz'] as const;
export const hesapAcabilirMi = (islemler: readonly string[]): boolean => HESAP_ISLEMLERI.some((i) => islemler.includes(i));

// --- Gönderim kuralları (E3) ---------------------------------------------------------------------------------------------

// BEP-05: ekin türü içerikten (sihirli bayt) belirlenir; uzantı içerikle aynı aileden olmalıdır. Yalnız PDF, resim (PNG, JPEG),
// Office ve zip. Bilinmeyen ya da uyuşmayan ek null döner (reddedilir).
const ZIP_TURLERI: Readonly<Record<string, string>> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
};
const OLE_TURLERI: Readonly<Record<string, string>> = { doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint' };
const basliyorMu = (b: Uint8Array, imza: readonly number[]): boolean => b.length >= imza.length && imza.every((x, i) => b[i] === x);

export function ekTuruBul(ad: string, icerik: Uint8Array): string | null {
  const uzanti = /\.([a-z0-9]{1,5})$/i.exec(ad.trim())?.[1]?.toLowerCase() ?? '';
  if (basliyorMu(icerik, [0x25, 0x50, 0x44, 0x46, 0x2d])) return uzanti === 'pdf' ? 'application/pdf' : null;
  if (basliyorMu(icerik, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return uzanti === 'png' ? 'image/png' : null;
  if (basliyorMu(icerik, [0xff, 0xd8, 0xff])) return uzanti === 'jpg' || uzanti === 'jpeg' ? 'image/jpeg' : null;
  if (basliyorMu(icerik, [0x50, 0x4b, 0x03, 0x04]) || basliyorMu(icerik, [0x50, 0x4b, 0x05, 0x06])) return ZIP_TURLERI[uzanti] ?? null;
  if (basliyorMu(icerik, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return OLE_TURLERI[uzanti] ?? null;
  return null;
}

// BEP-06: başlığa giren metinde (konu, ek adı, adres) satır sonu ve denetim karakteri olmaz; varsa istek reddedilir, temizlenip gönderilmez.
export const basligaGirerMi = (s: string): boolean => !/[\r\n\x00-\x1f\x7f]/.test(s);

export const BELGE_GONDERIM_CC_EN_COK = 20;

// BEP-07: CC yalnız şirket alan adlarında ya da Kime adresi olabilir; Kime pencerede yazılan ya da firma kartındaki adrestir (çağıran sunucuda
// çözer). Dönen metin reddin nedenidir; adresi yazmaz.
export function ccKurali(cc: readonly string[], kime: string, alanAdlari: readonly string[]): string | null {
  if (cc.length > BELGE_GONDERIM_CC_EN_COK) return `CC en çok ${String(BELGE_GONDERIM_CC_EN_COK)} adres olabilir.`;
  for (const a of cc) {
    const alan = a.slice(a.lastIndexOf('@') + 1);
    if (a !== kime && !alanAdlari.includes(alan)) return 'CC yalnız şirket adresleri ve Kime adresi olabilir.';
  }
  return null;
}

// Geçici hatada yeniden deneme aralığı (dakika): 1., 2. deneme sonrası; 3. denemeden sonra son hata.
export const BELGE_DENEME_EN_COK = 3;
export const belgeDenemeAraligiDk = (deneme: number): number => (deneme <= 1 ? 2 : 10);

// BEP-05: eklerin toplamı 20 MB'a eşit olabilir, aşamaz.
export const ekToplamiAsarMi = (boyutlar: readonly number[], sinir: number): boolean => boyutlar.reduce((t, b) => t + b, 0) > sinir;

// --- Şablon kuralları (E4) -------------------------------------------------------------------------------------------------

// BEP-09: şablonun varsayılan CC'si yalnız şirket alan adlarındadır (firma adresi gönderimde eklenir); sabit ekler en çok 5 dosya,
// toplam 10 MB (belge PDF'i ve talep dosyaları için 20 MB'ın yarısı kalır); tür yalnız PDF, resim ve Office.
export const SABLON_EK_EN_COK = 5;
export const SABLON_EK_TOPLAM_EN_COK = 10 * 1024 * 1024;
export const SABLON_EK_TURLERI = ['pdf', 'png', 'jpeg', 'docx', 'xlsx', 'pptx'] as const;
export function sablonCcKurali(cc: readonly string[], alanAdlari: readonly string[]): string | null {
  if (cc.length === 0) return null;
  if (alanAdlari.length === 0) return 'Şirket alan adları sunucuda tanımlı değil, bilgi işlem tanımlar; o zamana dek varsayılan CC yazılamaz.';
  return cc.every((a) => alanAdlari.includes(a.slice(a.lastIndexOf('@') + 1))) ? null : 'Varsayılan CC yalnız şirket adresleri olabilir.';
}
