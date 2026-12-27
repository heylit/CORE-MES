// Masaüstü penceresinin saf kuralları (kart 5371). Tarayıcı pencereyi sayfa yenilenince kapatır ve yalnız kişinin basışıyla açar: kişi
// pencereyi istediyse niyet bu sekmede tutulur, yenilemeden sonraki ilk basışta pencere yeniden istenir.
const NIYET_ANAHTARI = 'tmi-widget-masaustu';
// Ertesi gün aynı sekmeye dönen kişiye kendiliğinden pencere açılmaz.
export const NIYET_SURESI_MS = 12 * 60 * 60_000;
export const EN_COK_DENEME = 3;

export function niyetGecerliMi(ham: string | null, kisiId: number, simdi: number): boolean {
  let d: unknown = null;
  try { d = ham === null ? null : JSON.parse(ham); } catch { /* bozuk kayıt: niyet yok */ }
  if (typeof d !== 'object' || d === null) return false;
  const { kisi, zaman } = d as { kisi?: unknown; zaman?: unknown };
  return kisi === kisiId && typeof zaman === 'number' && zaman <= simdi && simdi - zaman < NIYET_SURESI_MS;
}

export function niyetOku(): string | null {
  try { return sessionStorage.getItem(NIYET_ANAHTARI); } catch { return null; /* depolama kapalı */ }
}
export function niyetYaz(kisiId: number, simdi: number): void {
  try { sessionStorage.setItem(NIYET_ANAHTARI, JSON.stringify({ kisi: kisiId, zaman: simdi })); } catch { /* depolama kapalı: yenileyince geri açılmaz */ }
}
export function niyetSil(): void {
  try { sessionStorage.removeItem(NIYET_ANAHTARI); } catch { /* depolama kapalı */ }
}
