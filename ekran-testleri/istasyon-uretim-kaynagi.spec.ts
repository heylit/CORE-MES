import { mkdirSync } from 'node:fs';
import { expect, test } from './ortak.ts';

const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();

// 4248 K: üretim kaynağı İstasyonlar'da, istasyon formundaki Değiştir penceresinden seçilir (Terminal, SmartES, Elle). Yazma ucu
// (SmartES geçiş komutu) burada ORN- cevapla beslenir: örnek veride süren iş kurulmadan koşul o (süren işte Terminal + SmartES geçişi
// yapılamaz) görünür; gerçek yazma yapılmaz, her gövde önizlemedir.
const cevap = (calisanIs: string | null) => ({
  uygulandi: false, gecerlilik: null, bekleyenOnay: 0,
  etkilenen: [{ makineId: 900001, kod: 'ORN-MAK-01', once: 'terminal', sonra: 'ikisi', elleOnce: true, elleSonra: true, calisanIs }],
});

test('İstasyon formunda üretim kaynağı: SmartES eklenince önizleme; süren işte Uygula kapalı; hiç kaynak kalmazsa uyarı', async ({ page, ac, ag }, bilgi) => {
  const govdeler: { onizleme?: boolean; kaynak: string | null; elle?: boolean | null }[] = [];
  let calisanIs: string | null = 'ORN-UE-1/10';
  await page.route('**/api/smartes/gecis/degistir', async (r) => {
    govdeler.push(r.request().postDataJSON() as (typeof govdeler)[number]);
    await r.fulfill({ json: cevap(calisanIs) });
  });
  await ac('/istasyonlar/is-merkezleri');
  await page.getByRole('button', { name: / ayrıntı$/ }).first().click();
  const form = page.getByRole('dialog').filter({ hasText: 'İstasyon düzenle' });
  const alan = form.locator('.tc-ist-kaynak');
  await expect(alan.getByText('Üretim kaynağı')).toBeVisible();
  await alan.getByRole('button', { name: 'Değiştir' }).click();
  const pencere = page.getByRole('dialog').filter({ hasText: 'Üretim girişi nereden gelir' });
  await expect(pencere).toBeVisible();
  const uygula = pencere.getByRole('button', { name: 'Uygula' });
  await expect(uygula).toBeDisabled();

  const smartes = pencere.getByRole('checkbox', { name: 'SmartES' });
  await smartes.click();
  await expect(pencere.getByRole('alert')).toContainText('süren işi olan makinede yapılamaz');
  await expect(uygula).toBeDisabled();
  if (GORUNTU) {
    mkdirSync(GORUNTU, { recursive: true });
    await page.screenshot({ path: `${GORUNTU}/k1-suren-${bilgi.project.name.replace('g', '')}.png`, fullPage: true });
  }

  calisanIs = null;
  await smartes.click();
  await smartes.click();
  await expect(pencere.getByText(/^Etkilenen: ORN-MAK-01/)).toBeVisible();
  await expect(uygula).toBeEnabled();
  if (GORUNTU) await page.screenshot({ path: `${GORUNTU}/k1-pencere-${bilgi.project.name.replace('g', '')}.png`, fullPage: true });

  for (const ad of ['Terminal', 'SmartES', 'Elle (Üretim akışında Üretim ekle)']) {
    const kutu = pencere.getByRole('checkbox', { name: ad });
    if (await kutu.isChecked()) await kutu.click();
  }
  await expect(pencere.getByRole('alert')).toHaveText('En az bir kaynak seçin.');
  await expect(uygula).toBeDisabled();
  if (GORUNTU) await page.screenshot({ path: `${GORUNTU}/k1-bos-${bilgi.project.name.replace('g', '')}.png`, fullPage: true });

  await pencere.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(pencere).toBeHidden();
  expect(govdeler.length).toBeGreaterThan(0);
  expect(govdeler.every((g) => g.onizleme === true)).toBe(true);
  expect(ag.yazmalar.every((y) => y === 'POST /api/smartes/gecis/degistir')).toBe(true);
  expect(ag.hatalar).toEqual([]);
});
