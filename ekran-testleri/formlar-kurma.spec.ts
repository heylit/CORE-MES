import type { Locator, Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4886: yazarak form kurma. Uçlar sahte cevapla gelir: ekran testi veriyi değiştirmez, yazılan istekler sayılır.
// Her test 360, 768 ve 1280 genişlikte koşar; sayfa hiçbirinde yatay taşmaz.

const BOLUMLER = { kategoriler: [
  { id: 1, kod: 'KAL', ad: 'ORN-Kalite', sablonSayisi: 1, surum: 1 },
  { id: 2, kod: 'IKY', ad: 'ORN-İnsan Kaynakları', sablonSayisi: 1, surum: 1 },
] };
const bilgi = { kod: 'ORN.KAL.FR.001', ad: 'ORN-Giriş Kontrol Formu', kategoriId: 1, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [], herkesGorur: false, gorenRoller: [] };
const alan = { ipucu: null, tur: 'alan', tip: 'metin', zorunlu: false, birim: null, secenekler: [] };
const OLCUM = { anahtar: 'olcum', baslik: 'Ölçüm sonuçları', ipucu: null, tur: 'tablo', satirEnCok: 20, sutunlar: [
  { ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt tol.', tur: 'alt-tolerans' }, { ad: 'Üst tol.', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' },
] };
const OGELER: object[] = [
  { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
  { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız', 'ORN-Etiket okunur'], udVar: true },
  OLCUM,
];
const tasarim = (ek: object = {}) => ({ id: 31, durum: 'taslak', surum: 1, revizyonlar: [], bilgi, icerik: { ogeler: OGELER }, asil: null, kaynak: null, ...ek });

async function sahteUclar(page: Page, t: ReturnType<typeof tasarim> = tasarim()): Promise<{ yol: string; govde: Record<string, unknown> }[]> {
  const yazilan: { yol: string; govde: Record<string, unknown> }[] = [];
  let son: object = t;
  await page.route('**/api/formlar/kategoriler', (r) => r.fulfill({ json: BOLUMLER }));
  await page.route('**/api/formlar/tasarim', (r) => r.fulfill({ json: { sablonlar: [] } }));
  await page.route('**/api/formlar/tasarim/roller', (r) => r.fulfill({ json: { roller: [{ id: 5, ad: 'ORN-Müdür' }, { id: 6, ad: 'ORN-Kalite' }] } }));
  await page.route('**/api/formlar/tasarim/temel-sablonlar', (r) => r.fulfill({ json: { sablonlar: [] } }));
  await page.route('**/api/formlar/tasarim/siradaki-no?*', (r) => r.fulfill({ json: { numara: 'ORN.KAL.FR.003' } }));
  await page.route('**/api/formlar/tasarim/31', (r) => r.fulfill({ json: son }));
  for (const yol of ['ekle', '31/kaydet', '31/yayinla']) {
    await page.route(`**/api/formlar/tasarim/${yol}`, (r) => {
      const govde = r.request().postDataJSON() as Record<string, unknown>;
      yazilan.push({ yol, govde });
      son = {
        ...son, surum: yazilan.length + 1, ...(yol !== '31/yayinla' && { bilgi: { ...bilgi, ...(govde['bilgi'] as object), kod: 'ORN.KAL.FR.003' } }),
        ...(yol === 'ekle' && { icerik: { ogeler: [] } }), ...(yol === '31/kaydet' && { icerik: govde['icerik'] }),
        ...(yol === '31/yayinla' && { durum: 'yayinda', revizyonlar: [{ id: 7, revNo: govde['revNo'], revTarihi: govde['revTarihi'], yayinlayan: 'ORN-Müdür', zaman: '2026-12-01T08:00:00Z', ozet: govde['ozet'] }] }),
      };
      return r.fulfill({ json: son });
    });
  }
  return yazilan;
}
async function tasmaYok(page: Page): Promise<void> {
  const fark = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(fark, 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
}
const alanlar = (page: Page): Locator => page.getByRole('list', { name: 'Alanlar' }).locator('> li');
const adlar = async (page: Page): Promise<string[]> => (await alanlar(page).locator('.tc-frm-kur-sec').allInnerTexts()).map((x) => x.replace(/\s*\*$/, '').trim());
async function kutu(l: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await l.boundingBox();
  if (b === null) throw new Error('kutu görünmüyor');
  return b;
}

// Kabul: 9 alanlı form, form açıldıktan sonra en çok 10 yazı girişi ve 2 dokunuşla yayımlanır (bölüm adresten gelir).
test('dokuz alanlı form yazarak kurulur ve tek dokunuşla yayımlanır', async ({ page, ac }) => {
  const yazilan = await sahteUclar(page);
  await ac('/formlar/yeni?bolum=1');
  await expect(page.getByRole('textbox', { name: /Form adı/ })).toBeFocused();
  await page.keyboard.type('ORN-Tezgâh temizlik formu');
  await page.keyboard.press('Enter');
  const satirlar = ['Tarih', 'Tezgâh', 'Operatör', 'Vardiya: Gündüz, Gece', 'Sıcaklık (°C)', 'Temizlik kontrolleri: Talaş alındı, Yağ silindi', 'Açıklama', 'Malzeme listesi: Malzeme, Miktar', 'İmza: Hazırlayan, Kontrol eden'];
  for (const s of satirlar) { await page.keyboard.type(s); await page.keyboard.press('Enter'); }
  await expect(alanlar(page)).toHaveCount(9);
  await tasmaYok(page);
  await expect(page.getByRole('textbox', { name: /Alan adını yazın/ }), 'yazı kutusu görünür kalır').toBeInViewport({ ratio: 1 });
  await page.keyboard.type('Not');
  await expect(page.getByText('Eklenecek:'), 'seçilen tür görünür').toBeInViewport({ ratio: 1 });
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Yayımla', exact: true }).click();
  await expect(page).toHaveURL(/\/formlar\/31$/);
  expect(yazilan.map((y) => y.yol)).toEqual(['ekle', '31/kaydet', '31/yayinla']);
  const icerik = yazilan[1]?.govde['icerik'] as { ogeler: { tur: string; tip?: string }[] };
  expect(icerik.ogeler.map((o) => o.tip ?? o.tur)).toEqual(['tarih', 'bagli-alan', 'bagli-alan', 'secim', 'sayi', 'kontrol-maddeleri', 'cok-satir', 'tablo', 'imza-kutulari']);
  expect(yazilan[2]?.govde).toMatchObject({ revNo: '00', ozet: 'İlk yayın' });
});

// Çubuk sayfanın üst boşluğunu geri alarak yapışır; boşluk değişip çubuk değişmezse üstü kesilir (5205).
test('sayfa kayınca form kurma çubuğu üstte, kesilmeden durur', async ({ page, ac }) => {
  await sahteUclar(page);
  await ac('/formlar/tasarim/31');
  await expect(page.getByRole('region', { name: 'Form', exact: true }).getByText('ORN-Etiket okunur')).toBeVisible();
  const olc = () => page.locator('.tc-kabuk-icerik').evaluate((k) => {
    k.scrollTop = 400;
    return { kayan: k.scrollTop, ust: Math.round(k.querySelector('.tc-frm-kur-cubuk')!.getBoundingClientRect().top - k.getBoundingClientRect().top) };
  });
  await expect.poll(async () => (await olc()).kayan, 'sayfa kaymadı').toBeGreaterThan(200);
  expect((await olc()).ust, 'çubuk içeriğin üst kenarında değil').toBe(0);
});

test('kâğıt görünümü taşmaz, düğmeler görünür alanda; alan açılıp ayarı değişir, PDF ve deneme pencerede gelir', async ({ page, ac }) => {
  await sahteUclar(page);
  await ac('/formlar/tasarim/31');
  const kagit = page.getByRole('region', { name: 'Form', exact: true });
  await expect(kagit.getByText('ORN-Etiket okunur')).toBeVisible();
  await tasmaYok(page);
  const genislik = page.viewportSize()?.width ?? 0;
  const cubuk = [await kutu(page.getByRole('button', { name: 'Formlar', exact: true }).last()), await kutu(page.getByRole('button', { name: 'Yayımla', exact: true }))];
  expect(Math.abs((cubuk[0]?.y ?? 0) - (cubuk[1]?.y ?? 0)), 'çubuk düğmeleri tek satırda').toBeLessThanOrEqual(2);
  for (const ad of ['Tedarikçi: işlemler', 'Kontrol maddeleri: işlemler', 'Ölçüm sonuçları: işlemler']) {
    const k = await kutu(kagit.getByRole('button', { name: ad }));
    expect(k.x + k.width, `${ad} görünür alanda`).toBeLessThanOrEqual(genislik);
  }
  expect((await kutu(kagit.locator('.tc-frm-no').first())).width, 'numara rozeti çökmez').toBeGreaterThanOrEqual(20);
  expect((await kutu(kagit)).y, 'kâğıt ilk ekranda başlar').toBeLessThan((page.viewportSize()?.height ?? 0) * 0.7);
  await kagit.getByRole('button', { name: /^Ölçüm sonuçları \(/ }).click();
  await expect(kagit.getByRole('group', { name: 'Sütunlar' })).toBeVisible();
  expect((await kutu(kagit.getByRole('textbox', { name: 'Alan adı', exact: true }))).width, 'ad kutusu okunur genişlikte').toBeGreaterThan(150);
  await tasmaYok(page);
  await kagit.getByRole('button', { name: 'Tamam' }).click();

  const islem = async (ad: string) => { await page.getByRole('button', { name: 'Form işlemleri' }).click(); await page.getByRole('menuitem', { name: ad }).click(); };
  await islem('PDF ön izleme');
  const pdf = page.getByRole('dialog', { name: /PDF ön izleme/ });
  await expect(pdf.locator('iframe[title="PDF ön izleme"]')).toHaveAttribute('src', /^blob:/);
  await expect(pdf.getByRole('button', { name: 'İndir' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(pdf).toHaveCount(0);
  if (genislik < 1024) await islem('Doldurmayı dene'); else await page.getByRole('button', { name: 'Doldurmayı dene' }).click();
  const dene = page.getByRole('dialog', { name: 'Doldurmayı dene' });
  await expect(dene.getByText('ORN-Etiket okunur')).toBeVisible();
  await tasmaYok(page);
});

test('alan tutamaktan sürüklenerek ve ok tuşuyla taşınır; Esc sürüklemeyi bırakır', async ({ page, ac }) => {
  await sahteUclar(page, tasarim({ icerik: { ogeler: ['A', 'B', 'C', 'D'].map((b) => ({ ...alan, anahtar: b.toLowerCase(), baslik: `ORN-${b}` })) } }));
  // Dört alan kenar kaydırmasının dışında kalsın: bekleyen işaretçinin altında hedef değişmez.
  await page.setViewportSize({ width: page.viewportSize()?.width ?? 1280, height: 1200 });
  await ac('/formlar/tasarim/31');
  await expect(alanlar(page)).toHaveCount(4);
  const tut = (ad: string) => page.getByRole('button', { name: new RegExp(`^${ad}: taşı`) });
  await tut('ORN-A').scrollIntoViewIfNeeded();
  const surukle = async (birak: () => Promise<void>) => {
    const a = await kutu(tut('ORN-A'));
    const c = await kutu(tut('ORN-C'));
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 5 });
    await expect(page.locator('.tc-frm-kur-hedef')).toContainText('ORN-C');
    await birak();
  };
  await surukle(async () => { await page.keyboard.press('Escape'); await page.mouse.up(); });
  expect(await adlar(page)).toEqual(['ORN-A', 'ORN-B', 'ORN-C', 'ORN-D']);
  await surukle(() => page.mouse.up());
  await expect.poll(() => adlar(page)).toEqual(['ORN-B', 'ORN-C', 'ORN-A', 'ORN-D']);
  await tut('ORN-A').focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => adlar(page)).toEqual(['ORN-B', 'ORN-A', 'ORN-C', 'ORN-D']);
  await expect(tut('ORN-A')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => adlar(page)).toEqual(['ORN-A', 'ORN-B', 'ORN-C', 'ORN-D']);
});

test('uzun formda alan kenara sürüklenince form kayar', async ({ page, ac }) => {
  await sahteUclar(page, tasarim({ icerik: { ogeler: Array.from({ length: 30 }, (_, i) => ({ ...alan, anahtar: `a${String(i)}`, baslik: `ORN-${String(i + 1)}` })) } }));
  await ac('/formlar/tasarim/31');
  await expect(alanlar(page)).toHaveCount(30);
  const tut = page.getByRole('button', { name: /^ORN-1: taşı/ });
  await tut.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
  const k = await kutu(tut);
  const kap = await kutu(page.locator('.tc-kabuk-icerik'));
  await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
  await page.mouse.down();
  await page.mouse.move(k.x + k.width / 2, kap.y + kap.height - 20, { steps: 4 });
  await expect(page.locator('.tc-frm-kur-hedef')).toContainText('ORN-30', { timeout: 20_000 });
  await page.mouse.up();
  await expect.poll(async () => (await adlar(page)).indexOf('ORN-1')).toBe(29);
});

test.describe('dokunmatik', () => {
  test.use({ hasTouch: true });
  test('dokunmatik ekranda alan parmakla sürüklenir, sayfa altından kaymaz', async ({ page: p, ac }) => {
    await sahteUclar(p, tasarim({ icerik: { ogeler: ['A', 'B', 'C'].map((b) => ({ ...alan, anahtar: b.toLowerCase(), baslik: `ORN-${b}` })) } }));
    await p.setViewportSize({ width: p.viewportSize()?.width ?? 1280, height: 1200 });
    await ac('/formlar/tasarim/31');
    await expect(alanlar(p)).toHaveCount(3);
    const tut = (ad: string) => p.getByRole('button', { name: new RegExp(`^${ad}: taşı`) });
    await tut('ORN-B').evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
    const orta = async (ad: string) => { const k = await kutu(tut(ad)); return { x: k.x + k.width / 2, y: k.y + k.height / 2 }; };
    const [a, son] = [await orta('ORN-A'), await orta('ORN-C')];
    const kayma = await p.locator('.tc-kabuk-icerik').evaluate((e) => e.scrollTop);
    const cdp = await p.context().newCDPSession(p);
    const parmak = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await parmak('touchStart', [a]);
    for (let i = 1; i <= 8; i += 1) await parmak('touchMove', [{ x: a.x, y: a.y + ((son.y - a.y) * i) / 8 }]);
    await expect(p.locator('.tc-frm-kur-hedef')).toContainText('ORN-C');
    expect(await p.locator('.tc-kabuk-icerik').evaluate((e) => e.scrollTop), 'sayfa parmakla kaymaz').toBe(kayma);
    await parmak('touchEnd', []);
    await expect.poll(() => adlar(p)).toEqual(['ORN-B', 'ORN-C', 'ORN-A']);
  });
});

// 4102-2b: yarım alanlar 768 ve üstünde aynı satırda, 360'ta alt alta; bölüm başlığı numarayı böler, gizlilik başlıkta.
test('yarım alanlar geniş ekranda yan yana, dar ekranda alt alta; bölüm başlığı numarayı böler', async ({ page, ac }) => {
  await sahteUclar(page, tasarim({ icerik: { gizlilik: 'hizmete-ozel', ogeler: [
    { ...alan, anahtar: 'tarih', baslik: 'Tarih', tip: 'tarih', zorunlu: true, yarim: true },
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true, yarim: true },
    { anahtar: 'giris', baslik: 'Giriş kontrolü', ipucu: null, tur: 'bolum-basligi' },
    { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: false },
    { anahtar: 'imzalar', baslik: 'İmzalar', ipucu: null, tur: 'imza-kutulari', roller: ['ORN-Hazırlayan', 'ORN-Kontrol eden', 'ORN-Onaylayan'] },
  ] } }));
  await ac('/formlar/tasarim/31');
  const kagit = page.getByRole('region', { name: 'Form', exact: true });
  await expect(kagit.getByRole('group', { name: 'Form başlığı' })).toContainText('HİZMETE ÖZEL');
  await expect(alanlar(page).nth(2).locator('.tc-frm-no')).toHaveText('3');
  await expect(alanlar(page).nth(3).locator('.tc-frm-no')).toHaveText('3.1');
  const [tarih, tedarikci] = [await kutu(alanlar(page).nth(0)), await kutu(alanlar(page).nth(1))];
  const genis = (page.viewportSize()?.width ?? 0) >= 768;
  expect(Math.abs(tarih.y - tedarikci.y) <= 1, `yarım alanlar ${genis ? 'aynı satırda' : 'alt alta'}`).toBe(genis);
  await tasmaYok(page);
});

// 4893: doldurulan form kapalı başlar; Herkes seçilince rol listesi kalkar.
test('form ayarları: kim görür kapalı başlar, Herkes rol listesini kaldırır; dar ekranda taşmaz', async ({ page, ac }) => {
  await sahteUclar(page);
  await ac('/formlar/tasarim/31');
  await page.getByText('Form ayarları', { exact: true }).click();
  const gorur = page.getByRole('group', { name: 'Kim görür' });
  await expect(gorur.getByRole('checkbox')).toHaveCount(3);
  await expect(gorur.getByRole('checkbox', { name: 'Herkes' })).not.toBeChecked();
  await gorur.getByText('Herkes', { exact: true }).click();
  await expect(gorur.getByRole('checkbox')).toHaveCount(1);
  await tasmaYok(page);
});

// 4102-3: eski sürüm kendi kâğıdıyla ve farkıyla açılır; yeni sürümün numarası ve ne değiştiği hazır gelir.
test('yayımlanan sürümler: eskisi farkıyla açılır, yeni sürümün numarası ve farkı önerilir', async ({ page, ac }) => {
  const yazilan = await sahteUclar(page, tasarim({ durum: 'yayinda', revizyonlar: [
    { id: 7, revNo: '01', revTarihi: '2026-11-20', yayinlayan: 'ORN-Yönetici', zaman: '2026-11-20T08:00:00Z', ozet: 'ORN-İlk yayın, tedarikçi alanı' },
  ] }));
  await page.route('**/api/formlar/tasarim/31/revizyonlar/7', (r) => r.fulfill({ json: {
    sablonId: 31, surumId: 7, kod: bilgi.kod, ad: bilgi.ad, kategori: 'ORN-Kalite', yon: 'dikey', revNo: '01', revTarihi: '2026-11-20', icerik: { ogeler: OGELER.slice(0, 1) },
  } }));
  await ac('/formlar/tasarim/31');
  await page.getByText('Yayımlanan sürümler', { exact: true }).click();
  await page.getByRole('button', { name: 'Rev 01 aç' }).click();
  const eski = page.getByRole('dialog', { name: /Rev 01/ });
  await expect(eski.getByRole('region', { name: 'Farklar' })).toContainText('Eklendi Kontrol maddeleri');
  await expect(eski).toContainText('ORN-İlk yayın, tedarikçi alanı');
  await expect(eski.getByRole('button', { name: 'PDF indir' })).toBeEnabled();
  const kagit = await kutu(eski.getByRole('region', { name: 'Revizyon kâğıdı' }));
  expect(kagit.x, 'kâğıdın sol kenar boşluğu').toBeGreaterThan(0);
  expect(kagit.x + kagit.width, 'kâğıt pencereye sığar').toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  expect(kagit.width, 'kâğıt kolonu').toBeLessThanOrEqual(960);
  await page.keyboard.press('Escape');
  await expect(eski).toHaveCount(0);

  await page.getByRole('button', { name: 'Yayımla', exact: true }).click();
  const yeni = page.getByRole('dialog', { name: 'Yeni sürüm yayımlansın mı?' });
  await expect(yeni.getByRole('textbox', { name: /Rev no/ })).toHaveValue('02');
  await expect(yeni.getByRole('textbox', { name: /Ne değişti/ })).toHaveValue(/Kontrol maddeleri/);
  await tasmaYok(page);
  await yeni.getByRole('button', { name: 'Yayımla' }).click();
  await expect(page).toHaveURL(/\/formlar\/31$/);
  expect(yazilan.map((y) => y.yol)).toEqual(['31/yayinla']);
});

test('formun altındayken çıkan uyarı görünür yerde yazar', async ({ page, ac }) => {
  await sahteUclar(page, tasarim({ icerik: { ogeler: Array.from({ length: 30 }, (_, i) => ({ ...alan, anahtar: `a${String(i)}`, baslik: `ORN-${String(i + 1)}` })) } }));
  await ac('/formlar/tasarim/31');
  await page.getByRole('textbox', { name: /Alan adını yazın/ }).fill('ORN-Eklenmemiş');
  await page.getByRole('button', { name: 'Yayımla', exact: true }).click();
  await expect(page.getByText(/eklenmemiş yazı var/)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('textbox', { name: /Alan adını yazın/ })).toBeInViewport({ ratio: 1 });
  await tasmaYok(page);
});

test('kaydetmeden çıkarken sorulur; vazgeçince yazılan yerinde durur', async ({ page, ac }) => {
  await sahteUclar(page);
  await ac('/formlar/tasarim/31');
  await page.getByRole('textbox', { name: /Form adı/ }).fill('ORN-Değişen ad');
  await page.getByRole('button', { name: 'Formlar', exact: true }).last().click();
  const soru = page.getByRole('alertdialog').or(page.getByRole('dialog', { name: /Kaydedilmemiş/ })).first();
  await expect(soru).toBeVisible();
  await soru.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(page.getByRole('textbox', { name: /Form adı/ })).toHaveValue('ORN-Değişen ad');
});
