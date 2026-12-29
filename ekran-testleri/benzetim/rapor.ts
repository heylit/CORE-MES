import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { haritaUclari } from './harita-uclari.ts';
import { kapsamaHesapla, kapsamaTablosu } from './kapsama.ts';
import { bosKuralMi } from './denetci/robot-adimi.ts';
import { kopmaSatiri, lotSayilari } from './lot-akisi.ts';
import { DOSYA, adimSatiriOku, kosuOzetiOku } from './sozlesme.ts';
import type { AdimSatiri, KosuOzeti, Sonuc } from './sozlesme.ts';
import { kapsamSatiri, ozetSatiri, ozetleriBirlestir, turKapsami, turOzeti } from './tur-ozeti.ts';
import type { TurOzeti } from './tur-ozeti.ts';

// Koşunun tek tablosu: ne geçti, ne düştü, ne hiç denenmedi. Koşu klasöründen okur; robot yarıda öldürülse de çalışır.
export type Karar = 'gecti' | 'kaldi' | 'denenmedi' | 'tamamlanmadi';

export interface Rapor {
  karar: Karar;
  metin: string;
}

const KARAR_ADI: Record<Karar, string> = {
  gecti: 'GEÇTİ', kaldi: 'KALDI', denenmedi: 'EKSİK (denenmeyen var)', tamamlanmadi: 'TAMAMLANMADI (koşu yarıda kesildi)',
};
const SATIR_SINIRI = 40;

const hucre = (m: string): string => m.replace(/\s+/g, ' ').replace(/\|/g, '\\|').slice(0, 300);

interface Grup { baslik: string; adet: number; gunler: Set<number>; ornek: AdimSatiri }

// Aynı adım her gün ve kopyada düşer; tabloda bir kez, sayısıyla yazılır.
function grupla(adimlar: readonly AdimSatiri[], sonuc: Sonuc): Grup[] {
  const gruplar = new Map<string, Grup>();
  for (const a of adimlar) {
    if (a.sonuc !== sonuc) continue;
    const baslik = `${a.senaryo} / ${a.adim}`;
    const g = gruplar.get(baslik) ?? { baslik, adet: 0, gunler: new Set<number>(), ornek: a };
    g.adet += 1;
    g.gunler.add(a.gun);
    gruplar.set(baslik, g);
  }
  return [...gruplar.values()].sort((x, y) => y.adet - x.adet || x.baslik.localeCompare(y.baslik));
}

function tablo(baslik: string, gruplar: readonly Grup[]): string[] {
  if (gruplar.length === 0) return [];
  return [
    '', `### ${baslik} (${String(gruplar.length)})`, '', '| Adım | Kaç kez | Beklenen | Gelen | İleti |', '| --- | --- | --- | --- | --- |',
    ...gruplar.slice(0, SATIR_SINIRI).map((g) =>
      `| ${hucre(g.baslik)} | ${String(g.adet)} (${String(g.gunler.size)} gün) | ${hucre(g.ornek.beklenen ?? '-')} | ${hucre(g.ornek.gelen ?? '-')} | ${hucre(g.ornek.ileti ?? '')} |`),
    ...(gruplar.length > SATIR_SINIRI ? [`| ... ${String(gruplar.length - SATIR_SINIRI)} satır daha |  |  |  |  |`] : []),
  ];
}

// Dar bir tur, denetçinin bütün kurallarına veri üretmez. Bu seçenekle yalnız kaydı olmayan denetçi kuralı kararı bozmaz; tabloda yine görünür.
export interface RaporSecenegi { bosKuralSerbest?: boolean }
const BOS_KURAL_SECENEGI = '--bos-kural-serbest';

export function kararVer(ozet: KosuOzeti, denenmeyen: number = ozet.sayac.denenmedi): Karar {
  const yarim = Object.values(ozet.ilerleme).some((i) => i.biten < i.beklenen) || Object.keys(ozet.ilerleme).length === 0;
  if (ozet.durum !== 'bitti' || yarim) return 'tamamlanmadi';
  if (ozet.sayac.dustu > 0) return 'kaldi';
  return denenmeyen > 0 ? 'denenmedi' : 'gecti';
}

export function raporYaz(ozet: KosuOzeti, adimlar: readonly AdimSatiri[], { bosKuralSerbest = false }: RaporSecenegi = {}): Rapor {
  const bosKural = bosKuralSerbest ? adimlar.filter(bosKuralMi).length : 0;
  const karar = kararVer(ozet, ozet.sayac.denenmedi - bosKural);
  const s = ozet.sayac;
  const yarim = Object.entries(ozet.ilerleme).filter(([, i]) => i.biten < i.beklenen);
  const lot = lotSayilari(adimlar);
  const kopma = kopmaSatiri(adimlar);
  const lotMetni = lot === null ? '' : ([[lot.dizi, 'dizi'], [lot.is, 'iş']] as const).flatMap(([x, ne]) => (x === null ? [] : [`${String(x[1])} ${ne} içinde ${String(x[0])}`])).join(', ');
  const metin = [
    `## Test robotu: ${KARAR_ADI[karar]}`, '',
    `Sürüm ${ozet.taban ?? 'bilinmiyor'}, tohum ${String(ozet.tohum)}, gün ${String(ozet.gun)}/${String(ozet.gunSayisi)}, koşu ${ozet.kosuId}.`,
    ...(lot === null ? [] : ['', `Üretim lotuyla yürüyen: ${lotMetni}.`]),
    ...(kopma === null ? [] : ['', `Lotun kaybolduğu yerler: ${kopma.metin}.`]),
    ...(ozet.ileti === null ? [] : ['', `Durma nedeni: ${hucre(ozet.ileti)}`]), '',
    '| Geçti | Düştü | Ara sıra | Denenmedi | Bağlanmamış |', '| --- | --- | --- | --- | --- |',
    `| ${String(s.gecti)} | ${String(s.dustu)} | ${String(s['ara-sira'])} | ${String(s.denenmedi)} | ${String(s.baglanmamis)} |`,
    ...(yarim.length === 0 ? [] : ['', '### Bitmeyen senaryolar', '', ...yarim.map(([ad, i]) => `- ${ad}: ${String(i.beklenen)} kopyadan ${String(i.biten)} bitti, kalanı denenmedi`)]),
    ...tablo('Düşenler', grupla(adimlar, 'dustu')),
    ...tablo('Denenmeyenler', grupla(adimlar, 'denenmedi')),
    ...tablo('Ara sıra düşenler', grupla(adimlar, 'ara-sira')),
    '',
  ].join('\n');
  return { karar, metin };
}

const KOSU_ZAMANI = /\d{4}-\d{2}-\d{2}T[\d-]+Z/;
// Koşu adından zamanı ve tohumu çıkarınca türü kalır: robotta boş, turda `tiklama`, zorlamada `zorlama-<kip>`.
const kosuTuru = (ad: string): string => ad.replace(KOSU_ZAMANI, '').replace(/-t\d+$/, '');
const kosuZamani = (ad: string): string => KOSU_ZAMANI.exec(ad)?.[0] ?? ad;

// Kökteki her türün son koşusu. Türler ayrı okunur: yeşil bir tur, aynı köke yazan kırmızı robotu örtmez.
export function sonKosular(kok: string): string[] {
  let adlar: string[];
  try {
    adlar = readdirSync(kok, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
  const sonlar = new Map<string, string>();
  for (const ad of adlar.sort((a, b) => kosuZamani(a).localeCompare(kosuZamani(b)))) sonlar.set(kosuTuru(ad), ad);
  return [...sonlar.values()].sort((a, b) => kosuTuru(a).localeCompare(kosuTuru(b)));
}

export function kosuOku(klasor: string): { ozet: KosuOzeti; adimlar: AdimSatiri[]; izler: string[] } {
  const ozet = kosuOzetiOku(readFileSync(join(klasor, DOSYA.ozet), 'utf8'));
  if (typeof ozet === 'string') throw new Error(`Koşu özeti okunamadı: ${ozet}`);
  const adimlar = readFileSync(join(klasor, DOSYA.adimlar), 'utf8').split('\n').filter((s) => s !== '')
    .map(adimSatiriOku).filter((a): a is AdimSatiri => typeof a !== 'string');
  const istekler = join(klasor, DOSYA.istekler);
  return { ozet, adimlar, izler: existsSync(istekler) ? readFileSync(istekler, 'utf8').split('\n').filter((s) => s !== '') : [] };
}

export function klasordenRapor(klasor: string, secenek: RaporSecenegi = {}): Rapor {
  const { ozet, adimlar } = kosuOku(klasor);
  return raporYaz(ozet, adimlar, secenek);
}

// Makinece okunan satırlar (`tur-ozeti.ts`); kapsam yalnız istek kaydı tutan turda vardır.
async function klasordenOzet(klasor: string, bosKuralSerbest: boolean): Promise<{ ozet: TurOzeti; kapsam: string[] }> {
  const { ozet, adimlar, izler } = kosuOku(klasor);
  const { karar } = raporYaz(ozet, adimlar, { bosKuralSerbest });
  return {
    ozet: turOzeti(ozet, adimlar, karar, bosKuralSerbest ? bosKuralMi : undefined),
    kapsam: izler.length === 0 ? [] : [kapsamSatiri(turKapsami(ozet, await haritaUclari(), izler))],
  };
}

// Kapsama kararı değiştirmez; okunamazsa nedeni yazılır.
export async function klasordenKapsama(klasor: string): Promise<string> {
  try {
    const izler = readFileSync(join(klasor, DOSYA.istekler), 'utf8').split('\n').filter((s) => s !== '');
    if (izler.length === 0) return '### Kapsama\n\nBu tur istek kaydı tutmadı; kapsama ölçülmedi.\n';
    return kapsamaTablosu(kapsamaHesapla(await haritaUclari(), izler));
  } catch (hata) {
    return `### Kapsama\n\nÖlçülemedi: ${hata instanceof Error ? hata.message.slice(0, 300) : String(hata)}\n`;
  }
}

// `node ekran-testleri/benzetim/rapor.ts <sonuç kökü ya da koşu klasörü> [--bos-kural-serbest]`: her türün son koşusunun raporu; biri
// yeşil değilse çıkış kodu 1.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const kok = process.argv[2];
  if (kok === undefined) throw new Error('Kullanım: node ekran-testleri/benzetim/rapor.ts <sonuç kökü ya da koşu klasörü>');
  const klasorler = existsSync(join(kok, DOSYA.ozet)) ? [kok] : sonKosular(kok).map((ad) => join(kok, ad));
  if (klasorler.length === 0) {
    console.log(`## Test robotu: ${KARAR_ADI.tamamlanmadi}\n\nKoşu klasörü yok: robot hiç başlamadı.`);
    process.exitCode = 1;
  }
  const [bosKuralSerbest, ozetler, kapsamlar]: [boolean, TurOzeti[], string[]] = [process.argv.includes(BOS_KURAL_SECENEGI), [], []];
  for (const klasor of klasorler) {
    let r: Rapor;
    try {
      r = klasordenRapor(klasor, { bosKuralSerbest });
    } catch (hata) {
      r = { karar: 'tamamlanmadi', metin: `## Test robotu: ${KARAR_ADI.tamamlanmadi}\n\nKoşu ${basename(klasor)} okunamadı: ${hata instanceof Error ? hata.message : String(hata)}` };
    }
    console.log(r.metin);
    console.log(await klasordenKapsama(klasor));
    // Özet yazılamazsa rapor ve kararı değişmez.
    try {
      const { ozet, kapsam } = await klasordenOzet(klasor, bosKuralSerbest);
      ozetler.push(ozet);
      kapsamlar.push(...kapsam);
    } catch (hata) {
      console.error(`Tur özeti yazılamadı: ${hata instanceof Error ? hata.message : String(hata)}`);
    }
    if (r.karar !== 'gecti') process.exitCode = 1;
  }
  // Hata çıktısına basılır: rapor sayfasına karışmaz, GitHub yine açıklama yapar.
  for (const s of [...ozetleriBirlestir(ozetler).map(ozetSatiri), ...kapsamlar]) console.error(s);
}
