// Ayarı açık kişide pencere ilk basışta kendiliğinden gelir. Kişi onu kapattıysa o oturumda yeniden gelmez; bu bilgi bütün sekmelerindir,
// yoksa birinde kapatılan pencereyi öteki sekmedeki basış geri açar. Açan sekme kaydı üstüne alır: penceresi başka sekmeye geçen,
// kendi kapanışını kişinin kapatması sanmaz.
const ANAHTAR = 'tmi-widget-kapatildi';
// Çıkış yapmadan ertesi gün dönen kişiye pencere yeniden gelir.
export const KAPATMA_SURESI_MS = 12 * 60 * 60_000;

interface Kayit { kisi: number; sahip: string; kapatildi: number | null }
function oku(): Kayit | null {
  try {
    const d = JSON.parse(localStorage.getItem(ANAHTAR) ?? 'null') as unknown;
    if (typeof d !== 'object' || d === null) return null;
    const { kisi, sahip, kapatildi } = d as Partial<Kayit>;
    return typeof kisi === 'number' && typeof sahip === 'string' && (typeof kapatildi === 'number' || kapatildi === null) ? { kisi, sahip, kapatildi } : null;
  } catch { return null; /* bozuk kayıt ya da kapalı depolama: kapatılmamış sayılır */ }
}
function yaz(kayit: Kayit | null): void {
  try {
    if (kayit === null) localStorage.removeItem(ANAHTAR);
    else localStorage.setItem(ANAHTAR, JSON.stringify(kayit));
  } catch { /* depolama kapalı: kapatma yalnız bu sayfada geçerlidir */ }
}

export function kapatildiMi(kisiId: number, simdi: number): boolean {
  const k = oku();
  return k !== null && k.kisi === kisiId && k.kapatildi !== null && k.kapatildi <= simdi && simdi - k.kapatildi < KAPATMA_SURESI_MS;
}
export const acildiYaz = (kisiId: number, sahip: string): void => { yaz({ kisi: kisiId, sahip, kapatildi: null }); };
export function kapatildiYaz(kisiId: number, sahip: string, simdi: number): void {
  const k = oku();
  if (k !== null && k.kisi === kisiId && k.sahip !== sahip) return;
  yaz({ kisi: kisiId, sahip, kapatildi: simdi });
}
export const kapatmaSil = (): void => { yaz(null); };
