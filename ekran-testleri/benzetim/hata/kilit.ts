import pg from 'pg';
import { DENETCI_KULLANICISI } from '../denetci/denetci.ts';

// İki işlemin gerçekten çakıştığının kanıtı: emrin satırını bekleyen bağlantı. Senaryolar yan yana koştuğu için "bekleyen biri var" yetmez;
// bekleyen, bu emrin satır sürümünün (ctid) kilidini tutan ve başka bağlantının önünü kestiği bağlantıdır. Yalnız okuyan denetçi kullanıcısıyla.
export interface KilitGozcusu {
  emirBekleyeni(uretimEmriId: number): Promise<boolean>;
  kapat(): Promise<void>;
}

const BEKLEYEN = `SELECT count(*)::int AS n FROM uretim_emri e
  JOIN pg_locks l ON l.locktype = 'tuple' AND l.relation = 'uretim_emri'::regclass AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
   AND ('(' || l.page || ',' || l.tuple || ')')::tid = e.ctid
  WHERE e.id = $1 AND cardinality(pg_blocking_pids(l.pid)) > 0`;

export async function kilitGozcusuAc(env: Record<string, string | undefined> = process.env): Promise<KilitGozcusu | null> {
  const parola = env['TMIV2_ROBOT_DENETCI_PAROLASI'];
  if (parola === undefined || parola === '') return null;
  const b = new pg.Client({
    host: env['TMIV2_PG_HOST'] ?? '127.0.0.1', port: Number(env['TMIV2_PG_PORT'] ?? '5432'), database: env['TMIV2_PG_DATABASE'] ?? 'tmiv2',
    user: DENETCI_KULLANICISI, password: parola, application_name: 'tmiv2-denetci', statement_timeout: 5_000,
  });
  await b.connect();
  return {
    async emirBekleyeni(id) { return ((await b.query<{ n: number }>(BEKLEYEN, [id])).rows[0]?.n ?? 0) > 0; },
    async kapat() { await b.end(); },
  };
}

// İşler sırayla gönderilir, bitmeleri beklenmez; bitene dek emrin satırında bekleyen aranır.
export async function birlikte<T>(gozcu: Pick<KilitGozcusu, 'emirBekleyeni'>, emirId: number, isler: readonly (() => Promise<T>)[]): Promise<{ sonuclar: T[]; bekledi: boolean }> {
  let bitti = false, bekledi = false;
  const sonuclar = Promise.all(isler.map((is) => is())).finally(() => { bitti = true; });
  const gozle = async (): Promise<void> => {
    while (!bitti && !bekledi) bekledi = await gozcu.emirBekleyeni(emirId);
  };
  const [s] = await Promise.all([sonuclar, gozle()]);
  return { sonuclar: s, bekledi };
}
