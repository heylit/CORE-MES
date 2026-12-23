import { expect, test } from './ortak.ts';
import type { Page, TestInfo } from '@playwright/test';

// 4718: kalite istasyonunda lot kararının yanında kabul edilen adet sorulur; kararı veremeyen rolde sorulmaz. Paket ORN- sentetik.
const paket = {
  id: 'ekran-4718', no: 'UE-ORN-4718', opType: 'cnc', st: {}, partNo: 'ORN-PRC-3', part: 'ORN burç', rev: 'A', op: 'Op 30 · Son kontrol',
  machine: 'ORN-KONTROL', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [],
  primary: null, plan: [], steps: [], seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};

async function baslat(page: Page, bilgi: TestInfo, ac: (yol: string) => Promise<unknown>): Promise<void> {
  test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-KONTROL')); });
  const p = { ...paket, id: `${paket.id}-${bilgi.testId}-${String(bilgi.retry)}-${String(bilgi.repeatEachIndex)}-${String(process.pid)}` };
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: p.id, surum: 1, govde: p }] } }));
  await ac('/uretim-terminali');
  await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
  await expect(page.getByRole('button', { name: /Durdur/ }).first()).toBeVisible();
}

test.describe('kaliteci', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('kabul edilen adet kalanla önerilir; kusurlu düşer, kalandan fazlası Kabul\'ü kapatır', async ({ page, ac }, bilgi) => {
    await baslat(page, bilgi, ac);
    const lot = page.getByRole('region', { name: 'Lot kararı' });
    await lot.getByLabel('Bulunan Majör kusurlu').fill('1');
    await expect(lot.getByText('Kabul edilince 29 parça adıma sağlam yazılır.')).toBeVisible();
    await expect(lot.getByRole('button', { name: 'Kabul' })).toBeEnabled();
    await lot.getByLabel('Kabul edilen adet').fill('31');
    await expect(lot.getByText('En çok 30 parça kabul edilir.')).toBeVisible();
    await expect(lot.getByRole('button', { name: 'Kabul' })).toBeDisabled();
  });
});

test.describe('karar yetkisi olmayan operatör', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const [en, boy] of [[1280, 1000], [360, 780]] as const) {
    test(`${String(en)}: lot kararı ve kabul adedi yok; sayım yetkisiyle sağlam yazar`, async ({ page, ac }, bilgi) => {
      await page.setViewportSize({ width: en, height: boy });
      await baslat(page, bilgi, ac);
      const lot = page.getByRole('region', { name: 'Lot kararı' });
      await expect(lot.getByText('Bu rol lot kararı veremez')).toBeVisible();
      await expect(lot.getByLabel('Kabul edilen adet')).toHaveCount(0);
      await expect(lot.getByRole('button')).toHaveCount(0);
      const sayim = page.getByRole('region', { name: 'Sayım' });
      await sayim.getByLabel('Sağlam adet').fill('4');
      await sayim.getByRole('button', { name: 'Sağlam yaz' }).click();
      await expect(sayim.getByText('26 parça yazılmadı')).toBeVisible();
    });
  }
});

// 4725: telefonda üç durum düğmesinin simgesi, adı ve "Basılı tut" yazısı kendi kutusunda kalır, komşunun üstüne binmez.
test.describe('dar ekranda durum düğmeleri', () => {
  test.use({ hesap: 'ornek.kalite' });
  for (const yazi of ['100%', '130%']) {
    test(`360, yazı ${yazi}: simge ve yazılar düğmenin kutusunda kalır`, async ({ page, ac }, bilgi) => {
      await page.setViewportSize({ width: 360, height: 780 });
      await baslat(page, bilgi, ac);
      await page.addStyleTag({ content: `html { font-size: ${yazi}; }` });
      const tasan = await page.getByRole('group', { name: 'İş durumu' }).evaluate((grup) => [...grup.querySelectorAll('button')].flatMap((b) => {
        const k = b.getBoundingClientRect();
        const daire = b.querySelector('.tc-orb-yuz')!.getBoundingClientRect(), simge = b.querySelector('.tc-simge')!.getBoundingClientRect();
        const yazilar = [...b.querySelectorAll('.tc-orb-etiket, .tc-orb-ipucu')].filter((x) => {
          const a = document.createRange();
          a.selectNodeContents(x);
          const y = a.getBoundingClientRect();
          return y.width > 0 && (y.left < k.left || y.right > k.right || y.top < k.top || y.bottom > k.bottom);
        }).map((x) => x.textContent);
        return simge.bottom > daire.bottom || simge.right > daire.right ? [...yazilar, 'simge'] : yazilar;
      }));
      expect(tasan).toEqual([]);
    });
  }
});
