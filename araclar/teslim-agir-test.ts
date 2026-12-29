import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dosyaOlayiMi } from './test-rapor-github.ts';

// Yazarın yerel denemesinde ağır test grubunu gösterir (5336): süre sınırına yaklaşan grup, paket birleştirme testinde sınıra takılınca değil,
// yazılırken görünsün. node grubu açıldığı dosyaya yazar: ortak dosyada açılan grup, yalnız onu koşturan dosya değişince uyarmaz. Varsayılan
// dışa aktarım node:test raporcusudur; her en üst düzey grup ya da deneme için bir JSON satırı yazar.

export interface GrupSuresi { dosya: string; satir: number; sutun: number; ms: number }

const KOK = fileURLToPath(new URL('../', import.meta.url));

export default async function* grupSureleri(olaylar: AsyncIterable<{ type: string; data: unknown }>): AsyncGenerator<string> {
  for await (const o of olaylar) {
    if (o.type !== 'test:complete') continue;
    const v = o.data as { nesting: number; name: string; file?: string; line?: number; column?: number; details: { duration_ms: number } };
    if (v.nesting !== 0 || v.file === undefined || v.line === undefined || dosyaOlayiMi(v)) continue;
    const yol = v.file.startsWith('file:') ? fileURLToPath(v.file) : v.file;
    yield `${JSON.stringify({ dosya: relative(KOK, yol).replaceAll('\\', '/'), satir: v.line, sutun: v.column ?? 1, ms: Math.round(v.details.duration_ms) } satisfies GrupSuresi)}\n`;
  }
}

// Yarıda kesilen koşunun son satırı eksik kalabilir; yalnız biten satırlar okunur.
export const sureleriOku = (metin: string): GrupSuresi[] => metin.slice(0, metin.lastIndexOf('\n') + 1).split('\n').filter((s) => s !== '').map((s) => JSON.parse(s) as GrupSuresi);

// Aynı grup birleştirme testinin makinelerinde yereldekinin ortanca 2,3 katı, on grubun birinde 3 katından çok sürdü (104 stok grubu, 27.12).
// Yerelde sınırının dörtte birini aşan grup orada dörtte üçüne dayanabilir.
export const AGIR_PAYI = 0.25;
export const SINIRSIZ_ESIGI_MS = 120_000;

// Grubun açıldığı yerden başlayan çağrının kendi `timeout`u (gövdesi başlamadan); yoksa ya da sayı olarak yazılmamışsa null.
export function grupSiniri(kaynak: string, satir: number, sutun = 1): number | null {
  const cagri = kaynak.split('\n').slice(satir - 1).join('\n').slice(sutun - 1).split(/=>|\bfunction\b(?=\s*\()/, 1)[0] ?? '';
  const sinir = /\btimeout:\s*(\d[\d_]*)/.exec(cagri)?.[1];
  return sinir === undefined ? null : Number(sinir.replaceAll('_', ''));
}

const saniye = (ms: number): string => String(Math.round(ms / 1000));

// Yeni ya da değişen dosyalarda eşiği aşanlar, en uzunu önce. Sınırı olan her grup kendi sınırıyla, dosyanın sınırsız kalanı toplamıyla ölçülür.
export function agirTestSatirlari(sureler: readonly GrupSuresi[], degisen: readonly string[], kaynakOku: (yol: string) => string): string[] {
  const kume = new Set(degisen);
  const kaynaklar = new Map([...new Set(sureler.map((s) => s.dosya))].filter((d) => kume.has(d)).map((d) => [d, kaynakOku(d)]));
  const bulunan: { ms: number; metin: string }[] = [];
  const sinirsiz = new Map<string, number>();
  for (const s of sureler) {
    const kaynak = kaynaklar.get(s.dosya);
    if (kaynak === undefined) continue;
    const sinir = grupSiniri(kaynak, s.satir, s.sutun);
    if (sinir === null) sinirsiz.set(s.dosya, (sinirsiz.get(s.dosya) ?? 0) + s.ms);
    else if (s.ms > sinir * AGIR_PAYI) bulunan.push({ ms: s.ms, metin: `${s.dosya}:${String(s.satir)} yerelde ${saniye(s.ms)} sn, kendi sınırı ${saniye(sinir)} sn` });
  }
  for (const [dosya, ms] of sinirsiz) if (ms > SINIRSIZ_ESIGI_MS) bulunan.push({ ms, metin: `${dosya} yerelde ${saniye(ms)} sn, süre sınırı yazılmamış` });
  return bulunan.sort((a, b) => b.ms - a.ms).map((b) => `UYARI   ağır test: ${b.metin}. Birleştirme testinde iki üç katı sürer; bölün ya da hafifletin.`);
}

// Koşan her dosyanın toplam süresi, en uzunu önce.
export function dosyaSureMetni(sureler: readonly GrupSuresi[]): string {
  const toplam = new Map<string, number>();
  for (const s of sureler) toplam.set(s.dosya, (toplam.get(s.dosya) ?? 0) + s.ms);
  return [...toplam].sort((a, b) => b[1] - a[1]).map(([d, ms]) => `${d}\t${saniye(ms)}\n`).join('');
}

// node varsayılan çıktısını ikinci raporcu istenince bırakır; spec bu yüzden açıkça istenir.
export const sureRaporuEkle = (argv: readonly string[], hedef: string): string[] => argv.flatMap((x) => (x === '--test'
  ? [x, '--test-reporter=spec', '--test-reporter-destination=stdout', '--test-reporter=./araclar/teslim-agir-test.ts', `--test-reporter-destination=${hedef}`]
  : [x]));
