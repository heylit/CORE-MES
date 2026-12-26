import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4285: emir sayfasının "Adımlar ve hazırlık" tablosu sadedir. Satırda yalnız o adımda gereken maddelerin sayısı ve eksik çipleri; makine ve
// başlangıç kendi sütununda, telefonda kartın satırında; telefonda dört özet 2x2 ve ek adımın kaldır düğmesi adın üstüne binmez. Örnek emir ORN tohumundandır.
test.use({ hesap: 'ornek.planlama' });

const emirAc = async (page: Page, ac: (yol: string) => Promise<void>): Promise<void> => {
  await ac('/uretim-emirleri');
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-00002/ }).first().click();
  await expect(page.getByRole('region', { name: 'Adımlar ve hazırlık' })).toBeVisible();
};
// Tohumda kayıtlı plan yok: emir sayfası plan yerleşimini sorar, sunucu 409 verir (bu işten bağımsız, sayfa planı olmadan çizer).
const beklenmeyen = (hatalar: readonly string[]) => hatalar.filter((h) => !h.includes('409 GET /api/plan/motor-yerlesimi') && !h.includes('status of 409'));
const satir = (page: Page, op: number) => page.locator(`.tc-at tr[data-satir="${String(op)}"]`);

test('satırda gereken madde sayısı ve eksik çip; makine her ölçüde görünür; sayfa yatay taşmaz', async ({ page, ag, ac }) => {
  // cnc-kurulum-yeni aynı örnek emrin NC hazırlığını kalıcı başlatır; o dosya önce koşarsa OP 20'ye bir çip eklenir ve sütun genişler.
  // Ölçü örnek verinin kendi maddeleriyle alınır: NC maddesi cevapta "gerekmez" yapılır (veritabanı değişmez).
  await page.route(/\/api\/adimli-emirler\/\d+\/adim-durumu(\?|$)/, async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { adimlar?: { maddeler: { madde: string; hal: string; ham: string }[] }[] };
    for (const m of (g.adimlar ?? []).flatMap((a) => a.maddeler)) if (m.madde === 'cnc') m.hal = m.ham = 'gerekmez';
    await r.fulfill({ response: c, json: g });
  });
  await emirAc(page, ac);
  const tablo = page.getByRole('table', { name: 'Adımlar ve hazırlık' });
  await expect(tablo.locator('tr[data-satir]').first()).toBeVisible();
  // Eski 28 kutuluk matris ve "Matris sırası" satırı yok; her açık adımda "N/M hazır" ya da bitmiş adımda "Adım bitti".
  await expect(page.getByText(/Matris sırası/)).toHaveCount(0);
  await expect(page.getByRole('group', { name: /hazırlık matrisi$/ })).toHaveCount(0);
  await expect(satir(page, 10).getByText('Adım bitti')).toBeVisible();
  await expect(satir(page, 20).getByText(/^\d+\/\d+ hazır$/)).toBeVisible();
  await expect(satir(page, 20).getByRole('group', { name: 'OP 20 eksik hazırlık' })).toBeVisible();
  // Makine ve istasyon geniş tabloda kendi sütununda, telefonda kartın satırındadır.
  await expect(satir(page, 20).getByText('Örnek Freze 1', { exact: false }).filter({ visible: true }).first()).toBeVisible();
  // 4678: geniş ekranda durum ve hazırlık kaydırmadan tam okunur (sağa sabit işlem sütununun altında da kalmaz).
  if ((page.viewportSize()?.width ?? 0) >= 1280) {
    const { sag, sinir } = await tablo.evaluate((t) => {
      const kap = t.closest('.tc-tablo-kap')?.getBoundingClientRect().right ?? 0;
      return { sag: t.querySelector('th[data-sutun="hazirlik"]')?.getBoundingClientRect().right ?? Infinity, sinir: t.querySelector('th[data-sutun="islem"]')?.getBoundingClientRect().left ?? kap };
    });
    expect(sag, 'Hazırlık sütunu ilk ekrana sığar').toBeLessThanOrEqual(sinir + 1);
  }
  // Telefonda ve tablette çip parmak boyunda.
  if ((page.viewportSize()?.width ?? 1280) < 1024) {
    expect((await satir(page, 20).getByRole('group', { name: 'OP 20 eksik hazırlık' }).getByRole('button').first().boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  expect(beklenmeyen(ag.hatalar)).toEqual([]);
  expect(ag.yazmalar, 'okuma yazmaz').toEqual([]);
});

test('açılan adımda "Elle değiştir" düğmesi maddenin yazısına ve bağlantısına binmez', async ({ page, ac }) => {
  await emirAc(page, ac);
  await page.goto(`${page.url().split('?')[0]!}?op=10`);
  const maddeler = page.locator('.tc-at-madde').filter({ has: page.getByRole('button', { name: /^Elle değiştir… / }) }).filter({ visible: true });
  await expect(maddeler.first()).toBeVisible();
  const binen = await maddeler.evaluateAll((l) => l.filter((m) => {
    const e = m.querySelector('.tc-at-madde-eylem')!.getBoundingClientRect();
    return [...m.querySelectorAll('.tc-at-madde-detay > *')].some((x) => {
      const r = x.getBoundingClientRect();
      return r.right > e.left + 1 && r.left < e.right - 1 && r.bottom > e.top + 1 && r.top < e.bottom - 1;
    });
  }).map((m) => m.textContent));
  expect(binen).toEqual([]);
});

test('telefonda dört özet 2x2; ek adımın düğmeleri adın üstüne binmez', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 1280) > 480, 'yalnız telefon');
  // 4298: örnek emir yeni kontrol modeliyle açılır; fasondan sonra kendiliğinden ek kontrol adımı yoktur. Yerleşimi sınamak için plan kaynağı
  // cevabına başlamamış bir ek adım konur (veritabanı değişmez, öteki testler aynı örnek emri okur).
  await page.route('**/api/plan/planlama-kaynagi*', async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { emirler?: { orders: { no: string; adimlar?: { opNo: number }[]; ekAdimlar?: unknown[] }[] } | null };
    for (const o of g.emirler?.orders ?? []) {
      if (!o.no.startsWith('MM-ORN-00002') || (o.ekAdimlar?.length ?? 0) > 0) continue;
      const son = Math.max(10, ...(o.adimlar ?? []).map((a) => a.opNo));
      o.ekAdimlar = [{ opNo: son + 5, tur: 'ek', ad: 'ORN ek kontrol', opId: null, durum: 'bekliyor', saglam: null }];
    }
    await r.fulfill({ response: c, json: g });
  });
  await emirAc(page, ac);
  // 4293: Son durum kutusu dört özetin altında satırın tamamını kaplar.
  const ustler = await page.locator('.tc-emir-ozetler > .tc-emir-ozet:not(.tc-am-sd-kutu)').evaluateAll((l) => l.map((d) => Math.round(d.getBoundingClientRect().top)));
  expect(ustler).toHaveLength(4);
  expect(ustler[0], 'ilk iki özet yan yana').toBe(ustler[1]);
  expect(ustler[2], 'son iki özet yan yana').toBe(ustler[3]);
  const [grup, sonDurum] = await Promise.all([page.locator('.tc-emir-ozetler').boundingBox(), page.locator('.tc-am-sd-kutu').boundingBox()]);
  if (sonDurum !== null) {
    expect(sonDurum.y, 'Son durum özetlerin altında').toBeGreaterThan(ustler[3] ?? 0);
    // İki yandaki ince kenarlık kutunundur.
    expect(Math.abs(sonDurum.width - (grup?.width ?? 0)), 'Son durum satırın tamamı').toBeLessThanOrEqual(2);
  }
  const kaldir = page.getByRole('button', { name: /^OP \d+ ek adımını kaldır$/ }).first();
  await kaldir.scrollIntoViewIfNeeded();
  const s = page.locator('.tc-at tr[data-satir]').filter({ has: kaldir });
  const [d, ad] = await Promise.all([kaldir.boundingBox(), s.locator('.tc-at-adim-ad').filter({ visible: true }).boundingBox()]);
  const kesisir = d!.x < ad!.x + ad!.width && ad!.x < d!.x + d!.width && d!.y < ad!.y + ad!.height && ad!.y < d!.y + d!.height;
  expect(kesisir, 'kaldır düğmesi adın üstüne binmez').toBe(false);
  expect(beklenmeyen(ag.hatalar)).toEqual([]);
});
