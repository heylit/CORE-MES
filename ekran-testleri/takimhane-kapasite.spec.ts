import type { APIRequestContext } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4107: aparat kapasitesi ve kesinti takvimi Takımhane > Aparat > "Kapasite ve kesinti" sekmesindedir; Reçete ve Rota > Kaynaklar'da
// artık sekmesi yoktur. Yazma ve yetki ayrıntısı birim testindedir (Kapasite.test.tsx); burada yalnız okunur, yazma gitmez.
test.use({ hesap: 'ornek.yonetici' });

// Örnek veride kapasite yoktur: tek genişlikte (üç genişlik aynı veritabanını paylaşır) örnek sarf kartına bir kapasite ve gelecek
// haftaya bir bakım kesintisi yazılır; varsa yeniden yazılmaz.
async function ornekKapasite(istek: APIRequestContext): Promise<void> {
  const l = await istek.get(`${ADRES}/api/istasyonlar/aparat-kapasiteleri`);
  expect(l.status(), await l.text()).toBe(200);
  if ((await l.json() as { kapasiteler: unknown[] }).kapasiteler.length > 0) return;
  const c = await istek.get(`${ADRES}/api/cnc-kurulum/takimlar/stok-kartlari?metin=SF-ORN-00001`);
  const kart = (await c.json() as { kartlar: { malzemeId: number; kod: string }[] }).kartlar.find((k) => k.kod === 'SF-ORN-00001');
  if (kart === undefined) throw new Error('örnek veride SF-ORN-00001 yok');
  const bas = new Date(Date.now() + 7 * 86_400_000);
  const y = await istek.post(`${ADRES}/api/istasyonlar/aparat-kapasiteleri`, { data: {
    aparatKartiId: kart.malzemeId, istasyonId: null, adet: 2, tur: 'aparat', kisit: 'sert', omur: null, omurBirimi: null, degisimDk: null,
    kesintiler: [{ neden: 'bakim', baslangic: bas.toISOString(), bitis: new Date(bas.getTime() + 3 * 3_600_000).toISOString(), adet: 1, aciklama: 'ORN bakım' }],
  } });
  expect(y.status(), await y.text()).toBe(200);
}

test('Aparat sayfasında kapasite ve kesinti sekmesi; ekleme paneli açılır, yazma gitmez', async ({ page, ac, ag }, bilgi) => {
  const genislik = page.viewportSize()?.width ?? 0;
  const klasor = process.env['TMIV2_EKRAN_GORUNTU_KLASORU'];
  const resim = async (ad: string): Promise<void> => { if (klasor) await page.screenshot({ path: `${klasor}/${ad}-${String(genislik)}.png`, fullPage: true }); };
  if (bilgi.project.name === 'g1280') await ornekKapasite(page.request);
  await ac('/takimhane/aparat');
  await page.getByRole('tab', { name: /Kapasite ve kesinti/ }).click();
  await expect(page).toHaveURL(/bolum=kapasite/);
  const kapasite = page.getByRole('table', { name: 'Aparat kapasitesi' }).or(page.getByRole('list', { name: 'Aparat kapasitesi' }))
    .or(page.getByText(/Henüz aparat ya da özel takım kapasitesi yok/)).filter({ visible: true }).first();
  await expect(kapasite).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: /Kesinti takvimi/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kaynak ekle' })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.getByRole('tab', { name: /Kapasite ve kesinti/ }).scrollIntoViewIfNeeded();
  await resim('20-kapasite');
  await page.getByRole('button', { name: 'Kaynak ekle' }).click();
  const pencere = page.getByRole('dialog', { name: 'Kapasite ekle' });
  await expect(pencere.getByLabel('Kart ara')).toBeVisible();
  await pencere.getByRole('button', { name: 'Kesinti ekle' }).click();
  await expect(pencere.getByRole('group', { name: 'Kesinti 1' })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim('21-kapasite-ekle');
  await pencere.getByRole('button', { name: 'Vazgeç' }).click();
  // Adresle açılış: Plan ile karşılaştır'daki "Kapasiteyi aç" ve dış bağlantılar bu adrese gelir.
  await ac('/takimhane/aparat?bolum=kapasite');
  await expect(page.getByRole('tab', { name: /Kapasite ve kesinti/, selected: true })).toBeVisible();
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});
