import { createWriteStream, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { finished } from 'node:stream/promises';
import { run } from 'node:test';
import { spec as Spec, tap } from 'node:test/reporters';
import { fileURLToPath } from 'node:url';
import { dugumAtlamaDesenleri, gecerliKarantina, karantinaOzeti } from './karantina.ts';
import raporla, { dosyaOlayiMi } from './test-rapor-github.ts';
import { dosyaListesiOku, eszamanliOku } from './test-sunucu.ts';

// CI parçasının test dosyalarını listedeki sırayla başlatır; plan (araclar/ci-plan.ts) en uzun dosyayı başa yazar. `node --test` verilen
// listeyi ada göre yeniden dizer: uzun stok dosyaları parçanın sonunda tek başına kalıyor, öteki işçiler boş bekliyordu (ölçü 27.12; 5331).
// Gerisi `node --test` ile aynıdır: her dosya kendi sürecinde koşar ve bu sürecin `--import` bayraklarını alır, raporcular da aynıdır.
//   node --import ./araclar/ortam-yukle-goc.ts --import ./araclar/kablolama-yukle.ts araclar/test-sirali.ts <spec|tap> [<uyarı satırlarının dosyası>]
// Liste TMIV2_TEST_DOSYALARI'ndan, aynı anda koşan dosya sayısı TMIV2_TEST_ESZAMANLI'dan okunur.
export async function siraliKos(dosyalar: readonly string[], eszamanli: number | null, rapor: 'spec' | 'tap', uyarilar: string | null, atla: readonly RegExp[] = []): Promise<boolean> {
  let yesil = false;
  const olaylar = run({ files: dosyalar.map((d) => resolve(d)), concurrency: eszamanli ?? true, isolation: 'process', ...(atla.length === 0 ? {} : { testSkipPatterns: [...atla] }) });
  // Dosyasız özet bütün koşunundur; o gelmeden biten koşu yeşil sayılmaz.
  olaylar.on('test:summary', (o) => { if (o.file === undefined) yesil = o.success; });
  // Raporcular dosyaları başladıkları sırayla yazar: en uzun dosya bitmeden ötekilerin sonucu görünmez. Süre sınırında kesilen koşuda
  // hangi dosyanın bittiği, düştüğü ya da asılı kaldığı bu satırlardan okunur.
  olaylar.on('test:complete', (o) => {
    if (dosyaOlayiMi(o)) console.error(`${o.details.passed ? 'bitti' : 'DÜŞTÜ'}: ${relative('.', o.name).replaceAll('\\', '/')} (${String(Math.round(o.details.duration_ms / 1000))} sn)`);
  });
  const uyariHedefi = uyarilar === null ? null : createWriteStream(uyarilar);
  const satirlar = olaylar.compose(raporla);
  const asil = rapor === 'tap' ? olaylar.compose(tap) : olaylar.compose(new Spec());
  asil.pipe(process.stdout, { end: false });
  satirlar.pipe(uyariHedefi ?? process.stdout, { end: uyariHedefi !== null });
  await Promise.all([finished(asil), finished(satirlar), ...(uyariHedefi === null ? [] : [finished(uyariHedefi)])]);
  return yesil;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [rapor, uyarilar] = process.argv.slice(2);
  const dosyalar = dosyaListesiOku(process.env['TMIV2_TEST_DOSYALARI']);
  if ((rapor !== 'spec' && rapor !== 'tap') || dosyalar === null) {
    console.error('Kullanım: TMIV2_TEST_DOSYALARI=<liste> node ... araclar/test-sirali.ts <spec|tap> [<uyarı satırlarının dosyası>]');
    process.exit(1);
  }
  const karantina = gecerliKarantina();
  if (karantina.length > 0) console.error(karantinaOzeti(karantina));
  process.exitCode = 1;
  // Her dosya kendi sürecinde bütün modülleri baştan yükler. Derlenmiş hâli bu koşuya özgü klasörde paylaşılır: ilk süreç yazar, ötekiler
  // okur; node her kaydı kaynağın özetiyle eşler, okuyamadığını yeniden derler. Klasör koşuyla silinir, önceki koşudan bir şey taşınmaz.
  const derleme = mkdtempSync(join(tmpdir(), 'tmiv2-derleme-'));
  process.env['NODE_COMPILE_CACHE'] = derleme;
  try {
    if (await siraliKos(dosyalar, eszamanliOku(process.env['TMIV2_TEST_ESZAMANLI']), rapor, uyarilar ?? null, dugumAtlamaDesenleri(karantina))) process.exitCode = 0;
  } finally {
    rmSync(derleme, { recursive: true, force: true, maxRetries: 3 });
  }
}
