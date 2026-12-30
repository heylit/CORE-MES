// Karar düğmesinin kapalı olma nedeni; sunucu aynı kuralları yeniden denetler.
export const sayiOku = (m: string): number => (m.trim() === '' ? 0 : Number(m));
export interface KararFormu { kabul: number; red: number; neden: string; kisi: string; kurulus: string; tarih: string }
export function kararIhlali(g: KararFormu, k: { bekleyen: number; disaridan: boolean; eksik: readonly string[]; bugun: string }): string | null {
  if (k.bekleyen === 0) return 'Muayeneye henüz parça gelmedi; önceki operasyon sayılınca karar yazılır.';
  if (![g.kabul, g.red].every((x) => Number.isInteger(x) && x >= 0)) return 'Adedi tam sayı yazın.';
  const toplam = g.kabul + g.red;
  if (toplam === 0) return 'Kabul ya da ret adedini yazın.';
  if (toplam > k.bekleyen) return `Toplam ${String(toplam)} adet, bekleyen ${String(k.bekleyen)} adedi aşıyor.`;
  if (g.red > 0 && g.neden === '') return 'Ret nedenini seçin.';
  if (g.kisi.trim() === '') return 'Muayene eden kişiyi yazın.';
  if (k.disaridan && g.kurulus.trim() === '') return 'Kuruluşu yazın.';
  if (g.tarih === '') return 'Muayene tarihini yazın.';
  if (g.tarih > k.bugun) return 'Muayene tarihi gelecekte olamaz.';
  return g.kabul > 0 && k.eksik.length > 0 ? `İstenen belge eksik: ${k.eksik.join(', ')}.` : null;
}
