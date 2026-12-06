import type { Db } from '#cekirdek/db.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { uretimAkisiStokKayitlari } from './sorgular/uretim-akisi/sorgular.ts';
import type { StokAkisKaynakSatiri } from './sorgular/uretim-akisi/sorgular.ts';

export type { StokAkisKaynakSatiri, StokAkisKonumu, StokAkisTuru } from './sorgular/uretim-akisi/sorgular.ts';
export interface StokAkisSatiri extends StokAkisKaynakSatiri {
  malzeme: { id: number; ad: string; birim: string | null };
}

// 4248 G2: üretim akışının Malzeme ve Stok satırları; malzemenin adı katalogdan (kod, yoksa ad) okunur.
export async function stokAkisKayitlari(db: Db, bas: string, sinir: number): Promise<StokAkisSatiri[]> {
  const satirlar = await uretimAkisiStokKayitlari(db, bas, sinir);
  const kartlar = await malzemeOzetleri(db, satirlar.map((s) => s.malzemeId));
  return satirlar.map((s) => {
    const k = kartlar.get(s.malzemeId);
    return { ...s, malzeme: { id: s.malzemeId, ad: [k?.kod, k?.ad].filter(Boolean).join(' ') || `Malzeme ${String(s.malzemeId)}`, birim: k?.birim ?? null } };
  });
}
