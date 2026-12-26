import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { kosuEngeli, robotAyariOku } from './ayar.ts';
import { KosuKaydi } from './kayit.ts';
import type { AdimSatiri } from './sozlesme.ts';

// Gece komutu (5190): Kokpit'in gösterdiği plan canlıya alınınca aynı makinede, aynı saatte mi durur. Paket testi iki rastgele planla koşar;
// gece çok planla koşar ve her planı kendi satırına yazar. Tek planı yinelemek: `node ekran-testleri/benzetim/plan-esitligi.ts <plan no>`.
const KOK = fileURLToPath(new URL('../../', import.meta.url));
const DOSYA = 'sunucu/moduller/plan/kokpit-canli-esitligi.test.ts';
const PLAN_SAYISI = 24;
const SENARYO = 'plan-esitligi';
const SON_SATIRLAR = 20_000;

export interface TestOlayi { type: string; data: { name?: string; skip?: unknown; todo?: unknown; details?: { duration_ms?: number; type?: string; error?: { message?: string; cause?: { message?: string } } } } }

// Test koşucusunun olayı koşu kaydının satırı olur. Küme satırı (`describe`) sayılmaz: altındaki her test kendi satırını yazar.
export function satiri(o: TestOlayi): Pick<AdimSatiri, 'adim' | 'sonuc' | 'sureMs' | 'ileti'> | null {
  if (o.type !== 'test:pass' && o.type !== 'test:fail') return null;
  const { name = '', details, skip, todo } = o.data;
  // Kümenin kendi hatası (hazırlığın çökmesi) altındaki testlere de yazılır.
  if (details?.type === 'suite') return null;
  const atlandi = (skip !== undefined && skip !== false) || (todo !== undefined && todo !== false);
  const ileti = details?.error?.cause?.message ?? details?.error?.message ?? null;
  return { adim: name, sonuc: atlandi ? 'denenmedi' : o.type === 'test:pass' ? 'gecti' : 'dustu', sureMs: Math.round(details?.duration_ms ?? 0), ileti: ileti?.slice(0, 1000) ?? null };
}

// Robotun ve göçün dışındaki ayarı test koşucusu kendisi okur; robotun parolalarını görmez.
const ortam = (env: NodeJS.ProcessEnv, plan: number): NodeJS.ProcessEnv =>
  ({ ...Object.fromEntries(Object.entries(env).filter(([ad]) => !ad.startsWith('TMIV2_ROBOT_'))), TMIV2_PLAN_ESITLIK_TOHUM: String(plan) });

async function kos(yalniz: number | null): Promise<number> {
  kosuEngeli(process.env);
  const ayar = robotAyariOku(process.env, KOK);
  const kayit = new KosuKaydi({ kok: ayar.sonucKlasoru, kosuId: `${new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14)}-plan-esitligi`, taban: execFileSync('git', ['-C', KOK, 'rev-parse', '--short=9', 'HEAD'], { encoding: 'utf8' }).trim(), tohum: yalniz ?? PLAN_SAYISI, gunSayisi: 1, roller: ['planlamaci'], senaryolar: [SENARYO], model: { kip: 'kapali', ustSinir: 0 } });
  kayit.gunBasladi(1);
  kayit.ilerlemeKur({ [SENARYO]: 1 });
  const surec = spawn(process.execPath, [
    '--import', './araclar/ortam-yukle-goc.ts', '--import', './araclar/kablolama-yukle.ts', '--test', '--test-reporter=./ekran-testleri/benzetim/plan-esitligi-raporcu.ts',
    ...(yalniz === null ? [] : [`--test-name-pattern=tohum ${String(yalniz)}\\)`]), DOSYA,
  ], { cwd: KOK, env: ortam(process.env, yalniz ?? PLAN_SAYISI), stdio: ['ignore', 'pipe', 'pipe'] });
  let gunluk = '';
  const ekle = (s: string): void => { gunluk = (gunluk + s).slice(-SON_SATIRLAR); };
  surec.stderr.on('data', (p: Buffer) => { ekle(p.toString('utf8')); });
  const bitti = new Promise<number | null>((coz) => { surec.once('close', coz); });
  let planlar = 0;
  for await (const satir of createInterface({ input: surec.stdout })) {
    if (!satir.startsWith('{')) { ekle(`${satir}\n`); continue; }
    const s = satiri(JSON.parse(satir) as TestOlayi);
    if (s === null) continue;
    if (/\(tohum \d+\)$/.test(s.adim)) planlar += 1;
    kayit.adim({ gun: 1, rol: 'planlamaci', senaryo: SENARYO, tur: 'degismez', yontem: null, yol: null, beklenen: null, gelen: null, ek: [], ...s });
  }
  const kod = await bitti;
  // Koşmayan plan geçmiş sayılmaz: dosya açılmazsa ya da test adı değişirse sayı tutmaz.
  const beklenen = yalniz === null ? PLAN_SAYISI : 1;
  const eksik = planlar !== beklenen;
  if (eksik || (kod !== 0 && kayit.ozet.sayac.dustu === 0)) kayit.bitir('durdu', `${String(planlar)} rastgele plan koştu, ${String(beklenen)} bekleniyordu; test koşucusu ${String(kod)} ile bitti. ${gunluk.slice(-700)}`);
  else { kayit.senaryoBitti(SENARYO); kayit.bitir('bitti'); }
  console.log(`Koşu klasörü: ${join(ayar.sonucKlasoru, kayit.ozet.kosuId)}`);
  console.log(JSON.stringify(kayit.ozet.sayac));
  return kayit.ozet.durum === 'bitti' && kayit.ozet.sayac.dustu === 0 && kayit.ozet.sayac.denenmedi === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  const no = arg === undefined ? null : Number(arg);
  if (no !== null && !(Number.isSafeInteger(no) && no > 0)) throw new Error('Kullanım: node plan-esitligi.ts [plan no]');
  process.exit(await kos(no));
}
