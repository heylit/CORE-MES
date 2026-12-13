import type { AyarAnahtari } from '#paylasilan/ayarlar.ts';
import type { LogoAlinamayanDurumu, LogoOtomatikAlmaTuru, LOGODAN_ALMA_SATIR_DURUMLARI } from '#paylasilan/sozlesme/logo.ts';

type LogodanAlmaSatirDurumu = (typeof LOGODAN_ALMA_SATIR_DURUMLARI)[number];

// 4422: Logo'dan otomatik alma; satış siparişi, satış teklifi ve (4419) satın alma siparişi aynı iş, aynı tablo ve aynı sabitlerle döner.
export const OTOMATIK_ALMA_ARALIGI_MS = 5 * 60_000;
// Risk k2: küçük kayıt no alıp geç kaydedilen Logo fişi kaçmasın diye her tur imleçten bu kadar geriden okur; günde bir kez baştan.
export const GERI_PENCERE = 200;
export const TAM_OKUMA_ARALIGI_MS = 24 * 3_600_000;
// Eksikli fiş bu aralıkla yeniden denenir; bu kadar gün sonra yalnız listede kalır, denenmez.
export const YENIDEN_DENEME_MS = 30 * 60_000;
export const DENEME_SURESI_GUN = 30;

// Türün anahtarı; null: tür henüz bağlanmadı (4419 satın alma kendi anahtarıyla ekler).
export const OTOMATIK_ALMA_AYARI: Readonly<Record<LogoOtomatikAlmaTuru, AyarAnahtari | null>> = {
  'satis-siparisi': 'logo.satis-siparisi-otomatik-alma',
  'satis-teklifi': 'logo.satis-teklifi-otomatik-alma',
  'satin-alma-siparisi': null,
  'satin-alma-talebi': null,
};

export type OtomatikAlmaDurumu = 'calisiyor' | 'kapali' | 'durdu' | 'yardimci-eski';

// Şerit durumu: anahtar kapalı, köprü ya da ana bağlantı yoksa "kapali"; tür bağlı değilse (kodu gelmemiş) de "kapali" (açık anahtar iş yapmaz).
export function otomatikAlmaDurumu(d: {
  turBagli: boolean; anahtarAcik: boolean; baglantiAcik: boolean; kopruVar: boolean; yardimcidaYok: boolean; durduNedeni: string | null;
}): OtomatikAlmaDurumu {
  if (!d.turBagli || !d.anahtarAcik || !d.baglantiAcik || !d.kopruVar) return 'kapali';
  if (d.yardimcidaYok) return 'yardimci-eski';
  return d.durduNedeni === null ? 'calisiyor' : 'durdu';
}

// Alınamayan fiş yeniden denenir mi: salt, bekleyen ve okunamayan; ilk görülmeden 30 gün geçmişse denenmez.
export function yenidenDenenirMi(s: { durum: LogoAlinamayanDurumu | 'alindi'; ilkGorulme: Date; sonDeneme: Date }, simdi: Date): boolean {
  if (s.durum === 'alindi') return false;
  if (simdi.getTime() - s.ilkGorulme.getTime() > DENEME_SURESI_GUN * 24 * 3_600_000) return false;
  return simdi.getTime() - s.sonDeneme.getTime() >= YENIDEN_DENEME_MS;
}

// Okunacak ilk kayıt no: imleçten geri pencere kadar önce; günlük tam okuma zamanı geldiyse baştan.
export function okumaBaslangici(imlec: { sonRef: number; sonTamOkuma: Date | null }, simdi: Date): { since: number; tam: boolean } {
  const tam = imlec.sonTamOkuma === null || simdi.getTime() - imlec.sonTamOkuma.getTime() >= TAM_OKUMA_ARALIGI_MS;
  return { since: tam ? 0 : Math.max(0, imlec.sonRef - GERI_PENCERE), tam };
}

// 4422 D2 (SENKRON S2): satış siparişi. VARSAYIM (ölçülmedi, 4419 ile aynı): Logo sipariş STATUS 4 sevk edilebilir, 1 öneri.
export const LOGO_SATIS_SEVK_EDILEBILIR = 4;
export const SATIS_SIPARISI_ILETILERI = {
  oneri: 'Logo\'da öneri durumunda; sevk edilebilir yapılınca alınır.',
  numaraCoreda: 'Bu numara CORE\'da bir siparişin numarası: CORE\'un gönderdiği ama bağlanmamış fiş olabilir. Logo gönderimi sayfasında elle bağlayın.',
  bilinmeyenGonderim: 'Bu firmaya sonucu bilinmeyen bir CORE sipariş gönderimi var; çift sayılmasın diye gönderimin sonucu bekleniyor.',
  yetkisiz: 'Anahtarı açan kişinin satış siparişi açma ve fiyat görme yetkisi yok; anahtarı yetkili biri yeniden açmalı.',
  logodaYok: 'Logo\'da bu numarayla satış siparişi bulunamadı.',
  icerikYok: 'Logo içeriği aynada yok; sonraki turda yeniden okunur.',
} as const;

// Çift sayım şüphesi (SENKRON kesin cevaplar 2): ikisinden biri varsa alınmaz, "bekliyor".
export function satisSiparisiBekler(d: { numaraCoreda: boolean; bilinmeyenGonderimVar: boolean }): string[] {
  return [...(d.numaraCoreda ? [SATIS_SIPARISI_ILETILERI.numaraCoreda] : []), ...(d.bilinmeyenGonderimVar ? [SATIS_SIPARISI_ILETILERI.bilinmeyenGonderim] : [])];
}

const KALEM_EKSIGI: Readonly<Record<LogodanAlmaSatirDurumu, string | null>> = {
  eslesti: null, 'kart-yok': 'CORE\'da yok', 'birim-farkli': 'Birim farklı', 'fiyat-yok': 'Fiyat yok', hizmet: 'Hizmet satırı', kapali: 'Logo\'da kapalı', iptal: 'İptal',
};
export const kalemEksigi = (durum: LogodanAlmaSatirDurumu | undefined): string | null => (durum === undefined ? null : KALEM_EKSIGI[durum]);

// Tür kaydının kullanıcıya gösterilebilir okuma hatası (köprü cevabından); başka hatanın iletisi gösterilmez, yalnız özeti yazılır.
export class LogoOkumaHatasi extends Error {
  readonly ileti: string;
  constructor(ileti: string) { super(ileti); this.name = 'LogoOkumaHatasi'; this.ileti = ileti; }
}

// Ayna yalnız Logo'nun yerel saatini bölgesiz tutar (imleç karşılaştırması); yardımcının eklediği bölge ve eksik milisaniye düzeltilir,
// tanınmayan biçim boş kalır (sıfır uydurulmaz).
export function logoDegismesi(m: string | null): string | null {
  const r = m === null ? null : /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3})\d*)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(m.trim());
  return r ? `${r[1]!}.${(r[2] ?? '').padEnd(3, '0')}` : null;
}

// Logo'daki belge no elle yazılır (boşluk, küçük harf); CORE numaraları büyük harf ve boşluksuzdur. Karşılaştırma bu biçimde.
export const coreNumarasi = (no: string): string => no.trim().toUpperCase();

// Uçsuz açılışın denetim kaydı (iş adıyla; gerçek uç yolu değildir).
export const OTOMATIK_ALMA_DENETIM_YOLU = '/is/logo-senkron';
export const OTOMATIK_ALMA_KAYNAGI = 'Logo otomatik alma';
