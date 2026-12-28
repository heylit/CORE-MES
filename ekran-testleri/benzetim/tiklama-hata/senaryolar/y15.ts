import { exec } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpus, loadavg } from 'node:os';
import type { Page } from '@playwright/test';
import { EskimisSenaryo, SayiHatasi, bekleGorunsun, sayfaAc } from '../../tiklama/ekran.ts';
import { terminaldeEmir } from '../../tiklama/hazirlik.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import { TELEFON } from '../telefon.ts';
import { yerlesimKusurlari } from '../yerlesim.ts';

const GEZ = 'Menüdeki her sayfa açılır, ölçülür', SON = 'Ekran hatası yok';
const ANA = 'main.tc-kabuk-icerik';
const AYNI_ANDA = 3, EN_AZ_SAYFA = 20;

const T0 = Date.now();
const an = (): string => ((Date.now() - T0) / 1000).toFixed(1);
const yavaslar: string[] = [], ornekler: string[] = [];
let ornekleyen = false;
function ornekle(): void {
  if (ornekleyen) return;
  ornekleyen = true;
  setInterval(() => {
    const t = an();
    exec("top -b -n2 -d0.7 -w 200 -c | awk '/^top/{n++} n==2 && $1 ~ /^[0-9]+$/ && ($9+0)>=25 {printf \"%s%%\", $9; m=\"\"; for(i=12;i<=NF;i++){ if($i ~ /--type=|--utility-sub-type|postgres|sunucu|vite|playwright/) m=m\" \"$i } print \" \"$12 m}' | cut -c1-90 | head -6", (_h, c) => {
      ornekler.push(`${t} yuk ${(loadavg()[0] ?? 0).toFixed(1)} [${c.trim().replaceAll('\n', ' ; ').replaceAll('--type=', '')}]`);
    });
  }, 3_000).unref();
}
async function sayfaOlc(s: Page, yol: string): Promise<string[]> {
  ornekle();
  const genislik = String(s.viewportSize()?.width), bas = Date.now(), t = an();
  const olcu: number[] = [];
  const isaret = (): void => { olcu.push(Date.now() - bas); };
  try { return await sayfaOlcIc(s, yol, isaret); } finally {
    isaret();
    if (Date.now() - bas > 6_000) yavaslar.push(`${t} ${genislik} ${yol} ac/govde/sus/olc ${olcu.join('/')}`);
  }
}
async function sayfaOlcIc(s: Page, yol: string, isaret: () => void): Promise<string[]> {
  await s.goto(yol, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  isaret();
  await bekleGorunsun(yol, s.locator(ANA), 30_000);
  isaret();
  // Sayfa kendi isteklerini bitirince ölçülür; canlı yenilenen sayfa hiç susmaz, o yüzden süre sınırlıdır.
  await s.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => undefined);
  isaret();
  return (await yerlesimKusurlari(s)).map((k) => `${yol}: ${k}`);
}

const y15 = (ad: string, genislik: string, ek: object): TiklamaSenaryosu => ({
  ad, baslik: `${genislik} genişlikte her sayfada tek kaydırma, örtülen ya da taşan düğme yok (4802, 4834)`, tesis: 1,
  adimlar: [GEZ, SON],
  async kos(s) {
    const yollar = new Set<string>();
    let sayfalar!: Page[];
    await s.adim(HAZIRLIK_ADIMI, async () => {
      // Listeler boşken taşmaz: siparişi, emri, planı ve stoğu olan bir iş önce kurulur.
      const { parca } = await terminaldeEmir(s.k, s.tesis, 4);
      await s.k.i.yaz('ornek.satinalma', '/satin-alma-katalogu/kaydet', { id: randomUUID(), malzemeNo: parca.hammaddeNo, ozellik: 'ORN çap 40', notlar: '', takmaAdlari: [], surum: null });
      sayfalar = await Promise.all(Array.from({ length: AYNI_ANDA }, async () => (await s.cihaz('ornek.yonetici', ek)).sayfa));
      const ilk = sayfalar[0] as Page;
      await sayfaAc(ilk, '/');
      await bekleGorunsun('Ana içerik', ilk.locator(ANA), 30_000);
      for (const yol of await baglantilar(ilk, '.tc-kabuk-menu a[href^="/"]')) yollar.add(yol);
      if (yollar.size < EN_AZ_SAYFA) throw new EskimisSenaryo(`Ana menüde yalnız ${String(yollar.size)} sayfa bulundu`);
    });
    await s.adim(GEZ, async () => {
      const kusurlar: string[] = [];
      const sira = [...yollar];
      await Promise.all(sayfalar.map(async (p) => {
        for (let yol = sira.shift(); yol !== undefined; yol = sira.shift()) {
          kusurlar.push(...await sayfaOlc(p, yol));
          for (const alt of await altSayfalar(p)) if (!yollar.has(alt)) { yollar.add(alt); sira.push(alt); }
        }
      }));
      console.log([`${ad}: ${String(yollar.size)} sayfa, ${String(kusurlar.length)} kusur`, ...kusurlar].join('\n  '));
      console.log(`OLCU ${ad} bitti ${an()} cekirdek ${String(cpus().length)} YAVAS ${yavaslar.join(' | ')}`);
      console.log(`ORNEK ${ornekler.join(' | ')}`);
      if (kusurlar.length === 0) throw new Error('olcum kosusu: cikti gorunsun diye kirmizi');
      if (kusurlar.length > 0) throw new SayiHatasi(kusurlar.join('; '), '0 kusur', `${String(kusurlar.length)} kusur, ${String(yollar.size)} sayfa`);
    });
    await s.adim(SON, () => { s.hataYok(); return Promise.resolve(); });
  },
});

export const y15Genis = y15('Y15', '1280', { viewport: { width: 1280, height: 800 } });
export const y15Dar = y15('Y15D', '360', { ...TELEFON, viewport: { width: 360, height: 780 } });

const baglantilar = (p: Page, secici: string): Promise<string[]> =>
  p.locator(secici).evaluateAll((l) => l.map((a) => new URL((a as HTMLAnchorElement).href).pathname));

// Sayfanın ikinci menüsündeki bölümler; kayıt sayfaları (sonu numara) gezilmez.
const altSayfalar = async (p: Page): Promise<string[]> => (await baglantilar(p, 'nav:not(.tc-kabuk-menu):not(.tc-kabuk-alt) a[href^="/"]')).filter((y) => !/\d+$/.test(y));
