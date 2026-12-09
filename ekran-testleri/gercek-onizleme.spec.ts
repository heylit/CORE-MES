import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from '@playwright/test';
import { OLCULER, adimDosyasiniDogrula, adimOlcudeMi, bosHarita, gecisEkle, kaynakIsareti, telefonMu, tikAdi } from './onizleme/adim.ts';
import type { AdimDosyasi, Cihaz, Tikla } from './onizleme/adim.ts';
import type { KaynakDosyasi } from './onizleme/denetle.ts';
import { BAGLANTI, gorunumSayfasi } from './onizleme/gorunum.ts';
import { ciktiSilinemezNedeni, kaynakBul } from './onizleme/kaynak.ts';
import { goruntuAl } from './onizleme/snap.ts';
import { ADRES, test, yazi130 } from './ortak.ts';
import type { Hesap } from './ortak.ts';
import { CALISMA_KLASORU } from './yollar.ts';

// Gerçek uygulamadan ön izleme (4252; yol tarifi DEVIR kurulum/onizleme.md). Çalışan kopya güncel main + dala girmeyen
// prototip; adım dosyası ekranı açar, tıklar, yazar. Her adımda beş ölçü resim, 1280x800 ve 360'ta tıklanır görüntü.
// resim.spec.ts gibi istek dosyayla gelir; dosya yoksa test doğmaz, CI'da ve olağan ekran koşusunda hiç test yoktur.
//   echo '{"adimlar":"/mnt/project-files/<kart>/onizleme/adimlar.mjs","klasor":"/mnt/project-files/<kart>/onizleme/cikti"}' > /tmp/tmiv2-ekran/onizleme.json
//   npx playwright test -c ekran-testleri gercek-onizleme.spec.ts --project g1280
//   node ekran-testleri/onizleme/denetle.ts /mnt/project-files/<kart>/onizleme/cikti
const ISTEK = join(CALISMA_KLASORU, 'onizleme.json');
const istek = existsSync(ISTEK) ? JSON.parse(readFileSync(ISTEK, 'utf8')) as { adimlar?: unknown; klasor?: unknown; hesap?: unknown } : {};
const adimYolu = typeof istek.adimlar === 'string' ? istek.adimlar : '';
const klasor = typeof istek.klasor === 'string' ? istek.klasor : '';
// Hesap testten önce bilinmeli (oturum çerezi); adım dosyasındaki hesap istek dosyasına da yazılır.
const hesap = (typeof istek.hesap === 'string' ? istek.hesap : 'ornek.yonetici') as Hesap;

test.use({ hesap });

// Bulunamayan öğe 30 dakikalık test süresini beklemesin; hata adımın ve ölçünün adını söyler.
const ARAMA_MS = 10_000;

async function tikla(sayfa: Page, t: Tikla, yer: string): Promise<string> {
  const kok = t.icinde === undefined ? sayfa : sayfa.locator(t.icinde);
  const oge = kok.getByRole(t.rol as Parameters<Page['getByRole']>[0], { name: t.ad, exact: t.tam ?? true }).nth(t.sira ?? 0);
  // Görüntüdeki bağlantı betiğinin (gorunum.ts BAGLANTI) bulacağı öğenin adı: tıklanan öğenin en yakın tıklanır atası.
  await oge.waitFor({ timeout: ARAMA_MS }).catch(() => {
    throw new Error(`${yer}: ${t.rol} "${t.ad}" bulunamadı${t.sira === undefined ? '' : ` (sıra ${String(t.sira)})`}; telefonda başka biçimdeyse tiklaTelefon verin`);
  });
  const ad = await oge.evaluate((e) => {
    const d = e.closest('button,a,input,select,textarea,tr,label,[role=button],[role=menuitem],[role=tab],[role=option]') ?? e;
    return [d.getAttribute('aria-label'), d.textContent] as const;
  });
  await oge.click();
  return tikAdi(ad[0], ad[1]);
}

const anlik = (a: string): string => a.replace(/[^a-z0-9-]+/gi, '-');

test.describe('gerçek uygulamadan ön izleme', () => {
  test.afterAll(() => { rmSync(ISTEK, { force: true }); });

  // İstek yokken test atlanır ama doğar: yalnız bu dosya koşulunca (teslim-denetle --vt) "test bulunamadı" kırmızısı çıkmasın.
  test('adım dosyası beş ölçüde', async ({ page }, bilgi) => {
    // Ölçüleri test kendisi kurar; tek projede koşması yeter.
    test.skip(adimYolu === '' || klasor === '' || bilgi.project.name !== 'g1280', 'onizleme.json yok ya da g1280 dışı proje');
    test.setTimeout(30 * 60_000);
    const modul = await import(pathToFileURL(resolve(adimYolu)).href) as { default?: unknown };
    const hatalar = adimDosyasiniDogrula(modul.default);
    if (hatalar.length > 0) throw new Error(`adım dosyası:\n- ${hatalar.join('\n- ')}`);
    const d = modul.default as AdimDosyasi;
    if (d.hesap !== undefined && d.hesap !== hesap) throw new Error(`adım dosyası hesap "${d.hesap}" istiyor; onizleme.json'a "hesap":"${d.hesap}" yazın`);

    const kaynak = kaynakBul(resolve(import.meta.dirname, '..'));
    const isaret = kaynakIsareti(kaynak.main, kaynak.diffSha);
    const resim = join(klasor, 'resim');
    const goruntu = join(klasor, 'goruntu');
    const silinemez = ciktiSilinemezNedeni(klasor);
    if (silinemez !== null) throw new Error(silinemez);
    rmSync(klasor, { recursive: true, force: true });
    mkdirSync(resim, { recursive: true });
    mkdirSync(goruntu, { recursive: true });
    writeFileSync(join(klasor, 'prototip.diff'), kaynak.diff);

    const harita = bosHarita();
    const css: string[] = [];
    const onbellek = new Map<string, string>();
    for (const o of OLCULER) {
      const sayfa = await page.context().newPage();
      sayfa.setDefaultTimeout(ARAMA_MS);
      // %130 yazı ilk çizimden önce gelmeli (yazi130).
      if (o.yazi) await yazi130(sayfa);
      await sayfa.setViewportSize({ width: o.width, height: o.height });
      for (const s of d.sahte ?? []) {
        await sayfa.route(s.yol, async (r) => {
          if (s.yontem !== undefined && r.request().method() !== s.yontem.toUpperCase()) { await r.fallback(); return; }
          await r.fulfill({ status: s.durum ?? 200, json: s.json });
        });
      }
      const cihaz: Cihaz | null = o.cihaz;
      for (const akis of d.akislar) {
        await sayfa.goto(ADRES + akis.yol, { waitUntil: 'domcontentloaded' });
        await sayfa.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => { /* uzun yoklama yapan ekran networkidle'a varmaz */ });
        let onceki: string | null = null;
        for (const a of akis.adimlar) {
          const burada = adimOlcudeMi(a, o.ad);
          let tik = a.tik ?? '';
          const t = telefonMu(o.ad) ? a.tiklaTelefon ?? a.tikla : a.tikla;
          if (t !== undefined) tik = await tikla(sayfa, t, `${o.ad} ${a.ad}`);
          if (a.eylem !== undefined) await a.eylem(sayfa, o.ad);
          await sayfa.waitForTimeout(a.bekleMs ?? 400);
          if (!burada) continue;
          await sayfa.screenshot({ path: join(resim, `${o.ad}-${a.ad}.png`) });
          if (cihaz !== null) {
            const g = await goruntuAl(sayfa, isaret, onbellek);
            for (const c of g.css) if (!css.includes(c)) css.push(c);
            writeFileSync(join(goruntu, `${anlik(a.ad)}${cihaz === 'telefon' ? '-360' : ''}.html`), g.html);
            if (onceki !== null) gecisEkle(harita, cihaz, onceki, tik, a.ad);
            onceki = a.ad;
          }
        }
      }
      await sayfa.close();
    }

    const adimlar = d.akislar.flatMap((x) => x.adimlar);
    writeFileSync(join(goruntu, 'app.css'), css.join('\n'));
    writeFileSync(join(goruntu, 'baglanti.js'), BAGLANTI);
    writeFileSync(join(goruntu, 'index.html'), gorunumSayfasi(d.baslik, isaret, adimlar.map((a) => ({
      ad: a.ad, ipucu: a.ipucu ?? '', masaustu: adimOlcudeMi(a, '1280x800'), telefon: adimOlcudeMi(a, '360'),
    })), harita));
    const k: KaynakDosyasi = { baslik: d.baslik, main: kaynak.main, diffSha: kaynak.diffSha, adimlar: adimlar.map((a) => ({ ad: a.ad, olculer: OLCULER.map((x) => x.ad).filter((x) => adimOlcudeMi(a, x)) })) };
    writeFileSync(join(klasor, 'kaynak.json'), `${JSON.stringify(k, null, 2)}\n`);
  });
});
