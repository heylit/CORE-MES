import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, kesilenBasliklar, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TALEPLER_FIYATSIZ, TEDARIKCILER } from './satin-alma-teklifler-4418.veri.ts';
import { ciftCizgiler } from './tablo-cizgi-olcu.ts';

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
// 5130: girilen tedarikçinin sütunu yapışık Kalem sütununun altında ya da tablonun dışında kalmaz (telefonda tablo o sütuna kayar).
const sutunGorunur = async (page: Page) => {
  await expect.poll(() => page.locator('.sa-tt-giris thead [data-sutun^="giris-"]').evaluate((th) => {
    const kap = th.closest('.tc-tablo-kap')!.getBoundingClientRect(), h = th.getBoundingClientRect();
    // Başlık hücrelerinin hepsi dikeyde yapışıktır; yatayda yapışık olanlar gövde satırından bulunur.
    const satir = [...th.closest('table')!.querySelectorAll('tbody tr')].at(-1)!;
    const sol = Math.max(...[...satir.children].filter((x) => getComputedStyle(x).position === 'sticky').map((x) => x.getBoundingClientRect().right));
    return h.left >= sol - 1 && h.right <= kap.right + 1;
  }), 'girilen sütun ekranda').toBe(true);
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
    await expect(page.getByRole('list', { name: 'Teklif toplama aşaması' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Teklif tablosu' }).getByRole('columnheader', { name: 'ORN Takım Sanayi' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'ORN Çelik Ticaret teklif gir' })).toBeVisible();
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
    await expect(p.getByLabel(/Son cevap tarihi/)).toBeVisible();
    await tasmaYok(page);
  });

  test('D8 tek teklif formu (Düzenle, 4451 "Kademe ve alternatif"): formun üstü ortak ızgarada, tarih ve para birimi aynı satırda; taşma yok', async ({ page, ac }) => {
    await teklifleriAc(page, ac, TALEPLER, `/satin-alma/teklifler?talep=${TALEP}`);
    // 4451: Düzenle tablonun girişini açar; kademe ve alternatif için ayrıntılı form girişin düğmesindedir.
    await page.getByRole('button', { name: 'ORN Takım Sanayi teklifini düzenle' }).click();
    await page.getByRole('region', { name: 'Teklif girişi' }).getByRole('button', { name: 'Kademe ve alternatif' }).click();
    await expect(page.locator('#qform .tc-fizgara')).toBeVisible();
    const ust = async (id: string) => (await page.locator(`#${id}`).boundingBox())?.y ?? -1;
    const genis = (page.viewportSize()?.width ?? 0) >= 1280;
    if (genis) expect(Math.abs((await ust('q-date')) - (await ust('q-sup')))).toBeLessThan(2);
    await tasmaYok(page);
  });

  test('D9 tek teklif tablosu: kalemden seç, gerekçe yaz, onaya gönder tek yazma isteği; 360\'ta ölçüt sabit sütunda; taşma yok', async ({ page, ac }) => {
    const yazilan: { yol: string; govde: string }[] = [];
    await page.route('**/api/satin-alma**', async (r) => {
      if (r.request().method() === 'GET') { await r.fallback(); return; }
      yazilan.push({ yol: r.request().url(), govde: r.request().postData() ?? '' });
      await r.fulfill({ status: 200, json: {} });
    });
    await teklifleriAc(page, ac, TALEPLER, '/satin-alma/teklifler?talep=00000000-0000-4000-8000-000000441802');
    const tablo = page.getByRole('table', { name: 'Teklif tablosu' });
    await expect(tablo).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Karşılaştır ve seç' })).toHaveCount(0);
    await tasmaYok(page);
    expect(await ciftCizgiler(page.locator('.sa-teklif-toplama .tc-tablo-kap').filter({ has: tablo }))).toEqual([]);
    // Dar ekranda ölçüt adı sabit Kalem sütununda görünür (Ölçüt sütunu gizli).
    if ((page.viewportSize()?.width ?? 0) < 600) await expect(tablo.locator('.sa-tt-olcut-dar', { hasText: 'Birim fiyat' }).first()).toBeVisible();
    else await expect(tablo.getByRole('columnheader', { name: 'Ölçüt' })).toBeVisible();

    await page.getByRole('button', { name: 'ORN-MIL-Ø40: ORN Hırdavat teklifini seç' }).click();
    await expect(page.getByRole('button', { name: 'ORN-MIL-Ø40: ORN Hırdavat teklifini seç' })).toHaveAttribute('aria-pressed', 'true');
    const bolum = page.getByRole('region', { name: 'Seçim ve onay' });
    const gonder = bolum.getByRole('button', { name: /onaya gönder/i });
    await expect(gonder).toHaveAttribute('aria-disabled', 'true');
    await tasmaYok(page);
    await bolum.getByRole('textbox').fill('ORN gerekçe');
    await expect(gonder).not.toHaveAttribute('aria-disabled', 'true');
    await gonder.click();
    await expect.poll(() => yazilan.length).toBeGreaterThan(0);
    expect(yazilan).toHaveLength(1);
    expect(yazilan[0]!.govde).toContain('ORN gerekçe');
  });

  test('4442 T22, 4451: giriş firma başına; her firmanın fiyatı kendi kaydıyla tek yazma isteği; tabloda Birim fiyat; giriş kipinde taşma yok', async ({ page, ac }) => {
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
    const cubuk = page.getByRole('region', { name: 'Teklif girişi' });
    const tablo = page.getByRole('table', { name: 'Teklif tablosu' });

    await page.getByRole('button', { name: 'ORN Çelik Ticaret teklif gir' }).click();
    await expect(cubuk).toBeVisible({ timeout: 15_000 });
    // 5130: girişte öteki tedarikçiler yerinde kalır; girilen sütun işaretli ve ekranda tam görünür.
    await expect(tablo.getByRole('columnheader', { name: 'ORN Rulman Ltd.' })).toHaveCount(1);
    await sutunGorunur(page);
    await tasmaYok(page);
    await page.getByRole('textbox', { name: 'ORN-MIL-Ø40: ORN Çelik Ticaret birim fiyat' }).fill('412,5');
    await page.getByRole('textbox', { name: 'ORN-LAMA-20x5: ORN Çelik Ticaret birim fiyat' }).fill('96');
    // Tablo elle kaydırılmışken odaklanan kutu da ekrana gelir.
    await tablo.evaluate((t) => { const k = t.closest('.tc-tablo-kap')!; (document.activeElement as HTMLElement).blur(); k.scrollLeft = k.scrollWidth; });
    await page.getByRole('textbox', { name: 'ORN Çelik Ticaret: Vade (gün)' }).evaluate((k: HTMLElement) => { k.focus({ preventScroll: true }); });
    await sutunGorunur(page);
    await cubuk.getByRole('button', { name: 'Teklifi kaydet' }).click();
    await expect(cubuk).toHaveCount(0);
    await expect.poll(() => yazilan.length).toBe(1);
    expect(yazilan[0]).toContain('412.5');

    await page.getByRole('button', { name: 'ORN Rulman Ltd. teklif gir' }).click();
    await expect(cubuk).toBeVisible();
    await sutunGorunur(page);
    await page.getByRole('textbox', { name: 'ORN-MIL-Ø40: ORN Rulman Ltd. birim fiyat' }).fill('398');
    await page.getByRole('textbox', { name: 'ORN Rulman Ltd.: Vade (gün)' }).fill('45');
    await tasmaYok(page);
    await cubuk.getByRole('button', { name: 'Teklifi kaydet' }).click();
    await expect(cubuk).toHaveCount(0);
    await expect.poll(() => yazilan.length).toBe(2);
    expect(yazilan[1]).toContain('398');
    await expect(tablo.getByText('412,50').first()).toBeVisible();
    await tasmaYok(page);
  });

  test('4451: tedarikçi simgeleri hücrenin içinde; Diğer ayrıntılar açılır; Kalem kalem görünüm; taşma yok', async ({ page, ac }, bilgi) => {
    await teklifleriAc(page, ac, TALEPLER, '/satin-alma/teklifler?talep=00000000-0000-4000-8000-000000441802');
    const tablo = page.getByRole('table', { name: 'Teklif tablosu' });
    await expect(tablo).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Tedarikçi ekle' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Teklifleri gir' })).toHaveCount(0);
    for (const ad of ['teklif isteme e-postası', 'teklifini düzenle', 'proforma ekle', 'kaldır']) {
      const d = page.getByRole('button', { name: `ORN Çelik Ticaret ${ad}` });
      await expect(d).toBeVisible();
      const b = (await d.boundingBox())!;
      const h = (await d.locator('xpath=ancestor::*[self::td or self::th][1]').boundingBox())!;
      expect(b.x >= h.x && b.x + b.width <= h.x + h.width + 1).toBe(true);
    }
    // 4465: geniş ekranda aynı firmanın düğmeleri tek satırda (üst kenarları eşit); telefonda sarabilir.
    if (bilgi.project.name === 'g1280') {
      const ustler = await page.getByRole('button', { name: /^ORN Çelik Ticaret (teklif isteme e-postası|teklifini düzenle|proforma ekle|kaldır)$/ })
        .evaluateAll((d) => d.map((x) => Math.round(x.getBoundingClientRect().top)));
      expect(ustler).toHaveLength(4);
      expect(new Set(ustler).size, `üst kenarlar ${ustler.join(', ')}`).toBe(1);
    }
    await tasmaYok(page);
    const diger = page.getByRole('button', { name: /^Diğer ayrıntılar \(\d+\)$/ });
    await expect(diger).toHaveAttribute('aria-expanded', 'false');
    await diger.click();
    await expect(diger).toHaveAttribute('aria-expanded', 'true');
    await tasmaYok(page);
    await page.getByRole('tab', { name: 'Kalem kalem' }).click();
    await expect(page.getByLabel('Kalem kalem karşılaştırma')).toBeVisible();
    await expect(page.getByLabel('Kalem kalem karşılaştırma').getByText('ORN-MIL-Ø40').first()).toBeVisible();
    await tasmaYok(page);
  });

  test('4465: sabit Kalem sütununda "Tedarikçi" yazısı ve ekle düğmesi hücresinde, çakışmaz (telefonda düğme alta iner)', async ({ page, ac }) => {
    await teklifleriAc(page, ac, TALEPLER, `/satin-alma/teklifler?talep=${TALEP}`);
    const tablo = page.getByRole('table', { name: 'Teklif tablosu' });
    await expect(tablo).toBeVisible({ timeout: 15_000 });
    const etiket = tablo.locator('.sa-tt-firma-baslik b', { hasText: 'Tedarikçi' });
    const [e, ekle] = [(await etiket.boundingBox())!, (await page.getByRole('button', { name: 'Tedarikçi ekle' }).boundingBox())!];
    // Sabit sütunun kırma kuralı (overflow-wrap: anywhere) sözcüğü bölmesin: yazı tek satırda.
    expect(await etiket.evaluate((x) => { const r = document.createRange(); r.selectNodeContents(x); return r.getClientRects().length; }), 'Tedarikçi tek satırda').toBe(1);
    const etiketHucresi = (await etiket.locator('xpath=ancestor::td[1]').boundingBox())!;
    expect(e.x + e.width <= etiketHucresi.x + etiketHucresi.width + 1, 'Tedarikçi yazısı hücresinde').toBe(true);
    expect(ekle.x + ekle.width <= etiketHucresi.x + etiketHucresi.width + 1, 'ekle düğmesi hücresinde').toBe(true);
    expect(e.x + e.width <= ekle.x + 1 || e.y + e.height <= ekle.y + 1, 'Tedarikçi yazısı ekle düğmesiyle çakışmaz').toBe(true);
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
    const tablo = page.getByRole('table', { name: 'Teklif tablosu' });
    await expect(tablo).toBeVisible({ timeout: 15_000 });
    await expect(tablo.getByText('form ya da e-posta gönderin')).toBeVisible();
    await tasmaYok(page);
    await page.getByRole('button', { name: 'ORN Çelik Ticaret teklif talep formu' }).click();
    const pencere = page.getByRole('dialog', { name: 'Teklif Talep Formu' });
    await pencere.getByRole('button', { name: 'Yazdır / PDF' }).click();
    await expect.poll(() => yazilan.length).toBe(1);
    const istekler = (JSON.parse(yazilan[0]!) as { teklifIstekleri: { firmaId: number; gonderim: string | null }[] }).teklifIstekleri;
    expect(istekler.find((x) => x.firmaId === 11)?.gonderim).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(istekler.find((x) => x.firmaId === 12)?.gonderim).toBe('2026-12-05');
    await pencere.getByRole('button', { name: 'Kapat' }).last().click();
    await expect(pencere).toHaveCount(0);
    await expect(tablo.getByText('form ya da e-posta gönderin')).toHaveCount(0);
    await tasmaYok(page);
  });

  test('4442 D3: talep sayfasının Teklif adımı aynı teklif tablosudur; eski alt sekmeler ve toplu tablo yok; taşma yok', async ({ page, ac }) => {
    await teklifleriAc(page, ac, TALEPLER, `/satin-alma/talepler?talep=${TALEP}&bolum=quotes`);
    const tablo = page.getByRole('table', { name: 'Teklif tablosu' });
    await expect(tablo).toBeVisible({ timeout: 15_000 });
    await expect(tablo.getByRole('columnheader', { name: 'ORN Takım Sanayi' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'ORN Çelik Ticaret teklif gir' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Teklif al' })).toHaveCount(0);
    await expect(page.locator('#bulk')).toHaveCount(0);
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
      const tablo = page.getByRole('table', { name: 'Teklif tablosu' });
      await expect(tablo).toBeVisible({ timeout: 15_000 });
      await expect(tablo.getByText('Teklif verdi').first()).toBeVisible();
      await expect(tablo.getByText(/₺/)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Yeni teklif' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Teklifleri gir|teklif gir$|teklifini düzenle$/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Tedarikçi ekle' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /teklifini seç/ })).toHaveCount(0);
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
