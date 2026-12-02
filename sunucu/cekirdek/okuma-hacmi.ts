// Okuma hacmi (4119 eki 5): kişi başına son 24 saatteki başarılı okuma (GET) sayısı. Karar Güvenlik Merkezi'nindir (rol
// ortalamasıyla karşılaştırma taramada); çekirdek yalnız sayar. Sayım bellekte saatlik kovalardadır: bellek kişi başına en çok
// 24 kovadır. Süreç yeniden başlayınca sayım sıfırdan başlar (VARSAYIM: yeniden başlatma seyrek; o gün eksik sayar).

const SAAT_MS = 3_600_000;
export const OKUMA_PENCERESI_SAAT = 24;

interface Kova { saat: number; sayi: number }

let acik = false;
let kisiler = new Map<number, Kova[]>();

export function okumaHacminiKur(acikMi: boolean): void {
  acik = acikMi;
  if (!acikMi) kisiler.clear();
}

export function okumaHacminiSifirla(): void {
  acik = false;
  kisiler = new Map();
}

export function okumaSay(kisiId: number, simdiMs: number = Date.now()): void {
  if (!acik) return;
  const saat = Math.floor(simdiMs / SAAT_MS);
  const kovalar = kisiler.get(kisiId) ?? [];
  const son = kovalar.at(-1);
  if (son?.saat === saat) son.sayi += 1;
  else kovalar.push({ saat, sayi: 1 });
  while (kovalar.length > 0 && (kovalar[0]?.saat ?? saat) <= saat - OKUMA_PENCERESI_SAAT) kovalar.shift();
  kisiler.set(kisiId, kovalar);
}

// Son 24 saatin (içinde bulunulan saat dahil) kişi başına toplamı; okumayan kişi listede yoktur. Penceresi geçen kişi bellekten
// silinir: geri dönmeyen kişi bellekte kalmaz.
export function okumaHacimleri(simdiMs: number = Date.now()): { kisiId: number; sayi: number }[] {
  const saat = Math.floor(simdiMs / SAAT_MS);
  const sonuc: { kisiId: number; sayi: number }[] = [];
  for (const [kisiId, kovalar] of kisiler) {
    const sayi = kovalar.filter((k) => k.saat > saat - OKUMA_PENCERESI_SAAT).reduce((t, k) => t + k.sayi, 0);
    if (sayi === 0) kisiler.delete(kisiId);
    else sonuc.push({ kisiId, sayi });
  }
  return sonuc;
}
