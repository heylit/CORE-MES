import type { AyarAnahtari } from '#paylasilan/ayarlar.ts';
import type { LogoAlinamayanDurumu, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';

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
