import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// Belge e-postası (4425) tabloları yalnız bu dosyadan okunur ve yazılır. Şifreli parola yalnız `hesapSifresi`nde seçilir.

export interface HesapOzeti {
  kisiId: number;
  kaydedildi: string;
  sonDeneme: string | null;
  sonSonuc: 'gonderildi' | 'gonderilemedi' | null;
  sonHata: string | null;
}
const HESAP_SECIM = `kisi_id AS "kisiId", ${zamanMetni('kaydedildi')} AS kaydedildi, ${zamanMetni('son_deneme')} AS "sonDeneme",
  son_sonuc AS "sonSonuc", son_hata AS "sonHata"`;

export function hesap(db: Db, kisiId: number): Promise<HesapOzeti | null> {
  return db.tek<HesapOzeti>(`SELECT ${HESAP_SECIM} FROM bildirim_posta_hesabi WHERE kisi_id = $1`, [kisiId]);
}
export function hesaplar(db: Db): Promise<HesapOzeti[]> {
  return db.sorgu<HesapOzeti>(`SELECT ${HESAP_SECIM} FROM bildirim_posta_hesabi ORDER BY kisi_id`);
}

// Kişi başına son başarılı belge gönderimi.
export async function sonGonderimler(db: Db): Promise<Map<number, string>> {
  const r = await db.sorgu<{ kisiId: number; zaman: string }>(
    `SELECT kisi_id AS "kisiId", ${zamanMetni('max(sonuclandi)')} AS zaman FROM bildirim_belge_gonderimi WHERE durum = 'gonderildi' GROUP BY kisi_id`,
  );
  return new Map(r.map((x) => [x.kisiId, x.zaman]));
}

export interface SablonSatiri { tur: string; konu: string; metin: string; cc: string[]; surum: number }
export function sablonlar(db: Db): Promise<SablonSatiri[]> {
  return db.sorgu<SablonSatiri>('SELECT belge_turu AS tur, konu, metin, cc, surum FROM bildirim_belge_sablonu ORDER BY belge_turu');
}

// Parola her kayıtta yeniden şifrelenir; önceki deneme sonucu yeni parolaya ait olmadığından silinir.
export async function hesapYaz(db: Db, kisiId: number, p: { sifreli: Buffer; iv: Buffer; etiket: Buffer }, kaydeden: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO bildirim_posta_hesabi (kisi_id, sifreli, iv, etiket, kaydeden_kisi_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (kisi_id) DO UPDATE SET sifreli = EXCLUDED.sifreli, iv = EXCLUDED.iv, etiket = EXCLUDED.etiket,
       kaydeden_kisi_id = EXCLUDED.kaydeden_kisi_id, kaydedildi = now(), son_deneme = NULL, son_sonuc = NULL, son_hata = NULL,
       surum = bildirim_posta_hesabi.surum + 1`,
    [kisiId, p.sifreli, p.iv, p.etiket, kaydeden],
  );
}

export async function hesapSil(db: Db, kisiId: number): Promise<boolean> {
  return (await db.sorgu('DELETE FROM bildirim_posta_hesabi WHERE kisi_id = $1 RETURNING kisi_id', [kisiId])).length > 0;
}

// Şifreli parola yalnız gönderim ve deneme için okunur; cevap şemalarına hiç girmez.
export function hesapSifresi(db: Db, kisiId: number): Promise<{ sifreli: Buffer; iv: Buffer; etiket: Buffer } | null> {
  return db.tek('SELECT sifreli, iv, etiket FROM bildirim_posta_hesabi WHERE kisi_id = $1', [kisiId]);
}

// Deneme postasının ve belge gönderiminin son sonucu hesaba yazılır (Hesaplar tablosundaki son hata).
export async function denemeSonucuYaz(db: Db, kisiId: number, sonuc: 'gonderildi' | 'gonderilemedi', hata: string | null): Promise<void> {
  await db.sorgu('UPDATE bildirim_posta_hesabi SET son_deneme = now(), son_sonuc = $2, son_hata = left($3, 300) WHERE kisi_id = $1', [kisiId, sonuc, hata]);
}

// Listede olmayan (hesap açamayan) kişilerin hesapları silinir.
export async function hesaplariSilSahipDisi(db: Db, etkinler: readonly number[]): Promise<number[]> {
  const r = await db.sorgu<{ kisiId: number }>(
    'DELETE FROM bildirim_posta_hesabi WHERE NOT (kisi_id = ANY($1::int[])) RETURNING kisi_id AS "kisiId"', [etkinler],
  );
  return r.map((x) => x.kisiId);
}

// --- Gönderim kuyruğu ve defter (E3) ---------------------------------------------------------------------------------------

export interface YeniGonderim {
  kisiId: number; belgeTuru: string; belgeKaydi: string; belgeNo: string; belgeSurumu: number | null; pdfOzeti: string | null;
  firmaId: number; firmaAdi: string; kime: string; cc: readonly string[]; ekler: readonly { ad: string; mime: string; boyut: number; kaynak: string }[];
}
export async function gonderimYaz(db: Db, g: YeniGonderim, konu: string, metin: string, ekler: readonly { ad: string; mime: string; icerik: Buffer }[]): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO bildirim_belge_gonderimi (kisi_id, belge_turu, belge_kaydi, belge_no, belge_surumu, pdf_ozeti, firma_id, firma_adi, kime, cc, ekler)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb) RETURNING id`,
    [g.kisiId, g.belgeTuru, g.belgeKaydi, g.belgeNo, g.belgeSurumu, g.pdfOzeti, g.firmaId, g.firmaAdi, g.kime, [...g.cc], JSON.stringify(g.ekler)],
  );
  if (r === null) throw new Error('gönderim satırı yazılamadı');
  await db.sorgu('INSERT INTO bildirim_belge_gonderim_icerigi (gonderim_id, konu, metin) VALUES ($1, $2, $3)', [r.id, konu, metin]);
  for (const [sira, e] of ekler.entries()) {
    await db.sorgu('INSERT INTO bildirim_belge_gonderim_eki (gonderim_id, sira, ad, mime, icerik) VALUES ($1, $2, $3, $4, $5)', [r.id, sira, e.ad, e.mime, e.icerik]);
  }
  return r.id;
}

// Zamanı gelen bekleyen satırlar kiralanır (zamani ileri alınır): iki sunucu aynı satırı aynı anda göndermez; gönderim yarıda
// kalırsa satır kira bitince yeniden denenir.
export async function gonderimKirala(db: Db, sinir: number, kiraDk: number): Promise<number[]> {
  const r = await db.sorgu<{ id: number }>(
    `UPDATE bildirim_belge_gonderimi SET zamani = now() + make_interval(mins => $2)
      WHERE id IN (SELECT id FROM bildirim_belge_gonderimi WHERE durum = 'bekliyor' AND zamani <= now()
                    ORDER BY zamani, id LIMIT $1 FOR UPDATE SKIP LOCKED)
      RETURNING id`, [sinir, kiraDk],
  );
  return r.map((x) => x.id).sort((a, b) => a - b);
}

export interface GonderimIcerigi {
  id: number; kisiId: number; firmaAdi: string; kime: string; cc: string[]; deneme: number; durum: string; konu: string | null; metin: string | null;
}
export function gonderimIcerigi(db: Db, id: number): Promise<GonderimIcerigi | null> {
  return db.tek<GonderimIcerigi>(
    `SELECT g.id, g.kisi_id AS "kisiId", g.firma_adi AS "firmaAdi", g.kime, g.cc, g.deneme, g.durum, i.konu, i.metin
       FROM bildirim_belge_gonderimi g LEFT JOIN bildirim_belge_gonderim_icerigi i ON i.gonderim_id = g.id WHERE g.id = $1`, [id],
  );
}
export function gonderimEkleri(db: Db, id: number): Promise<{ ad: string; mime: string; icerik: Buffer }[]> {
  return db.sorgu('SELECT ad, mime, icerik FROM bildirim_belge_gonderim_eki WHERE gonderim_id = $1 ORDER BY sira', [id]);
}

// Son sonuç (gitti ya da son hata) yazılınca konu, metin ve ek içeriği silinir; defterde yalnız adlar ve boyutlar kalır (Risk k4).
export async function gonderimSonuclandir(db: Db, id: number, durum: 'gonderildi' | 'gonderilemedi', deneme: number, neden: string | null): Promise<void> {
  await db.sorgu(
    `UPDATE bildirim_belge_gonderimi SET durum = $2, deneme = $3, neden = left($4, 300), sonuclandi = now() WHERE id = $1 AND durum = 'bekliyor'`,
    [id, durum, deneme, neden],
  );
  await db.sorgu('DELETE FROM bildirim_belge_gonderim_eki WHERE gonderim_id = $1', [id]);
  await db.sorgu('DELETE FROM bildirim_belge_gonderim_icerigi WHERE gonderim_id = $1', [id]);
}
export async function gonderimErtele(db: Db, id: number, deneme: number, neden: string, dk: number): Promise<void> {
  await db.sorgu(
    `UPDATE bildirim_belge_gonderimi SET deneme = $2, neden = left($3, 300), zamani = now() + make_interval(mins => $4) WHERE id = $1 AND durum = 'bekliyor'`,
    [id, deneme, neden, dk],
  );
}

export interface GonderimSatiri {
  id: number; kisiId: number; belgeTuru: string; belgeNo: string; belgeSurumu: number | null; pdfOzeti: string | null; firmaId: number; firmaAdi: string;
  kime: string; cc: string[]; ekler: { ad: string; mime: string; boyut: number; kaynak: string }[]; durum: string; deneme: number; neden: string | null;
  olusturuldu: string; sonuclandi: string | null;
}
// Bir belgenin bütün gönderimleri (Geçmiş), yeniden eskiye.
export function belgeGonderimleri(db: Db, belgeTuru: string, belgeKaydi: string): Promise<GonderimSatiri[]> {
  return db.sorgu<GonderimSatiri>(
    `SELECT id, kisi_id AS "kisiId", belge_turu AS "belgeTuru", belge_no AS "belgeNo", belge_surumu AS "belgeSurumu", pdf_ozeti AS "pdfOzeti",
            firma_id AS "firmaId", firma_adi AS "firmaAdi", kime, cc, ekler, durum, deneme, neden,
            ${zamanMetni('olusturuldu')} AS olusturuldu, ${zamanMetni('sonuclandi')} AS sonuclandi
       FROM bildirim_belge_gonderimi WHERE belge_turu = $1 AND belge_kaydi = $2 ORDER BY id DESC`, [belgeTuru, belgeKaydi],
  );
}

// --- Şablon yazımı (E4) ----------------------------------------------------------------------------------------------------

// Sürüm koşullu yazım: satır yokken yalnız sürümsüz ilk yazım, satır varken yalnız güncel sürümle. Yazılamadıysa false.
export async function sablonYaz(
  db: Db, tur: string, g: { konu: string; metin: string; cc: readonly string[] }, surum: number | null, kisiId: number,
): Promise<boolean> {
  const r = surum === null
    ? await db.sorgu(
      `INSERT INTO bildirim_belge_sablonu (belge_turu, konu, metin, cc, degistiren_kisi_id) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (belge_turu) DO NOTHING RETURNING belge_turu`, [tur, g.konu, g.metin, [...g.cc], kisiId])
    : await db.sorgu(
      `UPDATE bildirim_belge_sablonu SET konu = $2, metin = $3, cc = $4, degistiren_kisi_id = $5, degistirildi = now(), surum = surum + 1
        WHERE belge_turu = $1 AND surum = $6 RETURNING belge_turu`, [tur, g.konu, g.metin, [...g.cc], kisiId, surum]);
  return r.length > 0;
}
