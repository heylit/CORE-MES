import type { Locator, Page } from '@playwright/test';
import { ILK, ac5518, oynat, sunucu } from './kokpit-sira-sunucusu.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5518: İstasyonlar Gantt'ında işin üstüne bırakılan iş o işin önüne ya da ardına sıraya girer (saat kilitlenmez); boş saate ya da Alt ile
// bırakılan saate sabitlenir. Özetten Sabitle ve Sabitlemeyi çöz. Çalışma ve taslak ağ katmanında uydurmadır (ORN- veri); veritabanına yazılmaz.
// 360'ta tahta ve sürükleme yoktur.
test.use({ hesap: 'ornek.yonetici' });

// oran: hedef çubuğun eninde bırakılan yer; saat verilirse makine satırında o saat.
async function tut(page: Page, tahta: Locator, id: string, hedef: { is: string; oran: number } | { m: string; saat: number }): Promise<void> {
  await expect(page.locator('.tc-pyq-ipucu[data-pano], .tc-pyq-pano')).toHaveCount(0);
  const k = (await tahta.locator(`[data-is="${id}"]`).boundingBox())!, a = (await tahta.locator('[data-is="A.a1"]').boundingBox())!, px = k.width / 6;
  const h = 'is' in hedef ? await tahta.locator(`[data-is="${hedef.is}"]`).boundingBox() : null;
  const x = 'is' in hedef ? h!.x + h!.width * hedef.oran : a.x + (hedef.saat - 12) * px + 6, y = 'is' in hedef ? h!.y + h!.height / 2 : k.y + k.height / 2;
  await page.mouse.move(k.x + 6, k.y + k.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
}

test('Kokpit 5518: işin üstüne bırakılan iş önüne ya da ardına sıraya girer, şerit gerçek yeri yazar; onay sorulmaz; Alt ve boş saat sabitler; kendi yerine ve canlıda sabit iş yazmaz; yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta ve sürükleme yok');
  const s = await sunucu(page), { kokpit, tahta } = await ac5518(page, ac);
  const onay = page.getByRole('button', { name: 'Uygula' }), kutu = page.locator('[data-pano-sira]'), serit = page.locator('[data-sira-sonucu]');
  const komut = () => s.komutlar.at(-1);

  // Sol yarı: önüne. Yer kesin değildir, saat söylenmez; sunucuya önizleme sorulmaz.
  await tut(page, tahta, 'D.a1', { is: 'B.a1', oran: 0.25 });
  await expect(kutu).toHaveText(/^ORN-T1, .*B.* önüne istenir; yeri ve saati dizilince belli olur$/);
  await expect(tahta.locator('.tc-pyq-hayalet[data-sira="once"]')).toBeVisible();
  await expect(tahta.locator('.tc-pyq-hiza')).toHaveCount(0);
  await expect(kokpit.getByText(/Bırakın: iş sıraya girer/)).toBeVisible();
  await expect(kokpit.getByText(/Bırakın: iş sıraya girer/)).not.toContainText('İlk boş yer');
  if (process.env['TMIV2_EKRAN_GORUNTU']) await page.screenshot({ path: `${process.env['TMIV2_EKRAN_GORUNTU']}/5518-onune-${bilgi.project.name}.png` });
  await page.mouse.up();
  await expect.poll(() => s.komutlar).toEqual([{ tur: 'istasyon-sira', tezgah: 'M1', isId: 'D.a1', sira: ['A.a1', 'D.a1'] }]);
  await expect(serit).toHaveAttribute('data-sira-sonucu', 'tuttu');
  await expect(onay).toHaveCount(0);
  await expect(serit).toContainText('İstenen yerde');
  expect(s.onizleme).toBe(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  if (process.env['TMIV2_EKRAN_GORUNTU']) await page.screenshot({ path: `${process.env['TMIV2_EKRAN_GORUNTU']}/5518-serit-${bilgi.project.name}.png` });
  await page.locator('[data-tasima]').getByRole('button', { name: 'Geri al' }).click();
  await expect(serit).toHaveCount(0);
  await expect.poll(() => s.satirlar.length).toBe(0);

  // Sağ yarı: ardına.
  await tut(page, tahta, 'D.a1', { is: 'B.a1', oran: 0.75 });
  await expect(kutu).toContainText('ardına istenir');
  await page.mouse.up();
  await expect.poll(() => komut()).toEqual({ tur: 'istasyon-sira', tezgah: 'M1', isId: 'D.a1', sira: ['A.a1', 'B.a1', 'D.a1'] });
  await page.locator('[data-tasima]').getByRole('button', { name: 'Geri al' }).click();
  await expect.poll(() => s.satirlar.length).toBe(0);

  // Süren işin önüne geçilmez: ardına girer.
  await tut(page, tahta, 'B.a1', { is: 'E.a1', oran: 0.7 });
  await expect(kutu).toContainText(/yeri sabit .* ardına istenir/);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(onay).toHaveCount(0);

  // Kendi yerine bırakma ve canlıda sabit iş: komut yok.
  const once = s.komutlar.length;
  await tut(page, tahta, 'B.a1', { is: 'A.a1', oran: 0.8 });
  await page.mouse.up();
  await expect(onay).toHaveCount(0);
  await tut(page, tahta, 'K.a1', { is: 'B.a1', oran: 0.25 });
  await expect(page.locator('[data-pano-ihlal]')).toHaveText('İş canlı planda sabitlenmiş.');
  await page.mouse.up();
  if (process.env['TMIV2_EKRAN_GORUNTU']) await page.screenshot({ path: `${process.env['TMIV2_EKRAN_GORUNTU']}/5518-sabit-${bilgi.project.name}.png` });
  await expect(kokpit.locator('[data-ortak-sabit="K.a1"]')).toContainText('emrin bütün sabitlemeleri kalkar');
  await expect(onay).toHaveCount(0);
  await kokpit.locator('[data-ortak-sabit]').getByRole('button', { name: 'Tamam' }).click();
  expect(s.komutlar.length).toBe(once);

  // Alt ile işin üstüne: saate sabitlenir. Boş saat: bugünkü gibi sabitlenir.
  await page.keyboard.down('Alt');
  await tut(page, tahta, 'D.a1', { is: 'B.a1', oran: 0.25 });
  await expect(kutu).toHaveCount(0);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(() => komut()).toMatchObject({ tur: 'tasi', isId: 'D.a1', tezgah: 'M1' });
  await expect(serit).toHaveCount(0);
  await tut(page, tahta, 'C.a1', { m: 'M1', saat: 34 });
  await expect(kutu).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(() => komut()).toMatchObject({ tur: 'tasi', isId: 'C.a1', tezgah: 'M1' });
  expect(Number(komut()?.['baslangic'])).toBeGreaterThan(30);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 5518: süren iş dolu yere bırakılınca saate sabitlenir, kutu söyler; özette Sabitle tam saati yazar, çözünce yer değişmez', async ({ page, ac, ag }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta ve sürükleme yok');
  const s = await sunucu(page), { kokpit, tahta } = await ac5518(page, ac);
  await tut(page, tahta, 'E.a1', { is: 'B.a1', oran: 0.25 });
  await expect(page.locator('[data-pano-saate]')).toContainText('o saate sabitlenir');
  await expect(page.locator('[data-pano-sira]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await tahta.locator('[data-is="C.a1"]').click();
  if (bilgi.project.name === 'g768') await page.getByRole('button', { name: 'Özeti aç' }).first().click();
  const dugme = kokpit.locator('[data-sabitle="C.a1"]');
  await expect(dugme).toHaveText('Sabitle');
  await dugme.click();
  await expect.poll(() => s.komutlar).toEqual([{ tur: 'tasi', isId: 'C.a1', tezgah: 'M1', baslangic: 24.3 }]);
  await expect(dugme).toHaveText('Sabitlemeyi çöz');
  await expect(dugme).toBeEnabled();
  if (process.env['TMIV2_EKRAN_GORUNTU']) await page.screenshot({ path: `${process.env['TMIV2_EKRAN_GORUNTU']}/5518-ozet-${bilgi.project.name}.png` });
  await dugme.click();
  await expect.poll(() => s.komutlar.at(-1)).toEqual({ tur: 'sabitleme-coz', isId: 'C.a1' });
  await expect(dugme).toHaveText('Sabitle');
  expect(oynat(s.satirlar.map((x) => x.komut)).ops['C.a1']).toEqual(ILK['C.a1']);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
