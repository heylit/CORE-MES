import type { Page } from '@playwright/test';
import { HESAPLAR, type Hesap } from './hesaplar.ts';
import { ADRES, expect, panelKapali, test, yazi130 } from './ortak.ts';

// Üretim Hazırlık TS ekranı (Soru 271 c). Ölçüt bugünkü çerçevedir: her sayfanın testi parçasıyla gelir ve eski ekranda bugün
// çalışan davranışı yeni yolda sınar. İskelet yalnız kabuğu sınar; bölümlerin içine bakmaz.
test.use({ hesap: 'ornek.yonetici' });

// Tek maddelik şerit genişte durur; telefonda çizilmez, sayfa kendi başlığını taşır (618c). Kendi şeridini kabuğun üst çubuğuna
// koyan sayfada (2052-1 a; terminal 900 px ve üstünde geniş düzendedir) şerit çizilmez, sayfanın şeridi üst çubuktadır.
async function tekSerit(page: Page, ad: string, ustCubukta: { genislik: number; serit: string } | null = null): Promise<void> {
  const menu = page.locator(`nav[aria-label="${ad} menüsü"]`);
  const en = page.viewportSize()?.width ?? 0;
  if (ustCubukta !== null && en >= ustCubukta.genislik) {
    await expect(page.locator(`.tc-kabuk-ust ${ustCubukta.serit}`)).toBeVisible();
    await expect(menu).toBeHidden();
  } else if (en < 768) await expect(menu).toBeHidden();
  else await expect(menu).toBeVisible();
}

test.describe('A0 iskelet', () => {
  test('kök adres Hazırlık\'ı açar (4487); kabuğun şeridi dört madde, sayfa değişir; çerçeve yok, başka kökene istek yok, sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    const disari: string[] = [];
    page.on('request', (r) => { if (!r.url().startsWith(ADRES) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) disari.push(r.url()); });
    await ac('/arkon');
    await expect(page).toHaveURL(/\/arkon\/hazirlik$/);
    // Sayfalar kabuğun ikinci menü şeridindedir, ekran kendi menü sekmesini çizmez (553 1 a); eski sayfalar Hazırlık, Üretim ve
    // Raporlar'ın sekmesidir (4487). Üretim Terminali ve Kuyruk eskisi gibi ayrı sayfa (497/5 a): şeritte yok. Her sayfada eski üst bant (497/4 a).
    const serit = page.getByRole('navigation', { name: 'Üretim menüsü' });
    await expect(page.getByRole('tablist', { name: 'Üretim', exact: true })).toHaveCount(0);
    await expect(serit.getByRole('link')).toHaveText([/^Hazırlık/, /^Üretim/, /^Raporlar/, /^Ayarlar/]);
    await expect(serit.getByRole('link', { name: /^Hazırlık/ })).toHaveAttribute('aria-current', 'page');
    await serit.getByRole('link', { name: /^Üretim/ }).click();
    await expect(page).toHaveURL(/\/arkon\/uretim$/);
    await expect(serit.getByRole('link', { name: 'Operatör' })).toHaveCount(0);
    await expect(serit.getByRole('link', { name: 'Kuyruk', exact: true })).toHaveCount(0);
    // Üretim'de bağlantı, saat ve tema sekmelerin yanında bir kez (4487 D4); sekmelerin kendi bandı yok.
    await expect(page.getByRole('region', { name: 'Üretim tablosu' })).toBeVisible();
    await expect(page.locator('.tc-ay-bant')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Tema değiştir' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Üretim', exact: true }).getByRole('tab', { name: 'Tablo' })).toHaveAttribute('aria-selected', 'true');
    await serit.getByRole('link', { name: /^Hazırlık/ }).click();
    const hazirlik = page.getByRole('region', { name: 'Hazırlık' });
    await expect(page).toHaveURL(/\/arkon\/hazirlik$/);
    await expect(hazirlik.locator('[data-bolum="isler"]')).toBeVisible();
    // 4713: Kalite onayı kalktı; tek bölümlü Hazırlık'ta sekme şeridi yok.
    await expect(hazirlik.locator('.tc-uh-merkez-sekmeler')).toHaveCount(0);
    await expect(page.getByText('Kalite onayı')).toHaveCount(0);
    await expect(page.locator('iframe')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(disari).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('A2 Hazırlık', () => {
  const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  // Örnek veride iş paketi yoktur: boş liste ve yöneticinin "Yeni paket" yolu sınanır.
  test('Hazırlık: liste açılır, açılışta yazma yok, süzgeç açıkken sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    await ac('/arkon/hazirlik');
    const liste = page.getByRole('complementary', { name: 'İş paketleri' });
    await expect(liste.getByRole('textbox', { name: 'İş paketlerinde ara' })).toBeVisible();
    await expect(liste.getByLabel('Yeni paket')).toBeVisible();
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    await liste.getByRole('button', { name: 'Süzgeç ve gruplama' }).click();
    await expect(liste.getByRole('group', { name: 'Süzgeç' })).toBeVisible();
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  // Ekran testleri yazmaz: paket tarayıcıda uydurulur (sentetik), sunucuya hiçbir yazma gitmez; her sekme açılıp taşma ölçülür.
  test('Hazırlık: paket düzenleyicisinde her sekme açılır, yazma gitmez, sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    const paket = {
      id: 'ekran-deneme-1', no: 'IE-EKRAN-1', opType: 'cnc', st: {}, partNo: 'EK-1', part: 'Ekran deneme parçası', rev: 'A', op: 'Op 10', machine: '',
      target: 10, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: null,
      plan: [{ id: 1, nom: '20', tol: '0.1', min: 19.9, max: 20.1, tool: 'Kumpas', freq: 'İlk parça' }], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
      status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'Ekran',
    };
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] } }));
    await page.route('**/api/arkon/belgeler/pkgs/*/yaz', (r) => r.fulfill({ json: { sonuc: 'yazildi', surum: 2 } }));
    await ac('/arkon/hazirlik');
    // Liste satırına basınca düzenleyici açılır (dar ekranda listenin yerine).
    await page.getByRole('table', { name: 'Hazırlık listesi' }).getByRole('button', { name: /^Op 10/ }).click();
    // 4487 B: geniş ekranda paket tablonun yanındaki paneldedir, dar ekranda listenin yerinde.
    const duzen = page.getByRole('region', { name: 'İş paketi' });
    await expect(duzen.getByRole('heading', { name: /IE-EKRAN-1/ })).toBeVisible();
    const adimlar = duzen.getByRole('list', { name: 'Hazırlık adımları' });
    for (const sekme of ['Özet', 'Talimat ve adımlar', 'Çizim ve kontrol planı', 'Numune', 'Kurallar', 'Gönderim']) {
      await adimlar.getByRole('button', { name: new RegExp(sekme) }).click();
      await expect(adimlar.getByRole('button', { name: new RegExp(sekme) })).toHaveAttribute('aria-current', 'step');
      expect(await tasma(page), sekme).toBeLessThanOrEqual(0);
      // 4487: sekme şeridindeki gizli etiket şeritten taşarsa sayfa kabuğu (main) yana kayar; belge genişliği bunu göstermez.
      expect(await page.locator('main').evaluate((m) => m.scrollWidth - m.clientWidth), `${sekme} kabuk`).toBeLessThanOrEqual(0);
    }
    expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('A1 Operatör', () => {
  const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const yazmalar = (y: string[]) => y.filter((x) => !x.startsWith('POST /api/arkon/iletiler'));

  test('Operatör: terminal açılır, açılışta yazma yok, sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    await ac('/uretim-terminali');
    await expect(page.getByRole('region', { name: 'Aktif iş emri' }).or(page.getByRole('navigation', { name: 'Terminal görünümleri' })).first()).toBeVisible();
    // 793 b: üst çubuk yalnız istasyon adını gösterir. 3338-6 a: çark yoktur; istasyon ve makine üst çubuktaki kutudan seçilir.
    await expect(page.locator('.tc-ay1-istasyon').or(page.getByTitle(/^İstasyon( · dokununca değişir| ve makine · dokununca seçilir)?$/)).first()).toBeVisible();
    await expect(page.getByRole('region', { name: 'İş ve makine çarkı' })).toHaveCount(0);
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    expect(yazmalar(ag.yazmalar)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  // Ekran testleri yazmaz: paket tarayıcıda uydurulur (sentetik); önizleme hiçbir yazma göndermez, yazma düğmesi göstermez.
  test('Önizleme: paket kimliğiyle açılır, yazma düğmesi yok, görünümler açılır, yazma gitmez, sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    const paket = {
      id: 'ekran-deneme-1', no: 'IE-EKRAN-1', opType: 'cnc', st: {}, partNo: 'EK-1', part: 'Ekran deneme parçası', rev: 'A', op: 'Op 10', machine: '',
      target: 10, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: null,
      plan: [{ id: 1, nom: '20', tol: '0.1', min: 19.9, max: 20.1, tool: 'Kumpas', freq: 'İlk parça' }], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
      status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
    };
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: paket.id, surum: 1, govde: paket }] } }));
    await ac(`/arkon/onizle/${paket.id}`);
    await expect(page.getByText('IE-EKRAN-1').first()).toBeVisible();
    await expect(page.getByRole('group', { name: 'İş durumu' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Çağrı' })).toHaveCount(0);
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    const alt = page.getByRole('navigation', { name: 'Terminal görünümleri' });
    if (await alt.isVisible()) {
      for (const b of await alt.getByRole('button').all()) {
        await b.click();
        await expect(b).toHaveAttribute('aria-current', 'page');
        expect(await tasma(page), await b.innerText()).toBeLessThanOrEqual(0);
      }
    } else {
      const sekmeler = page.getByRole('tablist', { name: 'İş ayrıntısı' });
      for (const s of await sekmeler.getByRole('tab').all()) {
        await s.click();
        await expect(s).toHaveAttribute('aria-selected', 'true');
        expect(await tasma(page), await s.innerText()).toBeLessThanOrEqual(0);
      }
    }
    expect(yazmalar(ag.yazmalar)).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  // 888 ve 3338-6 a (4637 F: sıra şeridi kalktı, işler İşler penceresinde): tek işte de ekrandaki iş belli, kısa pencerede (900 px) iş satırı,
  // Şimdi şeridi ve sayaç üst üste binmez; İşler penceresinde satıra dokunmak yalnız seçer. Paketler tarayıcıda uydurulur (sentetik); hiçbir yazma gitmez.
  test.describe('888 sıradaki işler', () => {
    test.use({ hesap: 'ornek.operator1' });
    const paket = (i: number) => ({
      id: `ekran-cark-${String(i)}`, no: `IE-CARK-${String(i)}`, opType: 'cnc', st: {}, partNo: `EK-${String(i)}`, part: `Çark deneme ${String(i)}`, rev: 'A', op: 'Op 10',
      machine: 'ORN-TORNA-1', target: 25, cycle: 30, due: '2026-10-28', priority: 'urgent', material: '', note: '', files: [], primary: null,
      // Ölçü planı numune şeridini getirir; binme o şeritte görünüyordu (4152: numune planı bildirimlerdedir).
      plan: [{ id: 1, nom: '20', tol: '0.1', min: 19.9, max: 20.1, tool: 'Kumpas', freq: 'Her 100 parça' }], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
      status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
    });
    const ac900 = async (page: Page, ac: (yol: string) => Promise<void>, n: number, boy = { width: page.viewportSize()?.width ?? 1280, height: 900 }) => {
      await page.setViewportSize(boy);
      await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: Array.from({ length: n }, (_, i) => ({ kimlik: paket(i).id, surum: 1, govde: paket(i) })) } }));
      await ac('/uretim-terminali');
      await expect(page.locator('.tc-ay1-istasyon, .tc-ay1-yer').first()).toBeVisible();
      await expect(page.getByRole('region', { name: 'İş ve makine çarkı' })).toHaveCount(0);
      return page.getByRole('region', { name: 'Sıradaki işler' });
    };
    const darMi = (page: Page) => page.evaluate(() => !!document.querySelector('.tc-ay1-dar'));

    // Görünen bölümler birbirinin üstüne çıkmaz: şerit, iş kimliği, Şimdi şeridi ve sayaç.
    const altAlta = async (page: Page) => {
      const kutular = await page.evaluate(() => ['.tc-ay1-sira', '.tc-ik', '.tc-ay1-simdi', ':is(.tc-ay1-sayac, .tc-ay1-f-sol > .tc-sp-alan)', '.tc-ay1-f-sag']
        .map((s) => document.querySelector(s)?.getBoundingClientRect())
        .filter((b): b is DOMRect => !!b && b.height > 0)
        .map((b) => [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] as const));
      // 4152: genişte görevsiz Şimdi yuvası boştur (numune planı üstte); en az şerit ya da iş kartı ve sayaç ölçülür.
      expect(kutular.length, JSON.stringify(kutular)).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < kutular.length; i++) {
        for (let j = i + 1; j < kutular.length; j++) {
          const [a, b] = [kutular[i]!, kutular[j]!];
          const biniyor = a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
          expect(biniyor, JSON.stringify(kutular)).toBe(false);
        }
      }
    };

    // Kullanıcının bildirdiği geniş pencereler: binme 900 px'ten yüksek pencerede de oluyordu (1600x1000'de 14 px).
    for (const boy of [{ width: 1440, height: 960 }, { width: 1600, height: 1000 }]) {
      test(`${String(boy.width)}x${String(boy.height)} pencerede şerit, iş kartı, Şimdi şeridi ve sayaç üst üste binmez`, async ({ page, ag, ac }, bilgi) => {
        test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
        const serit = await ac900(page, ac, 3, boy);
        // 4637 F: genişte sıra şeridi yok; iş kartı, Şimdi şeridi ve sayaç ölçülür.
        await expect(serit).toHaveCount(0);
        await altAlta(page);
        expect(await tasma(page)).toBeLessThanOrEqual(0);
        expect(yazmalar(ag.yazmalar)).toEqual([]);
        expect(ag.hatalar).toEqual([]);
      });
    }

    test('tek işte şerit tek kart ve ekrandaki iştir; 900 px yükseklikte bölümler üst üste binmez', async ({ page, ag, ac }) => {
      const serit = await ac900(page, ac, 1);
      // 4294 (sürüm 3 a; 3583 yerine): telefonda sıra şeridi yok (işler İşler sekmesinde); kalan bölümler üst üste binmez.
      if (await darMi(page)) {
        await expect(page.locator('.tc-ik')).toBeVisible();
        await expect(serit).toHaveCount(0);
        await altAlta(page);
        expect(await tasma(page)).toBeLessThanOrEqual(0);
        expect(yazmalar(ag.yazmalar)).toEqual([]);
        expect(ag.hatalar).toEqual([]);
        return;
      }
      // 4637 F: genişte sıra şeridi yok; iş kartında "Sıradaki işler 1" işareti, İşler penceresinde tek satır ve ekrandaki iş.
      await expect(serit).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Sıradaki işler/ }).locator('em')).toHaveText('1');
      await altAlta(page);
      expect(await tasma(page)).toBeLessThanOrEqual(0);
      expect(yazmalar(ag.yazmalar)).toEqual([]);
      expect(ag.hatalar).toEqual([]);
    });

    // 4637 F: şeritten önizleme yok; İşler penceresinde satıra dokunmak yalnız seçer, ekrandaki iş "Bu işe geç" ile değişir.
    test('İşler penceresinde başka işi seçmek ekrandaki işi değiştirmez; "Bu işe geç" değiştirir', async ({ page, ag, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'telefonda İşler sekmesi uretim-terminali-telefon.spec.ts\'de');
      await panelKapali(page);
      await ac900(page, ac, 4);
      await page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Sıradaki/ }).click();
      const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı · / });
      const ekranda = pencere.locator('tr', { hasText: 'Ekranda' });
      await expect(ekranda).toHaveCount(1);
      const ekrandakiNo = (await ekranda.locator('.tc-ay1-ia-no b').textContent()) ?? '';
      const baska = pencere.locator('tr', { hasText: 'IE-CARK-' }).filter({ hasNotText: 'Ekranda' }).first();
      await baska.click();
      await expect(pencere.locator('tr', { hasText: ekrandakiNo })).toContainText('Ekranda');
      expect(await tasma(page)).toBeLessThanOrEqual(0);
      expect(yazmalar(ag.yazmalar)).toEqual([]);
      await pencere.getByRole('button', { name: 'Bu işe geç' }).click();
      await expect(pencere).toBeHidden();
      await expect(page.getByRole('region', { name: 'Aktif iş emri' })).not.toContainText(ekrandakiNo);
      expect(ag.hatalar).toEqual([]);
    });

    // Arayüz 3392: üst çubukta istasyon ve makine kodu kesilmez (ORN-TORNA-1 ile ORN-TORNA-2 ayrılmalı); yer gerekirse yalnız ad kısalır.
    test('üst çubukta istasyon ve makine kodu tam görünür', async ({ page, ag, ac }) => {
      await ac900(page, ac, 1);
      const kodlar = await page.locator('.tc-ay1-yer .tc-ay1-yer-kod').evaluateAll((l) => l.map((k) => {
        const kutu = k.closest('.tc-ay1-yer')!.getBoundingClientRect(); const r = k.getBoundingClientRect();
        return { kod: k.textContent, tasma: Math.max(k.scrollWidth - k.clientWidth, Math.ceil(r.right - kutu.right)) };
      }));
      // Dar düzende yer kutusu üst çubukta değil, iş satırındadır; orada kod kutusu yoktur.
      if (!(await darMi(page))) expect(kodlar.length, JSON.stringify(kodlar)).toBeGreaterThan(0);
      for (const k of kodlar) expect(k.tasma, JSON.stringify(kodlar)).toBeLessThanOrEqual(0);
      expect(ag.hatalar).toEqual([]);
    });

    // 3392 a madde 2: istasyon yönetimi olmayan operatör istasyon değiştirmez ve cihazı yere bağlamaz; bağlama penceresi ona hiç açılmaz.
    test('operatör istasyon değiştirmez: "Bu istasyona geç" ve "Bu cihazı yere bağla" yok', async ({ page, ag, ac }) => {
      await ac900(page, ac, 1);
      const kutu = page.getByTitle('İstasyon ve makine · dokununca seçilir').or(page.getByTitle('Makine · dokununca seçilir')).first();
      if (await kutu.count()) await kutu.click();
      await expect(page.getByRole('dialog', { name: 'Bu cihazı yere bağla' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Bu istasyona geç' })).toHaveCount(0);
      expect(yazmalar(ag.yazmalar)).toEqual([]);
      expect(ag.hatalar).toEqual([]);
    });

    // 3392 a madde 1: istasyon yönetimi olan kişi cihazı iki adımda bağlar; genişte iki sütun yan yana ve birbirine binmez, "Bağla"
    // makine seçilene kadar pasiftir, pencere yana taşmaz. Bağlanmadan kapatılır: yazma gitmez.
    test.describe('cihazı yere bağlama', () => {
      test.use({ hesap: 'ornek.yonetici' });
      test('iki sütun yan yana, Bağla makine seçilene kadar pasif; dar ekranda adım adım', async ({ page, ag, ac }) => {
        await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
        await ac900(page, ac, 1);
        await page.locator('button.tc-ay1-istasyon, button.tc-ay1-yer').first().click();
        const pencere = page.getByRole('dialog', { name: 'Bu cihazı yere bağla' });
        await expect(pencere).toBeVisible();
        const istasyon = pencere.getByRole('radiogroup', { name: 'İstasyon' });
        await istasyon.getByRole('radio').first().click();
        const bagla = pencere.getByRole('button', { name: 'Bağla' });
        if (await pencere.getByRole('list', { name: 'Adımlar' }).count()) {
          // Dar ekran: makineli istasyonda İleri, makinesizde doğrudan Bağla.
          await expect(bagla.or(pencere.getByRole('button', { name: 'İleri' })).first()).toBeEnabled();
        } else {
          const sutunlar = await pencere.locator('.tc-ay1-yer-sutun').evaluateAll((ss) => ss.map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
          const m = JSON.stringify(sutunlar);
          expect(sutunlar.length, m).toBe(2);
          const [a, c] = [sutunlar[0]!, sutunlar[1]!];
          expect(a[0]! < c[2]! && c[0]! < a[2]! && a[1]! < c[3]! && c[1]! < a[3]!, m).toBe(false);
          const makine = pencere.getByRole('radiogroup', { name: 'Makine' });
          if (await makine.count()) {
            await expect(bagla).toBeDisabled();
            await makine.getByRole('radio').first().click();
          }
          await expect(bagla).toBeEnabled();
        }
        expect(await pencere.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
        await pencere.getByRole('button', { name: 'Vazgeç' }).click();
        await expect(pencere).toHaveCount(0);
        expect(yazmalar(ag.yazmalar)).toEqual([]);
        expect(ag.hatalar).toEqual([]);
      });
    });

    // 4637 F2 (kart a 20.12): düzeltme yetkisi olan kişide sağdaki tuş sütununda beş tuş durur: üstte en büyük İyi +1, altında Hurda +1;
    // ayrı "Düzelt" grubunda tek kısa sırada İyi −1, Hurda −1 ve Toplu giriş (+1'lerden uzak). Tuş sütunu sayı alanına binmez, kaymaz.
    test.describe('düzeltme tuşlarıyla', () => {
      test.use({ hesap: 'ornek.yonetici' });
      for (const boy of [{ width: 1280, height: 900 }, { width: 1600, height: 1000 }, { width: 1920, height: 1080 }]) {
        test(`${String(boy.width)}x${String(boy.height)}: sayım tuşları tuş sütunundadır, Düzelt grubu ayrı ve kısadır`, async ({ page, ag, ac }, bilgi) => {
          test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
          await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
          await ac900(page, ac, 2, boy);
          const sag = page.locator('.tc-ay1-f-sag');
          await expect(sag.locator('.tc-ay1-tus')).toHaveCount(5);
          await expect(page.locator('.tc-ay1-f-sol .tc-ay1-tus')).toHaveCount(0);
          const sira = await sag.locator('.tc-ay1-tus').evaluateAll((ts) => ts.map((t) => {
            const b = t.getBoundingClientRect();
            return { ad: t.textContent, ust: Math.round(b.top), boy: Math.round(b.height) };
          }));
          const s = JSON.stringify(sira);
          expect(sira.map((t) => t.ad), s).toEqual(['İyi +1', 'Hurda +1', 'İyi −1', 'Hurda −1', 'Toplu giriş']);
          // İyi +1 en büyük ve üstte; Hurda +1 altında; düzeltme tuşları tek sırada, ikisinden de kısa.
          expect(sira[1]!.ust, s).toBeGreaterThan(sira[0]!.ust);
          expect(sira[0]!.boy, s).toBeGreaterThan(sira[1]!.boy);
          expect(sira[2]!.ust, s).toBe(sira[3]!.ust);
          expect(sira[4]!.ust, s).toBe(sira[2]!.ust);
          expect(sira[2]!.ust, s).toBeGreaterThan(sira[1]!.ust);
          expect(sira[2]!.boy, s).toBeLessThan(sira[1]!.boy);
          await expect(sag.getByRole('group', { name: 'Düzelt' })).toBeVisible();
          const o = await page.evaluate(() => {
            const k = (s: string) => { const b = document.querySelector(s)!.getBoundingClientRect(); return { sol: Math.round(b.left), sag: Math.round(b.right), ust: Math.round(b.top), alt: Math.round(b.bottom), boy: Math.round(b.height) }; };
            // Tuş sütunu kaydırmaz; hiçbir düğmesi sütunun altından taşmaz (alttaki rıhtıma binmez).
            const f = document.querySelector('.tc-ay1-f-sag')!.getBoundingClientRect();
            const tasan = [...document.querySelectorAll('.tc-ay1-f-sag button')].filter((d) => d.getBoundingClientRect().bottom > f.bottom + 1).length;
            return { solAlan: k('.tc-ay1-f-sol'), sagAlan: k('.tc-ay1-f-sag'), duzelt: k('.tc-ay1-f-sag [data-grup="duzelt"]'), grup: k('[role="group"][aria-label="İş durumu"]'), sayi: k('.tc-ay1-f-sol .tc-sp-sayi'), tasan };
          });
          const m = JSON.stringify(o);
          expect(o.sagAlan.sol, m).toBeGreaterThanOrEqual(o.solAlan.sag);
          expect(o.grup.ust, m).toBeGreaterThanOrEqual(o.duzelt.alt);
          expect(o.grup.alt, m).toBeLessThanOrEqual(o.sagAlan.alt);
          expect(o.tasan, m).toBe(0);
          // Sayı paneli okunur boyda kalır (4052 a).
          expect(o.sayi.boy, m).toBeGreaterThanOrEqual(24);
          expect(await tasma(page)).toBeLessThanOrEqual(0);
          expect(yazmalar(ag.yazmalar)).toEqual([]);
          expect(ag.hatalar).toEqual([]);
        });
      }
    });

    // 1070 ve 3353: kabuk menüleri açıkken sol sütun kaymaz; şerit, iş kartı, Şimdi şeridi, sayaç ve durum düğmeleri (Durdur, Bitir) tek
    // ekrandadır. 1063: sütun yine de kayarsa düğmeler sütunun altında görünür kalır, sayaç tuşlarının üstüne binmez.
    for (const hesap of ['ornek.yonetici', 'ornek.operator1'] as const) {
      test.describe(`durum düğmeleri · ${hesap}`, () => {
        test.use({ hesap });
        for (const boy of [{ width: 1280, height: 800 }, { width: 1280, height: 900 }, { width: 1280, height: 1000 }, { width: 1600, height: 1000 }, { width: 1920, height: 1080 }]) {
          test(`${String(boy.width)}x${String(boy.height)}: durum düğmeleri kaydırmadan görünür`, async ({ page, ag, ac }, bilgi) => {
            test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
            await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
            await ac900(page, ac, 2, boy);
            const grup = page.getByRole('group', { name: 'İş durumu' });
            await expect(grup).toBeInViewport({ ratio: 1 });
            const olc = () => page.evaluate(() => {
              const k = (s: string) => { const b = document.querySelector(s)!.getBoundingClientRect(); return { ust: Math.round(b.top), alt: Math.round(b.bottom) }; };
              // 4637 F: durum düğmeleri sağdaki tuş sütununun altındadır; sayım tuşları onların üstünde.
              const t = [...document.querySelectorAll('.tc-ay1-f-sag > .tc-ay1-tuslar')].at(-1)!.getBoundingClientRect();
              return { orta: k('.tc-ay1-f-sag'), grup: k('[role="group"][aria-label="İş durumu"]'), tuslar: { ust: Math.round(t.top), alt: Math.round(t.bottom) } };
            });
            const o = await olc();
            expect(o.grup.alt, JSON.stringify(o)).toBeLessThanOrEqual(o.orta.alt);
            // Tuş sütunu kaymaz: durum düğmeleri sayım tuşlarının altında, sütunun içinde ilk ekrandadır.
            expect(o.grup.ust, JSON.stringify(o)).toBeGreaterThanOrEqual(o.tuslar.alt);
            expect(await tasma(page)).toBeLessThanOrEqual(0);
            expect(yazmalar(ag.yazmalar)).toEqual([]);
            expect(ag.hatalar).toEqual([]);
          });
        }
      });
    }

    // 3353, 4637: geniş düzende üretim alanı (Şimdi şeridi, sayaç, durum düğmeleri) ve sağdaki açılır sekmeler kaymadan sığar;
    // dizüstü tarayıcısı boyundan (657) tam ekrana, iş beklerken, sürerken ve bitince. Her koşu kendi paketini uydurur (durum sunucuda kalır).
    const kayanlar = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.tc-ay1, .tc-ay1 *')]
      .filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1)
      .map((e) => `${String(e.className).split(' ')[0] ?? ''} ${String(e.scrollHeight)}/${String(e.clientHeight)}`));
    const boylar = {
      'ornek.yonetici': [{ width: 1366, height: 657 }, { width: 1280, height: 800 }, { width: 1366, height: 768 }, { width: 1600, height: 900 }, { width: 1920, height: 1080 }],
      'ornek.operator1': [{ width: 1366, height: 657 }, { width: 1280, height: 800 }],
    } as const;
    for (const hesap of ['ornek.yonetici', 'ornek.operator1'] as const) {
      test.describe(`kaydırmasız · ${hesap}`, () => {
        test.use({ hesap });
        for (const boy of boylar[hesap]) {
          test(`${String(boy.width)}x${String(boy.height)}: iki sütun beklerken, sürerken ve bitince kaymaz`, async ({ page, ac }, bilgi) => {
            test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
            const tur = `${hesap}-${String(boy.width)}x${String(boy.height)}-${String(Date.now())}`;
            await page.setViewportSize(boy);
            await panelKapali(page);
            await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
            await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [0, 1, 2].map((i) => {
              const p = { ...paket(i), id: `ekran-3353-${tur}-${String(i)}`, target: 100 };
              return { kimlik: p.id, surum: 1, govde: p };
            }) } }));
            // 3394: CI'da ara sıra "İşi Başlat"tan sonra ana belge /uretim-terminali'ne yeniden yükleniyor; yerelde üretilemedi. Kim
            // yüklüyor görülsün diye ana çerçeve gezinmesi, konsol hata ve uyarısı ve belge isteğinin yönlendireni ile referer'ı
            // toplanır; adım düşerse hata iletisine eklenir. Atlama ya da yeniden deneme yoktur.
            const tani: string[] = [];
            const an = () => new Date().toISOString().slice(11, 23);
            page.on('framenavigated', (f) => { if (f === page.mainFrame()) tani.push(`${an()} gezinme ${f.url()}`); });
            page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') tani.push(`${an()} konsol ${m.type()}: ${m.text().slice(0, 300)}`); });
            page.on('request', (q) => {
              if (!q.isNavigationRequest() || q.frame() !== page.mainFrame()) return;
              tani.push(`${an()} belge isteği ${q.method()} ${q.url()} yönlendiren=${q.redirectedFrom()?.url() ?? '-'} referer=${q.headers()['referer'] ?? '-'}`);
            });
            const adim = async (ad: string, f: () => Promise<unknown>): Promise<void> => {
              try { await f(); } catch (h) {
                throw new Error(`${ad}: ${h instanceof Error ? h.message : String(h)}\n--- tanı (3394) ---\n${tani.join('\n') || '(olay yok)'}`, { cause: h });
              }
            };
            await ac('/uretim-terminali');
            const grup = page.getByRole('group', { name: 'İş durumu' });
            await adim('açılış', async () => {
              await expect(grup).toBeVisible();
              // 4637: teknik resim sağ kenardaki açılır sekmededir; üretim alanı tam genişliktir.
              await expect(page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Resim ve ölçü/ })).toHaveAttribute('aria-expanded', 'false');
              await expect.poll(() => kayanlar(page), 'beklerken').toEqual([]);
            });
            await adim('başlat', async () => {
              await grup.getByRole('button', { name: /İşi Başlat/ }).click();
              await expect(grup.getByRole('button', { name: /Bitir/ })).toBeVisible();
              await expect.poll(() => kayanlar(page), 'sürerken').toEqual([]);
            });
            await adim('bitir', async () => {
              const b = (await grup.getByRole('button', { name: /Bitir/ }).boundingBox())!;
              await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
              await page.mouse.down();
              await page.waitForTimeout(1600);
              await page.mouse.up();
              // 4213-3: hedefe ulaşmadan bitirme varsayılanı Direkt geç; pencere sorulmaz.
              await expect(page.getByText('İş emri tamamlandı')).toBeVisible();
              await page.keyboard.press('Escape');
              await expect(grup.getByRole('button', { name: /Sıradaki İş/ })).toBeVisible();
              await expect.poll(() => kayanlar(page), 'bitince').toEqual([]);
            });
            await expect(grup).toBeInViewport({ ratio: 1 });
            // 4637 F: tuş sütunundaki durum düğmesinde simge üstte, yazı altında ve yatayda ortalı; simge düğmeden taşmaz.
            const orb = await grup.getByRole('button', { name: /Sıradaki İş/ }).evaluate((d) => {
              const r = d.getBoundingClientRect();
              const y = d.querySelector('.tc-orb-yuz')!.getBoundingClientRect();
              const e = d.querySelector('.tc-orb-etiket')!.getBoundingClientRect();
              return { tasan: Math.max(r.top - y.top, y.bottom - r.bottom, e.bottom - r.bottom), ust: y.bottom - e.top, kayma: Math.abs((e.left + e.right) / 2 - (y.left + y.right) / 2) };
            });
            expect(orb.ust, JSON.stringify(orb)).toBeLessThanOrEqual(1);
            expect(orb.tasan, JSON.stringify(orb)).toBeLessThanOrEqual(0);
            expect(orb.kayma, JSON.stringify(orb)).toBeLessThanOrEqual(2);
            expect(await tasma(page)).toBeLessThanOrEqual(0);
            // 4637: teknik resim açılır sekmeden pencerede açılır; araç çubuğu ekranda, resim kutusu taşanı keser.
            await page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Resim ve ölçü/ }).click();
            await expect(page.locator('.tc-ay1-resim .tc-ay5-araclar')).toBeInViewport({ ratio: 1 });
            const kesik = await page.evaluate(() => {
              const k = document.querySelector('.tc-ay1-resim .tc-ay5-resim')!.getBoundingClientRect();
              return [...document.querySelectorAll('.tc-ay1-resim .tc-ay5-arac')].map((e) => e.getBoundingClientRect())
                .filter((r) => r.height > 0 && (r.top < k.top || r.bottom > k.bottom + 0.5)).length;
            });
            expect(kesik).toBe(0);
          });
        }
      });
    }
  });
});

// A3 ve A4: her sayfa üç genişlikte açılır, bölümü görünür, yatay taşmaz, açılışta belge yazmaz (eski ekran açılışta numuneyi "Ölçülüyor"
// yapıyordu; yeni ekran seçilince yapar). Örnek veritabanının içeriğine bağlı değildir.
const GENISLIKLER = [360, 768, 1280] as const;
const belgeYazmalari = (l: readonly string[]) => l.filter((y) => /^POST \/api\/arkon\/belgeler\/.+\/(yaz|sil)$/.test(y));

// 4487: eski sayfalar sekmedir; her sekme kendi adresiyle (?bolum=) açılır.
for (const [parca, sayfalar] of [
  ['A3 Üretim sekmeleri', [['uretim?bolum=tablo', 'Üretim', 'tablo'], ['uretim?bolum=pano', 'Üretim', 'pano'], ['uretim?bolum=kuyruk', 'Üretim', 'kuyruk'], ['uretim?bolum=sapmalar', 'Üretim', 'sapmalar'], ['uretim?bolum=bakim', 'Üretim', 'bakim']]],
  ['A4 Raporlar', [['raporlar', 'Raporlar', 'raporlar'], ['raporlar?bolum=aktarim', 'Raporlar', 'aktarim']]],
] as const) {
  test.describe(parca, () => {
    for (const [anahtar, ad, sekme] of sayfalar) {
      for (const genislik of GENISLIKLER) {
        test(`${ad} › ${sekme} ${String(genislik)} genişlikte açılır, taşmaz, açılışta yazmaz`, async ({ page, ag, ac }) => {
          await page.setViewportSize({ width: genislik, height: 900 });
          await ac(`/arkon/${anahtar}`);
          const bolum = page.getByRole('region', { name: ad, exact: true });
          await expect(bolum.locator(`[data-bolum="${sekme}"]`)).toBeVisible();
          await expect(bolum.getByRole('heading').first()).toBeAttached();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
          expect(belgeYazmalari(ag.yazmalar)).toEqual([]);
          expect(ag.hatalar).toEqual([]);
        });
      }
    }
  });
}

// 4487 D4 (T20): Üretim'de bağlantı, saat, vardiya ve tema sayfada bir kez; sekme değişince aynı şerit kalır, tesis çipleri Pano
// ve Kuyruk'ta tek yerde. Şerit dar ekranda sekmelerin altına sarar, sayfayı yana kaydırmaz.
test.describe('4487 D4 Üretim ortak şeridi', () => {
  for (const genislik of GENISLIKLER) {
    test(`${String(genislik)} genişlikte saat ve bağlantı bir kez; sekme değişince kalır; taşmaz`, async ({ page, ag, ac }) => {
      await page.setViewportSize({ width: genislik, height: 900 });
      await ac('/arkon/uretim?bolum=pano');
      const bolum = page.getByRole('region', { name: 'Üretim' });
      await expect(bolum.locator('[data-bolum="pano"]')).toBeVisible();
      for (const sekme of ['Pano', 'Kuyruk', 'Sapmalar', 'Bakım']) {
        await bolum.getByRole('tab', { name: sekme }).click();
        await expect(bolum.getByRole('tab', { name: sekme })).toHaveAttribute('aria-selected', 'true');
        await expect(bolum.locator('.tc-ay-saat')).toHaveCount(1);
        await expect(bolum.locator('.tc-ay-saat')).toBeVisible();
        await expect(bolum.getByRole('button', { name: 'Tema değiştir' })).toHaveCount(1);
        await expect(bolum.locator('.tc-ay-bant')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), sekme).toBeLessThanOrEqual(0);
        expect(await page.locator('main.tc-kabuk-icerik').evaluate((e) => e.scrollWidth - e.clientWidth), sekme).toBeLessThanOrEqual(0);
      }
      await expect(bolum.getByRole('group', { name: 'Bakım bölümü' }).getByRole('button')).toHaveText(['Arızalar', 'Periyodik bakım', 'Makine güvenilirliği']);
      expect(belgeYazmalari(ag.yazmalar)).toEqual([]);
      expect(ag.hatalar).toEqual([]);
    });
  }
});

// 4487 D6 (T22): Raporlar ve Hazırlık eski bantsız; Raporlar'da saat ve bağlantı ortak şeritte bir kez, Hazırlık'ta saat yok.
test.describe('4487 D6 Raporlar ortak şeridi ve Hazırlık', () => {
  for (const genislik of GENISLIKLER) {
    test(`${String(genislik)} genişlikte eski bant yok, taşmaz`, async ({ page, ag, ac }) => {
      await page.setViewportSize({ width: genislik, height: 900 });
      for (const [adres, ad, sekme, saat] of [['raporlar', 'Raporlar', 'raporlar', 1], ['raporlar?bolum=aktarim', 'Raporlar', 'aktarim', 1], ['hazirlik', 'Hazırlık', 'isler', 0]] as const) {
        await ac(`/arkon/${adres}`);
        const bolum = page.getByRole('region', { name: ad });
        await expect(bolum.locator(`[data-bolum="${sekme}"]`)).toBeVisible();
        await expect(bolum.locator('.tc-ay-saat'), sekme).toHaveCount(saat);
        await expect(bolum.locator('.tc-ay-bant'), sekme).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), sekme).toBeLessThanOrEqual(0);
        expect(await page.locator('main.tc-kabuk-icerik').evaluate((e) => e.scrollWidth - e.clientWidth), sekme).toBeLessThanOrEqual(0);
      }
      expect(belgeYazmalari(ag.yazmalar)).toEqual([]);
      expect(ag.hatalar).toEqual([]);
    });
  }
});

// 4487 D5: Bakım ve Raporlar sekmesi A4 sayfa dosyasını doğrudan yükler; A4 stil dosyası (kalite.css, tc-ay4-) sekmeyle gelir.
test('4487 D5 A4 sekmeleri kendi stil dosyasıyla açılır', async ({ page, ag, ac }) => {
  const a4Stili = () => page.evaluate(() => [...document.styleSheets].some((s) => {
    try { return [...s.cssRules].some((r) => r.cssText.includes('.tc-ay4-tablo-kutu')); } catch { return false; }
  }));
  for (const [adres, ad, sekme] of [['uretim?bolum=bakim', 'Üretim', 'bakim'], ['raporlar', 'Raporlar', 'raporlar']] as const) {
    await page.goto('about:blank');
    await ac(`/arkon/${adres}`);
    await expect(page.getByRole('region', { name: ad }).locator(`[data-bolum="${sekme}"]`)).toBeVisible();
    await expect.poll(a4Stili, { message: sekme }).toBe(true);
  }
  expect(ag.hatalar).toEqual([]);
});

test.describe('A3 Pano ve kuyruk · yetki', () => {
  test('yönetici Plan Kuyruğu\'nda planlı duruş ekleyebilir; eski Kuyruk adresi düzenlenebilir Plan Kuyruğu\'nu açar', async ({ page, ac }) => {
    await ac('/arkon/planlama');
    await expect(page).toHaveURL(/\/arkon\/uretim\?bolum=kuyruk$/);
    const bolum = page.getByRole('region', { name: 'Üretim' });
    await bolum.getByRole('button', { name: /Planlı duruşlar/ }).click();
    await expect(bolum.getByRole('button', { name: 'Planlı duruş ekle' })).toBeVisible();
    await ac('/kuyruk');
    await expect(page).toHaveURL(/\/arkon\/uretim\?bolum=kuyruk$/);
    await expect(page.getByRole('region', { name: 'Üretim' }).getByRole('button', { name: /Planlı duruşlar/ })).toBeVisible();
  });
});

// 4238: şerit başındaki iş merkezi notu tek satırda kesiliyordu; büyük yazıda iki satıra sarar.
test('4238: Plan Kuyruğu şerit başındaki iş merkezi notu %130 yazıda kesilmez', async ({ page, ag, ac }) => {
  await yazi130(page);
  await ac('/arkon/uretim?bolum=kuyruk');
  const notlar = page.getByRole('region', { name: 'Üretim' }).locator('.tc-ay3-serit-bas > small');
  await expect(notlar.first()).toBeVisible();
  const kesik = await notlar.evaluateAll((es) => es.filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  expect(kesik).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

// Kuyruk'un ayrı ekranı yok: /kuyruk ve /kuyruk/eski yer imleri Üretim Hazırlık > Plan Kuyruğu'na gider. Ana menüde Kuyruk satırı yoktur;
// operatör orada Kuyruk yetkisiyle iş panosunu görür (4705). Çerçeve açılmaz (1392 a).
test.describe('541 Kuyruk eski adreste', () => {
  test('yönetici eski Kuyruk adreslerinden Plan Kuyruğu\'na gelir; çerçeve yok', async ({ page, ag, ac }) => {
    for (const yol of ['/kuyruk', '/kuyruk/eski']) {
      await ac(yol);
      await expect(page, yol).toHaveURL(/\/arkon\/uretim\?bolum=kuyruk$/);
      await expect(page.getByRole('region', { name: 'Üretim' }).locator('[data-bolum="kuyruk"]')).toBeVisible();
      await expect(page.locator('iframe')).toHaveCount(0);
    }
    expect(ag.hatalar).toEqual([]);
  });

  test.describe('operatör', () => {
    test.use({ hesap: 'ornek.operator1' });
    test('operatör /kuyruk\'ta iş panosuna gelir (4705); menüde Kuyruk satırı yoktur, görünüm geçişi yoktur', async ({ page, ag, ac }) => {
      await ac('/kuyruk');
      await expect(page).toHaveURL(/\/arkon\/uretim\?bolum=kuyruk$/);
      await expect(page.getByRole('region', { name: 'İş panosu' })).toBeVisible();
      await expect(page.locator('iframe')).toHaveCount(0);
      await expect(page.locator('a[href="/kuyruk"]')).toHaveCount(0);
      await page.getByRole('button', { name: 'Hesap' }).click();
      await expect(page.getByRole('menuitem').first()).toBeVisible();
      await expect(page.getByRole('menuitem', { name: /görünüm$/ })).toHaveCount(0);
      expect(ag.hatalar).toEqual([]);
      await ac('/kuyruk/eski');
      await expect(page).toHaveURL(/\/arkon\/uretim\?bolum=kuyruk$/);
      await expect(page.locator('iframe')).toHaveCount(0);
    });

    // 4082: Kuyruk yetkisi Üretim Hazırlık'ı da açar; Üretim Hazırlık sayfası olmayan operatör içinde yalnız iş panosunu görür (4705).
    test('4082: operatör Üretim\'de yalnız iş panosunu görür', async ({ page, ag, ac }) => {
      await ac('/arkon');
      await expect(page).toHaveURL(/\/arkon\/uretim$/);
      const bolum = page.getByRole('region', { name: 'Üretim' });
      await expect(bolum.locator('[data-bolumler="kuyruk"]')).toBeVisible();
      const pano = bolum.getByRole('region', { name: 'İş panosu' });
      await expect(pano.getByRole('group', { name: 'Yapılacaklar' })).toBeVisible();
      await expect(pano.getByRole('button', { name: /^İşlerim \d/ })).toHaveAttribute('aria-pressed', 'true');
      await expect(bolum.getByRole('button', { name: /^(Yukarı|Aşağı)$/ })).toHaveCount(0);
      await expect(bolum.getByRole('button', { name: /Planlı duruşlar/ })).toHaveCount(0);
      // Öteki maddeler adresle de açılmaz (kabuk, 195 a).
      await ac('/arkon/ayarlar');
      await expect(page.getByRole('heading', { name: 'Yetkiniz yok' })).toBeVisible();
      expect(ag.hatalar).toEqual([]);
    });
  });
});

test.describe('A6 Ayarlar ve çağrı bandı', () => {
  test('Ayarlar: yöneticide bölümler açılır, açılışta yazma yok, salt okunur listeler kilitli; sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    await ac('/arkon/ayarlar');
    const bolum = page.getByRole('region', { name: 'Ayarlar' });
    const sekmeler = bolum.getByRole('tablist', { name: 'Ayarlar bölümleri' });
    await expect(sekmeler.getByRole('tab')).toHaveText(['Genel', 'Tesis', 'Kişiler ve yetkiler', 'Üretim', 'Sistem']);
    await expect(bolum.getByRole('heading', { name: 'Ekran modülleri' })).toBeVisible();
    // 4076-3 a: tek sütun ayar listesi; kartlar alt alta, aynı sol kenarda (eski E12 üç kart yan yana yerine).
    const ustler = await Promise.all(['Örnek Yönetici', 'Ekran modülleri', 'PDF ve 3B okuma']
      .map(async (b) => (await bolum.getByRole('heading', { name: b, exact: true }).first().boundingBox()) ?? { x: -1, y: -1 }));
    expect(new Set(ustler.map((k) => Math.round(k.x))).size, 'kartlar aynı sol kenarda').toBe(1);
    expect(ustler.map((k) => k.y), 'kartlar alt alta').toEqual([...ustler.map((k) => k.y)].sort((x, y) => x - y));
    for (const [sekme, metin] of [
      ['Tesis', /İstasyonlar sayfasından değiştirilir/], ['Kişiler ve yetkiler', /Roller sayfasından değiştirilir/],
      ['Üretim', /Vardiya sayfasından değiştirilir/], ['Sistem', /Yedekleme CORE sunucusunda yapılır/],
    ] as const) {
      await sekmeler.getByRole('tab', { name: sekme }).click();
      await expect(bolum.getByText(metin)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
    expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  // 4076-3 a: her ayar tek satır; denetim satırın sağında ve metinle aynı hizada, sayı kutusunun etiketi rakamın üstüne binmez;
  // değişiklik olunca kayıt çubuğu ekranın altında görünür kalır, Vazgeç geri alır (yazma yok).
  test('Ayarlar › Üretim: ayar satırında denetim sağda, sayı kutusu temiz; kayıt çubuğu altta sabit', async ({ page, ag, ac }) => {
    await ac('/arkon/ayarlar');
    const bolum = page.getByRole('region', { name: 'Ayarlar' });
    await bolum.getByRole('tablist', { name: 'Ayarlar bölümleri' }).getByRole('tab', { name: 'Üretim' }).click();
    const kutu = bolum.getByRole('spinbutton', { name: 'Dokunulmazsa kilitle (dk)' });
    await expect(kutu).toBeVisible();
    const satir = bolum.locator('.tc-ay6-satir').filter({ has: page.getByRole('spinbutton', { name: 'Dokunulmazsa kilitle (dk)' }) });
    const [s, k, ad] = await Promise.all([satir.boundingBox(), kutu.boundingBox(), satir.locator('b').first().boundingBox()]);
    if (s === null || k === null || ad === null) throw new Error('satır ölçülemedi');
    if ((page.viewportSize()?.width ?? 0) >= 480) {
      expect(k.x + k.width, 'kutu satırın sağında').toBeGreaterThan(s.x + s.width - 2);
      expect(k.x, 'kutu adın sağında').toBeGreaterThan(ad.x + ad.width);
    } else {
      // Dar ekranda metin tam genişlikte, denetim altında (Arayüz 2 bakışı, 360'ta %130 yazı).
      expect(k.y, 'kutu adın altında').toBeGreaterThanOrEqual(ad.y + ad.height);
      expect(Math.abs(k.x - ad.x), 'kutu metinle aynı sol kenarda').toBeLessThanOrEqual(2);
    }
    expect(await satir.locator('.tc-alan-etiket').evaluate((e) => e.getBoundingClientRect().width), 'kutu etiketi görünmez').toBeLessThanOrEqual(1);
    const anahtar = bolum.getByRole('switch', { name: 'Vardiya değişince oturumu kapat' });
    const [s2, a2] = await Promise.all([bolum.locator('.tc-ay6-satir').filter({ has: page.getByRole('switch', { name: 'Vardiya değişince oturumu kapat' }) }).boundingBox(), anahtar.boundingBox()]);
    expect((a2?.y ?? 0) + (a2?.height ?? 0), 'anahtar satırın içinde').toBeLessThanOrEqual((s2?.y ?? 0) + (s2?.height ?? 0) + 1);
    await anahtar.click();
    const cubuk = bolum.getByRole('region', { name: 'Kaydedilmemiş kurallar' });
    await expect(cubuk).toContainText('1 değişiklik kaydedilmedi');
    await bolum.getByRole('heading', { name: 'Çalışma kuralları' }).evaluate((h) => { h.scrollIntoView({ block: 'start' }); });
    const c = await cubuk.boundingBox();
    const yuk = page.viewportSize()?.height ?? 0;
    expect((c?.y ?? yuk) + (c?.height ?? 0), 'kayıt çubuğu ekranda').toBeLessThanOrEqual(yuk + 1);
    for (const d of await cubuk.getByRole('button').all()) expect((await d.boundingBox())?.height ?? 0, 'düğme parmak boyunda').toBeGreaterThanOrEqual(44);
    await cubuk.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(cubuk).toContainText('Değişiklik yok.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
  });
});

// Üretim Hazırlık ve Üretim Terminali eski adresine geçti (541, 553 2). Eski çerçeve kalktı (1418, karar 1392 a): `/eski` adresi yer imi
// için aynı yolun yeni adresine gider.
test.describe('541 Üretim ve Üretim Terminali eski adreste', () => {
  test('Hazırlık: kalkan Kalite onayı sayfasının adresleri Hazırlık > İşler\'e gider (4713), çerçeve yok, şeritte Hazırlık seçilidir', async ({ page, ag, ac }) => {
    for (const eski of ['/arkon/kalite', '/arkon/hazirlik?bolum=kalite', '/arkon/eski/kalite']) {
      await ac(eski);
      await expect(page).toHaveURL(/\/arkon\/hazirlik(\?bolum=kalite)?$/);
      await expect(page.getByRole('region', { name: 'Hazırlık' }).locator('[data-bolum="isler"]'), eski).toBeVisible();
    }
    await expect(page.locator('iframe')).toHaveCount(0);
    const serit = page.getByRole('navigation', { name: 'Üretim menüsü' });
    await expect(serit.locator('[aria-current="page"]')).toHaveText(/^Hazırlık/);
    expect(ag.hatalar).toEqual([]);
  });

  test.describe('operatör', () => {
    test.use({ hesap: 'ornek.operator1' });
    test('/uretim-terminali yeni ekrandır; terminal şeridi her genişlikte üst çubukta (2052-1 a, 4294), tek maddelik şerit çizilmez; görünüm geçişi yoktur', async ({ page, ag, ac }) => {
      await ac('/uretim-terminali');
      await expect(page.getByRole('region', { name: 'Üretim Terminali' })).toBeVisible();
      await expect(page.locator('iframe')).toHaveCount(0);
      await tekSerit(page, 'Üretim Terminali', { genislik: 0, serit: ':is(.tc-ay1-ust, .tc-ay1-mobil-ust)' });
      await page.getByRole('button', { name: 'Hesap' }).click();
      await expect(page.getByRole('menuitem').first()).toBeVisible();
      await expect(page.getByRole('menuitem', { name: /görünüm$/ })).toHaveCount(0);
      expect(ag.hatalar).toEqual([]);
    });
  });
});

// Her rolde görünürlük (553 2): yeni ekranda açılan sayfalar, eski görünümle yapılan eşitlik ölçümünün listesidir; liste değişirse
// görünürlük değişmiştir (4713: Kalite onayı kalktı, kalite rolü Hazırlık'ı görmez). Eski çerçeve kalktı (1418, karar 1392 a); yönetici, A1-A6'daki gibi her sayfayı açar. Açılmak,
// adresin değişmeden o sayfanın bölümünü açmasıdır. Üretim Terminali ayrı sayfadır: menü satırı yerine kendi adresi denenir.
// Kuyruk'un ayrı ekranı yoktur; Kuyruk yetkisi Plan Kuyruğu'nu açar.
// Ölçü tek genişlikte alınır: görünürlük genişliğe bağlı değildir.
// 4487: Hazırlık, Üretim ve Raporlar sekmelidir; açılan sekmeler `sayfa:sekme` diye sayılır (eski sayfa -> sekme: pano uretim:pano,
// planlama uretim:kuyruk, anomali uretim:sapmalar, bakim uretim:bakim, hazirlik hazirlik:isler,
// raporlar raporlar:raporlar; CORE'a yazılamayanlar raporlar:aktarim, eski menüde yalnız arkon.yansima-oku ile görünen TMI ekranı).
const HAZIRLIK_SAYFALARI = ['hazirlik', 'uretim', 'raporlar', 'cizim', 'ayarlar'] as const;
const AYRI_SAYFALAR = [['operator', '/uretim-terminali']] as const;

// Kabuğun kapalı sayfa yanıtları: sayfa işlemi yok (Yetkiniz yok) ya da ekran sayfayı tanımıyor ya da açmıyor.
const kapali = (page: Page) => page.getByRole('heading', { name: 'Yetkiniz yok' }).or(page.getByText('Bu sayfa bulunamadı ya da size açık değil.'));

async function yeniAcilan(page: Page, adres: string): Promise<string | null> {
  const bolum = page.locator('main [data-sayfa]');
  await expect(bolum.or(kapali(page)).first()).toBeAttached({ timeout: 15_000 });
  if (await bolum.count() === 0 || new URL(page.url()).pathname !== adres) return null;
  return bolum.first().getAttribute('data-sayfa');
}

async function acikSekmeler(page: Page, sayfa: string): Promise<string[]> {
  const merkez = page.locator('main [data-sayfa] [data-bolumler]');
  await expect(merkez.or(page.getByText('Bu sayfada size açık bölüm yok.')).first()).toBeAttached({ timeout: 15_000 });
  if (await merkez.count() === 0) return [];
  return ((await merkez.first().getAttribute('data-bolumler')) ?? '').split(' ').filter((x) => x !== '').map((x) => `${sayfa}:${x}`);
}

// Operatör Kuyruk yetkisiyle iş panosunu açar (4082, 4705).
const YENIDE_ACILAN: Readonly<Record<Hesap, readonly string[]>> = {
  'ornek.yonetici': ['hazirlik', 'hazirlik:isler', 'uretim', 'uretim:tablo', 'uretim:pano', 'uretim:hedef', 'uretim:kuyruk', 'uretim:sapmalar', 'uretim:bakim', 'raporlar', 'raporlar:raporlar', 'raporlar:aktarim', 'cizim', 'ayarlar', 'operator'],
  'ornek.mudur': ['uretim', 'uretim:tablo', 'uretim:pano', 'uretim:hedef', 'uretim:kuyruk', 'uretim:sapmalar', 'uretim:bakim', 'raporlar', 'raporlar:raporlar', 'raporlar:aktarim', 'ayarlar', 'operator'],
  'ornek.planlama': ['hazirlik', 'hazirlik:isler', 'uretim', 'uretim:tablo', 'uretim:pano', 'uretim:hedef', 'uretim:kuyruk', 'uretim:sapmalar', 'raporlar', 'raporlar:raporlar', 'raporlar:aktarim', 'cizim', 'ayarlar'],
  'ornek.operator1': ['uretim', 'uretim:kuyruk', 'operator'],
  'ornek.operator2': ['uretim', 'uretim:kuyruk', 'operator'],
  'ornek.kalite': ['uretim', 'uretim:tablo', 'uretim:pano', 'uretim:hedef', 'raporlar', 'raporlar:raporlar', 'ayarlar', 'operator'],
  'ornek.depo': ['operator'],
  'ornek.satis': [],
  'ornek.satinalma': [],
  'ornek.muhasebe': [],
};

for (const hesap of HESAPLAR) {
  test.describe(`553 2 görünürlük · ${hesap}`, () => {
    test.use({ hesap });
    test('yeni ekranda rolün sayfaları açılır; eski adresler çerçeve açmaz', async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'görünürlük genişliğe bağlı değil');
      test.setTimeout(240_000);
      const yeni: string[] = [];
      for (const s of HAZIRLIK_SAYFALARI) {
        await ac(`/arkon/${s}`);
        if (await yeniAcilan(page, `/arkon/${s}`) !== s) continue;
        yeni.push(s);
        if (s === 'hazirlik' || s === 'uretim' || s === 'raporlar') yeni.push(...await acikSekmeler(page, s));
      }
      for (const [s, yol] of AYRI_SAYFALAR) {
        await ac(yol);
        if (await yeniAcilan(page, yol) === s) yeni.push(s);
      }
      for (const yol of ['/arkon/eski/pano', '/kuyruk/eski', '/uretim-terminali/eski']) {
        await ac(yol);
        await expect(page.locator('main [data-sayfa]').or(kapali(page)).first(), yol).toBeAttached({ timeout: 15_000 });
        await expect(page.locator('main iframe'), yol).toHaveCount(0);
      }
      expect(yeni, `${hesap}: yeni ekranda açılan sayfalar`).toEqual(YENIDE_ACILAN[hesap]);
    });
  });
}
