import { expect, tasmaOlc, test } from './ortak.ts';

// 4094: Yeni mal kabul formu ortak form düzeninde. Bölüm başlıkları sade (4579: numarasız; ambalaj, parti ve sertifika açılır bölümde; 4601: sipariş araması Kalemler'de), kalem başlığı okunur (soluk küçük yazı değil),
// sertifika için düğme; 1024 altında belge alanları alt alta değil yarım/tam, telefonda %130 yazıda taşma yok. Yazma gitmez.
test.use({ hesap: 'ornek.depo' });

test.describe('4094 Mal kabul formu', () => {
  test('bölümler, kalem başlığı, sertifika düğmesi ve yerleşim', async ({ page, ag, ac }) => {
    await ac('/stok/mal-kabul');
    const genislik = page.viewportSize()?.width ?? 1280;
    if (genislik < 768) await page.evaluate(() => { document.documentElement.style.zoom = '1.3'; });
    const form = page.locator('.tc-stok-mk-form form');
    await expect(form).toBeVisible({ timeout: 15_000 });
    await expect(form.locator('section.tc-ozf-kart > header h3')).toHaveText(['İrsaliye', 'Kalemler']);
    // 4601: satın alma kabulü arama kutusuyla başlar; elle kalem siparişsiz türdedir.
    await expect(form.getByLabel('Sipariş ya da malzeme ara')).toBeVisible();
    await form.getByLabel('Tür', { exact: true }).selectOption('diger');
    const legend = form.locator('fieldset.tc-stok-satir > legend').first();
    await expect(legend).toHaveText('Kalem 1');
    expect(await legend.evaluate((e) => getComputedStyle(e).fontWeight)).toBe('700');
    const ayrinti = form.locator('details.tc-stok-mk-ayrinti').first();
    await expect(ayrinti).not.toHaveAttribute('open');
    const sertifika = form.locator('.tc-alan', { hasText: 'Sertifika dosyası' });
    await expect(sertifika).toBeHidden();
    await ayrinti.locator('summary').click();
    await expect(sertifika.getByRole('button', { name: 'Dosya seç' })).toBeVisible();
    await expect(sertifika.locator('input[type=file]')).toBeHidden();
    // 5823: tablette ve telefonda ambalaj parmakla seçilir.
    if (genislik < 1280) for (const d of await form.getByRole('group', { name: 'Ambalaj tipi' }).first().getByRole('button').all()) expect((await d.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const ust = async (ad: string) => (await form.getByLabel(ad, { exact: true }).boundingBox())?.y ?? -1;
    if (genislik >= 1024) {
      expect(await ust('İrsaliye no')).toBe(await ust('Tür'));
      expect(await ust('İrsaliye tarihi')).toBe(await ust('Tür'));
    }
    if (genislik >= 768) expect(await ust('İrsaliye tarihi')).toBe(await ust('İrsaliye no'));
    // Telefonda tür kendi satırındadır; irsaliye no ile tarihi yan yanadır.
    if (genislik < 768) expect(await ust('İrsaliye no')).toBeGreaterThan(await ust('Tür'));
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  // Yükseklik sınırları özetli düzenden önceki formun aynı içerikle ölçülen boyudur.
  test('5502: Kabul et hep ekranda; sekmeler kesilmez; üç kalemde form eskisinden uzun değil; yirmi kalemde çubuk ekranın üçte birini aşmaz', async ({ page, ac, ag }) => {
    const satir = (no: number) => ({ id: 9000 + no, siparisNo: 'ORN-SIP-9001', talepNo: '', tedarikciAdi: 'ORN Tedarikçi', malzemeId: 1, malzemeTur: 'hammadde', kalemAdi: `ORN kalem ${String(no)}`,
      miktar: '10', kalanMiktar: '10', birim: 'adet', beklenenTeslim: '2026-12-01', stokBirimi: 'adet', donusum: null });
    await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: Array.from({ length: 20 }, (_, i) => satir(i + 11)) } }));
    await ac('/stok/mal-kabul');
    const pencere = page.getByRole('dialog', { name: 'Mal kabul', exact: true });
    const cubuk = pencere.getByRole('complementary', { name: 'Özet' });
    await expect(pencere.getByRole('button', { name: 'Kabul et (1 eksik)' })).toBeInViewport({ ratio: 1 });
    await expect(cubuk.getByText('Eksik: kalem')).toBeInViewport({ ratio: 1 });
    const arama = pencere.getByLabel('Sipariş ya da malzeme ara');
    for (const no of [11, 12, 13]) { await arama.fill(`ORN kalem ${String(no)}`); await pencere.getByRole('button', { name: 'Ekle', exact: true }).first().click(); }
    await expect(cubuk.getByText('3 kalem', { exact: true })).toBeVisible();
    await expect(pencere.getByText('Öneri:').nth(2)).toBeVisible();
    const kabul = pencere.getByRole('button', { name: 'Kabul et', exact: true });
    await expect(kabul).toBeInViewport({ ratio: 1 });
    const genislik = page.viewportSize()?.width ?? 1280, yukseklik = page.viewportSize()?.height ?? 800;
    const boy = await pencere.locator('.tc-ozf-ana').evaluate((e) => e.lastElementChild!.getBoundingClientRect().bottom - e.firstElementChild!.getBoundingClientRect().top);
    expect(boy).toBeLessThanOrEqual(genislik >= 1280 ? 1190 : genislik >= 768 ? 1338 : 1773);
    const sekme = pencere.getByRole('tab', { name: 'Mal kabul', exact: true });
    expect(await sekme.evaluate((e) => e.getBoundingClientRect().bottom - e.closest('.tc-stok-mk-form')!.querySelector('form')!.getBoundingClientRect().top)).toBeLessThanOrEqual(1);
    await arama.fill('ORN-SIP-9001');
    await pencere.getByRole('button', { name: 'Siparişin tümünü ekle (17)' }).click();
    const miktarlar = pencere.getByLabel(/Sayılan miktar/);
    await expect(miktarlar).toHaveCount(20);
    await miktarlar.last().fill('');
    await kabul.or(pencere.getByRole('button', { name: 'Kabul et (1 eksik)' })).click();
    await expect(miktarlar.last()).toBeFocused();
    await expect(miktarlar.last()).toBeInViewport({ ratio: 1 });
    await expect(cubuk.getByText('Gönderilmedi: 20. kalemin miktarı')).toBeInViewport({ ratio: 1 });
    expect((await cubuk.boundingBox())!.height).toBeLessThanOrEqual(yukseklik / 3);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('5502: telefonda klavye açıkken kapalı düğmenin nedeni okunur', async ({ page, ac }) => {
    test.skip((page.viewportSize()?.width ?? 1280) !== 360, 'telefon boyu');
    await ac('/stok/mal-kabul');
    const pencere = page.getByRole('dialog', { name: 'Mal kabul', exact: true });
    await pencere.getByLabel('Tür', { exact: true }).selectOption('iade');
    await page.setViewportSize({ width: 360, height: 414 });
    const kabul = pencere.getByRole('button', { name: /^Kabul et/ });
    await expect(kabul).toBeDisabled();
    await expect(kabul).toBeInViewport({ ratio: 1 });
    await expect(pencere.locator('.tc-ozf-sonuc > span')).toBeInViewport({ ratio: 1 });
    expect(await kabul.evaluate((d) => { const r = document.createRange(); r.selectNodeContents(d); return new Set([...r.getClientRects()].map((k) => Math.round(k.top))).size; }), 'düğme yazısının satır sayısı').toBe(1);
  });

  test('5502: son kalemden kabul edilince belge no ve etiket düğmesi ekranda görünür', async ({ page, ac }) => {
    const satir = (no: number) => ({ id: 9000 + no, siparisNo: 'ORN-SIP-9001', talepNo: '', tedarikciAdi: 'ORN Tedarikçi', malzemeId: 1, malzemeTur: 'hammadde', kalemAdi: `ORN kalem ${String(no)}`,
      miktar: '10', kalanMiktar: '10', birim: 'adet', beklenenTeslim: '2026-12-01', stokBirimi: 'adet', donusum: null });
    await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [11, 12, 13].map(satir) } }));
    // Kabul gerçekten yazılmaz: cevap uydurmadır.
    await page.route('**/api/stok/mal-kabul', (r) => (r.request().method() === 'POST' ? r.fulfill({ json: { belge: { id: 5, no: 'ORN-MK-5' }, hareketIdler: [] } }) : r.fallback()));
    await ac('/stok/mal-kabul');
    const pencere = page.getByRole('dialog', { name: 'Mal kabul', exact: true });
    await pencere.getByLabel('Sipariş ya da malzeme ara').fill('ORN-SIP-9001');
    await pencere.getByRole('button', { name: 'Siparişin tümünü ekle (3)' }).click();
    const son = pencere.getByLabel(/Sayılan miktar/).last();
    await expect(son).toHaveValue('10');
    await son.focus();
    expect(await pencere.locator('.tc-ozf-ana').evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press('Control+Enter');
    await expect(pencere.getByText('ORN-MK-5 kaydedildi.')).toBeInViewport({ ratio: 1 });
    await expect(pencere.getByRole('button', { name: 'Lot etiketlerini bas' })).toBeInViewport({ ratio: 1 });
  });
});
