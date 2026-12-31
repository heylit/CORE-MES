import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { kosuEngeli } from '../ayar.ts';
import { kurallariKesfet } from './denetci.ts';
import { kuraliKos, pgVt } from './kural.ts';
import { ornekCevaplar, ornekVeri } from './ornek-veri.ts';
import { DURUMLAR } from './sinav-durumlari.ts';
import type { Bulgu, DenetciVt } from './kural.ts';
import type { OrnekVeri } from './ornek-veri.ts';

// Denetçinin kendi sınavı: elle hesaplanmış veri ve tek yeri bozulmuş hâlleri. Her bozmada yanan kural, satırı ve sayısı yazılıdır;
// başka kuralın yanması da hatadır. Tablolar oturumluk (pg_temp) kurulur, aynı adlı asıl tabloyu gölgeler; asıl veri okunmaz, yazılmaz.

// Kuralın okuduğu ama örnekte olmayan tablo boş gölgelenir; yoksa sınav veritabanının kendi verisini okurdu.
export function golgeliVt(b: pg.Client, tablolar: ReadonlySet<string>): DenetciVt {
  const vt = pgVt(b);
  const kurulan = new Set<string>();
  return {
    async sorgu(metin, degerler) {
      for (const [ad] of metin.matchAll(/\b[a-z][a-z0-9_]+\b/g)) {
        if (!tablolar.has(ad) || kurulan.has(ad)) continue;
        kurulan.add(ad);
        await b.query(`CREATE TEMP TABLE IF NOT EXISTS ${ad} AS SELECT * FROM public.${ad} WITH NO DATA`);
      }
      return vt.sorgu(metin, degerler);
    },
  };
}

async function veriyiKur(b: pg.Client, veri: OrnekVeri): Promise<void> {
  for (const [ad, satirlar] of Object.entries(veri)) {
    await b.query(`CREATE TEMP TABLE ${ad} AS SELECT * FROM jsonb_populate_recordset(NULL::public.${ad}, $1::jsonb)`, [JSON.stringify(satirlar)]);
  }
}

export interface SinavSonucu { ad: string; gecti: boolean; ileti: string | null }

export async function sinavYap(b: pg.Client): Promise<SinavSonucu[]> {
  const kurallar = await kurallariKesfet();
  const tablolar = new Set((await b.query<{ ad: string }>("SELECT table_name AS ad FROM information_schema.tables WHERE table_schema = 'public'")).rows.map((s) => s.ad));
  const sonuclar: SinavSonucu[] = [];
  for (const d of DURUMLAR) {
    const veri = ornekVeri();
    const cevaplar = ornekCevaplar();
    d.boz(veri);
    d.cevap?.(cevaplar);
    // Oturumluk tablo açmak salt okunur işlemde yasaktır; işlem geri alınır, geriye hiçbir şey kalmaz.
    await b.query('BEGIN READ WRITE');
    try {
      await veriyiKur(b, veri);
      const vt = golgeliVt(b, tablolar);
      const yanan: Record<string, Bulgu[]> = {};
      const sessiz: string[] = [];
      const notFarki: string[] = [];
      // Örnek cevaplar bozulmamış veriye göredir: sunucuyu okuyan kural yalnız cevabı yazılı durumda koşar.
      for (const k of kurallar.filter((x) => x.sunucu !== true || d.cevap !== undefined)) {
        const s = await kuraliKos(k, vt, (yol) => {
          const c = cevaplar[yol.split('?')[0] ?? yol];
          return c === undefined ? Promise.reject(new Error(`örnek cevap yok: ${yol}`)) : Promise.resolve(c);
        });
        if (s.sonuc === 'ihlal') yanan[k.no] = s.bulgular;
        else if (s.sonuc === 'kosmadi') yanan[k.no] = [{ yer: 'sorgu', beklenen: 'koşar', gelen: s.ileti ?? '' }];
        else if (s.sonuc === 'denenmedi' && d.denenmeyen?.includes(k.no) !== true) sessiz.push(k.no);
        const not = d.not?.[k.no];
        if (not !== undefined && s.ileti !== not) notFarki.push(`${k.no} notu: beklenen ${not} | gelen ${s.ileti ?? 'yok'}`);
      }
      const ayni = JSON.stringify(yanan) === JSON.stringify(d.yanan) && sessiz.length === 0 && notFarki.length === 0;
      sonuclar.push({ ad: d.ad, gecti: ayni, ileti: ayni ? null : `beklenen ${JSON.stringify(d.yanan)}\n    gelen ${JSON.stringify(yanan)}${sessiz.length > 0 ? `\n    denenmedi: ${sessiz.join(', ')}` : ''}${notFarki.map((x) => `\n    ${x}`).join('')}` });
    } finally {
      await b.query('ROLLBACK');
    }
  }
  return sonuclar;
}

// Oturumluk tablo açma hakkı denetçide bilerek yoktur; sınav göç kullanıcısıyla bağlanır.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  kosuEngeli(env);
  const b = new pg.Client({
    host: env['TMIV2_PG_HOST'] ?? '127.0.0.1', port: Number(env['TMIV2_PG_PORT'] ?? '5432'), database: env['TMIV2_PG_DATABASE'],
    user: env['TMIV2_PG_GOC_USER'], password: env['TMIV2_PG_GOC_PASSWORD'], application_name: 'tmiv2-denetci-sinavi', statement_timeout: 60_000,
  });
  await b.connect();
  try {
    const l = await sinavYap(b);
    for (const s of l) console.log(`${s.gecti ? 'geçti' : 'KALDI'}  ${s.ad}${s.ileti === null ? '' : `\n    ${s.ileti}`}`);
    console.log(`Denetçinin sınavı: ${String(l.filter((s) => s.gecti).length)}/${String(l.length)}`);
    process.exitCode = l.every((s) => s.gecti) ? 0 : 1;
  } finally {
    await b.end();
  }
}
