import type { Locator, Page } from '@playwright/test';
import { bakisSec, kipSec } from './kokpit-gorunum.ts';
import { ac5518, sunucu } from './kokpit-sira-sunucusu.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5518: tablette parmakla sürükleme. Tablo ve kanban tutamaktan, Gantt seçili çubuktan; gövdeden dokununca sayfa kayar. İkinci parmak,
// dokunuşun kesilmesi ve dışarı bırakma taşımaz. Dokunuş tarayıcının giriş katmanından gelir (Chromium benzetimi; gerçek tablet değildir). Dokunma
// benzetiminde Chromium farenin sürükle-bırakını başlatmaz; listede ve kanbanda fare yolu planlama-kokpit-plan-sirasi.spec.ts'tedir.
test.use({ hesap: 'ornek.yonetici', hasTouch: true });

interface Nokta { x: number; y: number }
interface Parmak { bas: (a: Nokta) => Promise<void>; git: (b: Nokta) => Promise<void>; kaldir: () => Promise<void>; kes: () => Promise<void>; ikinci: () => Promise<void> }
async function parmakKur(page: Page): Promise<Parmak> {
  const cdp = await page.context().newCDPSession(page);
  let yer: Nokta = { x: 0, y: 0 };
  const yolla = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', touchPoints: { x: number; y: number; id?: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  return {
    bas: async (a) => { yer = a; await yolla('touchStart', [{ ...a, id: 0 }]); },
    git: async (b) => { const a = yer; for (let i = 1; i <= 10; i++) { yer = { x: a.x + (b.x - a.x) * i / 10, y: a.y + (b.y - a.y) * i / 10 }; await yolla('touchMove', [{ ...yer, id: 0 }]); await page.waitForTimeout(20); } },
    kaldir: async () => { await yolla('touchEnd', []); },
    kes: async () => { await yolla('touchCancel', []); },
    ikinci: async () => { await yolla('touchStart', [{ ...yer, id: 0 }, { x: yer.x + 60, y: yer.y + 60, id: 1 }]); },
  };
}
const orta = async (l: Locator, ox = 0.5, oy = 0.5): Promise<Nokta> => { const b = (await l.boundingBox())!; return { x: b.x + b.width * ox, y: b.y + b.height * oy }; };

test('Kokpit 5518 dokunma: tabloda ve kanbanda iş tutamağından parmakla sürüklenir; gövdeden dokunma, ikinci parmak, kesilme ve dışarı bırakma yazmaz, sonra sürükleme yine çalışır', async ({ page, ac, ag }, bilgi) => {
  const s = await sunucu(page);
  const serit = page.locator('[data-tasima]');
  if (bilgi.project.name === 'g360') {
    // Telefonda tutamak yok; ↑ ↓ durur.
    await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
    await ac('/plan/kokpit');
    const kokpit = page.locator('.tc-pyq');
    await expect(kokpit).toBeVisible({ timeout: 20_000 });
    await expect(kokpit.locator('.tc-pyq-psb-tut:visible')).toHaveCount(0);
    return;
  }
  const { kokpit } = await ac5518(page, ac), p = await parmakKur(page);
  await bakisSec(kokpit, 'Emirler'); await kipSec(kokpit, 'Tablo');
  const satirlar = kokpit.locator('tr[data-ps-satir]'), tutamak = (i: number) => satirlar.nth(i).locator('.tc-pyq-ps-tut');
  await expect(tutamak(3)).toBeVisible();
  await expect(kokpit.locator('.tc-pyq-ps-oklar:visible')).toHaveCount(0);
  const olcu = (await tutamak(3).boundingBox())!;
  expect(Math.min(olcu.width, olcu.height)).toBeGreaterThanOrEqual(44);
  await tutamak(3).scrollIntoViewIfNeeded();
  const kaynak = await orta(tutamak(3)), hedef = await orta(satirlar.nth(1), 0.3, 0.2);

  // Yazmayan yollar.
  await p.bas(kaynak); await p.git(hedef);
  await expect(satirlar.nth(1)).toHaveAttribute('data-birak', 'once');
  await expect(page.locator('.tc-pyq-imlec-ipucu')).toBeVisible();
  const kutu = (await page.locator('.tc-pyq-imlec-ipucu').boundingBox())!;
  expect(kutu.y + kutu.height).toBeLessThan(hedef.y);
  if (process.env['TMIV2_EKRAN_GORUNTU']) await page.screenshot({ path: `${process.env['TMIV2_EKRAN_GORUNTU']}/5518-parmak-tablo-${bilgi.project.name}.png` });
  await p.ikinci(); await p.kaldir();
  await expect(kokpit.locator('[data-birak]')).toHaveCount(0);
  await p.bas(kaynak); await p.git(hedef); await p.kes();
  await expect(kokpit.locator('[data-birak]')).toHaveCount(0);
  await p.bas(kaynak); await p.git({ x: kaynak.x + 60, y: 20 }); await p.kaldir();
  await p.bas(await orta(satirlar.nth(3), 0.4)); await p.git(hedef); await p.kaldir();
  expect(s.komutlar).toEqual([]);

  // Tutamaktan bırakma.
  await tutamak(3).scrollIntoViewIfNeeded();
  await p.bas(await orta(tutamak(3))); await p.git(await orta(satirlar.nth(1), 0.3, 0.2)); await p.kaldir();
  await expect.poll(() => s.komutlar.map((k) => k.tur)).toEqual(['sira']);
  await expect(kokpit.locator('[data-tutulan]')).toHaveCount(0);
  await serit.getByRole('button', { name: 'Geri al' }).click();
  await expect.poll(() => s.satirlar.length).toBe(0);

  // Kanban: istasyon kuyruğunda kart tutamağından.
  await bakisSec(kokpit, 'İstasyonlar'); await kipSec(kokpit, 'Kanban');
  const kart = (id: string) => kokpit.locator(`[data-kanban-kart="${id}"]`), kt = kart('C.a1').locator('.tc-pyq-psb-tut');
  await expect(kt).toBeVisible();
  const ko = (await kt.boundingBox())!;
  expect(Math.min(ko.width, ko.height)).toBeGreaterThanOrEqual(44);
  await kart('C.a1').scrollIntoViewIfNeeded();
  await p.bas(await orta(kart('C.a1'), 0.3)); await p.git(await orta(kart('B.a1'), 0.3, 0.2)); await p.kaldir();
  expect(s.komutlar).toHaveLength(1);
  await p.bas(await orta(kt)); await p.git(await orta(kart('B.a1'), 0.5, 0.2));
  if (process.env['TMIV2_EKRAN_GORUNTU']) await page.screenshot({ path: `${process.env['TMIV2_EKRAN_GORUNTU']}/5518-parmak-kanban-${bilgi.project.name}.png` });
  await p.kaldir();
  await expect.poll(() => s.komutlar.at(-1)).toMatchObject({ tur: 'istasyon-sira', tezgah: 'M1', isId: 'C.a1', sira: ['A.a1', 'C.a1'] });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 5518 dokunma: Gantt\'ta seçili çubuk parmakla taşınır, seçili olmayan kaydırır; kesilme, ikinci parmak, ekranın dönmesi ve dışarı bırakma yazmaz; kenarda tahta kayar', async ({ page, ac, ag }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  const s = await sunucu(page), { tahta } = await ac5518(page, ac), p = await parmakKur(page);
  const cubuk = (id: string) => tahta.locator(`[data-is="${id}"]`), hayalet = tahta.locator('.tc-pyq-hayalet[data-sira]'), serit = page.locator('[data-tasima]');
  // Seçili olmayan: taşınmaz.
  await p.bas(await orta(cubuk('D.a1'))); await p.git(await orta(cubuk('B.a1'), 0.25)); await p.kaldir();
  await expect(serit).toHaveCount(0);
  await tahta.evaluate((el) => { el.scrollTo({ left: 0 }); });
  // Kayan sayfada ilk dokunuş yalnız kaymayı durdurur.
  await page.waitForTimeout(600);
  // İlk dokunuş seçer ve bilgi kartını açar; sürükleme başlayınca kart kapanır.
  const d = await orta(cubuk('D.a1'));
  await page.touchscreen.tap(d.x, d.y);
  await expect(cubuk('D.a1')).toHaveAttribute('aria-pressed', 'true');
  await expect(cubuk('D.a1')).toHaveCSS('touch-action', 'none');
  const surukle = async () => { await p.bas(await orta(cubuk('D.a1'))); await p.git(await orta(cubuk('B.a1'), 0.25)); await expect(hayalet).toBeVisible(); };
  const dondur = () => page.evaluate(() => { window.dispatchEvent(new Event('orientationchange')); });
  for (const kes of [p.ikinci, p.kes, dondur]) {
    await surukle();
    await kes();
    await expect(hayalet).toHaveCount(0);
    if (kes !== p.kes) await p.kaldir();
    await expect(serit).toHaveCount(0);
  }
  await surukle();
  await p.git({ x: 300, y: 20 }); await p.kaldir();
  await expect(serit).toHaveCount(0);
  await expect(hayalet).toHaveCount(0);

  await surukle();
  await expect(page.locator('.tc-pyq-pano[data-kip="kart"]')).toHaveCount(0);
  await expect(page.locator('.tc-pyq-menu')).toHaveCount(0);
  if (process.env['TMIV2_EKRAN_GORUNTU']) await page.screenshot({ path: `${process.env['TMIV2_EKRAN_GORUNTU']}/5518-parmak-gantt-${bilgi.project.name}.png` });
  await p.kaldir();
  await expect.poll(() => s.komutlar).toEqual([{ tur: 'istasyon-sira', tezgah: 'M1', isId: 'D.a1', sira: ['A.a1', 'D.a1'] }]);
  await expect(page.locator('[data-sira-sonucu]')).toBeVisible();

  // Sağ kenarda duran parmak: tahta kayar, hedef ilerler.
  const kenar = async () => { const k = (await tahta.boundingBox())!; return { x: k.x + k.width - 6, y: (await orta(cubuk('D.a1'))).y }; };
  await p.bas(await orta(cubuk('D.a1'), 0.3)); await p.git(await kenar());
  const once = await tahta.evaluate((el) => el.scrollLeft);
  await expect.poll(() => tahta.evaluate((el) => el.scrollLeft)).toBeGreaterThan(once + 40);
  await p.kes();
  expect(s.komutlar).toHaveLength(1);
  // Yarım durum kalmaz: farede sürükleme çalışır.
  await tahta.evaluate((el) => { el.scrollTo({ left: 0 }); });
  const x = await orta(cubuk('B.a1'), 0.1), y = await orta(cubuk('A.a1'), 0.2);
  await page.mouse.move(x.x, x.y); await page.mouse.down(); await page.mouse.move(y.x, y.y, { steps: 8 });
  await expect(hayalet).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => s.komutlar).toHaveLength(2);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('Kokpit 5518 dokunma: planı düzenleme yetkisi olmayan kişi çubuğu parmakla ya da fareyle taşıyamaz, tabloda tutamak görmez', async ({ page, ac, ag }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  await page.route('**/api/oturum', async (r) => {
    const cevap = await r.fetch(), { kullanici } = await cevap.json() as { kullanici: { islemler: string[] } };
    await r.fulfill({ response: cevap, json: { kullanici: { ...kullanici, islemler: kullanici.islemler.filter((i) => i !== 'plan.yaz') } } });
  });
  const s = await sunucu(page), { kokpit, tahta } = await ac5518(page, ac), p = await parmakKur(page);
  const cubuk = (id: string) => tahta.locator(`[data-is="${id}"]`), hayalet = tahta.locator('.tc-pyq-hayalet[data-sira]');
  const d = await orta(cubuk('D.a1'));
  await page.touchscreen.tap(d.x, d.y);
  await expect(cubuk('D.a1')).toHaveAttribute('aria-pressed', 'true');
  await p.bas(await orta(cubuk('D.a1'))); await p.git(await orta(cubuk('B.a1'), 0.25));
  await expect(hayalet).toHaveCount(0);
  await p.kaldir();
  await tahta.evaluate((el) => { el.scrollTo({ left: 0 }); });
  const x = await orta(cubuk('D.a1')), y = await orta(cubuk('B.a1'), 0.25);
  await page.mouse.move(x.x, x.y); await page.mouse.down(); await page.mouse.move(y.x, y.y, { steps: 8 });
  await expect(hayalet).toHaveCount(0);
  await page.mouse.up();
  await bakisSec(kokpit, 'Emirler'); await kipSec(kokpit, 'Tablo');
  await expect(kokpit.locator('tr[data-ps-satir]').first()).toBeVisible();
  await expect(kokpit.locator('.tc-pyq-ps-tut')).toHaveCount(0);
  expect(s.komutlar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});
