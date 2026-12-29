import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';
import type { Browser, PlaywrightWorkerArgs } from '@playwright/test';
import { robotAyariOku } from '../ayar.ts';
import { denetciAc } from '../denetci/denetci.ts';
import { kopmalariOku } from '../denetci/lot-kopmalari.ts';
import { denetle } from '../denetci/robot-adimi.ts';
import { KosuKaydi } from '../kayit.ts';
import { LOTLU_KOSU, LOT_AYARI_YOLU, kopmaSatiriYaz, lotSatiriYaz, lotSayisi, sayilanIsler } from '../lot-akisi.ts';
import { altTohum, rastgeleUret } from '../tohum.ts';
import { planlamaKaydiAc, tesisGunu, tesisKur, yetkinlikVer } from './hazirlik.ts';
import { istemciAc } from './istemci.ts';
import { Sahne } from './sahne.ts';
import type { TiklamaSenaryosu } from './sahne.ts';
import { senaryoSec, sinirli } from './tur.ts';

const DEPO_KOKU = fileURLToPath(new URL('../../../', import.meta.url));
const SENARYO_SURESI = 8 * 60_000;

export function taban(): string | null {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: DEPO_KOKU, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

export const TUR_SURESI = 20 * 60_000;

// Bir tur tek test ve tek kayıttır; senaryolar kendi tesisleriyle aynı anda koşar. `lotSenaryolari` yalnız TMIV2_ROBOT_LOT_AKISI=1 iken katılır.
export async function turuKos(senaryolar: readonly TiklamaSenaryosu[], { playwright, browser, lotSenaryolari = [] }: { playwright: PlaywrightWorkerArgs['playwright']; browser: Browser; lotSenaryolari?: readonly TiklamaSenaryosu[] }): Promise<void> {
  const ayar = robotAyariOku(process.env, DEPO_KOKU);
  const { lotAkisi } = ayar;
  const secilen = senaryoSec(lotAkisi ? [...lotSenaryolari, ...senaryolar] : senaryolar, process.env['TMIV2_ROBOT_SENARYO']);
  const kosuId = `${lotAkisi ? LOTLU_KOSU : ''}tiklama-${new Date().toISOString().replace(/[:.]/g, '-')}-t${String(ayar.tohum)}`;
  const kayit = new KosuKaydi({
    kok: ayar.sonucKlasoru, kosuId, taban: taban(), tohum: ayar.tohum, gunSayisi: 1, roller: ['tiklama'], senaryolar: secilen.map((s) => s.ad), model: { kip: 'kapali', ustSinir: 0 },
  });
  kayit.ilerlemeKur(Object.fromEntries(secilen.map((s) => [s.ad, 1])));
  console.log(`Koşu klasörü: ${kayit.klasor}`);
  // Denetçinin kaydı olmayan kuralı raporda "denenmedi" durur ama turu düşürmez: kısa turda geri alma gibi işler hiç yapılmaz.
  let denenmedi = 0;
  const i = istemciAc(playwright);
  const denetci = await denetciAc(process.env);
  try {
    const bugun = tesisGunu();
    if (lotAkisi) await i.yaz('ornek.yonetici', LOT_AYARI_YOLU, { deger: true });
    const eskiler = new Set((await sayilanIsler(denetci.vt)).map((x) => x.id));
    // Yetkinlik bütün olarak yazıldığından tesislerin hepsi önce kurulur.
    const kurulumlar = [];
    for (const senaryo of secilen) {
      // Kodda senaryonun adı da durur: iki senaryo aynı heceleri çekerse kodları çakışmaz. Ad rakamların yerine geçer, kod uzamaz (istasyon kodu en çok 24 karakter).
      // Numara iki hane yazılır: Z2'nin 005'i ile Z20'nin 05'i aynı kodu (Z2005) verirdi.
      const ad = senaryo.ad.replace('Ö', 'O').replace(/\d+$/, (n) => n.padStart(2, '0'));
      const r = rastgeleUret(altTohum(ayar.tohum, 1, senaryo.ad));
      const kurulum = { i, r: { ...r, kod: (tur: string) => r.kod(tur).replace(/\d{5}$/, (n) => ad + n.slice(ad.length)) }, bugun, lotAkisi };
      const tesisler = [];
      for (let n = 0; n < senaryo.tesis; n += 1) tesisler.push(await tesisKur(kurulum));
      kurulumlar.push({ senaryo, kurulum, tesisler });
    }
    await yetkinlikVer(i, kurulumlar.flatMap((k) => k.tesisler));
    await planlamaKaydiAc(i, bugun);
    const denenmeyenler = await Promise.all(kurulumlar.map(async ({ senaryo, kurulum, tesisler }) => {
      const sahne = new Sahne({ senaryo, kayit, tarayici: browser, playwright, kurulum, tesisler });
      if (!await sinirli(sahne.kos(), SENARYO_SURESI)) await sahne.kapat(`süre doldu (${String(SENARYO_SURESI / 60_000)} dk)`);
      kayit.senaryoBitti(senaryo.ad);
      return sahne.denenmedi;
    }));
    denenmedi = denenmeyenler.reduce((a, b) => a + b, 0);
    await denetle({ kayit, denetci, gun: 1, an: 'her-adim' });
    if (lotAkisi) {
      lotSatiriYaz(kayit, { gun: 1, rol: 'tiklama', ne: 'iş', sayi: lotSayisi((await sayilanIsler(denetci.vt)).filter((x) => !eskiler.has(x.id))) });
      kopmaSatiriYaz(kayit, { gun: 1, rol: 'tiklama', sayilar: (await kopmalariOku(denetci.vt, { haricler: [...eskiler] })).sayilar });
    }
    kayit.bitir('bitti');
  } catch (h) {
    kayit.bitir('durdu', h instanceof Error ? h.message : String(h));
    throw h;
  } finally {
    await denetci.kapat();
    await i.kapat();
  }
  const { sayac } = kayit.ozet;
  console.log(`Geçti ${String(sayac.gecti)}, düştü ${String(sayac.dustu)}, denenmedi ${String(sayac.denenmedi)} (senaryolarda ${String(denenmedi)})`);
  expect({ dustu: sayac.dustu, denenmedi }).toEqual({ dustu: 0, denenmedi: 0 });
}
