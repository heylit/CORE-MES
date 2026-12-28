import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { URETIM_AKISI_SONUC_ADLARI, URETIM_AKISI_SONUCLARI, type UretimAkisiSonucu } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import { yerMetni } from './uretim-akisi-yer.ts';

// Üretim kaydının yazıları: Kayıtlar tablosu ve refakat görünümü aynı satırı aynı sözcükle gösterir (5425).

// Adlar paylaşılan sabitlerdedir: sunucunun sütun süzgeci aynı metinde arar (4276-3).
const SONUC_TONU: Readonly<Record<UretimAkisiSonucu, RozetTonu>> = {
  yazildi: 'tamam', reddedildi: 'hata', eslenemedi: 'hata', bekliyor: 'uyari', engel_asildi: 'uyari', geri_alindi: 'pasif',
};
export const SONUC: Readonly<Record<UretimAkisiSonucu, { ad: string; ton: RozetTonu }>> = Object.fromEntries(
  URETIM_AKISI_SONUCLARI.map((k) => [k, { ad: URETIM_AKISI_SONUC_ADLARI[k], ton: SONUC_TONU[k] }]),
) as Record<UretimAkisiSonucu, { ad: string; ton: RozetTonu }>;

export const girenMetni = (s: UretimAkisiSatiri): string | null =>
  (s.giren === null ? null : [s.giren.ad, s.giren.miktar, s.giren.miktar === null ? null : s.giren.birim].filter((x) => x !== null && x !== '').join(' '));
export const yerYazisi = (y: UretimAkisiSatiri['nereden']): string | null => (y === null ? null : yerMetni(y));

// "Çalışma" satırının süresi başlatmadan bitirmeye takvim süresidir; net süre operasyonun kendisinde yazar.
export const BASTAN_BITISE = 'başlangıçtan bitişe';
