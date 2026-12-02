import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pakettekiOzet } from '../sunucu/moduller/logo/disari.ts';
import {
  bekle, tekKosu, yardimciYenile, yenilemeDefteri, type TekKosuGirdisi, type YardimciGuncellemeSonucu, type YenilemeDefteri,
} from './logo-yardimcisi-guncelle.ts';

// 4148: canlıdaki güncelleyici ilk kurulum klasörünün kodudur ve elle yenilenmedikçe eski kalır; paket sonrası yardımcı yenilemesini
// (4110) taşımayabilir. Bu adım yeni sürümün kendi kodundan, sürüm ilk açıldığında arka planda koşar (tetik: logo-yardimci-ilk-gecis-tetik.ts).
// Tek önkoşul .env'deki iki değişken ve başlatma betiğinin gösterge dosyasını okumasıdır (kurulum/logo-yardimcisi.md). Yardımcının özeti
// paketteki özetle aynıysa hiçbir şey yapılmaz; yardımcı kapatılmaz. Kilit, gün sınırı ve kayıt paket sonrası adımla ortaktır (tekKosu).
const DEGISKENLER = ['TMIV2_LOGO_YARDIMCI_KURULUM', 'TMIV2_LOGO_YARDIMCI_BASLAT'] as const;

export interface AcilisDisi {
  env: Readonly<Record<string, string | undefined>>;
  platform: string;
  surumKlasoru: string;
  surum: string;
  defter: YenilemeDefteri;
  ozet(kaynak: string): Promise<string | null>;
  yenile(ozet: string | null): Promise<YardimciGuncellemeSonucu>;
  simdi(): Date;
  bekle: TekKosuGirdisi['bekle'];
}

export async function acilisYenilemesi(d: AcilisDisi): Promise<YardimciGuncellemeSonucu> {
  if (d.platform !== 'win32') return { sonuc: 'atlandi', ileti: 'Logo yardımcısı yalnız Windows\'ta yenilenir.' };
  const eksik = DEGISKENLER.filter((a) => (d.env[a]?.trim() ?? '') === '');
  const ozet = await d.ozet(join(d.surumKlasoru, 'araclar', 'logo-yardimcisi') + sep);
  if (eksik.length > 0) {
    // Kilit ve gün sınırı gerekmez: hiçbir dosyaya ve yardımcıya dokunulmaz, yalnız neden ekrana ve günlüğe yazılır.
    const s: YardimciGuncellemeSonucu = { sonuc: 'atlandi', ileti: `Değişken yok: ${eksik.join(', ')} .env'de tanımlı değil; yardımcı yenilenmedi (kurulum/logo-yardimcisi.md).` };
    await d.defter.gunlugeYaz(`Logo yardımcısı (${d.surum}): ${s.sonuc}. ${s.ileti}`).catch(() => undefined);
    const k = await d.defter.kayitOku();
    if (k?.ileti !== s.ileti || k.ozet !== ozet) {
      await d.defter.kayitYaz({ zaman: d.simdi().toISOString(), sonuc: 'atlandi', ileti: s.ileti, surum: d.surum === '' ? null : d.surum, ozet }).catch(() => undefined);
    }
    return s;
  }
  return tekKosu({ defter: d.defter, ozet, surum: d.surum, simdi: () => d.simdi(), bekle: d.bekle }, () => d.yenile(ozet));
}

// Sürüm klasörü adı <yayın>-<commit>; ekranda ve günlükte kısa ad yeter (ilk geçişle aynı kural).
export const surumAdi = (surumKlasoru: string): string => basename(surumKlasoru).slice(0, 7);

const dogrudanKosuyor = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (dogrudanKosuyor) {
  const surumKlasoru = fileURLToPath(new URL('../', import.meta.url)).replace(/[\\/]+$/, '');
  const dizin = process.env['TMIV2_GUNCELLEME_DIZINI']?.trim() ?? '';
  const surum = surumAdi(surumKlasoru);
  if (dizin !== '' && isAbsolute(dizin) && resolve(dirname(surumKlasoru)).toLowerCase() === resolve(dizin, 'surumler').toLowerCase()) {
    const s = await acilisYenilemesi({
      env: process.env, platform: process.platform, surumKlasoru, surum, defter: yenilemeDefteri(dizin),
      ozet: (k) => pakettekiOzet(k),
      yenile: (ozet) => yardimciYenile(process.env, surumKlasoru, surum, { ozet }),
      simdi: () => new Date(), bekle,
    }).catch((hata: unknown) => ({ sonuc: 'hata' as const, ileti: hata instanceof Error ? hata.message : String(hata) }));
    console.log(`${new Date().toISOString()} Logo yardımcısı açılış yenilemesi: ${s.sonuc}. ${s.ileti}`);
  }
}
