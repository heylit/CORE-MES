import type { Db } from '#cekirdek/db.ts';

// 4604 D4 (kart S3 a): mal kabul yalnız Fabrika Haritası'ndaki mal kabul alanına yazılır. Mal kabul yapan testler bunu bir kez çağırır:
// bir bölüm ve içinde mal kabul alanı çizer, sabit KABUL konumunu ona bağlar (harita kaydının eşlemesinin yaptığı bağ). Haritayı
// sınayan testler bunu çağırmaz, alanı kendi kaydıyla çizer. En az bir kişi kayıtlı olmalı (bölümü kaydeden).
export async function malKabulAlaniCiz(db: Db, kod = 'TEST-KABUL'): Promise<{ salonId: number; alanId: number }> {
  const kisi = await db.tek<{ id: number }>('SELECT id FROM kisi ORDER BY id LIMIT 1');
  if (!kisi) throw new Error('malKabulAlaniCiz: önce bir kişi kaydedin (bölümü kaydeden).');
  const salon = (await db.tek<{ id: number }>(
    `INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ($1, 'ORN mal kabul bölümü', 20, 20, 2, $2) RETURNING id`,
    [kod, kisi.id]))!;
  const alan = (await db.tek<{ id: number }>(
    `INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'kabul', 'Mal kabul', 4, 4, 0, 6, 6) RETURNING id`, [salon.id]))!;
  const bag = await db.sorgu("UPDATE stok_konum SET atolye_alan_id = $1, surum = surum + 1 WHERE kod = 'KABUL' AND tur = 'kabul' RETURNING id", [alan.id]);
  if (bag.length !== 1) throw new Error('malKabulAlaniCiz: KABUL konumu bulunamadı.');
  return { salonId: salon.id, alanId: alan.id };
}
