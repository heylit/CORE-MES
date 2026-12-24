import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Kesme değerleri (4409, CAPP K5): atölyenin kaynağıyla yazdığı tablo. Ön rotayı yazan ekler, düzenler, pasif yapar; okuyan yalnız görür.
// Kapsam benzersizdir: her koşu kendi çap aralığını kullanır, kaynak metniyle bulunur. 360, 768 ve 1280'de taşma yok.
const cap = () => (100 + Math.floor(Math.random() * 9_000_000) / 1000).toFixed(3);

test.describe('ön rotayı yazan', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('hücrede ekle, aynı kapsamı reddet, düzelt, pasif yap; taşma yok', async ({ page, ag, ac }, bilgi) => {
    const c = cap(), kaynak = `ORN deneme ${randomUUID().slice(0, 8)}`;
    await ac('/proses/tanimlar/kesme-degerleri');
    const es = await page.request.post(`${ADRES}/api/proses/kesme-degerleri/ekle`, { headers: { 'istek-kimligi': randomUUID() }, data: {
      malzemeGrubu: 'S', takimSinifi: 'freze', capAlt: Number(c), capUst: Number(c), takimMalzemesi: 'karbur', isleme: 'kaba', vc: 80, ilerleme: 0.05, kaynak: 'ORN eş satır' } });
    expect(es.status()).toBe(200);
    await page.getByRole('tab', { name: /^S · Süper alaşım/ }).click();
    const tablo = page.getByRole('table', { name: 'Kesme değerleri' });
    const taslak = tablo.getByRole('row').filter({ hasText: 'Kaydedilmedi' });
    const satir = tablo.getByRole('row').filter({ hasText: kaynak });
    const girdi = page.locator('.tc-dt-girdi');
    // Satır yalnız klavyeyle dolar: ilk hücre kendiliğinden açılır, Tab sağdaki hücreye geçer.
    await page.getByRole('button', { name: 'Satır ekle' }).click();
    await expect(taslak.getByText('Kaynağı yazın')).toBeVisible();
    const cap1 = c.replace('.', ',');
    const hucreler: [string, string, boolean][] = [['Takım', 'Freze', true], ['Çap en az', cap1, false], ['Çap en çok', cap1, false], ['Takım malzemesi', 'Karbür', true],
      ['İşleme', 'Kaba', true], ['Hız', '82,5', false], ['İlerleme', '0,05', false], ['Kaynak', kaynak, false]];
    for (const [ad, deger, liste] of hucreler) {
      await expect(girdi).toHaveAttribute('aria-label', new RegExp(` ${ad}( \\(|$)`));
      if (liste) await girdi.selectOption(deger); else await girdi.fill(deger);
      if (ad === 'Hız') {
        expect((await tasmaOlc(page)).belge, 'hücre açıkken yatay taşma').toBeLessThanOrEqual(0);
        expect((await girdi.boundingBox())?.width ?? 0, 'yazılan sayı hücrede okunur').toBeGreaterThan(48);
        await page.screenshot({ path: bilgi.outputPath('kesme-taslak.png') });
      }
      await girdi.press('Tab');
    }

    await expect(satir.getByRole('alert')).toContainText('için aktif bir satır var');
    // Reddin 409'u tarayıcı konsoluna düşer, beklenir.
    ag.sifirla();
    // Telefonda ret bildirimi satırın düğmesini örter.
    await page.locator('.tc-bildirim').filter({ hasText: 'aktif bir satır var' }).getByRole('button', { name: 'Bildirimi kapat' }).click();
    await satir.getByRole('button', { name: /Çap en çok/ }).click();
    await girdi.fill((Number(c) + 1).toFixed(3).replace('.', ','));
    await girdi.press('Enter');
    // Üst sınırı değiştirmek yetmez: öteki satırın çapı aralığın içinde kaldıkça ret sürer, alt sınır onu aşınca kaydolur.
    await expect(satir.getByText(/kesişiyor/)).toBeVisible();
    ag.sifirla();
    await page.locator('.tc-bildirim').filter({ hasText: 'kesişiyor' }).getByRole('button', { name: 'Bildirimi kapat' }).click();
    await satir.getByRole('button', { name: /Çap en az/ }).click();
    await girdi.fill((Number(c) + 0.5).toFixed(3).replace('.', ','));
    await girdi.press('Enter');
    await expect(satir.getByRole('checkbox', { name: 'Aktif' })).toBeChecked();
    await expect(taslak).toHaveCount(0);

    await satir.getByRole('button', { name: /Hız/ }).click();
    await girdi.fill('');
    await girdi.press('Enter');
    await expect(satir.getByText('Hız girin')).toBeVisible();
    await satir.getByRole('button', { name: /Hız/ }).click();
    await girdi.fill('85');
    await girdi.press('Enter');
    await expect(taslak).toHaveCount(0);
    // Hız, ilerleme ve kaynak yazıldığı takımındır: takım değişince boşalır, satır kaydedilmez.
    await satir.getByRole('button', { name: / Takım: Freze/ }).press('Enter');
    await girdi.selectOption('Matkap');
    await girdi.press('Enter');
    await expect(taslak.getByText('İlerleme girin')).toBeVisible();
    await expect(taslak.getByText('Kaynağı yazın')).toBeVisible();
    await taslak.getByRole('button', { name: /Hız/ }).click();
    await taslak.getByRole('button', { name: /yazılanı bırak$/ }).click();
    await expect(satir.getByRole('button', { name: / Takım: Freze/ })).toBeVisible();
    await satir.getByRole('checkbox', { name: 'Aktif' }).uncheck();
    await expect(page.getByText('Kaydedildi.').first()).toBeVisible();
    await page.reload();
    await page.getByRole('tab', { name: /^S · Süper alaşım/ }).click();
    await expect(satir.getByRole('button', { name: /Hız.*: 85$/ })).toBeVisible();
    await expect(satir.getByRole('checkbox', { name: 'Aktif' })).not.toBeChecked();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('yalnız okuyan (kalite)', () => {
  test.use({ hesap: 'ornek.kalite' });

  test('liste görünür; ekleme ve hücre açma yok, yazma ucu 403; taşma yok', async ({ page, ac }) => {
    await ac('/proses/tanimlar/kesme-degerleri');
    await expect(page.getByRole('tab', { name: /^P · Çelik/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Satır ekle' })).toHaveCount(0);
    await expect(page.locator('button.tc-dt-deger')).toHaveCount(0);
    const c = await page.request.post(`${ADRES}/api/proses/kesme-degerleri/ekle`, { headers: { 'istek-kimligi': randomUUID() }, data: {
      malzemeGrubu: 'P', takimSinifi: 'kesici-uc', capAlt: null, capUst: null, takimMalzemesi: 'hss', isleme: 'kaba', vc: 10, ilerleme: 0.1, kaynak: 'ORN deneme' } });
    expect(c.status()).toBe(403);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  });
});
