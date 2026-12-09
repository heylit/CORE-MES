import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Ön rota tek tablo (4313 B): operasyonlar ve eBOM maddeleri aynı tabloda, madde bağlı olduğu OP'nin altında; kritiklik ve OP
// hücresi açılır liste; tek Kaydet iki uca sırayla yazar, kayıt yenilemeden sonra durur. Telefonda madde formla düzenlenir.
// 360, 768 ve 1280'de sayfa yana taşmaz; operasyon satırının OP ve kritiklik hücresi boştur (kutu yok).
test.use({ hesap: 'ornek.yonetici' });

interface Tip { id: number; kod: string; ad: string; grup: string }

async function onRotaKur(page: Page, ad: string): Promise<{ id: number; tip: Tip }> {
  const s = await page.request.get(`${ADRES}/api/proses/on-rota-secenekleri`);
  expect(s.ok(), await s.text()).toBe(true);
  const tip = ((await s.json()) as { operasyonTipleri: Tip[] }).operasyonTipleri.find((t) => t.grup === 'TAL');
  if (tip === undefined) throw new Error('Örnek veride talaşlı operasyon tipi yok.');
  const op = (opNo: number, tanim: string) => ({
    opNo, sinif: 'torna', operasyonTipiId: tip.id, tanim, disIslem: null, disTur: null, standart: null, istasyonId: null, makineIdleri: [], aparat: null, takim: null,
    takimNotu: null, olcumAleti: null, ayarDk: 30, birimDk: 8,
  });
  const c = await page.request.post(`${ADRES}/api/proses/on-rotalar/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { tanim: ad, malzemeNo: null, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null, teminTipi: 'uretim',
      sertifikalar: [], notlar: null, operasyonlar: [op(10, 'ORN kaba torna'), op(20, 'ORN ince torna')] },
  });
  expect(c.ok(), await c.text()).toBe(true);
  const { id, surum } = (await c.json()) as { id: number; surum: number };
  const madde = (maddeNo: number, aciklama: string, operasyon: string | null, kritiklik: number | null) => ({
    maddeNo, kritiklik, tur: 'Ölçü', aciklama, islemTuru: 'Üretim', islem: null, adet: null, stokOlculeri: null, operasyon, ayarDk: null, islemDk: null,
    notlar: null, tezgah: null, standart: null, talimat: null,
  });
  const m = await page.request.post(`${ADRES}/api/proses/on-rotalar/${String(id)}/maddeler/kaydet`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { surum, maddeler: [
      madde(1, 'ORN- Çap toleransı uzun açıklama satırı, hücrede kesilmeden alt satıra iner ve okunur.', '20', 1), madde(2, 'ORN- Genel not', null, null),
    ] },
  });
  expect(m.ok(), await m.text()).toBe(true);
  return { id, tip };
}

test('tek tablo: gruplu sıra, açılır kritiklik, tek Kaydet iki uca sırayla, yenilemeden sonra durur; yatay taşma yok', async ({ page, ag, ac }, bilgi) => {
  const telefon = (page.viewportSize()?.width ?? 0) < 768;
  const { id } = await onRotaKur(page, `ORN-Tek ${bilgi.project.name} ${randomUUID().slice(0, 6)}`);
  await ac(`/proses/on-rota?id=${String(id)}`);
  const bolum = page.getByRole('region', { name: /operasyonlar ve maddeler$/ });
  const tablo = bolum.getByRole('table', { name: 'Operasyonlar ve maddeler' });
  await expect(tablo).toBeVisible();
  // Sıra: OP 10, OP 20 ve altında madde 1, sonra Genel maddeler ve madde 2.
  const sira = await tablo.locator('tbody tr').evaluateAll((l) => l.map((r) => {
    const no = r.querySelector('button[aria-label*=" No: "]')?.getAttribute('aria-label');
    if (no) return no.split(' No: ')[0]!;
    return `[${/^(OP \d+|Genel maddeler)/.exec((r.textContent ?? '').trim())?.[1] ?? '?'}]`;
  }));
  expect(sira).toEqual(['[OP 10]', 'OP 10', '[OP 20]', 'OP 20', 'Madde 1', '[Genel maddeler]', 'Madde 2']);
  // Operasyon satırında OP ve kritiklik hücresi boş: kutu ve tire yok (Arayüz bakışı).
  const op10 = tablo.locator('tr', { has: page.getByRole('button', { name: /^OP 10 No:/ }) });
  await expect(op10.locator('td[data-sutun="opBag"]')).toHaveText('');
  await expect(op10.locator('td[data-sutun="kritiklik"]')).toHaveText('');

  // Sağda görünmeyen sütun varken kaydırma düğmesi çıkar ve tabloyu sağa kaydırır (Arayüz D2 b1).
  const sag = bolum.getByRole('button', { name: 'Sağdaki sütunlar' });
  await expect(sag, 'sağda sütun varken kaydırma ipucu').toBeVisible();
  const kap = bolum.locator('.tc-proses-tt-kap .tc-tablo-kap');
  const once = await kap.evaluate((e) => e.scrollLeft);
  await sag.click();
  await expect.poll(() => kap.evaluate((e) => e.scrollLeft)).toBeGreaterThan(once);
  await kap.evaluate((e) => { e.scrollLeft = 0; });

  if (telefon) {
    await expect(bolum.getByText(/^Maddeyi kalem düğmesiyle formda düzenleyin/)).toBeVisible();
    await bolum.getByRole('button', { name: 'Madde 2 formda düzenle' }).click();
    const f = page.getByRole('dialog', { name: 'Madde 2 düzenle' });
    const secim = f.getByRole('combobox', { name: 'Kritiklik' });
    const kutu = await secim.boundingBox();
    const pencere = await f.boundingBox();
    expect((kutu?.width ?? 0) / (pencere?.width ?? 1), 'kritiklik seçimi tam genişlik').toBeGreaterThan(0.75);
    await secim.selectOption('2');
    await f.getByRole('button', { name: 'Tamam' }).click();
  } else {
    if (!telefon && (page.viewportSize()?.width ?? 0) >= 1280) {
      // Açıklama sarar, sağdaki sabit düğme sütununun altında kesilmez (Arayüz bakışı).
      const aciklama = await tablo.locator('td[data-sutun="tanim"]', { hasText: 'kesilmeden' }).boundingBox();
      const eylem = await tablo.locator('tr', { hasText: 'kesilmeden' }).locator('td').last().boundingBox();
      expect((aciklama?.x ?? 0) + (aciklama?.width ?? 0), 'açıklama sabit sütunun altında').toBeLessThanOrEqual((eylem?.x ?? 0) + 1);
    }
    // Açılır hücre klavyeyle açılır (Enter), odaktaki kutuda başlıkla seçilir (4270 kalıbı).
    await tablo.getByRole('button', { name: /^Madde 2 Kritiklik:/ }).press('Enter');
    const secim = page.getByRole('combobox', { name: 'Madde 2 Kritiklik' });
    await expect(secim.locator('option')).toHaveText(['—', '1 · Kritik', '2 · Önemli', '3 · Standart']);
    await secim.selectOption({ label: '2 · Önemli' });
    await page.keyboard.press('Tab');
  }
  await expect(tablo.getByRole('button', { name: /^Madde 2 Kritiklik: 2 · Önemli/ })).toBeVisible();
  await tablo.getByRole('button', { name: /^OP 20 Tanım \/ açıklama:/ }).click();
  await page.getByRole('textbox', { name: 'OP 20 Tanım / açıklama' }).fill('ORN ince torna son');
  await page.keyboard.press('Enter');

  const istekler: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && new RegExp(`/on-rotalar/${String(id)}/`).test(r.url())) istekler.push(r.url().replace(/^.*\/on-rotalar\/\d+/, '')); });
  const son = page.waitForResponse((r) => r.request().method() === 'POST' && /\/maddeler\/kaydet$/.test(r.url()));
  await bolum.getByRole('button', { name: 'Kaydet (2 değişiklik)' }).click();
  expect((await son).ok()).toBe(true);
  expect(istekler).toEqual(['/kaydet', '/maddeler/kaydet']);
  await expect(bolum.getByText(/kaydedilmemiş değişiklik var/)).toHaveCount(0);

  await page.reload();
  const yeni = page.getByRole('table', { name: 'Operasyonlar ve maddeler' });
  await expect(yeni.getByRole('button', { name: /^Madde 2 Kritiklik: 2 · Önemli/ })).toBeVisible();
  await expect(yeni.getByRole('button', { name: /^OP 20 Tanım \/ açıklama: ORN ince torna son/ })).toBeVisible();
  await expect(page.getByRole('region', { name: /operasyonlar ve maddeler$/ }).getByRole('button', { name: 'Kaydet', exact: true })).toBeDisabled();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.getByRole('region', { name: /operasyonlar ve maddeler$/ }).screenshot({ path: bilgi.outputPath(`on-rota-tek-tablo${telefon ? '-telefon' : ''}.png`) });
  expect(ag.hatalar).toEqual([]);
});

// Excel'den yapıştırma tek tabloda (4313 D3, madde 7; Test bakışı: eski "hatalı satır eklenmez, Tab sağa geçer" testi buraya geldi).
test('Excel\'den yapıştır: operasyon ve madde birlikte, hatalı satır eklenmez, neden okunur; Tab sağdaki hücreye geçer', async ({ page, ag, ac }, bilgi) => {
  const telefon = (page.viewportSize()?.width ?? 0) < 768;
  const { id, tip } = await onRotaKur(page, `ORN-Yap ${bilgi.project.name} ${randomUUID().slice(0, 6)}`);
  await ac(`/proses/on-rota?id=${String(id)}`);
  const bolum = page.getByRole('region', { name: /operasyonlar ve maddeler$/ });
  const tablo = bolum.getByRole('table', { name: 'Operasyonlar ve maddeler' });
  await expect(tablo).toBeVisible();
  await bolum.getByRole('button', { name: "Excel'den yapıştır" }).click();
  const d = page.getByRole('dialog', { name: "Excel'den yapıştır" });
  await d.getByLabel("Excel'den kopyaladığınız satırlar").fill([
    'Satır türü\tNo\tOP\tKritiklik\tTip / tür\tTanım / açıklama\tAyar (dk)',
    `Operasyon\t30\t\t\t${tip.kod}\tORN yapıştırılan torna\t12`,
    'Madde\t\tOP 30\tKritik\tÖlçü\tORN- yapıştırılan madde\t',
    'Madde\t\t30\t37\t\tORN- liste dışı kritiklik\t',
    'Operasyon\t40\t\t\tORN-YOK\tORN bilinmeyen tip\t',
  ].join('\n'));
  const durum = d.getByRole('status');
  await expect(durum).toContainText('4 satır (2 operasyon, 2 madde)');
  await expect(durum).toContainText('2 satır hatalı, eklenmez');
  // Neden tam okunur: kesilmez, pencerenin içinde kalır (telefonda dahil).
  const neden = d.getByText('Operasyon tipi listede yok: ORN-YOK');
  await expect(neden).toBeVisible();
  expect(await neden.evaluate((e) => e.scrollWidth <= e.clientWidth), 'neden kesik').toBe(true);
  const kutu = await neden.boundingBox();
  expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'neden ekran dışında').toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  await d.getByRole('button', { name: '2 satırı ekle' }).click();
  await expect(d).toHaveCount(0);
  await expect(tablo.getByRole('button', { name: /^OP 40 No:/ })).toHaveCount(0);
  const sira = await tablo.locator('tbody tr').evaluateAll((l) => l.map((r) => {
    const no = r.querySelector('button[aria-label*=" No: "]')?.getAttribute('aria-label');
    if (no) return no.split(' No: ')[0]!;
    return `[${/^(OP \d+|Genel maddeler)/.exec((r.textContent ?? '').trim())?.[1] ?? '?'}]`;
  }));
  expect(sira.slice(sira.indexOf('[OP 30]'), sira.indexOf('[OP 30]') + 3), 'yapıştırılan madde OP 30 altında').toEqual(['[OP 30]', 'OP 30', 'Madde 3']);
  await expect(tablo.getByRole('button', { name: /^Madde 3 Kritiklik: 1 · Kritik/ })).toBeVisible();

  if (!telefon) {
    await tablo.getByRole('button', { name: /^OP 30 Ayar \(dk\):/ }).click();
    await page.getByRole('textbox', { name: 'OP 30 Ayar (dk)' }).fill('35');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('textbox', { name: 'OP 30 Birim (dk/ad)' }), 'Tab sağdaki hücreye geçer').toBeFocused();
    await page.keyboard.press('Escape');
    await expect(tablo.getByRole('button', { name: /^OP 30 Ayar \(dk\): 35/ })).toBeVisible();
  }
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
