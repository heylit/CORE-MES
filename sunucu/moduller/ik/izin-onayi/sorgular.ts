import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { Basamak, OnaySatiri } from './kurallar.ts';

type Satir = Omit<OnaySatiri, 'icerik'> & { izin: string; empId: string; tur: string; baslangic: string; bitis: string; gun: string | null };

// Verilen izinlerin onay satırları, yazılış sırasıyla.
export async function onaySatirlari(db: Db, izinler: readonly string[]): Promise<Map<string, OnaySatiri[]>> {
  const sonuc = new Map<string, OnaySatiri[]>();
  if (izinler.length === 0) return sonuc;
  const satirlar = await db.sorgu<Satir>(
    `SELECT i.kimlik AS izin, o.basamak, o.sonuc, p.kimlik AS "empId", o.tur, to_char(o.baslangic, 'YYYY-MM-DD') AS baslangic,
            to_char(o.bitis, 'YYYY-MM-DD') AS bitis, o.gun::text AS gun, o.kisi_id AS "kisiId", o.vekalet_id AS "vekaletId", ${zamanMetni('o.zaman')} AS zaman
       FROM ik_izin_onayi o JOIN ik_izin i ON i.no = o.izin_no JOIN ik_personel p ON p.no = o.personel_no
      WHERE i.kimlik = ANY($1::text[]) ORDER BY o.id`,
    [[...izinler]],
  );
  for (const { izin, empId, tur, baslangic, bitis, gun, ...s } of satirlar) {
    const icerik = { empId, tur, baslangic, bitis, ...(gun === null ? {} : { gun: Number(gun) }) };
    sonuc.set(izin, [...(sonuc.get(izin) ?? []), { ...s, icerik }]);
  }
  return sonuc;
}

export interface OnayYazimi { basamak: Basamak; sonuc: OnaySatiri['sonuc']; kisiId: number; vekaletId: number | null }

// İçerik izin satırının kendisinden kopyalanır: çağıran satırı kilitlemiştir, onaylanan ile saklanan ayrışamaz.
export async function onaySatiriEkle(db: Db, izin: string, o: OnayYazimi): Promise<void> {
  await db.sorgu(
    `INSERT INTO ik_izin_onayi (izin_no, basamak, sonuc, personel_no, tur, baslangic, bitis, gun, kisi_id, vekalet_id)
     SELECT no, $2, $3, personel_no, tur, baslangic, bitis, gun, $4, $5 FROM ik_izin WHERE kimlik = $1`,
    [izin, o.basamak, o.sonuc, o.kisiId, o.vekaletId],
  );
}
