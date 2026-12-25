import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kabuksuzArgv } from './paket-bin.ts';
import { dosyaBulucu, karisikAdim, karisikKos, SIRA_TOHUMU_DEGISKENI, siraTohumlari } from './teslim-sira.ts';
import type { KarisikAdim } from './teslim-sira.ts';
import { testPlani } from './teslim-vt.ts';

// CI'daki sıra denetimi (4237 ek, 06.12 kullanıcı kartı a): çekme isteğinde değişen yerin testleri tohumlu rastgele sırayla
// koşar. Yerel `--vt` hızlı kipte bu tekrarı atlar; denetim burada, birleşmeden önce olur. Plan teslimdekiyle aynı fonksiyondur
// (teslim-vt.ts testPlani), komşu modül eklenmez: komşunun testi CI'da etki grafiğiyle zaten düz sırada koşar.
// 4243-4: yalnız istemci (ve ekran testi) değişen farkta modülün sunucu testleri koşmaz. Sunucu testi dosya başına ayrı süreçte
// koşar; istemcisi değişen plan modülü 207 sunucu dosyasını iki kez sırayla koşturup işi 30 dk sınırına düşürüyordu (#3031).
// Sıra denetimi bir yoklamadır: koşu başına en çok SIRA_DOSYA_SINIRI Node dosyası, tohumun karıştırdığı sıranın başından;
// iki koşu iki tohumla farklı dosyalar seçer. Düz sıradaki tam etki kümesi sunucu-test işinde koşar.
// Sınır, sıra işini CI'ın en uzun işi olmaktan çıkarır (dosya başına ~13 sn, 4339); iki tohum yine 80'e kadar farklı dosya yoklar.
export const SIRA_DOSYA_SINIRI = 40;

export const yalnizIstemciMi = (dosyalar: readonly string[]): boolean =>
  dosyalar.length > 0 && dosyalar.every((f) => f.startsWith('istemci/') || f.startsWith('ekran-testleri/'));

export function ciSiraAdimlari(dosyalar: readonly string[], varMi: (yol: string) => boolean, tohum: number, bul: (desen: string) => string[], sinir = SIRA_DOSYA_SINIRI): KarisikAdim[] {
  let kalan = sinir;
  const adimlar: KarisikAdim[] = [];
  for (const a of testPlani(dosyalar, varMi, yalnizIstemciMi(dosyalar))) {
    const k = karisikAdim(a, tohum, bul);
    if (k === null) continue;
    if (!a.argv.includes('--test')) { adimlar.push(k); continue; }
    if (kalan <= 0) continue;
    const secilen = k.cagrilar.slice(0, kalan);
    kalan -= secilen.length;
    adimlar.push(secilen.length < k.cagrilar.length ? { ad: `${k.ad} · ${String(k.cagrilar.length)} dosyadan ${String(secilen.length)}`, cagrilar: secilen } : k);
  }
  return adimlar;
}

// CI iki tarafı ayrı makinede koşar; adsız çağrı ikisini de koşar. Node adımı sunucu, vitest adımı istemci tarafıdır.
export const SIRA_TARAFLARI = ['sunucu', 'istemci'] as const;
export type SiraTarafi = (typeof SIRA_TARAFLARI)[number];

export function tarafOku(deger: string | undefined): SiraTarafi | null {
  if (deger === undefined) return null;
  const taraf = SIRA_TARAFLARI.find((t) => t === deger);
  if (taraf === undefined) throw new Error(`Bilinmeyen taraf: "${deger}" (${SIRA_TARAFLARI.join(', ')})`);
  return taraf;
}

export const tarafinAdimlari = (adimlar: readonly KarisikAdim[], taraf: SiraTarafi | null): KarisikAdim[] =>
  adimlar.filter((a) => taraf === null || (a.cagrilar.some((c) => c.includes('--test')) ? 'sunucu' : 'istemci') === taraf);

const dogrudanKosuyor = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (dogrudanKosuyor) {
  const kok = fileURLToPath(new URL('../', import.meta.url));
  // Girdi: değişen dosya listesi (satır başına bir yol), standart girdiden. Tohum ortamdan tek değer; yoksa üretilir.
  const dosyalar = readFileSync(0, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  const [tohum = 0] = siraTohumlari(process.env[SIRA_TOHUMU_DEGISKENI]).slice(0, 1);
  const adimlar = tarafinAdimlari(ciSiraAdimlari(dosyalar, (y) => existsSync(resolve(kok, y)), tohum, dosyaBulucu(kok)), tarafOku(process.argv[2]));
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
