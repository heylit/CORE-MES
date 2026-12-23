import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Browser, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { robotAyariOku } from '../ayar.ts';
import { KosuKaydi } from '../kayit.ts';
import { cihazAc, sayfaAc } from '../tiklama/ekran.ts';
import { planlamaKaydiAc, terminaldeEmir, tesisGunu, tesisKur, yetkinlikVer } from '../tiklama/hazirlik.ts';
import { istemciAc } from '../tiklama/istemci.ts';
import { hatayiYorumla } from '../tiklama/sahne.ts';
import { altTohum, rastgeleUret } from '../tohum.ts';
import type { Hesap } from '../../hesaplar.ts';
import { ISLER } from './isler.ts';
import { artanlar, duzelenler, sayfaKusurlari, yeniKusurlar } from './kurallar.ts';
import type { Bulgu, Taban } from './kurallar.ts';
import { acilmamaNedeni, gorunenAlandaMi, olc } from './olcum.ts';
import { BOYLAR, HEPSI, SAYFALAR, olculecekSayfalar } from './sayfalar.ts';
import type { Boy } from './sayfalar.ts';
import { TABAN } from './taban.ts';

const DEPO_KOKU = fileURLToPath(new URL('../../../', import.meta.url));
const TUR_SURESI = 15 * 60_000;
const ESZAMANLI = 4;
const KISA: readonly Boy[] = ['dik-360', 'tablet-yan'];

function calisanSurum(): string | null {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: DEPO_KOKU, encoding: 'utf8' }).trim(); } catch { return null; }
}

async function sirayla<T>(isler: readonly T[], kos: (is: T) => Promise<void>): Promise<void> {
  const kalan = [...isler];
  await Promise.all(Array.from({ length: ESZAMANLI }, async () => {
    for (let is = kalan.shift(); is !== undefined; is = kalan.shift()) await kos(is);
  }));
}

async function dinsin(sayfa: Page): Promise<void> {
  await sayfa.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => { /* uzun yoklama yapan ekran networkidle'a varmaz */ });
  await sayfa.waitForTimeout(500);
}

async function tur(ad: 'kisa' | 'uzun', { playwright, browser }: { playwright: PlaywrightWorkerArgs['playwright']; browser: Browser }): Promise<void> {
  const ayar = robotAyariOku(process.env, DEPO_KOKU);
  const boylar = ad === 'kisa' ? KISA : HEPSI;
  const kayit = new KosuKaydi({
    kok: ayar.sonucKlasoru, kosuId: `telefon-${ad}-${new Date().toISOString().replace(/[:.]/g, '-')}`, taban: calisanSurum(), tohum: ayar.tohum, gunSayisi: 1,
    roller: ['telefon'], senaryolar: boylar.map(String), model: { kip: 'kapali', ustSinir: 0 },
  });
  console.log(`Koşu klasörü: ${kayit.klasor}`);
  const asamalar = ad === 'kisa' ? ['işler'] : ['işler', 'sayfalar'];
  kayit.ilerlemeKur(Object.fromEntries(asamalar.map((a) => [a, 1])));
  kayit.gunBasladi(1);
  const bulunan: Bulgu[] = [];
  const olculen = new Set<string>();
  const bugunku: Taban = { kusurlar: [], kucuk: {}, dokunus: {} };

  const cihaz = async (boy: Boy, hesap: Hesap, istasyon: string) => {
    const c = await cihazAc(browser, hesap, { viewport: BOYLAR[boy], isMobile: true, hasTouch: true, istasyon });
    await c.baglam.addInitScript(() => {
      addEventListener('click', (o) => { if (o.isTrusted) sessionStorage.setItem('tur:dokunus', String(Number(sessionStorage.getItem('tur:dokunus') ?? 0) + 1)); }, true);
    });
    return c;
  };
  const yaz = async (sayfa: Page, hesap: Hesap, boy: Boy, yer: string, bulgular: readonly Bulgu[], sureMs: number): Promise<void> => {
    bulunan.push(...bulgular);
    olculen.add(yer);
    const yeni = yeniKusurlar(bulgular, TABAN);
    const kirmizi = yeni.some((b) => b.tur === 'kirmizi');
    const ek = yeni.length === 0 ? [] : [kayit.ek(`${yer}.png`, await sayfa.screenshot())];
    kayit.adim({ gun: 1, rol: hesap, senaryo: boy, adim: yer, tur: 'ekran', sonuc: kirmizi ? 'dustu' : 'gecti', sureMs, yontem: null, yol: null, beklenen: null, gelen: null, ileti: yeni.length === 0 ? null : yeni.map((b) => `${b.tur === 'sari' ? 'uyarı: ' : ''}${b.ileti}`).join('; '), ek });
    for (const b of yeni) console.log(`${b.tur === 'kirmizi' ? 'KIRMIZI' : 'SARI'} ${yer}: ${b.ileti}`);
  };
  const denenmedi = async (sayfa: Page, hesap: Hesap, boy: Boy, yer: string, h: unknown): Promise<void> => {
    const karar = hatayiYorumla(h);
    console.log(`DENENMEDI ${yer}: ${karar.ileti}`);
    const resim = await sayfa.screenshot({ timeout: 5_000 }).catch(() => null);
    kayit.adim({ gun: 1, rol: hesap, senaryo: boy, adim: yer, tur: 'ekran', sureMs: 0, yontem: null, yol: null, ek: resim === null ? [] : [kayit.ek(`${yer}.png`, resim)], ...karar });
  };
  // Ekran durulduktan sonra çağrılır.
  const bak = async (sayfa: Page, hesap: Hesap, boy: Boy, yer: string, gorunsun: Readonly<Record<string, string>> = {}): Promise<void> => {
    const bas = Date.now();
    const o = await olc(sayfa);
    const gorunmeyen: string[] = [];
    for (const [ne, secici] of Object.entries(gorunsun)) if (!await gorunenAlandaMi(sayfa, secici)) gorunmeyen.push(ne);
    bugunku.kucuk[yer] = o.kucuk;
    await yaz(sayfa, hesap, boy, yer, [...sayfaKusurlari(yer, o, gorunmeyen), ...artanlar('kucuk', yer, o.kucuk, TABAN)], Date.now() - bas);
  };

  const i = istemciAc(playwright);
  try {
    // Her boyun kendi tezgâhı ve işi vardır: aynı işi iki cihaz birden saymaz.
    const bugun = tesisGunu();
    const k = { i, bugun, r: rastgeleUret(altTohum(ayar.tohum, 1, `telefon-${ad}`)) };
    const tesisler = [];
    for (const boy of boylar) tesisler.push({ boy, tesis: await tesisKur(k) });
    await yetkinlikVer(i, tesisler.map((t) => t.tesis));
    await planlamaKaydiAc(i, bugun);
    for (const t of tesisler) await terminaldeEmir(k, t.tesis, 10);

    await sirayla(tesisler.flatMap((t) => ISLER.map((is) => ({ ...t, is }))), async ({ boy, tesis, is }) => {
      const c = await cihaz(boy, is.hesap, tesis.torna.kod);
      const yer = `${boy} ${is.ad}`;
      try {
        await is.kos(c.sayfa, async (durak, gorunsun) => { await dinsin(c.sayfa); await bak(c.sayfa, is.hesap, boy, `${yer} ${durak}`, gorunsun); });
        const dokunus = await c.sayfa.evaluate(() => Number(sessionStorage.getItem('tur:dokunus') ?? 0));
        bugunku.dokunus[yer] = dokunus;
        await yaz(c.sayfa, is.hesap, boy, `${yer} dokunuş`, artanlar('dokunus', yer, dokunus, TABAN), 0);
      } catch (h) {
        await denenmedi(c.sayfa, is.hesap, boy, yer, h);
      } finally { await c.baglam.close(); }
    });
    kayit.senaryoBitti('işler');

    if (ad === 'uzun') {
      await sirayla(tesisler.flatMap((t) => SAYFALAR.map((s) => ({ ...t, hesap: s.hesap, yollar: olculecekSayfalar(t.boy, s) }))), async ({ boy, tesis, hesap, yollar }) => {
        const c = await cihaz(boy, hesap, tesis.torna.kod);
        try {
          for (const yol of yollar) {
            const yer = `${boy} ${hesap.replace('ornek.', '')} ${yol}`;
            try {
              await sayfaAc(c.sayfa, yol);
              await dinsin(c.sayfa);
              const neden = await acilmamaNedeni(c.sayfa);
              if (neden !== null) throw new Error(`sayfa açılmadı: ${neden}`);
              await bak(c.sayfa, hesap, boy, yer);
            } catch (h) { await denenmedi(c.sayfa, hesap, boy, yer, h); }
          }
        } finally { await c.baglam.close(); }
      });
    }
    if (ad === 'uzun') kayit.senaryoBitti('sayfalar');
    for (const eski of duzelenler(bulunan, olculen, TABAN)) console.log(`ARTIK YOK, tabandan silin: ${eski}`);
    kayit.bitir('bitti');
  } catch (h) {
    kayit.bitir('durdu', h instanceof Error ? h.message : String(h));
    throw h;
  } finally { await i.kapat(); }
  bugunku.kusurlar = bulunan.filter((b) => b.tur === 'kirmizi').map((b) => b.anahtar).sort();
  writeFileSync(join(kayit.klasor, 'taban.json'), JSON.stringify(bugunku, null, 1));
  const { sayac } = kayit.ozet;
  console.log(`Geçti ${String(sayac.gecti)}, düştü ${String(sayac.dustu)}, denenmedi ${String(sayac.denenmedi)}`);
  expect({ dustu: sayac.dustu, denenmedi: sayac.denenmedi }).toEqual({ dustu: 0, denenmedi: 0 });
}

test('kısa telefon turu', async ({ playwright, browser }) => { test.setTimeout(TUR_SURESI); await tur('kisa', { playwright, browser }); });
test('uzun telefon turu', async ({ playwright, browser }) => { test.setTimeout(TUR_SURESI); await tur('uzun', { playwright, browser }); });
