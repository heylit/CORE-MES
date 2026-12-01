import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { paketSonrasiYardimci } from './logo-yardimcisi-guncelle.ts';

// 4110: güncelleyici ilk kurulum klasörünün kodudur ve elle yenilenmedikçe değişmez. Paket kurulup yeni sürüm açıldıktan sonraki
// adımlar bu yüzden yeni sürüm klasöründeki bu dosyadan, ayrı süreçle koşar: bu adımlardaki düzeltme paketle gelir. Yedek, göç ve
// geri alma bilerek ilk kurulumda kalır; burada veritabanına dokunan adım yoktur. Hiçbir hata paketi geri aldırmaz: yalnız günlüğe yazılır.
export async function paketSonrasi(
  env: Readonly<Record<string, string | undefined>>, surumKlasoru: string, surum: string,
  yardimci: typeof paketSonrasiYardimci = paketSonrasiYardimci,
): Promise<string[]> {
  const y = await yardimci(env, surumKlasoru, surum)
    .catch((hata: unknown) => ({ sonuc: 'hata' as const, ileti: hata instanceof Error ? hata.message : String(hata) }));
  return [`Logo yardımcısı: ${y.sonuc}. ${y.ileti}`];
}

// Çağrı: `node --import ./araclar/ortam-yukle.ts araclar/paket-sonrasi.ts <sürüm adı>`, çalışma klasörü yeni sürüm klasörü.
const dogrudanKosuyor = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (dogrudanKosuyor) {
  const surumKlasoru = fileURLToPath(new URL('../', import.meta.url)).replace(/[\\/]+$/, '');
  for (const satir of await paketSonrasi(process.env, surumKlasoru, process.argv[2] ?? '')) console.log(satir);
}
