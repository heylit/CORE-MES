import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { TdCevap } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';

export type TdAsama = 'taslak' | 'onay_bekliyor' | 'onaylandi' | 'geri_gonderildi';
export interface DegerlendirmeSatiri {
  id: number; firmaId: number; tur: 'ilk' | 'yeniden'; asama: TdAsama; puan: string | null; sonuc: 'onayli' | 'sartli_onayli' | 'uygun_degil' | null;
  olusturanId: number; olusturma: string; gonderenId: number | null; gonderim: string | null; onaylayanId: number | null; onay: string | null;
  aciklama: string | null; surum: number;
}
export interface CevapSatiri extends TdCevap { kisiId: number }

const SECIM = `id, firma_id AS "firmaId", tur, asama, puan, sonuc, olusturan_id AS "olusturanId", ${zamanMetni('olusturma')} AS olusturma,
  gonderen_id AS "gonderenId", ${zamanMetni('gonderim')} AS gonderim, onaylayan_id AS "onaylayanId", ${zamanMetni('onay')} AS onay, aciklama, surum`;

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

// D3: aşama geçişleri sürümle; eşzamanlı ikinci geçiş satır döndürmez ve 409 alır.
export function gonder(db: Db, id: number, puan: number, kaliteRiskli: boolean, kisiId: number, surum: number): Promise<{ surum: number } | null> {
  return db.tek(
    `UPDATE kalite_merkezi_td_degerlendirme SET asama = 'onay_bekliyor', puan = $2, kalite_riskli = $3, gonderen_id = $4, gonderim = clock_timestamp(),
       aciklama = NULL, surum = surum + 1
     WHERE id = $1 AND surum = $5 AND asama IN ('taslak', 'geri_gonderildi') RETURNING surum`,
    [id, puan, kaliteRiskli, kisiId, surum],
  );
}

export function onayla(
  db: Db, id: number, k: { puan: number; kaliteRiskli: boolean; sonuc: string; kisiId: number }, surum: number,
): Promise<{ surum: number } | null> {
  return db.tek(
    `UPDATE kalite_merkezi_td_degerlendirme SET asama = 'onaylandi', puan = $2, kalite_riskli = $3, sonuc = $4, onaylayan_id = $5, onay = clock_timestamp(),
       surum = surum + 1
     WHERE id = $1 AND surum = $6 AND asama = 'onay_bekliyor' RETURNING surum`,
    [id, k.puan, k.kaliteRiskli, k.sonuc, k.kisiId, surum],
  );
}

export function geriGonder(db: Db, id: number, gerekce: string, surum: number): Promise<{ surum: number } | null> {
  return db.tek(
    `UPDATE kalite_merkezi_td_degerlendirme SET asama = 'geri_gonderildi', aciklama = $2, gonderen_id = NULL, gonderim = NULL, surum = surum + 1
     WHERE id = $1 AND surum = $3 AND asama = 'onay_bekliyor' RETURNING surum`,
    [id, gerekce, surum],
  );
}

export interface DurumSatiri {
  firmaId: number; durum: string; kaynak: 'gecis' | 'degerlendirme' | 'elle'; muafiyetTuru: string | null; sonraki: string | null; dfBitis: string | null;
}

export function durumlar(db: Db, firmaIdler: readonly number[]): Promise<DurumSatiri[]> {
  return db.sorgu(
    `SELECT firma_id AS "firmaId", durum, kaynak, muafiyet_turu AS "muafiyetTuru", sonraki_degerlendirme::text AS sonraki, df_bitis::text AS "dfBitis"
     FROM kalite_merkezi_td_durum WHERE firma_id = ANY($1::int[])`,
    [[...firmaIdler]],
  );
}

// Firmanın son onaylanan değerlendirmesinin puanı (ilk puan sütunu); yoksa haritada yok.
export function sonOnayliPuanlar(db: Db, firmaIdler: readonly number[]): Promise<{ firmaId: number; puan: string }[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (firma_id) firma_id AS "firmaId", puan FROM kalite_merkezi_td_degerlendirme
     WHERE firma_id = ANY($1::int[]) AND asama = 'onaylandi' ORDER BY firma_id, id DESC`,
    [[...firmaIdler]],
  );
}

export function durumKilitle(db: Db, firmaId: number): Promise<{ durum: string; surum: number } | null> {
  return db.tek('SELECT durum, surum FROM kalite_merkezi_td_durum WHERE firma_id = $1 FOR UPDATE', [firmaId]);
}

// Değerlendirmeden gelen durum: satır yoksa açılır, varsa yazılır (muafiyet ve gerekçe düşer); geçmişe önceki durumla girer.
export async function durumYaz(
  db: Db, firmaId: number, k: { durum: string; sonraki: string | null; dfBitis: string | null; gerekce: string | null; kisiId: number },
): Promise<void> {
  const once = await durumKilitle(db, firmaId);
  await db.sorgu(
    `INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, sonraki_degerlendirme, df_bitis, gerekce, kisi_id)
     VALUES ($1, $2, 'degerlendirme', $3, $4, $5, $6)
     ON CONFLICT (firma_id) DO UPDATE SET durum = EXCLUDED.durum, kaynak = 'degerlendirme', muafiyet_turu = NULL,
       sonraki_degerlendirme = EXCLUDED.sonraki_degerlendirme, df_bitis = EXCLUDED.df_bitis, gerekce = EXCLUDED.gerekce, kisi_id = EXCLUDED.kisi_id,
       zaman = clock_timestamp(), surum = kalite_merkezi_td_durum.surum + 1`,
    [firmaId, k.durum, k.sonraki, k.dfBitis, k.gerekce, k.kisiId],
  );
  await db.sorgu(
    `INSERT INTO kalite_merkezi_td_durum_gecmisi (firma_id, onceki_durum, durum, kaynak, gerekce, kisi_id) VALUES ($1, $2, $3, 'degerlendirme', $4, $5)`,
    [firmaId, once?.durum ?? null, k.durum, k.gerekce, k.kisiId],
  );
}

export function durumGecmisi(db: Db, firmaId: number): Promise<{ id: number; oncekiDurum: string | null; durum: string; gerekce: string | null; kisiId: number; zaman: string }[]> {
  return db.sorgu(
    `SELECT id::int, onceki_durum AS "oncekiDurum", durum, gerekce, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman
     FROM kalite_merkezi_td_durum_gecmisi WHERE firma_id = $1 ORDER BY id DESC`,
    [firmaId],
  );
}

// D4: elle durum değişikliği (askı, listeden çıkarma, yeniden açma, muafiyet onayı). Sürüm koşulu: satır yokken beklenen sürüm null,
// varken eşit olmalı; eşzamanlı ikinci yazma satır döndürmez ve 409 alır.
export async function elleDurumYaz(
  db: Db, firmaId: number, k: { durum: string; gerekce: string; muafiyetTuru: string | null; sonraki: string | null; kisiId: number }, surum: number | null,
): Promise<{ surum: number } | null> {
  const once = await durumKilitle(db, firmaId);
  if ((once?.surum ?? null) !== surum) return null;
  const s = await db.tek<{ surum: number }>(
    `INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, muafiyet_turu, sonraki_degerlendirme, gerekce, kisi_id)
     VALUES ($1, $2, 'elle', $3, $4, $5, $6)
     ON CONFLICT (firma_id) DO UPDATE SET durum = EXCLUDED.durum, kaynak = 'elle', muafiyet_turu = EXCLUDED.muafiyet_turu,
       sonraki_degerlendirme = EXCLUDED.sonraki_degerlendirme, df_bitis = NULL, gerekce = EXCLUDED.gerekce, kisi_id = EXCLUDED.kisi_id,
       zaman = clock_timestamp(), surum = kalite_merkezi_td_durum.surum + 1
     RETURNING surum`,
    [firmaId, k.durum, k.muafiyetTuru, k.sonraki, k.gerekce, k.kisiId],
  );
  await db.sorgu(
    `INSERT INTO kalite_merkezi_td_durum_gecmisi (firma_id, onceki_durum, durum, kaynak, gerekce, kisi_id) VALUES ($1, $2, $3, 'elle', $4, $5)`,
    [firmaId, once?.durum ?? null, k.durum, k.gerekce, k.kisiId],
  );
  return s;
}

export function durumSurumu(db: Db, firmaId: number): Promise<{ surum: number; muafiyetTuru: string | null } | null> {
  return db.tek('SELECT surum, muafiyet_turu AS "muafiyetTuru" FROM kalite_merkezi_td_durum WHERE firma_id = $1', [firmaId]);
}

export interface MuafiyetSatiri {
  id: number; firmaId: number; tur: 'kurum' | 'eydep' | 'musteri'; kanitKimligi: string; bitis: string | null; asama: 'oneri' | 'onaylandi' | 'reddedildi';
  onerenId: number; oneri: string; kararVerenId: number | null; karar: string | null; surum: number;
}
const MUAFIYET = `id, firma_id AS "firmaId", tur, kanit_kimligi AS "kanitKimligi", bitis::text AS bitis, asama, oneren_id AS "onerenId",
  ${zamanMetni('oneri')} AS oneri, karar_veren_id AS "kararVerenId", ${zamanMetni('karar')} AS karar, surum`;

export function muafiyetler(db: Db, firmaId: number): Promise<MuafiyetSatiri[]> {
  return db.sorgu(`SELECT ${MUAFIYET} FROM kalite_merkezi_td_muafiyet WHERE firma_id = $1 ORDER BY id DESC`, [firmaId]);
}

export function acikMuafiyetVarMi(db: Db, firmaId: number): Promise<boolean> {
  return db.tek<{ v: boolean }>("SELECT EXISTS (SELECT 1 FROM kalite_merkezi_td_muafiyet WHERE firma_id = $1 AND asama = 'oneri') AS v", [firmaId])
    .then((r) => r?.v ?? false);
}

export function muafiyetOner(
  db: Db, k: { firmaId: number; tur: string; kanitKimligi: string; bitis: string | null; onerenId: number },
): Promise<{ id: number; surum: number }> {
  return db.tek<{ id: number; surum: number }>(
    `INSERT INTO kalite_merkezi_td_muafiyet (firma_id, tur, kanit_kimligi, bitis, oneren_id) VALUES ($1, $2, $3, $4, $5) RETURNING id, surum`,
    [k.firmaId, k.tur, k.kanitKimligi, k.bitis, k.onerenId],
  ).then((r) => r!);
}

export function muafiyetKilitle(db: Db, id: number): Promise<MuafiyetSatiri | null> {
  return db.tek(`SELECT ${MUAFIYET} FROM kalite_merkezi_td_muafiyet WHERE id = $1 FOR UPDATE`, [id]);
}

export function muafiyetKarar(db: Db, id: number, asama: 'onaylandi' | 'reddedildi', kisiId: number, surum: number): Promise<{ surum: number } | null> {
  return db.tek(
    `UPDATE kalite_merkezi_td_muafiyet SET asama = $2, karar_veren_id = $3, karar = clock_timestamp(), surum = surum + 1
     WHERE id = $1 AND surum = $4 AND asama = 'oneri' RETURNING surum`,
    [id, asama, kisiId, surum],
  );
}

// D5: liste ekleri. Firmanın son onaylanan değerlendirmesindeki en erken belge bitişi ve açık taslağın açılışı ile cevap sayısı.
export function belgeBitisleri(db: Db, firmaIdler: readonly number[]): Promise<{ firmaId: number; bitis: string }[]> {
  return db.sorgu(
    `SELECT s.firma_id AS "firmaId", min(c.gecerlilik_bitis)::text AS bitis
     FROM (SELECT DISTINCT ON (firma_id) id, firma_id FROM kalite_merkezi_td_degerlendirme
           WHERE firma_id = ANY($1::int[]) AND asama = 'onaylandi' ORDER BY firma_id, id DESC) s
     JOIN kalite_merkezi_td_cevap c ON c.degerlendirme_id = s.id AND c.gecerlilik_bitis IS NOT NULL
     GROUP BY s.firma_id`,
    [[...firmaIdler]],
  );
}

export function acikFormlar(db: Db, firmaIdler: readonly number[]): Promise<{ firmaId: number; olusturma: string; cevap: number }[]> {
  return db.sorgu(
    `SELECT d.firma_id AS "firmaId", ${zamanMetni('d.olusturma')} AS olusturma,
       (SELECT count(*)::int FROM kalite_merkezi_td_cevap c WHERE c.degerlendirme_id = d.id) AS cevap
     FROM kalite_merkezi_td_degerlendirme d WHERE d.firma_id = ANY($1::int[]) AND d.asama = 'taslak'`,
    [[...firmaIdler]],
  );
}

// D5: DF süresi geçmiş Şartlı onaylı firmalar; iki sunucu aynı satırı iki kez işlemesin diye kilitli, kilitli olan atlanır.
export function dfSuresiDolanlar(db: Db, bugun: string): Promise<{ firmaId: number; kisiId: number; surum: number }[]> {
  return db.sorgu(
    `SELECT firma_id AS "firmaId", kisi_id AS "kisiId", surum FROM kalite_merkezi_td_durum
     WHERE durum = 'sartli_onayli' AND df_bitis < $1::date ORDER BY firma_id FOR UPDATE SKIP LOCKED`,
    [bugun],
  );
}

// D6: siparişi kapalı durumdaki (Askıda, Uygun değil, Listeden çıkarıldı) firmaların durumunun yazıldığı an (kategori kararı askısı).
export function kapaliDurumlar(db: Db, firmaIdler: readonly number[]): Promise<{ firmaId: number; zaman: string }[]> {
  return db.sorgu(
    `SELECT firma_id AS "firmaId", ${zamanMetni('zaman')} AS zaman FROM kalite_merkezi_td_durum
     WHERE firma_id = ANY($1::int[]) AND durum IN ('askida', 'uygun_degil', 'listeden_cikarildi')`,
    [[...firmaIdler]],
  );
}
