import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sunucuOrtami } from './sunucu.ts';

export type DisTur = 'gonderim' | 'okuma' | 'liste' | 'logo' | 'logo-yeniden-basladi';
export const LOGO_ANAHTARI = 'bnz-taklit-kopru';
export interface DisVeri {
  tur(tur: DisTur, an: Date, adres: string): Promise<unknown>;
  kapat(): Promise<void>;
}
type Cevap = { hazir?: true; no?: number; sonuc?: unknown; hata?: string };

export async function disVeriAc(a: { kok: string; veritabani: string; env?: Record<string, string | undefined> }): Promise<DisVeri> {
  const surec = fork(fileURLToPath(new URL('./dis-veri-sureci.ts', import.meta.url)), [a.kok], {
    cwd: a.kok, env: { ...sunucuOrtami(a.env ?? process.env), TMIV2_PG_DATABASE: a.veritabani }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  let gunluk = '';
  surec.stderr?.on('data', (p: Buffer) => { gunluk = (gunluk + p.toString('utf8')).slice(-4000); });
  const bekleyen = new Map<number, { coz: (s: unknown) => void; ret: (h: Error) => void }>();
  let no = 0;
  await new Promise<void>((coz, ret) => {
    surec.once('exit', (kod) => {
      const h = new Error(`Dış veri süreci kapandı (${String(kod)}): ${gunluk}`);
      ret(h);
      for (const b of bekleyen.values()) b.ret(h);
      bekleyen.clear();
    });
    surec.on('message', (m: Cevap) => {
      if (m.hazir === true) { coz(); return; }
      const b = bekleyen.get(m.no ?? -1);
      bekleyen.delete(m.no ?? -1);
      if (m.hata === undefined) b?.coz(m.sonuc); else b?.ret(new Error(m.hata));
    });
  });
  return {
    tur: (tur, an, adres) => new Promise((coz, ret) => { no += 1; bekleyen.set(no, { coz, ret }); surec.send({ no, tur, an: an.toISOString(), adres }); }),
    kapat: () => new Promise((coz) => { if (surec.exitCode !== null) { coz(); return; } surec.once('exit', () => { coz(); }); surec.disconnect(); }),
  };
}
