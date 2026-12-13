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
};

export const belgeTuruMu = (t: string): t is BelgeTuru => (BELGE_TURLERI as readonly string[]).includes(t);

// Şablonun sabit eklerinin dosya bağı kaydı.
export const sablonEkKaydi = (tur: BelgeTuru): string => `belge-sablonu:${tur}`;

// BEP-02: özellik ancak ayar açık, hesap şifreleme anahtarı geçerli ve seçili kipin posta adresi tanımlıyken açıktır.
export function ozellikDurumu(g: { ayarAcik: boolean; anahtar: 'tamam' | 'yok' | 'gecersiz'; postaVar: boolean }): { acik: boolean; neden: string | null } {
  if (g.anahtar === 'yok') return { acik: false, neden: 'Hesap şifreleme anahtarı sunucunun ortam ayarında yok (TMIV2_POSTA_HESAP_ANAHTARI).' };
  if (g.anahtar === 'gecersiz') return { acik: false, neden: 'TMIV2_POSTA_HESAP_ANAHTARI 32 baytlık base64 değil.' };
  if (!g.postaVar) return { acik: false, neden: 'Posta sunucusu adresi ortam ayarında tanımlı değil.' };
  if (!g.ayarAcik) return { acik: false, neden: 'Belge e-postası kapalı (Bildirim ayarları > E-posta > Belge e-postası).' };
  return { acik: true, neden: null };
}

// BEP-03: e-posta hesabı yalnız satın almada yazan kişiye açılır (belgeyi gönderen odur, 4425 md 8); başkasının parolası tutulmaz.
export const HESAP_ISLEMI = 'satin-alma.yaz';
export const hesapAcabilirMi = (islemler: readonly string[]): boolean => islemler.includes(HESAP_ISLEMI);
