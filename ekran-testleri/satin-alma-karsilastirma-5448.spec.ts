import type { Locator, Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { tedarikciIslemi } from './teklif-ekrani.ts';
import { arkadaYenile, sunucuKur, TALEP_ID, talepler, teklifId, zorTalepler, type Sunucu } from './satin-alma-karsilastirma-5448.veri.ts';

// 5448: teklif karşılaştırma tablosu, kalem formu, toplu giriş ve kalem kalem onaya gönderme. Cevaplar sentetiktir (ORN-).
const YOL = `/satin-alma/teklifler?talep=${TALEP_ID}`;
const MIL = 'ORN 1.2379 Ø40 çubuk', PLAKA = 'ORN 7075 T6 plaka 30 mm', ISLAH = 'ORN 42CrMo4 Ø60 çubuk';
const cubuk = (page: Page) => page.getByRole('region', { name: 'Seçim ve onay' });
const daire = (page: Page, kalem: string, firma: string) => page.getByRole('button', { name: new RegExp(`^${kalem}: ${firma} (seç|seçilemez)`) });
const kutu = (page: Page, kalem: string, firma: string) => page.getByRole('button', { name: new RegExp(`^${kalem}: ${firma}, .*teklifi aç$`) });
const fiyati = (s: Sunucu, firma: number, kalemSirasi: number) =>
  (s.talep().teklifler as { id: string; fiyatlar: { birimFiyat: string; vadeGun: number | null }[] }[]).find((q) => q.id === teklifId(firma))!.fiyatlar[kalemSirasi]!;
const gorunur = async (page: Page, l: Locator) => {
  const b = (await l.boundingBox())!, h = page.viewportSize()!.height;
  return b.y >= 0 && b.y + b.height <= h + 1;
};
const genisMi = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;
/** Tek kalemin gönder düğmesi: telefonda kartta, geniş ekranda tablo menüsünden açılan listededir. */
const tekGonder = async (page: Page, kalem: string) => {
  if (genisMi(page)) { await page.getByRole('button', { name: 'Karşılaştırma işlemleri' }).click(); await page.getByRole('menuitem', { name: 'Tek kalem gönder' }).click(); }
  return page.getByRole('button', { name: `${kalem}: yalnız bunu onaya gönder` });
};
/** Karar çubuğunun örtmediği tam satır sayısı. */
const tamSatir = (page: Page) => page.evaluate(() => {
  const alt = document.querySelector('.tk-cubuk')!.getBoundingClientRect().top;
  return [...document.querySelectorAll('tr[data-tur="tk-kalem"]')].filter((tr) => [...tr.querySelectorAll('.tk-hucre')].every((e) => e.getBoundingClientRect().bottom <= alt)).length;
});
const ac5448 = async (page: Page, ac: (yol: string) => Promise<void>) => {
  await ac(YOL);
  await expect(page.getByRole('button', { name: 'Önerileri seç' })).toBeVisible({ timeout: 15_000 });
};

test.describe('5448 karşılaştırma: satın almacı', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('hiçbir kalem seçili gelmez; seçilen kutu işaretlenir, çubuk ekranda kalır; taşma yok', async ({ page, ac }) => {
    await sunucuKur(page);
    await ac5448(page, ac);
    await expect(page.locator('.tk-kutu[data-secili]')).toHaveCount(0);
    await expect(page.locator('.tk-kutu[data-oneri]')).toHaveCount(5);
    await expect(cubuk(page)).toContainText('Kalemlere tedarikçi seçin');
    await expect(cubuk(page).getByRole('button', { name: /gönder/i })).toBeDisabled();
    expect(await gorunur(page, cubuk(page)), 'çubuk ilk ekranda').toBe(true);
    await daire(page, MIL, 'ORN Çelik Ticaret').click();
    await expect(daire(page, MIL, 'ORN Çelik Ticaret')).toHaveAttribute('aria-pressed', 'true');
    await expect(cubuk(page)).toContainText('1/5 kalem');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await expect(page.getByRole('tab', { name: 'Kalem kalem' })).toHaveCount(0);
  });

  test('40 kalem ve 8 tedarikçide de, %130 yazıda da sayfa taşmaz ve çubuk ekranda kalır', async ({ page, ac }) => {
    await yazi130(page);
    await sunucuKur(page, zorTalepler());
    await ac5448(page, ac);
    await page.getByRole('button', { name: 'Önerileri seç' }).click();
    await expect(cubuk(page)).toContainText('40/40 kalem');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await gorunur(page, cubuk(page))).toBe(true);
  });

  test('5581: tablette üç tedarikçi kaydırmadan sığar, son alış kalemin altındadır, uyarı kesilmez; 1280 genişlikte ayrı sütun durur', async ({ page, ac }) => {
    test.skip(!genisMi(page), 'Tablo telefonda yoktur');
    await page.setViewportSize({ width: 820, height: 1180 });
    await sunucuKur(page);
    await ac5448(page, ac);
    const tablo = page.getByRole('table', { name: 'Teklif karşılaştırma' }), sonSutunu = tablo.locator('td[data-sutun="son"]');
    /** Kaydırma kabının içinde bütünüyle görünen tedarikçi sütunu. */
    const sigan = () => tablo.evaluate((t) => { const sag = t.parentElement!.getBoundingClientRect().right + 1; return [...t.querySelectorAll('tr[data-tur="tk-firma"] > td[data-sutun^="t-"]')].filter((e) => e.getBoundingClientRect().right <= sag).length; });
    for (const [width, height] of [[820, 1180], [1024, 768]] as const) {
      await page.setViewportSize({ width, height });
      await expect(sonSutunu).toHaveCount(0);
      await expect(tablo.locator('td[data-sutun="kalem"]').getByRole('button', { name: new RegExp(`^${MIL}: son alış`) })).toBeVisible();
      expect(await sigan(), `${String(width)} genişlikte sığan tedarikçi`).toBeGreaterThanOrEqual(3);
      expect(await tablo.locator('.tk-firma > small').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)), 'kesilen yazı').toEqual([]);
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(sonSutunu.first()).toBeAttached();
  });

  test('T32 başkası seçili teklifi silince yalnız o seçim kalkar ve çubuk nedenini yazar; ötekiler durur', async ({ page, ac }) => {
    const s = await sunucuKur(page);
    await ac5448(page, ac);
    await daire(page, MIL, 'ORN Alaşım').click();
    await daire(page, PLAKA, 'ORN Takım Sanayi').click();
    await arkadaYenile(page);
    await expect(cubuk(page)).toContainText('2/5 kalem');
    s.talepler = s.talepler.map((t) => (t.id === TALEP_ID ? { ...t, teklifler: (t.teklifler as { id: string }[]).filter((q) => q.id !== teklifId(3)), surum: (t.surum as number) + 1 } : t));
    await arkadaYenile(page);
    await expect(cubuk(page)).toContainText('ORN Alaşım seçimi kalktı: teklif silindi');
    await expect(cubuk(page)).toContainText('1/5 kalem');
    await expect(daire(page, PLAKA, 'ORN Takım Sanayi')).toHaveAttribute('aria-pressed', 'true');
  });

  test('T33 "Önerileri seç" elle seçileni ezmez, gerekçe ister; "Temizle" geri alınır', async ({ page, ac }) => {
    await sunucuKur(page);
    await ac5448(page, ac);
    await daire(page, MIL, 'ORN Takım Sanayi').click();
    await page.getByRole('button', { name: 'Önerileri seç' }).click();
    await expect(cubuk(page)).toContainText('5/5 kalem');
    await expect(daire(page, MIL, 'ORN Takım Sanayi')).toHaveAttribute('aria-pressed', 'true');
    await expect(cubuk(page).getByRole('textbox', { name: 'Gerekçe' })).toBeVisible();
    await expect(cubuk(page).getByRole('button', { name: /gönder/i })).toBeDisabled();
    await page.getByRole('button', { name: 'Temizle' }).click();
    await expect(page.locator('.tk-kutu[data-secili]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Seçimi geri getir' }).click();
    await expect(daire(page, MIL, 'ORN Takım Sanayi')).toHaveAttribute('aria-pressed', 'true');
    await expect(cubuk(page)).toContainText('5/5 kalem');
  });

  test('T34 kayıt gecikince iki kez "sonraki"ye basmak tek kayıt yapar; her kalemde yazılan kendi değeridir', async ({ page, ac }) => {
    const s = await sunucuKur(page);
    await ac5448(page, ac);
    s.gecikme = 1_500;
    await kutu(page, MIL, 'ORN Çelik Ticaret').click();
    await page.getByRole('dialog').getByLabel(/^Birim fiyat/).fill('91,5');
    await page.getByRole('dialog').getByLabel('Vade (gün)').fill('45');
    await page.getByRole('button', { name: 'Kaydet, sonraki' }).dblclick();
    await page.getByRole('dialog').getByLabel(/^Birim fiyat/).pressSequentially('7');
    const ikinci = page.getByRole('dialog', { name: new RegExp(PLAKA) });
    await expect(ikinci).toBeVisible();
    await expect(ikinci.getByLabel(/^Birim fiyat/)).toHaveValue('268');
    await ikinci.getByLabel(/^Birim fiyat/).fill('260');
    await ikinci.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(s.yazilan).toHaveLength(2);
    expect([fiyati(s, 1, 0).birimFiyat, fiyati(s, 1, 0).vadeGun, fiyati(s, 1, 1).birimFiyat].map(Number)).toEqual([91.5, 45, 260]);
  });

  test('T35 kayıt reddedilince ya da bağlantı kopunca form açık kalır, yazılan durur, sonraki kaleme geçilmez', async ({ page, ac }) => {
    const s = await sunucuKur(page);
    await ac5448(page, ac);
    await kutu(page, MIL, 'ORN Çelik Ticaret').click();
    const form = page.getByRole('dialog', { name: new RegExp(MIL) });
    s.ret = 'surum';
    await form.getByLabel(/^Birim fiyat/).fill('88');
    await form.getByRole('button', { name: 'Kaydet, sonraki' }).click();
    await expect(form.getByText('Teklif kaydedilemedi.', { exact: false })).toBeVisible();
    await expect(form.getByLabel(/^Birim fiyat/)).toHaveValue('88');
    expect(Number(fiyati(s, 1, 0).birimFiyat)).toBe(92);
    // Bağlantı kopunca kayıt sırada bekler; form kapanmaz, bağlantı dönünce kayıt gider ve sonraki kaleme geçilir.
    s.ret = 'kopma';
    await form.getByRole('button', { name: 'Kaydet, sonraki' }).click();
    await expect(page.getByText(/bağlantı dönünce gönderilecek/).first()).toBeVisible();
    await expect(form.getByLabel(/^Birim fiyat/)).toHaveValue('88');
    s.ret = null;
    await expect(page.getByRole('dialog', { name: new RegExp(PLAKA) })).toBeVisible({ timeout: 20_000 });
    expect(Number(fiyati(s, 1, 0).birimFiyat)).toBe(88);
  });

  test('T45 kayıt olmayınca neden düğmeye basılan yerden görünür: hata bandı ekrana gelir, boş fiyatta odak alana gider', async ({ page, ac }) => {
    const s = await sunucuKur(page);
    await ac5448(page, ac);
    await tedarikciIslemi(page, 'ORN Rulman Ltd.', 'Teklif gir');
    const yeni = page.getByRole('dialog'), fiyatlar = yeni.getByRole('region', { name: 'Birim fiyatlar' }).getByRole('textbox', { name: /birim fiyat$/ });
    await fiyatlar.last().click();
    await yeni.getByRole('button', { name: /^Kaydet/ }).click();
    await expect(yeni.getByText('Kaydedilecek fiyat yok.')).toBeInViewport({ ratio: 1 });
    await fiyatlar.last().fill('12x');
    await yeni.getByRole('button', { name: /^Kaydet/ }).click();
    await expect(fiyatlar.last()).toBeFocused();
    await fiyatlar.last().fill('12');
    s.ret = 'surum';
    await yeni.getByRole('button', { name: /^Kaydet/ }).click();
    await expect(yeni.getByText('Teklif kaydedilemedi.', { exact: false })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    s.ret = null;
    await ac5448(page, ac);
    await kutu(page, MIL, 'ORN Çelik Ticaret').click();
    const form = page.getByRole('dialog', { name: new RegExp(MIL) });
    await form.getByLabel(/^Birim fiyat/).fill('88');
    s.ret = 'surum';
    await form.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(form.getByText('Teklif kaydedilemedi.', { exact: false })).toBeInViewport({ ratio: 1 });
    await form.getByLabel(/^Birim fiyat/).fill('');
    await form.getByRole('button', { name: 'Kaydet ve seç' }).click();
    await expect(form.getByLabel(/^Birim fiyat/)).toBeFocused();
    await expect(form.getByText('Birim fiyat yazın.')).toBeInViewport({ ratio: 1 });
  });

  test('T36 "Gönder"e iki kez basmak tek istek yapar; cevap gelmeden ikinci kalem gönderilemez; kalanlar burada kalır', async ({ page, ac }) => {
    const s = await sunucuKur(page);
    await ac5448(page, ac);
    await page.getByRole('button', { name: 'Önerileri seç' }).click();
    s.gecikme = 1_500;
    await (await tekGonder(page, MIL)).click();
    const soru = page.getByRole('dialog', { name: 'Onaya gönder' });
    await soru.getByRole('button', { name: 'Onaya gönder' }).dblclick();
    await expect(soru.getByRole('button', { name: 'Onaya gönder' })).toBeDisabled();
    await expect(page.locator('.tk-cubuk .tc-dugme-birincil')).toBeDisabled();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cubuk(page)).toContainText('4/4 kalem');
    expect(s.yazilan.map((y) => y.yol)).toEqual(['parcali-onaya-gonder']);
    expect((s.yazilan[0]!.govde.kalanKalemIdleri as string[])).toHaveLength(4);
    await expect(await tekGonder(page, PLAKA)).toBeEnabled();
  });

  test('5685 teklif toplanırken de seçilen kalem ayrı onaya gönderilir; kalanlar burada kalır', async ({ page, ac }) => {
    const [ana, ...oteki] = talepler();
    const s = await sunucuKur(page, [{ ...ana, durum: 'teklif_isteniyor' }, ...oteki]);
    await ac5448(page, ac);
    await daire(page, MIL, 'ORN Çelik Ticaret').click();
    const gonder = cubuk(page).getByRole('button', { name: /gönder/i });
    await expect(gonder).toBeEnabled();
    await gonder.click();
    const soru = page.getByRole('dialog', { name: 'Onaya gönder' });
    await expect(soru).toContainText('1 kalem');
    await soru.getByRole('button', { name: 'Onaya gönder' }).click();
    await expect.poll(() => s.yazilan.map((y) => y.yol)).toEqual(['parcali-onaya-gonder']);
    expect(s.yazilan[0]!.govde.kalanKalemIdleri as string[]).toHaveLength(4);
  });

  test('T37 son kalan kalem gönderilince ek açılmaz ve "0 kalem" yazmaz', async ({ page, ac }) => {
    const [ana, ...oteki] = talepler(), tek = { ...ana, kalemler: (ana!.kalemler as unknown[]).slice(0, 1) };
    const s = await sunucuKur(page, [tek, ...oteki]);
    await ac5448(page, ac);
    await daire(page, MIL, 'ORN Çelik Ticaret').click();
    await cubuk(page).getByRole('button', { name: /gönder/i }).click();
    const soru = page.getByRole('dialog');
    await expect(soru).toContainText('1 kalem');
    await expect(soru).not.toContainText('Kalan');
    await soru.getByRole('button', { name: 'Onaya gönder' }).click();
    await expect.poll(() => s.yazilan.map((y) => y.yol)).toEqual(['kaydet']);
    await expect(page.getByText(/\b0 kalem/)).toHaveCount(0);
  });

  test('T38 fiyat değişince öneri değişir, elle seçilen yerinde kalır ve gerekçe istenir', async ({ page, ac }) => {
    await sunucuKur(page);
    await ac5448(page, ac);
    await daire(page, MIL, 'ORN Çelik Ticaret').click();
    await expect(kutu(page, MIL, 'ORN Çelik Ticaret')).toHaveAccessibleName(/öneri, seçili/);
    await kutu(page, MIL, 'ORN Takım Sanayi').click();
    await page.getByRole('dialog').getByLabel(/^Birim fiyat/).fill('70');
    await page.getByRole('dialog').getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(kutu(page, MIL, 'ORN Takım Sanayi')).toHaveAccessibleName(/öneri/);
    await expect(daire(page, MIL, 'ORN Çelik Ticaret')).toHaveAttribute('aria-pressed', 'true');
    await expect(cubuk(page).getByRole('textbox', { name: 'Gerekçe' })).toBeVisible();
  });

  test('T39 "bütün kalemlerine uygula" boş kutuyla genele döndürür ve değişecek kalem sayısını yazar', async ({ page, ac }) => {
    const s = await sunucuKur(page);
    await ac5448(page, ac);
    await kutu(page, PLAKA, 'ORN Çelik Ticaret').click();
    const form = page.getByRole('dialog');
    await expect(form.getByLabel('Vade (gün)')).toHaveValue('60');
    await form.getByLabel('Vade (gün)').fill('');
    await form.getByRole('checkbox', { name: /bütün kalemlerine uygula/ }).check();
    await expect(form).toContainText('1 kalemin değeri değişir.');
    await form.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((s.talep().teklifler as { id: string; vadeGun: number; fiyatlar: { vadeGun: number | null; terminGun: number | null }[] }[]).filter((q) => q.id === teklifId(1)).map((q) => [q.vadeGun, q.fiyatlar.map((f) => f.vadeGun ?? null), q.fiyatlar.map((f) => f.terminGun ?? null)]))
      .toEqual([[30, [null, null, null, null, null], [null, null, null, null, null]]]);
  });

  test('"Kaydet ve seç" seçilemeyen teklifi kaydeder, seçmez ve nedenini yazar', async ({ page, ac }) => {
    const l = talepler(), s = await sunucuKur(page, l.map((t) => (t.id === TALEP_ID ? { ...t, teklifler: (t.teklifler as Record<string, unknown>[]).map((q) => (q.id === teklifId(2) ? { ...q, teknikUygun: false } : q)) } : t)));
    await ac5448(page, ac);
    await kutu(page, MIL, 'ORN Takım Sanayi').click();
    await page.getByRole('dialog').getByLabel(/^Birim fiyat/).fill('80');
    await page.getByRole('dialog').getByRole('button', { name: 'Kaydet ve seç' }).click();
    await expect(page.getByText('ORN Takım Sanayi: teklif kaydedildi, seçilmedi. Teknik şartlara uygun değil.')).toBeVisible();
    await expect(page.locator('.tk-kutu[data-secili]')).toHaveCount(0);
    expect(Number(fiyati(s, 2, 0).birimFiyat)).toBe(80);
  });

  test('T43 klavye: daire ve kutu ayrı durak; boşluk yalnız seçer, Enter formu açar, kapanınca odak aynı kutuya döner', async ({ page, ac }) => {
    await sunucuKur(page);
    await ac5448(page, ac);
    await kutu(page, MIL, 'ORN Çelik Ticaret').focus();
    await page.keyboard.press('Tab');
    await expect(daire(page, MIL, 'ORN Çelik Ticaret')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(daire(page, MIL, 'ORN Çelik Ticaret')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.keyboard.press('Shift+Tab');
    await expect(kutu(page, MIL, 'ORN Çelik Ticaret')).toBeFocused();
    await expect(kutu(page, MIL, 'ORN Çelik Ticaret')).toHaveAccessibleName(/seçili/);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog').getByLabel(/^Birim fiyat/)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(kutu(page, MIL, 'ORN Çelik Ticaret')).toBeFocused();
  });

  test.describe('telefonda dokunma', () => {
    test.use({ hasTouch: true });
    test('T44 klavye açıkken ve form kaydırılmışken "Kaydet, sonraki"ye ve "Kaydet"e ilk dokunuş kaydeder', async ({ page, ac }) => {
      test.skip(page.viewportSize()!.width >= 768, 'Kayan pencere yalnız telefon düzeninde');
      const s = await sunucuKur(page);
      await ac5448(page, ac);
      // Klavye açılınca görünen boy kısalır.
      await page.setViewportSize({ width: 360, height: 414 });
      await kutu(page, MIL, 'ORN Çelik Ticaret').click();
      const dokun = async (kalem: string, ad: string, kaydir: (enCok: number) => number) => {
        const form = page.getByRole('dialog', { name: new RegExp(kalem) });
        await form.getByLabel(/^Birim fiyat/).fill('88');
        const enCok = await form.evaluate((d) => d.scrollHeight - d.clientHeight);
        expect(enCok, 'pencere bütünüyle kayar').toBeGreaterThan(0);
        await form.evaluate((d, y) => { d.scrollTop = y; }, kaydir(enCok));
        const b = (await form.getByRole('button', { name: ad, exact: true }).boundingBox())!;
        // Kendi kaydırmasını yapan `tap` yerine parmağın bastığı nokta: kusur, basış sırasında düğmenin kaçmasıydı.
        await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      };
      await dokun(MIL, 'Kaydet, sonraki', () => 40);
      await expect(page.getByRole('dialog', { name: new RegExp(PLAKA) })).toBeVisible();
      await dokun(PLAKA, 'Kaydet', (enCok) => enCok - 25);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(s.yazilan).toHaveLength(2);
    });
  });

  test.describe('toplu giriş (telefonda yok)', () => {
    test.beforeEach(({ page }) => { test.skip((page.viewportSize()?.width ?? 0) < 768, 'toplu giriş telefonda açılmaz'); });
    const yapistir = async (page: Page, metin: string) => {
      await page.evaluate((m) => { const d = new DataTransfer(); d.setData('text/plain', m); (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, metin);
    };

    test('T40 süzgeç açıkken yapıştırma gizli tedarikçiye yazmaz; geri al, yinele, kaydet', async ({ page, ac }) => {
      const s = await sunucuKur(page);
      await ac5448(page, ac);
      await page.getByRole('button', { name: 'Toplu giriş' }).click();
      await page.getByRole('group', { name: 'Tedarikçi süz' }).getByRole('button', { name: /^ORN Takım Sanayi/ }).click();
      await page.getByRole('gridcell', { name: '98,5' }).click();
      // Türkçe ve İngilizce ondalık aynı blokta; altıncı satır talepte yoktur.
      await yapistir(page, '97,5\t5\t30\n1.250\t6\t60\n75.25\t7\t0\n150\t8\t0\n60\t9\t0\n11\t1\t1');
      await expect(page.getByText(/1 satır talepte olmadığı için alınmadı/)).toBeVisible();
      await page.getByRole('button', { name: 'Geri al', exact: true }).first().click();
      await expect(page.getByRole('gridcell', { name: '98,5' })).toBeVisible();
      await page.getByRole('button', { name: 'Yinele', exact: true }).click();
      await expect(page.getByRole('gridcell', { name: '97,5' })).toBeVisible();
      await page.getByRole('button', { name: /^Kaydet \(\d+\)$/ }).click();
      await expect(page.getByRole('button', { name: 'Önerileri seç' })).toBeVisible();
      expect(s.yazilan).toHaveLength(1);
      const q = (n: number) => (s.talep().teklifler as { id: string; fiyatlar: { birimFiyat: string }[] }[]).find((x) => x.id === teklifId(n))!.fiyatlar.map((f) => Number(f.birimFiyat));
      expect(q(1)).toEqual([92, 268, 74, 141, 55]);
      expect([...q(2)].sort((a, b) => a - b)).toEqual([60, 75.25, 97.5, 150, 1250]);
    });

    test('T41 kaydedilmemiş girişte Karşılaştır, menü ve geri tuşu sorar; kalınca yazılan durur', async ({ page, ac }) => {
      await sunucuKur(page);
      // Geri tuşunun döneceği yer uygulamanın kendi listesidir.
      await ac('/satin-alma/teklifler');
      await page.getByText('ST-ORN-0302', { exact: true }).first().click();
      await page.getByRole('button', { name: 'Toplu giriş' }).click();
      await page.getByRole('gridcell', { name: '98,5' }).click();
      await page.keyboard.type('97');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Kaydet (1)' })).toBeVisible();
      await page.getByRole('button', { name: 'Karşılaştır', exact: true }).click();
      await page.getByRole('dialog', { name: 'Kaydedilmemiş giriş var' }).getByRole('button', { name: 'Tabloda kal' }).click();
      await page.getByRole('link', { name: 'Siparişler' }).first().click();
      await page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' }).getByRole('button', { name: 'Burada kal' }).click();
      await page.goBack();
      await page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' }).getByRole('button', { name: 'Burada kal' }).click();
      await expect(page.getByRole('button', { name: 'Kaydet (1)' })).toBeVisible();
      await expect(page.getByRole('gridcell', { name: '97', exact: true })).toBeVisible();
    });
  });
});

test.describe('5499 onaylayanın önerisi: satın almacı', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test('mor kutuda kimin seçtiği yazar, seçim kendiliğinden değişmez; alınınca gerekçe istenmez ve onaylayanın adıyla gider; kalanda öneri durur', async ({ page, ac }) => {
    const s = await sunucuKur(page, talepler({ donen: true }));
    await ac(YOL);
    await expect(page.getByText('ORN Onaylayan 2 kalemde başka teklif seçti')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.tk-kutu[data-onaylayanin]')).toHaveCount(2);
    await expect(daire(page, MIL, 'ORN Çelik Ticaret')).toHaveAttribute('aria-pressed', 'true');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Seçimlerini al' }).click();
    await expect(daire(page, MIL, 'ORN Takım Sanayi')).toHaveAttribute('aria-pressed', 'true');
    await expect(cubuk(page).getByRole('textbox', { name: /Gerekçe/ })).toHaveCount(0);
    await (await tekGonder(page, MIL)).click();
    await page.getByRole('dialog', { name: 'Onaya gönder' }).getByRole('button', { name: 'Onaya gönder' }).click();
    await expect(cubuk(page)).toContainText('4/4 kalem');
    expect((s.yazilan[0]!.govde.karar as { gerekce: string }).gerekce).toBe(`ORN Onaylayan önerdi (${MIL}): ORN beş günde geliyor`);
    // Ayrılan talepte öteki kalemin önerisi adıyla durur; sayfa yenilenince de.
    await page.reload();
    await expect(page.getByText('ORN Onaylayan 1 kalemde başka teklif seçti')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.tk-kutu[data-onaylayanin]')).toHaveCount(1);
  });
});

test.describe('5448 karşılaştırma: onaylayan', () => {
  test.use({ hesap: 'ornek.mudur' });
  test('karar çubuğu ekranda; işareti kalkan kalem not ister; kutu yalnız okunan formu açar; taşma yok', async ({ page, ac }) => {
    await sunucuKur(page, talepler({ onayda: true }));
    await ac(`/satin-alma/onaylar?talep=${TALEP_ID}`);
    const onay = page.getByRole('region', { name: 'Onay', exact: true });
    await expect(onay).toContainText('5/5 kalem', { timeout: 15_000 });
    expect(await gorunur(page, onay), 'karar çubuğu ilk ekranda').toBe(true);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.getByRole('checkbox', { name: `${ISLAH}: onayla` }).click();
    await expect(onay).toContainText('4/5 kalem');
    await onay.getByRole('button', { name: '4 kalemi onayla' }).click();
    await expect(page.getByText(/^Nedenini yazın/)).toBeVisible();
    if ((page.viewportSize()?.width ?? 0) < 768) await page.keyboard.press('Escape');
    await kutu(page, MIL, 'ORN Çelik Ticaret').click();
    const form = page.getByRole('dialog', { name: new RegExp(MIL) });
    await expect(form).toContainText('Teklif yalnız okunur.');
    await expect(form.getByRole('button', { name: 'Kaydet' })).toHaveCount(0);
    await expect(form.getByLabel(/^Birim fiyat/)).toHaveAttribute('readonly', '');
  });

  test('5498: 1280x800 ekranda 4 kalem çubuğun üstünde tam görünür', async ({ page, ac }) => {
    test.skip(!genisMi(page), 'Tablo telefonda yoktur');
    await page.setViewportSize({ width: 1280, height: 800 });
    await sunucuKur(page, talepler({ onayda: true }));
    await ac(`/satin-alma/onaylar?talep=${TALEP_ID}`);
    await expect(page.getByRole('region', { name: 'Onay', exact: true })).toContainText('5/5 kalem', { timeout: 15_000 });
    expect(await tamSatir(page)).toBeGreaterThanOrEqual(4);
  });

  test('5498: satın almanın gerekçesi uzunken de onay düğmesi ilk ekranda bütünüyle görünür', async ({ page, ac }) => {
    const [ana, ...oteki] = talepler({ onayda: true });
    await sunucuKur(page, [{ ...ana!, karar: { ...(ana!.karar as object), gerekce: `ORN hızlı teslim ediyor. ${'Kesim payı küçük, '.repeat(24)}son söz.` } }, ...oteki]);
    await ac(`/satin-alma/onaylar?talep=${TALEP_ID}`);
    const dugme = page.getByRole('region', { name: 'Onay', exact: true }).getByRole('button', { name: 'Hepsini onayla' });
    await expect(dugme).toBeVisible({ timeout: 15_000 });
    // Alt menü ya da başka bir şerit düğmenin alt kenarını örtmez.
    await expect.poll(() => dugme.evaluate((e) => { const k = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(k.x + k.width / 2, k.bottom - 2)); })).toBe(true);
  });

  test('5498: bütçe, masraf ve uzun gerekçe birlikte yazarken de 4 kalem görünür; gerekçe açılır; klavyeyle gidilen kutu çubuğun altında kalmaz', async ({ page, ac }) => {
    test.skip(!genisMi(page), 'Tablo telefonda yoktur');
    await page.setViewportSize({ width: 1280, height: 800 });
    // Ayrı giden parçanın kararı iptal: nakliyesi bu tutara girmemiştir, sayfa söyler.
    const [ana, parca, ...oteki] = talepler({ onayda: true }), nakliyeli = (t: Record<string, unknown>, nakliye: string) => ({ ...t, teklifler: (t.teklifler as object[]).map((q, i) => ({ ...q, nakliyeDahil: false, nakliye: i ? '0' : nakliye })) });
    await sunucuKur(page, [{ ...nakliyeli(ana!, '0'), karar: { ...(ana!.karar as object), gerekce: `ORN hızlı teslim ediyor. ${'Kesim payı küçük, '.repeat(9)}son söz.` } }, { ...nakliyeli(parca!, '900'), durum: 'iptal' }, ...oteki]);
    await page.route('**/api/satin-alma-onay-butcesi', (r) => r.fulfill({ json: { asimiOnaylar: false, talepler: [{ talepId: TALEP_ID, satirlar: [{ yil: 2026, birim: 'ORN Bakım', birimYazili: true, kalem: 'Üretim maliyeti', durum: 'asiyor', butce: '1000.00', kalan: '10.00', buAlim: '3400.00', kursuz: 0 }] }] } }));
    await ac(`/satin-alma/onaylar?talep=${TALEP_ID}`);
    await expect(page.locator('#ap-butce-engeli')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.tk-uyarilar')).toContainText('oradaki karar kalktı; bu tutara girmedi');
    expect(await tamSatir(page)).toBeGreaterThanOrEqual(4);
    await page.getByRole('button', { name: 'Tamamını oku' }).click();
    await expect(page.locator('.tk-gerekce')).not.toHaveAttribute('data-kisa');
    await page.getByRole('button', { name: /^ORN C45 blok 100x100: ORN Çelik Ticaret/ }).focus();
    expect(await page.evaluate(() => document.activeElement!.getBoundingClientRect().bottom <= document.querySelector('.tk-cubuk')!.getBoundingClientRect().top)).toBe(true);
  });

  test('5499: tablodan seçerek öneriyle geri gönderir; tek tik kendi seçimindedir, kayda yalnız farklı kalem ve koşulu gider', async ({ page, ac }) => {
    const s = await sunucuKur(page, talepler({ onayda: true })), telefon = !genisMi(page);
    await ac(`/satin-alma/onaylar?talep=${TALEP_ID}`);
    const onay = page.getByRole('region', { name: 'Onay', exact: true }), oneri = page.getByRole('region', { name: 'Öneri', exact: true }), geriGonder = page.getByRole('button', { name: 'Satın almaya geri gönder' });
    await expect(onay).toContainText('5/5 kalem', { timeout: 15_000 });
    if (telefon) await onay.getByRole('button', { name: 'Reddet…' }).click();
    await page.getByRole('button', { name: 'Öneriyle geri gönder' }).click();
    await expect(page.getByRole('heading', { name: 'Önerdiğiniz tekliflerin dairesine basın' })).toBeFocused();
    await expect(page.getByRole('checkbox', { name: /onayla$/ })).toHaveCount(0);
    await expect(geriGonder).toBeDisabled();
    // Klavyeyle seçilir.
    await daire(page, MIL, 'ORN Takım Sanayi').focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: new RegExp(`^${MIL}: .* seç`), pressed: true })).toHaveAccessibleName(`${MIL}: ORN Takım Sanayi seç, Sizin seçiminiz`);
    await expect(oneri).toContainText('1 kalemde başka teklif seçtiniz');
    expect(await gorunur(page, oneri), 'öneri çubuğu ekranda').toBe(true);
    // Satın almanın bırakılan seçimi, sistemin önerisi de o kutudaysa bile kendi (yeşil) çerçevesiyle durur.
    const cerceve = (secici: string) => page.locator(secici).first().evaluate((e) => { const c = getComputedStyle(e); return `${c.borderTopStyle} ${c.borderTopColor}`; });
    expect(await cerceve('.tk-kutu[data-eski][data-oneri]')).toBe(`solid ${(await cerceve('.tk-kutu[data-secili]:not([data-onaylayanin])')).split(' ').slice(1).join(' ')}`);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await geriGonder.click();
    if (telefon) await page.getByRole('dialog').getByRole('button', { name: 'Satın almaya geri gönder' }).click();
    expect(s.yazilan).toHaveLength(0);
    // Reddedilen kayıtta seçim ve gerekçe durur.
    s.ret = 'surum';
    await page.getByRole('textbox', { name: /^Gerekçe/ }).fill('ORN beş günde geliyor');
    await (telefon ? page.getByRole('dialog').getByRole('button', { name: 'Satın almaya geri gönder' }) : geriGonder).click();
    await expect.poll(() => s.yazilan.length).toBe(1);
    await expect(oneri).toContainText('1 kalemde başka teklif seçtiniz');
    s.ret = null;
    if (!await page.getByRole('textbox', { name: /^Gerekçe/ }).isVisible()) await geriGonder.click();
    await expect(page.getByRole('textbox', { name: /^Gerekçe/ })).toHaveValue('ORN beş günde geliyor');
    await (telefon ? page.getByRole('dialog').getByRole('button', { name: 'Satın almaya geri gönder' }) : geriGonder).click();
    await expect.poll(() => s.yazilan.length).toBe(2);
    const son = (s.yazilan[1]!.govde.onaylar as { sonuc: string; oneri: { atama: unknown[]; kosullar: unknown[] } }[]).at(-1)!;
    expect(son).toMatchObject({ sonuc: 'ret', oneri: { gerekce: 'ORN beş günde geliyor', atama: [{ teklifId: teklifId(2) }], kosullar: [{ birimFiyat: '98.5', paraBirimi: 'TRY', masraf: '0', vadeGun: 0, avansYuzdesi: '0' }] } });
    expect(son.oneri.atama).toHaveLength(1);
  });

  test('5498: işareti kalkan kalem özetten, siparişlerden ve düğmeden birlikte düşer', async ({ page, ac }) => {
    test.skip(!genisMi(page), 'Özet şeridi telefonda yoktur');
    await sunucuKur(page, talepler({ onayda: true }));
    await ac(`/satin-alma/onaylar?talep=${TALEP_ID}`);
    const ozet = page.locator('dl[aria-label="Karar özeti"]'), onay = page.getByRole('region', { name: 'Onay', exact: true }), siparisler = page.getByRole('table', { name: 'Onaydan sonra verilecek siparişler' });
    await expect(ozet).toContainText('63.375 ₺', { timeout: 15_000 });
    await expect(ozet).toContainText('2 tedarikçi');
    await page.getByRole('checkbox', { name: `${PLAKA}: onayla` }).click();
    for (const yer of [ozet, onay, siparisler]) await expect(yer).toContainText('42.210 ₺');
    await expect(ozet).toContainText('4 kalem geç');
    await expect(ozet).toContainText('4/5 kalem');
    await expect(siparisler).not.toContainText('ORN Takım Sanayi');
    await expect(onay.getByRole('button', { name: '4 kalemi onayla' })).toBeEnabled();
  });
});
