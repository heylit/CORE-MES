import { useSyncExternalStore } from 'react';

// Etkileşim etkileri kurumun ayarıyla tek tek kapatılabilir (Sistem Ayarları > Görünüm ve hareket > Etkileşim). Kabuk
// kapalı olanları kök öğeye boşlukla ayrılmış liste olarak yazar (data-etki-kapali); CSS `~=` ile, kod bu işlevle okur.
// Öznitelik yoksa hepsi açıktır: ayar gelmeden önceki ilk çizim bugünkü varsayılanla olur.
export const ETKILER = ['grafik-hareket', 'deger-balonu', 'dalga', 'pencere-kayma', 'pencere-cekme', 'sekme-cizgi', 'menu-gecis', 'bildirim-kayma', 'tablo-iskelet', 'kopyala', 'canli-vurgu', 'yukleme-cizgisi', 'hata-odagi', 'toplu-islem', 'kisayol-yardimi', 'kaydedildi', 'yapiskan-baslik', 'takilma-korumasi'] as const;
export type Etki = (typeof ETKILER)[number];
export const ETKI_OZNITELIGI = 'data-etki-kapali';

export function etkiAcik(etki: Etki): boolean {
  try {
    const liste = document.documentElement.getAttribute(ETKI_OZNITELIGI);
    return liste === null || !liste.split(/\s+/).includes(etki);
  } catch {
    return true;
  }
}

// Ayar ekran açıkken gelir ya da değişir; süren iş (yükleme çizgisi, takılma koruması) bunu dinler ve yenilemeden uyar.
// `bilinen` kurumun ayarı bir kez okununca (ya da okunamayıp varsayılana kalınca) doğrudur.
const dinleyenler = new Set<() => void>();
let bilinen = false;
export function etkilerDegisti(): void {
  bilinen = true;
  for (const d of dinleyenler) d();
}
const abone = (d: () => void): (() => void) => { dinleyenler.add(d); return () => { dinleyenler.delete(d); }; };
export const useEtki = (etki: Etki): boolean => useSyncExternalStore(abone, () => etkiAcik(etki));
export const useEtkilerBilinen = (): boolean => useSyncExternalStore(abone, () => bilinen);

// Yalnız testler için.
export function etkileriSifirla(): void { bilinen = false; }

// Hareketli etki yalnız hareket dili açık, işletim sistemi hareketi azaltmamış ve etki kapatılmamışsa oynar. Ölçülemeyen
// ortamda (test, eski tarayıcı) oynamaz: kapanış beklemeden olur, içerik hiç yarım görünmez.
export function hareketliEtki(etki: Etki): boolean {
  try {
    if (document.documentElement.getAttribute('data-hareket') === 'kapali' || !etkiAcik(etki)) return false;
    if (typeof window.matchMedia !== 'function') return false;
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
