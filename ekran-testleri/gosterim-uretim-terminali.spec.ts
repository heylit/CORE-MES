import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { FrameLocator, Page } from '@playwright/test';
import { gosterimler } from '../istemci/src/moduller/arkon/izle.ts';
import { ADRES, expect, test, yazi130 } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';
import { gosterimiYap } from './gosterim-ortak.ts';
import type { GosterimCevabi } from './gosterim-sema.ts';

// 5207: Üretim Terminali'nin anlatımlı gösterimi. Adımlar örnek ekranda gerçek tıklamayla, oynatıcıyla ve asıl sunucuda
// (benzetim/tiklama/kosu.tiklama-gosterim.ts) aynı veriden koşar.
test.use({ hesap: 'ornek.operator1' });
const TANIM = gosterimler[0]!;
const OKUTMA_SONUCU = /kart|etiket|kod/i;

// Oynatıcısız çerçeve: örnek ekranı yalnız test sürer.
async function ornekEkran(page: Page, bolum: number, profil: string): Promise<FrameLocator> {
  await page.route('**/gosterim-deneme', (r) => r.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html lang="tr"><body style="margin:0"><iframe title="Örnek" src="/gosterim.html" data-gosterim="${TANIM.ad}" data-bolum="${String(bolum)}" data-profil="${profil}" style="border:0;width:100vw;height:100vh;display:block"></iframe></body></html>`,
  }));
  await page.goto(`${ADRES}/gosterim-deneme`);
  return page.frameLocator('iframe');
}
const kayitlar = (f: FrameLocator): Promise<GosterimCevabi[]> => f.locator('body').evaluate(() => (window as unknown as { tmiGosterimKayitlari?: GosterimCevabi[] }).tmiGosterimKayitlari ?? []);

async function yardimdanAc(page: Page, dugme: string | RegExp): Promise<void> {
  await page.keyboard.press('F1');
  const yardim = page.getByRole('dialog', { name: 'Yardım ve rehber' });
  const bolumler = yardim.locator('.tc-izle details');
  if (await bolumler.getAttribute('open') === null) await bolumler.locator('summary').click();
  await yardim.getByRole('button', { name: dugme }).click();
}
const oynatici = (page: Page) => page.getByRole('dialog', { name: `Gösterim: ${TANIM.baslik}` });
const hal = (page: Page): Promise<string | null> => oynatici(page).getAttribute('data-hal');

// Balon düğmeyi örtmez, sahnenin dışına taşmaz.
const balonKusuru = (page: Page): Promise<string | null> => page.evaluate(() => {
  const k = (s: string) => document.querySelector(s)?.getBoundingClientRect() ?? null;
  const balon = k('.tc-gst-balon'), isik = k('.tc-gst-isik'), sahne = k('.tc-gst-sahne');
  if (balon === null || isik === null || sahne === null) return null;
  const metin = document.querySelector('.tc-gst-balon')?.textContent ?? '';
  // Işık çerçevesi düğmenin 8 px dışındadır.
  const en = Math.min(balon.right, isik.right - 8) - Math.max(balon.left, isik.left + 8), boy = Math.min(balon.bottom, isik.bottom - 8) - Math.max(balon.top, isik.top + 8);
  if (en > 1 && boy > 1) return `balon hedefi örtüyor: ${metin}`;
  return balon.left < 0 || balon.right > window.innerWidth + 1 || balon.top < sahne.top - 1 || balon.bottom > sahne.bottom + 1 ? `balon taşıyor: ${metin}` : null;
});

test('adımlar örnek ekranda gerçek tıklamayla yürür; örnek cevaplar sunucunun şemasına uyar, istek dışarı çıkmaz', async ({ page }, bilgi) => {
  test.setTimeout(90_000);
  const disari: string[] = [];
  page.on('request', (r) => { if (/\/api\//.test(r.url()) || !r.url().startsWith(ADRES) && !/^(data|blob):/.test(r.url())) disari.push(`${r.method()} ${r.url()}`); });
  const profil = bilgi.project.name === 'g360' ? 'telefon' : 'tam';
  let f = await ornekEkran(page, 0, profil);
  await gosterimiYap(f, TANIM);
  const hepsi = await kayitlar(f);
  // Her bölüm hazır örnekle de açılır: başlangıcı, öncekinin bıraktığı hâldir.
  for (let b = 1; b < TANIM.bolumler.length; b += 1) {
    f = await ornekEkran(page, b, profil);
    await gosterimiYap(f, { ...TANIM, hazir: [...TANIM.hazir, ...TANIM.bolumler[b - 1]!.son], bolumler: [TANIM.bolumler[b]!] });
    hepsi.push(...await kayitlar(f));
  }
  expect(disari).toEqual([]);
  expect(await semaKusurlari(hepsi)).toEqual([]);
});

// Sunucunun uçları ayrı süreçte yüklenir: Playwright'ın dönüştürücüsü yüzlerce sunucu dosyasını koşucular arasında yarışarak
// dönüştürünce arada yarım modül okuyor, test sebepsiz düşüyordu.
async function semaKusurlari(kayit: readonly GosterimCevabi[]): Promise<string[]> {
  const surec = promisify(execFile)(process.execPath, [fileURLToPath(new URL('./gosterim-sema.ts', import.meta.url))], { maxBuffer: 16 * 1024 * 1024 });
  surec.child.stdin?.end(JSON.stringify(kayit));
  return JSON.parse((await surec).stdout) as string[];
}

for (const buyuk of [false, true]) {
  test(`oynatıcı baştan sona yürür, balon hiçbir düğmeyi örtmez${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac, ag }) => {
    test.setTimeout(120_000);
    if (buyuk) await yazi130(page);
    // Örnek ekranın istasyonu kişininkiyle aynı adı taşıyabilir: asıl depoya yazması değerden değil, yazmanın kendisinden anlaşılır.
    await page.addInitScript(() => {
      if (window === window.top) return;
      const yaz = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) { window.top!.document.documentElement.dataset['ornekYazdi'] = k; yaz.call(this, k, v); };
    });
    // Saat elle sarılır: iki dakikalık gösterim saniyelerde biter.
    await page.clock.install();
    await ac('/uretim-terminali');
    const depo = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    // Terminal, oturumunu ve istasyonunu sunucudan okuyunca cihaza yazar; yavaş makinede bu yazma gösterimden sonraya kalıyordu.
    await expect.poll(() => page.evaluate(() => ['arkon:session', 'arkon:station'].filter((k) => localStorage.getItem(k) === null)), { timeout: 30_000 }).toEqual([]);
    await yardimdanAc(page, /Baştan sona/);
    const once = await depo();
    ag.sifirla();
    await oynatici(page).getByRole('button', { name: /^Hız/ }).click();
    await oynatici(page).getByRole('button', { name: /^Bölüm 1: / }).click();
    const kusurlar = new Set<string>();
    const metinler = new Set<string>();
    const okunanlar = new Set<string>();
    await expect(async () => {
      for (let n = 0; n < 4; n += 1) {
        await page.clock.runFor(250);
        // Pencere açılır ya da içi dolarken düğme kayar, balon sonraki karede ona uyar. Saat elle sarıldığından kare de yalnız sarınca gelir:
        // ekran çizimini bitirsin diye arada gerçek süre de verilir. Kusur bunca kareden sonra da duruyorsa sayılır.
        let kusur = await balonKusuru(page);
        for (let kare = 0; kusur !== null && kare < 8; kare += 1) {
          await page.waitForTimeout(25);
          await page.clock.runFor(40);
          kusur = await balonKusuru(page);
        }
        if (kusur !== null) kusurlar.add(kusur);
        const m = await page.locator('.tc-gst-balon').textContent({ timeout: 50 }).catch(() => null);
        if (m !== null) metinler.add(m);
        okunanlar.add(await oynatici(page).getByRole('status').first().textContent() ?? '');
      }
      expect(await hal(page)).toMatch(/^(bitti|hata)$/);
    }).toPass({ timeout: 100_000, intervals: [0] });
    expect(await hal(page), await oynatici(page).innerText()).toBe('bitti');
    expect([...kusurlar]).toEqual([]);
    expect([...metinler]).toEqual(TANIM.bolumler.flatMap((b) => b.adimlar.map((a) => a.metin)));
    // Balonu görmeyen kişi aynı cümleleri ekran okuyucudan alır.
    expect([...metinler, TANIM.bitis].filter((m) => !okunanlar.has(m))).toEqual([]);
    await expect(oynatici(page).getByText(TANIM.bitis).first()).toBeVisible();
    // Kişinin cihazındaki kayıt ve sunucu gösterimden habersizdir.
    expect(await depo()).toBe(once);
    expect(await page.locator('html').getAttribute('data-ornek-yazdi')).toBeNull();
    expect(ag.yazmalar.filter((y) => !/\/(oturum\/nabiz|saglik\/)/.test(y))).toEqual([]);
  });
}

test('gösterim yardımdan açılır, tuşlarla ve dokunuşla durur; kapanınca aynı yere dönülür', async ({ page, ac }) => {
  await ac('/uretim-terminali');
  await yardimdanAc(page, /Durdur ve devam et/);
  const o = oynatici(page);
  await expect(o).toBeVisible();
  await expect(o.getByText('Örnek').first()).toBeVisible();
  await expect(o.locator('.tc-gst-ad')).toContainText('3. bölüm');
  await expect(o.locator('.tc-gst-balon')).toHaveText(TANIM.bolumler[2]!.adimlar[0].metin, { timeout: 30_000 });
  // Örnek ekrana dokunmak yalnız duraklatır.
  const sahne = (await o.locator('.tc-gst-sahne').boundingBox())!;
  await page.mouse.click(sahne.x + sahne.width / 2, sahne.y + 20);
  await expect(o.getByRole('button', { name: 'Oynat', exact: true })).toBeVisible();
  await expect(page.frameLocator('.tc-gst iframe').getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(o.getByRole('button', { name: 'Duraklat' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(o.locator('.tc-gst-ad')).toContainText('adım 2/4');
  await expect(o.locator('.tc-gst-balon')).toHaveText(TANIM.bolumler[2]!.adimlar[1]!.metin, { timeout: 30_000 });
  await page.keyboard.press('ArrowLeft');
  await expect(o.locator('.tc-gst-ad')).toContainText('adım 1/4');
  // Sekme tuşu oynatıcının dışına çıkmaz.
  for (let n = 0; n < 14; n += 1) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => document.activeElement?.closest('.tc-gst') !== null)).toBe(true); }
  await page.keyboard.press('Escape');
  await expect(o).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Yardım ve rehber' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/uretim-terminali');
});

// Oynatıcı açıkken alttaki asıl terminalin düğmesine basar: başka cihazdan gelen duruşta ekran aynı yoldan değişir.
const terminaldeBas = (page: Page, ad: string): Promise<void> => page.evaluate(async (aranan) => {
  const bul = () => [...document.querySelectorAll('button')].find((d) => d.closest('.tc-gst') === null && !d.disabled && d.getAttribute('aria-disabled') !== 'true' && (d.getAttribute('aria-label') ?? d.textContent ?? '').trim().startsWith(aranan));
  const son = Date.now() + 10_000;
  let d = bul();
  while (d === undefined && Date.now() < son) { await new Promise((b) => { setTimeout(b, 50); }); d = bul(); }
  if (d === undefined) throw new Error(`Terminalde "${aranan}" yok`);
  d.click();
}, ad);

test('kişinin kendi işi durunca gösterim durur ve nedenini yazar; iş sürünce şerit kalkar, "İşe dön" ekranına götürür', async ({ page, ac }) => {
  await sahteTerminal(page);
  await ac('/uretim-terminali');
  await expect(page.locator('.tc-ie-hal b')).toHaveText('Çalışıyor');
  await yardimdanAc(page, /Baştan sona/);
  const o = oynatici(page), serit = o.getByRole('alert');
  const durdur = async () => {
    await terminaldeBas(page, 'Durdur');
    await expect(page.getByRole('dialog', { name: 'Neden durdu?' })).toBeAttached();
    // Neden penceresi açılınca nedenler yarım saniye basılmaz.
    await expect(async () => { await terminaldeBas(page, 'Makine Arızası'); await expect(page.getByRole('dialog', { name: 'Neden durdu?' })).toHaveCount(0, { timeout: 500 }); }).toPass();
  };
  await expect(o.getByRole('button', { name: 'Duraklat' })).toBeVisible();
  await durdur();
  await expect(serit.locator('span')).toHaveText('Duruş · Makine Arızası');
  await expect(o.getByRole('button', { name: 'Oynat', exact: true })).toBeVisible();
  await terminaldeBas(page, 'Devam et');
  await expect(serit).toHaveCount(0);
  // Aynı nedenle ikinci duruş da gösterilir.
  await durdur();
  await expect(serit.locator('span')).toHaveText('Duruş · Makine Arızası');
  await o.getByRole('button', { name: 'İşe dön' }).click();
  await expect(o).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Yardım ve rehber' })).toHaveCount(0);
});

test('kişinin ekranına yüzen uyarı kartı düşünce gösterim durur ve kartın yazısını gösterir', async ({ page, ac }) => {
  await sahteTerminal(page, { mc: 'ORN-CNC-02' });
  let baska = false;
  await page.route('**/api/tezgah-baglantisi/makine-seridi/**', (r) => r.fulfill({ json: {
    esli: false, cihazAdi: null, durum: null, program: null, alarm: null, tezgah: null, terminal: null, fark: null, durumSn: null, okunduSn: null, eski: false,
    sonCevrimSn: null, isEmriId: null, yazilabilir: false, dusulebilir: false, durus: null, smartesEmirsiz: null, smartesBaska: baska ? { isEmriNo: 'ORN-IE-91', emirNo: null, opNo: null } : null,
  } }));
  await ac('/uretim-terminali');
  await expect(page.locator('.tc-ie-hal b')).toHaveText('Çalışıyor');
  await yardimdanAc(page, /Baştan sona/);
  const o = oynatici(page);
  await expect(o.getByRole('button', { name: 'Duraklat' })).toBeVisible();
  await expect(o.getByRole('alert')).toHaveCount(0);
  baska = true;
  await expect(o.getByRole('alert').locator('span')).toContainText('SmartES bu tezgâhta başka iş gösteriyor: ORN-IE-91', { timeout: 30_000 });
  await expect(o.getByRole('button', { name: 'Oynat', exact: true })).toBeVisible();
});

test('okuyucunun yazdığı kod gösterim açıkken alttaki terminale işlenmez', async ({ page, ac }) => {
  await sahteTerminal(page);
  await ac('/uretim-terminali');
  await expect(page.locator('.tc-ie-hal b')).toHaveText('Çalışıyor');
  const okut = async () => { await page.keyboard.type('RP:999999'); await page.keyboard.press('Enter'); };
  const sonuc = page.locator('.tc-ay1-yuzen-kart').filter({ hasText: OKUTMA_SONUCU });
  await yardimdanAc(page, /Baştan sona/);
  await expect(oynatici(page)).toBeVisible();
  await okut();
  await page.waitForTimeout(1000);
  await expect(sonuc).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(oynatici(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Yardım ve rehber' })).toHaveCount(0);
  // Aynı okutma gösterim kapanınca işlenir: yukarıdaki sessizlik gösterimdendir.
  await okut();
  await expect(sonuc).toHaveCount(1);
});

test('düğme bulunmazsa gösterim yanlış anlatmaz: durur, adımı ve yazılı tarifi gösterir', async ({ page, ac }) => {
  await ac('/uretim-terminali');
  await page.route('**/gosterim.html', async (r) => {
    const c = await r.fetch();
    await r.fulfill({ response: c, body: (await c.text()).replace('</head>', '<style>[data-adim="al"]{display:none!important}</style></head>') });
  });
  await yardimdanAc(page, /Baştan sona/);
  const o = oynatici(page);
  await expect(o).toHaveAttribute('data-hal', 'adim', { timeout: 30_000 });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(o.getByText('Gösterim burada durdu', { exact: true })).toBeVisible({ timeout: 40_000 });
  await expect(o.locator('.tc-gst-kart')).toContainText(TANIM.bolumler[0].adimlar[2]!.metin);
  await expect(o.locator('.tc-gst-tarif li').first()).toBeVisible();
  await o.getByRole('button', { name: 'Rehbere dön' }).click();
  await expect(page.getByRole('dialog', { name: 'Yardım ve rehber' })).toBeVisible();
});

test('gösterim sayfası tek başına açılmaz', async ({ page }) => {
  await page.goto(`${ADRES}/gosterim.html`);
  await expect(page.getByText('Gösterimler Yardım ve rehber penceresinden açılır.')).toBeVisible();
});

test.describe('terminali kullanmayan kişi', () => {
  test.use({ hesap: 'ornek.satis' });
  test('gösterimi listede görmez', async ({ page, ac }) => {
    await ac('/');
    await page.keyboard.press('F1');
    await expect(page.getByRole('dialog', { name: 'Yardım ve rehber' })).toBeVisible();
    await expect(page.getByText('İzleyerek öğren')).toHaveCount(0);
  });
});
