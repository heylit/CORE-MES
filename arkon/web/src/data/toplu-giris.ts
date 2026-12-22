// Terminalde toplu giriş (kart #1046): operatör bir seferde N sağlam ve N hurda girer. Kayıt düzeltme değil olağan sayımdır: ekran
// sayaçları artırır, sayım satırları her zamanki fark (delta) biçimiyle gider. CORE nedensiz hurdayı kabul etmediği için
// (sunucu kurallar.ts sayimKomutu) hurda nedeni burada zorunludur; sağlam, +1 düğmesi gibi hedefi aşamaz.
export interface TopluGiris { saglam: number; hurda: number; neden: string | null }

export function topluGirisSayilari(saglam: string, hurda: string): { saglam: number; hurda: number } {
  const sayi = (metin: string): number => { const m = metin.trim(); return m === '' ? 0 : /^\d+$/.test(m) ? Number(m) : Number.NaN; };
  return { saglam: sayi(saglam), hurda: sayi(hurda) };
}

export function topluGirisHatasi(g: TopluGiris, kalanSaglam: number): string | null {
  if (![g.saglam, g.hurda].every(n => Number.isSafeInteger(n) && n >= 0)) return 'Adet tam sayı olmalı.';
  if (g.saglam + g.hurda === 0) return 'Sağlam ya da hurda adet girin.';
  if (g.hurda > 0 && !g.neden) return 'Hurda nedeni seçin.';
  if (g.saglam > Math.max(0, kalanSaglam)) return `Sağlam adet kalan ${Math.max(0, kalanSaglam)} adedi aşamaz.`;
  return null;
}

// Yanlış yazılmış adet (20 yerine 5000) kayda sessizce girmesin: hedefi eşikten çok aşan girişte ekran bir kez sorar. Sayım engellenmez.
// Hedef daha önce aşılmışsa aşan bölümün yalnız bu girişten geleni sayılır; hedefsiz işte ölçü şimdiki sayaçtır.
export const BUYUK_GIRIS_ADEDI = 20;
export const BUYUK_GIRIS_ORANI = 0.1;
export function topluGirisBuyukMu(g: Pick<TopluGiris, 'saglam' | 'hurda'>, is: { hedef: number; sayilan: number }): boolean {
  const giris = g.saglam + g.hurda;
  if (is.hedef <= 0) return giris > Math.max(BUYUK_GIRIS_ADEDI, is.sayilan * BUYUK_GIRIS_ORANI);
  return Math.min(giris, is.sayilan + giris - is.hedef) > Math.max(BUYUK_GIRIS_ADEDI, is.hedef * BUYUK_GIRIS_ORANI);
}
