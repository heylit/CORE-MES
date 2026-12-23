import type { Db } from '#cekirdek/db.ts';

// Eksikler listesinin üst kattaki kaynakları. Okuyucuyu kablolama kaydeder; kaydedilmemiş kaynak hata verir, liste o konuda "okunamadı" der.
export interface EksikKaynaklari {
  dofler: (db: Db) => Promise<{ kimlik: string; no: string; termin: string }[]>;
  ncrler: (db: Db) => Promise<{ kimlik: string; no: string; tarih: string }[]>;
  tarihsizler: (db: Db) => Promise<{ dofler: { kimlik: string; no: string }[]; ncrler: { kimlik: string; no: string }[] }>;
  firmalar: (db: Db) => Promise<{ id: number; ad: string; aktif: boolean; tur: string }[]>;
  degerlendirmeler: (db: Db, firmaIdler: readonly number[]) => Promise<Map<number, { durum: string; kaynak: string; sonrakiDegerlendirme: string | null }>>;
}

const kayitli: Partial<EksikKaynaklari> = {};
const kaydet = <K extends keyof EksikKaynaklari>(ad: K) => (oku: EksikKaynaklari[K]): void => { kayitli[ad] = oku; };
export const eksikKaynagiKaydet = {
  dofler: kaydet('dofler'), ncrler: kaydet('ncrler'), tarihsizler: kaydet('tarihsizler'), firmalar: kaydet('firmalar'), degerlendirmeler: kaydet('degerlendirmeler'),
};

export function eksikKaynagi<K extends keyof EksikKaynaklari>(ad: K): EksikKaynaklari[K] {
  const oku = kayitli[ad];
  if (oku === undefined) throw new Error(`Eksikler kaynağı bağlanmamış: ${ad}`);
  return oku as EksikKaynaklari[K];
}
