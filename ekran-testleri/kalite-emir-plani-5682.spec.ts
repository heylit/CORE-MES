import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { cizimHazir, doluEmirSahte, EMIR, OZEL_EMIR, OZEL_PLAN } from './kalite-uretim-emri-sahte.ts';

// 5682: numune planı üretim emrinden seçilir. TMIV2_EKRAN_GORUNTU verilirse her ekranın çekimi oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
async function bak(page: Page, ad: string): Promise<void> {
  expect((await tasmaOlc(page)).belge, `${ad} yana taşmaz`).toBeLessThanOrEqual(0);
  if (!GORUNTU) return;
  mkdirSync(GORUNTU, { recursive: true });
  const { width } = page.viewportSize()!;
  await page.screenshot({ path: `${GORUNTU}/${String(width)}-${ad}.png` });
  if (width === 360) writeFileSync(`${GORUNTU}/360-${ad}.tasma.json`, JSON.stringify(await tasmaOlc(page)));
}
async function planAc(page: Page, op: number) {
  await page.getByText(EMIR.no).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: `OP ${String(op)} aç` }).click();
  await page.getByRole('dialog', { name: new RegExp(`^OP ${String(op)} `) }).getByRole('button', { name: 'Değiştir' }).click();
  const pencere = page.getByRole('dialog', { name: /: numune planı/ });
  await expect(pencere.getByRole('group', { name: 'Plan nerede geçsin' })).toBeVisible();
  return pencere;
}

test.use({ hesap: 'ornek.yonetici' });

for (const yazi of [100, 130]) {
  test(`plan penceresi: ölçü tek tek seçilir, yalnız bu emre ya da parçaya yazılır (yazı %${String(yazi)})`, async ({ page, ac }) => {
    if (yazi === 130) await yazi130(page);
    const ek = yazi === 130 ? '130-' : '';
    const { giden } = await doluEmirSahte(page);
    await ac('/kalite-merkezi/is-emirleri');
    const pencere = await planAc(page, 10);
    await bak(page, `${ek}14-plan`);
    await pencere.getByLabel('2. kural ölçüler').selectOption({ label: 'Ölçüleri tek tek seç' });
    const olculer = pencere.getByRole('group', { name: '2. kuralın ölçüleri' });
    for (const no of [2, 5, 6, 8, 10]) await olculer.getByRole('checkbox', { name: new RegExp(`^${String(no)} · `) }).uncheck();
    await olculer.scrollIntoViewIfNeeded();
    await bak(page, `${ek}15-plan-olcu-secimi`);
    const kaydet = pencere.getByRole('button', { name: 'Kaydet' });
    await expect(kaydet).toBeInViewport({ ratio: 1 });
    await pencere.getByRole('radio', { name: 'Parçanın planı olsun' }).check();
    await expect(pencere.getByText(/3 açık emri daha yeni plana geçer/)).toBeVisible();
    await bak(page, `${ek}16-plan-parcanin-olsun`);
    await pencere.getByRole('radio', { name: 'Yalnız bu emirde' }).check();
    await kaydet.click();
    await expect(page.getByText(`Numune planı ${EMIR.no} için kaydedildi.`)).toBeVisible();
    expect(giden).toEqual([expect.objectContaining({ hedef: 'emir', emirSurumu: null, parcaSurumu: 1, kurallar: [expect.objectContaining({ ne: 'ilk', kapi: true }), expect.objectContaining({ ne: 'her', balonlar: [1, 3, 4, 7, 9, 11, 12] })] })]);
  });

  test(`kalite adımında lot kuralı: bu lotta kaç parça ölçüleceği yazar (yazı %${String(yazi)})`, async ({ page, ac }) => {
    if (yazi === 130) await yazi130(page);
    await doluEmirSahte(page);
    await ac('/kalite-merkezi/is-emirleri');
    const pencere = await planAc(page, 40);
    await expect(pencere.getByText(/^40 parçalık lotta 13 parça ölçülür/)).toBeVisible();
    await bak(page, `${yazi === 130 ? '130-' : ''}17-lot-kurali`);
  });
}

test('emre özel plan ve kısıtları sayfada yazar; resimden kalkan ölçü kaydı durdurur; ilk parça onayı kalkınca sorulur', async ({ page, ac }) => {
  await doluEmirSahte(page, OZEL_EMIR, OZEL_PLAN);
  await ac('/kalite-merkezi/is-emirleri');
  await page.getByText(EMIR.no).filter({ visible: true }).first().click();
  await expect(page.getByText(/^OP 25 için bu emre yazılmış numune planı kullanılmıyor/)).toBeVisible();
  await bak(page, '18-ozel-emir');
  await page.getByRole('button', { name: 'OP 40 aç' }).click();
  const lot = page.getByRole('dialog', { name: /^OP 40 / });
  await expect(lot.getByText('Emrin lot kuralı uygulanmıyor')).toBeVisible();
  await expect(lot.getByText('Reddedilen lot sonuçlanmadan plan değişmez')).toBeVisible();
  if (page.viewportSize()!.width >= 1280) await cizimHazir(page);
  await bak(page, '19-lot-kisitlari');
  await lot.getByRole('button', { name: 'Kapat' }).first().click();
  await page.getByRole('button', { name: 'OP 10 aç' }).click();
  await expect(page.getByText('Terminaldeki iş eski numune planıyla duruyor')).toBeVisible();
  await page.getByRole('dialog', { name: /^OP 10 / }).getByRole('button', { name: 'Değiştir' }).click();
  const pencere = page.getByRole('dialog', { name: /: numune planı/ });
  await expect(pencere.getByText(/^Bu emrin kendi planı var: Deneme Kaliteci/)).toBeVisible();
  await expect(pencere.getByText('Ölçü 14 resimde yok; işaretini kaldırın.')).toBeVisible();
  await bak(page, '20-ozel-plan');
  // İşareti kalkan satır listeden de kalkar.
  await pencere.getByRole('checkbox', { name: '14 · resimde yok' }).click();
  await pencere.getByRole('button', { name: '1. kuralı sil' }).click();
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByRole('dialog', { name: 'İlk parça onayı istenmeyecek' })).toBeVisible();
  await bak(page, '21-ilk-parca-sorusu');
});
