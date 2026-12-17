import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Kart 4395: Kokpit Tezgâhlar'ın Tablo · Kanban ve Tablo · Gantt modu. Her tezgâh ortak tablonun satırı, son sütun işlerin kart şeridi. 1280'de bütün
// sütunlar yan yana; tablo alanı 900 px altında (768) Şu an ve İş ilk hücreye iner; telefonda (360) her satır kayıt kartı, şerit kartın
// içinde yana kayar. Hiçbir genişlikte sayfa yatay taşmaz. Çalışma ağ katmanında uydurmadır (page.route, ORN- veri); veritabanına yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

const OPS = {
  'S1.a1': { job: 'S1', m: 'M1', S: 12, C: 18 }, 'S2.a1': { job: 'S2', m: 'M2', S: 20, C: 26 }, 'S3.a1': { job: 'S3', m: 'M1', S: 30, C: 36 },
};
const calisma = () => ({
  surum: 2, dataVer: 3, w: { dondurma: 4 }, locks: {}, down: [], ekMesai: [], kapali: [], kisitSurum: 2,
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: ['S1', 'S2', 'S3'].map((id) => ({ id, urun: 'U1', adet: 6, termin: '2026-10-23 17:00' })),
    urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }, { id: 'M3', cevrim: 60 }] }] }],
    tezgahlar: [{ id: 'M1', kod: 'ORN-T1', ad: 'Deneme torna 1' }, { id: 'M2', kod: 'ORN-T2', ad: 'Deneme torna 2' }, { id: 'M3', kod: 'ORN-T3', ad: 'Deneme torna 3' }],
    vardiyalar: [{ id: '1', bas: '00:00', bit: '23:59', molalar: [] }],
    calismaGunleri: { pzt: ['1'], sal: ['1'], car: ['1'], per: ['1'], cum: ['1'], cmt: ['1'], paz: [] },
  },
  plan: { dataVer: 3, ops: OPS, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: { S1: { C: 18, T: 0 }, S2: { C: 26, T: 0 }, S3: { C: 36, T: 0 } } },
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
async function sunucu(page: Page) {
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(), surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, { taslak: null, calisma: calisma(), surum: 1 }));
}
async function karmaAc(page: Page, ac: (yol: string) => Promise<void>) {
  await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
  await ac('/plan/kokpit');
  await expect(page.locator('.tc-pyq')).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await page.locator('[data-ld-gorunum="tezgah"]').first().click();
  await page.locator('[data-ld-mod="karma"]').first().click();
  const bolum = page.getByRole('region', { name: 'Tezgâhlar: tablo ve kanban' });
  await expect(bolum).toBeVisible();
  return bolum;
}

test('Kokpit 4395: Tezgâhlar Tablo · Kanban açılır; satırlar ve kart şeridi; genişliğe göre düzen, taşma yok', async ({ page, ac, ag }, bilgi) => {
  await sunucu(page);
  const bolum = await karmaAc(page, ac);
  const seritT1 = bolum.getByRole('list', { name: 'ORN-T1 işleri' });
  await expect(seritT1.getByRole('listitem')).toHaveCount(2);
  await expect(bolum.getByRole('list', { name: 'ORN-T3 işleri' })).toContainText('İş yok');
  const en = page.viewportSize()?.width ?? 1280;
  const suAnBasligi = bolum.getByRole('columnheader', { name: 'Şu an' });
  if (en >= 1280) {
    // Bütün sütunlar yan yana; Şu an kendi sütununda.
    await expect(suAnBasligi).toBeVisible();
    await expect(bolum.locator('.tc-pyq-km-dar').first()).toBeHidden();
  } else if (en >= 768) {
    // Tablet: Şu an ve İş ilk hücrede.
    await expect(suAnBasligi).toBeHidden();
    await expect(bolum.locator('.tc-pyq-km-dar').first()).toBeVisible();
    await expect(bolum.locator('.tc-pyq-km-dar').first()).toContainText('iş');
  } else {
    // Telefon: kayıt kartı; şerit kartın içinde, kendi içinde yana kayar.
    await expect(bolum.locator('.tc-tablo-kap[data-kip="kart"]')).toHaveCount(1);
    await expect(seritT1).toBeVisible();
    expect(await seritT1.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
  }
  await seritT1.getByRole('listitem').first().scrollIntoViewIfNeeded();
  await expect(seritT1.getByRole('listitem').first()).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4395-karma-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// Tablo · Gantt: Şu an ve İş her genişlikte ilk hücrede (zaman şeridi geniş kalsın); telefonda şerit kart eninden geniş çizilir ve yana
// kayar, çubuk en az dokunma payı (44 px) kadardır. Aralık düğmeleri ve ‹ Bugün › ekrandadır; sayfa taşmaz.
test('Kokpit 4395: Tezgâhlar Tablo · Gantt zaman şeridi; çubuklar, aralık düğmeleri, telefonda yana kayar; taşma yok', async ({ page, ac, ag }, bilgi) => {
  await sunucu(page);
  await karmaAc(page, ac);
  await page.locator('[data-ld-mod="zaman"]').first().click();
  const bolum = page.getByRole('region', { name: 'Tezgâhlar: tablo ve Gantt' });
  await expect(bolum).toBeVisible();
  await expect(bolum.getByRole('group', { name: 'Zaman aralığı' }).getByRole('button', { name: '3 gün' })).toHaveAttribute('aria-pressed', 'true');
  await expect(bolum.getByRole('button', { name: 'Bugün' })).toBeVisible();
  const seritT1 = bolum.getByRole('list', { name: 'ORN-T1 zaman çizelgesi' });
  await expect(seritT1.getByRole('listitem')).toHaveCount(2);
  await expect(bolum.getByRole('columnheader', { name: 'Şu an' })).toBeHidden();
  const en = page.viewportSize()?.width ?? 1280;
  const cubuk = seritT1.getByRole('listitem').first();
  if (en < 768) {
    const kap = seritT1.locator('xpath=..');
    expect(await kap.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
    expect(await kap.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect((await cubuk.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);
  } else {
    await expect(bolum.locator('.tc-pyq-km-dar').first()).toBeVisible();
  }
  await cubuk.scrollIntoViewIfNeeded();
  await expect(cubuk).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await bolum.getByRole('group', { name: 'Zaman aralığı' }).getByRole('button', { name: 'Hafta' }).click();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4395-zaman-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// 4567: Tablo · Gantt'ta 44 px'ten dar çubukta yazı (b, small) gizlenir, kırpık harf yan çubuğa karışmaz; ad ve süre aria adında ve ipucunda kalır.
// Telefonda çubuk en az 44 px çizildiği için ölçü 768 ve 1280'de.
test('Kokpit 4567: Tablo · Gantt dar çubukta yazı gizli, ad ve ipucu kalır', async ({ page, ac, ag }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', 'telefonda çubuk en az 44 px');
  await sunucu(page);
  await karmaAc(page, ac);
  await page.locator('[data-ld-mod="zaman"]').first().click();
  const bolum = page.getByRole('region', { name: 'Tezgâhlar: tablo ve Gantt' });
  await expect(bolum).toBeVisible();
  await bolum.getByRole('group', { name: 'Zaman aralığı' }).getByRole('button', { name: 'Hafta' }).click();
  const cubuklar = bolum.locator('.tc-pyq-km-cubuk');
  await expect(cubuklar.first()).toBeVisible();
  const olc = () => cubuklar.evaluateAll((l) => l.map((e) => ({
    en: e.getBoundingClientRect().width, ad: e.getAttribute('aria-label') ?? '', ipucu: e.getAttribute('title') ?? '',
    yazi: [...e.querySelectorAll(':scope > b, :scope > small')].some((y) => getComputedStyle(y).display !== 'none' && y.getBoundingClientRect().width > 0),
  })));
  await expect.poll(async () => (await olc()).some((c) => c.en < 44), 'Hafta ölçeğinde dar çubuk').toBe(true);
  for (const c of await olc()) {
    expect(c.ad).not.toBe('');
    expect(c.ipucu).toContain(c.ad.split(' · ')[0]!);
    if (c.en < 44) expect(c.yazi, `${c.ad}: dar çubukta yazı görünmez`).toBe(false);
    else if (c.en >= 60) expect(c.yazi, `${c.ad}: geniş çubukta yazı görünür`).toBe(true);
  }
  expect(ag.hatalar).toEqual([]);
});

// Siparişler: her emir bir satır; Tablo · Kanban'da adımlar kart, Tablo · Gantt'ta çubuk. Tablette ve Tablo · Gantt'ta Durum ve Adet ilk
// hücrede. Taşma yok.
test('Kokpit 4395: Siparişler Tablo · Kanban ve Tablo · Gantt emir satırlarıyla açılır; taşma yok', async ({ page, ac, ag }, bilgi) => {
  await sunucu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
  await ac('/plan/kokpit');
  await expect(page.locator('.tc-pyq')).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await page.locator('[data-ld-gorunum="siparis"]').first().click();
  await page.locator('[data-ld-mod="karma"]').first().click();
  const kanban = page.getByRole('region', { name: 'Siparişler: tablo ve kanban' });
  await expect(kanban.getByRole('list', { name: /işleri$/ })).toHaveCount(3);
  await expect(kanban.getByRole('list', { name: /işleri$/ }).first().getByRole('listitem')).toHaveCount(1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  const en = page.viewportSize()?.width ?? 1280;
  if (en >= 768 && en < 1280) await expect(kanban.getByRole('columnheader', { name: 'Durum' })).toBeHidden();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4395-siparis-kanban-${bilgi.project.name}.png` });
  await page.locator('[data-ld-mod="zaman"]').first().click();
  const zaman = page.getByRole('region', { name: 'Siparişler: tablo ve Gantt' });
  await expect(zaman.getByRole('list', { name: /zaman çizelgesi$/ })).toHaveCount(3);
  if (en >= 768) await expect(zaman.getByRole('columnheader', { name: 'Durum' })).toBeHidden();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4395-siparis-zaman-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// Taşıma (D5): taslak ve önizleme ağ katmanında uydurmadır; komut sırası oynatılarak görünüm kurulur (yalnız "tasi"). Geniş ekranda kart
// başka tezgâhın şeridine sürüklenir; telefonda sürükleme yok, Taşı düğmesinin listesinden seçilir. İkisinde de taslağa tek değişiklik
// yazılır, kart yeni şeridinde görünür, Geri al geri alır.
type Is = { job: string; m: string; S: number; C: number };
async function taslakSunucusu(page: Page) {
  const s = { satirlar: [] as { komut: Record<string, unknown>; ne: string; t: number; hata: null }[], surum: 0 };
  const ops = (): Record<string, Is> => {
    let o: Record<string, Is> = { ...OPS };
    for (const { komut: k } of s.satirlar) {
      const id = String(k['isId']), x = o[id], S = Number(k['baslangic']);
      if (k['tur'] === 'tasi' && x) o = { ...o, [id]: { ...x, m: String(k['tezgah']), S, C: S + (x.C - x.S) } };
    }
    return o;
  };
  const c = () => { const b = calisma(); return { ...b, plan: { ...b.plan, ops: ops() } }; };
  const cevap = () => ({ taslak: s.satirlar.length === 0 ? null : { surum: s.surum, tabanSurum: 1, satirlar: s.satirlar }, calisma: c(), surum: 1 });
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: c(), surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, cevap()));
  await page.route('**/api/plan/taslagim/komut', (r) => {
    const k = (r.request().postDataJSON() as { komut: Record<string, unknown> }).komut;
    s.satirlar.push({ komut: k, ne: `tasi ${String(k['isId'])}`, t: 0, hata: null }); s.surum += 1;
    return json(r, cevap());
  });
  await page.route('**/api/plan/taslagim/geri-al', (r) => { s.satirlar.pop(); s.surum += 1; return json(r, cevap()); });
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const id = q.get('isId') ?? '', S = Number(q.get('baslangic')), x = ops()[id];
    return json(r, { calismaSurumu: 1, gecerli: true, ileti: null, isler: x ? [{ isId: id, tezgah: q.get('tezgah'), S, C: S + (x.C - x.S), eskiTezgah: x.m, eskiS: x.S, tur: 'tasinan' }] : [] });
  });
  return s;
}
// Chromium'da sürükle-bırak sentetik olaylarla (aynı DataTransfer): fareyle sürükleme başsız tarayıcıda şeride ulaşmıyor.
async function surukle(page: Page, kaynak: string, hedef: string): Promise<void> {
  await page.evaluate(([k, h]) => {
    const a = document.querySelector(k), b = document.querySelector(h);
    if (!a || !b) throw new Error('sürükleme öğesi yok');
    const dt = new DataTransfer();
    a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    b.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    b.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    a.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, [kaynak, hedef] as const);
}

test('Kokpit 4395: Tablo · Kanban taşıma taslağa yazar, kart yeni şeridinde, Geri al geri alır; telefonda Taşı ile; taşma yok', async ({ page, ac, ag }, bilgi) => {
  const s = await taslakSunucusu(page);
  const bolum = await karmaAc(page, ac);
  const en = page.viewportSize()?.width ?? 1280;
  const t1 = bolum.getByRole('list', { name: 'ORN-T1 işleri' }), t3 = bolum.getByRole('list', { name: 'ORN-T3 işleri' });
  await expect(t1.getByRole('listitem')).toHaveCount(2);
  if (en < 768) {
    await expect(bolum.locator('.tc-pyq-km-serit [draggable="true"]')).toHaveCount(0);
    await expect(page.getByText(/Taşı'ya basın/)).toBeVisible();
    const dugme = t1.getByRole('button', { name: /S1 1\. adımı başka tezgâha taşı/ });
    await dugme.scrollIntoViewIfNeeded();
    await dugme.click();
    await t1.getByRole('group', { name: 'Taşınacak tezgâh' }).getByRole('button', { name: /ORN-T3/ }).click();
  } else {
    await expect(bolum.locator('.tc-pyq-km-serit [draggable="true"]').first()).toBeVisible();
    await surukle(page, '[aria-label="ORN-T1 işleri"] article[draggable="true"]', '[aria-label="ORN-T3 işleri"]');
  }
  await expect.poll(() => s.satirlar.length).toBe(1);
  expect(s.satirlar[0]?.komut).toMatchObject({ tur: 'tasi', tezgah: 'M3' });
  await expect(t3.getByRole('listitem')).toHaveCount(1);
  await expect(t1.getByRole('listitem')).toHaveCount(1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4395-tasima-${bilgi.project.name}.png` });
  await page.getByRole('button', { name: 'Geri al' }).first().click();
  await expect(t1.getByRole('listitem')).toHaveCount(2);
  await expect(t3).toContainText('İş yok');
  expect(ag.hatalar).toEqual([]);
});

// Çok veri: 300 emir, 40 tezgâh; bir tezgâhta 70 iş. Şeritte en çok 40 kart çizilir, kalanı "+N iş daha"; sayfa taşmaz (süre iddiası yok).
test('Kokpit 4395: çok veride şerit başına 40 kart ve "+N iş daha"; taşma yok', async ({ page, ac, ag }) => {
  const tezgahlar = Array.from({ length: 40 }, (_, i) => ({ id: `M${String(i + 1)}`, kod: `ORN-T${String(i + 1)}`, ad: `Deneme tezgâh ${String(i + 1)}` }));
  const ops: Record<string, { job: string; m: string; S: number; C: number }> = {};
  const J: Record<string, { C: number; T: number }> = {};
  for (let i = 0; i < 300; i++) {
    const job = `S${String(i + 1)}`, m = i < 70 ? 'M1' : `M${String(2 + (i % 39))}`, S = 12 + (i < 70 ? i : Math.floor(i / 39)) * 2;
    ops[`${job}.a1`] = { job, m, S, C: S + 2 }; J[job] = { C: S + 2, T: 0 };
  }
  const c = {
    ...calisma(),
    D: {
      ...calisma().D, tezgahlar,
      siparisler: Object.keys(J).map((id) => ({ id, urun: 'U1', adet: 2, termin: '2026-11-30 17:00' })),
      urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: tezgahlar.map((t) => ({ id: t.id, cevrim: 60 })) }] }],
    },
    plan: { dataVer: 3, ops, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J },
  };
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: c, surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, { taslak: null, calisma: c, surum: 1 }));
  const bolum = await karmaAc(page, ac);
  const t1 = bolum.getByRole('list', { name: 'ORN-T1 işleri' });
  await expect(t1.getByRole('listitem')).toHaveCount(40);
  await expect(t1).toContainText('+30 iş daha');
  await expect(bolum.getByRole('list', { name: /işleri$/ })).toHaveCount(40);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
