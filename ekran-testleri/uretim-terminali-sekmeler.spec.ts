import { expect, panelKapali, test, yazi130 } from './ortak.ts';
import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';

// 3759 a, 4478, 4637: geniş düzende açılır penceredeki sekmeler sütunu eşit paylaşır, simgeli ve kesilmez; teknik resim çubuğu beş araçtır (Ölçümler,
// Yakınlaştır, Uzaklaştır, Sığdır, Odak modu), her biri en az 44 px, yazısı kesilmez ve hepsi kaydırmasız görünür. Diğer menüsü yoktur.
// Paket ve adım durumu tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const paket = {
  id: 'ekran-sekme-99310', no: 'ORN-010102_2026-26-11-041', opType: 'cnc', st: {},
  partNo: 'ORN-MM-00008', part: 'ORN MEKANİK ÜRETİM 1002', proje: 'ORN-DENEME-PROJESI', rev: 'B', op: 'Op 10 · Tornalama',
  machine: 'ORN-TORNA-1', mc: 'ORN-CNC-02', target: 15, cycle: 30,
  due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], tmi: { emirId: 9905, isEmriId: 99310, opNo: 10 },
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};

// 4478: sentetik ORN çizimi (pdf-lib ile çizilmiş tek sayfa); yakınlaştırma yönünü ölçmek için pakete dosya olarak konur.
const ORN_RESIM = Buffer.from('JVBERi0xLjcKJYGBgYEKCjYgMCBvYmoKPDwKL0ZpbHRlciAvRmxhdGVEZWNvZGUKL0xlbmd0aCA2MDEKPj4Kc3RyZWFtCnicnVXLrhMxDN3nK2aNRLEdO/FICImqBRZsLswOsUDl8lK7KELw+9hJp5120l4umjY548Q+fiSefYDOn3evAy6k+xM+fLS3zwGLFDsC/212R4GP81effBSRbhsUaILA5m/hfbgL+ykZz8nQ2R5Dh8mNU5qiK3R0otsHAukiuA1HlGWBnFETSU7I0ZyYSSwcEijzJlDmhQopxswUVXJd75u2+splWo5opjmzFbly+WxaM1/KOjRtwch1N8vANH4skXj8BTEvOGcUE2HqCXKHMhMR1yz7vAmYZCFEypl7jZD7WDfktrlc+UyvoJluy9yhqj6bXsMh3yBtczLy3c5DjJblkoeCLh23ZMa5iOH43wSrxTn5YYO0zUldMr2CGrpzUTrwlTy0HPINsW0ujnyzPMDZBbQzU+/DCfEBbW9qljtRb9IZ4rZmmnDaRce+cB5R1IpGzeVwUP75NTx7c7/9ff/r++bT0wy9skLWvkPshi+BuBvennoWiZ243A278DxipAgES7RxHfFFN/wIw5OwHm64xlj70O4CuXsPuNbbVUxKkrTpGmOyhpCqazpxDKJcuHaFwFIMCtJrahJ4xbziTrDSKE7BGvO1uJt9WOC/+jBPQLMLnyXZSWrVJ4j/qf59FuBDZ2nkQJDP6n819kbkiR71vdPxq6M3Pz+w0EngxpFKtCNQKuChUy+ZJMbkladG1Jm6XAvPr4R4TSu2h1Z2tuqjZIfBVsSIgS/TcoVV2RqNAnquoc0aacoKxiq8ZOQ197w0RimcbG8rAiuI+0Lui+GXF1fyL07Ltq8KZW5kc3RyZWFtCmVuZG9iagoKNyAwIG9iago8PAovRmlsdGVyIC9GbGF0ZURlY29kZQovVHlwZSAvT2JqU3RtCi9OIDUKL0ZpcnN0IDI2Ci9MZW5ndGggNDEwCj4+CnN0cmVhbQp4nNVTTWvcMBC961fMsT0UjWR9uSwLm911CyU0JIWWlh4cWywuQSq2tqT/vjP2JktISs/FDNbMvCc9zWgUIGgwBirwAQzYSoOFYBWsVkJ++v0zgrxqD3ES8sPQT/CNMAjX8F3IbT6mAkqs1+KM3balvcsHsZBAMfgBcTXm/tjFEVbNvmkQPSI6Q+YQ9Y7+W7KaTJNPOR1oTebNySjmK8RqQ7lmMecXDudnrD3x9/QnrGPMbsGasPiP5/JZ+2UP/S899VrIy9zv2hLh1e6tRu2UVgYDSXVfX1M5xtiW/P9ebtY/5PTXGz7pM7eXmzxGfgNzl+V1nPJx7KjtjGsyZXjxPt79imXo2jce60A6fajpjc2Uc672RrugrQvPc1yvgLYO7iWeReNqjf55zluvbVW5l3jBWFQB1SOPrie/fLz9EbtZNrv7+/LupnA9lgDHLmM/tBf5niYB6QuG5qW2PA+blHLhCZlnIxWqDHvuNC9PysfFEfLmeFtml4NKyIt2inPZzjpJROpyP6QDyM9D2qRpeAjwjn8A5abpjwplbmRzdHJlYW0KZW5kb2JqCgo4IDAgb2JqCjw8Ci9TaXplIDkKL1Jvb3QgMiAwIFIKL0luZm8gMyAwIFIKL0ZpbHRlciAvRmxhdGVEZWNvZGUKL1R5cGUgL1hSZWYKL0xlbmd0aCA0MAovVyBbIDEgMiAyIF0KL0luZGV4IFsgMCA5IF0KPj4Kc3RyZWFtCnicY2Bg+P+fiYGdgQFEMIIIJhDBDCJYGBkEGICCm4AEC5AAAGFiA7MKZW5kc3RyZWFtCmVuZG9iagoKc3RhcnR4cmVmCjEyMDIKJSVFT0Y=', 'base64');
const ORN_OZET = createHash('sha256').update(ORN_RESIM).digest('hex');
const resimliPaket = {
  ...paket, files: [{ name: 'ORN-MM-00008.pdf', kind: 'pdf', bytes: { $blob: ORN_OZET, t: 'application/pdf', n: ORN_RESIM.length } }], primary: 'ORN-MM-00008.pdf',
};

const SERIT = '.tc-ay1-acilir-govde > .tc-sekmeler';

async function kur(page: Page, genislik: number, yukseklik: number, buyuk: boolean, ac: (yol: string) => Promise<void>, resimli = false): Promise<void> {
  await page.setViewportSize({ width: genislik, height: yukseklik });
  const govde = resimli ? resimliPaket : paket;
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: govde.id, surum: 1, govde }] } }));
  await page.route(`**/api/arkon/dosyalar/${ORN_OZET}`, (r) => r.fulfill({ body: ORN_RESIM, contentType: 'application/pdf' }));
  await page.route('**/api/adimli-emirler/9905/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9905, adimlar: [
    { isEmriId: 99310, opNo: 10, ad: 'Tornalama', statu: 'baslayabilir', elle: false, yuzde: 0, nedenler: [], tedarik: [] },
  ] } }));
  await page.route('**/api/adimli-emirler/9905/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route('**/api/uretim-emirleri/9905*', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  if (buyuk) await yazi130(page);
  await panelKapali(page);
  await ac('/uretim-terminali');
  // 4637: sekmeler sağ kenardaki açılır sekmeden açılan pencerededir; Resim ve ölçü sekmesiyle açılır.
  await page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Resim ve ölçü/ }).click({ timeout: 15_000 });
  await expect(page.locator(SERIT)).toBeVisible({ timeout: 15_000 });
}

test.describe('terminal sekmeleri ve teknik resim çubuğu', () => {
  test.use({ hesap: 'ornek.operator1' });
  const durumlar = [
    { genislik: 1280, yukseklik: 800, buyuk: false },
    { genislik: 1366, yukseklik: 768, buyuk: false },
    { genislik: 1024, yukseklik: 768, buyuk: false },
    { genislik: 1920, yukseklik: 1080, buyuk: false },
    { genislik: 1280, yukseklik: 800, buyuk: true },
  ];
  for (const d of durumlar) {
    test(`${String(d.genislik)}x${String(d.yukseklik)}${d.buyuk ? ' %130 yazıda' : ''} sekmeler ve araçlar kesilmez, kaydırmasız sığar`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
      await kur(page, d.genislik, d.yukseklik, d.buyuk, ac);
      const serit = page.locator(SERIT);
      await expect(async () => {
        const o = await serit.evaluate((s) => ({
          kayar: s.scrollWidth - s.clientWidth,
          sekmeler: [...s.querySelectorAll<HTMLElement>(':scope > .tc-sekme')].map((t) => {
            const r = t.getBoundingClientRect();
            return { ad: t.textContent, boy: r.height, en: r.width, tasma: t.scrollWidth - t.clientWidth, simge: t.querySelector('.tc-simge') !== null };
          }),
        }));
        expect(o.kayar, 'sekme şeridi kayıyor').toBeLessThanOrEqual(1);
        const enler = o.sekmeler.map((t) => t.en);
        expect(Math.max(...enler) - Math.min(...enler), 'sekmeler eşit değil').toBeLessThanOrEqual(2);
        for (const t of o.sekmeler) {
          expect(t.boy, `${t.ad ?? ''} sekmesi 44 pikselden alçak`).toBeGreaterThanOrEqual(44);
          expect(t.tasma, `${t.ad ?? ''} sekmesi kesiliyor`).toBeLessThanOrEqual(0);
          expect(t.simge, `${t.ad ?? ''} sekmesinde simge yok`).toBe(true);
        }
      }).toPass({ timeout: 10_000 });

      await page.getByRole('tab', { name: /^Resim ve ölçü/ }).click();
      const cubuk = page.getByRole('toolbar', { name: 'Teknik resim araçları' });
      await expect(cubuk).toHaveClass(/tc-ay5-besli/);
      await expect(cubuk.getByRole('button', { name: 'Odak modu · tam ekran' })).toBeVisible();
      await expect(cubuk.getByRole('button', { name: 'Diğer araçlar' })).toHaveCount(0);
      // Örnek pakette resim yok: yakınlaştırma işe yaramaz, düğmeler pasif.
      await expect(cubuk.getByRole('button', { name: 'Yakınlaştır' })).toBeDisabled();
      await expect(cubuk.getByRole('button', { name: 'Sığdır' })).toBeDisabled();
      await expect(cubuk.getByRole('button', { name: 'Uzaklaştır' })).toBeDisabled();
      await expect(async () => {
        const o = await cubuk.evaluate((c) => {
          const kutu = c.getBoundingClientRect();
          return {
            kayar: c.scrollHeight - c.clientHeight,
            araclar: [...c.querySelectorAll<HTMLElement>(':scope > button')].map((b) => {
              const r = b.getBoundingClientRect(), y = b.querySelector('span') ?? b;
              return { ad: b.getAttribute('aria-label'), boy: r.height, en: r.width, icinde: r.top >= kutu.top - 1 && r.bottom <= kutu.bottom + 1,
                tasma: Math.max(y.scrollWidth - y.clientWidth, b.scrollWidth - b.clientWidth) };
            }),
          };
        });
        expect(o.kayar, 'araç çubuğu kendi içinde kayıyor').toBeLessThanOrEqual(1);
        expect(o.araclar.length, 'araç sayısı').toBeLessThanOrEqual(5);
        for (const a of o.araclar) {
          expect(a.boy, `${a.ad ?? ''} 44 pikselden alçak`).toBeGreaterThanOrEqual(44);
          expect(a.en, `${a.ad ?? ''} 44 pikselden dar`).toBeGreaterThanOrEqual(44);
          expect(a.icinde, `${a.ad ?? ''} çubuğun dışında kalıyor`).toBe(true);
          expect(a.tasma, `${a.ad ?? ''} yazısı kesiliyor`).toBeLessThanOrEqual(0);
        }
      }).toPass({ timeout: 10_000 });
    });
  }

  test('Odak modu düğmesi resmi tam ekran açar ve kapatır', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
    await kur(page, 1280, 800, false, ac);
    await page.getByRole('tab', { name: /^Resim ve ölçü/ }).click();
    const cubuk = page.getByRole('toolbar', { name: 'Teknik resim araçları' });
    await cubuk.getByRole('button', { name: 'Odak modu · tam ekran' }).click();
    await expect(page.getByRole('region', { name: 'Teknik resim' })).toHaveClass(/tc-ay5-tam/);
    await cubuk.getByRole('button', { name: 'Odak modundan çık' }).click();
    await expect(page.getByRole('region', { name: 'Teknik resim' })).not.toHaveClass(/tc-ay5-tam/);
  });

  test('resim açıkken Uzaklaştır ölçeği küçültür, Yakınlaştır büyütür', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
    await kur(page, 1280, 800, false, ac, true);
    await page.getByRole('tab', { name: /^Resim ve ölçü/ }).click();
    const cubuk = page.getByRole('toolbar', { name: 'Teknik resim araçları' });
    const durum = page.getByRole('region', { name: 'Teknik resim' }).getByRole('status');
    await expect(cubuk.getByRole('button', { name: 'Uzaklaştır' })).toBeEnabled({ timeout: 15_000 });
    await expect(durum).toContainText('100%');
    await cubuk.getByRole('button', { name: 'Uzaklaştır' }).click();
    await expect(durum).toContainText('77%');
    await cubuk.getByRole('button', { name: 'Yakınlaştır' }).click();
    await expect(durum).toContainText('100%');
  });

  test('Ölçüm listesi resim alanının tamamını kaplar, araç sütunu açık kalır', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
    await kur(page, 1366, 768, false, ac, true);
    await page.getByRole('tab', { name: /^Resim ve ölçü/ }).click();
    await page.getByRole('toolbar', { name: 'Teknik resim araçları' }).getByRole('button', { name: 'Ölçüm listesi' }).click();
    const liste = page.getByRole('dialog', { name: 'Ölçüm listesi' });
    await expect(liste).toBeVisible();
    const o = await page.getByRole('region', { name: 'Teknik resim' }).evaluate((k) => {
      const r = k.getBoundingClientRect(), l = k.querySelector('[role=dialog]')?.getBoundingClientRect(), c = k.querySelector('[role=toolbar]')?.getBoundingClientRect();
      return { kok: r.height, liste: l?.height ?? 0, sag: l?.right ?? 0, sutun: c?.left ?? 0 };
    });
    expect(o.liste, 'liste resim alanının çoğunu kaplamıyor').toBeGreaterThanOrEqual(o.kok * 0.8);
    expect(o.sag, 'liste araç sütununu örtüyor').toBeLessThanOrEqual(o.sutun);
  });
});
