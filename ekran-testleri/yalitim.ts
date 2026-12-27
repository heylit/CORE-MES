import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Yalıtım (5278): her ekran testi örnek verinin temiz kopyasında başlar. Her işçinin kendi sunucusu ve veritabanı vardır; önceki test
// kayıt yazdıysa veritabanı şablondan yeniden kopyalanır. Bir testin kaydı başka testte görünmez, test başkasının kaydına dayanamaz.
// Değişken yoksa bütün testler tek sunucuyu ve tek veritabanını paylaşır (playwright.config.ts webServer).
export const YALITIM = process.env['TMIV2_EKRAN_YALITIM'] === '1';

export interface Yer { veritabani: string; port: number; arayuzPortu: number }
// İşçiler aynı anda koşar: veritabanı ve kapılar sıradan türer, hiçbiri 4100/4101 ile çakışmaz.
export function isciYeri(sira: number): Yer {
  return { veritabani: `tmiv2_ekran_${String(sira)}`, port: 5100 + sira * 10, arayuzPortu: 5101 + sira * 10 };
}

// Kopya koşu boyunca silinip yeniden açılır: yalnız atılacak test ortamında ve yalnız kendi adıyla.
export function silinebilirMi(ortam: string | undefined, veritabani: string): boolean {
  return ortam === 'test' && /^tmiv2_ekran_\d+$/.test(veritabani);
}

const YER = isciYeri(Number(process.env['TEST_PARALLEL_INDEX'] ?? '0'));
export const ADRES = `http://127.0.0.1:${String(YALITIM ? YER.arayuzPortu : 4101)}`;
// Testlerin kullandığı yardımcılar arayüz kapısını bu değişkenden okur (benzetim/tiklama/istemci.ts).
if (YALITIM) process.env['TMIV2_ARAYUZ_PORT'] = String(YER.arayuzPortu);

const SABLON = process.env['TMIV2_PG_DATABASE'] ?? 'tmiv2';
const KOK = fileURLToPath(new URL('../', import.meta.url));
const ACILIS_SURESI_MS = 60_000;
const KAPANIS_SURESI_MS = 3_000;
// Her sunucu istek havuzu (10) ve iş havuzuyla (49, zamanlayici.ts isHavuzuBoyutu) 59 bağlantıya çıkabilir; dördü varsayılan 100'e sığmaz.
const EN_AZ_BAGLANTI = 250;

async function baglan(veritabani: string, kullanici: 'TMIV2_TEST_SABLON_KULLANICI' | 'TMIV2_PG_GOC_USER', parola: string): Promise<pg.Client> {
  const c = new pg.Client({
    host: process.env['TMIV2_PG_HOST'], port: Number(process.env['TMIV2_PG_PORT']), database: veritabani,
    user: process.env[kullanici], password: process.env[parola],
  });
  await c.connect();
  return c;
}
// Kurucu yalnız atılacak test sunucusunda vardır (sunucu/cekirdek/test-vt.ts ile aynı rol): veritabanı açar ve atar.
const kurucuBaglan = (): Promise<pg.Client> => baglan('postgres', 'TMIV2_TEST_SABLON_KULLANICI', 'TMIV2_TEST_SABLON_PAROLA');
const sahipBaglan = (veritabani: string): Promise<pg.Client> => baglan(veritabani, 'TMIV2_PG_GOC_USER', 'TMIV2_PG_GOC_PASSWORD');

const cevapVeriyorMu = (): Promise<boolean> => fetch(`${ADRES}/api/oturum`, { signal: AbortSignal.timeout(5_000) }).then(() => true, () => false);
const kapiDoluMu = (): Promise<boolean> => new Promise((coz) => {
  const c = connect(YER.arayuzPortu, '127.0.0.1');
  c.once('connect', () => { c.destroy(); coz(true); }).once('error', () => { coz(false); });
});
// Kapıda başka sunucu varsa testler onun verisinde koşardı. Denetim kopyadan önce yapılır: o sunucu aynı adlı kopyayı kullanıyor olabilir.
export async function kapiyiDenetle(): Promise<void> {
  if (await kapiDoluMu()) throw new Error(`Ekran testi kapısı dolu: ${ADRES} başka bir sunucuya ait. Onu kapatıp yeniden koşun.`);
}

interface Sunucu { surec: ChildProcess; sonSatirlar: () => string }

async function sunucuAc(veritabani: string, sureMs = ACILIS_SURESI_MS): Promise<Sunucu> {
  const ortam: NodeJS.ProcessEnv = { ...process.env, TMIV2_PG_DATABASE: veritabani, TMIV2_PORT: String(YER.port), TMIV2_ARAYUZ_PORT: String(YER.arayuzPortu) };
  for (const ad of ['TMIV2_TEST_SABLON_KULLANICI', 'TMIV2_TEST_SABLON_PAROLA', 'TMIV2_PG_GOC_USER', 'TMIV2_PG_GOC_PASSWORD']) delete ortam[ad];
  const surec = spawn(process.execPath, ['--import', './araclar/ortam-yukle.ts', 'sunucu/ana.ts', '--arayuz'], { cwd: KOK, env: ortam, stdio: ['ignore', 'pipe', 'pipe'] });
  let son = '';
  for (const akis of [surec.stdout, surec.stderr]) akis.setEncoding('utf8').on('data', (p: string) => { son = `${son}${p}`.slice(-2_000); });
  const sunucu: Sunucu = { surec, sonSatirlar: () => son.trim() };
  for (const bitis = Date.now() + sureMs; Date.now() < bitis; await new Promise((r) => setTimeout(r, 50))) {
    if (surec.exitCode !== null) throw new Error(`Ekran testi sunucusu açılmadı (${veritabani}, çıkış ${String(surec.exitCode)}): ${sunucu.sonSatirlar()}`);
    if (await cevapVeriyorMu()) return sunucu;
  }
  await sunucuKapat(sunucu);
  throw new Error(`Ekran testi sunucusu ${String(sureMs / 1000)} sn'de açılmadı (${veritabani}): ${sunucu.sonSatirlar()}`);
}

async function sunucuKapat({ surec }: Sunucu): Promise<void> {
  if (surec.exitCode !== null || surec.signalCode !== null) return;
  const bitti = new Promise((r) => { surec.once('exit', r); });
  surec.kill('SIGTERM');
  const zorla = setTimeout(() => surec.kill('SIGKILL'), KAPANIS_SURESI_MS);
  await bitti;
  clearTimeout(zorla);
}

// Sunucunun test olmadan da kendiliğinden yazdığı yerler (zamanlanmış işlerin durumu, sağlık ve güvenlik taramaları, eski ileti budaması)
// kopyayı kirli saymaz, yoksa neredeyse her testten önce kopyalanırdı. Tablo başına yalnız burada yazılı işlemler sayılır; oturumda
// son görülme, iletide budama sayılmaz. Bu satırlar aynı işçideki sonraki testte görülebilir.
const KENDILIGINDEN: Readonly<Record<string, string>> = {
  zamanlanmis_is_durumu: '', saglik_sorun: '', saglik_sorun_gun: '', saglik_sorun_ornek: '', saglik_surum: '', saglik_uc_saat: '',
  guvenlik_alarmi: '', guvenlik_tarama_durumu: '', arkon_ileti_budama: '',
  oturum: 'INSERT OR DELETE', arkon_ileti: 'INSERT OR UPDATE',
};

// Yazmayı veritabanının kendisi sayar: hangi yoldan gelirse gelsin (ekran, API, arka plan işi) değişen satır diziyi ilerletir.
const IZLEYICI = `
  CREATE SEQUENCE IF NOT EXISTS ekran_testi_yazma;
  CREATE OR REPLACE FUNCTION ekran_testi_yazildi() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
    AS $$ BEGIN PERFORM nextval('ekran_testi_yazma'); RETURN NULL; END $$;
  DO $$ DECLARE t record; BEGIN
    FOR t IN SELECT c.oid::regclass AS ad, COALESCE(k.islem, 'INSERT OR UPDATE OR DELETE') AS islem
      FROM pg_class c LEFT JOIN json_each_text('${JSON.stringify(KENDILIGINDEN)}') AS k(ad, islem) ON k.ad = c.relname
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition
    LOOP
      CONTINUE WHEN t.islem = '';
      EXECUTE format('CREATE OR REPLACE TRIGGER ekran_testi_satir AFTER %s ON %s FOR EACH ROW EXECUTE FUNCTION ekran_testi_yazildi()', t.islem, t.ad);
      EXECUTE format('CREATE OR REPLACE TRIGGER ekran_testi_bosalt AFTER TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION ekran_testi_yazildi()', t.ad);
    END LOOP;
  END $$;
  SELECT setval('ekran_testi_yazma', 1, false)`;

// Koşunun başında bir kez: oturumlar şablona yazılır (kopyada geçerli olsunlar), sonra yazma izleyicisi kurulur. Şablona bundan sonra yazılmaz.
export async function sablonuHazirla(gir: () => Promise<void>): Promise<void> {
  await kapiyiDenetle();
  const kurucu = await kurucuBaglan();
  try {
    const { rows } = await kurucu.query<{ sablon: boolean; sinir: number }>(
      "SELECT datistemplate AS sablon, current_setting('max_connections')::int AS sinir FROM pg_database WHERE datname = $1", [SABLON]);
    if (rows[0]?.sablon !== true) throw new Error(`${SABLON} şablon değil: ALTER DATABASE ${SABLON} IS_TEMPLATE true`);
    if (rows[0].sinir < EN_AZ_BAGLANTI) throw new Error(`PostgreSQL max_connections ${String(rows[0].sinir)}: dört sunucu için en az ${String(EN_AZ_BAGLANTI)} olmalı`);
  } finally { await kurucu.end(); }
  const sunucu = await sunucuAc(SABLON);
  try { await gir(); } finally { await sunucuKapat(sunucu); }
  const sahip = await sahipBaglan(SABLON);
  try { await sahip.query(IZLEYICI); } finally { await sahip.end(); }
}

export interface Tesis { sifirla(): Promise<void>; kapat(): Promise<void> }

export async function tesisAc(acilisSuresiMs?: number): Promise<Tesis> {
  if (!silinebilirMi(process.env['TMIV2_ORTAM'], YER.veritabani)) throw new Error('Ekran testleri yalnız test ortamında kopya açar (TMIV2_ORTAM=test).');
  await kapiyiDenetle();
  const kurucu = await kurucuBaglan();
  const sil = () => kurucu.query(`DROP DATABASE IF EXISTS ${YER.veritabani} WITH (FORCE)`);
  const kopyala = async (): Promise<pg.Client> => {
    await sil();
    await kurucu.query(`CREATE DATABASE ${YER.veritabani} TEMPLATE ${SABLON}`);
    return sahipBaglan(YER.veritabani);
  };
  let sahip: pg.Client | null = null;
  let sunucu: Sunucu | null = null;
  const kapat = async (): Promise<void> => {
    if (sunucu) await sunucuKapat(sunucu);
    await sahip?.end();
    await sil();
    await kurucu.end();
  };
  try {
    sahip = await kopyala();
    sunucu = await sunucuAc(YER.veritabani, acilisSuresiMs);
  } catch (hata) {
    await kapat();
    throw hata;
  }
  const { surec, sonSatirlar } = sunucu;
  // İşçi süreci beklenmedik biterse `kapat` koşmaz: sunucusu kapıda kalıp sıradaki işçinin bütün testlerini düşürmesin.
  process.once('exit', () => { surec.kill('SIGKILL'); });
  let ilk = true;
  // Önceki testin sonunda yola çıkan istek henüz satır yazmamış olabilir: açık transaction'ın bitmesi kısa süre beklenir, bitmezse kirlidir.
  const kirliMi = async (eski: pg.Client): Promise<boolean> => {
    for (let deneme = 0; deneme < 20; deneme += 1) {
      const { rows } = await eski.query<{ yazildi: boolean; acik: boolean }>(
        `SELECT (SELECT is_called FROM ekran_testi_yazma) AS yazildi, EXISTS (SELECT FROM pg_locks k JOIN pg_stat_activity a ON a.pid = k.pid
           WHERE k.locktype = 'virtualxid' AND a.datname = current_database() AND a.pid <> pg_backend_pid()) AS acik`);
      if (rows[0]?.yazildi !== false) return true;
      if (!rows[0].acik) return false;
      await new Promise((r) => setTimeout(r, 10));
    }
    return true;
  };
  return {
    kapat,
    sifirla: async () => {
      if (surec.exitCode !== null || surec.signalCode !== null) throw new Error(`Ekran testi sunucusu kapandı (çıkış ${String(surec.exitCode ?? surec.signalCode)}): ${sonSatirlar()}`);
      const eski = sahip!;
      // İşçinin ilk testinden önce hep kopyalanır: beforeAll'da ve sunucunun açılışında yazılan kayıt teste kalmaz.
      if (!ilk && !(await kirliMi(eski))) return;
      ilk = false;
      // Numaralar kaldığı yerden sürer: sunucunun belleği ve süren işi eski numarayı tutar, o numara yeni kopyada başka kayda verilmez.
      const { rows } = await eski.query<{ ad: string; son: string }>(
        "SELECT sequencename AS ad, last_value AS son FROM pg_sequences WHERE schemaname = 'public' AND last_value IS NOT NULL AND sequencename <> 'ekran_testi_yazma'");
      await eski.end();
      sahip = null;
      sahip = await kopyala();
      await sahip.query(
        `SELECT setval(format('public.%I', s.sequencename)::regclass, y.son) FROM jsonb_to_recordset($1::jsonb) AS y(ad text, son bigint)
           JOIN pg_sequences s ON s.schemaname = 'public' AND s.sequencename = y.ad WHERE y.son > COALESCE(s.last_value, 0)`, [JSON.stringify(rows)]);
    },
  };
}
