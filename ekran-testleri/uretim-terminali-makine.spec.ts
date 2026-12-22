import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4693: bir iş tek makineye yazılır; istasyon yönetimi olmayan operatör makineyi telefonda, tablette ve makineye bağlı cihazda da seçer.
// Paketler ve istasyonun ek makineleri tarayıcıda uydurulur (ORN- sentetik); başlatma sunucuya yazılmaz.
test.use({ hesap: 'ornek.operator1' });

const paket = (kimlik: string, n: number, mc: string) => ({
  id: kimlik, no: `ORN-UE-4693${String(n)}`, opType: 'cnc', st: {}, partNo: 'ORN-MM-4693', part: 'ORN FLANŞ', proje: 'ORN-P', rev: 'B',
  op: `Op ${String(n * 10)} · Tornalama`, machine: 'ORN-TORNA-1', mc, target: 40, cycle: 30, due: '2026-12-31', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], steps: [], seq: n, status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Ekran',
});
interface Tesis { mcs: { id: string; name: string; st: string }[] }

async function ac(page: Page, git: (yol: string) => Promise<void>, bagli: string | null, ek: object = {}): Promise<void> {
  const t = String(Date.now());
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [1, 2].map((n) => ({ kimlik: `${t}-${String(n)}`, surum: 1, govde: paket(`${t}-${String(n)}`, n, bagli ?? 'ORN-CNC-T1') })).map((b) => ({ ...b, govde: { ...b.govde, ...ek } })) } }));
  await page.route(/\/api\/arkon\/belgeler\/kv\/plant(\?.*)?$/, async (r) => {
    const c = await r.fetch();
    const j = await c.json() as { belge: { govde: { v: Tesis } } };
    for (const kod of ['ORN-CNC-T8', 'ORN-CNC-T9']) j.belge.govde.v.mcs.push({ id: kod, name: `Örnek ${kod}`, st: 'ORN-TORNA-1' });
    await r.fulfill({ response: c, json: j });
  });
  await page.addInitScript((m) => {
    localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1'));
    if (m) localStorage.setItem('arkon:machine', JSON.stringify(m));
  }, bagli);
  await git('/uretim-terminali');
}
// Darda üst çubuğun altındaki şerit, genişte üst çubuktaki kutu; ikisi de aynı pencereyi açar.
const makineYeri = (page: Page) => page.locator('button.tc-ay1-makine-serit, button.tc-ay1-yer[title^="Makine"]').first();

for (const [ad, bagli, ilk] of [['istasyona bağlı cihazda', null, 'ORN-CNC-T1'], ['makineye bağlı cihazda', 'ORN-CNC-T8', 'ORN-CNC-T8']] as const) {
  test(`${ad} operatör işin makinesini seçer; ikinci seçim birincinin yerine geçer`, async ({ page, ac: git }) => {
    await ac(page, git, bagli);
    await expect(makineYeri(page)).toContainText(ilk, { timeout: 20_000 });
    await makineYeri(page).click();
    const pencere = page.getByRole('dialog', { name: 'İstasyon ve makine' });
    const makine = (kod: string) => pencere.getByRole('radio', { name: new RegExp(kod) });
    await makine('ORN-CNC-T9').click();
    await expect(makine('ORN-CNC-T9')).toBeChecked();
    await makine('ORN-CNC-T1').click();
    await expect(makine('ORN-CNC-T1')).toBeChecked();
    await expect(pencere.getByRole('radio', { checked: true })).toHaveCount(1);
    await makine('ORN-CNC-T9').click();
    // Yetkisiz: cihazın bağı operatörün değildir.
    await expect(pencere.getByRole('button', { name: 'Bu cihazı yere bağla' })).toHaveCount(0);
    expect(await pencere.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await expect(makineYeri(page)).toContainText('ORN-CNC-T9');
    expect(await page.evaluate(() => localStorage.getItem('arkon:machine'))).toBe(bagli === null ? null : JSON.stringify(bagli));
  });
}

test('seçim işle kalır: öteki işe geçince planın makinesi, geri dönünce seçilen makine yazar', async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'iş geçişi darda ayrı ekrandadır; kural aynıdır');
  await ac(page, git, null);
  await expect(makineYeri(page)).toContainText('ORN-CNC-T1', { timeout: 20_000 });
  await makineYeri(page).click();
  await page.getByRole('dialog', { name: 'İstasyon ve makine' }).getByRole('radio', { name: /ORN-CNC-T9/ }).click();
  await page.keyboard.press('Escape');
  const isler = page.getByRole('dialog', { name: /^İş ayrıntısı · / });
  const gec = async (no: string) => {
    await page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^İşler/ }).click();
    await isler.locator('tr', { hasText: no }).click();
    await isler.getByRole('button', { name: 'Bu işe geç' }).click();
    await expect(isler).toBeHidden();
  };
  await gec('ORN-UE-46932');
  await expect(makineYeri(page)).toContainText('ORN-CNC-T1');
  await gec('ORN-UE-46931');
  await expect(makineYeri(page)).toContainText('ORN-CNC-T9');
});

test('darda makine şeridinin dokunma alanı görünen boyundan geniştir', async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name === 'g1280', 'şerit yalnız dar düzende');
  await ac(page, git, null);
  await expect(makineYeri(page)).toContainText('ORN-CNC-T1', { timeout: 20_000 });
  const ustunde = await makineYeri(page).evaluate((e) => {
    const k = e.getBoundingClientRect();
    return [k.top - 6, k.bottom + 6].map((y) => e.contains(document.elementFromPoint(k.left + k.width / 2, y)));
  });
  expect(ustunde).toContain(true);
});

test('4693 D2: emirde seçili olmayan makine etiketlidir; operatör gerekçe yazarak başlatır', async ({ page, ac: git }) => {
  await ac(page, git, null, { tmi: { emirId: 946931, isEmriId: 9469310, opNo: 20, adayMakineleri: ['ORN-CNC-T8'] } });
  let cid = '';
  const metin = 'ORN-CNC-T9 üretim emrinde bu adım için seçili değil; emirde seçili makineler: ORN-CNC-T1, ORN-CNC-T8.';
  await page.route('**/api/arkon/kayitlar/events/ekle', async (r) => {
    const { satirlar } = r.request().postDataJSON() as { satirlar: { cid: string; state?: string; mcs?: string[] }[] };
    const baslat = satirlar.find((x) => x.state === 'running');
    if (baslat === undefined) return r.fulfill({ json: { eklenen: satirlar.length, uyarilar: [], reddedilen: [] } });
    cid = baslat.cid;
    expect(baslat.mcs).toEqual(['ORN-CNC-T9']);
    return r.fulfill({ json: { eklenen: 0, uyarilar: [], reddedilen: [{ cid, ileti: metin, tmiDurum: 'queued', kuralGecisi: { emirId: 946931, eylem: 'baslat', engeller: [{ kural: 'emir-makinesi-disi', metin }] } }] } });
  });
  const onaylar: unknown[] = [];
  await page.route('**/api/arkon/kural-gecisi', (r) => { onaylar.push(r.request().postDataJSON()); return r.fulfill({ json: { tamam: true } }); });
  await expect(makineYeri(page)).toContainText('ORN-CNC-T1', { timeout: 20_000 });
  await makineYeri(page).click();
  const secici = page.getByRole('dialog', { name: 'İstasyon ve makine' });
  await expect(secici.getByRole('radio').first()).toContainText('ORN-CNC-T1');
  await expect(secici.getByRole('radio', { name: /ORN-CNC-T8/ })).not.toContainText('Emirde seçili değil');
  await expect(secici.getByRole('radio', { name: /ORN-CNC-T9/ })).toContainText('Emirde seçili değil');
  await secici.getByRole('radio', { name: /ORN-CNC-T9/ }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
  const kart = page.getByRole('dialog', { name: 'Malzeme etiketini okut' });
  await kart.getByPlaceholder(/RP 120/).fill('RP:5');
  await kart.getByRole('button', { name: /Etiketle başlat/ }).click();
  const pencere = page.getByRole('dialog', { name: 'Bu iş şu kurala takıldı' });
  await expect(pencere).toContainText('Emirde seçili olmayan makine', { timeout: 15_000 });
  await expect(pencere.getByRole('button', { name: 'Gerekçeyle başlat' })).toBeDisabled();
  await pencere.getByLabel(/Gerekçe/).fill('ORN-CNC-T1 bakımda, iş bugün bitmeli');
  expect(await pencere.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Gerekçeyle başlat' }).click();
  await expect(pencere).toBeHidden();
  expect(onaylar).toEqual([{ emirId: 946931, cid, kuralGecisi: { kurallar: ['emir-makinesi-disi'], gerekce: 'ORN-CNC-T1 bakımda, iş bugün bitmeli' } }]);
});
