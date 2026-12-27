import type { Locator } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4098 c, 4878: Urun ve rotalar sayfasinin ust alani revizyon satirinin icindedir (ayri ust kutu yok); kontroller tek yazi boyu ve
// tek kontrol boyu kullanir; 1280'de urun, revizyon ve eylemler ilk satirda, adiyla gorunen gorunumler ve ozet ikinci satirdadir; dar ekranda satir kartin disina tasmaz.
test.use({ hesap: 'ornek.yonetici' });

const yaziBoyu = (l: Locator) => l.evaluate((e) => getComputedStyle(e).fontSize);
const kutu = async (l: Locator) => {
  const k = await l.boundingBox();
  if (!k) throw new Error('kutu yok');
  return k;
};

test('urun ve rotalar ust alani iki satir, tek olcek ve hizali', async ({ page, ac }) => {
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  await expect(sema.locator('.tc-rr1-top')).toHaveCount(0);

  const genislik = page.viewportSize()?.width ?? 0;
  const dar = genislik < 768;
  const satir = sema.getByRole('toolbar', { name: 'Rota' });
  const revbar = sema.locator('.tc-rr1-revbar').first();
  const urun = satir.getByRole('button', { name: 'Şemadaki ürün' });
  const revSec = satir.locator('.tc-rr1-revsec');
  const gorunumDugme = satir.getByRole('group', { name: 'Görünüm' }).locator('button').first();
  const menu = satir.getByRole('button', { name: 'Rota işlemleri' });

  // Tek yazi boyu: secimler birbirine esit; genis ekranda gorunum dugmesiyle de esit (telefonda secimler 16 px'te kalir).
  const secimBoyu = await yaziBoyu(urun);
  expect(await yaziBoyu(revSec)).toBe(secimBoyu);
  if (!dar) expect(secimBoyu).toBe(await yaziBoyu(gorunumDugme));
  // Tek kontrol boyu: 2 px'ten fazla fark yok.
  const yukseklikler = await Promise.all([urun, revSec, gorunumDugme, menu].map(async (l) => (await kutu(l)).height));
  expect(Math.max(...yukseklikler) - Math.min(...yukseklikler)).toBeLessThanOrEqual(2);

  // Satir kartin icinde kalir (360 ve 360 %130'da tasma yok); revizyon okunur genislikte.
  const tasma = async () => {
    const r = await kutu(revbar);
    for (const l of [satir, urun, revSec, gorunumDugme, menu]) {
      const k = await kutu(l);
      expect(k.x + k.width).toBeLessThanOrEqual(r.x + r.width + 1);
    }
  };
  await tasma();
  expect((await kutu(revSec)).width).toBeGreaterThanOrEqual(120);

  const tekSatir = async (ogeler: Locator[]) => {
    const kutular = await Promise.all(ogeler.map(kutu));
    const orta = kutular.map((k) => k.y + k.height / 2);
    expect(Math.max(...orta) - Math.min(...orta)).toBeLessThanOrEqual(2);
  };
  // Tek satir sozu tek rotali urun icindir; baska testin ekledigi ikinci rota (FAI vb.) sekme getirir, satir sarabilir ama eylemler sagda kalir.
  const tekRota = (await sema.getByRole('group', { name: 'Ürünün rotaları' }).locator('button[aria-pressed]').count()) === 0;
  const ozet = satir.getByRole('group', { name: 'Rota özeti' });
  if (genislik >= 1280 && tekRota) {
    await tekSatir([urun, revSec, menu]);
    await tekSatir([gorunumDugme, ozet]);
  }
  for (const d of await satir.getByRole('group', { name: 'Görünüm' }).getByRole('button').all()) {
    expect((await d.innerText()).trim()).toBe(await d.getAttribute('aria-label'));
    expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  }

  // 4878 a: Duzenle ve Bitir dugmesi yoktur; satirda tek birincil dugme vardir.
  await expect(satir.getByRole('button', { name: /^(Düzenle|Bitir)$/ })).toHaveCount(0);
  await expect(satir.locator('.tc-dugme-birincil')).toHaveCount(1);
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

  // 6: siparis miktari yatay hatta sure seridinin ozetiyle ayni satirda, seridin icindedir.
  const serit = await kutu(sema.getByRole('region', { name: 'Süre şeridi' }));
  const siparis = await kutu(sema.getByLabel('Sipariş miktarı'));
  const ozet = await kutu(sema.locator('.tc-rr1-ss-ozet'));
  expect(siparis.y).toBeLessThan(ozet.y + ozet.height);
  expect(siparis.x + siparis.width).toBeLessThanOrEqual(serit.x + serit.width);
  // 5: genis ekranda eylem grubu rota satirinin sag kenarina yaslanir.
  if (!dar) {
    const sira = await kutu(sema.locator('[data-parca="rota-satiri"]'));
    const eylem = await kutu(sema.locator('[data-parca="rota-satiri"] > .tc-rr1-eylemgrup'));
    expect(sira.x + sira.width - (eylem.x + eylem.width)).toBeLessThanOrEqual(2);
  }
  // 3 (4521): rota basligi satiri yoktur; urun secici adi tek satirdadir.
  const ad = sema.getByRole('button', { name: 'Şemadaki ürün' });
  expect((await kutu(ad)).height).toBeLessThanOrEqual(2.5 * await satirBoyu(ad));

  // 1 ve 2: adim paneli.
  await sema.locator('[data-parca="R1"]').getByText('Torna (CNC)').first().click();
  const panel = sema.getByRole('complementary', { name: 'Düzenleme paneli' });
  // 4631: ikincil süreler Ayrıntı sekmesinin ızgarasındadır.
  const izgara = panel.locator('.tc-rr1-ayr').first();
  await izgara.scrollIntoViewIfNeeded();
  for (const alan of await izgara.locator('label.tc-rr1-alan:has(input)').all()) {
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
  // 4631 (kullanici 20:54): seyrek alanlar "Daha fazla" katindadir; kat acilinca gorunur. Temel satir ve izgaralarda her kutu ayni boydadir.
  await expect(panel.getByLabel('Çevrimde parça')).toBeHidden();
  await panel.locator('details.tc-rr1-fazla > summary').click();
  await expect(panel.getByLabel('Çevrimde parça')).toBeVisible();
  const boylar: number[] = [];
  const adlar: string[] = [];
  for (const k of await panel.locator(':is(.tc-rr1-temel, .tc-rr1-ayr) :is(select.tc-rr1-secim:not(.tc-rr1-birim), .tc-ksecici-dugme, .tc-rr1-alan-ic:has(.tc-rr1-birim))').all()) {
    if (!await k.isVisible()) continue;
    boylar.push(Math.round((await kutu(k)).height));
    adlar.push(`${await k.evaluate((e) => e.closest('.tc-rr1-alan')?.firstElementChild?.textContent ?? '')} ${String(boylar.at(-1))}`);
  }
  expect(Math.max(...boylar) - Math.min(...boylar), adlar.join(', ')).toBeLessThanOrEqual(2);
  // Nerede yapilir dugmeleri yanindaki secim kutulariyla ayni boyda (telefonda dokunma boyu).
  const ic = await kutu(panel.locator('.tc-rr1-depb').first());
  const secim = await kutu(panel.locator('select.tc-rr1-secim').first());
  expect(Math.abs(ic.height - secim.height)).toBeLessThanOrEqual(2);
  // 8-10: bolum basligi koyu ve kalin, salt okunur alan soluklasmaz. 4631: kunye yerine temel satir; ilk alan Operasyon.
  const stil = (l: Locator) => l.evaluate((e) => { const s = getComputedStyle(e); return { renk: s.color, kalin: Number(s.fontWeight), opak: s.opacity }; });
  // 4631: "Nerede yapilir" bolum degil, anahtarin yanindaki alan etiketidir; diger alan etiketleri gibi soluk yazilir.
  const bolum = await stil(panel.locator('.tc-rr1-isec:not(.tc-rr1-depbox) h4').first());
  expect(bolum.kalin).toBeGreaterThanOrEqual(700);
  await expect(panel.locator('[data-parca="temel-satir"] .tc-rr1-alan > span:first-child').first()).toHaveText('Operasyon');
  const kapali = panel.locator('select.tc-rr1-secim:disabled, input.tc-rr1-sayi:disabled').first();
  if (await kapali.count()) expect((await stil(kapali)).opak).toBe('1');
  // Salt okunur isaret kutusu tarayicinin gri kutusu degil (koyu cizilir).
  const kutuKapali = panel.locator('.tc-isaret input:disabled').first();
  if (await kutuKapali.count()) expect(await kutuKapali.evaluate((e) => getComputedStyle(e).appearance)).toBe('none');

  // 4: akis tablosunda operasyon adi kelime ortasindan bolunmez, kisalmaz.
  await gorunum.getByRole('button', { name: 'Akış tablosu' }).click();
  // Tabloda siparis miktari kutusu miktar secimiyle ayni satirda.
  const miktar = await kutu(sema.getByRole('group', { name: 'Gösterilen miktar' }));
  expect(Math.abs(ortaY(miktar) - ortaY(await kutu(sema.getByLabel('Sipariş miktarı'))))).toBeLessThanOrEqual(miktar.height / 2);
  const opAd = sema.locator('.tc-rr1-at-ad').first();
  await expect(opAd).toBeVisible();
  expect(await opAd.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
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

// 4878 a: ilk degisiklik taslagi acar, bant cikar ve satir tasmaz; geri alinca taslak silinir.
test('4521, 4878 ilk degisiklik taslak acar, geri alinca taslak kalmaz', async ({ page, ac }) => {
  const genislik = page.viewportSize()?.width ?? 0;
  test.skip(genislik >= 768 && genislik < 1280, 'yururlukte rotali ornek urun yalniz iki olcuye yeter');
  const yazilan: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/rota\/(urunler|revizyonlar)\//.test(r.url())) yazilan.push(r.url().replace(/.*\//, '')); });
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  // Olculer ayni veritabaninda birlikte kosar: her olcu kendi ornek urununu degistirir; ilk urun diger testlerindir.
  const kod = genislik < 768 ? 'MM-ORN-00002' : 'MM-ORN-00003';
  await sema.getByRole('button', { name: 'Şemadaki ürün' }).click();
  await page.getByRole('combobox').last().fill(kod);
  await page.getByRole('option', { name: new RegExp(kod) }).first().click();
  await sema.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Yatay hat' }).click();
  await sema.locator('[data-hk]').first().click();
  const islem = page.getByLabel(/^İşlem \//).first();
  const eski = await islem.inputValue();
  await islem.fill('27');
  await islem.press('Enter');
  const bant = sema.locator('[data-parca="taslak-bandi"]');
  await expect(bant).toContainText(/taslağı açıldı/);
  await expect.poll(() => yazilan.at(-1)).toBe('kaydet');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  const r = await kutu(sema.locator('.tc-rr1-revbar').first());
  for (const d of await bant.getByRole('button').all()) {
    const k = await kutu(d);
    expect(k.x + k.width).toBeLessThanOrEqual(r.x + r.width + 1);
  }
  // 4521: 1280'de urun ile ana eylem (Onaya gonder) ayni satirdadir.
  if (genislik >= 1280) {
    const cubuk = sema.getByRole('toolbar', { name: 'Rota' });
    // İkisi aynı anda ölçülür: taslak açılınca gelen durum satırı sayfayı kaydırır, ayrı ölçümde iki kutu farklı ana aittir.
    const ana = await cubuk.getByRole('button', { name: 'Onaya gönder' }).elementHandle();
    const fark = await cubuk.getByRole('button', { name: 'Şemadaki ürün' }).evaluate((u, a) => {
      const orta = (e: Element) => { const k = e.getBoundingClientRect(); return k.y + k.height / 2; };
      return a ? Math.abs(orta(u) - orta(a)) : null;
    }, ana);
    expect(fark).not.toBeNull();
    expect(fark).toBeLessThanOrEqual(2);
  }
  await bant.getByRole('button', { name: 'Geri al' }).click();
  await expect(bant).toHaveCount(0);
  await expect(islem).toHaveValue(eski);
  expect(yazilan).toEqual(['taslak-ac', 'kaydet', 'iptal']);
});

// 5358: hattin ustunde tek operasyon kutusu; sure seridi butun hatti gosterir ve hatti gezdirir. Istasyon ve sureler panelin temel satirindadir.
test('5358 operasyon kutusu ve sure seridi: sigar, adima dokununca hat o adima kayar', async ({ page, ac }) => {
  const genislik = page.viewportSize()?.width ?? 0;
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  await sema.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Yatay hat' }).click();
  const ekleme = sema.getByRole('group', { name: 'Operasyon ekleme' });
  await expect(ekleme).toBeVisible();
  await expect(sema.getByRole('combobox', { name: 'Operasyon ekle' })).toHaveCount(1);
  // Secim yokken duzenleme alani yer tutmaz.
  await expect(sema.getByRole('complementary', { name: 'Düzenleme paneli' })).toHaveCount(0);
  const dilimler = sema.getByRole('listbox', { name: /Adımlar/ }).getByRole('option');
  await expect(dilimler).toHaveCount(await sema.locator('[data-hk]').count());
  await dilimler.last().click();
  await expect(sema.locator('[data-hk]').last()).toHaveAttribute('aria-pressed', 'true');
  await expect(sema.locator('[data-hk]').last()).toBeInViewport({ ratio: 0.5 });
  await sema.locator('[data-hk]').first().click();
  await expect(sema.locator('[data-parca="hizli-satir"]')).toHaveCount(0);
  await expect(sema.locator('[data-parca="temel-satir"]').getByLabel('İstasyon')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  // 4631: ipucu cikan alan (ayarci yeni isaretli) kutusu satirdaki diger kutularla ayni ustte kalir.
  const panel = sema.getByRole('complementary', { name: 'Düzenleme paneli' });
  await panel.getByRole('tab', { name: /^Ayrıntı/ }).click();
  const ayarci = panel.getByRole('checkbox', { name: 'Ayarcı gerekir' });
  if (await ayarci.isChecked()) await ayarci.click();
  await ayarci.click();
  await expect(panel.getByText('Ayar süresini yazın.')).toBeVisible();
  const ayarUst = (await kutu(panel.locator('.tc-rr1-ayr .tc-rr1-alan-ic:has(input[aria-label="Ayar / parti"])'))).y;
  const makineUst = (await kutu(panel.locator('.tc-rr1-ayr select[aria-label="Makine"]'))).y;
  // 1024 altinda izgara iki sutundur; Ayar / parti alt satira iner, ayni satirda Makine yoktur.
  if (genislik >= 1024) expect(Math.abs(ayarUst - makineUst)).toBeLessThanOrEqual(2);
  await ayarci.click();
  // Temel satir ve Ayrinti (ayarci kapali, uc alan) ayni sutun sayisindadir (auto-fit bos sutunu 0 px'e indirir; 0 px sutun sayilmaz): alanlar iki satirda alt alta hizalanir.
  const sutun = (l: Locator) => l.evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').filter((x) => parseFloat(x) > 0).length);
  expect(await sutun(panel.locator('[data-parca="ayrinti"]'))).toBe(await sutun(panel.locator('[data-parca="temel-satir"]')));
  const e = await kutu(ekleme);
  const kap = await kutu(sema.locator('[data-parca="R1"]'));
  expect(e.x + e.width).toBeLessThanOrEqual(kap.x + kap.width + 1);
  // Kapat dugmesi panelin icinde kalir.
  const p = await kutu(panel);
  const kapat = await kutu(panel.locator('.tc-rr1-insp-hd').getByRole('button', { name: /kapat/i }));
  expect(kapat.x + kapat.width).toBeLessThanOrEqual(p.x + p.width);
});

// Genis ekranda duzenleme alani hattin yaninda dardir; bes sekme de kaydirmadan gorunur.
test('5358 1600 genislikte yandaki panelin bes sekmesi de gorunur', async ({ page, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1280, 'yandaki panel yalniz genis ekranda');
  await page.setViewportSize({ width: 1600, height: 900 });
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  await sema.locator('.tc-rr1-hk').first().click();
  const sekmeler = sema.getByRole('tablist', { name: 'Adım bölümleri' });
  await expect(sekmeler).toBeVisible();
  const hat = await kutu(sema.locator('.tc-rr1-hat'));
  const cerceve = await kutu(sekmeler);
  expect(cerceve.x).toBeGreaterThanOrEqual(hat.x + hat.width);
  const hepsi = await sekmeler.getByRole('tab').all();
  expect(hepsi).toHaveLength(5);
  for (const x of hepsi) {
    const k = await kutu(x);
    expect(k.x).toBeGreaterThanOrEqual(cerceve.x - 1);
    expect(k.x + k.width).toBeLessThanOrEqual(cerceve.x + cerceve.width + 1);
  }
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

// 4688: liste kutunun altinda acilir (telefonda yer yoksa ustunde), kutuyu ortmez, sayfayi
// tasirmaz, panelin ustundedir; yazinca suzulur ve bulunan satirin adi kesilmeden okunur. Hicbir sey eklenmez, taslak degismez.
test('4688 operasyon listesi kutunun altinda acilir, aranan operasyon kaydirmadan okunur', async ({ page, ac }) => {
  const genislik = page.viewportSize()?.width ?? 0;
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  await sema.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Yatay hat' }).click();
  await sema.locator('[data-hk]').first().click();
  const dugme = sema.getByRole('combobox', { name: 'Operasyon ekle' });
  await dugme.click();
  const liste = page.locator('[data-parca="operasyon-listesi"]');
  await expect(liste).toBeVisible();
  const boy = page.viewportSize()?.height ?? 0;
  // Alcak pencerede liste sigmaz: yukari kayip dugmeyi ortmek yerine altinda kalir ve kendi icinde kayar.
  if (genislik >= 768) await page.setViewportSize({ width: genislik, height: 640 });
  const d = await kutu(sema.locator('.tc-rr1-opk-kutu'));
  const l = await kutu(liste);
  if (genislik >= 768) {
    expect(l.y + l.height).toBeLessThanOrEqual(640);
    expect(l.y).toBeGreaterThanOrEqual(d.y + d.height - 1);
    expect(Math.abs(l.x - d.x)).toBeLessThanOrEqual(2);
  }
  expect(l.x + l.width).toBeLessThanOrEqual(genislik);
  await page.setViewportSize({ width: genislik, height: boy });
  await dugme.fill('ÇİNKO');
  const satirlar = liste.getByRole('option');
  await expect(satirlar.first()).toContainText(/çinko/i);
  for (const satir of await satirlar.all()) {
    await expect(satir).toBeInViewport({ ratio: 1 });
    // Satir gercekten ustte: ortasindaki oge kendisidir (altindaki duzenleme paneli ortmez) ve adi "..." ile kesilmez.
    expect(await satir.evaluate((e) => { const b = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); })).toBe(true);
    expect(await satir.locator('b').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  }
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  // Ilk Esc yaziyi siler, ikincisi listeyi kapatir.
  await dugme.press('Escape');
  await expect(dugme).toHaveValue('');
  await dugme.press('Escape');
  await expect(liste).toHaveCount(0);
});

// 4878: "/" genis urun secimini acar, secim tasmaz. Taslak degismez.
test('4878 "/" urun secimini acar, liste ekrana sigar', async ({ page, ac }) => {
  const genislik = page.viewportSize()?.width ?? 0;
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('/');
  const ara = page.getByRole('combobox', { name: 'Şemadaki ürün ara' });
  await expect(ara).toBeFocused();
  const k = await kutu(page.locator('.tc-rr1-urunsec'));
  expect(k.x).toBeGreaterThanOrEqual(0);
  expect(k.x + k.width).toBeLessThanOrEqual(genislik);
  if (genislik >= 1280) expect(k.width).toBeGreaterThanOrEqual(genislik * 0.5);
  // Sozcukler hangi sirayla yazilirsa yazilsin bulunur.
  await ara.fill('00003 mm-orn');
  await expect(page.getByRole('option', { name: /MM-ORN-00003/ })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(sema.getByRole('button', { name: 'Şemadaki ürün' })).toBeFocused();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

// 4878: menu sigmayinca kayar; satirlar ezilip ust uste binmez (dusuk pencere uzun listeyi verir).
test('4878 uzun menude satirlar ezilmez', async ({ page, ac }) => {
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  await page.setViewportSize({ width: 360, height: 320 });
  await page.addStyleTag({ content: 'html { font-size: 130%; }' });
  await sema.getByRole('button', { name: 'Rota işlemleri' }).click();
  const menu = page.getByRole('menu', { name: 'Rota işlemleri' });
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeGreaterThan(0);
  for (const oge of await menu.getByRole('menuitem').all()) {
    expect(await oge.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
  }
});

// 4878-3: adim tablosu. Yazma yok: imlec gezer, adimlar yalniz ekranda isaretlenir; acilistaki urunun adim sayisi ornek veriye baglidir.
test('4878 adim tablosu yogun, Enter alt satira gecer, isaretliler birlikte degisir', async ({ page, ac }) => {
  const en = page.viewportSize()?.width ?? 0;
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  await sema.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Akış tablosu' }).click();
  const tablo = sema.getByRole('region', { name: / rotası$/ }).first();
  const satirlar = tablo.locator('tbody tr');
  await expect(satirlar.nth(1)).toBeVisible();
  const adet = await satirlar.count();
  const boylar = await satirlar.evaluateAll((l) => l.map((x) => x.getBoundingClientRect().height).sort((a, b) => a - b));
  expect(boylar[Math.floor((adet - 1) / 2)]).toBeLessThanOrEqual(en >= 1280 ? 40 : en >= 768 ? 56 : 150);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

  const hazirlik = tablo.getByLabel(/^OP \d+ Hazırlık dk$/);
  await hazirlik.first().focus();
  await page.keyboard.press('Enter');
  await expect(hazirlik.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(hazirlik.first()).toBeFocused();

  // Satirda olmayan alanlar paneldedir: panel her olcude secili satirdan acilir ve ekrana sigar.
  await tablo.locator('.tc-rr1-at-ad').first().click();
  await tablo.getByRole('button', { name: /^OP \d+ ayrıntısı$/ }).click();
  const sekme = sema.getByRole('tab', { name: /^Malzeme/ });
  await expect(sekme).toBeInViewport();
  await sema.getByRole('button', { name: 'Paneli kapat' }).first().click();
  await expect(sekme).toBeHidden();

  const isaretler = tablo.getByLabel(/^OP \d+ işaretle$/);
  await isaretler.first().click();
  await isaretler.last().click({ modifiers: ['Shift'] });
  const cubuk = tablo.getByRole('group', { name: 'İşaretli adımlar' });
  await expect(cubuk).toContainText(`${adet} adım işaretli`);
  if (en < 768) await cubuk.getByRole('button', { name: 'Değiştir' }).click();
  await expect(cubuk.getByLabel('Toplu istasyon')).toBeVisible();
  // Tablonun sonuna kaydirinca cubuk gorunur kalir.
  await satirlar.last().scrollIntoViewIfNeeded();
  await expect(cubuk.getByRole('button', { name: 'Uygula' })).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await cubuk.getByRole('button', { name: 'İşareti kaldır' }).click();
  await expect(cubuk).toHaveCount(0);
});

// 4878 hizli ekleme: operasyon ve sureler tek kutuya yazilir, kutu acik ve ekranda kalir. Yazma tarayicida durdurulur, ornek veri degismez.
test('4878 hizli ekleme', async ({ page, ac }) => {
  await page.route(/\/api\/rota\/(urunler|revizyonlar)\//, (y) => (y.request().method() === 'POST' ? undefined : y.continue()));
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  await sema.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Akış tablosu' }).click();
  const satirlar = sema.locator('tr[data-adim]');
  const ilk = await satirlar.count();
  const alan = sema.getByRole('combobox', { name: 'Hızlı adım ekle' }).first();
  await alan.fill('TRN 30 5');
  const liste = page.getByRole('listbox', { name: 'Operasyon önerileri' });
  await expect(liste).toBeVisible();
  const k = await kutu(liste);
  const genislik = page.viewportSize()?.width ?? 0;
  expect(k.x >= 0 && k.x + k.width <= genislik).toBe(true);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  for (let i = 1; i <= 3; i++) {
    await alan.fill(`TRN 30 ${String(i)}`);
    await alan.press('Enter');
    await expect(satirlar).toHaveCount(ilk + i);
    await expect(alan).toHaveValue('');
    await expect(alan).toBeFocused();
    await expect(alan).toBeInViewport();
  }
  await expect(satirlar.nth(ilk + 2).locator('[data-alan="proc"]')).toHaveValue('3');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

// 4878 baska urunden adim alma: pencere ekrana sigar, isaretli adimlar rotaya girer. Yazma tarayicida durdurulur, ornek veri degismez.
test('4878 baska urunden adim al', async ({ page, ac }) => {
  await page.route(/\/api\/rota\/(urunler|revizyonlar)\//, (y) => (y.request().method() === 'POST' ? undefined : y.continue()));
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  await sema.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Akış tablosu' }).click();
  const satirlar = sema.locator('tr[data-adim]');
  const ilk = await satirlar.count();
  await sema.getByRole('button', { name: 'Şablon ya da üründen ekle' }).first().click();
  const p = page.getByRole('dialog', { name: 'Şablon ya da üründen ekle' });
  await p.getByRole('button', { name: /^Ürün rotaları/ }).click();
  const secimler = p.getByRole('radiogroup', { name: 'Şablonlar ve ürün rotaları' }).getByRole('radio');
  // Urun satirlari ezilmez: icerik satirin icinde kalir.
  for (const x of await secimler.all()) expect(await x.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  const alinan = await p.getByRole('list').last().getByRole('checkbox', { checked: true }).count();
  await p.getByRole('list').last().getByRole('checkbox', { checked: true }).first().click();
  await p.getByRole('button', { name: `${String(alinan - 1)} adımı ekle` }).click();
  await expect(p).toHaveCount(0);
  await expect(satirlar).toHaveCount(ilk + alinan - 1);
});
