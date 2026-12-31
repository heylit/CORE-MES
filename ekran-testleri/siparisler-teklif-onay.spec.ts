import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4935 (TKL-26): fiyatı birim fiyattan düşürülen sürüm onay bekler; nedeni sayfada yazar, formu e-posta sunmaz ve ekrandan onaylanır.
interface Teklif { id: number; surum: number; satirlar: { id: number }[] }

async function post(page: Page, yol: string, data: object): Promise<Teklif> {
  const c = await page.request.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
  expect(c.status(), await c.text()).toBe(200);
  return await c.json() as Teklif;
}

test('Fiyatı düşürülen teklif sürümü onay bekler: neden, form uyarısı ve onay taşmadan çizilir', async ({ page, ag, ac }) => {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  test.skip(firma === undefined, 'örnek veride müşteri firması yok');
  let t = await post(page, '/siparisler/teklifler/ekle', {
    firmaId: firma?.id, baslik: 'Ekran testi teklif onayı', satirlar: [{ malzemeNo: null, tanim: `Ekran testi ${randomUUID().slice(0, 8)}`, miktar: '40' }],
  });
  for (const birimFiyat of ['10', '8']) {
    t = await post(page, `/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: t.satirlar.map((s) => ({ satirId: s.id, birimFiyat })), kdvOrani: '20' });
  }
  await ac(`/siparisler/teklifler/${String(t.id)}`);
  await expect(page.getByText('fiyat, önce verilen en yüksek fiyatın %20 altında, sınır %10')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Teklif formu' }).click();
  const form = page.getByRole('dialog', { name: /^Teklif formu/ });
  await expect(form.getByText('Bu sürüm onaylanmadan müşteriye verilmez')).toBeVisible();
  await expect(form.getByRole('button', { name: 'E-posta' })).toHaveCount(0);
  expect((await tasmaOlc(page)).belge, 'form açıkken yatay taşma').toBeLessThanOrEqual(0);
  await form.getByRole('button', { name: 'Kapat', exact: true }).last().click();
  await expect(form).toHaveCount(0);

  await page.getByRole('button', { name: 'Teklifi onayla' }).click();
  const pencere = page.getByRole('dialog', { name: 'Teklifi onayla' });
  await expect(pencere.getByText('%20 altında')).toBeVisible();
  await pencere.getByRole('button', { name: 'Onayla' }).click();
  await expect(page.getByText(/^Onaylayan: /).first()).toBeVisible();
  await expect(page.getByText('Müdür onayı bekliyor')).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
});
