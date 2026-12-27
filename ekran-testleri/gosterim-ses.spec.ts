import type { Page } from '@playwright/test';
import { gosterimler } from '../istemci/src/moduller/satin-alma/izle.ts';
import { ADRES, expect, test } from './ortak.ts';
import { oynatici, yardimdanAc } from './gosterim-testleri.ts';

// 5207: gösterimin sesi. Saat elle sarılmaz: ses gerçek sürede çalar.
test.use({ hesap: 'ornek.depo' });
const tanim = gosterimler[0]!;
const adimlar = tanim.bolumler[0].adimlar;

interface SesKaydi { oge: HTMLAudioElement | null; biten: string[] }
const sesiIzle = (page: Page) => page.addInitScript(() => {
  const kayit: SesKaydi = { oge: null, biten: [] };
  (window as unknown as { sesKaydi: SesKaydi }).sesKaydi = kayit;
  const Asil = window.Audio;
  window.Audio = function () {
    const a = new Asil();
    kayit.oge = a;
    a.addEventListener('ended', () => { kayit.biten.push(document.querySelector('.tc-gst-balon')?.textContent ?? ''); });
    return a;
  } as unknown as typeof Audio;
});
const ses = (page: Page) => page.evaluate(() => {
  const { oge, biten } = (window as unknown as { sesKaydi: SesKaydi }).sesKaydi;
  return { calar: oge !== null && !oge.paused, yer: oge?.currentTime ?? 0, hiz: oge?.playbackRate ?? 0, biten };
});
const dugme = (page: Page) => oynatici(page, tanim).getByRole('button', { name: 'Sesli anlatım (yapay ses)' });
const balon = (page: Page, n: number) => expect(page.locator('.tc-gst-balon')).toHaveText(adimlar[n]!.metin, { timeout: 15_000 });
const istekler = (page: Page): string[] => {
  const l: string[] = [];
  page.on('request', (r) => { if (r.url().includes('.mp3')) l.push(r.url()); });
  return l;
};

test('ses kapalı gelir; açılınca balondaki cümle okunur, cümle bitmeden adım geçmez', async ({ page, ac }) => {
  await sesiIzle(page);
  const inen = istekler(page);
  await ac(tanim.yol);
  await yardimdanAc(page, /Baştan sona/);
  await balon(page, 0);
  await expect(dugme(page)).toHaveAttribute('aria-pressed', 'false');
  expect(inen).toEqual([]);

  await dugme(page).click();
  await expect(oynatici(page, tanim).getByText('Yapay ses', { exact: true })).toBeVisible();
  await expect.poll(async () => (await ses(page)).yer).toBeGreaterThan(0.3);
  expect(inen).toHaveLength(1);
  expect(inen[0]).toMatch(new RegExp(`^${ADRES}/assets/`));

  await oynatici(page, tanim).getByRole('button', { name: 'Duraklat' }).click();
  const durdugu = (await ses(page)).yer;
  await page.waitForTimeout(400);
  expect(await ses(page)).toMatchObject({ calar: false, yer: durdugu });
  await oynatici(page, tanim).getByRole('button', { name: /^Hız/ }).click();
  await oynatici(page, tanim).getByRole('button', { name: 'Oynat' }).click();
  await balon(page, 1);
  expect((await ses(page)).biten).toEqual([adimlar[0].metin]);
  await expect.poll(() => ses(page)).toMatchObject({ calar: true, hiz: 1.5 });

  // Öteki adıma geçince okunan cümle kesilir, yenisi başlar.
  await oynatici(page, tanim).getByRole('button', { name: 'Sonraki adım' }).click();
  expect((await ses(page)).calar).toBe(false);
  // Cümle okunurken kapatılınca ses de susar.
  await expect.poll(async () => (await ses(page)).calar).toBe(true);
  await oynatici(page, tanim).getByRole('button', { name: 'Kapat' }).click();
  await expect.poll(async () => (await ses(page)).calar).toBe(false);
  await yardimdanAc(page, /Baştan sona/);
  await expect(dugme(page)).toHaveAttribute('aria-pressed', 'true');
  await balon(page, 0);
  await expect.poll(async () => (await ses(page)).calar).toBe(true);
  await dugme(page).click();
  expect((await ses(page)).calar).toBe(false);
  await expect(oynatici(page, tanim).getByText('Yapay ses', { exact: true })).toHaveCount(0);
});

test.describe('ses dosyası inmezse', () => {
  // Uygulamanın service worker'ının istekleri sayfanın yolundan geçmez; dosya onsuz kesilir.
  test.use({ serviceWorkers: 'block' });

  test('gösterim yazıyla sürer', async ({ page, ac }) => {
    await sesiIzle(page);
    const inen = istekler(page);
    await page.route('**/*.mp3', (r) => r.abort());
    await ac(tanim.yol);
    await yardimdanAc(page, /Baştan sona/);
    await balon(page, 0);
    await dugme(page).click();
    await balon(page, 1);
    expect(inen).not.toEqual([]);
    expect((await ses(page)).biten).toEqual([]);
  });
});
