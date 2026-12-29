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

// Oturumun son görülmesi dakikada bir yazılır (GORULME_ARALIGI_SN); o dakika sorgu sayan testin ölçtüğü isteğe düşerse sayı bir artar.
// Ölçülen istekten hemen önce çağrılır.
export async function oturumlariTazele(db: Pick<Db, 'sorgu'>): Promise<void> {
  await db.sorgu('UPDATE oturum SET son_gorulme = now()');
}

// Verilen bağlantının kilidini (doğrudan ya da öndeki bekleyen üzerinden) bekleyen bağlantı sayısı `adet` olana kadar bekler. Kümedeki bütün
// bekleyenler sayılmaz: aynı anda koşan öteki testlerin beklemesi kilidi erken bıraktırır ve yarış hiç kurulmazdı.
export async function kilitteBekleyenler(db: Pick<Db, 'tek'>, pid: number, adet: number): Promise<void> {
  for (let i = 0; i < 800; i += 1) {
    const s = await db.tek<{ n: number }>(
      `WITH RECURSIVE bekleyen AS (SELECT DISTINCT pid, pg_blocking_pids(pid) AS engel FROM pg_locks WHERE NOT granted),
         zincir AS (SELECT pid FROM bekleyen WHERE $1 = ANY(engel) UNION SELECT b.pid FROM bekleyen b JOIN zincir z ON z.pid = ANY(b.engel))
       SELECT count(*)::int AS n FROM zincir`, [pid]);
    if (s!.n >= adet) return;
    await new Promise((r) => { setTimeout(r, 25); });
  }
  throw new Error(`${String(adet)} iş kilitte buluşmadı`);
}

// Görevi kapatan kararı onay geçmişi okur (4455): [sonuç, karar veren, vekâleti veren]. Kaynağın son kapanan görevinin bütün alıcılarında
// aynı olmalıdır; alıcılar ayrışırsa hata verir. Yapıldıya geçmiş görev yoksa null.
export async function onayKarari(db: Pick<Db, 'sorgu'>, tur: string, kaynakKimlik: string | number): Promise<[string | null, number | null, number | null] | null> {
  const l = await db.sorgu<{ sonuc: string | null; kisi: number | null; vekaleten: number | null }>(
    `SELECT DISTINCT karar_sonucu AS sonuc, karar_veren_kisi_id AS kisi, karar_vekaleten_kisi_id AS vekaleten FROM bildirim_kaydi
      WHERE tekil_anahtar = $1 AND sinif = 'gorev' AND yapildi = (SELECT max(yapildi) FROM bildirim_kaydi WHERE tekil_anahtar = $1 AND sinif = 'gorev')`, [`${tur}:${String(kaynakKimlik)}`]);
  if (l.length > 1) throw new Error(`onayKarari: ${tur} alıcılarında karar ayrışıyor`);
  return l[0] ? [l[0].sonuc, l[0].kisi, l[0].vekaleten] : null;
}

// Testler: konusu uyarı olmayan kayıt, sunucunun sorduğu uyarıları (aynı fatura, kur sapması) ekrandaki "Yine de kaydet" gibi geçer.
export async function yineDeKaydet<C extends { durum: number; govde: unknown }>(gonder: (govde: Record<string, unknown>) => Promise<C>, govde: Record<string, unknown>): Promise<C> {
  const c = await gonder(govde);
  const uyarilar = (c.govde as { ayrinti?: { uyarilar?: { anahtar: string }[] } } | undefined)?.ayrinti?.uyarilar;
  return uyarilar === undefined ? c : gonder({ ...govde, onaylananUyarilar: uyarilar.map((u) => u.anahtar) });
}

// Kalitenin rework kararı planlama onayıyla uygulanır (5453). gonder, planlama yetkisi olan kişinin isteğidir; adım yeri boş bırakılır.
export async function reworkuOnayla<C>(db: Pick<Db, 'tek'>, hataliKaydiId: number, gonder: (yol: string, govde: Record<string, unknown>) => Promise<C>): Promise<C> {
  const o = await db.tek<{ id: number; surum: number; tip: number }>(
    `SELECT o.id, o.surum, i.operasyon_tipi_id AS tip FROM uretim_emirleri_rework_onerisi o JOIN uretim_emirleri_hatali_kaydi h ON h.id = o.hatali_kaydi_id
       JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id WHERE o.hatali_kaydi_id = $1 AND o.durum = 'bekliyor'`, [hataliKaydiId]);
  if (o === null) throw new Error(`reworkuOnayla: ${String(hataliKaydiId)} için onay bekleyen öneri yok`);
  return gonder(`/rework-onerileri/${String(o.id)}/onayla`, {
    surum: o.surum, adim: { ad: 'ORN rework', operasyonTipiId: o.tip, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null },
  });
}
