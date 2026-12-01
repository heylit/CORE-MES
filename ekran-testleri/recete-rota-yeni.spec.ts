import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Yeni Reçete ve Rota ekranı (TS geçişi). Menü maddesinin adresinde açılır (541); bölümler kabuğun ikinci menü şeridindedir, ekran kendi
// sekmesini çizmez (553 1 a). Parça yazarları (R1-R3) kendi describe bloğunu ekler.
// Bölümler parçalarca doldurulur: iskelet testi yer tutucu metnine değil, bölgeye ve parçanın işaretine bakar.
const BOLUMLER = [
  { sekme: 'Üretim emirleri', parca: 'R3' }, { sekme: 'Ürün ve rotalar', parca: 'R1' }, { sekme: 'Süreler', parca: 'R2' },
] as const;
// 4101-2: menüden kalkan bölümler. İşlevi taşınmayanlar adresle açılır; Operasyonlar ve Kapanış onayları içeriklerinin yerine yönlenir.
const GIZLI = [
  { yol: 'stock', sekme: 'Stok', parca: 'R3' }, { yol: 'items', sekme: 'Malzemeler', parca: 'R2' }, { yol: 'res', sekme: 'Kaynaklar', parca: 'R2' },
  { yol: 'planlanabilirlik', sekme: 'Planlanabilirlik', parca: null }, { yol: 'ayarlar', sekme: 'Ayarlar', parca: 'R2' },
] as const;
const KALKAN = ['Stok', 'Operasyonlar', 'Malzemeler', 'Kaynaklar', 'Planlanabilirlik', 'Kapanış onayları', 'Ayarlar'];

// Şerit maddesinin adı sayı rozeti taşıyabilir (Üretim emirleri 2): ad baştan eşlenir.
const seritte = (page: Page, ad: string) => page.getByRole('navigation', { name: 'Reçete ve Rota menüsü' }).getByRole('link', { name: new RegExp(`^${ad}`) });

test.describe('R0 iskelet', () => {
  test('yönetici açar: başlık, şeritteki bölümler ve her bölüm; kalkan bölümler şeritte yok ama adresle açılır; yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/recete-rota');
    const ekran = page.locator('.tc-rry');
    await expect(ekran.getByRole('heading', { name: 'Üretim emirleri', level: 2 })).toBeVisible();
    // Eski ekranın plan şeridi her sekmenin üstündedir; "Onaya gönder" plan yazdığından görünür ama pasiftir (357 b).
    const serit = ekran.getByRole('status', { name: 'Plan durumu' });
    await expect(serit).toBeVisible();
    const onaya = serit.getByRole('button', { name: 'Onaya gönder' });
    if (await onaya.count()) await expect(onaya).toBeDisabled();
    // 4101-3: şerit kapalıyken tek satırdır; açıklama "Ayrıntı" ile açılır ve "Gizle" ile kapanır.
    await expect(serit.getByText('Canlı plan nedir?')).toHaveCount(0);
    const ayrinti = serit.getByRole('button', { name: /^Ayrıntı/ });
    if (await ayrinti.count()) {
      await ayrinti.click();
      await expect(serit.getByText('Canlı plan nedir?')).toBeVisible();
      await serit.getByRole('button', { name: 'Gizle' }).click();
    }
    const menu = page.getByRole('navigation', { name: 'Reçete ve Rota menüsü' });
    await expect(page.getByRole('tablist', { name: 'Reçete ve Rota bölümleri' })).toHaveCount(0);
    // Eski ekranın sırası (497/1 a): kabuğun şeridi en üstte, altında plan şeridi, sonra bölüm başlığı.
    const ust = async (l: typeof serit) => (await l.boundingBox())?.y ?? Number.NaN;
    expect(await ust(menu)).toBeLessThan(await ust(serit));
    expect(await ust(serit)).toBeLessThan(await ust(ekran.getByRole('heading', { name: 'Üretim emirleri', level: 2 })));
    await expect(seritte(page, 'Üretim emirleri')).toHaveAttribute('aria-current', 'page');
    // Planlama ayrı sayfadır (658 b): şeritte planlama maddesi yoktur.
    await expect(seritte(page, 'Planlama motoru')).toHaveCount(0);
    for (const b of BOLUMLER) {
      await seritte(page, b.sekme).click();
      await expect(seritte(page, b.sekme)).toHaveAttribute('aria-current', 'page');
      const bolge = page.getByRole('region', { name: b.sekme });
      await expect(bolge.locator(`[data-parca="${b.parca}"]`)).toBeVisible({ timeout: 15_000 });
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    }
    for (const ad of KALKAN) await expect(seritte(page, ad)).toHaveCount(0);
    for (const g of GIZLI) {
      await ac(`/recete-rota/${g.yol}`);
      const bolge = page.getByRole('region', { name: g.sekme });
      await expect(g.parca === null ? bolge : bolge.locator(`[data-parca="${g.parca}"]`)).toBeVisible({ timeout: 15_000 });
    }
    await ac('/recete-rota/ops');
    await expect(page).toHaveURL(/\/istasyonlar\/operasyon-tipleri$/);
    await ac('/recete-rota/kapanis');
    await expect(page).toHaveURL(/\/uretim-emirleri\/kapanis$/);
    expect(ag.hatalar).toEqual([]);
  });

  test.describe('eski adres (541)', () => {
    // Planlama rolü sayfayı görür: kişi menüsünde görünüm geçişi yoktur. Eski çerçeve kalktı (805): eski adres sayfa bulunamadı der.
    test.use({ hesap: 'ornek.planlama' });
    test("Reçete ve Rota'yı gören açar; eski görünüm geçişi yoktur, eski adres yoktur", async ({ page, ag, ac }) => {
      const bolum = page.locator('.tc-rry-icerik[data-bolum="stock"]');
      await ac('/recete-rota/stock');
      await expect(bolum.locator('[data-parca="R3"]')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('Bu ekran hazırlanıyor')).toHaveCount(0);
      await page.getByRole('button', { name: 'Hesap' }).click();
      await expect(page.getByRole('menuitem').first()).toBeVisible();
      await expect(page.getByRole('menuitem', { name: /görünüm$/ })).toHaveCount(0);
      await page.keyboard.press('Escape');
      expect(ag.hatalar).toEqual([]);
      await ac('/recete-rota/eski/stock');
      await expect(page.getByRole('heading', { name: 'Sayfa bulunamadı' })).toBeVisible();
      await expect(page.locator('main iframe')).toHaveCount(0);
    });
  });
});

test.describe('R1 Ürün ve rotalar', () => {
  // 3295: içerik tek dikey kaydırmayla kayar. Kabuğun yan menüsü ve sabit çekmeceler ayrı katmandır, sayılmaz; yan sütundaki
  // palet ve panel listesi kendi içinde kayabilir.
  test('her görünümde içerik tek dikey kaydırmayla kayar', async ({ page, ac }) => {
    const kayanlar = () => [...document.querySelectorAll<HTMLElement>('*')].filter((el) => {
      const s = getComputedStyle(el);
      if (s.position === 'fixed' || el.closest('.tc-kabuk-menu, .tc-rr1-adimpanel, .tc-rr1-insp')) return false;
      return (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1;
    }).map((el) => el.className);
    await ac('/recete-rota/schema');
    const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
    await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 15_000 });
    for (const gorunum of ['Yatay hat', 'Akış şeması', 'Akış tablosu']) {
      const dugme = sema.getByRole('button', { name: new RegExp(gorunum) });
      if (await dugme.count() === 0) continue;
      await dugme.first().click();
      await expect(dugme.first()).toHaveAttribute('aria-pressed', 'true');
      expect((await page.evaluate(kayanlar)).length, gorunum).toBeLessThanOrEqual(1);
    }
  });

  // Açılışta yazma yok: bölümleri gezmek rota modülüne ve operasyon kataloğuna istek yollamaz.
  const yazma = (u: string, yontem: string) => yontem === 'POST' && /\/api\/(rota\/(urunler|revizyonlar)|operasyon-tipleri)/.test(u);
  // Genişlikler (360, 768, 1280) yapılandırmanın projeleridir.
  test('şema, düzenleme paneli, ürün listesi ve operasyonlar açılır; yatay taşma yok', async ({ page, ag, ac }) => {
    const yazmalar: string[] = [];
    page.on('request', (r) => { if (yazma(r.url(), r.method())) yazmalar.push(r.url()); });
    await ac('/recete-rota/schema');
    const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
    await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 15_000 });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    const kutu = sema.locator('.tc-rr1-opbox').first();
    // Eski düzen (805 1 a): özet çubuğu araç çubuğunda; rota varsa yakınlaştırma araçları şemanın içinde görünür.
    if (await kutu.count() > 0) {
      await expect(sema.getByRole('group', { name: 'Rota özeti' })).toBeVisible();
      await expect(sema.getByRole('button', { name: 'Yakınlaştır' })).toBeVisible();
    }
    if (await kutu.count() > 0) {
      // 2558 b/10: tek tık yalnız seçer; panel çekmecedir, üst çubuktaki düğmeyle açılır ve Esc ile kapanır.
      await kutu.click();
      await sema.getByRole('button', { name: 'Düzenleme paneli', exact: true }).click();
      await expect(sema.getByRole('complementary', { name: 'Düzenleme paneli' })).toBeVisible();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await page.keyboard.press('Escape');
      await expect(sema.getByRole('complementary', { name: 'Düzenleme paneli' })).toBeHidden();
    }
    // 2558 b/4: ürün listesi ⋯ menüsündedir.
    await sema.getByRole('button', { name: 'Diğer rota işlemleri' }).click();
    await page.getByRole('menuitem', { name: 'Ürün listesi' }).click();
    await expect(sema.getByRole('table', { name: 'Ürünler ve rotaları' }).or(sema.getByText('Henüz ürün yok', { exact: false }))).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('R3 Üretim emirleri ve Stok', () => {
  // Veri tabanı boş da olabilir: test bölgeye ve parçanın işaretine bakar, varsa ilk emri açar. GET dışı istek ag.hatalar'a düşer.
  test('iki bölüm açılır, emir ayrıntısı açılır; yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/recete-rota');
    const emirler = page.getByRole('region', { name: 'Üretim emirleri' });
    await expect(emirler.locator('[data-parca="R3"]')).toBeVisible({ timeout: 15_000 });
    // Süzgeç (1101 a): durum tek satırlık bölümlü çubuk, tür açılır liste; emir no hiçbir genişlikte kırılmaz.
    // Sayılar veri tabanındaki emirlere bağlıdır (tam koşudan sonra büyür, 3850): ölçüm en kötü sayıyla (dört hane) yapılır.
    const cubuk = emirler.getByRole('group', { name: 'Durum' });
    await expect(cubuk.locator('button')).toHaveCount(4);
    const olcum = await cubuk.evaluate((g) => {
      for (const s of g.querySelectorAll('small')) s.textContent = '9999';
      const tepeler = [...g.querySelectorAll('button')].map((d) => Math.round(d.getBoundingClientRect().top));
      const kesik = [...g.querySelectorAll('button')].filter((d) => d.scrollWidth > d.clientWidth + 1).length;
      return { satir: new Set(tepeler).size, kesik, tasma: g.scrollWidth - g.clientWidth };
    });
    expect(olcum).toEqual({ satir: 1, kesik: 0, tasma: 0 });
    await expect(emirler.getByRole('combobox', { name: 'Tür' })).toBeVisible();
    const satirSayilari = await emirler.locator('.tc-rr3-emirno').evaluateAll((l) => l.map((b) => {
      const r = document.createRange(); r.selectNodeContents(b); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
    }));
    expect(satirSayilari.filter((n) => n > 1)).toEqual([]);
    const ilk = emirler.locator('.tc-rr3-emir').first();
    if (await ilk.count()) {
      // Liste ve yan panel (1100 B): dar ekranda ayrıntı listenin yerine geçer, "Emirler" ile dönülür.
      await ilk.click();
      const no = (await ilk.locator('.tc-rr3-emirno').textContent()) ?? '';
      const panel = emirler.getByRole('region', { name: `${no} ayrıntısı` });
      await expect(panel).toBeVisible();
      // Dar ya da geniş, kabın genişliğine bağlıdır (kap sorgusu); geri düğmesi yalnız darda görünür.
      const geri = panel.getByRole('button', { name: 'Emirler', exact: true });
      if (await geri.isVisible()) {
        await expect(ilk).toBeHidden();
        await geri.click();
        await expect(ilk).toBeVisible();
      } else {
        await expect(ilk).toHaveAttribute('aria-pressed', 'true');
      }
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await ac('/recete-rota/stock');
    const stok = page.getByRole('region', { name: 'Stok' });
    await expect(stok.locator('[data-parca="R3"]')).toBeVisible({ timeout: 15_000 });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('R2 kaynaklar', () => {
  // Açılış yazmaz: rota yazabilen yöneticide yalnız kart taslaklarının açılışı gider (iskeletin işi).
  const yazmalar = (y: readonly string[]) => y.filter((x) => x !== 'POST /api/rota/karttan-taslaklar');

  test('Süreler, Malzemeler ve Kaynaklar açılır; Kaynaklar alt sekmeleri gezilir; yatay taşma ve yazma yok', async ({ page, ag, ac }) => {
    await ac('/recete-rota/sureler');
    const sureler = page.getByRole('region', { name: 'Süreler' });
    await expect(sureler.locator('[data-parca="R2"]')).toBeVisible({ timeout: 15_000 });
    await expect(sureler.getByRole('searchbox', { name: 'Ürün ara' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

    await ac('/recete-rota/items');
    const malzemeler = page.getByRole('region', { name: 'Malzemeler' });
    await expect(malzemeler.getByRole('searchbox', { name: 'Malzeme ara' })).toBeVisible({ timeout: 15_000 });
    await expect(malzemeler.getByRole('group', { name: 'Tür' })).toBeVisible();
    await expect(malzemeler.getByRole('region', { name: 'Statüler' })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

    await ac('/recete-rota/res');
    const kaynaklar = page.getByRole('region', { name: 'Kaynaklar' });
    const alt = kaynaklar.getByRole('tablist', { name: 'Kaynak türü' });
    await expect(alt.getByRole('tab')).toHaveCount(7, { timeout: 15_000 });
    for (const ad of ['Genel bakış', 'Vardiyalar', 'İş merkezleri ve istasyonlar', /^Makineler/, /^Personel/, 'İkincil kaynaklar', 'Fason ve aparat']) {
      await alt.getByRole('tab', { name: ad }).click();
      await expect(alt.getByRole('tab', { name: ad, selected: true })).toBeVisible();
      await expect(kaynaklar.locator('.tc-rr2-govde')).toBeVisible();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    }
    expect(yazmalar(ag.yazmalar)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  // 1927 a: kaynaklar burada yalnız okunur; ekleme penceresi yoktur, düzenleme sahibinin sayfasını açar.
  test('Kaynaklar salt okunur: ekleme düğmesi yok; "İstasyonlar\'da düzenle" İstasyonlar\'ı, vardiya düzenleme Vardiya sayfasını açar', async ({ page, ag, ac }) => {
    await ac('/recete-rota/res');
    const kaynaklar = page.getByRole('region', { name: 'Kaynaklar' });
    const alt = kaynaklar.getByRole('tablist', { name: 'Kaynak türü' });
    await alt.getByRole('tab', { name: 'İş merkezleri ve istasyonlar' }).click({ timeout: 15_000 });
    await expect(kaynaklar.getByRole('button', { name: "İstasyonlar'da düzenle" }).first()).toBeVisible();
    await expect(kaynaklar.getByRole('button', { name: 'İş merkezi', exact: true })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await kaynaklar.getByRole('button', { name: "İstasyonlar'da düzenle" }).first().click();
    await expect(page).toHaveURL(/\/istasyonlar\/is-merkezleri$/);
    await ac('/recete-rota/res');
    await alt.getByRole('tab', { name: 'Vardiyalar' }).click({ timeout: 15_000 });
    await kaynaklar.getByRole('button', { name: 'Bu düzeni diğerlerine kopyala' }).first().click();
    await expect(page).toHaveURL(/\/vardiya$/);
    expect(yazmalar(ag.yazmalar)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  // 3199: İkincil kaynaklar istasyon okumasıyla görünür, aparat yazma işlemi olmayan ekleme ve düzenleme görmez.
  test.describe('İkincil kaynaklar yetkisi', () => {
    test.describe('istasyon okuyan, aparat yazmayan', () => {
      test.use({ hesap: 'ornek.planlama' });
      test('liste görünür; "Kaynak ekle" ve düzenleme yok; yazma yok', async ({ page, ag, ac }) => {
        await ac('/recete-rota/res');
        const kaynaklar = page.getByRole('region', { name: 'Kaynaklar' });
        await kaynaklar.getByRole('tablist', { name: 'Kaynak türü' }).getByRole('tab', { name: 'İkincil kaynaklar' }).click({ timeout: 15_000 });
        await expect(kaynaklar.getByRole('table', { name: 'İkincil kaynaklar' })
          .or(kaynaklar.getByText(/Henüz ikincil kaynak yok/))).toBeVisible({ timeout: 15_000 });
        await expect(kaynaklar.getByRole('button', { name: 'Kaynak ekle' })).toHaveCount(0);
        await expect(kaynaklar.getByRole('button', { name: /düzenle$/ })).toHaveCount(0);
        expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
        expect(yazmalar(ag.yazmalar)).toEqual([]);
        expect(ag.hatalar).toEqual([]);
      });
    });
    test.describe('istasyon okumayan', () => {
      test.use({ hesap: 'ornek.kalite' });
      test('liste istenmez, yetki notu görünür', async ({ page, ag, ac }) => {
        await ac('/recete-rota/res');
        const kaynaklar = page.getByRole('region', { name: 'Kaynaklar' });
        await kaynaklar.getByRole('tablist', { name: 'Kaynak türü' }).getByRole('tab', { name: 'İkincil kaynaklar' }).click({ timeout: 15_000 });
        await expect(kaynaklar.getByText(/İstasyonlar okuma yetkisi gerekir/)).toBeVisible();
        await expect(kaynaklar.getByRole('button', { name: 'Kaynak ekle' })).toHaveCount(0);
        expect(yazmalar(ag.yazmalar)).toEqual([]);
      });
    });
  });
});

// 2584 a: statü tanımları Ayarlar'dadır; "Statü" önce adı sorar, ad yazılmadan Ekle pasiftir. Pencere vazgeçilerek kapanır: yazma gitmez.
test.describe('R2 ayarlar', () => {
  test('Ayarlar statüleri gösterir; Malzemeler\'de statü yoktur; Yeni statü önce ad sorar; yatay taşma yok', async ({ page, ag, ac }) => {
    await ac('/recete-rota/items');
    const malzeme = page.getByRole('region', { name: 'Malzemeler' });
    await expect(malzeme.locator('[data-parca="R2"]')).toBeVisible({ timeout: 15_000 });
    await expect(malzeme.getByRole('region', { name: 'Statüler' })).toHaveCount(0);
    await ac('/recete-rota/ayarlar');
    const ayar = page.getByRole('region', { name: 'Ayarlar' });
    await expect(ayar.getByRole('region', { name: 'Statüler' })).toBeVisible({ timeout: 15_000 });
    await ayar.getByRole('button', { name: /^Yeni statü$/ }).click();
    const pencere = page.getByRole('dialog', { name: 'Yeni statü' });
    await expect(pencere.getByRole('button', { name: /Ekle/ })).toBeDisabled();
    await pencere.getByRole('textbox', { name: /Statü adı/ }).fill('Deneme statüsü');
    await expect(pencere.getByRole('button', { name: /Ekle/ })).toBeEnabled();
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(pencere).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});

// 3273 a (D): boş rotada hazır şablon seçici ve Rota şablonları sayfası. Yazan rol (planlama) seçiciyi ve düzenlemeyi görür;
// rota yazamayan rol (müdür) sayfayı salt okur, boş rotada seçici görmez. Pencere vazgeçilerek kapanır: yazma gitmez.
const bosRotaAc = async (page: Page): Promise<boolean> => {
  const sec = page.getByRole('combobox', { name: 'Şemadaki ürün' });
  await sec.waitFor({ timeout: 15_000 });
  for (const v of await sec.locator('option').evaluateAll((l) => l.map((o) => (o as HTMLOptionElement).value))) {
    await sec.selectOption(v);
    if (await page.getByRole('region', { name: 'Rotaya başla' }).isVisible().catch(() => false)) return true;
    if (await page.getByText('Rota yok.', { exact: true }).first().isVisible().catch(() => false)) return true;
  }
  return false;
};
test.describe('3273 rota şablonları', () => {
  test.describe('rota yazan (planlama)', () => {
    test.use({ hesap: 'ornek.planlama' });
    test('boş rotada şablon kartları ve Bütün şablonlar; şablon sayfası düzenlenebilir; yatay taşma yok, yazma yok', async ({ page, ag, ac }) => {
      await ac('/recete-rota/schema');
      expect(await bosRotaAc(page)).toBe(true);
      const secici = page.getByRole('region', { name: 'Rotaya başla' });
      await expect(secici.getByRole('button', { name: 'Boş başla' })).toBeVisible();
      await expect(secici.getByRole('button', { name: 'Başla' }).first()).toBeVisible({ timeout: 15_000 });
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await secici.getByRole('button', { name: /^Bütün şablonlar/ }).click();
      const pencere = page.getByRole('dialog', { name: 'Bütün şablonlar' });
      await expect(pencere.getByRole('radiogroup', { name: 'Şablonlar' })).toBeVisible();
      await pencere.getByRole('button', { name: 'Vazgeç' }).click();
      await ac('/recete-rota/rota-sablonlari');
      const liste = page.getByRole('list', { name: 'Rota şablonları' });
      await liste.locator('.tc-rs-oge').getByRole('button', { name: /^Düzenle/ }).first().click({ timeout: 15_000 });
      const panel = page.getByRole('region', { name: /şablonunu düzenle$/ });
      await expect(panel.getByRole('group', { name: 'Operasyon ekle' })).toBeVisible();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await panel.getByRole('button', { name: 'Paneli kapat' }).click();
      expect(ag.yazmalar.filter((x) => x !== 'POST /api/rota/karttan-taslaklar')).toEqual([]);
      expect(ag.hatalar).toEqual([]);
    });
  });
  test.describe('rota yazamayan (müdür)', () => {
    test.use({ hesap: 'ornek.mudur' });
    test('şablon sayfası salt okunur; boş rotada seçici yok', async ({ page, ag, ac }) => {
      await ac('/recete-rota/rota-sablonlari');
      const liste = page.getByRole('list', { name: 'Rota şablonları' });
      // Ornek veride tek sablon (Standart rota) olabilir: ilk sablon karti aranir.
      await expect(liste.locator('.tc-rs-oge').first()).toBeVisible({ timeout: 15_000 });
      await expect(liste.getByRole('button')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Yeni şablon' })).toHaveCount(0);
      await expect(page.getByText(/liste salt okunur/)).toBeVisible();
      await ac('/recete-rota/schema');
      if (await bosRotaAc(page)) await expect(page.getByRole('region', { name: 'Rotaya başla' })).toHaveCount(0);
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      expect(ag.yazmalar.filter((x) => x !== 'POST /api/rota/karttan-taslaklar')).toEqual([]);
      expect(ag.hatalar).toEqual([]);
    });
  });
});
