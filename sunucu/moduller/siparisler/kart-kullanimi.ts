import type { Db } from '#cekirdek/db.ts';
import type { MalzemeKartiKullanimi, MalzemeKartiKullanimOkumasi } from '#paylasilan/malzeme-karti-kullanimi.ts';
import { SIPARIS_OKUMA_ISLEMLERI } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4359: silinemeyen kartı satırında taşıyan satış siparişleri ve teklifler. Yalnız bu iki satır izi kapsanır; teklif plan taslağı
// ve Logo gönderim izleri olası izdir, "diğer kayıtlar"a girmez.
export async function malzemeKartiKullanimi(db: Db, kartNo: number): Promise<MalzemeKartiKullanimOkumasi> {
  const k = await s.kartSiparisKullanimi(db, kartNo);
  const kullanim: MalzemeKartiKullanimi[] = [];
  const kapsananIzler: string[] = [];
  if (k.siparisAdet > 0) {
    kullanim.push({ tur: 'satış siparişi', adet: k.siparisAdet, okumaIslemleri: SIPARIS_OKUMA_ISLEMLERI, ornekler: k.siparisler.map((o) => ({ etiket: o.no, yol: `/siparisler/${String(o.id)}` })) });
    kapsananIzler.push('Sipariş satırı');
  }
  if (k.teklifAdet > 0) {
    kullanim.push({ tur: 'teklif', adet: k.teklifAdet, okumaIslemleri: SIPARIS_OKUMA_ISLEMLERI, ornekler: k.teklifler.map((o) => ({ etiket: o.no, yol: `/siparisler/teklifler/${String(o.id)}` })) });
    kapsananIzler.push('Teklif satırı');
  }
  return { kullanim, kapsananIzler };
}
