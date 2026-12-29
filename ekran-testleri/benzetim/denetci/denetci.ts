import { readdirSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { kosuEngeli } from '../ayar.ts';
import { kuraliKos, pgVt } from './kural.ts';
import type { An, DenetciVt, Kural, KuralSonucu, SunucuOkur } from './kural.ts';

// Denetçinin veritabanı kullanıcısı yalnız okur (`kullanici.sql` açar). Uygulama kullanıcısıyla bağlanılmaz.
export const DENETCI_KULLANICISI = 'tmiv2_denetci';

type Ortamlar = Record<string, string | undefined>;
export interface DenetimIstegi {
  // 'durulunca' iki grubu da koşar: iş durunca her-adım kuralları da tutmalıdır.
  an: An;
  kurallar?: readonly string[];
}
export interface Denetci {
  // Denetçinin salt okunur bağlantısı; kural koşmadan sayı okuyan (`lot-akisi.ts`) bunu kullanır.
  vt: DenetciVt;
  kos(istek: DenetimIstegi): Promise<KuralSonucu[]>;
  kapat(): Promise<void>;
}

const KURAL_KLASORU = new URL('./kurallar/', import.meta.url);

// Liste yoktur; `kurallar/` altındaki dosya bulunur. Aynı numara iki dosyada olamaz.
export async function kurallariKesfet(klasor: URL = KURAL_KLASORU): Promise<Kural[]> {
  const adlar = readdirSync(fileURLToPath(klasor)).filter((d) => d.endsWith('.ts') && !d.endsWith('.test.ts')).sort();
  const kurallar = await Promise.all(adlar.map(async (d) => ((await import(new URL(d, klasor).href)) as { default?: Kural }).default));
  const gorulen = new Set<string>();
  return kurallar.map((k, i) => {
    if (k === undefined) throw new Error(`${adlar[i] ?? ''} kural dışa aktarmıyor (export default kural({...}))`);
    if (gorulen.has(k.no)) throw new Error(`${k.no} iki dosyada var`);
    gorulen.add(k.no);
    return k;
  });
}

export function kuralSec(hepsi: readonly Kural[], istek: DenetimIstegi): Kural[] {
  const bilinmeyen = (istek.kurallar ?? []).filter((n) => !hepsi.some((k) => k.no === n));
  if (bilinmeyen.length > 0) throw new Error(`Bilinmeyen kural: ${bilinmeyen.join(', ')}`);
  return hepsi.filter((k) => (istek.an === 'durulunca' || k.an === 'her-adim') && (istek.kurallar === undefined || istek.kurallar.includes(k.no)));
}

// Sunucuyu okuyan kural okur yokken listeye girmez; adıyla istenirse girer ve koşamadığını söyler.
export const kosulabilir = (l: readonly Kural[], istek: DenetimIstegi, okurVar: boolean): Kural[] =>
  l.filter((k) => okurVar || k.sunucu !== true || istek.kurallar?.includes(k.no) === true);

// Sunucu sayıyı arka işle tazeleyebilir: karşılaştırma tutmazsa bu kadar beklenip bir kez daha okunur, fark sürerse ihlaldir.
export const TAZELENME_MS = 3000;

export async function denetciAc(env: Ortamlar = process.env, veritabani?: string, sunucu?: SunucuOkur): Promise<Denetci> {
  kosuEngeli(env);
  const parola = env['TMIV2_ROBOT_DENETCI_PAROLASI'];
  if (parola === undefined || parola === '') throw new Error('TMIV2_ROBOT_DENETCI_PAROLASI yok; denetçi kullanıcısı denetci/kullanici.sql ile açılır.');
  const b = new pg.Client({
    host: env['TMIV2_PG_HOST'] ?? '127.0.0.1', port: Number(env['TMIV2_PG_PORT'] ?? '5432'),
    database: veritabani ?? env['TMIV2_PG_DATABASE'], user: DENETCI_KULLANICISI, password: parola,
    application_name: 'tmiv2-denetci', statement_timeout: 60_000,
  });
  await b.connect();
  const hepsi = await kurallariKesfet();
  return {
    vt: pgVt(b),
    async kos(istek) {
      const sonuclar: KuralSonucu[] = [];
      // Her kural tek bir anın görüntüsünü okur; sorguları arasında yazılan kayıt sahte fark üretmez.
      const oku = async (k: Kural): Promise<KuralSonucu> => {
        await b.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        try { return await kuraliKos(k, pgVt(b), sunucu); } finally { await b.query('ROLLBACK'); }
      };
      for (const k of kosulabilir(kuralSec(hepsi, istek), istek, sunucu !== undefined)) {
        let s = await oku(k);
        if (k.sunucu === true && s.sonuc === 'ihlal') {
          await setTimeout(TAZELENME_MS);
          s = await oku(k);
        }
        sonuclar.push(s);
      }
      return sonuclar;
    },
    async kapat() { await b.end(); },
  };
}
