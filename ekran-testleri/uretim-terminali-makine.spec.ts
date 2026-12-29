import { randomUUID } from 'node:crypto';
import { ADRES, expect, panelKapali, test, yazi130 } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';
import type { Page } from '@playwright/test';

// 4693: bir iş tek makineye yazılır; istasyon yönetimi olmayan operatör makineyi telefonda da tablette de seçer; eski sürümden kalan makine bağı yok sayılır ve silinir.
// Paketler ve istasyonun ek makineleri tarayıcıda uydurulur (ORN- sentetik); başlatma sunucuya yazılmaz.
test.use({ hesap: 'ornek.operator1' });

const paket = (kimlik: string, n: number, mc: string) => ({
  id: kimlik, no: `ORN-UE-4693${String(n)}`, opType: 'cnc', st: {}, partNo: 'ORN-MM-4693', part: 'ORN FLANŞ', proje: 'ORN-P', rev: 'B',
  op: `Op ${String(n * 10)} · Tornalama`, machine: 'ORN-TORNA-1', mc, target: 40, cycle: 30, due: '2026-12-31', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], steps: [], seq: n, status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Ekran',
});
interface Tesis { mcs: { id: string; name: string; st: string }[] }

async function ac(page: Page, git: (yol: string) => Promise<void>, eskiBag: string | null, ek: object = {}): Promise<void> {
  const t = String(Date.now());
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [1, 2].map((n) => ({ kimlik: `${t}-${String(n)}`, surum: 1, govde: paket(`${t}-${String(n)}`, n, 'ORN-CNC-T1') })).map((b) => ({ ...b, govde: { ...b.govde, ...ek } })) } }));
  await page.route(/\/api\/arkon\/belgeler\/kv\/plant(\?.*)?$/, async (r) => {
    const c = await r.fetch();
    const j = await c.json() as { belge: { govde: { v: Tesis } } };
    for (const kod of ['ORN-CNC-T8', 'ORN-CNC-T9']) j.belge.govde.v.mcs.push({ id: kod, name: `Örnek ${kod}`, st: 'ORN-TORNA-1' });
    await r.fulfill({ response: c, json: j });
  });
  await page.addInitScript((m) => {
    localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1'));
    if (m) localStorage.setItem('arkon:machine', JSON.stringify(m));
  }, eskiBag);
  await panelKapali(page);
  await git('/uretim-terminali');
}
// Üst çubuktaki yer kutusu; telefonda da genişte de aynı pencereyi açar.
const makineYeri = (page: Page) => page.locator('button.tc-ay1-istasyon, button.tc-ay1-yer[title^="Makine"]').first();

for (const [ad, eskiBag] of [['makine bağı olmayan cihazda', null], ['eski makine bağı kalmış cihazda', 'ORN-CNC-T8']] as const) {
  test(`${ad} operatör işin makinesini seçer; ikinci seçim birincinin yerine geçer`, async ({ page, ac: git }) => {
    await ac(page, git, eskiBag);
    await expect(makineYeri(page)).toContainText('ORN-CNC-T1', { timeout: 20_000 });
    await makineYeri(page).click();
    const pencere = page.getByRole('dialog', { name: 'İstasyon ve makine' });
    const makine = (kod: string) => pencere.getByRole('radio', { name: new RegExp(kod) });
    await makine('ORN-CNC-T9').click();
    await expect(makine('ORN-CNC-T9')).toBeChecked();
    await makine('ORN-CNC-T1').click();
    await expect(makine('ORN-CNC-T1')).toBeChecked();
    await expect(pencere.getByRole('radio', { checked: true })).toHaveCount(1);
    await makine('ORN-CNC-T9').click();
    // Yetkisiz: cihazın istasyonu operatörün değildir.
    await expect(pencere.getByRole('button', { name: 'Cihazın istasyonu' })).toHaveCount(0);
    expect(await pencere.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await expect(makineYeri(page)).toContainText('ORN-CNC-T9');
    expect(await page.evaluate(() => localStorage.getItem('arkon:machine'))).toBeNull();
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
    await page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Sıradaki/ }).click();
    await isler.locator('tr', { hasText: no }).click();
    await isler.getByRole('button', { name: 'Bu işe geç' }).click();
    await expect(isler).toBeHidden();
  };
  await gec('ORN-UE-46932');
  await expect(makineYeri(page)).toContainText('ORN-CNC-T1');
  await gec('ORN-UE-46931');
  await expect(makineYeri(page)).toContainText('ORN-CNC-T9');
});

test('telefonda makine kutusu dokunma ölçüsündedir', async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
  await ac(page, git, null);
  await expect(makineYeri(page)).toContainText('ORN-CNC-T1', { timeout: 20_000 });
  expect((await makineYeri(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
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
  const pencere = page.getByRole('dialog', { name: 'Bu iş şu kurala takıldı' });
  await expect(pencere).toContainText('Emirde seçili olmayan makine', { timeout: 15_000 });
  await expect(pencere.getByRole('button', { name: 'Gerekçeyle başlat' })).toBeDisabled();
  await pencere.getByLabel(/Gerekçe/).fill('ORN-CNC-T1 bakımda, iş bugün bitmeli');
  expect(await pencere.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Gerekçeyle başlat' }).click();
  await expect(pencere).toBeHidden();
  expect(onaylar).toEqual([{ emirId: 946931, cid, kuralGecisi: { kurallar: ['emir-makinesi-disi'], gerekce: 'ORN-CNC-T1 bakımda, iş bugün bitmeli' } }]);
});

test('5172: makinesi belli olmayan iş sorulmadan başlamaz; seçilen makineyle bir kez yazılır', async ({ page, ac: git }) => {
  await ac(page, git, null, { mc: '' });
  const makineler: unknown[] = [];
  await page.route('**/api/arkon/kayitlar/events/ekle', async (r) => {
    const { satirlar } = r.request().postDataJSON() as { satirlar: { state?: string; mcs?: string[] }[] };
    for (const x of satirlar) if (x.state === 'running') makineler.push(x.mcs);
    return r.fulfill({ json: { eklenen: satirlar.length, uyarilar: [], reddedilen: [] } });
  });
  await expect(page.getByText('Başlatınca makine sorulur').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
  const soru = page.getByRole('dialog', { name: 'Hangi makinede başlayacak?' });
  await expect(soru.getByRole('button', { name: 'Makine seç' })).toBeDisabled();
  await soru.getByRole('radio', { name: /ORN-CNC-T8/ }).click();
  expect(await soru.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
  await soru.getByRole('button', { name: "ORN-CNC-T8'de başlat" }).click();
  await expect(soru).toBeHidden();
  await expect.poll(() => makineler, { timeout: 15_000 }).toEqual([['ORN-CNC-T8']]);
});

// Telefonda sekmenin görünümü, genişte İş ayrıntısı penceresi: ikisi de aynı grupları ve süzgeci gösterir.
const listeyiAc = (page: Page) => page.getByRole('button', { name: /^Sıradaki/ }).first().click();

test('5172: iş listesi makine başlıklıdır; süzgeç saklanan işi sayar ve yenilenince kalkar', async ({ page, ac: git }) => {
  await ac(page, git, null);
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: ['ORN-CNC-T1', 'ORN-CNC-T8', '', 'ORN-CNC-T8'].map((mc, i) => ({ kimlik: `orn-g-${String(i)}`, surum: 1, govde: paket(`orn-g-${String(i)}`, i + 1, mc) })) } }));
  await page.reload();
  await expect(makineYeri(page)).toContainText('ORN-CNC-T1', { timeout: 20_000 });
  await listeyiAc(page);
  const suzgec = page.getByRole('group', { name: 'Makine süzgeci' });
  await expect(suzgec.getByRole('button', { name: 'Tümü' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/^Makinesi belli değil/).first()).toBeVisible();
  await suzgec.getByRole('button', { name: 'ORN-CNC-T1' }).click();
  await expect(page.getByText('ORN-UE-46932')).toHaveCount(0);
  // Makinesi belli olmayan iş süzülen makinede de başlayabilir, saklanmaz.
  await expect(page.getByText('ORN-UE-46933').first()).toBeVisible();
  const gizli = page.getByRole('button', { name: /Başka makinelerde 2 iş daha var/ });
  expect((await gizli.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await gizli.click();
  await expect(page.getByText('ORN-UE-46932').first()).toBeVisible();
  await suzgec.getByRole('button', { name: 'ORN-CNC-T1' }).click();
  await page.reload();
  await expect(makineYeri(page)).toContainText('ORN-CNC-T1', { timeout: 20_000 });
  await listeyiAc(page);
  await expect(page.getByText('ORN-UE-46932').first()).toBeVisible();
});

const ikiIstasyonlu = async (page: Page) => {
  await page.route(/\/api\/arkon\/(ben|kisiler)$/, async (r) => {
    const c = await r.fetch();
    const j = await c.json() as { kisi?: object; kisiler?: object[] };
    const cok = (k: object) => ({ ...k, istasyonlar: ['ORN-TORNA-1', 'ORN-FREZE-1'] });
    await r.fulfill({ response: c, json: j.kisi ? { ...j, kisi: cok(j.kisi) } : { ...j, kisiler: (j.kisiler ?? []).map(cok) } });
  });
};

test('5172: operatör yalnız kendi istasyonları arasında geçer; yenilemede kalır, cihazın istasyonu değişmez', async ({ page, ac: git }) => {
  await ikiIstasyonlu(page);
  await ac(page, git, null);
  await expect(makineYeri(page)).toContainText('ORN-CNC-T1', { timeout: 20_000 });
  await makineYeri(page).click();
  const pencere = page.getByRole('dialog', { name: 'İstasyon ve makine' });
  const yerler = pencere.getByRole('region', { name: 'İstasyonlar' });
  await expect(yerler).toContainText('bu cihazın istasyonu ORN-TORNA-1 olarak kalır');
  await expect(yerler).not.toContainText('ORN-FREZE-2');
  expect(await pencere.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
  await yerler.getByRole('button', { name: /Bu istasyona geç/ }).click();
  const acilan = page.locator('.tc-ay1-ust, .tc-ay1-mobil-ust').first();
  await expect(acilan).toContainText('ORN-FREZE-1');
  await page.reload();
  await expect(acilan).toContainText('ORN-FREZE-1', { timeout: 20_000 });
  expect(await page.evaluate(() => localStorage.getItem('arkon:station'))).toBe('"ORN-TORNA-1"');
});

for (const buyuk of [false, true]) test(`5172: "Oraya geç" iletisi işin nerede olduğunu söyler, istasyon kodu kesilmez${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac: git }, bilgi) => {
  if (buyuk) await yazi130(page);
  await ikiIstasyonlu(page);
  await ac(page, git, null);
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [paket('orn-g-1', 1, 'ORN-CNC-T1'), { ...paket('orn-g-2', 2, 'ORN-CNC-F1'), machine: 'ORN-FREZE-1', tmi: { emirId: 902, isEmriId: 9002 } }].map((govde) => ({ kimlik: govde.id, surum: 1, govde })) } }));
  await page.reload();
  await expect(makineYeri(page)).toContainText('ORN-CNC-T1', { timeout: 20_000 });
  const yerleri = () => page.locator('.tc-ay1-alt-gezinme button, .tc-ie-eylemler button').evaluateAll((l) => l.map((e) => { const k = e.getBoundingClientRect(); return [k.x, k.y, k.width].map(Math.round).join(); }));
  const once = await yerleri();
  await page.evaluate(() => { (window as unknown as { __tmiEmirSec: number }).__tmiEmirSec = 902; window.dispatchEvent(new Event('tmi-emir-sec')); });
  const kart = page.getByRole('region', { name: 'Yeni bildirimler' });
  const yazi = kart.locator('.tc-ay1-yuzen-metin > span:visible');
  await expect(yazi).toHaveText(bilgi.project.name === 'g360' ? "Bu iş ORN-FREZE-1'de" : /^Bu iş .*ORN-FREZE-1/);
  expect(await yazi.evaluate((e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth].every((x) => x <= 1))).toBe(true);
  // İleti açıkken Okut, sekmeler ve alttaki düğmeler örtülmez, yerlerinden oynamaz.
  if (bilgi.project.name === 'g360') {
    for (const l of [page.getByRole('button', { name: /^Okut/ }).first(), ...await page.getByRole('navigation', { name: 'Terminal görünümleri' }).getByRole('button').all(), ...await page.locator('.tc-ie-eylemler button').all()]) {
      expect(await l.evaluate((e) => { const k = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(k.x + k.width / 2, k.y + k.height / 2)); }), await l.innerText()).toBe(true);
    }
    expect(await yerleri()).toEqual(once);
  }
  await kart.getByRole('button', { name: 'Oraya geç' }).click();
  await expect(page.getByRole('heading', { name: /ORN-UE-46932/ }).first()).toBeVisible({ timeout: 20_000 });
});

test('yan tutulan telefonda "Oraya geç" iletisi üst çubuktadır: Çağır, büyük tuş ve iş akışı örtülmez', async ({ page, ac: git }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'ölçü testin içinde verilir');
  await sahteTerminal(page, {}, { digerleri: [{ ek: { no: 'UE-ORN-UZAK', part: 'ORN mil', machine: 'ORN-FREZE-1', tmi: { emirId: 902, isEmriId: 9002, opNo: 10 } } }] });
  await ikiIstasyonlu(page);
  for (const [en, boy] of [[568, 320], [844, 390]] as const) {
    await page.setViewportSize({ width: en, height: boy });
    await git('/uretim-terminali');
    await expect(page.locator('.tc-ie-sayi').first()).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => { (window as unknown as { __tmiEmirSec: number }).__tmiEmirSec = 902; window.dispatchEvent(new Event('tmi-emir-sec')); });
    const kart = page.getByRole('region', { name: 'Yeni bildirimler' });
    await expect(kart.locator('.tc-ay1-yuzen-metin > span:visible')).toHaveText("Bu iş ORN-FREZE-1'de");
    for (const l of [page.getByRole('button', { name: 'Çağır' }), page.getByRole('button', { name: /^İyi \+1/ }), page.locator('.tc-akis > button').first(), page.locator('.tc-ie-sayi').first(), kart.getByRole('button', { name: 'Oraya geç' })]) {
      expect(await l.evaluate((e) => { const k = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(k.x + k.width / 2, k.y + k.height / 2)); }), `${String(en)} ${await l.innerText()}`).toBe(true);
    }
  }
});

// Paketler tarayıcıda uydurulur; olay ve adet gerçekten sunucuya yazılır ve oradan okunur.
test.describe('iki cihaz', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('5172: bir cihazdaki makine seçimi ötekini değiştirmez; olay ve adet kendi işine ve makinesine yazılır', async ({ page, browser }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'kural genişliğe bağlı değil');
    const ek = randomUUID().slice(0, 8);
    const isler = [1, 2].map((n) => ({ ...paket(`orn-5172-${ek}-${String(n)}`, n, 'ORN-CNC-F2'), no: `ORN-UE-5172-${ek}-${String(n)}`, machine: 'ORN-FREZE-2' }));
    const hazirla = async (p: Page) => {
      await p.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: isler.map((govde) => ({ kimlik: govde.id, surum: 1, govde })) } }));
      await p.route(/\/api\/arkon\/belgeler\/kv\/plant(\?.*)?$/, async (r) => {
        // İkinci cihazın sayfası ortak sarmalamanın (ortak.ts) dışında açılır; kapanan sokete giden okuma burada yeniden gönderilir.
        const c = await r.fetch({ maxRetries: 2 });
        const j = await c.json() as { belge: { govde: { v: Tesis } } };
        j.belge.govde.v.mcs.push({ id: 'ORN-CNC-F8', name: 'Örnek ORN-CNC-F8', st: 'ORN-FREZE-2' });
        await r.fulfill({ response: c, json: j });
      });
      await p.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-FREZE-2')); });
      await panelKapali(p);
    };
    const isAc = async (p: Page, no: string) => {
      const baslik = p.getByRole('heading', { name: new RegExp(no) });
      await expect(p.getByRole('heading', { name: new RegExp(`ORN-UE-5172-${ek}`) }).first()).toBeVisible({ timeout: 20_000 });
      if (await baslik.count()) return;
      await p.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Sıradaki/ }).click();
      const liste = p.getByRole('dialog', { name: /^İş ayrıntısı · / });
      await liste.locator('tr', { hasText: no }).click();
      await liste.getByRole('button', { name: 'Bu işe geç' }).click();
      await expect(baslik).toBeVisible();
    };
    const baslatSay = async (p: Page) => {
      await p.getByRole('button', { name: /İşi Başlat/ }).first().click();
      await p.getByRole('button', { name: /^İyi parça ekle|İyi.*\+1/ }).first().click();
    };
    await hazirla(page);
    await page.goto('/uretim-terminali');
    await isAc(page, isler[0]!.no);
    await makineYeri(page).click();
    await page.getByRole('radio', { name: /ORN-CNC-F8/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByText("ORN-CNC-F8'de başlayacak")).toBeVisible();

    const oteki = await browser.newContext({ baseURL: ADRES, storageState: await page.context().storageState(), viewport: page.viewportSize() });
    try {
      const b = await oteki.newPage();
      await hazirla(b);
      await b.goto('/uretim-terminali');
      await isAc(b, isler[0]!.no);
      await expect(b.getByText("ORN-CNC-F2'de başlayacak")).toBeVisible();
      await isAc(b, isler[1]!.no);
      await baslatSay(page);
      await baslatSay(b);
      const kayit = async (tur: string, id: string) =>
        ((await (await page.request.get(`${ADRES}/api/arkon/kayitlar/${tur}?paketId=${id}`)).json()) as { satirlar: { state?: string; mc?: string; mcs?: string[]; delta?: number }[] }).satirlar;
      for (const [x, mc] of [[isler[0]!, 'ORN-CNC-F8'], [isler[1]!, 'ORN-CNC-F2']] as const) {
        await expect.poll(async () => (await kayit('events', x.id)).filter((s) => s.state === 'running').map((s) => s.mc), { timeout: 20_000 }).toEqual([mc]);
        await expect.poll(async () => (await kayit('counts', x.id)).map((s) => [s.mc, s.delta]), { timeout: 20_000 }).toEqual([[mc, 1]]);
      }
    } finally {
      await oteki.close();
    }
  });
});
