// Uzun durum metninden rozete sığan kısa neden: ilk cümle, 24 harfi aşmıyorsa (büyük harf ve aralıkla bilgi sütununa sığar). Baştaki "Logo " atılır (rozet zaten "Logo:" ile başlar).
export function kisaNeden(metin: string | null | undefined, azami = 24): string | null {
  if (!metin) return null;
  const ilk = metin.trim().split(/(?<=[.;:])\s|\n/u)[0]?.replace(/[.;:\s]+$/u, '').replace(/^Logo\s+/iu, '') ?? '';
  return ilk.length > 0 && ilk.length <= azami ? ilk : null;
}

// Metin tek cümleyse (rozete sığan kısa neden metnin tamamıdır) ayrıntı rozetin tekrarı olur.
export const tekCumleMi = (metin: string | null | undefined): boolean => !!metin && !/[.;:]\s+\S/u.test(metin.trim());
