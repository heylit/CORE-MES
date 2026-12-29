import { expect, isAdimi, kontrolKutusu, malzemeAc, test, ustCubukCakisanlar, yazi130 } from './ortak.ts';
import type { Locator, Page } from '@playwright/test';
import { parca, sahteTerminal } from './sahte-terminal.ts';

// 4870 T4b, 5114: malzeme almak, istemek ve biten parçayı teslim etmek işin ekranındadır; sayaç ve tuşlar yerinde kalır.
const gorunmeyen = (page: Page, secici: string) => page.locator(secici).evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null).flatMap((e) => {
  const r = e.getBoundingClientRect();
  const u = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight && u !== null && (e.contains(u) || u.contains(e)) ? [] : [(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40)];
}));
const TUSLAR = '.tc-akis button, .tc-ie-eylemler button, .tc-ie-sayi > b, .tc-ay1-simdi button, .tc-ay1-ritim button';
// Yazısı kutusundan taşan ya da 44 pikselden küçük düğmeler.
const bozukDugmeler = (page: Page, yer: string) => page.locator(`${yer} button`).evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null)
  .filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.right > window.innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1; }).map((e) => (e.textContent ?? '').trim()));

test.describe('işin malzemesi', () => {
  test.use({ hesap: 'ornek.operator1' });

  // Alınacak ile verilecek ayrı sayfadadır; Teslim et'e geçmek bir dokunuştur.
  test('bir gelen, iki istenen ve bir teslim edilen en çok 8 dokunuşta biter; açılışta aynı okuma iki kez istenmez', async ({ page, ac, ag }) => {
    const kayit = await sahteTerminal(page);
    await ac('/uretim-terminali');
    let dokunus = 0;
    const bas = async (dugme: Locator) => { await dugme.click(); dokunus += 1; };
    await expect(isAdimi(page, 'al')).toContainText('geldi', { timeout: 20_000 });
    const ilk = kayit.okunan.filter((x) => x !== 'teslim-kutusu/kod-coz');
    expect(ilk.length, `açılışta okunan: ${ilk.join(', ')}`).toBe(new Set(ilk).size);
    test.info().annotations.push({ type: 'okuma', description: ilk.join(', ') });
    const kutu = kontrolKutusu(page), malzeme = page.locator('.tc-ay1-malzeme').filter({ visible: true });
    await bas(isAdimi(page, 'al'));
    await bas(kutu.getByRole('button', { name: 'Teslim al', exact: true }));
    await expect(isAdimi(page, 'al')).toContainText('eksik');
    await bas(isAdimi(page, 'al'));
    await bas(malzeme.getByRole('button', { name: 'Eksiklerin hepsini iste (2)' }));
    await expect(kutu.getByRole('list', { name: 'Kontrol et' }).getByRole('listitem')).toHaveCount(2);
    await bas(kutu.getByRole('button', { name: 'İste (2)' }));
    await expect(kutu).toHaveCount(0);
    await expect(page.getByText('2 malzeme istendi.').first()).toBeVisible();
    await bas(isAdimi(page, 'et'));
    await bas(malzeme.getByRole('button', { name: /^Teslim et: ORN burç/ }));
    await bas(kutu.getByRole('button', { name: 'Teslim et ve etiket bas' }));
    await expect.poll(() => kayit.yazilan).toEqual(['teslimler/81/teslim-al', 'teslim-kutusu/is-malzemeleri/iste', 'teslim-kutusu/is-malzemeleri/iste', 'teslimler/gonder']);
    expect(dokunus).toBeLessThanOrEqual(8);
    expect(ag.hatalar).toEqual([]);
  });

  for (const [en, boy] of [[1024, 768], [1180, 820], [1280, 800], [1440, 900]] as const) {
    test(`${String(en)}x${String(boy)}: Malzeme açıkken sayaç ve bütün tuşlar kaydırmadan görünür`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      await sahteTerminal(page, { part: 'ORN uzun adlı yataklı flanşlı bağlantı burcu' });
      await ac('/uretim-terminali');
      await expect(isAdimi(page, 'al')).toContainText('geldi', { timeout: 20_000 });
      expect(await gorunmeyen(page, TUSLAR)).toEqual([]);
      expect(await bozukDugmeler(page, '.tc-ay1-ritim')).toEqual([]);
      await malzemeAc(page);
      const yer = (await page.locator('.tc-ay1-yan').count()) > 0 ? '.tc-ay1-yan' : '[role="dialog"]';
      await expect(page.locator(`${yer} .tc-ay1-malzeme`)).toBeVisible();
      if (yer === '.tc-ay1-yan') expect(await gorunmeyen(page, TUSLAR), 'panelde Malzeme varken').toEqual([]);
      expect(await bozukDugmeler(page, `${yer} .tc-ay1-malzeme`)).toEqual([]);
    });
  }

  // 5113: simge ve yazı düğmenin kenarına dayanmaz; yan yana düğmeler aynı hizada ve boydadır; panel açıkken de kapalıyken de.
  for (const [en, boy, buyuk] of [[1024, 768, false], [1180, 820, false], [1280, 800, false], [1366, 768, false], [1536, 730, false], [1706, 900, false], [1920, 1080, false], [1280, 800, true], [1706, 900, true]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: iş tuşlarında simge ve yazı içeride, yan yana tuşlar aynı hizada`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      await sahteTerminal(page);
      await ac('/uretim-terminali');
      const tuslar = page.locator('.tc-ie-eylemler');
      // Çalışma hâli ayrı okunur; gelene kadar "İşi Başlat" durur ve ölçü ona ait olur.
      await expect(tuslar.getByRole('button', { name: 'Durdur' })).toBeVisible({ timeout: 20_000 });
      const olc = () => tuslar.evaluate((k) => {
        const dayanan = [...k.querySelectorAll('button')].flatMap((e) => {
          const d = e.getBoundingClientRect();
          const l = [...e.querySelectorAll('.tc-simge')].map((x) => x.getBoundingClientRect());
          for (const t of [e, ...e.querySelectorAll('*')].flatMap((x) => [...x.childNodes]).filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '')) {
            const r = document.createRange(); r.selectNodeContents(t); l.push(...r.getClientRects());
          }
          const pay = Math.min(...l.filter((r) => r.width > 1).flatMap((r) => [r.left - d.left, d.right - r.right, r.top - d.top, d.bottom - r.bottom]));
          return pay < 1 ? [`${(e.textContent ?? '').trim()} ${String(Math.round(pay))}`] : [];
        });
        const kayan = ['.tc-ie-sik', '.tc-ie-seyrek'].filter((s) => {
          const l = [...k.querySelectorAll(`${s} > *`)].map((e) => e.getBoundingClientRect());
          return l.some((a) => l.some((b) => a !== b && Math.abs(a.top - b.top) > 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
        });
        return { dayanan, kayan };
      });
      expect(await olc()).toEqual({ dayanan: [], kayan: [] });
      const kapat = page.getByRole('button', { name: 'Paneli kapat' });
      if (await kapat.count()) { await kapat.click(); await expect(kapat).toHaveCount(0); expect(await olc(), 'panel kapalı').toEqual({ dayanan: [], kayan: [] }); }
    });
  }

  for (const [en, boy, buyuk] of [[360, 780, false], [360, 780, true], [740, 360, false], [768, 1024, false]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: Teslim al ve Teslim et yana taşmaz, düğmeler tamdır; her sayfa yalnız kendi satırlarını açar`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g360', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      await sahteTerminal(page);
      await ac('/uretim-terminali');
      for (const [adim, baslik, liste, oteki] of [['et', 'Teslim et', 'Teslim edilecek parça', 'İşin malzemesi'], ['al', 'Teslim al', 'İşin malzemesi', 'Teslim edilecek parça']] as const) {
        await isAdimi(page, adim).click({ timeout: 15_000 });
        const kutu = kontrolKutusu(page);
        if (adim === 'al') { await expect(kutu).toBeVisible(); await kutu.getByRole('button', { name: 'Teslim al', exact: true }).click(); await expect(kutu).toHaveCount(0); await isAdimi(page, adim).click(); }
        await expect(page.getByRole('heading', { name: baslik, exact: true })).toBeVisible();
        await expect(page.getByRole('list', { name: liste }).locator('.tc-isim-satir').first()).toBeVisible();
        // "Hazır" yeşildir; makinenin durum rengini almaz (makine durunca kırmızı olurdu).
        if (adim === 'et') expect(await page.locator('.tc-isim-hal[data-ton="tamam"]').first().evaluate((e) => { const i = document.createElement('i'); i.style.color = 'var(--run)'; e.append(i); const ayni = getComputedStyle(i).color === getComputedStyle(e).color; i.remove(); return ayni; })).toBe(true);
        await expect(page.getByRole('list', { name: oteki })).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        expect(await bozukDugmeler(page, '.tc-ay1-malzeme')).toEqual([]);
        await page.locator('.tc-ay1-geri-basligi button').click();
        await expect(page.locator('.tc-ay1-malzeme')).toHaveCount(0);
      }
    });
  }

  // 5031: fasona gidecek parçanın yeri yazar; operatör gerekirse sevkiyat alanına götürür.
  for (const [en, boy, buyuk] of [[1280, 800, false], [768, 1024, false], [360, 780, false], [360, 780, true]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: fasona gidecek parça çıkış alanına bırakılır, sevkiyat alanı penceresi taşmadan açılır`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== (en === 1280 ? 'g1280' : 'g360'), 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      const ALAN = { konumId: 90, alanId: 15, ad: 'Sevkiyat alanı', kod: 'ALAN-15', yer: 'ORN-B1 L2-M3' };
      await sahteTerminal(page, {}, { gelen: false, eksik: false, cikan: [{ ...parca, sonraki: null, sonrakiYok: 'fason', sonrakiAdim: { opNo: 20, ad: 'ORN Kaplama', fason: { isEmriId: 70, cikisAlani: true, alanlar: [ALAN] } } }] });
      await page.route('**/api/stok/fason-adimlari/70/tasima', (r) => r.fulfill({ json: { isEmriId: 70, emirNo: 'ORN-UE-009908', opNo: 20, adim: 'ORN Kaplama', firmaAd: 'ORN Fason', alanda: 3, alanlar: [ALAN], birakmalar: [], teslimAlir: false,
        kaynaklar: [39, 40].map((konumId) => ({ konumId, istasyonId: konumId - 29, ad: konumId === 40 ? 'ORN Torna' : 'ORN Freze', malzemeId: 905, statuId: 2, dallar: [], kalan: konumId === 40 ? 4 : 9, birakilabilir: konumId === 40 ? 4 : 9, alinir: true })) } }));
      const govdeler: unknown[] = [];
      for (const yol of ['birak', 'alana-tasi']) await page.route(`**/api/stok/fason-adimlari/70/${yol}`, (r) => { govdeler.push([yol, r.request().postDataJSON()]); return r.fulfill({ json: { teslimler: [], birakmaId: 5, etiketler: [], uyari: null } }); });
      await ac('/uretim-terminali');
      await malzemeAc(page);
      const bolum = page.getByRole('region', { name: 'Teslim et', exact: true }).filter({ visible: true });
      await expect(bolum).toContainText('İstasyonun çıkış alanına bırakın; depo alacak.');
      await expect(bolum).toContainText('Sevkiyat alanı, ORN-B1 L2-M3');
      await bolum.getByRole('button', { name: /^Çıkış alanına bırak/ }).click();
      const birakma = page.getByRole('dialog', { name: /^Çıkış alanına bırak/ });
      await expect(birakma.getByLabel('Adet')).toHaveValue('4');
      await birakma.getByRole('button', { name: 'Çıkış alanına bırak' }).click();
      await expect(birakma).toHaveCount(0);
      const dugme = bolum.getByRole('button', { name: /^Sevkiyat alanına götür/ });
      await dugme.scrollIntoViewIfNeeded();
      const tasma = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(await tasma()).toBeLessThanOrEqual(0);
      expect(await bozukDugmeler(page, '.tc-ay1-malzeme')).toEqual([]);
      const ad = `fason-${String(en)}${buyuk ? '-130' : ''}`;
      await page.screenshot({ path: bilgi.outputPath(`${ad}.png`) });
      await dugme.click();
      const pencere = page.getByRole('dialog', { name: /^Sevkiyat alanına götür/ });
      await expect(pencere.getByLabel('Adet')).toHaveValue('4');
      expect(await tasma()).toBeLessThanOrEqual(0);
      await page.screenshot({ path: bilgi.outputPath(`${ad}-pencere.png`) });
      await pencere.getByRole('button', { name: 'Sevkiyat alanına götür' }).click();
      await expect(pencere).toHaveCount(0);
      expect(govdeler).toMatchObject([['birak', { kaynakKonumId: 40, adet: 4, gorulenKalan: 4 }], ['alana-tasi', { kaynakKonumId: 40, hedefKonumId: 90, adet: 4, gorulenKalan: 4 }]]);
    });
  }

  test('1024x768: uzun istasyon, makine ve emir numarasında üst çubuğun düğmeleri üst üste binmez, iş bilgileri ekranda kalır', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
    await page.setViewportSize({ width: 1024, height: 768 });
    await sahteTerminal(page, { mc: 'ORN-MAK-UZUN-KODLU-00040', part: 'ORN-PARCA-UZUN-KODLU-00091' });
    await ac('/uretim-terminali');
    await expect(isAdimi(page, 'al')).toContainText('geldi', { timeout: 20_000 });
    await page.evaluate(() => {
      for (const e of document.querySelectorAll('.tc-ay1-yer:not(.tc-ay1-kisi-kalem) .tc-ay1-yer-kod')) e.textContent = 'ORN-TORNA-UZUN-KOD-00039';
      document.querySelector('.tc-ie-kimlik h2')!.textContent = 'ORN.P.UZUNKOD.00097-MM-ORN-00005-26-12-013';
    });
    await page.waitForTimeout(300);
    expect(await ustCubukCakisanlar(page)).toEqual([]);
    expect(await gorunmeyen(page, '.tc-ay1-kabukta .tc-ay1-ust > *:not(.tc-ay1-bosluk)')).toEqual([]);
    expect(await gorunmeyen(page, '.tc-ie-ad, .tc-ie-kimlik > *')).toEqual([]);
  });

  test('yazı %130: kaydırılmış işten açılan Malzeme en üstten başlar', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g1280', 'genişte görünüm panelde açılır');
    await yazi130(page);
    await sahteTerminal(page);
    await ac('/uretim-terminali');
    await expect(isAdimi(page, 'al')).toContainText('geldi', { timeout: 20_000 });
    await page.locator('.tc-ay1-gorunum').evaluate((e) => { e.scrollTop = 40; });
    await malzemeAc(page);
    await expect(page.locator('.tc-ay1-malzeme .tc-isim-satir').first()).toBeVisible();
    expect(await page.locator('.tc-ay1-gorunum').evaluate((e) => e.scrollTop)).toBe(0);
  });

  test('iş yokken Malzeme düğmesi bekleyen sayısını yazar', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g1280', 'genişte düğme alt sıradadır');
    await sahteTerminal(page);
    await page.route(/\/api\/arkon\/belgeler\/(pkgs|results)(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [] } }));
    await ac('/uretim-terminali');
    await page.getByRole('button', { name: 'Malzeme (2)' }).click({ timeout: 20_000 });
    await expect(page.locator('.tc-isim-satir')).toHaveCount(2);
  });

  test('1280x800, panel açık: hedef dolunca "işi bitir" yazısı tuşundan taşmaz', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
    await sahteTerminal(page, { target: 4 });
    await ac('/uretim-terminali');
    const tus = page.locator('.tc-ie-ana > .tc-orb').first();
    await expect(tus).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.tc-ay1-yan')).toBeVisible();
    expect(await tus.evaluate((e) => { const k = e.getBoundingClientRect(); return [...e.querySelectorAll<HTMLElement>('.tc-orb-yuz, .tc-orb-etiket, .tc-orb-ipucu')].filter((c) => c.offsetParent !== null)
      .filter((c) => { const r = c.getBoundingClientRect(); return r.top < k.top - 0.5 || r.bottom > k.bottom + 0.5; }).map((c) => c.className); })).toEqual([]);
  });
});

// 5415: terminal başka sayfada da kurulu kalır; haritaya giden bağlantıdan sonra onun penceresi haritayı örtmez, dönünce yerindedir.
test.describe('fasona gidecek parçanın yeri haritada', () => {
  // Harita ekran kartı olmayan makinede işlemciyle çizilir: dördü yan yana koşunca birbirini bekletir, sırayla koşarlar.
  test.describe.configure({ mode: 'default' });
  test.use({ hesap: 'ornek.yonetici' });
  for (const [en, boy] of [[1280, 800], [768, 1024], [360, 780]] as const) {
    // İki pencere ayrı testtir: ekran kartı olmayan makinede harita yavaş çizilir, iki gidiş tek testin süresine sığmaz.
    for (const hangi of ['Sevkiyat alanına götür', 'Etiketler'] as const) test(`${String(en)}x${String(boy)}: ${hangi} penceresinde "Haritada göster" haritayı öne getirir, geri dönünce pencere yerindedir`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== (en === 1280 ? 'g1280' : 'g360'), 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      const ALAN = { konumId: 90, alanId: 8, ad: 'Sevkiyat alanı', kod: 'ALAN-8', yer: 'ORN-B1 L2-M3' };
      await sahteTerminal(page, {}, { gelen: false, eksik: false, cikan: [{ ...parca, sonraki: null, sonrakiYok: 'fason', sonrakiAdim: { opNo: 20, ad: 'ORN Kaplama', fason: { isEmriId: 70, cikisAlani: true, alanlar: [ALAN] } } }] });
      await page.route('**/api/stok/fason-adimlari/70/tasima', (r) => r.fulfill({ json: { isEmriId: 70, emirNo: 'ORN-UE-009908', opNo: 20, adim: 'ORN Kaplama', firmaAd: 'ORN Fason', alanda: 0, alanlar: [ALAN], birakmalar: [], teslimAlir: false,
        kaynaklar: [{ konumId: 40, istasyonId: 11, ad: 'ORN Torna', malzemeId: 905, statuId: 2, dallar: [], kalan: 4, birakilabilir: 4, alinir: true }] } }));
      const acikPencere = page.getByRole('dialog').filter({ visible: true });
      const haritayaGitVeDon = async (pencere: Locator, baglanti: string, adres: RegExp, onde: string, resim: string) => {
        await pencere.getByRole('link', { name: baglanti, exact: true }).click();
        await expect(page).toHaveURL(adres);
        await expect(acikPencere).toHaveCount(0);
        await expect(page.locator(onde).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
        await page.screenshot({ path: bilgi.outputPath(resim) });
        await page.goBack();
        await expect(pencere).toBeVisible();
      };
      await ac('/uretim-terminali');
      const malzeme = await malzemeAc(page);
      if (hangi === 'Etiketler') {
        await malzeme.getByRole('button', { name: /^Etiketler/ }).click();
        // Sahte terminalin istasyonu örnek haritada yoktur; öğe kartı açılmaz, haritanın öne gelmesine bakılır.
        await haritayaGitVeDon(page.getByRole('dialog', { name: 'Etiketler' }), 'Çıkış alanını haritada göster', /\/atolye\?oge=cikis:\d+$/, 'canvas', `harita-etiketler-${String(en)}.png`);
        return;
      }
      await malzeme.getByRole('button', { name: /^Sevkiyat alanına götür/ }).click();
      const tasima = page.getByRole('dialog', { name: /^Sevkiyat alanına götür/ });
      await expect(tasima.getByLabel('Adet')).toHaveValue('4');
      await tasima.getByLabel('Adet').fill('3');
      await haritayaGitVeDon(tasima, 'Haritada göster', /\/atolye\?oge=alan:8$/, '.tc-atolye-ust-baslik', `harita-${String(en)}.png`);
      await expect(tasima.getByLabel('Adet')).toHaveValue('3');
      await tasima.getByRole('button', { name: 'Kapat', exact: true }).click();
      await expect(malzeme.getByRole('button', { name: /^Etiketler/ })).toBeVisible();
    });
  }
});
