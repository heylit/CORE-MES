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

// CI bir tohumu iki makineye böler; bölmesiz çağrı hepsini koşar. Taraf taraf bölmek yetmedi: geniş pakette sunucu yarısı 6 dk,
// istemci yarısı 30 dk sürüyordu (#3688). Her adım ikiye bölünür: Node dosyaları karışık sıradan birer atlayarak, vitest kendi
// bölmesiyle (--shard; adımlardaki --passWithNoTests boş parçayı geçirir). Bu bayrağı taşımayan çağrı (eşlik tablosunun tek
// dosyası) bölünmez, ilk parçada bir kez koşar: vitest onu "dosya sayısı parça sayısından az" diye reddediyordu (5243). Bayrak
// eklenmez, çünkü adı değişen dosya o zaman sıfır testle yeşil biterdi.
export interface SiraParcasi { sira: number; toplam: number }

export function parcaOku(deger: string | undefined): SiraParcasi | null {
  if (deger === undefined) return null;
  const [, sira = 0, toplam = 0] = (/^(\d+)\/(\d+)$/.exec(deger) ?? []).map(Number);
  if (sira < 1 || sira > toplam) throw new Error(`Bilinmeyen parça: "${deger}" (örnek: 1/2)`);
  return { sira, toplam };
}

export function parcaninAdimlari(adimlar: readonly KarisikAdim[], parca: SiraParcasi | null): KarisikAdim[] {
  if (parca === null) return [...adimlar];
  let dosyaNo = 0;
  return adimlar.flatMap((a) => {
    const cagrilar = a.cagrilar.flatMap((c) => {
      if (!c.includes('--test')) {
        if (!c.includes('--passWithNoTests')) return parca.sira === 1 ? [c] : [];
        return [[...c, `--shard=${String(parca.sira)}/${String(parca.toplam)}`]];
      }
      dosyaNo += 1;
      return (dosyaNo - 1) % parca.toplam === parca.sira - 1 ? [c] : [];
    });
    return cagrilar.length > 0 ? [{ ad: `${a.ad} · parça ${String(parca.sira)}/${String(parca.toplam)}`, cagrilar }] : [];
  });
}

const dogrudanKosuyor = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (dogrudanKosuyor) {
  const kok = fileURLToPath(new URL('../', import.meta.url));
  // Girdi: değişen dosya listesi (satır başına bir yol), standart girdiden. Tohum ortamdan tek değer; yoksa üretilir.
  const dosyalar = readFileSync(0, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  const [tohum = 0] = siraTohumlari(process.env[SIRA_TOHUMU_DEGISKENI]).slice(0, 1);
  const adimlar = parcaninAdimlari(ciSiraAdimlari(dosyalar, (y) => existsSync(resolve(kok, y)), tohum, dosyaBulucu(kok)), parcaOku(process.argv[2]));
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
