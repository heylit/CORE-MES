import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ayarOku, gocKimligiOku, testAyari } from './ayar.ts';
import type { Ayar, GocAyari } from './ayar.ts';
import { veritabaniAc } from './db.ts';
import type { Db, Veritabani, VeritabaniSecenegi } from './db.ts';
import { gocleriUygula } from './goc.ts';
import { elleYazilaniIzle, payKaydiniAc, payKaydiniDenetle } from './test-pay.ts';

const GOC_KLASORU = fileURLToPath(new URL('../gocler/', import.meta.url));

// Bu yaştan genç şema başka bir koşunun (öteki worktree, paralel test dosyası) canlı şeması olabilir; silinmez.
// Sınır, bir test dosyasının sürebileceği en uzun süreden (CI işinin süre sınırı) büyüktür: küçük olursa yeni açılan dosya,
// süren uzun dosyanın tablolarını altından siler; iki taraf kilitlenir (40P01) ya da tablo yok (42P01) hatası alır.
export const ARTIK_SEMA_YASI_SN = 3600;

// Aynı anda açılan test dosyaları aynı artığı silmeye kalkmasın diye temizlik sıraya girer. Kapanıştaki silme de
// aynı sıraya girer: tam şemayı silen transaction yüzlerce kilit tutar; eşzamanlı dosyaların kapanışları üst üste
// binince sunucunun ortak kilit tablosu dolar ve silme 53200 (out of shared memory) ile düşer.
export const TEMIZLIK_KILIDI = 7402100002;

const ZAMANLI_AD = /_(\d{9,11})_[0-9a-f]{12}$/;

// Sunucunun kilit tablosu bütün bağlantılarca paylaşılır (yaklaşık max_locks_per_transaction x bağlantı sayısı; varsayılanda
// ~6400) ve transaction'ın aldığı her kilit bitene dek orada durur. Tam şemayı tek transaction'da silmek 400 tabloda ~10 bin
// kilit (tablo başına ~26: dizinler, toast, satır tipi, kısıtlar, diziler), sıfırlamak ~1900 kilit tutuyordu; eşzamanlı
// dosyalarla tablo doldu ve ilgisiz sorgular 53200 ile düştü. İş tablo kümelerine bölünür; transaction başına kilit tablo
// sayısıyla değil küme boyuyla büyür.
export const SILME_KUMESI = 10;
export const SIFIRLAMA_KUMESI = 50;

// Testin her transaction'ın kapanmadan önceki hâlini (örn. tuttuğu kilitler) ölçebilmesi için.
export type IslemSonu = (db: Db) => Promise<void>;

const tirnakla = (ad: string): string => `"${ad.replaceAll('"', '""')}"`;

function kumele<T>(dizi: T[], boy: number): T[][] {
  const kumeler: T[][] = [];
  for (let i = 0; i < dizi.length; i += boy) kumeler.push(dizi.slice(i, i + boy));
  return kumeler;
}

// Sıra beklemesi sorgu süre sınırına sayılmaz: bekleme, önde kaç dosyanın silme yaptığına bağlıdır ve eşzamanlılıkla büyür.
// Silmenin kendisi oturumun sınırıyla koşar; takılan silme yine yakalanır.
async function temizlikSirasinaGir(db: Db): Promise<void> {
  await db.sorgu('SET LOCAL statement_timeout = 0');
  await db.sorgu('SELECT pg_advisory_xact_lock($1)', [TEMIZLIK_KILIDI]);
  await db.sorgu('RESET statement_timeout');
}

// Şema önce tablo kümeleriyle, en son kalan nesneleriyle (işlevler, tipler) silinir; her küme kendi transaction'ında ve
// temizlik sırasında. Yarıda kesilen silme şemayı eksik bırakır; şema adı yerinde kaldığı için artık temizliği onu yine bulur.
export async function semayiSil(vt: Veritabani, sema: string, islemSonu?: IslemSonu): Promise<void> {
  for (let bitti = false; !bitti;) {
    bitti = await vt.tx(async (db) => {
      await temizlikSirasinaGir(db);
      // Önce başka tablonun başvurmadığı tablolar: çok başvurulan tablo (kişi gibi) erken silinirse CASCADE, başvuran
      // her tablonun kısıtını da siler ve o tabloları da kilitler; tek tablo binden çok kilit tutar. Döngüde sıra yoktur,
      // kalanlar ad sırasıyla gider. Bölüm ana tablosuyla silinir.
      const tablolar = (await db.sorgu<{ ad: string }>(
        `SELECT c.relname::text AS ad FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           LEFT JOIN (SELECT DISTINCT confrelid FROM pg_constraint
                       WHERE contype = 'f' AND confrelid <> conrelid AND connamespace = (SELECT oid FROM pg_namespace WHERE nspname = $1::text)) b
                  ON b.confrelid = c.oid
          WHERE n.nspname = $1::text AND c.relkind IN ('r', 'p') AND NOT c.relispartition
          ORDER BY b.confrelid IS NOT NULL, 1 LIMIT $2`,
        [sema, SILME_KUMESI],
      )).map((t) => `${tirnakla(sema)}.${tirnakla(t.ad)}`);
      if (tablolar.length > 0) await db.sorgu(`DROP TABLE IF EXISTS ${tablolar.join(', ')} CASCADE`);
      else await db.sorgu(`DROP SCHEMA IF EXISTS ${tirnakla(sema)} CASCADE`);
      await islemSonu?.(db);
      return tablolar.length === 0;
    });
  }
}

// Hakkı olmayan işi sunucu bu kodla reddeder; ileti dile göre değiştiği için koda bakılır.
export const izinYok = (hata: unknown): boolean => (hata as { code?: unknown } | null)?.code === '42501';

export interface TestVeritabani {
  // Uygulama kullanıcısı: uç ve servis testleri bununla koşar; şema değiştiremez.
  vt: Veritabani;
  // Göç kullanıcısı (tabloların sahibi): yalnız fikstür DDL'i ve sahiplik isteyen ölçümler için.
  sahip: Veritabani;
  // Test süreci iki kimliği de taşır: göç koşusuna olduğu gibi verilir.
  ayar: Ayar & GocAyari;
  sema: string;
  kaldir(): Promise<void>;
}

// Fikstür DDL'i ve sahiplik isteyen ölçümler sahibin kimliğiyle, uygulama havuzunun süre sınırlarıyla koşar.
// Göç bağlantısı bu işe uymaz: tek bağlantılıdır ve oturum adı göç koşusu sayılır.
function sahipHavuzuAc(ayar: GocAyari, secenek: VeritabaniSecenegi): Veritabani {
  return veritabaniAc({ pg: { ...ayar.pg, ...ayar.goc } }, secenek);
}

// PostgreSQL daha uzun adı hata vermeden keser: sondaki zaman ve rastgele bölüm düşer, iki dosya aynı ada yazar ya da temizlik
// süren koşunun veritabanını artık sayıp siler (57P01). Uzun ön ek bu yüzden açılışta durur.
const AD_SINIRI = 63;

// Oluşturulma zamanı ada gömülür: yarıda kesilen koşunun artığını canlı koşudan ayıran tek bilgi budur.
export function testSemaAdi(onek: string, simdiMs: number = Date.now()): string {
  const ad = `t_${onek}_${Math.floor(simdiMs / 1000)}_${randomBytes(6).toString('hex')}`;
  const fazla = Buffer.byteLength(ad) - AD_SINIRI;
  if (fazla > 0) throw new Error(`Test veritabanı ön eki ${String(fazla)} harf uzun: "${onek}" (en çok ${String(Buffer.byteLength(onek) - fazla)}).`);
  return ad;
}

function artikMi(ad: string, simdiSn: number): boolean {
  const zaman = ZAMANLI_AD.exec(ad)?.[1];
  // Adında zaman olmayan şemayı hiçbir canlı koşu üretmez; eski sayılır.
  return zaman === undefined || simdiSn - Number(zaman) > ARTIK_SEMA_YASI_SN;
}

// Kapanış kancası yarıda kesilen koşuda çalışmaz; artığı bir sonraki koşunun açılışı siler.
// Her artık ayrı silinir: birikmiş artıkların hepsi tek transaction'da silinirse sunucunun kilit tablosu dolar.
async function artiklariTemizle(vt: Veritabani): Promise<void> {
  const semalar = await vt.sorgu<{ ad: string }>("SELECT nspname::text AS ad FROM pg_namespace WHERE left(nspname, 2) = 't_' ORDER BY 1");
  const simdiSn = Math.floor(Date.now() / 1000);
  for (const { ad } of semalar) {
    if (!artikMi(ad, simdiSn)) continue;
    await semayiSil(vt, ad);
  }
}

// Yalnız test veritabanında, koşuya özel boş bir şema açar; açılışta önceki koşuların artıklarını temizler.
// Şemayı göç kullanıcısı açar ve siler; uygulama kullanıcısı ona veritabanının varsayılan yetkileriyle erişir.
export async function testSemasiAc(onek: string): Promise<TestVeritabani> {
  const ayar = { ...testAyari(ayarOku()), goc: gocKimligiOku() };
  const sema = testSemaAdi(onek);
  const sahip = sahipHavuzuAc(ayar, { sema });
  try {
    await artiklariTemizle(sahip);
    await sahip.sorgu(`CREATE SCHEMA ${sema}`);
  } catch (hata) {
    await sahip.kapat();
    throw hata;
  }
  const vt = veritabaniAc(ayar, { sema });
  return {
    vt,
    sahip,
    ayar,
    sema,
    async kaldir(): Promise<void> {
      try {
        await vt.kapat();
        await semayiSil(sahip, sema);
      } finally {
        await sahip.kapat();
      }
    },
  };
}

// Şablon kipi (4671): her dosya bütün göçleri kendi şemasına yeniden uygulamak yerine, göçleri bir kez uygulanmış
// şablon veritabanından CREATE DATABASE ... TEMPLATE ile kendi veritabanını alır (dosya başına ~10 sn yerine ~0,2 sn).
// Kurucu kimliği yalnız test kümesinde vardır (CREATEDB, pg_signal_backend); tanımlı değilse eski yol (şema + göç) kalır.
// Göç sırasının kendisi bu yoldan denenmez: boş veritabanına bütün göçler CI'da ve teslim denemesinde ayrı adımdır.
export const SABLON_SEMASI = 't_sablon';
const SABLON_KILIDI = 7402100003;
// Kurucunun işleri (şablonu kuran dosyayı kilitte beklemek, CREATE DATABASE) uygulama sorgu sınırına sığmaz: CI'da şablon
// kurulumu 15 sn'yi aşınca bekleyen dosyalar istemci süre sınırıyla düştü. Kilidi tutan bağlantı kurulum boyunca boşta durur.
const KURUCU_SURE_MS = 30 * 60 * 1000;
// Kopyaya ilk bağlantı da kurulumdur: CI'da sekiz dosya kopyasını aynı anda alınca makine 5 sn'den uzun durdu ve sekizinin de testi
// bağlantı sınırıyla düştü. Durgunluğu kurucu bekler; testin kendi havuzları sınırlarını korur.
const KURUCU_BAGLANTI_SURE_MS = 60_000;

interface Kurucu { kullanici: string; parola: string }
const kurucuHavuzu = (pg: Ayar['pg'], k: Kurucu, veritabani: string): Veritabani =>
  veritabaniAc({ pg: { ...pg, ...k, veritabani, baglantiSureMs: KURUCU_BAGLANTI_SURE_MS, sorguSureMs: KURUCU_SURE_MS, okumaSureMs: KURUCU_SURE_MS, bosTxSureMs: KURUCU_SURE_MS } });
export function kurucuOku(env: NodeJS.ProcessEnv = process.env): Kurucu | null {
  const kullanici = env['TMIV2_TEST_SABLON_KULLANICI']?.trim();
  const parola = env['TMIV2_TEST_SABLON_PAROLA'] ?? '';
  return kullanici ? { kullanici, parola } : null;
}

// Şablonun adı göç klasörünün içeriğinden türer: göç eklenince ya da değişince yeni şablon kurulur, eskisi kullanılmaz.
export function sablonAdi(klasor: string = GOC_KLASORU): string {
  const h = createHash('sha256');
  for (const ad of readdirSync(klasor).filter((a) => a.endsWith('.sql')).sort()) h.update(ad).update('\0').update(readFileSync(join(klasor, ad))).update('\0');
  return `tmiv2_sablon_${h.digest('hex').slice(0, 12)}`;
}

async function sablonuHazirla(ayar: Ayar & GocAyari, kurucu: Kurucu, ad: string): Promise<void> {
  const hazirMi = async (db: Pick<Veritabani, 'tek'>): Promise<boolean> =>
    (await db.tek<{ hazir: boolean }>('SELECT datistemplate AS hazir FROM pg_database WHERE datname = $1', [ad]))?.hazir === true;
  const pgKurucu = (veritabani: string): Veritabani => kurucuHavuzu(ayar.pg, kurucu, veritabani);
  const kilit = pgKurucu('postgres');
  try {
    if (await hazirMi(kilit)) return;
    // Aynı anda açılan dosyalardan yalnız biri kurar; ötekiler oturum kilidini bekler, sonra hazır şablonu bulur.
    // CREATE DATABASE transaction içinde koşamaz: kilit oturum düzeyindedir ve tek bağlantılı havuzda tutulur.
    await kilit.tx(async (db) => {
      await db.sorgu('SET LOCAL statement_timeout = 0');
      await db.sorgu('SELECT pg_advisory_xact_lock($1)', [SABLON_KILIDI]);
      if (await hazirMi(db)) return;
      const yarim = `${ad}_yarim`;
      const ayri = pgKurucu('postgres');
      try {
        await ayri.sorgu(`DROP DATABASE IF EXISTS ${yarim} WITH (FORCE)`);
        await ayri.sorgu(`CREATE DATABASE ${yarim} TEMPLATE template0`);
      } finally { await ayri.kapat(); }
      // kurulum.sql'in veritabanına özel kısmı: veritabanının sahibi (kurucu) hakları verir, göç kullanıcısı kendi varsayılan
      // yetkilerini yazar. public şemasının sahibi değişmez (kurucu göç kullanıcısının üyesi değildir); göç CREATE hakkıyla kurar.
      const sahibi = pgKurucu(yarim);
      try {
        for (const komut of [
          `REVOKE ALL ON DATABASE ${yarim} FROM PUBLIC`,
          `GRANT CONNECT ON DATABASE ${yarim} TO ${ayar.pg.kullanici}`,
          `GRANT CONNECT, CREATE ON DATABASE ${yarim} TO ${ayar.goc.kullanici}`,
          'REVOKE ALL ON SCHEMA public FROM PUBLIC',
          `GRANT USAGE, CREATE ON SCHEMA public TO ${ayar.goc.kullanici}`,
          `GRANT USAGE ON SCHEMA public TO ${ayar.pg.kullanici}`,
        ]) await sahibi.sorgu(komut);
      } finally { await sahibi.kapat(); }
      const sahip = sahipHavuzuAc({ ...ayar, pg: { ...ayar.pg, veritabani: yarim } }, {});
      try {
        for (const komut of [
          `ALTER DEFAULT PRIVILEGES GRANT USAGE ON SCHEMAS TO ${ayar.pg.kullanici}`,
          `ALTER DEFAULT PRIVILEGES GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${ayar.pg.kullanici}`,
          `ALTER DEFAULT PRIVILEGES GRANT USAGE, SELECT ON SEQUENCES TO ${ayar.pg.kullanici}`,
          'ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC',
          `ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO ${ayar.pg.kullanici}`,
          `CREATE SCHEMA ${SABLON_SEMASI}`,
        ]) await sahip.sorgu(komut);
      } finally { await sahip.kapat(); }
      await gocleriUygula({ ...ayar, pg: { ...ayar.pg, veritabani: yarim } }, GOC_KLASORU, { sema: SABLON_SEMASI });
      const son = pgKurucu('postgres');
      try {
        await son.sorgu(`ALTER DATABASE ${yarim} RENAME TO ${ad}`);
        await son.sorgu(`ALTER DATABASE ${ad} WITH IS_TEMPLATE true`);
      } finally { await son.kapat(); }
    });
  } finally {
    await kilit.kapat();
  }
}

async function artikVeritabanlariniSil(kurucu: Veritabani): Promise<void> {
  const simdiSn = Math.floor(Date.now() / 1000);
  const vtler = await kurucu.sorgu<{ ad: string }>("SELECT datname::text AS ad FROM pg_database WHERE left(datname, 2) = 't_'");
  for (const { ad } of vtler) if (artikMi(ad, simdiSn)) await kurucu.sorgu(`DROP DATABASE IF EXISTS ${tirnakla(ad)} WITH (FORCE)`).catch(() => undefined);
}

async function sablondanKur(onek: string, k: Kurucu): Promise<TestVeritabani> {
  const temel = { ...testAyari(ayarOku()), goc: gocKimligiOku() };
  const kurucu = kurucuHavuzu(temel.pg, k, 'postgres');
  const vtAdi = testSemaAdi(onek);
  try {
    const sablon = sablonAdi();
    await sablonuHazirla(temel, k, sablon);
    await artikVeritabanlariniSil(kurucu);
    // WAL_LOG (varsayılan): FILE_COPY her kopyada iki zorunlu checkpoint açar; CI'da yüzlerce checkpoint eşzamanlı büyük veri
    // testlerini sorgu sınırına itti (tezgah-baglantisi 100.000 satır). WAL_LOG kopyası ~0,1 sn daha yavaştır.
    await kurucu.sorgu(`CREATE DATABASE ${vtAdi} TEMPLATE ${sablon} STRATEGY WAL_LOG`);
    // Veritabanı düzeyindeki haklar şablondan kopyalanmaz (pg_database ortak katalogdadır): klona yeniden verilir.
    // Göç kullanıcısının CREATE hakkı şema adı değiştiren testler (ALTER SCHEMA ... RENAME) için gereklidir.
    await kurucu.sorgu(`REVOKE ALL ON DATABASE ${vtAdi} FROM PUBLIC`);
    await kurucu.sorgu(`GRANT CONNECT ON DATABASE ${vtAdi} TO ${temel.pg.kullanici}`);
    await kurucu.sorgu(`GRANT CONNECT, CREATE ON DATABASE ${vtAdi} TO ${temel.goc.kullanici}`);
    // Test tabloları birkaç satırdır: PostgreSQL saklanan planı pahalı bulup sık koşan özyineli sorguları her çağrıda yeniden planlar ve
    // veritabanı süresinin çoğu buna gider. Yalnız test kopyasında plan bir kez kurulur. Dönen satırlar değişmez; değere özel planın
    // planlama sırasında verdiği hata (girilmeyen CASE dalında sıfıra bölme) burada görülmez; ekran ve gece koşuları doğal planla koşar,
    // sunucu testleri haftada bir gece TMIV2_TEST_DOGAL_PLAN=1 ile (test-gecesi.yml).
    if (process.env['TMIV2_TEST_DOGAL_PLAN'] !== '1') await kurucu.sorgu(`ALTER DATABASE ${vtAdi} SET plan_cache_mode = force_generic_plan`);
  } finally {
    await kurucu.kapat();
  }
  const ilk = kurucuHavuzu(temel.pg, k, vtAdi);
  try { await ilk.sorgu('SELECT 1'); } finally { await ilk.kapat(); }
  const ayar = { ...temel, pg: { ...temel.pg, veritabani: vtAdi } };
  const sahip = sahipHavuzuAc(ayar, { sema: SABLON_SEMASI });
  const vt = veritabaniAc(ayar, { sema: SABLON_SEMASI, planSakla: true });
  return {
    vt,
    sahip,
    ayar,
    sema: SABLON_SEMASI,
    async kaldir(): Promise<void> {
      try {
        await vt.kapat();
      } finally {
        await sahip.kapat();
        const silici = kurucuHavuzu(temel.pg, k, 'postgres');
        try { await silici.sorgu(`DROP DATABASE IF EXISTS ${vtAdi} WITH (FORCE)`); } finally { await silici.kapat(); }
      }
    },
  };
}

// Her test dosyası kendi şemasında, bütün göçler uygulanmış boş bir veritabanıyla çalışır. elleStok: stok tablolarını elle yazan dosya, parça sahibi kaydı
// açılmaz ve denetlenmez.
export async function testVeritabaniKur(onek: string, secenek: { elleStok?: true } = {}): Promise<TestVeritabani> {
  const kurucu = kurucuOku();
  const ortam = kurucu ? await sablondanKur(onek, kurucu) : await testSemasiAc(onek);
  if (!kurucu) await gocleriUygula(ortam.ayar, GOC_KLASORU, { sema: ortam.sema });
  if (secenek.elleStok === true) return ortam;
  await elleYazilaniIzle(ortam.sahip);
  await payKaydiniAc(ortam.vt);
  return {
    ...ortam,
    async kaldir(): Promise<void> {
      try { await payKaydiniDenetle(ortam.sahip); } finally { await ortam.kaldir(); }
    },
  };
}

interface Tohum {
  tablolar: string[];
  tetikli: string[];
  satirlar: { tablo: string; sutunlar: string; json: string }[];
  diziler: { ad: string; deger: string | null; baslangic: string }[];
}

// Göçlerin bıraktığı durum (tohum satırları ve dizi değerleri) bir kez okunur; her test başında şema ona döner.
// Bütün göçleri yeniden uygulamaktan çok daha ucuzdur; her test yine boş, göç sonrası veritabanıyla başlar.
// Sahip yapar: tetikler (yalnız ekleme kuralı dahil) kapalıyken silinir ve yazılır, yabancı anahtar denetimi açık kalır.
// Kümeler sırayla ayrı transaction'lardadır: çocuk tablolar ebeveynden önceki kümelerde boşalır, ebeveynler önceki kümelerde
// dolar; her küme tetiklerini kendi transaction'ında kapatıp açar, kapalı tetik hiçbir bağlantıya görünmez.
export async function sifirlamaHazirla(
  ortam: Pick<TestVeritabani, 'sahip'>,
  islemSonu?: IslemSonu,
): Promise<() => Promise<void>> {
  const { sahip } = ortam;
  const tablolar = (await sahip.sorgu<{ ad: string }>(
    `SELECT c.relname::text AS ad FROM pg_class c
      WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition
        AND c.relname <> 'goc_kaydi' ORDER BY 1`,
  )).map((t) => t.ad);
  const tetikli = (await sahip.sorgu<{ ad: string }>(
    `SELECT DISTINCT c.relname::text AS ad FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE NOT t.tgisinternal AND NOT c.relispartition AND c.relnamespace = current_schema()::regnamespace ORDER BY 1`,
  )).map((t) => t.ad);
  // Bölüm ayrı tablo sayılmaz: satırları ana tablodan okunur ve yazılır, ana tablodaki tetik kapatma bölümlerine iner.
  // Ebeveyn önce: tohum satırları yabancı anahtar sırasıyla geri yazılır.
  const baglar = await sahip.sorgu<{ cocuk: string; ebeveyn: string }>(
    `SELECT conrelid::regclass::text AS cocuk, confrelid::regclass::text AS ebeveyn FROM pg_constraint
      WHERE contype = 'f' AND connamespace = current_schema()::regnamespace AND conrelid <> confrelid`,
  );
  const sirali: string[] = [];
  const ziyaret = new Set<string>();
  const gez = (tablo: string): void => {
    if (ziyaret.has(tablo)) return;
    ziyaret.add(tablo);
    for (const b of baglar) if (b.cocuk === tablo) gez(b.ebeveyn);
    sirali.push(tablo);
  };
  for (const t of tablolar) gez(t);
  const silinecek = sirali.filter((t) => tablolar.includes(t));
  const satirlar: Tohum['satirlar'] = [];
  for (const tablo of silinecek) {
    const satir = await sahip.tek<{ json: string | null }>(`SELECT json_agg(t)::text AS json FROM ${tirnakla(tablo)} t`);
    if (!satir?.json) continue;
    // Üretilen sütun yazılamaz; değeri geri yazılan sütunlardan yeniden hesaplanır.
    const sutunlar = (await sahip.sorgu<{ ad: string }>(
      `SELECT attname::text AS ad FROM pg_attribute WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = '' ORDER BY attnum`,
      [tirnakla(tablo)],
    )).map((s) => tirnakla(s.ad)).join(', ');
    satirlar.push({ tablo, sutunlar, json: satir.json });
  }
  const diziler = await sahip.sorgu<Tohum['diziler'][number]>(
    `SELECT format('%I', sequencename) AS ad, last_value::text AS deger, start_value::text AS baslangic
       FROM pg_sequences WHERE schemaname = current_schema()`,
  );
  const kume = (tablolar: string[], is: (db: Db) => Promise<void>): Promise<void> =>
    sahip.tx(async (db) => {
      const kapanacak = tablolar.filter((t) => tetikli.includes(t));
      for (const t of kapanacak) await db.sorgu(`ALTER TABLE ${tirnakla(t)} DISABLE TRIGGER USER`);
      await is(db);
      for (const t of kapanacak) await db.sorgu(`ALTER TABLE ${tirnakla(t)} ENABLE TRIGGER USER`);
      await islemSonu?.(db);
    });
  return async () => {
    // Fark bir önceki testindir; şema yine de sıfırlanır, yoksa sonrakiler de düşerdi.
    const payHatasi = await payKaydiniDenetle(sahip).then(() => null, (hata: unknown) => ({ hata }));
    // Küçük tablolarda DELETE, TRUNCATE'ten ucuzdur (TRUNCATE her tablo ve dizin için yeni dosya açar). Çocuk önce silinir.
    for (const k of kumele([...silinecek].reverse(), SIFIRLAMA_KUMESI)) {
      await kume(k, async (db) => {
        for (const tablo of k) await db.sorgu(`DELETE FROM ${tirnakla(tablo)}`);
      });
    }
    for (const k of kumele(satirlar, SIFIRLAMA_KUMESI)) {
      await kume(k.map((s) => s.tablo), async (db) => {
        for (const { tablo, sutunlar, json } of k) {
          await db.sorgu(
            `INSERT INTO ${tirnakla(tablo)} (${sutunlar}) OVERRIDING SYSTEM VALUE
               SELECT ${sutunlar} FROM json_populate_recordset(null::${tirnakla(tablo)}, $1::json)`,
            [json],
          );
        }
      });
    }
    for (const k of kumele(diziler, SIFIRLAMA_KUMESI)) {
      await kume([], async (db) => {
        for (const d of k) await db.sorgu('SELECT setval($1::regclass, $2::bigint, $3)', [d.ad, d.deger ?? d.baslangic, d.deger !== null]);
      });
    }
    if (payHatasi !== null) throw payHatasi.hata;
  };
}
