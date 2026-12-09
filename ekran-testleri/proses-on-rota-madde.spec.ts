import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// eBOM madde listesi (4187 a): parçanın maddeleri Excel tablosu gibi geniş ızgarada; hücre basınca yazılır, Enter alttaki satıra geçer,
// Excel'den yapıştırılan hatalı satır eklenmez, Kaydet bütün listeyi yazar. Telefonda madde kart olur, düzenleme formla. Sayfa yana taşmaz.
// Ayrı madde tablosu yazanda yalnız alım parçasında kalır; üretim parçasında operasyonlarla tek tablodadır (4313 B, tek-tablo spec'i).
test.use({ hesap: 'ornek.yonetici' });

async function onRotaAc(page: Page, ac: (yol: string) => Promise<void>, ad: string): Promise<void> {
  const c = await page.request.post(`${ADRES}/api/proses/on-rotalar/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { tanim: ad, malzemeNo: null, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null, teminTipi: 'alim', sertifikalar: [], notlar: null, operasyonlar: [] },
  });
  expect(c.ok(), await c.text()).toBe(true);
  const { id } = (await c.json()) as { id: number };
  await ac(`/proses/on-rota?id=${String(id)}`);
}

const YAPISTIR = 'MADDE\tTÜR\tAÇIKLAMA\tİŞLEM TÜR\tADET\n1\tMalzeme\tORN- Ham malzeme ORN-STD-100 standardına uygun olacaktır.\tÜretim\t1\n2\tDış operasyon\tORN- Isıl işlem uygulanacaktır.\tDış operasyon\t1\n3\tKalite\tORN- Kaplama\tDış operasyon\tiki';

test('yapıştır, hücrede yaz, kaydet: hatalı satır eklenmez, Enter alt satıra geçer, kayıt yenilemeden sonra durur; açıklama geniş', async ({ page, ag, ac }, bilgi) => {
  const telefon = (page.viewportSize()?.width ?? 0) < 768;
  await onRotaAc(page, ac, `ORN-Madde ${bilgi.project.name} ${randomUUID().slice(0, 6)}`);
  const bolum = page.getByRole('region', { name: /eBOM maddeleri$/ });
  await bolum.getByRole('button', { name: "Excel'den yapıştır" }).click();
  const d = page.getByRole('dialog', { name: "Excel'den yapıştır" });
  await d.getByLabel("Excel'den kopyaladığınız satırlar").fill(YAPISTIR);
  await expect(d.getByRole('status')).toContainText('3 satır, 5 sütun tanındı (başlıktan) · 1 satır hatalı, eklenmez');
  // Tam pencerenin gövdesi boşluksuzdur; form kenara yapışmaz (Arayüz bakışı 4187).
  const pay = await d.evaluate((p) => {
    const k = p.getBoundingClientRect();
    const g = p.querySelector('textarea')!.getBoundingClientRect();
    return Math.min(g.left - k.left, k.right - g.right);
  });
  expect(pay, 'yapıştırma formu kenardan boşluklu').toBeGreaterThanOrEqual(12);
  await expect(d.getByRole('button', { name: '2 satırı ekle' })).toBeInViewport();
  await d.getByRole('button', { name: '2 satırı ekle' }).click();
  await expect(d).toHaveCount(0);
  await expect(bolum.getByRole('button', { name: /^Madde 3 / })).toHaveCount(0);

  if (telefon) {
    await expect(bolum.getByText('Maddeyi kalem düğmesiyle formda düzenleyin.')).toBeVisible();
    await expect(bolum.getByText(/^Hücreye basınca yazılır/)).toBeHidden();
    const tasan = await bolum.locator('td[data-sutun="aciklama"]').first().evaluate((td) => td.getBoundingClientRect().right - (td.closest('tr')?.getBoundingClientRect().right ?? 0));
    expect(tasan, 'kartta açıklama kart içinde kalır').toBeLessThanOrEqual(0.5);
    await bolum.getByRole('button', { name: 'Madde 2 formda düzenle' }).click();
    const f = page.getByRole('dialog', { name: 'Madde 2 düzenle' });
    await f.getByLabel('Standart').fill('ORN-STD-210');
    await f.getByRole('button', { name: 'Tamam' }).click();
  } else {
    await bolum.getByRole('button', { name: /^Madde 1 Standart:/ }).click();
    await page.getByRole('textbox', { name: 'Madde 1 Standart' }).fill('ORN-STD-100');
    await page.keyboard.press('Enter');
    const alt = page.getByRole('textbox', { name: 'Madde 2 Standart' });
    await expect(alt).toBeFocused();
    await alt.fill('ORN-STD-210');
    await page.keyboard.press('Enter');
    const genislik = await bolum.locator('td[data-sutun="aciklama"]').first().evaluate((e) => e.getBoundingClientRect().width);
    expect(genislik, 'açıklama sütunu geniş').toBeGreaterThanOrEqual(380);
  }
  const istek = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/proses\/on-rotalar\/\d+\/maddeler\/kaydet$/.test(r.url()));
  await expect(bolum.getByRole('button', { name: 'Kaydet (2 değişiklik)' })).toBeEnabled();
  await bolum.getByRole('button', { name: 'Kaydet (2 değişiklik)' }).click();
  const govde = (await istek).postDataJSON() as { maddeler: { maddeNo: number; standart: string | null; adet: number | null }[] };
  expect(govde.maddeler.map((m) => [m.maddeNo, m.standart, m.adet])).toEqual([[1, telefon ? null : 'ORN-STD-100', 1], [2, 'ORN-STD-210', 1]]);
  await expect(bolum.getByText(/kaydedilmemiş değişiklik var/)).toHaveCount(0);
  // Kayıttan sonra liste sunucudan tazelenir; tazelenmezse ekran kayıt öncesi veriye döner.
  await expect(bolum.getByText('ORN-STD-210')).toBeVisible();

  await page.reload();
  const yeni = page.getByRole('region', { name: /eBOM maddeleri$/ });
  await expect(yeni.getByText('ORN-STD-210')).toBeVisible();
  await expect(yeni.getByRole('button', { name: 'Kaydet', exact: true })).toBeDisabled();
  const indirme = page.waitForEvent('download');
  await yeni.getByRole('button', { name: "Excel'e indir" }).click();
  expect((await indirme).suggestedFilename(), 'Excel Türkçe açar').toMatch(/eBOM maddeleri.*\.csv$/);
  // Son satır yeni madde açar; numarası sıradaki madde no'dur.
  await yeni.getByRole('button', { name: /Yeni madde:/ }).click();
  await expect(page.getByRole('textbox', { name: 'Madde 3 Açıklama' })).toBeFocused();
  await page.keyboard.press('Escape');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await yeni.screenshot({ path: bilgi.outputPath('ebom-maddeleri.png') });
  expect(ag.hatalar).toEqual([]);
});

test('seçilen maddeler toplu silinir; kaydedilmeden geri alınabilir', async ({ page, ag, ac }, bilgi) => {
  await onRotaAc(page, ac, `ORN-Madde sec ${bilgi.project.name} ${randomUUID().slice(0, 6)}`);
  const bolum = page.getByRole('region', { name: /eBOM maddeleri$/ });
  await bolum.getByRole('button', { name: "Excel'den yapıştır" }).click();
  await page.getByLabel("Excel'den kopyaladığınız satırlar").fill(YAPISTIR.split('\n').slice(0, 3).join('\n'));
  await page.getByRole('button', { name: '2 satırı ekle' }).click();
  await bolum.locator('tr[data-satir]').first().getByRole('checkbox').check();
  await bolum.getByRole('button', { name: 'Sil', exact: true }).click();
  await expect(bolum.getByRole('button', { name: /^Madde 1 / })).toHaveCount(0);
  await bolum.getByRole('button', { name: 'Değişiklikleri geri al' }).click();
  await expect(bolum.getByText('Madde yok. Excel tablonuzu yapıştırın ya da tek tek ekleyin.')).toBeVisible();
  expect(ag.hatalar).toEqual([]);
});
