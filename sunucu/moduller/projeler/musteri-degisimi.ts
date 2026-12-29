import type { Db } from '#cekirdek/db.ts';

// Projenin müşterisi değişince işlerine ayrılmış müşteri malı başkasının işinde kalabilir. Ayırmayı stok bilir ve bu modülü dolaylı ithal eder;
// koruma kablolamada kaydedilir.
export type MusteriDegisimiKorumasi = <T>(db: Db, is: () => Promise<T>) => Promise<T>;
let koruma: MusteriDegisimiKorumasi | null = null;
export function musteriDegisimiKorumasiKaydet(k: MusteriDegisimiKorumasi | null): void { koruma = k; }
export async function musteriDegisimiKorumali<T>(db: Db, is: () => Promise<T>): Promise<T> {
  if (koruma === null) throw new Error('Projenin müşterisini değiştirmek için stok koruması kayıtlı değil (kablolama).');
  return koruma(db, is);
}
