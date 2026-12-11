// 4389: emir partilere dağıtılınca serbest bırakılmış ürün kalemi partilere geçer (dağıtımla aynı işlemde; reddi dağıtımı da geri alır).
// Üst kayıt üretmez: kalemi anada kalsa dolmaz, yetim kalır.
import type { Db } from '#cekirdek/db.ts';
import { urunKalemiTasinabilir } from './kurallar.ts';
import * as sorgu from './sorgular.ts';

// Taşınabilir kalem (kaldırılmamış, işte değil, depodan çıkmamış, adedi boş) her alt partiye kök kalem olarak kopyalanır; ana üst kayıt
// olduysa kaynak kaldırılır, sayılmış adediyle üretmeye devam eden ananın kalemi kalır. Taşınamaz kalem anada kalır ve partilere kopya
// açılmaz (çift sevk olmasın); dağıtım durmaz, Tüm işler satırı uyarır (Uyarıyla geç).
export async function emirDagitildiYansit(
  db: Db, olay: { uretimEmriId: number; ustKayit: boolean; partiler: readonly { emirId: number; adet: number }[]; kisiId: number },
): Promise<void> {
  if (olay.partiler.length === 0) return;
  const kalemler = await sorgu.emrinAcikUrunKalemleri(db, olay.uretimEmriId);
  const tasinacak = kalemler.filter(urunKalemiTasinabilir);
  if (tasinacak.length === 0 || tasinacak.length < kalemler.length) return;
  for (const p of olay.partiler) await sorgu.urunKaleminiPartiyeKopyala(db, tasinacak[0]!.id, p.emirId, olay.kisiId);
  if (olay.ustKayit) for (const k of tasinacak) await sorgu.bekleyeniKaldir(db, k.id, olay.kisiId);
}
