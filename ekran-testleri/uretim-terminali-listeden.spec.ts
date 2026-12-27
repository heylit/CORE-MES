import type { Page } from '@playwright/test';
import { expect, test, yazi130 } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';

// 5148 D2: işin kartından başlatma. İşler tarayıcıda uydurulur (ORN- sentetik); kayıt sunucuya yazılmaz.
test.use({ hesap: 'ornek.operator1' });
const DOKUNMA = 44;
const ISLER = [
  { ek: { no: 'UE-ORN-IKI', part: 'ORN dişli muhafaza kapağı uzun ad', proje: 'ORN-PROJE-7' } },
  { ek: { no: 'UE-ORN-UC', part: 'ORN mil' }, durum: 'paused' as const },
];
const listeyiAc = async (page: Page) => {
  await page.locator('.tc-ie-bant').waitFor();
  await page.getByRole('button', { name: /^Sıradaki/ }).first().click();
  const b = page.getByRole('button', { name: 'UE-ORN-IKI · başlat' });
  await expect(b).toBeVisible();
  return b;
};
const boy = async (page: Page, secici: string) => page.locator(secici).evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => Math.round(e.getBoundingClientRect().height)));

for (const buyuk of [false, true]) test(`kart düğmeleri dokunma ölçüsündedir, liste yana taşmaz${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }, bilgi) => {
  test.skip(buyuk && bilgi.project.name === 'g1280', 'büyük yazıda liste İşler penceresindedir; aşağıda');
  if (buyuk) await yazi130(page);
  await sahteTerminal(page, {}, { digerleri: ISLER });
  await ac('/uretim-terminali');
  await listeyiAc(page);
  await expect(page.getByRole('button', { name: 'UE-ORN-UC · aç' })).toBeVisible();
  const boylar = await boy(page, '.tc-ay1-is-eylem > button');
  expect(boylar).toHaveLength(2);
  expect(Math.min(...boylar)).toBeGreaterThanOrEqual(DOKUNMA);
  expect(await page.locator('.tc-ay1-is-satir').evaluateAll((l) => l.map((e) => e.scrollWidth - e.clientWidth).filter((x) => x > 1))).toEqual([]);
});

test('karttan başlatma: önce sorar, durdurma ve başlatma tek kez yazılır; çift dokunma sayım yazmaz', async ({ page, ac }) => {
  const kayit = await sahteTerminal(page, {}, { digerleri: ISLER });
  await page.route(/\/api\/uretim-emirleri\/terminal-kurallari$/, (r) => r.fulfill({ json: { ayarlar: [{ ayar: { anahtar: 'uretim-emirleri.terminal-kartsiz-baslatma', tur: 'secim', deger: 'gec', baslik: 'B', aciklama: 'A', secenekler: [] }, guncelleyen: null, zaman: null }], maddeler: [], yazabilir: false, gevsek: 0, sonYediGunGecis: 0 } }));
  const yollar: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/kayitlar/counts/ekle')) yollar.push(r.url()); });
  await ac('/uretim-terminali');
  await (await listeyiAc(page)).dblclick();
  const soru = page.getByRole('dialog', { name: 'Çalışan iş ne olsun?' });
  await expect(soru).toBeVisible();
  expect(kayit.olaylar).toEqual([]);
  await expect(soru.locator('[data-kilitli]')).toHaveCount(0);
  await soru.getByRole('button', { name: 'Durdur ve başlat' }).dblclick();
  await expect.poll(() => kayit.olaylar.map((x) => x.state), { timeout: 20_000 }).toEqual(['stopped', 'running']);
  await page.waitForTimeout(1500);
  expect(kayit.olaylar).toHaveLength(2);
  expect(yollar).toEqual([]);
});

for (const [ad, en, boyu, buyuk] of [['1280x720', 1280, 720, false], ['1024x768', 1024, 768, false], ['1280x800 %130 yazı', 1280, 800, true]] as const) test(`kısa geniş ekranda iş, İşler penceresinden başlar: ${ad}`, async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'ölçü burada verilir');
  await page.setViewportSize({ width: en, height: boyu });
  if (buyuk) await yazi130(page);
  const kayit = await sahteTerminal(page, {}, { digerleri: ISLER });
  await ac('/uretim-terminali');
  await page.locator('.tc-ie-bant').waitFor();
  await page.getByRole('button', { name: /^Sıradaki/ }).first().click();
  const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı/ });
  await expect(pencere.getByRole('button', { name: 'Başlat' })).toHaveCount(0);
  // Rozetin yazısı zeminin üstünde okunur: çizilen rengi tasarımın o zemine ayırdığı renktir.
  const [yazi, beklenen] = await pencere.locator('.tc-ay1-tcark-ekranda').first().evaluate((e) => {
    const olcu = document.body.appendChild(document.createElement('i'));
    olcu.style.color = 'var(--on-hazard)';
    const b = getComputedStyle(olcu).color;
    olcu.remove();
    return [getComputedStyle(e).color, b];
  });
  expect(yazi).toBe(beklenen);
  await pencere.getByText('UE-ORN-IKI').click();
  const baslat = pencere.getByRole('button', { name: 'Başlat' });
  await expect(baslat).toBeInViewport({ ratio: 1 });
  await baslat.click();
  await expect(page.getByRole('dialog', { name: 'Çalışan iş ne olsun?' })).toBeVisible();
  expect(kayit.olaylar).toEqual([]);
  expect(Math.min(...await boy(page, '.tc-pencere-alt .tc-dugme'))).toBeGreaterThanOrEqual(DOKUNMA);
});

test('geniş terminalde iş adı ve operasyon dokunma ölçüsündedir', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', 'geniş düzenin öğeleri');
  await sahteTerminal(page);
  await ac('/uretim-terminali');
  // Bant, iş gelene kadar "Bu istasyonda iş yok" diye de çizilir; ölçü iş geldikten sonradır.
  await page.locator('.tc-ie-bant .tc-ie-hal').waitFor();
  for (const s of ['.tc-ie-ad', '.tc-ie-kimlik > button']) {
    const b = await boy(page, s);
    if (bilgi.project.name === 'g1280') expect(b.length, s).toBeGreaterThan(0);
    expect(b.filter((x) => x < DOKUNMA), s).toEqual([]);
  }
});
