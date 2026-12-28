import { randomUUID } from 'node:crypto';
import { request } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 5124: onaylı talebin onayı 3 nokta menüsünden kaldırılır, bütün alanları düzenlenir, yeniden onaylanır. Cevaplar gerçek sunucudan gelir;
// test kendi talebini API'den açar ve onaylatır.
async function api<T>(hesap: 'ornek.satinalma' | 'ornek.mudur', yol: string, govde?: object): Promise<T> {
  const istek = await request.newContext({ baseURL: ADRES, storageState: oturumDosyasi(hesap) });
  try {
    const c = govde === undefined ? await istek.get(`/api${yol}`) : await istek.post(`/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data: govde });
    expect(c.status(), await c.text()).toBe(200);
    return await c.json() as T;
  } finally { await istek.dispose(); }
}
async function onayliTalep(): Promise<{ id: string; no: string; baslik: string }> {
  const { malzemeler } = await api<{ malzemeler: { no: number }[] }>('ornek.satinalma', '/satin-alma-malzeme-secenekleri?tur=malzeme');
  const t = await api<{ id: string; no: string; surum: number; baslik: string }>('ornek.satinalma', '/satin-alma-talepleri/hizli-ac', {
    id: randomUUID(), tur: 'malzeme', kategori: 'Sarf', aciklama: 'ORN deneme', uretimEmriId: null, kalemler: [{ malzemeNo: malzemeler[0]!.no, ad: '', birim: '', miktar: '3', aciklama: '' }],
  });
  await api('ornek.mudur', `/satin-alma-talepleri/${t.id}/talep-onayi`, { sonuc: 'onay', asama: 'onay', notlar: 'ORN planlama izinde', surum: t.surum });
  return t;
}

test.use({ hesap: 'ornek.satinalma' });

test('5124 onayı kaldır, düzenle, yeniden onaya gönder, onayla', async ({ page, ac, browser }) => {
  test.setTimeout(90_000);
  const t = await onayliTalep();
  await ac(`/satin-alma/talepler?talep=${t.id}`);
  await expect(page.getByRole('heading', { name: `${t.no} · ${t.baslik}` })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Düzenle', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /diğer işlemler$/ }).click();
  await page.getByRole('menuitem', { name: 'Onayı kaldır' }).click();
  const pencere = page.getByRole('dialog', { name: `${t.no} onayı kaldırılsın mı?` });
  await pencere.getByLabel('Gerekçe').fill('ORN ölçü değişti');
  await pencere.getByRole('button', { name: 'Onayı kaldır' }).click();
  await expect(page.getByText('Talebin onayı kaldırıldı')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Gerekçe: ORN ölçü değişti/)).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Düzenle', exact: true }).click();
  const form = page.getByRole('dialog').last();
  await form.getByLabel('Başlık').fill('ORN yeni başlık');
  await form.getByLabel('Öncelik').selectOption('acil');
  await form.getByLabel(/^Miktar/).first().fill('7');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await form.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await expect(page.getByText('Kaydedildi, onaya gönderilmedi')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: `${t.no} · ORN yeni başlık` })).toBeVisible();
  await page.getByRole('button', { name: 'Yeniden onaya gönder' }).click();
  await expect(page.getByText('Yeniden 1. onay bekliyor (Planlama Müdürü)').first()).toBeVisible({ timeout: 20_000 });

  const mudur = await browser.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.mudur'), viewport: page.viewportSize() });
  try {
    const m = await mudur.newPage();
    await m.goto(`/satin-alma/talepler?talep=${t.id}`);
    const bant = m.getByRole('region', { name: 'Talep onayı' });
    await bant.getByLabel('Not (zorunlu)').fill('ORN planlama izinde', { timeout: 20_000 });
    await bant.getByRole('button', { name: 'Beklemeden onayla', exact: true }).click();
    await expect(m.getByText(`${t.no} onaylandı; kaldığı yerden sürüyor.`)).toBeVisible();
  } finally { await mudur.close(); }
  await ac(`/satin-alma/talepler?talep=${t.id}`);
  await expect(page.getByRole('button', { name: /diğer işlemler$/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Düzenle', exact: true })).toHaveCount(0);
});
