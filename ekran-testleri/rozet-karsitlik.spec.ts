import type { Locator } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 5204: açık temada durum rengi kendi açık zemininde 4,5:1'in altında kalıyordu. Rozet yazısı her tonda ve her temada okunur.
test.use({ hesap: 'ornek.yonetici' });

// Dört temada, verilen yerdeki her tonun yazı karşıtlığı: ataların zeminleri üst üste binmiş hâliyle ölçülür. Ölçü rozeti yere eklenir ve
// kaldırılır, böylece yerin kendi kuralları (değişen mürekkep, seçili zemin) da sınanır. 4,5'in altında kalanlar döner.
// `kendiYazisi`: yerde rozet yoksa (iş emri süzgeci) yerin kendi yazısı ölçülür.
const okunmayanlar = (yer: Locator, kendiYazisi = false) => yer.evaluate((kutu: HTMLElement, kendi) => {
  const kok = document.documentElement;
  const tuval = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const parlaklik = (renkler: string[]) => {
    for (const r of renkler) { tuval.fillStyle = r; tuval.fillRect(0, 0, 1, 1); }
    const [a = 0, b = 0, c = 0] = [...tuval.getImageData(0, 0, 1, 1).data].map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * a + 0.7152 * b + 0.0722 * c;
  };
  const sonuc: string[] = [];
  let sayi = 0;
  for (const tema of ['light', 'dark']) {
    for (const yuksek of [false, true]) {
      kok.dataset.theme = tema;
      kok.toggleAttribute('data-kontrast', yuksek);
      for (const ton of kendi ? ['yazı'] : ['bilgi', 'tamam', 'uyari', 'hata', 'pasif']) {
        const rozet = kendi ? kutu : document.createElement('span');
        rozet.style.transition = 'none';
        if (!kendi) {
          rozet.className = `tc-rozet tc-rozet-${ton}`;
          rozet.textContent = 'Ölçü';
          kutu.append(rozet);
        }
        const zeminler: string[] = [];
        for (let e: Element | null = rozet; e; e = e.parentElement) zeminler.unshift(getComputedStyle(e).backgroundColor);
        const [koyu = 0, acik = 0] = [parlaklik(zeminler), parlaklik([...zeminler, getComputedStyle(rozet).color])].sort((x, y) => x - y);
        if (!kendi) rozet.remove();
        sayi += 1;
        const oran = (acik + 0.05) / (koyu + 0.05);
        if (oran < 4.5) sonuc.push(`${tema}${yuksek ? ' yüksek karşıtlık' : ''} ${ton} ${oran.toFixed(2)}`);
      }
    }
  }
  return { sayi, sonuc };
}, kendiYazisi);

test('panelde ve sayfa zemininde her ton okunur', async ({ page, ac }) => {
  await ac('/kalite-merkezi/cihazlar');
  await expect(page.locator('.tc-rozet').first()).toBeVisible();
  for (const zemin of ['--panel-solid', '--bg']) {
    await page.evaluate((z) => {
      const kutu = document.createElement('div');
      kutu.dataset.olcuYeri = z;
      kutu.style.background = `var(${z})`;
      document.body.append(kutu);
    }, zemin);
    expect(await okunmayanlar(page.locator(`[data-olcu-yeri="${zemin}"]`)), zemin).toEqual({ sayi: 20, sonuc: [] });
  }
});

// Lacivert üst çubukta yazı rengi beyaza döner, rozetin zemini açık kalır. Saatin yanındaki rozet 1440 altında gizlidir.
test('üretim terminalinin üst çubuğunda her ton okunur', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'şerit yalnız geniş ekranda üst çubuktadır');
  await page.setViewportSize({ width: 1600, height: 900 });
  await ac('/uretim-terminali');
  const rozet = page.locator('.tc-kabuk-ust .tc-ay1-kabukta .tc-rozet').first();
  await expect(rozet).toBeVisible();
  expect(await okunmayanlar(rozet.locator('..'))).toEqual({ sayi: 20, sonuc: [] });
});

test('emrin iş emri süzgecinde seçili sayacın yazısı her temada okunur', async ({ page, ac }) => {
  await ac('/uretim-emirleri');
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-00002/ }).first().click();
  const sayac = page.locator('.tc-iet-suzgec').getByRole('button').first();
  await sayac.click();
  await expect(sayac).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0);
  expect(await okunmayanlar(sayac, true)).toEqual({ sayi: 4, sonuc: [] });
});

test('Kalite Merkezi formunda bulunulan adımın eksik sayısı okunur', async ({ page, ac }) => {
  await ac('/kalite-merkezi/muayeneler');
  await page.getByRole('button', { name: /Muayene kaydet/ }).first().click();
  const adim = page.getByRole('dialog').getByRole('navigation', { name: 'Adımlar' }).locator('button[aria-current="step"]');
  await expect(adim).toBeVisible();
  expect(await okunmayanlar(adim)).toEqual({ sayi: 20, sonuc: [] });
});

test('tedarikçi değerlendirmesinde seçili satırın rozeti okunur', async ({ page, ac }) => {
  await ac('/musteri-tedarikci/degerlendirme');
  const satir = page.getByRole('table', { name: 'Değerlendirme matrisi' }).locator('tbody tr').first();
  await satir.click();
  const ad = page.locator('.tc-mt-ad[data-secili]');
  await expect(ad).toBeVisible();
  await page.mouse.move(0, 0);
  expect(await okunmayanlar(ad)).toEqual({ sayi: 20, sonuc: [] });
});
