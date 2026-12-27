// Tarayıcıda duran tercihler: değer `localStorage`'dadır ve bellekte tutulur. Depolama kapalıysa bellekte kalır, sayfa yenilenince düşer.
const bellek = new Map<string, string | null>();
const dinleyiciler = new Set<() => void>();
export const abone = (d: () => void): (() => void) => { dinleyiciler.add(d); return () => { dinleyiciler.delete(d); }; };

function depodan(anahtar: string): string | null {
  try { return localStorage.getItem(anahtar); } catch { return null; /* depolama kapalı */ }
}

export function oku(anahtar: string): string | null {
  if (bellek.has(anahtar)) return bellek.get(anahtar) ?? null;
  const deger = depodan(anahtar);
  bellek.set(anahtar, deger);
  return deger;
}

// Başka sekmenin bu arada yazdığını da görür: bellekteki "yok" güvenilmez, depoya yeniden bakılır.
export const tazeOku = (anahtar: string): string | null => bellek.get(anahtar) ?? depodan(anahtar);

// Cihazda iz bırakmaması gereken değer: tarayıcıya yazılmaz, sayfa yenilenince düşer.
export function bellekteTut(anahtar: string, deger: string | null): void {
  bellek.set(anahtar, deger);
  dinleyiciler.forEach((d) => d());
}

export function yaz(anahtar: string, deger: string | null): void {
  try {
    if (deger === null) localStorage.removeItem(anahtar);
    else localStorage.setItem(anahtar, deger);
  } catch { /* depolama kapalı ya da dolu; bellekte kalır */ }
  bellekteTut(anahtar, deger);
}

export function depoBelleginiSifirla(): void { bellek.clear(); }
