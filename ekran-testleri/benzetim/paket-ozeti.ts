import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DUSEN_ADIM_EN_COK, robotSonucuDosyasiSemasi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import type { RobotKosusu, RobotSonucuDosyasi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import { bosKuralMi } from './denetci/robot-adimi.ts';
import { kararVer } from './rapor.ts';
import { DOSYA, adimSatiriOku, kosuOzetiOku } from './sozlesme.ts';
import type { AdimSatiri, KosuOzeti } from './sozlesme.ts';

// Koşu klasörlerinden kurulum paketine giren özet: yalnız sayılar ve düşen adımların adları. İleti, istek, ekran görüntüsü girmez.
const TAM_TUR = 'robot';

export function kosuyuOzetle(ad: string, ozet: KosuOzeti, adimlar: readonly AdimSatiri[]): RobotKosusu {
  // Dar tur denetçinin her kuralına veri üretmez; rapor.ts gibi boş kural yalnız tam turda eksik sayılır.
  const bosKural = ad === TAM_TUR ? 0 : adimlar.filter(bosKuralMi).length;
  const denenmedi = Math.max(0, ozet.sayac.denenmedi - bosKural);
  const kopyalar = Object.values(ozet.ilerleme);
  const dusenler = [...new Set(adimlar.filter((a) => a.sonuc === 'dustu').map((a) => `${a.senaryo} / ${a.adim}`.replace(/\s+/g, ' ').slice(0, 300)))];
  const karar = kararVer(ozet, denenmedi);
  return {
    ad, commit: ozet.taban, bitis: ozet.bitis === null ? null : new Date(ozet.bitis).toISOString(),
    karar: karar === 'gecti' && ozet.sayac.gecti === 0 ? 'denenmedi' : karar,
    gecti: ozet.sayac.gecti, dustu: ozet.sayac.dustu, araSira: ozet.sayac['ara-sira'], denenmedi,
    biten: kopyalar.reduce((t, i) => t + i.biten, 0), beklenen: kopyalar.reduce((t, i) => t + i.beklenen, 0),
    dusenler: dusenler.slice(0, DUSEN_ADIM_EN_COK), dusenAdim: dusenler.length,
  };
}

// `kok`: indirilen koşular, tur başına bir `kosu-<tur>` klasörü (test-gecesi.yml). Aynı turun birden çok koşusunda son başlayan sayılır.
export function paketOzeti(kok: string): RobotSonucuDosyasi {
  const kosular = new Map<string, { baslangic: string; kosu: RobotKosusu }>();
  for (const tur of readdirSync(kok, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.startsWith('kosu-')).map((d) => d.name)) {
    const ad = tur.slice('kosu-'.length);
    const ozetler = readdirSync(join(kok, tur), { recursive: true, encoding: 'utf8' }).filter((y) => basename(y) === DOSYA.ozet);
    for (const yol of ozetler) {
      const klasor = dirname(join(kok, tur, yol));
      const ozet = kosuOzetiOku(readFileSync(join(klasor, DOSYA.ozet), 'utf8'));
      if (typeof ozet === 'string') throw new Error(`${tur}: koşu özeti okunamadı: ${ozet}`);
      const adimlar = readFileSync(join(klasor, DOSYA.adimlar), 'utf8').split('\n').filter((s) => s !== '').map(adimSatiriOku).filter((a): a is AdimSatiri => typeof a !== 'string');
      const onceki = kosular.get(ad);
      if (onceki === undefined || onceki.baslangic < ozet.baslangic) kosular.set(ad, { baslangic: ozet.baslangic, kosu: kosuyuOzetle(ad, ozet, adimlar) });
    }
    if (!kosular.has(ad)) throw new Error(`${tur}: içinde koşu özeti yok`);
  }
  if (kosular.size === 0) throw new Error(`${kok}: "kosu-<tur>" klasörü yok`);
  return robotSonucuDosyasiSemasi.parse({ surum: 1, kosular: [...kosular.values()].map((k) => k.kosu) });
}

// `node ekran-testleri/benzetim/paket-ozeti.ts <klasör>`: özeti yazar; `npm run paket -- --robot <klasör>` bunu çalıştırır.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const kok = process.argv[2];
  if (kok === undefined) throw new Error('Kullanım: node ekran-testleri/benzetim/paket-ozeti.ts <koşu klasörlerinin kökü>');
  console.log(JSON.stringify(paketOzeti(kok), null, 2));
}
