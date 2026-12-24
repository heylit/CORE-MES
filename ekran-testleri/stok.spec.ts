import { expect, test, YAZI_130 } from './ortak.ts';

// Kaynak: kayit/stok/ozellikler.md:71 (Durum ve teslim paneli sekmeleri kesilmez).
test.use({ hesap: 'ornek.depo' });

// 3911 b: Durum süzgeci Stok Merkezi ızgarasının görünüm sekmesidir (sayısıyla); sekmeler tek satırda yana kayar, her sekme
// kaydırınca görünür, hiçbiri kesik kalmaz.
test('Malzemeler: Durum görünüm sekmelerinin hepsi görünür', async ({ page, ag, ac }) => {
  await ac('/stok/malzemeler');
  const grup = page.getByRole('group', { name: 'Malzeme stokları görünümleri' });
  await expect(grup).toBeVisible();
  const genislik = page.viewportSize()?.width ?? 0;
  const sekmeler = grup.getByRole('button');
  expect(await sekmeler.count()).toBeGreaterThan(1);
  for (const c of await sekmeler.all()) {
    await c.scrollIntoViewIfNeeded();
    const k = await c.boundingBox();
    expect(k, `${await c.innerText()} sekmesi çizilmedi`).not.toBeNull();
    if (k === null) continue;
    expect(k.x, `${await c.innerText()} sekmesi solda kesik`).toBeGreaterThanOrEqual(0);
    expect(k.x + k.width, `${await c.innerText()} sekmesi kaydırınca da sağda kesik`).toBeLessThanOrEqual(genislik);
  }
  await expect(sekmeler.filter({ hasText: 'Tümü' })).toHaveAttribute('aria-pressed', 'true');
  expect(ag.hatalar).toEqual([]);
});

// 4600: Yapılanlar tek tablo; iş görünüm sekmesi, günler grup başlığı. Telefonda iki gün yan yana, sayfa taşmaz.
test('Yapılanlar: iş görünüm sekmeleri ve tek tablo; telefonda günler yan yana, sayfa taşmaz', async ({ page, ag, ac }) => {
  await ac('/stok/hareketler');
  const grup = page.getByRole('group', { name: 'Yapılan depo işleri görünümleri' });
  await expect(grup.getByRole('button', { name: 'Tümü' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('table', { name: 'Yapılan depo işleri' })).toHaveCount(1);
  await expect(page.getByRole('combobox', { name: 'Kaynak' })).toHaveCount(0);
  if ((page.viewportSize()?.width ?? 0) < 768) {
    const ust = await Promise.all(['Başlangıç', 'Bitiş'].map(async (ad) => (await page.getByLabel(ad, { exact: true }).boundingBox())?.y ?? -1));
    expect(Math.abs((ust[0] ?? 0) - (ust[1] ?? 1)), 'Başlangıç ve Bitiş aynı satırda').toBeLessThanOrEqual(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('Okut paneli: kamera önce, kutucuklar görünür ve ekranlarını açar', async ({ page, ag, ac }) => {
  await ac('/stok');
  await page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first().click();
  // 4868: depocunun paneli Götürülecek ile açılır; okuyucunun tamamı ve modlar "Diğer"dedir.
  await page.getByRole('dialog', { name: 'Götürülecek' }).getByRole('button', { name: /^Diğer/ }).click();
  const panel = page.getByRole('dialog', { name: 'Okut' });
  await expect(panel).toBeVisible();
  // 372 a, 809: ayrı QR tuşu yok; okuyucu kutucuklardan önce görünür. 3339 a: geniş ekranda okuyucu solda, sepet bölmesi sağda,
  // kutucuklar altta; dar ekranda kutucuklar okuyucunun altında, sepet (doluysa) altta sabit çubuk.
  await expect(page.getByRole('button', { name: 'QR okut', exact: true })).toHaveCount(0);
  const kod = panel.getByRole('textbox', { name: /Kod/ }).first();
  await expect(kod).toBeVisible();
  const gelen = panel.getByRole('button', { name: /^Gelecek/ });
  expect(await kod.evaluate((el, s) => s !== null && Boolean(el.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING), await gelen.elementHandle()),
    'okuyucu belge sırasında kutucuklardan önce').toBe(true);
  const [k, s] = [await kod.boundingBox(), await gelen.boundingBox()];
  expect(k !== null && s !== null && k.y + k.height <= s.y, 'okuyucu kutucukların üstünde').toBe(true);
  // 4562: gezinme her genişlikte panelin dibinde. 4868: depocuda üç düğme.
  const gezinme = panel.getByRole('navigation', { name: 'Okut görünümleri' });
  await expect(gezinme.getByRole('button')).toHaveCount(3);
  const g = await gezinme.boundingBox();
  expect(k !== null && g !== null && k.y + k.height <= g.y, 'gezinme okuyucunun altında').toBe(true);
  expect(await panel.evaluate((e) => e.scrollWidth - e.clientWidth), 'panel yana taşmaz').toBeLessThanOrEqual(0);
  // Depocuda çubuk depo işidir (4843, 4868); az kullanılan ekranlar "Diğer"in düğmeleridir.
  for (const [ad, baslik] of [[/^Benden istenenler/, 'Benden istenenler'], [/^Gelecek/, 'Gelecek'], [/^Gönderdiklerim/, 'Gönderdiklerim'], [/^Malzeme iste$/, 'Malzeme iste'], [/^Başka yere teslim et$/, 'Elimdekiler']] as const) {
    await panel.getByRole('button', { name: ad }).click();
    await expect(page.getByRole('dialog', { name: baslik })).toBeVisible();
    await page.getByRole('navigation', { name: 'Okut görünümleri' }).getByRole('button', { name: /^Diğer/ }).click();
  }
  expect(ag.hatalar, 'depocu yetkisiz istek göndermez (statü listesi 403 düzeldi)').toEqual([]);
  expect(ag.yazmalar, 'paneli açmak ve sekme değiştirmek yazmaz').toEqual([]);
});

// DataMatrix geçişi (dilim 1): özet kod (CM1) okutulup sunucuya ulaşılamazsa etiketin kendi bilgisi Türkçe alan adlarıyla, "Çevrimdışı bilgi"
// başlığıyla görünür; üç genişlikte taşmaz. Ağ kesintisi isteği düşürerek benzetilir.
test('Okut paneli: özet kodda sunucuya ulaşılamazsa çevrimdışı bilgi okunur ve taşmaz', async ({ page, ac }) => {
  await page.route('**/api/stok/teslim-kutusu/kod-coz**', (r) => r.abort('failed'));
  await ac('/stok');
  await page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first().click();
  // 4868: depocunun paneli Götürülecek ile açılır; okuyucunun tamamı ve modlar "Diğer"dedir.
  await page.getByRole('dialog', { name: 'Götürülecek' }).getByRole('button', { name: /^Diğer/ }).click();
  const panel = page.getByRole('dialog', { name: 'Okut' });
  await expect(panel).toBeVisible();
  await panel.getByRole('textbox', { name: /Kod/ }).first().fill('CM1/LOT:ORN-LT-2041/TPN:ORN-TPN-77812/DKM:ORN-DKM-5531/SRT:ORN-SRT-310/SKT:270527/MK:ORN-MK-0045/GT:261118/TDR:ORN-TD-07/DRM:KBK/BT:261122');
  await panel.getByRole('button', { name: 'Bul' }).first().click();
  const bant = panel.getByText(/Çevrimdışı bilgi · basım 22\.11\.2026 · güncel olmayabilir/);
  await expect(bant).toBeVisible();
  for (const ad of ['Tedarikçi lotu', 'Döküm no', 'Sertifika no', 'Son kullanma', 'Mal kabul no', 'Giriş tarihi', 'Tedarikçi', 'Durum']) await expect(panel.getByText(ad, { exact: true })).toBeVisible();
  await expect(panel.getByText('Karar bekliyor')).toBeVisible();
  await expect(panel.getByText('doğrulanmadı')).toBeVisible();
  await expect(panel.getByText('27.05.2027')).toBeVisible();
  const genislik = page.viewportSize()?.width ?? 0;
  for (const kutu of [await bant.boundingBox(), await panel.getByText('ORN-TPN-77812', { exact: true }).boundingBox()]) {
    expect(kutu, 'çevrimdışı bilgi çizilmedi').not.toBeNull();
    if (kutu !== null) { expect(kutu.x).toBeGreaterThanOrEqual(0); expect(kutu.x + kutu.width).toBeLessThanOrEqual(genislik); }
  }
  expect(await panel.evaluate((e) => e.scrollWidth - e.clientWidth), 'panel yana taşmaz').toBeLessThanOrEqual(0);
});

// 3089: alttaki Okut / Transfer / Malzeme istekleri çubuğu kalktı; Okut üst çubukta. 4470: ikinci menü üç sayfa; Transfer İşler'in
// üst düğmesi, Malzeme istekleri "Diğer işlemler" menüsünde.
test('Alt kısayol çubuğu yok; ikinci menü üç sayfa, sayfa yana taşmaz', async ({ page, ag, ac }) => {
  await ac('/stok/malzemeler');
  await expect(page.getByRole('table', { name: 'Malzeme stokları' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Depocu kısayolları' })).toHaveCount(0);
  for (const yol of ['/stok', '/stok/malzemeler', '/stok/depo']) await expect(page.locator(`a[href="${yol}"]`).first()).toBeAttached();
  await expect(page.locator('a[href="/stok/sepet"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yana taşıyor').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 3939: Bana gelen'deki işin malzeme satırı; uzun konum adlı yer metni ve alma düğmesi 360'ta da satıra sığar, düğme yazısı alt satıra
// geçer, Eksik rozeti satırın içinde kalır. Kutu ve iş malzemeleri tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
test('Bana gelen: uzun konum adlı malzeme satırı ve alma düğmesi yana taşmaz', async ({ page, ag, ac }) => {
  await page.route('**/api/stok/teslim-kutusu', async (r) => {
    const j = await (await r.fetch()).json() as { istasyonlar: { id: number; kod: string; ad: string }[] };
    const istasyonlar = j.istasyonlar.length > 0 ? j.istasyonlar : [{ id: 9931, kod: 'ORN-IST-1', ad: 'ORN istasyon' }];
    await r.fulfill({ json: { ...j, istasyonlar, buradakiIstasyonId: istasyonlar[0]!.id, gelenler: [] } });
  });
  // Listede tek iş vardır: örnek verinin o istasyona gelen işi olursa eksik işler kapalı bölümde durur, satır çizilmez.
  await page.route('**/api/stok/teslim-kutusu/sepet/gelecek*', (r) => r.fulfill({ json: { satirlar: [] } }));
  const uzun = 'ORN-TEZGAH-YATAY-ISLEME-MERKEZI-BESINCI-EKSEN-02';
  await page.route('**/api/stok/teslim-kutusu/is-malzemeleri*', (r) => r.fulfill({ json: { isler: [{
    uretimEmriId: 9939, emirNo: 'UE-ORN-3939', opNo: 20, adimAd: 'Freze (CNC) 5 eksen ikinci bağlama', calisiyor: false, kalanAdet: 12,
    malzemeler: [{ malzemeId: 39, kod: 'ORN-PRC-3939-GOVDE-ARA-PARCA', ad: null, birim: 'adet', birAdet: '1', gereken: '12', istasyonda: '0', eksik: true,
      yerler: [{ konumId: 939, konum: uzun, istasyonId: 9932, buEmrin: true, miktar: '12' }], istek: null, tasinan: true }],
  }] } }));
  await ac('/stok');
  await page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first().click();
  await page.getByRole('dialog', { name: 'Okut' }).getByRole('button', { name: /^Bana gelen/ }).click();
  const panel = page.getByRole('dialog', { name: 'Bana gelen' });
  const satir = panel.getByRole('region', { name: 'Bana gelenler' }).locator('.tc-mi-kartlar > .tc-stok-kart').filter({ hasText: uzun });
  await expect(satir.getByText(uzun, { exact: false }).first()).toBeVisible();
  const al = satir.getByRole('button', { name: new RegExp(`${uzun} istasyonundan al`) });
  await expect(al).toBeVisible();
  const rozet = satir.getByText('Eksik', { exact: true });
  const genislik = page.viewportSize()?.width ?? 0;
  // Yazı %130 büyütülünce de (Test 3939 ölçümü) satır sığar.
  for (const buyuk of [false, true]) {
    if (buyuk) await page.addStyleTag({ content: YAZI_130 });
    for (const [ad, l] of [['satır', satir], ['alma düğmesi', al], ['Eksik rozeti', rozet]] as const) {
      const k = await l.boundingBox();
      expect(k, `${ad} çizilmedi`).not.toBeNull();
      if (k !== null) expect(k.x + k.width, `${ad} ekranın sağında kesik${buyuk ? ' (%130)' : ''}`).toBeLessThanOrEqual(genislik);
    }
    expect(await al.evaluate((e) => e.scrollWidth - e.clientWidth), 'düğme yazısı kesilmez').toBeLessThanOrEqual(0);
    // Düğme yazısı kelime arasından kırılır; "istasyonundan" kelimesi tek satırdadır (Arayüz 3939 bulgusu).
    expect(await al.evaluate((e) => {
      const yazi = [...e.querySelectorAll('*'), e].flatMap((x) => [...x.childNodes]).find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.includes('istasyonundan'));
      if (!yazi) return -1;
      const r = document.createRange();
      const i = yazi.textContent!.indexOf('istasyonundan');
      r.setStart(yazi, i); r.setEnd(yazi, i + 'istasyonundan'.length);
      return new Set([...r.getClientRects()].map((k) => Math.round(k.top))).size;
    }), `"istasyonundan" ortasından bölünmez${buyuk ? ' (%130)' : ''}`).toBe(1);
  }
  expect(ag.yazmalar, 'paneli açmak yazmaz').toEqual([]);
});

// 3935 a: Transfer'in "Nasıl çalışır" şeridi telefonda tek sırada yana kayar; kutular üst üste dizilip listeyi aşağı itmez.
// Masa genişliğinde şerit sarabilir; her genişlikte sayfa yana taşmaz.
test('Transfer: adım şeridi telefonda tek sırada yana kayar, sayfa yana taşmaz', async ({ page, ag, ac }) => {
  await ac('/stok/sepet');
  const serit = page.getByRole('list', { name: 'Nasıl çalışır' });
  await expect(serit).toBeVisible();
  const adimlar = serit.getByRole('listitem');
  expect(await adimlar.count()).toBeGreaterThan(1);
  if ((page.viewportSize()?.width ?? 0) < 768) {
    const ust = await Promise.all((await adimlar.all()).map(async (a) => (await a.boundingBox())?.y ?? null));
    expect(new Set(ust).size, 'adımlar tek sırada').toBe(1);
    expect(await serit.evaluate((e) => e.scrollWidth > e.clientWidth), 'şerit yana kayar').toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yana taşıyor').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 3951: dokunmatik ekranda düğmeler büyür; %130 yazıda "Elden teslim için kodumu göster" gibi uzun düğme yazısı Bana gelen penceresini
// yana genişletmez (Konum satırı ve Bu iş bölümü soldan kesilmez). Kutu tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
test.describe('dokunmatik', () => {
  test.use({ hasTouch: true });
  test('Bana gelen: %130 yazıda pencere yana kaymaz', async ({ page, ag, ac }) => {
    await page.route('**/api/stok/teslim-kutusu', (r) => r.fulfill({ json: {
      gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: 2, kod: 'F2', ad: 'ORN Freze 2' }],
      hedefIstasyonlar: [{ id: 1, kod: 'T1', ad: 'ORN Torna 1' }, { id: 2, kod: 'F2', ad: 'ORN Freze 2' }], depoKonumlari: [{ id: 5, kod: 'KABUL', ad: 'Mal kabul' }],
      araAlanlar: [], buradakiIstasyonId: 2, harita: null, zemin: null,
    } }));
    await page.route('**/api/stok/teslim-kutusu/is-malzemeleri*', (r) => r.fulfill({ json: { isler: [] } }));
    await ac('/stok');
    await page.addStyleTag({ content: YAZI_130 });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('tmi:malzeme-teslim-ac', { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: 902 } })));
    const panel = page.getByRole('dialog', { name: 'Bana gelen' });
    await expect(panel.getByRole('button', { name: 'Elden teslim için kodumu göster' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Değiştir' })).toBeVisible();
    expect(await panel.locator('.tc-pencere-govde').evaluate((e) => e.scrollWidth - e.clientWidth), 'pencere gövdesi yana kaymaz').toBeLessThanOrEqual(0);
    const genislik = page.viewportSize()?.width ?? 0;
    const k = await panel.getByRole('button', { name: 'Değiştir' }).boundingBox();
    expect(k !== null && k.x + k.width <= genislik, 'Değiştir ekranın içinde').toBe(true);
    expect(ag.yazmalar, 'paneli açmak yazmaz').toEqual([]);
  });
});

// 3950 b: Transfer'de Ekle düğmesi arama kutusunun yanında ve hizasındadır (telefonda da); ipucu boyunca uzamaz.
test('Transfer: Ekle düğmesi Malzeme ekle kutusunun yanında, aynı hizada', async ({ page, ag, ac }) => {
  await ac('/stok/sepet');
  const kutu = page.getByLabel('Malzeme ekle', { exact: true });
  const ekle = page.getByRole('button', { name: 'Ekle', exact: true });
  await expect(kutu).toBeVisible();
  const hizali = async (ad: string) => {
    const [k, e] = [await kutu.boundingBox(), await ekle.boundingBox()];
    expect(k !== null && e !== null, ad).toBe(true);
    if (k === null || e === null) return;
    expect(e.x, `${ad}: Ekle kutunun sağında`).toBeGreaterThanOrEqual(k.x + k.width);
    expect(Math.abs((e.y + e.height / 2) - (k.y + k.height / 2)), `${ad}: Ekle kutuyla aynı hizada`).toBeLessThanOrEqual(k.height / 2);
    expect(e.height, `${ad}: Ekle ipucu boyunca uzamaz`).toBeLessThanOrEqual(k.height * 1.5);
  };
  await hizali('genişlik');
  // 360'ta %130 yazı ≈ 277 px: etiket kırılırsa Ekle kutudan kayar.
  if ((page.viewportSize()?.width ?? 0) === 360) {
    await page.setViewportSize({ width: 277, height: 600 });
    await hizali('277 px');
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yana taşıyor').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
