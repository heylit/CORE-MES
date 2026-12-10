import type { Db } from '#cekirdek/db.ts';
import type { MalzemeKartiKullanimOkumasi } from '#paylasilan/malzeme-karti-kullanimi.ts';
import { STOK_OKUMA_ISLEMLERI } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4359: silinemeyen kartın stok hareketleri; yalnız sayı. Bakiye, parti, rezerve gibi öteki stok kayıtları "diğer kayıtlar"da kalır.
export async function malzemeKartiKullanimi(db: Db, kartNo: number): Promise<MalzemeKartiKullanimOkumasi> {
  const adet = await s.kartStokHareketiSayisi(db, kartNo);
  if (adet === 0) return { kullanim: [], kapsananIzler: [] };
  return { kullanim: [{ tur: 'stok hareketi', adet, okumaIslemleri: STOK_OKUMA_ISLEMLERI, ornekler: [] }], kapsananIzler: ['Stok hareketi'] };
}
