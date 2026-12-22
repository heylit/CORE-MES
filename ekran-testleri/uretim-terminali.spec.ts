import { expect, test } from './ortak.ts';

// Kaynak: kayit/uretim-terminali/akislar.md A0 (operatör açar), A2 adım 1 (yönetici istasyon seçer).
// Bilinen yanlış davranışlar (360 taşması) burada sınanmaz: degisecek.spec.ts.

// Eski çerçeve kalktı (1418, karar 1392 a): davranış yeni ekranda sınanır; kişi menüsünde görünüm geçişi yoktur.
test.describe('operatör', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('kendi istasyonunda açılır; iş yokken sayaç kapalı; Özetim açılır', async ({ page, ag, ac }, bilgi) => {
    await ac('/uretim-terminali');
    const terminal = page.getByRole('region', { name: 'Üretim Terminali' });
    // Makine ataması istasyon yetkisi sayılır (#1433): operatör 1 ORN-TORNA-1 ile açılır. Genişte terminal şeridi (istasyon,
    // Özetim) kabuğun üst çubuğundadır (2052-1 a).
    // 4294, 4696: telefonda ve dik tablette Özetim Daha penceresindedir; Daha telefonda sekmelerde, tablette alt düğmelerdedir.
    const serit = page.locator('.tc-kabuk-ust');
    await expect(serit.getByText('ORN-TORNA-1').first()).toBeVisible();
    if (bilgi.project.name === 'g1280') {
      await expect(terminal.getByRole('button', { name: 'İyi +1' })).toBeDisabled();
      await expect(terminal.getByRole('button', { name: 'Hurda +1' })).toBeDisabled();
      await serit.getByRole('button', { name: 'Özetim' }).click();
    } else {
      await terminal.getByRole('navigation', { name: bilgi.project.name === 'g360' ? 'Terminal görünümleri' : 'Açılır sekmeler' }).getByRole('button', { name: 'Daha' }).click();
      await page.getByRole('dialog', { name: 'Diğer görünümler' }).getByRole('button', { name: 'Özetim' }).click();
    }
    await expect(page.getByText('Kendi özetin').first()).toBeVisible();
    await expect(page.getByRole('group', { name: 'Dönem' }).getByRole('button', { name: 'Bugün' })).toHaveAttribute('aria-pressed', 'true');
    expect(ag.hatalar).toEqual([]);
  });

  // A0.3, T5 (uçtan uca test raporu 2026-10-25): iş yokken hedef uydurulmaz ve iş düğmeleri kapalıdır.
  test('A0.3: istasyonda iş yokken "İşi Başlat" kapalı, sayaç hedef ve kalan göstermez', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g360', 'telefonda iş yokken İşi Başlat çizilmez');
    await ac('/uretim-terminali');
    const terminal = page.getByRole('region', { name: 'Üretim Terminali' });
    await expect(terminal.getByText('Bu istasyonda iş yok').first()).toBeVisible();
    await expect(terminal.getByRole('button', { name: /İşi Başlat/ })).toBeDisabled();
    await expect(terminal.locator('.tc-sp-hedef')).toHaveText('/ — adet');
    await expect(terminal.locator('.tc-sp')).not.toContainText('kaldı');
  });

  // 3298: üst şeritte tema, Menü ve vardiya kişi düğmesi yok; Vardiya özeti ve devir kabuğun Hesap menüsünden açılır.
  test('3298: Vardiya özeti ve devir Hesap menüsünden açılır; şeritte tema ve Menü yok', async ({ page, ag, ac }) => {
    await ac('/uretim-terminali');
    // 3883: iş kartı okutma genişte Okut'un içindedir; şeritte yalnız telefonda ayrı düğme.
    await expect(page.getByRole('button', { name: 'Hesap' })).toBeVisible({ timeout: 15_000 });
    for (const ad of ['Tema değiştir', 'Menü']) await expect(page.getByRole('button', { name: ad, exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Hesap' }).click();
    await page.getByRole('menuitem', { name: 'Vardiya özeti ve devir' }).click();
    await expect(page.getByRole('dialog', { name: /Vardiya/ })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
  });

  test('eski terminal adresi çerçeve açmaz; kişi menüsünde görünüm geçişi yoktur', async ({ page, ac }) => {
    await ac('/uretim-terminali/eski');
    await expect(page.getByRole('heading', { name: 'Yetkiniz yok' }).or(page.getByRole('region', { name: 'Üretim Terminali' })).first()).toBeVisible();
    await expect(page.locator('main iframe')).toHaveCount(0);
    await ac('/uretim-terminali');
    await page.getByRole('button', { name: 'Hesap' }).click();
    await expect(page.getByRole('menuitem').first()).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /görünüm$/ })).toHaveCount(0);
  });
});

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('cihazda istasyon yokken yer penceresi kendiliğinden açılır ve bütün istasyonları listeler', async ({ page, ag, ac }) => {
    await ac('/uretim-terminali');
    // Bağlama yetkilisi (3392 a) ilk açılışta cihazı yere bağlar; eski istasyon seçicisi açılmaz.
    const secici = page.getByRole('dialog', { name: 'Bu cihazı yere bağla' }).getByRole('radiogroup', { name: 'İstasyon' });
    await expect(secici).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Hangi istasyonda?' })).toHaveCount(0);
    for (const istasyon of ['ORN-TORNA-1', 'ORN-TORNA-2', 'ORN-FREZE-1', 'ORN-FREZE-2', 'ORN-KONTROL']) await expect(secici).toContainText(istasyon);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler')), 'seçici açmak yazmaz').toEqual([]);
  });
});
