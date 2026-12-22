// Aramada iki yanın da geçtiği sade metin: Türkçe harfler ve büyük-küçük farkı yok sayılır ("cek" "Çek ve senet"i, "aluminyum"
// "ALUMINYUM LEVHA"yı bulur; Türkçe küçültmede I harfi ı olur, sadeleştirmeden ikisi eşleşmezdi).
const HARF: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
export const sadelestir = (metin: string): string =>
  metin.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (h) => HARF[h] ?? h).replace(/\s+/g, ' ').trim();
