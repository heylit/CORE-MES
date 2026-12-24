import pg from 'pg';
import { kosuEngeli } from '../ayar.ts';

type Ortamlar = Record<string, string | undefined>;

// Her dizi temiz kopyada koşar: bir önceki dizinin kaydı ne ihlal ne aday üretir. Kopya adı hep bu önekle başlar; silme yalnız ona dokunur.
export const KOPYA_ONEKI = 'tmiv2_zorla_';
const AD = /^[a-z][a-z0-9_]{0,62}$/;

export interface Bekleyen { pid: number; bekletenler: number[] }
export interface Kapi {
  // Her yazma komutu, işini bitirip kalıcı olmadan hemen önce denetim kaydı yazar; bu tablo kilitliyken komut tam o noktada bekler.
  kilitle(): Promise<void>;
  birak(): Promise<void>;
  // Uygulamanın kilit bekleyen bağlantıları ve onları bekletenler.
  bekleyenler(): Promise<Bekleyen[]>;
  kes(pid: number): Promise<void>;
  readonly pid: number;
  kapat(): Promise<void>;
}
export interface Tetik { tablo: string; ad: string }
export interface KopyaVt {
  ac(kaynak: string, ek: string, kapaliTetikler?: readonly Tetik[]): Promise<string>;
  sil(ad: string): Promise<void>;
  // Kopyanın kendi içinde yazmaları bekletip bırakan kapı.
  kapi(ad: string): Promise<Kapi>;
  kapat(): Promise<void>;
}

const baglanti = (env: Ortamlar) => ({ host: env['TMIV2_PG_HOST'] ?? '127.0.0.1', port: Number(env['TMIV2_PG_PORT'] ?? '5432') });

// Kopyayı ancak veritabanı açabilen kullanıcı alır; uygulamanın ve göçün kullanıcısında bu hak yoktur.
export async function kopyaVtAc(env: Ortamlar = process.env): Promise<KopyaVt> {
  kosuEngeli(env);
  const kullanici = env['TMIV2_ROBOT_VT_KURUCU'] ?? 'postgres';
  const parola = env['TMIV2_ROBOT_VT_KURUCU_PAROLASI'];
  if (parola === undefined || parola === '') throw new Error('TMIV2_ROBOT_VT_KURUCU_PAROLASI yok; zorlama her diziyi temiz kopyada koşar.');
  const b = new pg.Client({ ...baglanti(env), database: 'postgres', user: kullanici, password: parola, application_name: 'tmiv2-zorlama' });
  await b.connect();
  const adDenetle = (ad: string): string => {
    if (!AD.test(ad)) throw new Error(`Veritabanı adı geçersiz: ${ad}`);
    return ad;
  };
  // Aynı şablondan iki kopya aynı anda alınamaz; işçiler sıraya girer.
  let sira: Promise<unknown> = Promise.resolve();
  const sirayla = <T>(is: () => Promise<T>): Promise<T> => {
    const bu = sira.then(is, is);
    sira = bu.catch(() => undefined);
    return bu;
  };
  const birak = async (ad: string): Promise<void> => {
    if (!ad.startsWith(KOPYA_ONEKI)) throw new Error(`Yalnız ${KOPYA_ONEKI} ile başlayan kopya silinir: ${ad}`);
    await b.query(`DROP DATABASE IF EXISTS ${adDenetle(ad)} WITH (FORCE)`);
  };
  return {
    sil: (ad) => sirayla(() => birak(ad)),
    ac: (kaynak, ek, kapaliTetikler = []) => sirayla(async () => {
      const ad = adDenetle(`${KOPYA_ONEKI}${ek}`);
      await birak(ad);
      await b.query(`CREATE DATABASE ${ad} OWNER tmiv2_goc TEMPLATE ${adDenetle(kaynak)} STRATEGY FILE_COPY`);
      // Kopya, veritabanı düzeyindeki hakları taşımaz.
      await b.query(`GRANT CONNECT ON DATABASE ${ad} TO tmiv2_uygulama, tmiv2_denetci`);
      if (kapaliTetikler.length > 0) {
        const k = new pg.Client({ ...baglanti(env), database: ad, user: kullanici, password: parola, application_name: 'tmiv2-zorlama' });
        await k.connect();
        try { for (const t of kapaliTetikler) await k.query(`ALTER TABLE ${adDenetle(t.tablo)} DISABLE TRIGGER ${adDenetle(t.ad)}`); } finally { await k.end(); }
      }
      return ad;
    }),
    async kapi(ad) {
      if (!ad.startsWith(KOPYA_ONEKI)) throw new Error(`Kapı yalnız ${KOPYA_ONEKI} ile başlayan kopyada açılır: ${ad}`);
      const k = new pg.Client({ ...baglanti(env), database: adDenetle(ad), user: kullanici, password: parola, application_name: 'tmiv2-zorlama-kapi' });
      await k.connect();
      const pid = (await k.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid ?? 0;
      return {
        pid,
        async kilitle() { await k.query('BEGIN'); await k.query('LOCK TABLE denetim_kaydi IN SHARE MODE'); },
        async birak() { await k.query('ROLLBACK'); },
        async bekleyenler() {
          return (await k.query<Bekleyen>("SELECT pid, pg_blocking_pids(pid) AS bekletenler FROM pg_stat_activity WHERE datname = current_database() AND usename = 'tmiv2_uygulama' AND cardinality(pg_blocking_pids(pid)) > 0 ORDER BY pid")).rows;
        },
        async kes(p) { await k.query('SELECT pg_terminate_backend($1)', [p]); },
        async kapat() { await k.end(); },
      };
    },
    async kapat() { await sira; await b.end(); },
  };
}
