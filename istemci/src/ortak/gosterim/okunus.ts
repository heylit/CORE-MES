// Balondaki yazının motora verilen okunuşu: söz aynıdır, yalnız işaretler söze çevrilir (motor "+1" ve ayracı kendisi okumaz).
export const okunus = (metin: string): string => metin
  .replaceAll('(Kapat) dokunun', 'Kapat’a dokunun')
  .replace(/ \(([^)]+)\)/g, ', $1')
  .replace(/\+(?=\d)/g, 'artı ');
