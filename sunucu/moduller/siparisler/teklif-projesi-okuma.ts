import type { Db } from '#cekirdek/db.ts';
import type { TeklifDurumu } from '#paylasilan/sozlesme/siparisler.ts';
import * as sorgular from './sorgular.ts';

// 4612 a: projeler projeye bağlı teklifi (arşiv kararı) ve projenin teklif sonucunu (Sonuç sütunu) buradan okur.
export function projeyeBagliTeklifVarMi(db: Db, projeId: number): Promise<boolean> {
  return sorgular.projeyeBagliTeklifVarMi(db, projeId);
}

export async function projeTeklifSonuclari(
  db: Db, projeIdler: readonly number[],
): Promise<Map<number, { teklifNo: string; durum: TeklifDurumu; arsivde: boolean }>> {
  const tekil = [...new Set(projeIdler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgular.projeTeklifSonuclari(db, tekil)).map((r) => [r.proje_id, { teklifNo: r.teklif_no, durum: r.durum, arsivde: r.arsivde }]));
}
