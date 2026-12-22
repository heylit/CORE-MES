import type { Db } from '#cekirdek/db.ts';

export interface OzelRolSatiri {
  id: number;
  kod: string;
  ad: string;
  yerlesik: boolean;
  yonetici: boolean;
  acilis_sayfasi: string | null;
  surum: number;
}

export function rolSatiriBul(db: Db, rolId: number): Promise<OzelRolSatiri | null> {
  return db.tek<OzelRolSatiri>('SELECT id, kod, ad, yerlesik, yonetici, acilis_sayfasi, surum FROM rol WHERE id = $1', [rolId]);
}

// Tekil dizin yalnız yerleşik olmayan rolleri kapsar; yerleşik rolün adıyla çakışmayı bu okuma bulur (çağıran rol kilidini tutar).
export async function rolAdiVarMi(db: Db, ad: string, haricId: number | null): Promise<boolean> {
  const r = await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM rol WHERE public.arama_sade(btrim(ad)) = public.arama_sade(btrim($1)) AND ($2::int IS NULL OR id <> $2)) AS var', [ad, haricId]);
  return r?.var === true;
}

// yerlesik ve yonetici sabittir: hiçbir girdi bayraklı ya da yerleşik rol açamaz. Kimlik önce alınır, kod onu taşır.
// Görünüm kodu kaynağın kullandığı yerleşik koddur: kopyanın kopyası da aynı menüyü alır, boş açılmış rolün kopyası tam görünümde kalır.
export async function rolYaz(db: Db, girdi: { ad: string; kodKoku: string; acilisSayfasi: string | null; baslangicRolId: number | null }): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `WITH yeni AS (SELECT nextval(pg_get_serial_sequence('rol', 'id'))::int AS id)
     INSERT INTO rol (id, kod, ad, yerlesik, yonetici, acilis_sayfasi, baslangic_rol_id, gorunum_kodu) OVERRIDING SYSTEM VALUE
     SELECT y.id, $2::text || '_' || y.id, $1, false, false, $3, k.id, CASE WHEN k.yerlesik THEN k.kod ELSE k.gorunum_kodu END
       FROM yeni y LEFT JOIN rol k ON k.id = $4
     RETURNING id`,
    [girdi.ad, girdi.kodKoku, girdi.acilisSayfasi, girdi.baslangicRolId],
  );
  if (satir === null) throw new Error('Rol satırı yazılamadı.');
  return satir.id;
}

// Kayıttan kalkmış işlem kopyalanmaz: yetki vermez ama aynı adla yeniden gelen işlemi kendiliğinden verirdi.
export async function rolIslemleriniKopyala(db: Db, kaynakId: number, hedefId: number, kayitliIslemler: readonly string[]): Promise<number> {
  const satirlar = await db.sorgu<{ islem: string }>(
    'INSERT INTO rol_islemi (rol_id, islem) SELECT $2, islem FROM rol_islemi WHERE rol_id = $1 AND islem = ANY($3::text[]) RETURNING islem',
    [kaynakId, hedefId, kayitliIslemler]);
  return satirlar.length;
}

export async function rolGuncelle(db: Db, rolId: number, surum: number, ad: string, acilisSayfasi: string | null): Promise<true | null> {
  const satir = await db.tek(
    'UPDATE rol SET ad = $3, acilis_sayfasi = $4, surum = surum + 1 WHERE id = $1 AND surum = $2 AND NOT yerlesik AND NOT yonetici RETURNING id',
    [rolId, surum, ad, acilisSayfasi]);
  return satir === null ? null : true;
}

// Rolün işlem satırları rolle birlikte gider (CASCADE); rolü gösteren öteki satırlar silmeyi durdurur.
export async function rolSatiriniSil(db: Db, rolId: number): Promise<boolean> {
  return (await db.tek('DELETE FROM rol WHERE id = $1 AND NOT yerlesik AND NOT yonetici RETURNING id', [rolId])) !== null;
}
