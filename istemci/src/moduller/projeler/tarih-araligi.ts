// Tarihler tesis günüdür (YYYY-AA-GG); hesap UTC gece yarısında yapılır, saat dilimi kaymaz.
const GUN_MS = 86_400_000;
const an = (t: string): number => Date.parse(`${t}T00:00:00Z`);
const gunEkle = (t: string, gun: number): string => new Date(an(t) + gun * GUN_MS).toISOString().slice(0, 10);
const haftaGunu = (t: string): number => (new Date(an(t)).getUTCDay() + 6) % 7;
const GECERLI = /^\d{4}-\d{2}-\d{2}$/;
// Date.parse 30 Şubat'ı 2 Mart'a kaydırır; geri yazınca aynı gün çıkmayan tarih geçersizdir.
export const gecerliTarih = (t: string): boolean => GECERLI.test(t) && !Number.isNaN(an(t)) && gunEkle(t, 0) === t;

export const AY_ADLARI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'] as const;
export const GUN_KISA = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pa'] as const;

export const ayBasi = (t: string): string => `${t.slice(0, 8)}01`;
export function ayEkle(t: string, ay: number): string {
  const d = new Date(an(ayBasi(t)));
  d.setUTCMonth(d.getUTCMonth() + ay);
  return d.toISOString().slice(0, 10);
}
// Ayın aynı günü; o ayda yoksa ayın son günü (31 Ocak'tan bir ay sonra 28 Şubat).
export function ayOtesi(t: string, ay: number): string {
  const son = gunEkle(ayEkle(t, ay + 1), -1), gun = `${ayEkle(t, ay).slice(0, 8)}${t.slice(8)}`;
  return gun < son ? gun : son;
}
export const ayBasligi = (t: string): string => `${AY_ADLARI[Number(t.slice(5, 7)) - 1] ?? ''} ${t.slice(0, 4)}`;

// Ay ızgarası her zaman 6 hafta (42 gün): ay değişince takvimin yüksekliği oynamaz, form zıplamaz.
export function ayIzgarasi(t: string): string[] {
  const bas = gunEkle(ayBasi(t), -haftaGunu(ayBasi(t)));
  return Array.from({ length: 42 }, (_, i) => gunEkle(bas, i));
}

export interface Aralik { baslangic: string; bitis: string }

// İlk tık başlangıcı, ikinci tık bitişi seçer. Aralık tamken ya da başlangıçtan önceki güne tıklanınca seçim yeniden başlar.
export function gunSec(a: Aralik, gun: string): Aralik {
  if (!gecerliTarih(a.baslangic) || a.bitis !== '' || gun < a.baslangic) return { baslangic: gun, bitis: '' };
  return { baslangic: a.baslangic, bitis: gun };
}

export type GunDurumu = 'baslangic' | 'bitis' | 'tek' | 'arada' | null;

// Bitiş seçilmeden önce imlecin üstündeki gün geçici bitiş sayılır (önizleme); ters aralık (bitiş < başlangıç) vurgulanmaz.
export function gunDurumu(a: Aralik, gun: string, onizleme: string | null = null): GunDurumu {
  const bas = gecerliTarih(a.baslangic) ? a.baslangic : null;
  let bit = gecerliTarih(a.bitis) ? a.bitis : null;
  if (bas !== null && bit === null && onizleme !== null && onizleme >= bas) bit = onizleme;
  if (bas !== null && bit !== null && bit < bas) bit = null;
  if (gun === bas && gun === bit) return 'tek';
  if (gun === bas) return 'baslangic';
  if (gun === bit) return 'bitis';
  if (bas !== null && bit !== null && gun > bas && gun < bit) return 'arada';
  return null;
}

// İki uç dahil gün sayısı; aralık eksik ya da tersse null.
export function aralikGunu(a: Aralik): number | null {
  if (!gecerliTarih(a.baslangic) || !gecerliTarih(a.bitis) || a.bitis < a.baslangic) return null;
  return Math.round((an(a.bitis) - an(a.baslangic)) / GUN_MS) + 1;
}
