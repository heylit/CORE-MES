import type { Db } from '#cekirdek/db.ts';
import type { MalzemeKartiKullanimOkumasi } from '#paylasilan/malzeme-karti-kullanimi.ts';
import { PLAN_ADEDI_IZI, urunPlaniAySayisi } from './sorgular.ts';

// 5548: silinemeyen kartın elle yazılmış aylık plan adedi; örnek, planın kaldırılacağı ("Siparişten gelene dön") sayfadır.
export async function malzemeKartiKullanimi(db: Db, kartNo: number): Promise<MalzemeKartiKullanimOkumasi> {
  const adet = await urunPlaniAySayisi(db, kartNo);
  if (adet === 0) return { kullanim: [], kapsananIzler: [] };
  return {
    kullanim: [{ tur: 'aylık plan adedi', adet, okumaIslemleri: ['plan.planlama-oku'], ornekler: [{ etiket: 'Ürün kapasite planı', yol: `/plan/urun-kapasitesi?urun=${String(kartNo)}` }] }],
    kapsananIzler: [PLAN_ADEDI_IZI],
  };
}
