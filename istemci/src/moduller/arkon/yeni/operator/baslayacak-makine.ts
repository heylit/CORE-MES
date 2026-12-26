// Koda gelen bulunma eki, kod okunurken son sesine göre: CNC-004'te, ORN-M01'de, TORNA-6'da.
const RAKAM = ['da', 'de', 'de', 'te', 'te', 'te', 'da', 'de', 'de', 'da'] as const;
const ONLUK = ['', 'da', 'de', 'da', 'ta', 'de', 'ta', 'te', 'de', 'da'] as const;
export function bulunmaEki(kod: string): string {
  const sayi = /\d+$/.exec(kod)?.[0].replace(/^0+(?=\d)/, '') ?? '';
  if (sayi !== '') {
    const son = Number(sayi.at(-1));
    if (son !== 0 || sayi === '0') return RAKAM[son]!;
    // 100, 1000: yüz ve bin
    return ONLUK[Number(sayi.at(-2))] || 'de';
  }
  // Harfle biten kod harf harf okunur (be, ce, de); yalnız kalın ünlü ve K, H "a" ile okunur.
  return /[AIOUKHaıouk]$/.test(kod) ? 'da' : 'de';
}
export const baslayacakMetni = (makine: string | null, kilitli = false): string =>
  (makine === null ? 'Başlatınca makine sorulur' : `${makine}'${bulunmaEki(makine)} ${kilitli ? 'başlatılamaz' : 'başlayacak'}`);
export const planDegistiIletisi = (makine: string): string => `İş ${makine}'${bulunmaEki(makine)} başladı; ekranda yazan makine plan değiştiği için farklıydı`;
export const baslatEtiketi = (makine: string): string => `${makine}'${bulunmaEki(makine)} başlat`;
