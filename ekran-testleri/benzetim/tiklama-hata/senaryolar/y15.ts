import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { EskimisSenaryo, SayiHatasi, bekleGorunsun, sayfaAc } from '../../tiklama/ekran.ts';
import { terminaldeEmir } from '../../tiklama/hazirlik.ts';
import { HAZIRLIK_ADIMI } from '../../tiklama/sahne.ts';
import type { TiklamaSenaryosu } from '../../tiklama/sahne.ts';
import { TELEFON } from '../telefon.ts';
import { yerlesimKusurlari } from '../yerlesim.ts';

const GEZ = 'Menüdeki her sayfa açılır, ölçülür', SON = 'Ekran hatası yok';
const ANA = 'main.tc-kabuk-icerik';
const AYNI_ANDA = 3, EN_AZ_SAYFA = 20;
// Ekran kartı olmayan makinede atölyenin 3D sayfaları bütün çekirdekleri alır, yandaki sayfa 13 saniyeye kadar açılmaz.
// Bu tur yerleşimi ölçer, hızı robot turu ölçer.
const ACMA_SURESI = 60_000;

async function sayfaOlc(s: Page, yol: string): Promise<string[]> {
  await sayfaAc(s, yol, ACMA_SURESI);
  await bekleGorunsun(yol, s.locator(ANA), 30_000);
  // Sayfa kendi isteklerini bitirince ölçülür; canlı yenilenen sayfa hiç susmaz, o yüzden süre sınırlıdır.
  await s.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => undefined);
  return (await yerlesimKusurlari(s)).map((k) => `${yol}: ${k}`);
}

const y15 = (ad: string, genislik: string, ek: object): TiklamaSenaryosu => ({
  ad, baslik: `${genislik} genişlikte her sayfada tek kaydırma, örtülen ya da taşan düğme yok (4802, 4834)`, tesis: 1,
  adimlar: [GEZ, SON],
  async kos(s) {
    const yollar = new Set<string>();
    let sayfalar!: Page[];
    await s.adim(HAZIRLIK_ADIMI, async () => {
      // Listeler boşken taşmaz: siparişi, emri, planı ve stoğu olan bir iş önce kurulur.
      const { parca } = await terminaldeEmir(s.k, s.tesis, 4);
      await s.k.i.yaz('ornek.satinalma', '/satin-alma-katalogu/kaydet', { id: randomUUID(), malzemeNo: parca.hammaddeNo, ozellik: 'ORN çap 40', notlar: '', takmaAdlari: [], surum: null });
      sayfalar = await Promise.all(Array.from({ length: AYNI_ANDA }, async () => (await s.cihaz('ornek.yonetici', ek)).sayfa));
      const ilk = sayfalar[0] as Page;
      await sayfaAc(ilk, '/');
      await bekleGorunsun('Ana içerik', ilk.locator(ANA), 30_000);
      for (const yol of await baglantilar(ilk, '.tc-kabuk-menu a[href^="/"]')) yollar.add(yol);
      if (yollar.size < EN_AZ_SAYFA) throw new EskimisSenaryo(`Ana menüde yalnız ${String(yollar.size)} sayfa bulundu`);
    });
    await s.adim(GEZ, async () => {
      const kusurlar: string[] = [];
      const sira = [...yollar];
      await Promise.all(sayfalar.map(async (p) => {
        for (let yol = sira.shift(); yol !== undefined; yol = sira.shift()) {
          kusurlar.push(...await sayfaOlc(p, yol));
          for (const alt of await altSayfalar(p)) if (!yollar.has(alt)) { yollar.add(alt); sira.push(alt); }
        }
      }));
      console.log([`${ad}: ${String(yollar.size)} sayfa, ${String(kusurlar.length)} kusur`, ...kusurlar].join('\n  '));
      if (kusurlar.length > 0) throw new SayiHatasi(kusurlar.join('; '), '0 kusur', `${String(kusurlar.length)} kusur, ${String(yollar.size)} sayfa`);
    });
    await s.adim(SON, () => { s.hataYok(); return Promise.resolve(); });
  },
});

export const y15Genis = y15('Y15', '1280', { viewport: { width: 1280, height: 800 } });
export const y15Dar = y15('Y15D', '360', { ...TELEFON, viewport: { width: 360, height: 780 } });

const baglantilar = (p: Page, secici: string): Promise<string[]> =>
  p.locator(secici).evaluateAll((l) => l.map((a) => new URL((a as HTMLAnchorElement).href).pathname));

// Sayfanın ikinci menüsündeki bölümler; kayıt sayfaları (sonu numara) gezilmez.
const altSayfalar = async (p: Page): Promise<string[]> => (await baglantilar(p, 'nav:not(.tc-kabuk-menu):not(.tc-kabuk-alt) a[href^="/"]')).filter((y) => !/\d+$/.test(y));
