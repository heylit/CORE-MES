import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 5370: malzemeler Excel gibi tabloya yazılır ya da yapıştırılır, satır yanında denetlenir ve kataloğa taslak kart olarak düşer.
// Kural, sıra ve saklama testleri istemci/src/moduller/malzemeler/yeni/toplu altındadır; burada gerçek sunucu ve gerçek düzen sınanır.
test.use({ hesap: 'ornek.yonetici' });

const tablo = (page: Page) => page.getByRole('grid', { name: 'Toplu malzeme ekleme' });
async function hucre(page: Page, r: number, baslik: string) {
  await expect(tablo(page)).toBeVisible();
  const c = await tablo(page).locator('th[role="columnheader"]').evaluateAll((l, ad) => l.find((x) => x.textContent === ad)?.getAttribute('data-c') ?? '', baslik);
  expect(c, `${baslik} sütunu`).not.toBe('');
  return tablo(page).locator(`td[data-r="${String(r)}"][data-c="${c}"]`);
}
async function yapistir(page: Page, r: number, baslik: string, metin: string): Promise<void> {
  await (await hucre(page, r, baslik)).click();
  await tablo(page).evaluate((el, m) => {
    const veri = new DataTransfer();
    veri.setData('text/plain', m);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: veri, bubbles: true, cancelable: true }));
  }, metin);
}

interface Kart { kimlik: string; surum: number; kayit: { tur?: string; com: { ad?: string; kod?: string }; onay: { durum: string; red?: object } } | null }
async function kartlar(page: Page, iz: string): Promise<Kart[]> {
  const l: Kart[] = [];
  for (let sayfa = 1; ; sayfa += 1) {
    const c = await (await page.request.get(`${ADRES}/api/malzeme-katalogu-kartlari?sayfaBoyu=500&sayfa=${String(sayfa)}`)).json() as { satirlar: Kart[]; toplam: number };
    l.push(...c.satirlar);
    if (c.satirlar.length === 0 || l.length >= c.toplam) return l.filter((k) => JSON.stringify(k.kayit).includes(iz));
  }
}
// Açılan taslaklar geri alınır: aynı veritabanında koşan öteki testlerin listesi kirlenmez.
async function temizle(page: Page, l: readonly Kart[]): Promise<void> {
  for (const k of l) {
    const c = await page.request.post(`${ADRES}/api/malzeme-katalogu-kartlari/${k.kimlik}/iptal`, { headers: { origin: ADRES, 'istek-kimligi': randomUUID() }, data: { surum: k.surum, gerekce: 'ORN deneme kartı' } });
    expect(c.status(), await c.text()).toBe(200);
  }
}
const izi = (genislik: string) => `ORN${genislik.slice(1)}${randomUUID().slice(0, 6).toUpperCase()}`;

// Üç genişlik aynı anda koşar; her biri kendi çeşidini ve çapını ekler ki biri ötekinin kartına "aynısı" demesin.
const CESIT: Readonly<Record<string, string>> = { g360: 'Parmak freze', g768: 'Matkap', g1280: 'Rayba' };
const CAP: Readonly<Record<string, number>> = { g360: 100, g768: 200, g1280: 300 };
const liste = (iz: string, genislik: string): string => [
  'Malzeme türü\tMalzeme / ad\tKategori / tip\tÇeşit\tBirim\tERP kodu',
  `Mamul\t${iz} gövde\t\t\tadet`, `Yarı mamul\t${iz} taslak parça\tTornalanmış parça\t\tadet`,
  `Sarf\t${iz} freze 8\tKesici takım\t${CESIT[genislik]!}\tadet`, `Sarf\t${iz} freze 10\tKesici takım\t${CESIT[genislik]!}\tadet`,
  // Hammaddenin adı kuraldan gelir; izi ERP kodundadır ki sondaki temizlik onu da bulsun.
  `Hammadde\t6082 T6 Ø${String(CAP[genislik]! + Number.parseInt(iz.slice(-4), 16) % 100)}x3000\t\t\t\t${iz}`,
].join('\n');

test('karışık liste bir kerede yapışır, taslak kart olur; yeni kart reddedilmiş görünmez', async ({ page, ag, ac }, bilgi) => {
  const iz = izi(bilgi.project.name);
  await ac('/malzemeler');
  // Telefonda üst satır aramaya kalır; düğme "Diğer" panelindedir.
  if (bilgi.project.name === 'g360') await page.getByRole('button', { name: 'Diğer', exact: true }).click();
  await page.getByRole('button', { name: 'Toplu ekle' }).click();
  await yapistir(page, 0, 'Malzeme türü', liste(iz, bilgi.project.name));
  // Aynı çeşidin ikinci malzemesi ve bu veritabanında duran bir öncekiler sorulur; neden bir kez yazılır.
  await page.getByRole('button', { name: /satır bekliyor/ }).click();
  await page.getByRole('button', { name: 'Çıkar ya da yine de ekle' }).click();
  const pencere = page.getByRole('dialog', { name: 'Kategorisi ve çeşidi aynı malzeme var' });
  await pencere.getByRole('textbox').fill('ORN ölçüsü farklı');
  const oteki = pencere.getByRole('checkbox');
  if (await oteki.count() > 0) await oteki.check();
  await pencere.getByRole('button', { name: 'Yine de ekle' }).click();
  await page.getByRole('button', { name: 'Taslağa kaydet (5)' }).click();
  await expect(page.getByText('5 malzeme taslağa düştü.')).toBeVisible();
  const l = await kartlar(page, iz);
  try {
    expect(l.map((k) => k.kayit!.onay)).toEqual(Array.from({ length: 5 }, () => ({ durum: 'taslak' })));
    expect(l.every((k) => (k.kayit!.com.kod ?? '') !== '')).toBe(true);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Katalogda göster' }).click();
    await page.getByRole('searchbox').first().fill(iz);
    await expect(page.getByText(`${iz} gövde`).first()).toBeVisible();
    await expect(page.getByText('Reddedildi')).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  } finally { await temizle(page, l); }
});

test('hammadde hücrelerden, parça revizyon, müşteri kodu ve yerlilikle açılır; yeni hammadde adettir (5430)', async ({ page, ag, ac }, bilgi) => {
  const iz = izi(bilgi.project.name);
  const cap = String(CAP[bilgi.project.name]! + 400 + Number.parseInt(iz.slice(-4), 16) % 100);
  await ac('/malzemeler/toplu');
  await yapistir(page, 0, 'Malzeme türü', [
    'Malzeme türü\tMalzeme / ad\tMalzeme cinsi\tForm\tKalite\tÖlçü\tDurum\tResim no\tRevizyon\tMüşteri parça kodu\tYerlilik\tERP kodu',
    `Hammadde\t\tPaslanmaz çelik\tYuvarlak çubuk\t1.4301\tØ${cap}x3000\t\t\t\t\t\t${iz}`,
    `Mamul\t${iz} gövde\t\t\t\t\t\t${iz}-R\tB\t${iz}-M\t%60,5\t`,
  ].join('\n'));
  await expect(await hucre(page, 0, 'Birim')).toContainText('adet');
  await page.getByRole('button', { name: 'Taslağa kaydet (2)' }).click();
  await expect(page.getByText('2 malzeme taslağa düştü.')).toBeVisible();
  const l = await kartlar(page, iz);
  try {
    const kayit = (tur: string) => l.find((k) => k.kayit?.tur === tur)?.kayit;
    expect(kayit('hammadde')).toMatchObject({ grade: '304', form: 'cubuk', dims: { d: Number(cap), l: 3000 }, com: { birim: 'adet' } });
    expect(kayit('mamul')).toMatchObject({ g: { resim: `${iz}-R`, rev: 'B', musteri: `${iz}-M`, yerlilik: 60.5 } });
    expect(ag.hatalar).toEqual([]);
  } finally { await temizle(page, l); }
});

test('kart yazılıp cevabı kaybolursa yeniden denemek ikinci kart açmaz', async ({ page, ac }, bilgi) => {
  const iz = izi(bilgi.project.name);
  await ac('/malzemeler/toplu');
  let kesildi = false;
  await page.route('**/api/malzeme-katalogu-kartlari/*/kaydet', async (r) => {
    if (kesildi) return r.fallback();
    kesildi = true;
    const c = await r.fetch();
    expect(c.status()).toBe(200);
    return r.abort('connectionreset');
  });
  await yapistir(page, 0, 'Malzeme türü', `Mamul\t${iz} bir\nMamul\t${iz} iki`);
  await page.getByRole('button', { name: 'Taslağa kaydet (2)' }).click();
  await expect(page.getByText(/2 satır kaydedilmedi, tabloda duruyor/)).toBeVisible();
  // Sayfa kapanıp açılsa da satırlar aynı kartla durur.
  await page.reload();
  await page.getByRole('button', { name: 'Taslağa kaydet (2)' }).click();
  await expect(page.getByText('2 malzeme taslağa düştü.')).toBeVisible();
  const l = await kartlar(page, iz);
  try { expect(l.map((k) => k.kayit!.com.ad).sort()).toEqual([`${iz} bir`, `${iz} iki`]); } finally { await temizle(page, l); }
});

test('uzun ad sabit sütunda taşmaz, sayfa yana kaymaz; yarım tablo yeniden açılınca durur', async ({ page, ag, ac }, bilgi) => {
  const iz = izi(bilgi.project.name);
  await ac('/malzemeler/toplu');
  await yapistir(page, 0, 'Malzeme türü', `Mamul\t${iz} ${'çok uzun parça adı '.repeat(6).trim()}`);
  const ad = await hucre(page, 0, 'Malzeme / ad');
  await ad.click();
  const sigar = () => ad.evaluate((td) => td.querySelector('.tc-ht-ic')!.getBoundingClientRect().right <= td.getBoundingClientRect().right + 0.5);
  expect(await sigar(), 'yazı hücrede kalır').toBe(true);
  const kap = tablo(page);
  await kap.evaluate((el) => { el.scrollLeft = 400; });
  expect(await sigar(), 'kayınca da').toBe(true);
  const gorunur = await ad.evaluate((td) => { const k = td.closest('[role="grid"]')!.getBoundingClientRect(); const r = td.getBoundingClientRect(); return r.left >= k.left - 1 && r.left < k.right; });
  // Telefonda sabit sütun ekranın çoğunu örterdi; orada bütün sütunlar kayar.
  expect(gorunur, 'ad sütunu yana kayarken görünür').toBe(bilgi.project.name !== 'g360');
  // Kayan hücrenin doldurma tutamağı satır numarasının üstüne çıkmaz.
  const ust = await kap.evaluate((el) => { const r = el.querySelector('tbody th[data-r="0"]')!.getBoundingClientRect(); return document.elementFromPoint(r.left + 4, r.bottom - 3)?.closest('th')?.getAttribute('data-r') ?? null; });
  expect(ust, 'satır numarası örtülmez').toBe('0');
  for (const boy of ['100%', '130%']) {
    await page.evaluate((b) => { document.documentElement.style.fontSize = b; }, boy);
    expect((await tasmaOlc(page)).belge, `yatay taşma, yazı ${boy}`).toBeLessThanOrEqual(0);
  }
  await page.reload();
  await expect(await hucre(page, 0, 'Malzeme / ad')).toContainText(iz);
  await expect(page.getByRole('button', { name: 'Taslağa kaydet (1)' })).toBeVisible();
  expect(ag.hatalar).toEqual([]);
});

test('durum satırı yapıştırmadan ve kayıttan sonra kaydırmadan görünür', async ({ page, ac }, bilgi) => {
  if (bilgi.project.name === 'g1280') await page.setViewportSize({ width: 1280, height: 800 });
  const iz = izi(bilgi.project.name);
  await ac('/malzemeler/toplu');
  const durum = page.locator('.tc-ht-durum');
  // Kabuğun kayan kutusu telefonda alt menünün üstünde biter; satır o kutunun içinde ve üstü örtülmemiş olmalı.
  const gorunur = () => durum.evaluate((d) => {
    let k = d.parentElement;
    while (k && !/auto|scroll/.test(getComputedStyle(k).overflowY)) k = k.parentElement;
    const r = d.getBoundingClientRect(); const kutu = k!.getBoundingClientRect();
    const altta = document.elementFromPoint(r.left + 12, r.bottom - 4);
    return { kayma: k!.scrollTop, icinde: r.top >= kutu.top && r.bottom <= kutu.bottom + 0.5, ustte: altta !== null && d.contains(altta) };
  });
  const TAMAM = { kayma: 0, icinde: true, ustte: true };
  await expect.poll(gorunur, 'boş tablo').toEqual(TAMAM);
  const dolgu = Array.from({ length: 30 }, (_, i) => `Mamul\t\t${String(i)}`).join('\n');
  await yapistir(page, 0, 'Malzeme türü', `Malzeme türü\tMalzeme / ad\tResim no\nMamul\t${iz} bir\t\n${dolgu}`);
  await expect(page.getByText(/30 satır bekliyor/)).toBeVisible();
  await expect.poll(gorunur, 'yapıştırınca').toEqual(TAMAM);
  await page.getByRole('button', { name: 'Taslağa kaydet (1)' }).click();
  await expect(page.getByText('1 malzeme taslağa düştü.')).toBeVisible();
  const l = await kartlar(page, iz);
  try {
    await expect.poll(gorunur, 'kayıttan sonra').toEqual(TAMAM);
    await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });
    await expect.poll(gorunur, 'yazı büyüyünce').toEqual(TAMAM);
  } finally { await temizle(page, l); }
});

test('kaydedilen taslaklar tek düğmeyle onaya gider; katalogda seçilen taslak da gider', async ({ page, ag, ac }, bilgi) => {
  const iz = izi(bilgi.project.name);
  await ac('/malzemeler/toplu');
  await yapistir(page, 0, 'Malzeme türü', ['bir', 'iki', 'üç'].map((x) => `Mamul\t${iz} ${x}`).join('\n'));
  await page.getByRole('button', { name: 'Taslağa kaydet (3)' }).click();
  await expect(page.getByText('3 malzeme taslağa düştü.')).toBeVisible();
  const durumlar = async () => (await kartlar(page, iz)).map((k) => k.kayit!.onay.durum).sort();
  try {
    expect(await durumlar()).toEqual(['taslak', 'taslak', 'taslak']);
    await page.getByRole('button', { name: 'Onaya gönder (3)' }).click();
    await expect(page.getByText('3 malzeme taslağa düştü ve onaya gönderildi.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Onaya gönder/ })).toHaveCount(0);
    expect(await durumlar()).toEqual(['onayda', 'onayda', 'onayda']);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    // E-postadaki bağlantı onay bekleyenleri açar.
    await ac('/malzemeler?onay=bekleyen');
    await page.getByRole('searchbox').first().fill(iz);
    await expect(page.getByText(`${iz} bir`).first()).toBeVisible();
    // Tabloda gönderilmeyen taslak katalogdan seçilerek gider.
    await ac('/malzemeler/toplu');
    await yapistir(page, 0, 'Malzeme türü', `Mamul\t${iz} dört`);
    await page.getByRole('button', { name: 'Taslağa kaydet (1)' }).click();
    await page.getByRole('button', { name: 'Katalogda göster' }).click();
    await page.getByRole('searchbox').first().fill(`${iz} dört`);
    await expect(page.getByText(`${iz} dört`).first()).toBeVisible();
    await page.getByRole('checkbox', { name: /seç/i }).last().check();
    await page.getByRole('button', { name: 'Onaya gönder (1)' }).click();
    await expect(page.getByText('1 kart onaya gönderildi.')).toBeVisible();
    expect(await durumlar()).toEqual(['onayda', 'onayda', 'onayda', 'onayda']);
    expect(ag.hatalar).toEqual([]);
  } finally { await temizle(page, await kartlar(page, iz)); }
});

test('açılan kartlara PDF ve STEP adındaki resim no ile bağlanır, "Yükle" ile gider (5550)', async ({ page, ag, ac }, bilgi) => {
  const iz = izi(bilgi.project.name);
  await ac('/malzemeler/toplu');
  await yapistir(page, 0, 'Malzeme türü', ['Malzeme türü\tMalzeme / ad\tResim no\tRevizyon', `Mamul\t${iz} gövde\t${iz}-10\tB`, `Mamul\t${iz} kapak\t${iz}-100\tA`].join('\n'));
  await page.getByRole('button', { name: 'Taslağa kaydet (2)' }).click();
  await expect(page.getByText('2 malzeme taslağa düştü.')).toBeVisible();
  const l = await kartlar(page, iz);
  try {
    await page.getByRole('button', { name: '3B model ve PDF ekle' }).click();
    const pencere = page.getByRole('dialog', { name: '3B model ve PDF ekle' });
    const dosya = (name: string, metin: string) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(metin) });
    const step = `ISO-10303-21;\nHEADER;\nFILE_NAME('${iz}');\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n`;
    await pencere.getByLabel('PDF, STEP ve IGES dosyalarını seç').setInputFiles([dosya(`${iz}-10_B.pdf`, `%PDF-1.4\n%${iz}\n%%EOF\n`), dosya(`${iz}-100.step`, step), dosya(`${iz}-1000.pdf`, `%PDF-1.4\n%${iz}x\n%%EOF\n`)]);
    await expect(pencere.getByText('2 dosya hazır, 1 dosya kart bekliyor.')).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Yükle (2)' }).click();
    await expect(pencere.getByText('1 dosya kart bekliyor, 2 dosya gitti.')).toBeVisible({ timeout: 20_000 });
    const belgeler = async (ek: string) => {
      const no = (l.find((k) => JSON.stringify(k.kayit).includes(`"${iz}-${ek}"`)) as unknown as { no: number }).no;
      return (await (await page.request.get(`${ADRES}/api/cizimler/malzemeler/${String(no)}/belgeler`)).json() as { belgeler: { tur: string }[] }).belgeler.map((b) => b.tur);
    };
    expect([await belgeler('10'), await belgeler('100')]).toEqual([['teknik-resim'], ['3b-model']]);
    expect(ag.hatalar).toEqual([]);
  } finally { await temizle(page, l); }
});
