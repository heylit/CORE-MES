import { readFileSync } from 'node:fs';
import { test as temel, expect, request } from '@playwright/test';
import type { APIRequestContext, BrowserContext, Frame, Locator, Page } from '@playwright/test';
import { depoYolu, gecerliKarantina, karantinaBul } from '../araclar/karantina.ts';
import type { Hesap, OturumHesabi } from './hesaplar.ts';
import { ADRES, YALITIM, tesisAc } from './yalitim.ts';
import type { Tesis } from './yalitim.ts';
import { oturumDosyasi } from './yollar.ts';

export { expect };
export type { Hesap };

export { ADRES };

// Tarayıcının yazı boyu ayarı %130. Yazı tasarım değişkenleri rem olduğundan kök yazı boyu bütün yazıyı büyütür (4234);
// değişkenleri tek tek ezmek kökü büyütmez ve kullanıcının gerçek ayarını taklit etmez.
export const YAZI_130 = 'html { font-size: 130%; }';
// Kullanıcı ayarı gibi ilk çizimden önce gelir: sonradan eklenen stil, düzeni ilk boyuta göre bırakabilir.
export async function yazi130(page: Page): Promise<void> {
  await page.addInitScript((css) => {
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = css; document.head.append(st); });
  }, YAZI_130);
}

// Widget kişinin ayarıdır, varsayılan kapalıdır. Ayar yalnız bu sayfada açık görünür, hesabın kaydına yazılmaz: aynı hesapla koşan
// öteki testin ilk basışında pencere açılmasın. page.route değil: ağ araya girince Playwright masaüstü penceresinin stil dosyalarını
// yüklemiyor, pencere biçimsiz ölçülür. tercih verilirse sunucunun cevabı yerine geçer.
export async function widgetAcik(hedef: Page | BrowserContext, tercih: Record<string, unknown> = {}): Promise<void> {
  await hedef.addInitScript((ek) => {
    const asil = window.fetch.bind(window);
    window.fetch = async (adres, secenek) => {
      if (typeof adres !== 'string' || !/\/profil\/widget(?:lar|-sec)$/.test(adres)) return asil(adres, secenek);
      const { acik: _, ...govde } = JSON.parse(typeof secenek?.body === 'string' ? secenek.body : '{}') as Record<string, unknown>;
      const cevap = await asil(adres, secenek?.method === 'POST' ? { ...secenek, body: JSON.stringify(govde) } : secenek);
      return cevap.ok ? Response.json({ ...(await cevap.json() as object), acik: true, ...ek }) : cevap;
    };
  }, tercih);
}

// Masaüstü penceresi açabilen tarayıcıda sayfa içi widget paneli yoktur; şeridi ölçen test desteği kaldırır (Firefox, Safari).
export async function masaustuDesteksiz(page: Page): Promise<void> {
  await widgetAcik(page);
  await page.addInitScript(() => { delete (globalThis as { documentPictureInPicture?: unknown }).documentPictureInPicture; });
}

// Cihazın profilini sunucu verir; oturum cevabı Telefon profilindeki gibi süzülmüş gelir.
export async function telefonProfili(page: Page): Promise<void> {
  const acik = ['sayfa.uretim-terminali', 'sayfa.kuyruk', 'sayfa.stok', 'sayfa.formlar'];
  await page.route('**/api/oturum', async (r) => {
    const cevap = await r.fetch();
    const { kullanici } = await cevap.json() as { kullanici: { islemler: string[] } };
    await r.fulfill({ response: cevap, json: { kullanici: { ...kullanici, cihazProfili: 'telefon', islemler: kullanici.islemler.filter((i) => !i.startsWith('sayfa.') || acik.includes(i)) } } });
  });
}

// 4706: malzemesi istasyonda görünmeyen iş kurulumda uyarıyla başlar; kart penceresini sınayan test kuralı bu sayfada Durdurur yapar.
export async function kartsizBaslatmaDurdurur(page: Page): Promise<void> {
  await page.route('**/api/uretim-emirleri/terminal-kurallari', async (r) => {
    const c = await r.fetch();
    const g = await c.json() as { ayarlar: { ayar: { anahtar: string; deger: string } }[] };
    for (const a of g.ayarlar) if (a.ayar.anahtar === 'uretim-emirleri.terminal-kartsiz-baslatma') a.ayar.deger = 'durdur';
    await r.fulfill({ response: c, json: g });
  });
}

// 4843: malzeme alma, gönderme ve isteme düğmeleri önce kontrol kutusunu açar; yazma kutunun son düğmesiyledir.
export const kontrolKutusu = (page: Page): Locator => page.getByRole('dialog').filter({ has: page.getByRole('list', { name: 'Kontrol et' }) }).last();
export async function kontroluOnayla(page: Page): Promise<void> {
  await kontrolKutusu(page).locator('.tc-pencere-alt').getByRole('button').last().click();
}

// 5238: telefonda kısa kayıtta kalan sütunlar "Ayrıntı"da açılır; listenin bütün kayıtları açılır. Geniş ekranda düğme yoktur, sütunlar zaten görünür.
export async function ayrintilariAc(liste: Locator): Promise<void> {
  const dugme = liste.getByRole('button', { name: /^Ayrıntı: / });
  while (await dugme.count() > 0) await dugme.first().click();
}

// Üretim Terminali'nde işin en alttaki adım şeridi. Malzeme görünümünü "et" adımı her zaman açar; "al" tek teslim varken onay sorar.
export const isAdimi = (page: Page, id: 'al' | 'hazirlik' | 'uretim' | 'et'): Locator => page.locator(`.tc-akis [data-adim="${id}"]`);
export async function malzemeAc(page: Page): Promise<Locator> {
  await isAdimi(page, 'et').click({ timeout: 15_000 });
  const gorunum = page.locator('.tc-ay1-malzeme').filter({ visible: true });
  await gorunum.waitFor();
  return gorunum;
}
export async function malzemeKapat(page: Page): Promise<void> {
  // Panelin sığmadığı pencerede görünüm şeridi de örten penceredir.
  const pencere = page.getByRole('dialog').filter({ visible: true });
  if (await pencere.count() > 0) await pencere.last().getByRole('button', { name: 'Kapat', exact: true }).first().click();
  await isAdimi(page, 'uretim').click();
  await page.locator('.tc-ay1-malzeme').waitFor({ state: 'hidden' });
}

// Sayfa açılırken biriken sorunlar: konsol hatası, 4xx/5xx API cevabı ve GET dışı API isteği.
export interface Ag {
  hatalar: string[];
  yazmalar: string[];
  sifirla(): void;
}

type TestFixture = { hesap: OturumHesabi; ag: Ag; ac: (yol: string) => Promise<void>; karantina: undefined; temizVeri: undefined };
type IsciFixture = { tesis: Tesis | null };

// Karantinadaki ekran testi (araclar/karantina.ts, 3849 a) koşmadan atlanır; raporda atlanan olarak kartıyla görünür.
const karantinadakiler = gecerliKarantina().filter((s) => s.dosya.startsWith('ekran-testleri/'));

// Playwright'ın istek havuzu boşta soketi süresiz tutar, sunucu 5 sn sonra kapatır: kapanan sokete giden ilk istek ECONNRESET alır.
// Sunucu o isteği okumadan kapattığından yeniden göndermek güvenlidir; tarayıcı da aynısını yapar. get/post/put/... fetch'e iner.
// Havuz bütün bağlamlarda ortaktır: testin ikinci hesap için kendi açtığı bağlam da (browser.newContext, request.newContext) aynı yoldan geçer.
function kopaniYenile<T extends APIRequestContext>(istek: T): T {
  const ozgun = istek.fetch.bind(istek);
  istek.fetch = (adres, secenek) => ozgun(adres, { maxRetries: 2, ...secenek });
  return istek;
}
const istekAc = request.newContext.bind(request);
request.newContext = async (secenek) => kopaniYenile(await istekAc(secenek));

export const test = temel.extend<TestFixture, IsciFixture>({
  // Yalıtım açıkken (yalitim.ts) işçi kendi sunucusunu açar ve her test temiz kopyayla başlar; kapalıyken ikisi de boştur.
  tesis: [async ({}, kullan) => {
    const tesis = YALITIM ? await tesisAc() : null;
    await kullan(tesis);
    await tesis?.kapat();
  }, { scope: 'worker', auto: true, timeout: 90_000 }],
  temizVeri: [async ({ tesis }, kullan) => { await tesis?.sifirla(); await kullan(undefined); }, { auto: true }],
  karantina: [async ({}, kullan, bilgi) => {
    const satir = karantinaBul(karantinadakiler, depoYolu(bilgi.file), bilgi.title);
    bilgi.skip(satir !== null, satir === null ? undefined : `karantina, kart ${satir.kart}: ${satir.neden}`);
    await kullan(undefined);
  }, { auto: true }],
  // Testin kendi `context`i de bu tarayıcıdan açılır.
  browser: [async ({ browser }, kullan) => {
    const ac = browser.newContext.bind(browser);
    browser.newContext = async (secenek) => { const baglam = await ac(secenek); kopaniYenile(baglam.request); return baglam; };
    await kullan(browser);
  }, { scope: 'worker' }],
  hesap: ['ornek.yonetici', { option: true }],
  // Oturum oturum.kurulum.ts'de bir kez açılır; her test o hesabın çerezini alır.
  storageState: async ({ hesap }, kullan) => { await kullan(oturumDosyasi(hesap)); },
  context: async ({ context, hesap }, kullan) => {
    const { kisiId } = JSON.parse(readFileSync(oturumDosyasi(hesap), 'utf8')) as { kisiId: number };
    // Karşılama, tanıtım ve açılış gösterisi ekranı örter; kişi onları görmüş sayılır (istemci/src/ortak/veri: karsilama, tanitim, gorunum).
    await context.addInitScript((id: number) => {
      try {
        localStorage.setItem('tmi-performans', 'acik');
        localStorage.setItem(`tmi:tanitim:${String(id)}`, '1');
        // Karşılama kişiyle birlikte tesis gününü saklar (istemci/src/ortak/veri/karsilama.ts); gün bu sayfanın saatiyle hesaplanır.
        const gun = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now());
        localStorage.setItem('tmi.karsilama', `${String(id)}|${gun}`);
        // 4662: Kokpit'in ilk görünümü Emirler · Tablo'dur; var olan ekran testleri Gantt tahtasını sınar. Kayıt yoksa Gantt yazılır,
        // test içinde seçilen görünüm yeniden yüklemede korunur.
        if (localStorage.getItem('coremes.kokpit-gorunum') === null) localStorage.setItem('coremes.kokpit-gorunum', JSON.stringify({ bakis: 'emir', kip: 'gantt' }));
      } catch { /* depo kapalıysa ekran yine açılır; örten pencereyi test görür */ }
    }, kisiId);
    await kullan(context);
  },
  // Araya giren testin `route.fetch`'i de aynı havuzdandır, kopaniYenile'deki neden onda da geçerlidir.
  page: async ({ page }, kullan) => {
    const ozgun = page.route.bind(page);
    let testBitti = false;
    page.route = (adres, isle, secenek) => ozgun(adres, async (yol, istek) => {
      const al = yol.fetch.bind(yol);
      yol.fetch = (s) => al({ maxRetries: 2, ...s });
      try {
        await isle(yol, istek);
      } catch (hata) {
        // Test bitince sayfa kapanır, yoldaki isteğin işleyicisi yarıda kalır: sonuç o ana kadar belli olmuştur. İşleyicinin düşen `expect`'i yutulmaz.
        if (!testBitti || (hata as { matcherResult?: unknown } | null)?.matcherResult !== undefined) throw hata;
      }
    }, secenek);
    await kullan(page);
    testBitti = true;
  },
  ag: async ({ page }, kullan) => {
    const ag: Ag = {
      hatalar: [],
      yazmalar: [],
      sifirla() { this.hatalar.length = 0; this.yazmalar.length = 0; },
    };
    page.on('console', (m) => {
      // PDF önizlemesi açıkken tarayıcı sekme simgesini kökensiz ('null') ister ve kendi engeller; istek uygulamanın değildir.
      const simge = /\/simgeler\/simge-\d+\.png$/.test(m.location().url) && m.text().endsWith('net::ERR_FAILED');
      if (m.type() === 'error' && !simge && !/\/simgeler\/simge-\d+\.png' from origin 'null'/.test(m.text())) ag.hatalar.push(`konsol: ${m.text().slice(0, 200)}`);
    });
    page.on('pageerror', (h) => { ag.hatalar.push(`sayfa: ${h.message.slice(0, 200)}`); });
    page.on('response', (c) => {
      const yol = c.url().replace(ADRES, '');
      if (!yol.startsWith('/api/')) return;
      const yontem = c.request().method();
      if (c.status() >= 400) ag.hatalar.push(`${String(c.status())} ${yontem} ${yol}`);
      if (yontem !== 'GET') ag.yazmalar.push(`${yontem} ${yol.split('?')[0] ?? yol}`);
    });
    await kullan(ag);
  },
  ac: async ({ page }, kullan) => {
    await kullan(async (yol) => {
      await page.goto(ADRES + yol, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => { /* uzun yoklama yapan ekran networkidle'a varmaz */ });
      // Telefon ve dik tablette terminalin kendi sekmeleri kabuğun alt menüsünün yerindedir (4870).
      await expect(page.getByRole('navigation', { name: 'Ana menü' }).or(page.getByRole('button', { name: 'Tümü' })).or(page.getByRole('navigation', { name: 'Terminal görünümleri' })).first()).toBeAttached();
    });
  },
});

// Prototip ekranları (Reçete ve Rota, Üretim Terminali) kabuğun içindeki tek çerçevede çizilir.
export async function cerceve(page: Page): Promise<Frame> {
  const cerceveOgesi = page.locator('main iframe, iframe').first();
  await expect(cerceveOgesi).toBeAttached({ timeout: 15_000 });
  const f = await (await cerceveOgesi.elementHandle())?.contentFrame();
  if (!f) throw new Error('Prototip çerçevesi yüklenmedi');
  await f.waitForLoadState('domcontentloaded');
  await expect(f.locator('body')).not.toBeEmpty({ timeout: 15_000 });
  return f;
}

// 4715: katalog satırı geniş ekranda önce yanda özet açar, kart özetten açılır; darda satır kartı doğrudan açar.
export async function malzemeKartiAc(page: Page, ad: string): Promise<void> {
  await page.getByText(ad).first().click();
  if ((page.viewportSize()?.width ?? 0) >= 1200) await page.getByRole('complementary', { name: 'Kart özeti' }).getByRole('button', { name: 'Kartı aç' }).click();
}

export interface Tasma { belge: number; cerceve: number | null }

// Yatay taşma piksel olarak: sayfa ve (varsa) prototip çerçevesinin belgesi görünür genişlikten ne kadar geniş.
export async function tasmaOlc(page: Page): Promise<Tasma> {
  const olc = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;
  const belge = await page.evaluate(olc);
  const f = page.frames().find((x) => x !== page.mainFrame() && x.url() !== 'about:blank') ?? page.frames().find((x) => x !== page.mainFrame());
  const cerceveTasma = f === undefined ? null : await f.evaluate(olc).catch(() => null);
  return { belge, cerceve: cerceveTasma };
}

// Seçilen öğelerden içinde durduğu kutudan geniş olanlar. Pencere ve kart kendi içinde kaydırdığı ya da kırptığı için belge ölçüsü bunu göstermez.
export async function kutusundanTasanlar(page: Page, secici: string): Promise<string[]> {
  return page.evaluate((s) => [...document.querySelectorAll(s)]
    .filter((e) => e instanceof HTMLElement && e.offsetParent !== null && e.parentElement !== null && e.getBoundingClientRect().width > e.parentElement.clientWidth + 1)
    .map((e) => `${e.className}: ${(e.textContent ?? '').trim().slice(0, 40)}`), secici);
}

// Yazıları birbirinin üstüne binen ya da `kap`tan taşan öğeler; kutu değil, yazının kendi yeri ölçülür.
export async function binenYazilar(page: Page, kap: string, secici: string): Promise<string[]> {
  return page.evaluate(([k, s]) => {
    const dis = document.querySelector(k)!.getBoundingClientRect();
    const l = [...document.querySelectorAll(`${k} :is(${s})`)].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return { ad: (e.textContent ?? '').trim(), y: r.getBoundingClientRect() }; }).filter((x) => x.y.width > 0);
    const biner = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4;
    return [...l.filter((x) => x.y.right > dis.right + 1 || x.y.left < dis.left - 1).map((x) => `${x.ad} taşıyor`), ...l.flatMap((a, i) => l.slice(i + 1).filter((b) => biner(a.y, b.y)).map((b) => `${a.ad} / ${b.ad}`))];
  }, [kap, secici] as const);
}

// Görünür başlıkların metni kesiliyor mu (üç nokta ya da gizlenen taşma): kesilenlerin metni döner.
export async function kesilenBasliklar(page: Page | Frame): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll('h1, h2')]
    .filter((e) => e instanceof HTMLElement && e.offsetParent !== null && e.scrollWidth > e.clientWidth)
    .map((e) => (e.textContent ?? '').trim()));
}

// Kabuğun üst çubuğunda üst üste binen düğme çiftleri (görünür, boyutlu doğrudan çocuklar ve içlerindeki kısayol ipucu).
export async function ustCubukCakisanlar(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const ust = document.querySelector('.tc-kabuk-ust');
    if (ust === null) return ['üst çubuk yok'];
    const ogeler = [...ust.querySelectorAll(':scope > *, :scope > * > *, :scope .tc-arama-tus')]
      .filter((e) => e instanceof HTMLElement && e.offsetParent !== null && getComputedStyle(e).display !== 'contents')
      .map((e) => ({ ad: (e.getAttribute('aria-label') ?? e.className.toString()).slice(0, 40), k: e.getBoundingClientRect(), e }))
      .filter((o) => o.k.width > 0 && o.k.height > 0);
    const cakisan: string[] = [];
    for (const [i, a] of ogeler.entries()) {
      for (const b of ogeler.slice(i + 1)) {
        if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
        const yatay = Math.min(a.k.right, b.k.right) - Math.max(a.k.left, b.k.left);
        const dikey = Math.min(a.k.bottom, b.k.bottom) - Math.max(a.k.top, b.k.top);
        if (yatay > 1 && dikey > 1) cakisan.push(`${a.ad} / ${b.ad}`);
      }
    }
    return cakisan;
  });
}

// 4870 T3b: genişte resim, işler, rota ve bildirim sağdaki panelde açılır. Paneli kapatan operatörde bunlar penceredir; pencereyi sınayan test böyle başlar.
export async function panelKapali(page: Page): Promise<void> {
  await page.addInitScript(() => { localStorage.setItem('arkon:yanPanel', 'false'); });
}

// El okuyucusu: tuşlar 5 ms arayla. Terminal okuyucuyu insandan tuşların zaman damgasıyla ayırır (arası 60 ms'den kısa); page.keyboard her tuşta
// tarayıcının cevabını bekler, yavaş makinede arası açılıp insan yazısı sayılırdı. Damga bu yüzden elle verilir.
export async function okuyucuYaz(page: Page, kod: string): Promise<void> {
  const oturum = await page.context().newCDPSession(page);
  const bas = Date.now() / 1000;
  for (const [n, key] of [...kod, 'Enter'].entries()) {
    const tus = { key, timestamp: bas + n * 0.005, ...(key === 'Enter' ? { code: 'Enter', windowsVirtualKeyCode: 13 } : {}) };
    await oturum.send('Input.dispatchKeyEvent', { type: 'keyDown', text: key === 'Enter' ? '\r' : key, ...tus });
    await oturum.send('Input.dispatchKeyEvent', { type: 'keyUp', ...tus });
  }
  await oturum.detach();
}
