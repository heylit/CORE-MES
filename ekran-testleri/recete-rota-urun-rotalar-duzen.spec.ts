import type { Locator } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4098 c: Urun ve rotalar sayfasinda ust alan, rota sekmeleri ve revizyon cubugu tek yazi boyu ve tek kontrol boyu kullanir;
// ust alan panelle ayni cercevededir, kenarlar hizalidir; dar ekranda gorunum ve eylem dugmeleri tam genisliktir.
test.use({ hesap: 'ornek.yonetici' });

const yaziBoyu = (l: Locator) => l.evaluate((e) => getComputedStyle(e).fontSize);
const kutu = async (l: Locator) => {
  const k = await l.boundingBox();
  if (!k) throw new Error('kutu yok');
  return k;
};

test('urun ve rotalar ust alani tek olcek ve hizali', async ({ page, ac }) => {
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });

  // 4358: urun secici aranabilir listedir; dugmesi ayni olcuyu tasir.
  const urun = sema.getByRole('button', { name: 'Şemadaki ürün' });
  const gorunum = sema.getByRole('group', { name: 'Görünüm' }).or(sema.locator('.tc-rr1-seg[aria-label="Görünüm"]')).first();
  const gorunumDugme = gorunum.locator('button').first();
  const rotaSekme = sema.locator('.tc-rr1-rotasekme').first();
  const revSec = sema.locator('.tc-rr1-revsec').first();
  const ust = sema.locator('.tc-rr1-top').first();
  const revbar = sema.locator('.tc-rr1-revbar').first();
  await expect(rotaSekme).toBeVisible();
  await expect(revSec).toBeVisible();

  // Tek yazi boyu: gorunum dugmesi ve rota sekmesi ayni boyda; genis ekranda secimler de ayni boyda. Telefonda secimler
  // ortak alan kuralindaki 16 px'te kalir (odaklaninca sayfa buyumesin), birbirine esittir.
  const dar = (page.viewportSize()?.width ?? 0) < 768;
  const boy = await yaziBoyu(gorunumDugme);
  expect(await yaziBoyu(rotaSekme)).toBe(boy);
  const secimBoyu = await yaziBoyu(urun);
  expect(await yaziBoyu(revSec)).toBe(secimBoyu);
  if (!dar) expect(secimBoyu).toBe(boy);

  // Tek kontrol boyu: ayni olcuyu tasiyan kontroller arasinda 2 px'ten fazla fark yok.
  const yukseklikler = await Promise.all([urun, gorunumDugme, rotaSekme, revSec].map(async (l) => (await kutu(l)).height));
  expect(Math.max(...yukseklikler) - Math.min(...yukseklikler)).toBeLessThanOrEqual(2);

  // Ust alan kart icinde ve sol/sag kenarlari revizyon cubuguyla hizali.
  expect(await ust.evaluate((e) => getComputedStyle(e).borderTopStyle)).toBe('solid');
  const u = await kutu(ust);
  const r = await kutu(revbar);
  expect(Math.abs(u.x - r.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(u.x + u.width - (r.x + r.width))).toBeLessThanOrEqual(1);

  if (dar) {
    // Dar ekranda gorunum secimi ve revizyon secimi ust alanin ic genisligini doldurur.
    const ic = await ust.evaluate((e) => {
      const s = getComputedStyle(e);
      return e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    });
    expect((await kutu(gorunum)).width).toBeGreaterThanOrEqual(ic - 2);
    expect((await kutu(revSec)).width).toBeGreaterThan((await kutu(revbar)).width * 0.8);
  } else if ((page.viewportSize()?.width ?? 0) >= 1280) {
    // Genis ekranda rota sekmesi ve revizyon secimi ayni satirda; 768'de rota sayisina gore alta inebilir.
    const s = await kutu(rotaSekme);
    const v = await kutu(revSec);
    expect(Math.abs(s.y + s.height / 2 - (v.y + v.height / 2))).toBeLessThanOrEqual(s.height);
  }
});

// 4353: Recete ve Rota gorunum toparlamasi. Olculer piksel sabiti degil, ogenin kendi satir yuksekligi ve komsu denetimidir.
const ortaY = (k: { y: number; height: number }) => k.y + k.height / 2;
const satirBoyu = (l: Locator) => l.evaluate((e) => {
  const s = getComputedStyle(e);
  return s.lineHeight === 'normal' ? parseFloat(s.fontSize) * 1.2 : parseFloat(s.lineHeight);
});

test('4353 urun ve rotalar hiza ve yazi', async ({ page, ac }) => {
  test.setTimeout(90_000);
  const genislik = page.viewportSize()?.width ?? 0;
  const dar = genislik < 768;
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  const gorunum = sema.getByRole('group', { name: 'Görünüm' });
  await gorunum.getByRole('button', { name: 'Yatay hat' }).click();

  // 6: siparis miktari kutusu miktar secimiyle ayni satirda.
  const miktar = await kutu(sema.getByRole('group', { name: 'Gösterilen miktar' }));
  const siparis = await kutu(sema.getByLabel('Sipariş miktarı'));
  expect(Math.abs(ortaY(miktar) - ortaY(siparis))).toBeLessThanOrEqual(miktar.height / 2);
  // 5: genis ekranda eylem grubu ust satirin sag kenarina yaslanir.
  if (!dar) {
    const sira = await kutu(sema.locator('[data-parca="ust-kimlik"]'));
    const eylem = await kutu(sema.locator('[data-parca="ust-kimlik"] > .tc-rr1-eylemgrup'));
    expect(sira.x + sira.width - (eylem.x + eylem.width)).toBeLessThanOrEqual(2);
  }
  // 3: rota basligi adi tek satir, revizyon rozeti gorunur.
  const ad = sema.locator('.tc-rr1-hat-bas .tc-rr1-rhd-ad');
  expect((await kutu(ad)).height).toBeLessThanOrEqual(1.5 * await satirBoyu(ad));
  await expect(sema.locator('.tc-rr1-hat-bas .tc-rr1-rvchip').first()).toBeVisible();

  // 1 ve 2: adim paneli.
  await sema.locator('[data-parca="R1"]').getByText('Torna (CNC)').first().click();
  const panel = sema.getByRole('complementary', { name: 'Düzenleme paneli' });
  const izgara = panel.locator('.tc-rr1-sure4').first();
  await izgara.scrollIntoViewIfNeeded();
  for (const alan of await izgara.locator('label.tc-rr1-alan').all()) {
    const a = await kutu(alan);
    const kutuIc = await kutu(alan.locator('input'));
    const birim = alan.locator('.tc-rr1-birim');
    if (await birim.count()) {
      // 4366: sure alaninda kutu ve birim secici birlikte alani doldurur: kutu sola, secici saga yaslanir; kutu seciciden dar kalmaz.
      const b = await kutu(birim);
      expect(kutuIc.x).toBeLessThanOrEqual(a.x + 1);
      expect(b.x + b.width).toBeGreaterThanOrEqual(a.x + a.width - 1);
      expect(kutuIc.width).toBeGreaterThanOrEqual(b.width);
    } else {
      expect(kutuIc.width).toBeGreaterThanOrEqual(a.width - 1);
    }
  }
  await expect(izgara.getByLabel('Çevrimde parça')).toBeVisible();
  // Nerede yapilir dugmeleri yanindaki secim kutulariyla ayni boyda (telefonda dokunma boyu).
  const ic = await kutu(panel.locator('.tc-rr1-depb').first());
  const secim = await kutu(panel.locator('select.tc-rr1-secim').first());
  expect(Math.abs(ic.height - secim.height)).toBeLessThanOrEqual(2);
  // 8-10: bolum basligi koyu ve kalin (kunye degeriyle ayni murekkep), salt okunur alan soluklasmaz, kunye etiketli.
  const stil = (l: Locator) => l.evaluate((e) => { const s = getComputedStyle(e); return { renk: s.color, kalin: Number(s.fontWeight), opak: s.opacity }; });
  const deger = await stil(panel.locator('.tc-rr1-kunye dd').first());
  const bolum = await stil(panel.locator('.tc-rr1-isec h4').first());
  expect(bolum.renk).toBe(deger.renk);
  expect(bolum.kalin).toBeGreaterThanOrEqual(700);
  await expect(panel.locator('.tc-rr1-kunye dt').first()).toHaveText('Operasyon');
  const kapali = panel.locator('select.tc-rr1-secim:disabled, input.tc-rr1-sayi:disabled').first();
  if (await kapali.count()) expect((await stil(kapali)).opak).toBe('1');
  // Etiketler tek bicim: kunye etiketi, Girdi/Cikti etiketi ve form alani etiketi ayni boy ve kalinlikta.
  const etiketBicimi = (l: Locator) => l.evaluate((e) => { const s = getComputedStyle(e); return `${s.fontSize} ${s.fontWeight}`; });
  const formEtiketi = await etiketBicimi(panel.locator('.tc-rr1-alan > span:first-child').first());
  expect(await etiketBicimi(panel.locator('.tc-rr1-kunye dt').first())).toBe(formEtiketi);
  expect(await etiketBicimi(panel.locator('.tc-rr1-adimoz-k small').first())).toBe(formEtiketi);
  // Salt okunur isaret kutusu tarayicinin gri kutusu degil (koyu cizilir).
  const kutuKapali = panel.locator('.tc-isaret input:disabled').first();
  if (await kutuKapali.count()) expect(await kutuKapali.evaluate((e) => getComputedStyle(e).appearance)).toBe('none');

  // 4: akis tablosunda giren kodu kisalmaz.
  await gorunum.getByRole('button', { name: 'Akış tablosu' }).click();
  const kod = sema.locator('.tc-rr1-fc-in .tc-rr1-fct b').first();
  await expect(kod).toBeVisible();
  expect(await kod.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await gorunum.getByRole('button', { name: 'Yatay hat' }).click();
  if (dar) expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

  // 7: Sureler'de operasyon secimi ile menu dugmesi ayni satirda (telefonda secim tam genislik, alt satira iner).
  await ac('/recete-rota/sureler');
  const opSecim = page.locator('select.tc-rr2-girdi[aria-label="Operasyon"]');
  await expect(opSecim).toBeVisible({ timeout: 30_000 });
  const sag = page.locator('.tc-tablo-arac-sag', { has: opSecim });
  const op = await kutu(opSecim);
  const menu = await kutu(sag.getByLabel('Tablo seçenekleri').first());
  if (!dar) expect(Math.abs(ortaY(op) - ortaY(menu))).toBeLessThanOrEqual(op.height / 2);
});

// 4358-2: urun secici yazarak aranir; Rota listesi dugmesi seciciyle ayni satirda, telefonda yalniz simge; tasma yok.
test('4358 urun secici ve rota listesi', async ({ page, ac }) => {
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  const secici = sema.getByRole('button', { name: 'Şemadaki ürün' });
  await expect(secici).toBeVisible({ timeout: 30_000 });
  const liste = sema.getByRole('button', { name: 'Rota listesi' });
  const s = await kutu(secici);
  const l = await kutu(liste);
  expect(Math.abs(ortaY(s) - ortaY(l))).toBeLessThanOrEqual(s.height / 2);
  expect(s.width).toBeGreaterThan(l.width);
  await secici.click();
  await page.getByRole('combobox', { name: 'Şemadaki ürün ara' }).fill('ORN-00002');
  await expect(page.getByRole('listbox', { name: 'Şemadaki ürün' }).getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Escape');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await liste.click();
  await expect(sema.getByRole('region', { name: 'Ürün listesi' })).toBeVisible();
});
