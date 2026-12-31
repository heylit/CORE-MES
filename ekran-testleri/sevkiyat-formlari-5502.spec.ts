import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: Yeni iş ve iş düzenleme pencereleri ortak özetli formda. Kayıtlar gerçek sunucuya yazılır, sonunda kaldırılır.
test.use({ hesap: 'ornek.yonetici' });

const hazir = async (page: Page) => { if (page.viewportSize()!.width === 360) await yazi130(page); };
const tasmaz = async (page: Page) => {
  expect(await kutusundanTasanlar(page, '[role="dialog"] .tc-ozf-alanlar > *, [role="dialog"] button'), 'kutusundan taşan').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
};
const yollanan = (page: Page, son: string) => { const l: { kimlik: string | undefined; govde: Record<string, unknown> }[] = []; page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith(son)) l.push({ kimlik: r.headers()['istek-kimligi'], govde: r.postDataJSON() as Record<string, unknown> }); }); return l; };
const post = async (page: Page, yol: string) => { expect((await page.request.post(`${ADRES}/api${yol}`, { data: {}, headers: { origin: ADRES, 'istek-kimligi': randomUUID() } })).status(), yol).toBe(200); };

test('Yeni iş: iki malzeme iki ayrı iş açar, cevabı kaybolan ilk basış değiştirilince ikinci iş açılmaz', async ({ page, ac }) => {
  await hazir(page);
  const istek = yollanan(page, '/sevkiyat/tum-isler/elle'), ek = randomUUID().slice(0, 6), acilan: number[] = [];
  try {
    await ac('/sevkiyat/tum-isler');
    await page.getByRole('button', { name: 'Yeni iş', exact: true }).click();
    const p = page.getByRole('dialog', { name: 'Yeni iş' }), kaydet = p.locator('button[type=submit]'), daha = p.getByRole('button', { name: 'Kaydet, bir malzeme daha' });
    await kaydet.click();
    await expect(p.getByText('Listeden firma seçin.')).toBeVisible();
    await expect(p.getByText('Ne taşınacağını yazın.')).toBeVisible();
    await expect(kaydet).toBeInViewport({ ratio: 1 });
    await tasmaz(page);
    await p.getByRole('button', { name: 'Kayıtlı değil, adres yazacağım' }).click();
    await p.getByLabel(/yer ya da adres/).fill(`ORN Sanayi ${ek}`);
    await p.getByLabel(/^Ne \*/).fill('ORN lama');
    await p.getByLabel(/^Miktar/).fill('1.000');
    await daha.click();
    await expect(p.getByText(/^Nokta belirsiz: 1000/)).toBeVisible();
    expect(istek).toEqual([]);
    await p.getByLabel(/^Miktar/).fill('1000');
    const cevap = page.waitForResponse('**/sevkiyat/tum-isler/elle');
    await daha.dblclick();
    acilan.push(...(await (await cevap).json() as { kalemIdleri: number[] }).kalemIdleri);
    await expect(p.getByLabel(/^Ne \*/)).toHaveValue('');
    expect(istek).toHaveLength(1);
    expect(istek[0]!.govde).toMatchObject({ adet: '1000', kilogram: null });

    // İkinci malzeme sunucuya yazılır, cevabı yolda kaybolur.
    let kes = true;
    await page.route('**/sevkiyat/tum-isler/elle', async (r) => {
      if (!kes) { await r.continue(); return; }
      const c = await r.fetch();
      acilan.push(...(await c.json() as { kalemIdleri: number[] }).kalemIdleri);
      await r.abort();
    });
    await p.getByLabel(/^Ne \*/).fill('ORN lama');
    await kaydet.click();
    await expect(p.getByText(/^Cevap gelmedi; iş yazılmış olabilir/)).toBeVisible({ timeout: 20_000 });
    kes = false;
    await p.getByLabel(/^Ne \*/).fill('ORN kare');
    await kaydet.click();
    await expect(p.getByText(/ilk deneme yazılmış; yeni iş açılmadı/)).toBeVisible();
    expect(new Set(istek.slice(1).map((x) => x.kimlik)).size).toBe(1);
    expect(istek[1]!.kimlik).not.toBe(istek[0]!.kimlik);
    expect(new Set(acilan).size, 'sunucuda iki iş').toBe(2);
    await expect(p.getByRole('button', { name: 'Kaydedilen 1 işle devam et' })).toBeVisible();
    await tasmaz(page);
  } finally { for (const id of new Set(acilan)) await post(page, `/sevkiyat/bekleyenler/${String(id)}/kaldir`); }
});

test('İş formu: okunamayan ağırlık durur; havuza eklenince form boşalır, sormadan kapanır', async ({ page, ac }) => {
  await hazir(page);
  const istek = yollanan(page, '/sevkiyat/isler/ekle'); let isId: number | null = null;
  try {
    await ac('/sevkiyat/hafta?tarih=2098-03-05&yeni=1');
    const p = page.getByRole('dialog', { name: 'Yeni iş' }), ekle = p.locator('button[type=submit]');
    await p.getByLabel(/^Teslim noktası/).selectOption({ index: 1 });
    await p.getByLabel(/^Ağırlık/).fill('12a');
    await ekle.click();
    await expect(p.getByText('Sayı yazın, ör. 40 ya da 40,5.')).toBeVisible();
    await expect(p.getByLabel(/^Ağırlık/)).toBeFocused();
    expect(istek).toEqual([]);
    await p.getByLabel(/^Ağırlık/).fill('1250,5');
    await expect(ekle).toBeInViewport({ ratio: 1 });
    await tasmaz(page);
    const cevap = page.waitForResponse('**/sevkiyat/isler/ekle');
    await ekle.dblclick();
    isId = (await (await cevap).json() as { is: { id: number } }).is.id;
    await expect(p.getByLabel(/^Ağırlık/)).toHaveValue('');
    expect(istek).toHaveLength(1);
    expect(istek[0]!.govde).toMatchObject({ agirlikKilogram: 1250.5, paletSayisi: null, tarih: '2098-03-05' });
    await p.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } finally { if (isId !== null) await post(page, `/sevkiyat/isler/${String(isId)}/iptal-et`); }
});
