import type { Db } from '#cekirdek/db.ts';
import type { TeklifDurumu } from '#paylasilan/sozlesme/siparisler.ts';
import * as sorgular from './sorgular.ts';

// 4612 a: projeler projeye bağlı teklif ya da siparişi (arşiv kararı) ve projenin teklif sonucunu (Sonuç sütunu) buradan okur.
export async function projeyeBagliSatisBelgesiVarMi(db: Db, projeId: number): Promise<boolean> {
  return await sorgular.projeyeBagliTeklifVarMi(db, projeId) || await sorgular.projeyeBagliSiparisVarMi(db, projeId);
}

export async function projeTeklifSonuclari(
  db: Db, projeIdler: readonly number[],
): Promise<Map<number, { teklifNo: string; durum: TeklifDurumu; arsivde: boolean; iptalSiparisNo: string | null }>> {
  const tekil = [...new Set(projeIdler)];
  if (tekil.length === 0) return new Map();
  const iptaller = new Map((await sorgular.projeSiparisIptalleri(db, tekil)).map((r) => [r.proje_id, r.siparis_no]));
  const sonuc = new Map((await sorgular.projeTeklifSonuclari(db, tekil)).map((r) => [r.proje_id, {
    teklifNo: r.teklif_no, durum: r.durum, arsivde: r.arsivde, iptalSiparisNo: iptaller.get(r.proje_id) ?? null,
  }]));
  // Teklifsiz (doğrudan siparişle açılmış) projede de iptal görünür.
  for (const [id, no] of iptaller) if (!sonuc.has(id)) sonuc.set(id, { teklifNo: no, durum: 'siparis', arsivde: false, iptalSiparisNo: no });
  return sonuc;
}
