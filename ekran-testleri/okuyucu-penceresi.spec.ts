import { expect, kartsizBaslatmaDurdurur, test } from './ortak.ts';

// El okuyucu klavye gibi hızlı yazar ve Enter ile bitirir. Pencere açılınca kişi hiçbir alana dokunmadan okutur: okutma pencerenin
// alanına yazılmalı, son Enter pencereyi kapatmamalı. Paket ORN- sentetik.
const paket = {
  opType: 'cnc', st: {}, partNo: 'ORN-PRC-3', part: 'ORN yatak', rev: 'A', op: 'Op 10 · Torna', machine: 'ORN-TORNA-1', target: 20, cycle: 30,
  due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], seq: 1, status: 'published',
  version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};

test.describe('terminal', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('İşi Başlat penceresinde okutma pencereyi kapatmaz; odak düğmedeyken de alana yazılır', async ({ page, ac }, bilgi) => {
    const p = { ...paket, id: `ekran-4675-${bilgi.testId}-${String(bilgi.retry)}`, no: 'UE-ORN-4675', tmi: { emirId: 9905, isEmriId: 99351, opNo: 10 } };
    await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: p.id, surum: 1, govde: p }] } }));
    await kartsizBaslatmaDurdurur(page);
    await ac('/uretim-terminali');
    const baslat = page.getByRole('button', { name: /İşi Başlat/ }).first();
    await expect(baslat).toBeEnabled({ timeout: 20_000 });
    await baslat.click();
    const pencere = page.getByRole('dialog', { name: 'Malzeme kartını okut' });
    await expect(pencere).toBeVisible();
    await page.keyboard.type('ORN-OKUTMA-1');
    await page.keyboard.press('Enter');
    const alan = pencere.getByLabel('Malzeme kartı', { exact: true });
    await expect(alan).toHaveValue('ORN-OKUTMA-1');
    await expect(pencere.getByText(/Kart okunamadı/)).toBeVisible();
    await pencere.getByRole('button', { name: 'Vazgeç' }).focus();
    // Okuyucu hızıyla tanınır (tuşlar arası 60 ms): tuşlar sayfanın içinden art arda gönderilir, yüklü makinede araya gecikme girmez.
    // Enter tutulmazsa tarayıcı odaktaki Vazgeç'i tıklar.
    const enterTutuldu = await page.evaluate((kod) => {
      const hedef = document.activeElement!;
      return [...kod, 'Enter'].map((key) => hedef.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))).at(-1) === false;
    }, 'ORN-OKUTMA-2');
    expect(enterTutuldu).toBe(true);
    await expect(alan).toHaveValue('ORN-OKUTMA-2');
    await expect(pencere).toBeVisible();
  });
});

test('depo araması ve yeni klasör: pencere açılınca yazılan kod alana gider, Enter kapatmaz', async ({ page, ac }) => {
  await ac('/stok/depo');
  // Kabuğun başlığı ekran dosyası inmeden görünür; "/" kısayolunu ekranın kendisi dinler.
  await expect(page.getByRole('heading', { name: 'Depo ve konumlar' })).toBeVisible();
  await page.keyboard.press('/');
  const ara = page.getByRole('dialog', { name: 'Ara', exact: true });
  await expect(ara).toBeVisible();
  await page.keyboard.type('ORN-YOK-4675');
  await page.keyboard.press('Enter');
  await expect(ara.getByRole('searchbox')).toHaveValue('ORN-YOK-4675');
  await expect(ara).toBeVisible();

  await ac('/ortak-dosyalar');
  const agacAc = page.getByRole('button', { name: 'Klasörler ve listeler', exact: true });
  const klasorAc = page.getByRole('button', { name: 'Üst düzeyde klasör aç' });
  await expect(agacAc.or(klasorAc).filter({ visible: true }).first()).toBeVisible();
  if (!(await klasorAc.isVisible())) await agacAc.click();
  await klasorAc.click();
  const klasor = page.getByRole('dialog', { name: 'Yeni klasör' });
  await expect(klasor).toBeVisible();
  await page.keyboard.type('ORN 4675 klasör');
  await page.keyboard.press('Enter');
  await expect(klasor.getByLabel('Klasör adı')).toHaveValue('ORN 4675 klasör');
  await expect(klasor).toBeVisible();
});
