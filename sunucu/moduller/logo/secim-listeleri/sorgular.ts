import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { Doviz, Kur, MasrafMerkezi, OdemePlani, Proje, SecimListesi } from './kurallar.ts';

export function okumaDurumu(db: Db, liste: SecimListesi): Promise<{ sonOkumaAn: Date } | null> {
  return db.tek<{ sonOkumaAn: Date }>('SELECT son_okuma AS "sonOkumaAn" FROM logo_secim_listesi_okuma WHERE liste = $1', [liste]);
}

export function okumaOzeti(db: Db): Promise<{ liste: SecimListesi; sonOkuma: string; sayi: number }[]> {
  return db.sorgu(`SELECT liste, ${zamanMetni('son_okuma')} AS "sonOkuma", sayi FROM logo_secim_listesi_okuma ORDER BY liste`);
}

async function okumaYaz(db: Db, liste: SecimListesi, sayi: number, zaman: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO logo_secim_listesi_okuma (liste, son_okuma, sayi) VALUES ($1, $2, $3)
     ON CONFLICT (liste) DO UPDATE SET son_okuma = EXCLUDED.son_okuma, sayi = EXCLUDED.sayi`,
    [liste, zaman, sayi],
  );
}

// Ayna listenin kendisidir: listede olmayan kayıt silinir. Boş cevap (okuma kazası olabilir) aynayı boşaltmaz.
export async function odemePlanlariniYaz(db: Db, planlar: readonly OdemePlani[], zaman: Date): Promise<void> {
  if (planlar.length > 0) {
    const refler = planlar.map((p) => p.ref);
    await db.sorgu(
      `INSERT INTO logo_odeme_plani (logical_ref, kod, ad, aktif, is_gunu, son_okuma)
       SELECT r, k, a, ak, ig, $6 FROM unnest($1::bigint[], $2::text[], $3::text[], $4::boolean[], $5::int[]) AS t(r, k, a, ak, ig)
       ON CONFLICT (logical_ref) DO UPDATE SET kod = EXCLUDED.kod, ad = EXCLUDED.ad, aktif = EXCLUDED.aktif, is_gunu = EXCLUDED.is_gunu, son_okuma = EXCLUDED.son_okuma`,
      [refler, planlar.map((p) => p.kod), planlar.map((p) => p.ad), planlar.map((p) => p.aktif), planlar.map((p) => p.isGunu), zaman],
    );
    await db.sorgu('DELETE FROM logo_odeme_plani WHERE NOT (logical_ref = ANY($1::bigint[]))', [refler]);
    await db.sorgu('DELETE FROM logo_odeme_plani_satiri WHERE plan_ref = ANY($1::bigint[])', [refler]);
    const s = planlar.flatMap((p) => p.satirlar.map((x) => ({ ...x, plan: p.ref })));
    if (s.length > 0) {
      await db.sorgu(
        `INSERT INTO logo_odeme_plani_satiri (plan_ref, sira, gun_sonra, gun, ay, yil, odeme_turu, tarih_turu, kesin_tarih)
         SELECT * FROM unnest($1::bigint[], $2::int[], $3::int[], $4::int[], $5::int[], $6::int[], $7::int[], $8::int[], $9::date[])`,
        [s.map((x) => x.plan), s.map((x) => x.sira), s.map((x) => x.gunSonra), s.map((x) => x.gun), s.map((x) => x.ay), s.map((x) => x.yil),
          s.map((x) => x.odemeTuru), s.map((x) => x.tarihTuru), s.map((x) => x.kesinTarih)],
      );
    }
  }
  await okumaYaz(db, 'odeme-plani', planlar.length, zaman);
}

export async function masrafMerkezleriniYaz(db: Db, liste: readonly MasrafMerkezi[], zaman: Date): Promise<void> {
  if (liste.length > 0) {
    const refler = liste.map((m) => m.ref);
    await db.sorgu(
      `INSERT INTO logo_masraf_merkezi (logical_ref, kod, ad, ozel_kod, aktif, son_okuma)
       SELECT r, k, a, o, ak, $6 FROM unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::boolean[]) AS t(r, k, a, o, ak)
       ON CONFLICT (logical_ref) DO UPDATE SET kod = EXCLUDED.kod, ad = EXCLUDED.ad, ozel_kod = EXCLUDED.ozel_kod, aktif = EXCLUDED.aktif, son_okuma = EXCLUDED.son_okuma`,
      [refler, liste.map((m) => m.kod), liste.map((m) => m.ad), liste.map((m) => m.ozelKod), liste.map((m) => m.aktif), zaman],
    );
    await db.sorgu('DELETE FROM logo_masraf_merkezi WHERE NOT (logical_ref = ANY($1::bigint[]))', [refler]);
  }
  await okumaYaz(db, 'masraf-merkezi', liste.length, zaman);
}

export async function dovizleriYaz(db: Db, liste: readonly Doviz[], zaman: Date): Promise<void> {
  if (liste.length > 0) {
    const turler = liste.map((d) => d.tur);
    await db.sorgu(
      `INSERT INTO logo_doviz (tur, kod, ad, simge, kullanimda, son_okuma)
       SELECT t, k, a, s, ku, $6 FROM unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::boolean[]) AS x(t, k, a, s, ku)
       ON CONFLICT (tur) DO UPDATE SET kod = EXCLUDED.kod, ad = EXCLUDED.ad, simge = EXCLUDED.simge, kullanimda = EXCLUDED.kullanimda, son_okuma = EXCLUDED.son_okuma`,
      [turler, liste.map((d) => d.kod), liste.map((d) => d.ad), liste.map((d) => d.simge), liste.map((d) => d.kullanimda), zaman],
    );
    await db.sorgu('DELETE FROM logo_doviz WHERE NOT (tur = ANY($1::int[]))', [turler]);
  }
  await okumaYaz(db, 'doviz', liste.length, zaman);
}

// Kur geçmişi silinmez: okunan gün eklenir ya da (Logo'da düzeltildiyse) güncellenir.
export async function kurlariYaz(db: Db, liste: readonly Kur[], zaman: Date): Promise<void> {
  if (liste.length > 0) {
    await db.sorgu(
      `INSERT INTO logo_kur (doviz_turu, tarih, kur1, kur2, kur3, kur4, son_okuma)
       SELECT d, t, k1, k2, k3, k4, $7 FROM unnest($1::int[], $2::date[], $3::numeric[], $4::numeric[], $5::numeric[], $6::numeric[]) AS x(d, t, k1, k2, k3, k4)
       ON CONFLICT (doviz_turu, tarih) DO UPDATE SET kur1 = EXCLUDED.kur1, kur2 = EXCLUDED.kur2, kur3 = EXCLUDED.kur3, kur4 = EXCLUDED.kur4, son_okuma = EXCLUDED.son_okuma`,
      [liste.map((k) => k.dovizTuru), liste.map((k) => k.tarih), ...[0, 1, 2, 3].map((i) => liste.map((k) => k.kurlar[i])), zaman],
    );
  }
  await okumaYaz(db, 'kur', liste.length, zaman);
}

// Proje listesi sayfa sayfa okunur; son sayfadan sonra bu turda görülmeyen proje silinir.
export async function projeleriYaz(db: Db, liste: readonly Proje[], zaman: Date): Promise<void> {
  if (liste.length === 0) return;
  await db.sorgu(
    `INSERT INTO logo_proje (logical_ref, kod, ad, aktif, logo_degisme, son_okuma)
     SELECT r, k, a, ak, d, $6 FROM unnest($1::bigint[], $2::text[], $3::text[], $4::boolean[], $5::timestamptz[]) AS t(r, k, a, ak, d)
     ON CONFLICT (logical_ref) DO UPDATE SET kod = EXCLUDED.kod, ad = EXCLUDED.ad, aktif = EXCLUDED.aktif, logo_degisme = EXCLUDED.logo_degisme, son_okuma = EXCLUDED.son_okuma`,
    [liste.map((p) => p.ref), liste.map((p) => p.kod), liste.map((p) => p.ad), liste.map((p) => p.aktif), liste.map((p) => p.logoDegisme), zaman],
  );
}

export async function projeOkumasiniBitir(db: Db, turBasi: Date, sayi: number, zaman: Date): Promise<void> {
  if (sayi > 0) await db.sorgu('DELETE FROM logo_proje WHERE son_okuma < $1', [turBasi]);
  await okumaYaz(db, 'proje', sayi, zaman);
}

// 4611: Projeler > Logo'da eksik: aynadaki bütün projeler (kullanımda olmayan dahil).
export function logoProjeleri(db: Db): Promise<{ logoKayitNo: number; kod: string; ad: string | null; aktif: boolean; logoDegisme: string | null }[]> {
  return db.sorgu(
    `SELECT logical_ref::int AS "logoKayitNo", kod, ad, aktif, ${zamanMetni('logo_degisme')} AS "logoDegisme" FROM logo_proje ORDER BY kod, logical_ref`,
  );
}

// Formlardaki seçim listeleri: yalnız kullanımda olanlar, koda göre.
export function kullanimdakiOdemePlanlari(db: Db): Promise<{ kod: string; ad: string | null }[]> {
  return db.sorgu('SELECT DISTINCT ON (kod) kod, ad FROM logo_odeme_plani WHERE aktif ORDER BY kod, logical_ref');
}
export function kullanimdakiMasrafMerkezleri(db: Db): Promise<{ kod: string; ad: string | null }[]> {
  return db.sorgu('SELECT DISTINCT ON (kod) kod, ad FROM logo_masraf_merkezi WHERE aktif ORDER BY kod, logical_ref');
}
export function kullanimdakiProjeler(db: Db): Promise<{ kod: string; ad: string | null }[]> {
  return db.sorgu('SELECT DISTINCT ON (kod) kod, ad FROM logo_proje WHERE aktif ORDER BY kod, logical_ref');
}
export function kullanimdakiDovizler(db: Db): Promise<{ tur: number; kod: string; ad: string | null }[]> {
  return db.sorgu('SELECT tur, kod, ad FROM logo_doviz WHERE kullanimda ORDER BY tur');
}

// Tarihe kadarki son kur, döviz başına; kur sütunları anlamsız (ölçülmedi), olduğu gibi.
export function sonKurlar(db: Db, tarih: string): Promise<{ dovizTuru: number; kod: string | null; tarih: string; kur1: string | null; kur2: string | null; kur3: string | null; kur4: string | null }[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (k.doviz_turu) k.doviz_turu AS "dovizTuru", d.kod, k.tarih::text AS tarih, k.kur1::text AS kur1, k.kur2::text AS kur2, k.kur3::text AS kur3, k.kur4::text AS kur4
     FROM logo_kur k LEFT JOIN logo_doviz d ON d.tur = k.doviz_turu WHERE k.tarih <= $1::date ORDER BY k.doviz_turu, k.tarih DESC`,
    [tarih],
  );
}
