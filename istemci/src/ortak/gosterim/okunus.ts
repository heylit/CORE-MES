// Balondaki yazının motora verilen okunuşu: söz aynıdır, yalnız işaretler söze çevrilir (motor "+1", ayraç ve "Ø" işaretini kendisi okumaz).
export const okunus = (metin: string): string => metin
  .replaceAll('(Kapat) dokunun', 'Kapat’a dokunun')
  .replace(/ \(([^)]+)\)/g, ', $1')
  .replace(/Ø(\d+)x(\d+)/g, 'çap $1, boy $2')
  .replace(/\+(?=\d)/g, 'artı ');
