import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { TdCevap } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';

export type TdAsama = 'taslak' | 'onay_bekliyor' | 'onaylandi' | 'geri_gonderildi';
export interface DegerlendirmeSatiri {
  id: number; firmaId: number; tur: 'ilk' | 'yeniden'; asama: TdAsama; puan: string | null; sonuc: 'onayli' | 'sartli_onayli' | 'uygun_degil' | null;
  olusturanId: number; olusturma: string; gonderenId: number | null; gonderim: string | null; onaylayanId: number | null; onay: string | null; surum: number;
}
export interface CevapSatiri extends TdCevap { kisiId: number }

const SECIM = `id, firma_id AS "firmaId", tur, asama, puan, sonuc, olusturan_id AS "olusturanId", ${zamanMetni('olusturma')} AS olusturma,
  gonderen_id AS "gonderenId", ${zamanMetni('gonderim')} AS gonderim, onaylayan_id AS "onaylayanId", ${zamanMetni('onay')} AS onay, surum`;

export function firmaDegerlendirmeleri(db: Db, firmaId: number): Promise<DegerlendirmeSatiri[]> {
  return db.sorgu(`SELECT ${SECIM} FROM kalite_merkezi_td_degerlendirme WHERE firma_id = $1 ORDER BY id DESC`, [firmaId]);
}

export function onaylanmisVarMi(db: Db, firmaId: number): Promise<boolean> {
  return db.tek<{ v: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM kalite_merkezi_td_degerlendirme WHERE firma_id = $1 AND asama = 'onaylandi') AS v`, [firmaId],
  ).then((r) => r?.v ?? false);
}

// Açık değerlendirme kısmi tekil dizinle firma başına tektir; eşzamanlı ikinci açma satır döndürmez ve 409 alır.
export function degerlendirmeAc(db: Db, firmaId: number, tur: 'ilk' | 'yeniden', kisiId: number): Promise<{ id: number; surum: number } | null> {
  return db.tek(
    `INSERT INTO kalite_merkezi_td_degerlendirme (firma_id, tur, olusturan_id) VALUES ($1, $2, $3)
     ON CONFLICT (firma_id) WHERE asama <> 'onaylandi' DO NOTHING RETURNING id, surum`,
    [firmaId, tur, kisiId],
  );
}

// Cevap yazma önce satırı kilitler: aşama ve sürüm denetimi ile yazma arasına başkası giremez.
export function degerlendirmeKilitle(db: Db, id: number): Promise<DegerlendirmeSatiri | null> {
  return db.tek(`SELECT ${SECIM} FROM kalite_merkezi_td_degerlendirme WHERE id = $1 FOR UPDATE`, [id]);
}

export function cevaplar(db: Db, degerlendirmeId: number): Promise<CevapSatiri[]> {
  return db.sorgu(
    `SELECT soru_no AS "soruNo", cevap, gerekce, belge_kimligi AS "belgeKimligi", gecerlilik_bitis::text AS "gecerlilikBitis", kisi_id AS "kisiId"
     FROM kalite_merkezi_td_cevap WHERE degerlendirme_id = $1`,
    [degerlendirmeId],
  );
}

export async function cevapYaz(db: Db, degerlendirmeId: number, c: TdCevap, kisiId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO kalite_merkezi_td_cevap (degerlendirme_id, soru_no, cevap, gerekce, belge_kimligi, gecerlilik_bitis, kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (degerlendirme_id, soru_no) DO UPDATE SET cevap = EXCLUDED.cevap, gerekce = EXCLUDED.gerekce, belge_kimligi = EXCLUDED.belge_kimligi,
       gecerlilik_bitis = EXCLUDED.gecerlilik_bitis, kisi_id = EXCLUDED.kisi_id, zaman = clock_timestamp()`,
    [degerlendirmeId, c.soruNo, c.cevap, c.gerekce, c.belgeKimligi, c.gecerlilikBitis, kisiId],
  );
}

export async function cevapYazanEkle(db: Db, degerlendirmeId: number, kisiId: number): Promise<void> {
  await db.sorgu(
    'INSERT INTO kalite_merkezi_td_cevap_yazan (degerlendirme_id, kisi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [degerlendirmeId, kisiId],
  );
}

export function cevapYazanlar(db: Db, degerlendirmeId: number): Promise<{ kisiId: number }[]> {
  return db.sorgu('SELECT kisi_id AS "kisiId" FROM kalite_merkezi_td_cevap_yazan WHERE degerlendirme_id = $1 ORDER BY kisi_id', [degerlendirmeId]);
}

// Geri gönderilen değerlendirmeye yazılan cevap onu yeniden taslağa alır.
export function puanYaz(db: Db, id: number, puan: number | null, kaliteRiskli: boolean | null, surum: number): Promise<{ surum: number } | null> {
  return db.tek(
    `UPDATE kalite_merkezi_td_degerlendirme SET puan = $2, kalite_riskli = $3, asama = 'taslak', surum = surum + 1
     WHERE id = $1 AND surum = $4 AND asama IN ('taslak', 'geri_gonderildi') RETURNING surum`,
    [id, puan, kaliteRiskli, surum],
  );
}
