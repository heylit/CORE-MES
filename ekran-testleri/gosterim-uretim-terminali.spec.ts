import type { Page } from '@playwright/test';
import { gosterimler } from '../istemci/src/moduller/arkon/izle.ts';
import { ADRES, expect, test } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';
import { gosterimTestleri, oynatici as gosterimOynaticisi, yardimdanAc } from './gosterim-testleri.ts';

// 5207: Üretim Terminali'nin anlatımlı gösterimi. Adımlar örnek ekranda gerçek tıklamayla, oynatıcıyla ve asıl sunucuda
// (benzetim/tiklama/kosu.tiklama-gosterim.ts) aynı veriden koşar.
test.use({ hesap: 'ornek.operator1' });
const TANIM = gosterimler[0]!;
const OKUTMA_SONUCU = /kart|etiket|kod/i;
const oynatici = (page: Page) => gosterimOynaticisi(page, TANIM);

// Terminal, oturumunu ve istasyonunu sunucudan okuyunca cihaza yazar; yavaş makinede bu yazma gösterimden sonraya kalıyordu.
gosterimTestleri(TANIM, async (page) => {
  await expect.poll(() => page.evaluate(() => ['arkon:session', 'arkon:station'].filter((k) => localStorage.getItem(k) === null)), { timeout: 30_000 }).toEqual([]);
});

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
    const pencere = page.getByRole('dialog', { name: /^Neden durdu\?/ });
    await expect(pencere).toBeAttached();
    // Nedenler tek sayfaya sığmayan ekranda önce gruplar açılır.
    const gruplu = await pencere.locator('.tc-dn[data-duzen="gruplar"]').count() > 0;
    // Neden penceresi açılınca nedenler yarım saniye basılmaz.
    if (gruplu) await expect(async () => { await terminaldeBas(page, 'Makine ve enerji'); await expect(pencere.locator('.tc-dn[data-duzen="grup"]')).toHaveCount(1, { timeout: 500 }); }).toPass();
    await expect(async () => { await terminaldeBas(page, 'Makine Arızası'); await expect(pencere).toHaveCount(0, { timeout: 500 }); }).toPass();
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
