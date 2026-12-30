import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: finans "Kayıt gir" olaylarının özetli formu. Belgeler gerçektir ve örnek veritabanına yazılır.
test.use({ hesap: 'ornek.muhasebe' });

const OLAYLAR = [
  'Satış yaptım', 'Müşteriden para geldi', 'Müşteriden çek / senet aldım', 'Müşteri iade etti', 'Alış yaptım / fatura geldi', 'Tedarikçiye ödeme yaptım', 'Maaş, SGK, vergi, kredi ödedim',
  'Tedarikçiye çek / senet verdim', 'Tedarikçiye iade ettim', 'Banka / kasa bakiyemi eşitle', 'Hesaplar arası para aktardım', 'Alacak ve borcu mahsup ettim', 'Avansı faturaya mahsup et',
];
const pencere = (page: Page, ad: string) => page.getByRole('dialog', { name: ad, exact: true });
async function olayAc(page: Page, ad: string) {
  await page.getByRole('dialog', { name: 'Ne oldu?' }).getByRole('button', { name: ad }).click();
  await expect(pencere(page, ad)).toBeVisible();
  return pencere(page, ad);
}
async function gonderilen(page: Page, bas: () => Promise<void>) {
  const cevap = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/finans/'));
  await bas();
  const c = await cevap;
  expect(c.status(), await c.text()).toBe(200);
  return c;
}

test('on üç olayın formu yana taşmaz; kaydet düğmesi ve sonuç görünür; "Olay seç" seçiciye döner', async ({ page, ag, ac }) => {
  if (page.viewportSize()!.width === 360) await yazi130(page);
  await ac('/finans');
  await page.locator('.tc-fy').getByRole('button', { name: 'Kayıt gir' }).click();
  for (const ad of OLAYLAR) {
    const p = await olayAc(page, ad);
    await expect(p.locator('button[type=submit]'), ad).toBeInViewport({ ratio: 1 });
    await expect(p.getByRole('status').first(), ad).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge, ad).toBeLessThanOrEqual(0);
    await p.getByRole('button', { name: 'Olay seç' }).click();
  }
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('tevkifatlı satışın özeti sunucunun yazdığı toplamdır; iki basış bir kez kaydeder; tahsilat işaretlenen faturayı kapatır', async ({ page, ac }) => {
  const firmalar = await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar?sayfa=1&sayfaBoyu=200`)).json() as { satirlar: { ad: string; tur: string; aktif: boolean }[] };
  const firma = firmalar.satirlar.find((f) => f.aktif && f.tur === 'musteri')!.ad;
  const not = `ORN kayıt ${String(Date.now())}`; // saat-serbest: notu koşudan koşuya ayırır; sonucu değiştirmez
  // Aynı firma, gün ve tutar yinelenen belge uyarısı verir: tutar her koşuda başkadır.
  const tutar = (100_000 + Math.floor(Math.random() * 90_000)) / 100;
  const giden: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /\/finans\/(belgeler|odemeler)\/ekle$/.test(r.url())) giden.push(r.url()); });
  await ac('/finans');
  const kayitGir = page.locator('.tc-fy').getByRole('button', { name: 'Kayıt gir' });
  await kayitGir.click();
  const satis = await olayAc(page, 'Satış yaptım');
  await satis.getByLabel(/^Müşteri/).fill(firma);
  await satis.getByLabel(/^Not/).fill(not);
  await satis.getByLabel(/^Tutar/).fill(String(tutar).replace('.', ','));
  await satis.getByLabel(/^Tevkifat/).selectOption('5/10');
  await satis.getByRole('button', { name: /^Vadeli/ }).click();
  await satis.getByLabel(/^Vade tarihi/).fill('2099-01-01');
  const yazan = (await satis.getByRole('status').first().textContent()) ?? '';
  const { belge } = await (await gonderilen(page, () => satis.getByRole('button', { name: /^Satışı kaydet/ }).dblclick())).json() as { belge: { toplam: string } };
  await expect(satis).toHaveCount(0);
  expect(giden).toHaveLength(1);
  expect(yazan).toContain(`Toplam ₺${Number(belge.toplam).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}`);

  await kayitGir.click();
  const tahsilat = await olayAc(page, 'Müşteriden para geldi');
  await tahsilat.getByLabel(/^Kimden geldi/).fill(firma);
  await tahsilat.getByRole('checkbox', { name: new RegExp(not) }).check();
  await expect(tahsilat.getByText(/1 fatura tamamen kapanacak\.$/)).toBeVisible();
  const c = await gonderilen(page, () => tahsilat.getByRole('button', { name: /^Tahsilatı kaydet/ }).click());
  expect(c.request().postDataJSON()).toMatchObject({ tutar: Number(belge.toplam), dagitimlar: [{ belgeTutari: Number(belge.toplam) }] });
  await expect(tahsilat).toHaveCount(0);
});
