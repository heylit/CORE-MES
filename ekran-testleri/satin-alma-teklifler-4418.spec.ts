import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, kesilenBasliklar, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TALEPLER_FIYATSIZ, TEDARIKCILER } from './satin-alma-teklifler-4418.veri.ts';
import { ciftCizgiler } from './tablo-cizgi-olcu.ts';
import { kalemFormu, karsilastirmaAcik, secimCubugu, secimDairesi, tedarikciIslemi, tedarikciMenusu, teklifKutusu } from './teklif-ekrani.ts';

// 4418: Teklifler listesi ve teklif toplama sayfası 360, 768 ve 1280'de; geri dönüş, onaycı ve fiyat görmeyen hesap.
// Açılış cevabı sentetiktir (ORN-) ve sözleşmeye karşı doğrulanır; yazma uçları çağrılmaz.
const acilis = (talepler: Record<string, unknown>[]) => acilisCevabi.parse({
  kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
});
const TALEP = '00000000-0000-4000-8000-000000441801';
// D8: teklif istenmemiş taslak talep (Yeni RFQ penceresinin tek adayı).
const TASLAK = { ...TALEPLER.at(-1), id: '00000000-0000-4000-8000-000000441810', no: 'ST-ORN-0210', baslik: 'ORN yeni alım', durum: 'taslak', teklifIstekleri: [], rfqNo: null };

async function teklifleriAc(page: Page, ac: (yol: string) => Promise<void>, talepler = TALEPLER, yol = '/satin-alma/teklifler'): Promise<void> {
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis(talepler) }));
  await ac(yol);
}
const tasmaYok = async (page: Page) => {
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  // Kabuğun üst çubuk başlığı geri düğmesi görünürken dar ekranda kısalır; bu sayfanın değil kabuğun yerleşimidir.
  expect((await kesilenBasliklar(page)).filter((b) => b !== 'Satın Alma')).toEqual([]);
};
test.describe('4418 Teklifler ve teklif toplama: satın almacı', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('liste talep başına tek satır; satırdan teklif toplamaya, "Tekliflere dön" ile seçili Durum ve aramayla listeye; taşma yok', async ({ page, ac }) => {
    await teklifleriAc(page, ac);
    await expect(page.getByRole('heading', { name: 'Teklifler', exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('ST-ORN-0201', { exact: true }).first()).toBeVisible();
    await tasmaYok(page);

    await page.getByRole('group', { name: 'Durum' }).getByRole('button', { name: /^Tümü \d/ }).click();
    await page.getByRole('searchbox', { name: 'Tekliflerde ara' }).fill('ORN');
    await page.getByText('ST-ORN-0201', { exact: true }).first().click();
    await expect(page.getByText(/^3\/6 /)).toBeVisible();
    await expect(teklifKutusu(page, 'ORN-MIL-Ø40', 'ORN Takım Sanayi')).toBeVisible();
    await expect(teklifKutusu(page, 'ORN-MIL-Ø40', 'ORN Çelik Ticaret')).toBeVisible();
    await tasmaYok(page);

    await page.getByRole('button', { name: 'Tekliflere dön' }).click();
    await expect(page.getByRole('heading', { name: 'Teklifler', exact: true })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Durum' }).getByRole('button', { name: /^Tümü \d/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('searchbox', { name: 'Tekliflerde ara' })).toHaveValue('ORN');
  });

  test('D8 Yeni RFQ: başlıktaki düğme pencere açar; yalnız taslak talep seçilir, tedarikçiler ve son gün aynı pencerede; taşma yok', async ({ page, ac }) => {
    await teklifleriAc(page, ac, [...TALEPLER, TASLAK]);
    await page.getByRole('button', { name: 'Yeni RFQ' }).click();
    const p = page.getByRole('dialog', { name: 'Yeni RFQ' });
    await expect(p).toBeVisible();
    const talep = p.getByRole('combobox', { name: /Talep/ });
    await expect(talep.locator('option')).toHaveText(['Talep seçin', /ST-ORN-0210 · ORN yeni alım/]);
    await talep.selectOption('00000000-0000-4000-8000-000000441810');
    // 4508 D3: tedarikçi aranır seçiciyle eklenir; liste sayfa gövdesinde açılır.
    await p.getByRole('button', { name: 'Tedarikçi ara' }).click();
    await expect(page.getByRole('listbox', { name: 'Tedarikçi ara' }).getByRole('option', { name: /^ORN Takım Sanayi/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(p.locator('input[type=date]')).toBeVisible();
    await tasmaYok(page);
  });

  // Yükseklik sınırları özetli düzenden önceki pencerenin aynı içerikle ölçülen boyudur.
  test('5502 Yeni RFQ özetli: ekleme düğmesi hep ekranda, eksikler adıyla yazar, eksik gönderimde imleç talepte; pencere eskisinden uzun değil', async ({ page, ac, ag }) => {
    await teklifleriAc(page, ac, [...TALEPLER, TASLAK]);
    await page.getByRole('button', { name: 'Yeni RFQ' }).click();
    const p = page.getByRole('dialog', { name: 'Yeni RFQ' });
    const ozet = p.getByRole('complementary', { name: 'Özet' });
    await expect(ozet.getByText('Eksik: talep, tedarikçi')).toBeInViewport({ ratio: 1 });
    await p.getByRole('button', { name: 'Tedarikçileri ekle (2 eksik)' }).click();
    const talep = p.getByRole('combobox', { name: /Talep/ });
    await expect(talep).toBeFocused();
    await talep.selectOption(TASLAK.id);
    for (let i = 0; i < 3; i++) {
      await p.getByRole('button', { name: 'Tedarikçi ara' }).click();
      await page.getByRole('listbox', { name: 'Tedarikçi ara' }).getByRole('option').first().click();
    }
    await expect(ozet.getByText('3 tedarikçi', { exact: true })).toBeVisible();
    await p.getByRole('row').last().scrollIntoViewIfNeeded();
    await expect(p.getByRole('button', { name: 'Tedarikçileri ekle', exact: true })).toBeInViewport({ ratio: 1 });
    const boy = await p.locator('.tc-ozf-ana').evaluate((e) => e.lastElementChild!.getBoundingClientRect().bottom - e.firstElementChild!.getBoundingClientRect().top);
    const genislik = page.viewportSize()?.width ?? 1280;
    expect(boy).toBeLessThanOrEqual(genislik >= 1280 ? 558 : genislik >= 768 ? 712 : 1084);
    await tasmaYok(page);
    expect(ag.yazmalar).toEqual([]);
  });

  test('D8 tek teklif formu (menüde "Kademe ve alternatif"): formun üstü ortak ızgarada, tarih ve para birimi aynı satırda; taşma yok', async ({ page, ac }) => {
    await teklifleriAc(page, ac, TALEPLER, `/satin-alma/teklifler?talep=${TALEP}`);
    await tedarikciIslemi(page, 'ORN Takım Sanayi', 'Kademe ve alternatif');
    await expect(page.locator('#qform .tc-fizgara')).toBeVisible();
    const ust = async (id: string) => (await page.locator(`#${id}`).boundingBox())?.y ?? -1;
    const genis = (page.viewportSize()?.width ?? 0) >= 1280;
    if (genis) expect(Math.abs((await ust('q-date')) - (await ust('q-sup')))).toBeLessThan(2);
    await tasmaYok(page);
  });

  test('D9 kalemden seç, gerekçe yaz, onaya gönder tek yazma isteği; taşma yok', async ({ page, ac }) => {
    const yazilan: { yol: string; govde: string }[] = [];
    await page.route('**/api/satin-alma**', async (r) => {
      if (r.request().method() === 'GET') { await r.fallback(); return; }
      yazilan.push({ yol: r.request().url(), govde: r.request().postData() ?? '' });
      await r.fulfill({ status: 200, json: {} });
    });
    await teklifleriAc(page, ac, TALEPLER, '/satin-alma/teklifler?talep=00000000-0000-4000-8000-000000441802');
    await karsilastirmaAcik(page);
    await tasmaYok(page);
    const kap = page.locator('.sa-teklif-toplama .tc-tablo-kap').filter({ has: page.getByRole('table', { name: 'Teklif karşılaştırma' }) });
    if (await kap.count()) expect(await ciftCizgiler(kap)).toEqual([]);

    const gonder = secimCubugu(page).getByRole('button', { name: /gönder/i });
    await expect(gonder).toBeDisabled();
    for (const kalem of ['ORN-MIL-Ø40', 'ORN-LAMA-20x5']) await secimDairesi(page, kalem, 'ORN Hırdavat').click();
    await expect(secimDairesi(page, 'ORN-MIL-Ø40', 'ORN Hırdavat')).toHaveAttribute('aria-pressed', 'true');
    await expect(gonder).toBeDisabled();
    await tasmaYok(page);
    await secimCubugu(page).getByRole('textbox', { name: 'Gerekçe' }).fill('ORN gerekçe');
    await gonder.click();
    await page.getByRole('dialog', { name: 'Onaya gönder' }).getByRole('button', { name: 'Onaya gönder' }).click();
    await expect.poll(() => yazilan.length).toBeGreaterThan(0);
    expect(yazilan).toHaveLength(1);
    expect(yazilan[0]!.govde).toContain('ORN gerekçe');
  });

  test('4442 T22: teklif koşulları penceresinde bütün kalemler, kalem formunda tek kalem girilir; her kayıt tek yazma isteği; taşma yok', async ({ page, ac }) => {
    const yazilan: string[] = [];
    let talepler = TALEPLER;
    await page.route('**/api/satin-alma**', async (r) => {
      if (r.request().method() === 'GET') { await r.fallback(); return; }
      const govde = r.request().postData() ?? '';
      yazilan.push(govde);
      // Sunucu kaydedilen talebi döner ve sonraki açılış onu taşır: merkez yeniden bağlanınca (oturum sorguları geç
      // gelince) açılışı yeniden ister; sabit açılış kaydı geri alır ve tablo yük altında eski hâline döner.
      const g = JSON.parse(govde) as { surum?: number };
      const yeni = { ...talepler.find((t) => t.id === TALEP), ...g, surum: (g.surum ?? 1) + 1 };
      talepler = talepler.map((t) => (t.id === TALEP ? yeni : t));
      await r.fulfill({ status: 200, json: yeni });
    });
    await teklifleriAc(page, ac, TALEPLER, `/satin-alma/teklifler?talep=${TALEP}`);
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: { ...acilis(TALEPLER), talepler } }));
    await tedarikciIslemi(page, 'ORN Çelik Ticaret', 'Teklif gir');
    const kosullar = page.getByRole('dialog', { name: 'Teklif gir ORN Çelik Ticaret' });
    await kosullar.getByRole('textbox', { name: 'ORN-MIL-Ø40: birim fiyat' }).fill('412,5');
    await kosullar.getByRole('textbox', { name: 'ORN-LAMA-20x5: birim fiyat' }).fill('96');
    await tasmaYok(page);
    await kosullar.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(kosullar).toHaveCount(0);
    expect(yazilan).toHaveLength(1);
    expect(yazilan[0]).toContain('412.5');

    await teklifKutusu(page, 'ORN-MIL-Ø40', 'ORN Rulman Ltd.').click();
    const form = kalemFormu(page, 'ORN-MIL-Ø40', 'ORN Rulman Ltd.');
    await form.getByRole('textbox', { name: /^Birim fiyat/ }).fill('398');
    await form.getByRole('textbox', { name: /^Vade/ }).fill('45');
    await tasmaYok(page);
    await form.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(form).toHaveCount(0);
    expect(yazilan).toHaveLength(2);
    expect(yazilan[1]).toContain('398');
    await expect(teklifKutusu(page, 'ORN-MIL-Ø40', 'ORN Çelik Ticaret')).toContainText('412,50');
    await tasmaYok(page);
  });

  test('4451: tedarikçinin işlemleri tek menüde ve ekranın içinde; diğer teklif koşulları kapalı gelir, açılır; taşma yok', async ({ page, ac }) => {
    await teklifleriAc(page, ac, TALEPLER, '/satin-alma/teklifler?talep=00000000-0000-4000-8000-000000441802');
    await karsilastirmaAcik(page);
    await expect(page.getByRole('button', { name: 'Tedarikçi ekle' })).toBeVisible();
    const menu = await tedarikciMenusu(page, 'ORN Çelik Ticaret');
    for (const ad of ['Teklif koşulları', 'Teklif isteme e-postası', 'Proforma ekle', 'Tedarikçiyi ve teklifini kaldır']) await expect(menu.getByRole('menuitem', { name: ad })).toBeVisible();
    const b = (await menu.boundingBox())!;
    expect(b.x >= 0 && b.x + b.width <= page.viewportSize()!.width + 1).toBe(true);
    await tasmaYok(page);
    await page.keyboard.press('Escape');
    const diger = page.getByRole('table', { name: 'Diğer teklif koşulları' });
    await expect(diger).toBeHidden();
    await page.locator('summary', { hasText: 'Diğer teklif koşulları' }).click();
    await expect(diger).toBeVisible();
    await expect(diger.getByText('Teslimat türü')).toBeVisible();
    await tasmaYok(page);
  });

  test('4450 T16: eklenen firma "Sorulmadı"; formun PDF\'i inince tek yazma isteği o firmayı sorulmuş yapar; taşma yok', async ({ page, ac }) => {
    // Çelik Ticaret (11) tabloya eklenmiş ama henüz sorulmamış; ötekiler eskisi gibi sorulmuş.
    const sorulmamis = (t: Record<string, unknown>) => (t.id === TALEP
      ? { ...t, teklifIstekleri: (t.teklifIstekleri as { firmaId: number }[]).map((x) => (x.firmaId === 11 ? { ...x, gonderim: null } : x)) } : t);
    let talepler = TALEPLER.map(sorulmamis);
    const yazilan: string[] = [];
    await page.route('**/api/satin-alma-talepleri/*/belgeler/teklif-talebi/pdf**', (r) => r.fulfill({ status: 200, contentType: 'application/pdf', body: Buffer.from('%PDF-1.7\nORN\n%%EOF') }));
    await page.route('**/api/satin-alma-talepleri/*/kaydet', async (r) => {
      const govde = r.request().postData() ?? '';
      yazilan.push(govde);
      const g = JSON.parse(govde) as { surum?: number };
      const yeni = { ...talepler.find((t) => t.id === TALEP), ...g, surum: (g.surum ?? 1) + 1 };
      talepler = talepler.map((t) => (t.id === TALEP ? yeni : t));
      await r.fulfill({ status: 200, json: yeni });
    });
    // Form şablonu açılışla gelir (yalnız yazana); sonraki açılışlar kaydedilen talebi taşır.
    const FORM = {
      icerik: { baslik: 'TEKLİF TALEP FORMU', giris: 'ORN giriş', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '' },
      surum: 1, kurum: { unvan: 'ORN Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
    };
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: { ...acilis(TALEPLER), teklifIstekFormu: FORM, talepler } }));
    await ac(`/satin-alma/teklifler?talep=${TALEP}`);
    await tedarikciIslemi(page, 'ORN Çelik Ticaret', 'Teklif talep formu (PDF)');
    await expect(page.getByText(/sorulmadı/i)).toHaveCount(1);
    const pencere = page.getByRole('dialog', { name: 'Teklif Talep Formu' });
    await pencere.getByRole('button', { name: 'Yazdır / PDF' }).click();
    await expect.poll(() => yazilan.length).toBe(1);
    const istekler = (JSON.parse(yazilan[0]!) as { teklifIstekleri: { firmaId: number; gonderim: string | null }[] }).teklifIstekleri;
    expect(istekler.find((x) => x.firmaId === 11)?.gonderim).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(istekler.find((x) => x.firmaId === 12)?.gonderim).toBe('2026-12-05');
    await pencere.getByRole('button', { name: 'Kapat' }).last().click();
    await expect(pencere).toHaveCount(0);
    await expect(page.getByText(/sorulmadı/i)).toHaveCount(0);
    await tasmaYok(page);
  });

  test('4442 D3: talep sayfasının Teklif adımı aynı karşılaştırmadır; taşma yok', async ({ page, ac }) => {
    await teklifleriAc(page, ac, TALEPLER, `/satin-alma/talepler?talep=${TALEP}&bolum=quotes`);
    await karsilastirmaAcik(page);
    await expect(teklifKutusu(page, 'ORN-MIL-Ø40', 'ORN Takım Sanayi')).toBeVisible();
    await tasmaYok(page);
  });

  test('adresle bilinmeyen talep: "Talep bulunamadı" ve geri düğmesi', async ({ page, ac }) => {
    await teklifleriAc(page, ac, TALEPLER, '/satin-alma/teklifler?talep=00000000-0000-4000-8000-000000449999');
    await expect(page.getByRole('heading', { name: 'Talep bulunamadı' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Tekliflere dön' })).toBeVisible();
  });
});

test.describe('4418 Teklifler: fiyat görmeyen ve onaycı', () => {
  test.describe('planlama (satın alma okur, fiyat görmez)', () => {
    test.use({ hesap: 'ornek.planlama' });
    test('teklif toplamada fiyat ve yazma düğmesi yok; firma cevabı görünür', async ({ page, ac }) => {
      await teklifleriAc(page, ac, TALEPLER_FIYATSIZ, `/satin-alma/teklifler?talep=${TALEP}`);
      const tablo = await karsilastirmaAcik(page);
      await expect(tablo.getByText('Teklif verdi').first()).toBeVisible();
      await expect(page.locator('.sa-teklif-toplama').getByText(/₺/)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Toplu giriş|Tedarikçi ekle|teklif gir$| seç$|onaya gönder/i })).toHaveCount(0);
      await tasmaYok(page);
      // D8: yazma yetkisi olmayana Teklifler başlığında Yeni RFQ yok.
      await page.getByRole('button', { name: 'Tekliflere dön' }).click();
      await expect(page.getByRole('heading', { name: 'Teklifler', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Yeni RFQ' })).toHaveCount(0);
    });
  });

  test.describe('onaycı (müdür)', () => {
    test.use({ hesap: 'ornek.mudur' });
    test('Teklifler ortak ekranla açılır', async ({ page, ac }) => {
      await teklifleriAc(page, ac);
      await expect(page.getByRole('heading', { name: 'Teklifler', exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('ST-ORN-0201', { exact: true }).first()).toBeVisible();
      await tasmaYok(page);
    });
  });
});
