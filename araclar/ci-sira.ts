import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kabuksuzArgv } from './paket-bin.ts';
import { dosyaBulucu, karisikAdim, karisikKos, SIRA_TOHUMU_DEGISKENI, siraTohumlari } from './teslim-sira.ts';
import type { KarisikAdim } from './teslim-sira.ts';
import { testPlani } from './teslim-vt.ts';

// CI'daki sıra denetimi (4237 ek, 06.12 kullanıcı kartı a; 4241 GitHub onayı denemesi): çekme isteğinde değişen yerin testleri tohumlu rastgele sırayla
// koşar. Yerel `--vt` hızlı kipte bu tekrarı atlar; denetim burada, birleşmeden önce olur. Plan teslimdekiyle aynı fonksiyondur
// (teslim-vt.ts testPlani), komşu modül eklenmez: komşunun testi CI'da etki grafiğiyle zaten düz sırada koşar.
export function ciSiraAdimlari(dosyalar: readonly string[], varMi: (yol: string) => boolean, tohum: number, bul: (desen: string) => string[]): KarisikAdim[] {
  return testPlani(dosyalar, varMi).map((a) => karisikAdim(a, tohum, bul)).filter((a): a is KarisikAdim => a !== null);
}

const dogrudanKosuyor = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (dogrudanKosuyor) {
  const kok = fileURLToPath(new URL('../', import.meta.url));
  // Girdi: değişen dosya listesi (satır başına bir yol), standart girdiden. Tohum ortamdan tek değer; yoksa üretilir.
  const dosyalar = readFileSync(0, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  const [tohum = 0] = siraTohumlari(process.env[SIRA_TOHUMU_DEGISKENI]).slice(0, 1);
  const adimlar = ciSiraAdimlari(dosyalar, (y) => existsSync(resolve(kok, y)), tohum, dosyaBulucu(kok));
  if (adimlar.length === 0) {
    console.log('Değişen yerde rastgele sırayla koşulacak test yok.');
    process.exit(0);
  }
  const sonuc = karisikKos(adimlar, (argv) => {
    const [komut = '', ...a] = kabuksuzArgv(argv, kok);
    const r = spawnSync(komut, a, { cwd: kok, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
    const cikti = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? String(r.error) : ''}`;
    // Node eşleşmeyen deseni hata saymaz, sıfır testle yeşil biter (teslim-vt.ts ile aynı gerekçe).
    const bos = argv.includes('--test') && /^\S*\s*tests 0$/m.test(cikti);
    return { tamam: r.status === 0 && !bos, cikti };
  }, (m) => m.split('\n').filter((s) => s.trim() !== '').slice(-12));
  for (const s of sonuc.satirlar) console.log(s);
  if (!sonuc.gecti) {
    console.log(`::error::Sıra bağımlılığı: testler tohum ${String(tohum)} sırasında kırıldı. Yerelde: ${SIRA_TOHUMU_DEGISKENI}=${String(tohum)} npm run teslim-denetle -- --vt --tam <klasör>`);
    process.exit(1);
  }
}
