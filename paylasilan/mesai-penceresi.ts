// Mesai penceresi (4119 dilim 4c, karar B): ayar değeri "SS:DD-SS:DD" yazılır, tesis saatidir; bitiş başlangıçtan küçükse pencere
// gece yarısını geçer (22:00-06:00). Sunucu ve ekran aynı kuralla doğrular. Zod taşımaz: istemci değer olarak ithal eder.

export interface MesaiPenceresi {
  // Gün başından dakika (0-1439).
  baslangicDk: number;
  bitisDk: number;
}

const SAAT = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function saatCoz(metin: string): number | null {
  const m = SAAT.exec(metin.trim());
  return m === null ? null : Number(m[1]) * 60 + Number(m[2]);
}

export const saatYaz = (dk: number): string => `${String(Math.floor(dk / 60)).padStart(2, '0')}:${String(dk % 60).padStart(2, '0')}`;

export function mesaiPenceresiniCoz(metin: string): { pencere: MesaiPenceresi | null; hata: string | null } {
  const parcalar = metin.trim().split(/\s*[-–]\s*/);
  if (parcalar.length !== 2) return { pencere: null, hata: 'Başlangıç ve bitişi "SS:DD-SS:DD" biçiminde yazın, örneğin 07:00-19:00.' };
  const baslangicDk = saatCoz(parcalar[0] ?? '');
  const bitisDk = saatCoz(parcalar[1] ?? '');
  if (baslangicDk === null || bitisDk === null) return { pencere: null, hata: 'Saat 24 saat düzeninde "SS:DD" olmalı, örneğin 07:00.' };
  if (baslangicDk === bitisDk) return { pencere: null, hata: 'Başlangıç ve bitiş aynı olamaz.' };
  return { pencere: { baslangicDk, bitisDk }, hata: null };
}

export const mesaiPenceresiHatasi = (metin: string): string | null => mesaiPenceresiniCoz(metin).hata;

// Başlangıç dahil, bitiş hariç. Gece yarısını geçen pencerede mesai iki parçadır.
export function mesaideMi(p: MesaiPenceresi, dakika: number): boolean {
  return p.baslangicDk < p.bitisDk ? dakika >= p.baslangicDk && dakika < p.bitisDk : dakika >= p.baslangicDk || dakika < p.bitisDk;
}

// Muaf roller: rol kodları virgülle; boş "muaf rol yok" demektir.
const ROL_KODU = /^[a-z0-9][a-z0-9_-]*$/;

export function rolKodlariniCoz(metin: string): string[] {
  return metin.split(',').map((k) => k.trim()).filter((k) => k !== '');
}

export function rolKodlariHatasi(metin: string): string | null {
  return rolKodlariniCoz(metin).every((k) => ROL_KODU.test(k)) ? null : 'Rol kodları küçük harf, rakam, alt çizgi ve tireden oluşur; virgülle ayrılır.';
}
