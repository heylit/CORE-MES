// Dar yerde (tablo başlığı, önerilen kayıt adı) uzun ticari unvanın kısası (4538). Sondaki şirket türü ve "sanayi ticaret" kalıbı düşer,
// kalan ad yine uzunsa kelime sınırında "…" ile kesilir.
const UNVAN_EKI = new Set(['VE', 'SANAYİ', 'SANAYI', 'SAN', 'SAN.', 'TİCARET', 'TICARET', 'TİC', 'TİC.', 'TIC.', 'LİMİTED', 'LIMITED', 'LTD', 'LTD.',
  'ŞİRKETİ', 'SIRKETI', 'ŞTİ', 'ŞTİ.', 'STI.', 'ANONİM', 'ANONIM', 'A.Ş.', 'A.Ş', 'AŞ', 'AS.', 'LTD.ŞTİ.', 'SAN.VE', 'TİC.LTD.ŞTİ.', 'TİC.A.Ş.']);
const SIRKET_TURU = new Set(['ŞİRKETİ', 'SIRKETI', 'ŞTİ', 'ŞTİ.', 'STI.', 'A.Ş.', 'A.Ş', 'AŞ', 'AS.', 'LTD.ŞTİ.', 'TİC.LTD.ŞTİ.', 'TİC.A.Ş.']);
export const BASLIK_AD_ENCOK = 40;
export function kisaFirmaAdi(ad: string): string {
  const kelimeler = ad.trim().split(/\s+/).filter(Boolean);
  // Yalnız şirket türüyle biten unvan kısalır ("ORN Takım Sanayi" gibi ad olduğu gibi kalır).
  if (kelimeler.length > 1 && SIRKET_TURU.has(kelimeler[kelimeler.length - 1]!.toLocaleUpperCase('tr'))) {
    while (kelimeler.length > 1 && UNVAN_EKI.has(kelimeler[kelimeler.length - 1]!.toLocaleUpperCase('tr'))) kelimeler.pop();
  }
  const kisa = kelimeler.join(' ');
  if (kisa.length <= BASLIK_AD_ENCOK) return kisa;
  const kes = kisa.slice(0, BASLIK_AD_ENCOK);
  const bosluk = kes.lastIndexOf(' ');
  return `${(bosluk > BASLIK_AD_ENCOK / 2 ? kes.slice(0, bosluk) : kes).trimEnd()}…`;
}
