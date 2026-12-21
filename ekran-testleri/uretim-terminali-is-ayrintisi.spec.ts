import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4240 D1 (4637 F: rıhtımın İşler'i) İş ayrıntısı penceresini açar (İşler sekmesi); D2: Proje bilgileri başlığı Aktif iş sekmesini açar; D3: rıhtımın Rota'sı Rota sekmesini açar (D4: adımın yeri ve adedi); D5: Bildirimler sekmesi bugünkü Bilgiler penceresidir; İşler tablosunda satıra dokunmak yalnız seçer, ekrandaki iş
// "Bu işe geç" ile değişir. Paketler ve rota tarayıcıda uydurulur (ORN- sentetik); sayfa ve pencere yatay taşmaz.
const paket = (no: string, isEmriId: number, op: string, part: string) => ({
  id: `ekran-ia-${String(isEmriId)}`, no, opType: 'cnc', st: {}, partNo: `ORN-PRC-${String(isEmriId % 10)}`, part, proje: 'ORN-PRJ-07', rev: 'B', op,
  machine: 'ORN-TORNA-1', mc: 'ORN-CNC-01', target: 60, cycle: 30, due: '2026-12-11', priority: 'normal', material: '', note: 'ORN bağlama notu', files: [], primary: null,
  plan: [], steps: [], tmi: { emirId: 9902, isEmriId, opNo: 50 },
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
});
// D4: adımın yeri ve adedi; son adım fason (firma adı gelmez).
const yerler = [['ORN-TESTERE', 'ORN-TS-01'], ['ORN-TORNA-1', 'ORN-CNC-01'], ['ORN-TORNA-1', 'ORN-CNC-01'], [null, null]] as const;
const adimlar = ['Testere kesim', 'Tornalama', 'Freze (CNC) 5 eksen', 'Delik delme'].map((ad, i) => ({
  isEmriId: 99200 + i, opNo: (i + 1) * 10, ad, statu: i < 2 ? 'bitti' : 'onceki', elle: false, yuzde: i < 2 ? 100 : 0, nedenler: [], tedarik: [],
  istasyon: yerler[i]![0], makine: yerler[i]![1], fason: i === 3, hedef: i < 2 ? 60 : 58, yapilan: i === 0 ? 60 : i === 1 ? 58 : 0,
}));

async function kur(page: Page): Promise<void> {
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [
    { kimlik: 'ekran-ia-99202', surum: 1, govde: paket('UE-ORN-61', 99202, 'Op 30 · Freze (CNC) 5 eksen', 'ORN gövde') },
    { kimlik: 'ekran-ia-99203', surum: 1, govde: paket('UE-ORN-62', 99203, 'Op 40 · Delik delme', 'ORN kapak') },
  ] } }));
  await page.route('**/api/adimli-emirler/9902/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9902, adimlar } }));
  await page.route('**/api/adimli-emirler/9902/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route('**/api/uretim-emirleri/9902', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/adimli-emirler/9902/is-emirleri/*/paylar', (r) => r.fulfill({ json: { paylar: [] } }));
  await page.route('**/api/uretim-emirleri/9902/is-emirleri/*/sartnameler', (r) => r.fulfill({ json: { isEmriId: 0, sartnameler: [] } }));
}

// 4294 (sürüm 3 a): telefon ve dik tablette sıra şeridi yoktur; pencere iş satırından açılır, sekmesi pencerede seçilir.
const isSatiri = (page: Page) => page.getByRole('button', { name: /^Aktif iş: .* · bilgileri aç$/ });
// 4637 F: genişte üst panelde Sıradaki işler ve Rota satırı yok; pencere alttaki rıhtımdan (İşler, Rota, Bildirim) açılır.
const ritim = (page: Page, ad: RegExp) => page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: ad });
const sekmeSec = (page: Page, ad: RegExp) => page.getByRole('dialog', { name: /^İş ayrıntısı · / }).getByRole('tab', { name: ad }).click();

const yatayTasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('İş ayrıntısı penceresi (4240 D1)', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('İşler tabloyu açar; satır yalnız seçer; Bu işe geç ekrandaki işi değiştirir', async ({ page, ag, ac }, bilgi) => {
    await kur(page);
    await ac('/uretim-terminali');
    const dar = bilgi.project.name !== 'g1280';
    const ac1 = dar ? isSatiri(page) : ritim(page, /^İşler/);
    const tabloyuAc = async () => { await ac1.click(); if (dar) await sekmeSec(page, /İşler/); };
    await expect(ac1).toBeVisible({ timeout: 15_000 });
    const kutu = await ac1.boundingBox();
    expect(kutu!.height).toBeGreaterThanOrEqual(44);
    await tabloyuAc();
    const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı · / });
    await expect(pencere).toBeVisible();
    const satir = (no: string) => pencere.locator('tr', { hasText: no });
    await expect(satir('UE-ORN-61')).toBeVisible();
    await expect(satir('UE-ORN-62')).toBeVisible();
    const gec = pencere.getByRole('button', { name: 'Bu işe geç' });
    await expect(gec).toBeDisabled();
    // D4: kapalı düğmenin nedeni her genişlikte görünür (telefonda da) ve düğmeye bağlıdır.
    const neden = pencere.locator('.tc-pencere-alt [role="status"]');
    await expect(neden).toBeVisible();
    await expect(neden).toContainText('Bir iş seç');
    expect(await gec.getAttribute('aria-describedby')).toBe(await neden.getAttribute('id'));
    // Ekrandaki olmayan işi seç: ekrandaki iş değişmez, düğme açılır.
    const ekrandaki = (await satir('UE-ORN-61').textContent())?.includes('Ekranda') ? 'UE-ORN-61' : 'UE-ORN-62';
    const hedef = ekrandaki === 'UE-ORN-61' ? 'UE-ORN-62' : 'UE-ORN-61';
    await satir(hedef).click();
    await expect(satir(hedef).locator('[data-ia-secili]')).toHaveCount(1);
    await expect(satir(ekrandaki)).toContainText('Ekranda');
    await expect(gec).toBeEnabled();
    // Seçilebilir iş seçiliyken telefonda yazı düşer (iş satırda işaretli); genişte "Seçili: …" kalır.
    if (bilgi.project.name === 'g360') await expect(neden).toBeHidden();
    else await expect(neden).toContainText(hedef);
    expect(await yatayTasma(page)).toBeLessThanOrEqual(0);
    const govdeTasma = await pencere.locator('.tc-pencere-govde').evaluate((g) => g.scrollWidth - g.clientWidth);
    expect(govdeTasma).toBeLessThanOrEqual(0);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/is-ayrintisi-${bilgi.project.name}.png` });
    await gec.click();
    await expect(pencere).toBeHidden();
    await tabloyuAc();
    await expect(satir(hedef)).toContainText('Ekranda');
    await expect(satir(ekrandaki)).not.toContainText('Ekranda');
    expect(ag.hatalar).toEqual([]);
  });

  test('Aktif iş: ekrandaki işin formu açılır, taşmaz; alt düğmeler dokunma ölçüsünde; Rotayı gör sekmeye geçer, Teknik resim pencereyi kapatır (4240 D2, D3)', async ({ page, ag, ac }, bilgi) => {
    await kur(page);
    await ac('/uretim-terminali');
    const proje = page.getByRole('button', { name: 'Proje bilgileri · aktif işin ayrıntısını aç' });
    const sira = isSatiri(page);
    await expect(proje.or(sira).first()).toBeVisible({ timeout: 15_000 });
    // Genişte üst panelin Proje bilgileri başlığı açar (4637 F'de de yerinde); telefonda panel yoktur, pencere içi sekmeyle gelinir.
    if (bilgi.project.name === 'g1280') await expect(proje).toBeVisible();
    if (await proje.isVisible()) await proje.click();
    else { await sira.click(); await sekmeSec(page, /Aktif iş/); }
    const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı · / });
    const kimlik = pencere.getByRole('region', { name: 'Kimlik' });
    await expect(kimlik).toBeVisible();
    await expect(kimlik).toContainText(/UE-ORN-6[12]/);
    await expect(pencere.getByRole('region', { name: 'Süre ve zaman' })).toContainText('30 sn');
    expect(await yatayTasma(page)).toBeLessThanOrEqual(0);
    expect(await pencere.locator('.tc-pencere-govde').evaluate((g) => g.scrollWidth - g.clientWidth)).toBeLessThanOrEqual(0);
    for (const ad of ['Teknik resim', 'Talimatlar', 'Rotayı gör']) {
      const kutu = await pencere.getByRole('button', { name: ad }).boundingBox();
      expect(kutu!.height).toBeGreaterThanOrEqual(44);
    }
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/aktif-is-${bilgi.project.name}.png` });
    // D3: Rotayı gör pencereyi kapatmaz, Rota sekmesine geçer; Teknik resim pencereyi kapatıp terminalin resmini açar.
    await pencere.getByRole('button', { name: 'Rotayı gör' }).click();
    await expect(pencere.getByRole('tab', { name: /Rota/ })).toHaveAttribute('aria-selected', 'true');
    await pencere.getByRole('tab', { name: /Aktif iş/ }).click();
    await pencere.getByRole('button', { name: 'Teknik resim' }).click();
    await expect(pencere).toBeHidden();
    expect(ag.hatalar).toEqual([]);
  });

  test('Bildirimler: işin bildirimleri tabloda (tür, bildirim, eylem), altında bilgiler; taşmaz (4240 D5)', async ({ page, ag, ac }, bilgi) => {
    await kur(page);
    await ac('/uretim-terminali');
    const bas = ritim(page, /^Bildirim/);
    const sira = isSatiri(page);
    await expect(bas.or(sira).first()).toBeVisible({ timeout: 15_000 });
    // Genişte rıhtımdaki Bildirim açar (1280'de zorunlu); telefonda sekmeyle gelinir.
    if (bilgi.project.name === 'g1280') await expect(bas).toBeVisible();
    if (await bas.isVisible()) await bas.click();
    else { await sira.click(); await sekmeSec(page, /Bildirimler/); }
    const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı · / });
    await expect(pencere.getByRole('tab', { name: /Bildirimler/ })).toHaveAttribute('aria-selected', 'true');
    const tablo = pencere.getByRole('table', { name: 'İşin bildirimleri' });
    const not = tablo.locator('tr', { hasText: 'ORN bağlama notu' });
    await expect(not).toBeVisible();
    await expect(not).toContainText('Uyarı');
    // Telefonda tablo karttır ve dört sekme şeritte görünür (sayılı Bildirimler ekranın içinde).
    if (bilgi.project.name === 'g360') {
      await expect(pencere.locator('.tc-ay1-bs [data-kip="kart"]')).toHaveCount(1);
      // Eylemi olmayan bildirimde kartta "Eylem —" satırı çizilmez (Arayüz bakışı 4240-D5 madde 1).
      await expect(not.locator('td[data-sutun="eylem"]')).toBeHidden();
      const sekme = await pencere.getByRole('tab', { name: /Bildirimler/ }).boundingBox();
      expect(sekme!.x + sekme!.width).toBeLessThanOrEqual(360);
    } else await expect(not.locator('td[data-sutun="eylem"]')).toHaveText('—');
    expect(await yatayTasma(page)).toBeLessThanOrEqual(0);
    expect(await pencere.locator('.tc-pencere-govde').evaluate((g) => g.scrollWidth - g.clientWidth)).toBeLessThanOrEqual(0);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/bildirimler-${bilgi.project.name}.png` });
    expect(ag.hatalar).toEqual([]);
  });

  test('Rota: emrin adımları tabloda, ekrandaki adım işaretli; başka iş seçilince onun adımı "Bu adım" olur; taşmaz (4240 D3)', async ({ page, ag, ac }, bilgi) => {
    await kur(page);
    await ac('/uretim-terminali');
    const rotaBas = ritim(page, /^Rota/);
    const sira = isSatiri(page);
    await expect(rotaBas.or(sira).first()).toBeVisible({ timeout: 15_000 });
    // Genişte rıhtımdaki Rota açar (4637 F); telefonda sekmeyle gelinir (alt gezinmenin Adımlar görünümü değişmez).
    // Genişte (1280) rıhtım vardır; düğme yoksa yedek yola düşülmez, test kırmızı olur.
    if (bilgi.project.name === 'g1280') await expect(rotaBas).toBeVisible();
    if (await rotaBas.isVisible()) await rotaBas.click();
    else { await sira.click(); await sekmeSec(page, /Rota/); }
    const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı · / });
    await expect(pencere.getByRole('tab', { name: /Rota/ })).toHaveAttribute('aria-selected', 'true');
    const satir = (ad: string) => pencere.locator('tr', { hasText: ad });
    await expect(satir('Testere kesim')).toBeVisible();
    await expect(satir('Delik delme')).toBeVisible();
    await expect(pencere.getByText('2/4 adım tamamlandı')).toBeVisible();
    // D4: makine ve sağlam/hedef her genişlikte; fasonda yalnız "Fason"; istasyon tablette gizli.
    await expect(satir('Tornalama')).toContainText('ORN-CNC-01');
    await expect(satir('Tornalama')).toContainText('58 / 60');
    await expect(satir('Delik delme')).toContainText('Fason');
    // Telefon kartında İlerleme satırı düşer (Durum ve Adet aynı bilgiyi verir).
    if (bilgi.project.name === 'g360') await expect(satir('Tornalama').locator('[data-sutun="ilerleme"]')).toBeHidden();
    const istasyon = satir('Testere kesim').locator('td[data-sutun="istasyon"]');
    if (bilgi.project.name === 'g768') await expect(istasyon).toBeHidden();
    else await expect(istasyon).toContainText('ORN-TESTERE');
    const ekrandaAdim = (await satir('Delik delme').textContent())?.includes('Ekranda') ? 'Delik delme' : 'Freze (CNC) 5 eksen';
    const oteki = ekrandaAdim === 'Delik delme' ? 'Freze (CNC) 5 eksen' : 'Delik delme';
    await expect(satir(ekrandaAdim)).toContainText('Ekranda');
    const secici = pencere.getByRole('combobox', { name: 'Rotası gösterilen iş' });
    const secenekler = await secici.locator('option').allTextContents();
    await secici.selectOption({ label: secenekler.find((o) => !o.endsWith('ekranda'))! });
    await expect(satir(oteki)).toContainText('Bu adım');
    await expect(satir(ekrandaAdim)).toContainText('Ekranda');
    expect(await yatayTasma(page)).toBeLessThanOrEqual(0);
    expect(await pencere.locator('.tc-pencere-govde').evaluate((g) => g.scrollWidth - g.clientWidth)).toBeLessThanOrEqual(0);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/rota-${bilgi.project.name}.png` });
    expect(ag.hatalar).toEqual([]);
  });
});
