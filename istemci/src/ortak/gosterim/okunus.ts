// Ünlüsüz operasyon kodu harf harf okunur.
const harfHarf = (kod: string): string => [...kod].map((h) => `${h.toLocaleLowerCase('tr-TR')}e`).join(' ');
// Balondaki yazının motora verilen okunuşu: söz aynıdır, yalnız işaretler söze çevrilir (motor "+1", ayraç ve "Ø" işaretini kendisi okumaz).
export const okunus = (metin: string): string => metin
  .replaceAll('\u00a0', ' ')
  .replaceAll('(Kapat) dokunun', 'Kapat’a dokunun')
  .replace(/ \(([^)]+)\)/g, ', $1')
  .replaceAll(' · ', ', ')
  .replace(/Ø(\d+)x(\d+)/g, 'çap $1, boy $2')
  .replace(/\b[BCDFGHJKLMNPRSTVYZ]{2,3}(?= \d)/g, harfHarf)
  .replace(/\bISI\b/g, 'ısı')
  .replace(/\+(?=\d)/g, 'artı ');
