import type { Page } from '@playwright/test';
import { bakisSec, kipSec } from './kokpit-gorunum.ts';
import { ac5518, sunucu } from './kokpit-sira-sunucusu.ts';
import { expect, test } from './ortak.ts';

// 5643: iş, imleç son yerine varır varmaz bırakılınca da imlecin olduğu yere girer. Son hareket ile bırakma aynı anda verilir: arada çizim
// olmaz. Olaylar bu yüzden sayfanın içinden gönderilir; farenin ve parmağın kendi yolu öteki Kokpit testlerindedir.
test.use({ hesap: 'ornek.yonetici' });

interface Nokta { x: number; y: number }
type Adim = [tur: string, yer: Nokta];
// Listedeki olaylar aynı anda gider; her olay o noktada görünen öğeye, parmakta hep basılan öğeye düşer.
const birden = (page: Page, tur: 'mouse' | 'touch', adimlar: Adim[], kimlik = 7) => page.evaluate(({ tur, adimlar, kimlik }) => {
  const w = window as unknown as { basilan?: Element };
  for (const [ad, { x, y }] of adimlar) {
    const alt = document.elementFromPoint(x, y)!;
    if (ad === 'pointerdown') w.basilan = alt;
    (tur === 'touch' ? w.basilan! : alt).dispatchEvent(new PointerEvent(ad, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: kimlik, pointerType: tur, isPrimary: true, buttons: ad === 'pointerup' ? 0 : 1 }));
  }
}, { tur, adimlar, kimlik });
const cizilsin = (page: Page) => page.evaluate(() => new Promise<void>((t) => { requestAnimationFrame(() => { setTimeout(t, 50); }); }));

for (const tur of ['mouse', 'touch'] as const) {
  test(`Kokpit 5643 hızlı bırakma: Gantt'ta ${tur === 'mouse' ? 'fareyle' : 'parmakla'} son harekette, son hareketten ileride ve tek hamlede bırakılan iş imlecin yerine girer`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g360', '360: tahta yok');
    const s = await sunucu(page, true), { tahta } = await ac5518(page, ac);
    const nokta = async (id: string, pay: number): Promise<Nokta> => { const b = (await tahta.locator(`[data-is="${id}"]`).boundingBox())!; return { x: b.x + b.width * pay, y: b.y + b.height / 2 }; };
    const yazilan = async (n: number) => { await expect.poll(() => s.komutlar.length).toBe(n); return s.komutlar[n - 1]; };
    const geri = async () => { const serit = page.locator('[data-tasima="sonuc"]'); await serit.getByRole('button', { name: 'Geri al' }).click(); await expect(page.locator('[data-tasima]')).toHaveCount(0); };
    if (tur === 'touch') await tahta.locator('[data-is="C.a1"]').click();
    const c = await nokta('C.a1', 0.1), yakin = { x: c.x - 20, y: c.y }, b = await nokta('B.a1', 0.25), a = await nokta('A.a1', 0.25);

    // Önce B'nin önü çizilir; A'nın önüne geçen hareket ile bırakma aynı anda gelir.
    await birden(page, tur, [['pointerdown', c], ['pointermove', yakin]]); await cizilsin(page);
    await birden(page, tur, [['pointermove', b]]); await cizilsin(page);
    await birden(page, tur, [['pointermove', a], ['pointerup', a]]);
    expect(await yazilan(1)).toMatchObject({ isId: 'C.a1', sira: ['C.a1'] });
    await geri();

    // Son hareket B'nin önündedir, A'nın önünde bırakılır.
    await birden(page, tur, [['pointerdown', c], ['pointermove', yakin]]); await cizilsin(page);
    await birden(page, tur, [['pointermove', b]]); await cizilsin(page);
    await birden(page, tur, [['pointerup', a]]);
    expect(await yazilan(2)).toMatchObject({ isId: 'C.a1', sira: ['C.a1'] });
    await geri();

    // Bütün hareket tek çizimden önce biter.
    await birden(page, tur, [['pointerdown', c], ['pointermove', yakin], ['pointermove', a], ['pointerup', a]]);
    expect(await yazilan(3)).toMatchObject({ isId: 'C.a1', sira: ['C.a1'] });
  });
}

test('Kokpit 5643 hızlı bırakma: ekranda önceden duran avuç kalkınca iş bırakılmaz, sürükleyen parmak kalkınca onun yerine girer', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name === 'g360', '360: tahta yok');
  const s = await sunucu(page, true), { tahta } = await ac5518(page, ac);
  const nokta = async (secici: string, pay: number): Promise<Nokta> => { const b = (await tahta.locator(secici).boundingBox())!; return { x: b.x + b.width * pay, y: b.y + b.height / 2 }; };
  await tahta.locator('[data-is="C.a1"]').click();
  const c = await nokta('[data-is="C.a1"]', 0.1), b = await nokta('[data-is="B.a1"]', 0.25), avuc = { x: c.x + 150, y: (await nokta('[data-satir="M2"]', 0.5)).y };
  await birden(page, 'touch', [['pointerdown', avuc]], 3);
  await birden(page, 'touch', [['pointerdown', c], ['pointermove', { x: c.x - 20, y: c.y }]]); await cizilsin(page);
  await birden(page, 'touch', [['pointermove', b]]); await cizilsin(page);
  await birden(page, 'touch', [['pointerup', avuc]], 3); await cizilsin(page);
  await expect(tahta).toHaveAttribute('data-tasima', '');
  expect(s.komutlar).toEqual([]);
  await birden(page, 'touch', [['pointerup', b]]);
  await expect.poll(() => s.komutlar).toMatchObject([{ tur: 'istasyon-sira', tezgah: 'M1', isId: 'C.a1', sira: ['A.a1', 'C.a1'] }]);
});

// Listede ve kanbanda parmak, tarayıcının sürükle-bırak olaylarını oynatır; fare aynı işleyicilere gider. Tutamak yalnız dokunmatik ekranda görünür.
test.describe(() => {
  test.use({ hasTouch: true });
  test('Kokpit 5643 hızlı bırakma: tabloda ve kanbanda son hareketle birlikte ya da ondan ileride bırakılan iş, bırakıldığı yere girer', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g360', '360: tutamak yok');
    const s = await sunucu(page), { kokpit } = await ac5518(page, ac), serit = page.locator('[data-tasima="sonuc"]');
    const nokta = async (secici: string, ox: number, oy: number): Promise<Nokta> => { const b = (await kokpit.locator(secici).boundingBox())!; return { x: b.x + b.width * ox, y: b.y + b.height * oy }; };
    const dene = async (tut: string, yol: Nokta, son: Nokta, beklenen: Record<string, unknown>): Promise<void> => {
      for (const hareketli of [true, false]) {
        const once = s.komutlar.length, t = await nokta(tut, 0.5, 0.5);
        await birden(page, 'touch', [['pointerdown', t], ['pointermove', { x: t.x, y: t.y - 10 }]]); await cizilsin(page);
        await birden(page, 'touch', [['pointermove', yol]]); await cizilsin(page);
        await birden(page, 'touch', hareketli ? [['pointermove', son], ['pointerup', son]] : [['pointerup', son]]);
        await expect.poll(() => s.komutlar.length).toBe(once + 1);
        expect(s.komutlar.at(-1)).toMatchObject(beklenen);
        await serit.getByRole('button', { name: 'Geri al' }).click();
        await expect(page.locator('[data-tasima]')).toHaveCount(0);
      }
    };
    await kipSec(kokpit, 'Kanban');
    await expect(kokpit.locator('[data-kanban-kart="C.a1"] .tc-pyq-psb-tut')).toBeVisible();
    await dene('[data-kanban-kart="C.a1"] .tc-pyq-psb-tut', await nokta('[data-kanban-kart="B.a1"]', 0.5, 0.2), await nokta('[data-kanban-kart="A.a1"]', 0.5, 0.2), { tur: 'istasyon-sira', isId: 'C.a1', sira: ['C.a1'] });

    await bakisSec(kokpit, 'Emirler'); await kipSec(kokpit, 'Tablo');
    const satir = 'tr[data-ps-satir] >> nth=';
    await expect(kokpit.locator(`${satir}3`)).toBeVisible();
    const tutulan = await kokpit.locator(`${satir}3`).getAttribute('data-ps-satir').then((k) => k!.replace('k:', ''));
    await dene(`${satir}3 >> .tc-pyq-ps-tut`, await nokta(`${satir}1`, 0.3, 0.2), await nokta(`${satir}0`, 0.3, 0.2), { tur: 'sira' });
    expect(s.komutlar.slice(-2).map((k) => (k['sira'] as string[])[0])).toEqual([tutulan, tutulan]);
  });
});
