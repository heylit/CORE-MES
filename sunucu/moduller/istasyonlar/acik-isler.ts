import type { Db } from '#cekirdek/db.ts';
import type { IstasyonAcikIsleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';

// Üretim emirleri bu modülü ithal eder; ters yöndeki okuma kablolamadan gelir.
export type AcikIsOkuyucusu = (db: Db, istasyonIdleri: readonly number[]) => Promise<IstasyonAcikIsleriCevabi['isler']>;
let okuyucu: AcikIsOkuyucusu | null = null;
export const acikIsOkuyucusuKaydet = (o: AcikIsOkuyucusu | null): void => { okuyucu = o; };

const GOSTERILEN = 50;

export async function istasyonAcikIsleri(db: Db, istasyonIdleri: readonly number[]): Promise<IstasyonAcikIsleriCevabi> {
  if (okuyucu === null) throw new Error('Açık iş okuyucusu bağlı değil (kablolama).');
  const isler = await okuyucu(db, [...new Set(istasyonIdleri)]);
  return { toplam: isler.length, isler: isler.slice(0, GOSTERILEN) };
}
