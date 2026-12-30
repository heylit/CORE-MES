import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { tasmaOlc as kirpilanOlc } from './tasma.ts';
import { expect, masaustuDesteksiz, test, yazi130 } from './ortak.ts';

// 5371 widget paneli. Ölçü ve örtme gerçek yazı tipiyle, gerçek kabukta ölçülür; içerik kuralları istemci testlerindedir.
const serit = (page: Page) => page.getByRole('region', { name: 'Widget şeridi' });
const panel = (page: Page) => page.getByRole('region', { name: 'Widget paneli' });
const dar = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

// Sayfa içi panel, masaüstü penceresi açamayan tarayıcılar içindir (5644).
test.beforeEach(async ({ page }) => { await masaustuDesteksiz(page); });

async function panelAc(page: Page): Promise<void> {
  // Telefonda şerit yoktur: panel hesap menüsünden açılır.
  if (dar(page)) {
    await page.getByRole('button', { name: /^Hesap/ }).first().click();
    await page.getByRole('menuitem', { name: 'Widget panelini göster' }).or(page.getByRole('button', { name: 'Widget panelini göster' })).first().click();
  } else await serit(page).getByRole('button', { name: /Widget panelini aç/ }).click();
  await expect(panel(page)).toBeVisible();
  // Sayılar ayrı kaynaklardan gelir; ölçü dolu widget'larla alınır.
  await expect(panel(page).locator('[aria-busy="true"]')).toHaveCount(0);
}

const yerinde = (page: Page) => panel(page).evaluate((p) => {
  const k = p.getBoundingClientRect();
  const alt = document.querySelector('.tc-kabuk-alt')?.getBoundingClientRect();
  return {
    ekranda: k.left >= 0 && k.top >= 0 && k.right <= innerWidth && k.bottom <= innerHeight,
    altMenuyuOrtuyor: alt !== undefined && alt.height > 0 && k.bottom > alt.top,
    yatayKayan: [p, ...p.querySelectorAll<HTMLElement>('.tc-wg-kayan, .tc-wg-kutu, .tc-wg-tuslar > *')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => (e.textContent ?? '').slice(0, 40)),
  };
});

test.describe('panel', () => {
  test.use({ hesap: 'ornek.planlama' });
  for (const buyuk of [false, true]) {
    test(`yazı ${buyuk ? '%130' : '%100'}: panel ekranda, taşma ve kesilen yazı yok, alt menü örtülmez (T12, P6, P8)`, async ({ page, ag, ac }) => {
      if (buyuk) await yazi130(page);
      await ac('/uretim-emirleri');
      if (dar(page)) await expect(serit(page)).toHaveCount(0);
      await panelAc(page);
      expect(await yerinde(page)).toEqual({ ekranda: true, altMenuyuOrtuyor: false, yatayKayan: [] });
      expect((await kirpilanOlc(page)).kirpilan.filter((k) => k.etiket.includes('tc-wg'))).toEqual([]);
      await panel(page).getByRole('button', { name: 'Düzenle', exact: true }).click();
      expect(await yerinde(page)).toEqual({ ekranda: true, altMenuyuOrtuyor: false, yatayKayan: [] });
      expect(ag.yazmalar).toEqual([]);
      expect(ag.hatalar).toEqual([]);
    });
  }

  test('985 genişlikte ve pencere küçülünce panel ekranda kalır (T12)', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'bir kez ölçülür');
    await ac('/uretim-emirleri');
    await panelAc(page);
    // Panel alttan bağlıdır: içeriği gelirken büyür, başlığı yukarı kayar. Boyu durulmadan ölçülen başlık yerinde olmaz.
    let sonBoy = 0;
    await expect.poll(async () => { const once = sonBoy; sonBoy = (await panel(page).boundingBox())!.height; return sonBoy === once; }, { intervals: [300] }).toBe(true);
    const surukle = async (x: number) => {
      const bas = (await panel(page).getByRole('heading', { name: 'Widget paneli' }).boundingBox())!;
      await page.mouse.move(bas.x + 60, bas.y + 8);
      await page.mouse.down();
      await page.mouse.move(x, 200, { steps: 6 });
      await page.mouse.up();
    };
    const solu = async () => (await panel(page).boundingBox())!.x;
    await surukle(1200);
    await expect.poll(solu).toBeGreaterThan(800);
    // İkinci sürükleme de taşır: ilkinde başlığın yazısı seçili kalırsa tarayıcı paneli değil yazıyı sürükler.
    await surukle(500);
    await expect.poll(solu).toBeLessThan(500);
    await surukle(1200);
    await expect.poll(solu).toBeGreaterThan(800);
    await page.setViewportSize({ width: 985, height: 600 });
    await expect.poll(() => yerinde(page)).toEqual({ ekranda: true, altMenuyuOrtuyor: false, yatayKayan: [] });
  });

  test('yalnız klavyeyle açılır, taşınır, düzenlenir ve küçülür (T17)', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g360', 'telefonda kısayol ve taşıma yok');
    await ac('/uretim-emirleri');
    await expect(serit(page)).toBeVisible();
    await page.keyboard.press('Alt+KeyW');
    await expect(panel(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(panel(page).getByRole('button', { name: /Paneli taşı/ })).toBeFocused();
    const once = (await panel(page).boundingBox())!;
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await panel(page).boundingBox())!.x).toBe(once.x + 24);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(panel(page).getByRole('group', { name: 'Eklenebilir widget’lar' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel(page).getByRole('group', { name: 'Eklenebilir widget’lar' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(serit(page).getByRole('button', { name: /Widget panelini aç/ })).toBeFocused();
    // Taşınan yer yenilemede korunur.
    await page.reload();
    await expect(serit(page)).toBeVisible();
    await page.keyboard.press('Alt+KeyW');
    await expect.poll(async () => (await panel(page).boundingBox())?.x).toBe(once.x + 24);
  });
});

// Yazının arkasındaki gerçek pikseller ölçülür: yazı ve simge saydam yapılıp panelin resmi alınır, her yazının altındaki en kötü piksel
// yazının rengiyle karşılaştırılır.
async function enKotuKarsitlik(page: Page): Promise<{ oran: number; metin: string }> {
  const yazilariOku = () => panel(page).evaluate((p) => {
    const kok = p.getBoundingClientRect();
    const gorunen = p.querySelector('.tc-wg-kayan')!.getBoundingClientRect();
    const boya = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const renk = (r: string) => { boya.clearRect(0, 0, 1, 1); boya.fillStyle = r; boya.fillRect(0, 0, 1, 1); return [...boya.getImageData(0, 0, 1, 1).data.slice(0, 3)]; };
    const cikan: { metin: string; renk: number[]; kutu: number[] }[] = [];
    const gez = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    for (let n = gez.nextNode(); n !== null; n = gez.nextNode()) {
      const ust = n.parentElement!;
      const a = document.createRange(); a.selectNodeContents(n);
      // Üç noktayla kesilen satırın yalnız görünen kısmı ölçülür.
      const tam = a.getBoundingClientRect();
      let sag = tam.right;
      for (let e: Element | null = ust; e !== null && e !== p; e = e.parentElement) if (getComputedStyle(e).overflowX !== 'visible') sag = Math.min(sag, e.getBoundingClientRect().right);
      const r = new DOMRect(tam.left, tam.top, Math.max(0, sag - tam.left), tam.height);
      if ((n.textContent ?? '').trim() === '' || r.width < 3 || ust.closest('[hidden], .tc-wg-okunur') !== null || r.bottom > gorunen.bottom || (r.top < gorunen.top && ust.closest('.tc-wg-kayan') !== null)) continue;
      const s = getComputedStyle(ust);
      cikan.push({ metin: (n.textContent ?? '').trim(), renk: renk(ust instanceof SVGElement ? s.fill : s.color), kutu: [r.left - kok.left, r.top - kok.top, r.width, r.height] });
    }
    return cikan;
  });
  // Geç gelen veri widget'ları kaydırabilir: yerler resimden önce ve sonra aynı olana kadar yeniden çekilir.
  let yazilar: Awaited<ReturnType<typeof yazilariOku>> = [];
  let resim = '';
  await expect(async () => {
    yazilar = await yazilariOku();
    const stil = await page.addStyleTag({ content: '.tc-wg-panel, .tc-wg-panel * { color: transparent !important; transition: none !important; } .tc-wg-panel svg text { fill: transparent !important; } .tc-wg-panel .tc-simge { visibility: hidden !important; }' });
    resim = (await panel(page).screenshot({ animations: 'disabled' })).toString('base64');
    await stil.evaluate((e) => { (e as Element).remove(); });
    expect(await yazilariOku()).toEqual(yazilar);
  }).toPass({ timeout: 10_000 });
  return page.evaluate(async ({ resim: ham, yazilar: liste }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${ham}`;
    await img.decode();
    const t = document.createElement('canvas'); t.width = img.width; t.height = img.height;
    const c = t.getContext('2d', { willReadFrequently: true })!; c.drawImage(img, 0, 0);
    const parlaklik = (r: readonly number[]) => { const [a, b, d] = r.map((x) => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * a + 0.7152 * b + 0.0722 * d; };
    let enKotu = { oran: 21, metin: '' };
    for (const y of liste) {
      const [x, u, g, b] = y.kutu.map(Math.round) as [number, number, number, number];
      const px = c.getImageData(Math.max(0, x), Math.max(0, u), Math.max(1, g), Math.max(1, b)).data;
      const yazi = parlaklik(y.renk);
      for (let i = 0; i < px.length; i += 4) {
        const zemin = parlaklik([px[i]!, px[i + 1]!, px[i + 2]!]);
        const oran = (Math.max(yazi, zemin) + 0.05) / (Math.min(yazi, zemin) + 0.05);
        if (oran < enKotu.oran) enKotu = { oran, metin: y.metin };
      }
    }
    return enKotu;
  }, { resim, yazilar });
}

test.describe('saydamlık', () => {
  test.use({ hesap: 'ornek.mudur' });
  // Arkaya sırayla koyu yüzey, beyaz çizim ve sık çizgili tablo konur.
  const ARKALAR = ['black', 'white', 'repeating-linear-gradient(black 0 14px, white 14px 28px)'];
  for (const tema of ['light', 'dark']) {
    for (const performans of ['acik', 'kapali']) {
      test(`${tema} tema, performans kipi ${performans}: en saydam panelde yazı karşıtlığı 4,5 üstünde (T12)`, async ({ page, ac }, bilgi) => {
        test.skip(bilgi.project.name !== 'g1280', 'renk genişliğe bağlı değil');
        await page.addInitScript(([t, p]) => {
          localStorage.setItem('tmi-performans', p!);
          localStorage.setItem('tmi-tema', t!);
        }, [tema, performans]);
        await ac('/uretim-emirleri');
        await panelAc(page);
        await page.locator('html').evaluate((h, t) => { h.setAttribute('data-theme', t); }, tema);
        await panel(page).evaluate((p) => { p.style.setProperty('--tc-wg-dolu', '50%'); (document.activeElement as HTMLElement).blur(); });
        await page.mouse.move(1200, 780);
        // Performans kipinde bulanıklık yoktur: arkadaki yazı karışmasın diye yüzey, üstüne gelince de, tam doludur.
        const doluMu = () => panel(page).evaluate((p) => !/rgba|\//.test(getComputedStyle(p).backgroundColor));
        await expect.poll(doluMu).toBe(performans === 'acik');
        await panel(page).hover();
        await expect.poll(doluMu).toBe(performans === 'acik');
        await page.mouse.move(1200, 780);
        const olculer: Record<string, { oran: number; metin: string }> = {};
        for (const arka of ARKALAR) {
          await page.evaluate((a) => {
            const e = document.querySelector<HTMLElement>('#deneme-arka') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'deneme-arka' }));
            Object.assign(e.style, { position: 'fixed', inset: '0', zIndex: 'calc(var(--z-ust) + 9)', background: a });
          }, arka);
          olculer[arka] = await enKotuKarsitlik(page);
        }
        await bilgi.attach('karsitlik', { body: JSON.stringify(olculer, null, 1), contentType: 'application/json' });
        expect(Object.entries(olculer).filter(([, o]) => o.oran < 4.5)).toEqual([]);
        // Yüzey dolu kaldığında kaydırıcı bozuk sanılmasın.
        await page.locator('#deneme-arka').evaluate((e) => { e.remove(); });
        await panel(page).getByRole('button', { name: 'Düzenle', exact: true }).click();
        await expect(panel(page).getByText(/yüzey dolu kalır/)).toBeVisible({ visible: performans === 'acik' });
      });
    }
  }
});

test.describe('sayfalarla birlikte', () => {
  test.use({ hesap: 'ornek.yonetici' });
  for (const yol of ['/ayarlar', '/siparisler?yeni=1', '/malzemeler?yeni=1', '/finans/ayarlar?sekme=hesaplar', '/plan/ayarlar']) {
    test(`${yol}: şerit alta yapışan düğme çubuğunu örtmez (P7)`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name === 'g360', 'telefonda şerit yok');
      await ac(yol);
      await expect(serit(page)).toBeVisible();
      await expect.poll(() => serit(page).evaluate((s) => {
        const k = s.getBoundingClientRect();
        const yapisik = (e: Element) => { for (let a: Element | null = e; a !== null; a = a.parentElement) { const c = getComputedStyle(a); if (c.position === 'sticky' && c.bottom !== 'auto') return true; } return false; };
        return [...document.querySelectorAll<HTMLElement>('main button, main a')].filter((d) => {
          const r = d.getBoundingClientRect();
          return r.width > 0 && yapisik(d) && r.left < k.right && r.right > k.left && r.top < k.bottom && r.bottom > k.top;
        }).map((d) => d.textContent);
      })).toEqual([]);
      // Kayan sayfanın sonunda hiçbir düğme ve alan şeridin altında kalmaz.
      const main = page.locator('main.tc-kabuk-icerik');
      if (!await main.evaluate((m) => m.hasAttribute('data-widget-altligi'))) return;
      await main.evaluate((m) => { m.scrollTo(0, m.scrollHeight); });
      await expect.poll(() => serit(page).evaluate((s) => {
        const k = s.getBoundingClientRect();
        return [...document.querySelectorAll<HTMLElement>('main :is(button, a, input, select)')].filter((d) => d.offsetParent !== null).filter((d) => {
          const r = d.getBoundingClientRect();
          return r.width > 0 && r.left < k.right && r.right > k.left && r.top < k.bottom && r.bottom > k.top;
        }).map((d) => d.textContent || d.getAttribute('aria-label'));
      })).toEqual([]);
    });
  }

  test('kaymayan sayfanın altındaki düğme şeridin altında kalmaz (P7)', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g360', 'telefonda şerit yok');
    await ac('/cnc-kurulum/yeni/hazirlik');
    await expect(serit(page)).toBeVisible();
    await expect(page.locator('.tc-ck-hz-eylem button').first()).toBeVisible();
    await expect.poll(() => page.locator('.tc-ck-hz-eylem button').evaluateAll((l) => l.filter((d) => {
      const r = d.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.tc-wg-serit') !== null;
    }).map((d) => d.textContent))).toEqual([]);
    // Sayfanın açılır listesi (--z-ust) şeridin üstünde açılır.
    expect(await serit(page).evaluate((s) => { const k = getComputedStyle(s); return Number(k.zIndex) < Number(k.getPropertyValue('--z-ust')); })).toBe(true);
  });

  test('sayfada yarım form varken tuşa basınca çıkış sorulur; "Burada kal" yazılanı tutar (P3)', async ({ page, ac }) => {
    await ac('/siparisler?yeni=1');
    const alan = page.getByLabel('Müşteri sipariş no');
    await alan.fill('ORN-0001');
    await panelAc(page);
    await panel(page).getByRole('group', { name: 'Pratik tuşlar' }).getByRole('link').first().click();
    const soru = page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' });
    await expect(soru).toBeVisible();
    await soru.getByRole('button', { name: 'Burada kal' }).click();
    await expect(alan).toHaveValue('ORN-0001');
    expect(new URL(page.url()).pathname).toBe('/siparisler');
  });

  test('Ana sayfada, tam ekranda ve kâğıtta panel yoktur; Okut penceresi üstünde açılır (T16)', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g360', 'telefonda şerit yok');
    await ac('/');
    await expect(page.locator('.tc-wg-serit, .tc-wg-panel')).toHaveCount(0);
    await ac('/stok');
    await panelAc(page);
    await page.getByRole('button', { name: /Okut/ }).first().click();
    const okut = page.locator('[aria-modal="true"]').last();
    await expect(okut).toBeVisible();
    expect(await panel(page).evaluate((p) => { const k = p.getBoundingClientRect(); return p.contains(document.elementFromPoint(k.left + k.width / 2, k.top + k.height / 2)); })).toBe(false);
    await page.keyboard.press('Escape');
    await expect(okut).toHaveCount(0);
    await panel(page).getByRole('button', { name: 'Küçült' }).click();
    await ac('/uretim-emirleri');
    await expect(serit(page)).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.tc-wg-serit')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await page.locator('.tc-kabuk').evaluate((k) => { k.setAttribute('data-tam-ekran', ''); });
    await expect(page.locator('.tc-wg-serit')).toBeHidden();
  });

  test('panel ve şerit açıkken ciddi erişilebilirlik ihlali yok', async ({ page, ac }) => {
    await ac('/uretim-emirleri');
    const tara = async (secici: string) => (await new AxeBuilder({ page }).include(secici).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze())
      .violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    if (!dar(page)) expect(await tara('.tc-wg-serit')).toEqual([]);
    await panelAc(page);
    expect(await tara('.tc-wg-panel')).toEqual([]);
    await panel(page).getByRole('button', { name: 'Düzenle', exact: true }).click();
    expect(await tara('.tc-wg-panel')).toEqual([]);
  });
});

// Her rolde ilk dört tuş yetkisinin olduğu sayfayı açar: reddedilen istek ve ana sayfaya dönüş olmaz (P1).
for (const hesap of ['ornek.planlama', 'ornek.satinalma', 'ornek.satis', 'ornek.depo', 'ornek.kalite', 'ornek.vardiya', 'ornek.mudur'] as const) {
  test.describe(hesap, () => {
    test.use({ hesap });
    test('pratik tuşlar doğru sayfayı reddedilmeden açar', async ({ page, ag, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'adresler genişliğe bağlı değil');
      await ac('/profil');
      await panelAc(page);
      const adresler = await panel(page).getByRole('group', { name: 'Pratik tuşlar' }).getByRole('link').evaluateAll((l) => l.map((a) => a.getAttribute('href') ?? ''));
      expect(adresler.length).toBeGreaterThanOrEqual(2);
      for (const adres of adresler) {
        await ac(adres);
        expect(new URL(page.url()).pathname, adres).toBe(new URL(adres, 'http://x').pathname);
        await expect(page.getByText(/yetkiniz yok|Sayfa bulunamadı/)).toHaveCount(0);
      }
      expect(ag.hatalar).toEqual([]);
      expect(ag.yazmalar).toEqual([]);
    });
  });
}
