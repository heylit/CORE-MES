// Bitirilen operasyonda sayılmamış, sonraki operasyonun aldığı parça (CORE paylasilan/sozlesme/arkon.ts bitisEksigi ile aynı).
export interface BitisEksigi { adet: number; opNo: number; sonrakinde: number; burada: number }
export interface SayarakBitirIstegi { sayim: Record<string, unknown>; bitis: Record<string, unknown>; adet: number }
export type SayarakBitirSonucu = { sonuc: 'yazildi'; uyari: string | null; bitenEmirId?: number | undefined } | { sonuc: 'degisti'; eksik: BitisEksigi | null };
