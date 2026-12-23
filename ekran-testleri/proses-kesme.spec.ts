import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Kesme değerleri (4409, CAPP K5): atölyenin kaynağıyla yazdığı tablo. Ön rotayı yazan ekler, düzenler, pasif yapar; okuyan yalnız görür.
// Kapsam benzersizdir: her koşu kendi çap aralığını kullanır, kaynak metniyle bulunur. 360, 768 ve 1280'de taşma yok.
const cap = () => (100 + Math.floor(Math.random() * 9_000_000) / 1000).toFixed(3);

test.describe('ön rotayı yazan', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('hücrede ekle, aynı kapsamı reddet, düzelt, pasif yap; taşma yok', async ({ page, ag, ac }, bilgi) => {
    const c = cap().replace('.', ','), kaynak = `ORN deneme ${randomUUID().slice(0, 8)}`;
    await ac('/proses/kesme-degerleri');
    await page.getByRole('tab', { name: /^S · Süper alaşım/ }).click();
    const tablo = page.getByRole('table', { name: 'Kesme değerleri' });
    const taslak = tablo.getByRole('row').filter({ hasText: 'Kaydedilmedi' });
    const girdi = page.locator('.tc-dt-girdi');
    // Satır yalnız klavyeyle dolar: ilk hücre kendiliğinden açılır, Tab sağdaki hücreye geçer.
    const doldur = async (vc: string) => {
      await page.getByRole('button', { name: 'Satır ekle' }).click();
      await expect(taslak.getByText('Kaynağı yazın')).toBeVisible();
      const hucreler: [string, string, boolean][] = [['Takım', 'Freze', true], ['Çap en az', c, false], ['Çap en çok', c, false], ['Takım malzemesi', 'Karbür', true],
        ['İşleme', 'Kaba', true], ['Hız', vc, false], ['İlerleme', '0,05', false], ['Kaynak', kaynak, false]];
      for (const [ad, deger, liste] of hucreler) {
        await expect(girdi).toHaveAttribute('aria-label', new RegExp(` ${ad}( \\(|$)`));
        if (liste) await girdi.selectOption(deger); else await girdi.fill(deger);
        if (ad === 'Hız') {
          expect((await tasmaOlc(page)).belge, 'hücre açıkken yatay taşma').toBeLessThanOrEqual(0);
          await page.screenshot({ path: bilgi.outputPath('kesme-taslak.png') });
        }
        await girdi.press('Tab');
      }
    };
    await doldur('82,5');
    const satir = tablo.getByRole('row').filter({ hasText: kaynak });
    await expect(satir.getByRole('checkbox', { name: 'Aktif' })).toBeChecked();
    await expect(taslak).toHaveCount(0);

    await doldur('90');
    await expect(taslak.getByRole('alert')).toContainText('için aktif bir satır var');
    // Reddin 409'u tarayıcı konsoluna düşer, beklenir.
    ag.sifirla();
    await taslak.getByRole('button', { name: /yazılanı bırak$/ }).click();
    await expect(satir).toHaveCount(1);
    // Telefonda ret bildirimi satırın düğmesini örter.
    await page.locator('.tc-bildirim').filter({ hasText: 'aktif bir satır var' }).getByRole('button', { name: 'Bildirimi kapat' }).click();

    await satir.getByRole('button', { name: /Hız/ }).click();
    await girdi.fill('');
    await girdi.press('Enter');
    await expect(satir.getByText('Hız girin')).toBeVisible();
    await satir.getByRole('button', { name: /Hız/ }).click();
    await girdi.fill('85');
    await girdi.press('Enter');
    await expect(taslak).toHaveCount(0);
    // Freze mm/diş, matkap mm/dev: takım değişince eski sayı yeni birimle kaydedilmez.
    await satir.getByRole('button', { name: / Takım: Freze/ }).press('Enter');
    await girdi.selectOption('Matkap');
    await girdi.press('Enter');
    await expect(satir.getByText('İlerleme girin')).toBeVisible();
    await expect(satir.getByText('Kaydedilmedi')).toBeVisible();
    await satir.getByRole('button', { name: /Hız/ }).click();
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
    await ac('/proses/kesme-degerleri');
    await expect(page.getByRole('tab', { name: /^P · Çelik/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Satır ekle' })).toHaveCount(0);
    await expect(page.locator('button.tc-dt-deger')).toHaveCount(0);
    const c = await page.request.post(`${ADRES}/api/proses/kesme-degerleri/ekle`, { headers: { 'istek-kimligi': randomUUID() }, data: {
      malzemeGrubu: 'P', takimSinifi: 'kesici-uc', capAlt: null, capUst: null, takimMalzemesi: 'hss', isleme: 'kaba', vc: 10, ilerleme: 0.1, kaynak: 'ORN deneme' } });
    expect(c.status()).toBe(403);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  });
});
