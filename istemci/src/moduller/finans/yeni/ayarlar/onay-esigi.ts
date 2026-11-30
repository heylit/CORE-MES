// 3972 a: onay eşiği alanlarının saf kuralları. Sunucu biçimi: sıfırdan büyük, en çok iki ondalık, nokta ayraçlı; boş = null.
export interface EsikDegerleri { esikOdeme: string; esikIptal: string; esikEsitleme: string }
const ESIK = /^[1-9]\d{0,15}(\.\d{1,2})?$/;

// Kullanıcı "1.500,50", "1.000" ya da "1500.5" yazabilir: binlik nokta ve boşluk atılır, ondalık virgül noktaya döner.
// Virgülsüz yazımda nokta yalnız üçlü gruplar ayırıyorsa binliktir ("1.000" bin), değilse ondalıktır ("1500.5").
export function esikNormal(girilen: string): string | null {
  const t = girilen.trim().replace(/\s/g, '');
  if (t === '') return null;
  if (t.includes(',')) return t.replace(/\./g, '').replace(',', '.');
  return /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t;
}

export function esikDenetimi(d: EsikDegerleri): Record<string, string> {
  const hatalar: Record<string, string> = {};
  for (const ad of ['esikOdeme', 'esikIptal', 'esikEsitleme'] as const) {
    const n = esikNormal(d[ad]);
    if (n !== null && !ESIK.test(n)) hatalar[ad] = 'Eşik sıfırdan büyük bir tutardır (en çok iki ondalık); boş bırakılırsa onay istenmez.';
  }
  return hatalar;
}

export const esikGovdesi = (d: EsikDegerleri, surum: number) => ({
  surum, esikOdeme: esikNormal(d.esikOdeme), esikIptal: esikNormal(d.esikIptal), esikEsitleme: esikNormal(d.esikEsitleme),
});

// Sunucu "1500.00" verir; alanda "1500" görünür (kuruş varsa korunur).
export const esikMetni = (deger: string | null): string => (deger === null ? '' : deger.replace(/\.00$/, ''));
