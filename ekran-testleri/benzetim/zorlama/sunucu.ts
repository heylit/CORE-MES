import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { kosuEngeli } from '../ayar.ts';

type Ortamlar = Record<string, string | undefined>;

export interface Sunucu {
  adres: string;
  // Sürecin son satırları: 5xx ve açılmama nedeni buradan okunur.
  gunluk(): string;
  // SIGKILL: elektrik kesintisi gibi, sunucu hiçbir şeyi toparlayamaz.
  oldur(): Promise<void>;
  kapat(): Promise<void>;
}
export interface SunucuAyari { kok: string; veritabani: string; port?: number; env?: Ortamlar }

// Göç kimliğini taşıyan sunucu açılmaz; denetçinin ve kopya kurucusunun parolasını da sınanan uygulama görmez.
const TASINMAYAN = /^TMIV2_(PG_GOC_|ROBOT_)/;
export const sunucuOrtami = (env: Ortamlar): Ortamlar => Object.fromEntries(Object.entries(env).filter(([ad]) => !TASINMAYAN.test(ad)));

const ACILMA_SINIRI_MS = 60_000;
const GUNLUK_SINIRI = 200_000;

export const bosPort = (): Promise<number> => new Promise((coz, ret) => {
  const s = createServer();
  s.once('error', ret);
  s.listen(0, '127.0.0.1', () => {
    const a = s.address();
    s.close(() => { if (typeof a === 'object' && a !== null) coz(a.port); else ret(new Error('Boş port bulunamadı')); });
  });
});

const bekle = (ms: number): Promise<void> => new Promise((coz) => { setTimeout(coz, ms); });
const cikti = (s: ChildProcess): Promise<void> => (s.exitCode !== null || s.signalCode !== null ? Promise.resolve() : new Promise((coz) => { s.once('exit', () => { coz(); }); }));

// Sınanan sürüm başka bir çalışma ağacında olabilir (eski, yeni, bozulmuş kopya); sunucu o ağaçtan ayrı süreç olarak açılır.
export async function sunucuAc(a: SunucuAyari): Promise<Sunucu> {
  const env = a.env ?? process.env;
  kosuEngeli(env);
  const port = a.port ?? await bosPort();
  const surec = spawn(process.execPath, [join(a.kok, 'sunucu', 'ana.ts')], {
    cwd: a.kok, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...sunucuOrtami(env), TMIV2_PG_DATABASE: a.veritabani, TMIV2_PORT: String(port) },
  });
  // Koşu yarıda çökerse sunucular arkada kalıp bağlantıları tüketmesin.
  const birlikteKapan = (): void => { surec.kill('SIGKILL'); };
  process.once('exit', birlikteKapan);
  surec.once('exit', () => { process.off('exit', birlikteKapan); });
  let gunluk = '';
  const yaz = (p: Buffer): void => { gunluk = (gunluk + p.toString('utf8')).slice(-GUNLUK_SINIRI); };
  surec.stdout.on('data', yaz);
  surec.stderr.on('data', yaz);
  const adres = `http://127.0.0.1:${String(port)}`;
  const s: Sunucu = {
    adres,
    gunluk: () => gunluk,
    async oldur() { surec.kill('SIGKILL'); await cikti(surec); },
    async kapat() {
      surec.kill('SIGTERM');
      await Promise.race([cikti(surec), bekle(5000)]);
      if (surec.exitCode === null && surec.signalCode === null) await s.oldur();
    },
  };
  const son = Date.now() + ACILMA_SINIRI_MS;
  while (Date.now() < son) {
    if (surec.exitCode !== null) throw new Error(`Sunucu açılmadı (çıkış ${String(surec.exitCode)}):\n${gunluk.slice(-2000)}`);
    try {
      const c = await fetch(`${adres}/api/oturum`, { signal: AbortSignal.timeout(2000) });
      await c.arrayBuffer();
      if (c.status < 500) return s;
    } catch { /* henüz dinlemiyor */ }
    await bekle(100);
  }
  await s.oldur();
  throw new Error(`Sunucu ${String(ACILMA_SINIRI_MS / 1000)} sn içinde açılmadı:\n${gunluk.slice(-2000)}`);
}
