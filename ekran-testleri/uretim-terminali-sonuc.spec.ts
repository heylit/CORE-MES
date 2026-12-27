import { expect, test, yazi130 } from './ortak.ts';
import type { Locator, Page } from '@playwright/test';

// 4870 T5: operatör sıranın nedenini ve bildirdiğinin sonucunu terminalde görür. Paket, karar, çağrı ve adlar tarayıcıda uydurulur (ORN-
// sentetik); sunucuya yazma gitmez.
const EMIR = 9911;
const is = (n: number, plan: object) => ({
  id: `ekran-sonuc-${String(n)}`, no: `ORN-UE-00991${String(n)}`, opType: 'cnc', st: {}, partNo: `ORN-PRC-${String(n)}`, part: 'ORN yataklı flanş', rev: 'A', op: 'Op 10 · Tornalama', machine: 'ORN-TORNA-1', target: 30, cycle: 30,
  // saat-serbest: kayıt yalnız "az önce" olsun diye; sunucu gerçek saatle koşar, saatin değeri ölçülmez.
  due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], samp: [], steps: [], tmi: { emirId: EMIR + n, isEmriId: 99110 + n, opNo: 10, kuyruk: { sira: n, kisi: 'Örnek Hazırlık', zaman: new Date().toISOString() }, ...plan }, seq: n,
  status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Ekran',
});
const plan = (sira: number | null, dk = 0) => ({ plan: { canli: sira !== null, zorunlu: false, sira, eslesiyor: true, kaynak: sira === null ? null : { tur: 'makine', id: 5 } },
  // saat-serbest: kayıt yalnız "az önce" olsun diye; sunucu gerçek saatle koşar, saatin değeri ölçülmez.
  planSaati: sira === null ? null : { baslangic: new Date(Date.now() + dk * 60_000).toISOString(), bitis: new Date(Date.now() + (dk + 60) * 60_000).toISOString() } });
const kayit = (id: number, adet: number, karar: string | null, dk: number) => ({
  id, uretimEmri: { id: EMIR + 1, emirNo: 'ORN-UE-009911', parcaNo: 'ORN-PRC-1', parcaAd: 'ORN yataklı flanş' }, isEmri: { id: 99111, opNo: 10, ad: 'Tornalama' }, hedefEmir: { id: EMIR + 1, emirNo: 'ORN-UE-009911' },
  // saat-serbest: kayıt yalnız "az önce" olsun diye; sunucu gerçek saatle koşar, saatin değeri ölçülmez.
  kaliteIsEmriId: 1, reworkIsEmriId: null, hurdaNedeni: { id: 1, kod: 'OLCU', ad: 'Ölçü dışı' }, adet, aciklama: null, kisi: { id: 5, ad: 'Örnek Operatör' }, makine: null, zaman: new Date(Date.now() - dk * 60_000).toISOString(), karar,
  // saat-serbest: kayıt yalnız "az önce" olsun diye; sunucu gerçek saatle koşar, saatin değeri ölçülmez.
  kararKisi: karar ? { id: 6, ad: 'Örnek Kaliteci' } : null, kararZamani: karar ? new Date().toISOString() : null, kararNotu: karar ? 'Delik çapı üst sınırın üzerinde, parça kurtarılamaz' : null, ncrKimlik: null, arsivde: false,
});

// Ertesi günün başlangıcı günüyle yazılır ve satır uzar; testin sonucu koştuğu saate bağlı kalmasın diye başlangıç bugün içinde kalır (İstanbul UTC+3).
// saat-serbest: yalnız gece yarısına kalan süre için; saatin değeri ölçülmez.
const gunSonunaDk = (): number => 1440 - Math.floor(((Date.now() + 180 * 60_000) % 86_400_000) / 60_000);

async function terminal(page: Page, ayar: { okur?: boolean } = {}): Promise<void> {
  const isler = [is(1, plan(1, -30)), is(2, plan(2, Math.min(60, gunSonunaDk() - 1))), is(3, plan(null))];
  const an = Date.now() - 1000;
  // Operatör kendi yetkisiyle okur; yetkisiz hâl oturumdan işlem çıkarılarak denenir.
  if (ayar.okur === false) {
    await page.route('**/api/oturum', async (r) => {
      const c = await r.fetch(), g = await c.json() as { kullanici?: { islemler: string[] } | null };
      if (g.kullanici) g.kullanici.islemler = g.kullanici.islemler.filter((x) => x !== 'terminal.uret');
      return r.fulfill({ response: c, json: g });
    });
  }
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: isler.map((p) => ({ kimlik: p.id, surum: 1, govde: p })) } }));
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { belgeler: isler.map((p, i) => ({ kimlik: p.id, surum: 1,
    govde: { id: p.id, no: p.no, state: i === 0 ? 'running' : 'queued', good: i === 0 ? 4 : 0, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } })) } }) : r.fulfill({ json: { surum: 2 } })));
  await page.route(/\/api\/arkon\/kayitlar\/calls(\?.*)?$/, (r) => r.fulfill({ json: { satirlar: [
    { callId: String(an), machine: 'ORN-TORNA-1', team: 'bakim', phase: 'open', at: an, note: 'Yağ kaçağı' }, { callId: String(an), machine: 'ORN-TORNA-1', team: 'bakim', phase: 'ack', at: an + 500, userName: 'Örnek Bakımcı' },
  ] } }));
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => r.fulfill({ json: { eklenen: 1 } }));
  await page.route(/\/api\/hatali-parcalar\?/, (r) => r.fulfill({ json: { kayitlar: [kayit(1, 2, 'hurda', 20), kayit(2, 3, null, 10)] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/adimli-emirler/*/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: EMIR + 1, adimlar: [] } }));
  await page.route('**/api/adimli-emirler/*/is-emirleri/*/paylar', (r) => r.fulfill({ json: { paylar: [] } }));
  await page.route('**/api/adimli-emirler/*/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route('**/api/adimli-emirler/*/is-emirleri/*/giren-siniri', (r) => r.fulfill({ json: { giren: null, sayilan: 0, kesin: false } }));
  await page.route(/\/api\/uretim-emirleri\/\d+$/, (r) => r.fulfill({ json: { adimlar: [] } }));
}
// Seçilen görünüm işe bağlıdır: iş listesi gelmeden basılan sekme iş gelince düşer.
const acSekme = async (page: Page, ad: RegExp) => { await expect(page.getByText('ORN yataklı flanş').filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 }); await page.getByRole('navigation', { name: /^(Terminal görünümleri|Açılır sekmeler)$/ }).filter({ visible: true }).getByRole('button', { name: ad }).click(); };
const tasan = (page: Page, secici: string) => page.locator(secici).evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null)
  .filter((e) => { const r = e.getBoundingClientRect(); return r.right > window.innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1; }).map((e) => (e.textContent ?? '').trim()));

// Her öğenin yazısı kaç satıra indi.
const satirSayilari = (l: Locator) => l.evaluateAll((l) => l.map((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((k) => k.width > 1).map((k) => Math.round(k.top / 4))).size; }));

test.describe('sıranın nedeni ve bildirilenin sonucu', () => {
  test.use({ hesap: 'ornek.operator1' });

  for (const buyuk of [false, true]) {
    test(`hatalının kararı ve çağrının hâli Bildirim'de${buyuk ? ', yazı %130' : ''}; açılınca rozetten düşer`, async ({ page, ac, ag }) => {
      if (buyuk) await yazi130(page);
      await terminal(page);
      await ac('/uretim-terminali');
      // Bir karar, bir üstlenilen çağrı: yüzen ileti ayrıca sayılmaz, okununca rozet kalkar. İleti kendiliğinden kapanır; rozet onunla aynı anda okunur.
      const dugme = page.getByRole('navigation', { name: /^(Terminal görünümleri|Açılır sekmeler)$/ }).filter({ visible: true }).getByRole('button', { name: /^Bildirim/ });
      const rozetler = await dugme.evaluate((d) => new Promise<string[]>((coz) => {
        const gorulen: string[] = [];
        const bak = () => {
          const ileti = [...document.querySelectorAll('[role="status"]')].some((e) => e.getAttribute('aria-label') === 'Kalite: 2 hatalı parça hurda (Ölçü dışı)');
          if (ileti) gorulen.push(d.querySelector('em')?.textContent ?? '');
          if (gorulen.length >= 20 || (gorulen.length > 0 && !ileti)) coz([...new Set(gorulen)]); else setTimeout(bak, 50);
        };
        bak();
      }));
      expect(rozetler).toContain('2');
      expect(rozetler).not.toContain('3');
      await acSekme(page, /^Bildirim/);
      await expect(dugme.locator('em')).toHaveCount(0);
      const bolum = page.getByRole('region', { name: 'Bildirdiklerim' });
      await expect(bolum.getByRole('listitem')).toHaveCount(3);
      await expect(bolum.getByRole('listitem').nth(0)).toContainText('Örnek Bakımcı aldı');
      await expect(bolum.getByRole('listitem').nth(1)).toContainText('Kalitede, karar bekliyor');
      await expect(bolum.getByRole('listitem').nth(2)).toContainText(/2 hatalı.*Hurda.*Örnek Kaliteci · Delik çapı/);
      expect(await tasan(page, '.tc-ay1-bildirdiklerim, .tc-ay1-bildirdiklerim *')).toEqual([]);
      await page.reload();
      await acSekme(page, /^Bildirim/);
      await expect(bolum.getByRole('listitem')).toHaveCount(3, { timeout: 20_000 });
      await expect(bolum.getByText('Yeni', { exact: true })).toHaveCount(0);
      expect(ag.hatalar).toEqual([]);
    });
  }

  test('5062: iş listesi gelmeden basılan Bildirim, liste gelince açık kalır', async ({ page, ac, ag }) => {
    await terminal(page);
    let gelsin = (): void => undefined;
    const kapi = new Promise<void>((c) => { gelsin = c; });
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, async (r) => { await kapi; await r.fallback(); });
    await ac('/uretim-terminali');
    const bolum = page.getByRole('region', { name: 'Bildirdiklerim' });
    await page.getByRole('navigation', { name: /^(Terminal görünümleri|Açılır sekmeler)$/ }).filter({ visible: true }).getByRole('button', { name: /^Bildirim/ }).click();
    await expect(bolum).toBeVisible();
    await expect(page.getByText('ORN yataklı flanş')).toHaveCount(0);
    gelsin();
    await expect(bolum.getByRole('listitem')).toHaveCount(3, { timeout: 20_000 });
    expect(ag.hatalar).toEqual([]);
  });

  test('hatalı parçayı görme yetkisi yoksa nedeni yazar, çağrı yerinde kalır, reddedilen istek gitmez', async ({ page, ac, ag }) => {
    await terminal(page, { okur: false });
    await ac('/uretim-terminali');
    await acSekme(page, /^Bildirim/);
    const bolum = page.getByRole('region', { name: 'Bildirdiklerim' });
    await expect(bolum).toContainText('Hatalı parçaların sonucunu görme yetkin yok.', { timeout: 20_000 });
    await expect(bolum.getByRole('listitem')).toHaveCount(1);
    expect(ag.hatalar).toEqual([]);
  });

  test('sıradaki işler nedenini yazar; neden satırı en çok bir satır uzatır ve taşmaz', async ({ page, ac, ag }) => {
    await terminal(page);
    await ac('/uretim-terminali');
    await acSekme(page, /^Sıradaki/);
    const nedenler = page.locator('.tc-ay1-is-neden').filter({ visible: true });
    await expect(nedenler.filter({ hasText: /Planda 2\./ }).first()).toBeVisible({ timeout: 20_000 });
    await expect(nedenler.filter({ hasText: 'Planda yok' }).first()).toBeVisible();
    expect(await tasan(page, '.tc-ay1-is-neden')).toEqual([]);
    expect(Math.max(...await satirSayilari(nedenler))).toBe(1);
    const suzgec = page.getByRole('tablist', { name: 'İş listesi süzgeci' });
    expect(await suzgec.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('başka gün başlayacak işin nedeni de tek satırdır: iki haneli sıra, uzun ay adı', async ({ page, ac }) => {
    await terminal(page);
    const isler = [is(1, plan(1, -30)), is(2, { ...plan(12), planSaati: { baslangic: '2099-08-28T17:08:00Z', bitis: '2099-08-28T18:08:00Z' } })];
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: isler.map((p) => ({ kimlik: p.id, surum: 1, govde: p })) } }));
    await ac('/uretim-terminali');
    await acSekme(page, /^Sıradaki/);
    const neden = page.locator('.tc-ay1-is-neden').filter({ visible: true, hasText: 'Planda 12.' });
    await expect(neden).toHaveText(/ağu/i, { timeout: 20_000 });
    expect(await satirSayilari(neden)).toEqual([1]);
    expect(await tasan(page, '.tc-ay1-is-neden')).toEqual([]);
  });

  test('yan tablette (1024x768) İş ayrıntısı\'nın İşler tablosu da sıranın nedenini yazar', async ({ page, ac, ag }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'ölçü testin içinde kurulur');
    await page.setViewportSize({ width: 1024, height: 768 });
    await terminal(page);
    await ac('/uretim-terminali');
    await acSekme(page, /^Sıradaki/);
    const p = page.getByRole('dialog', { name: /^İş ayrıntısı/ });
    await expect(p.getByRole('row').filter({ hasText: 'ORN-UE-009912' })).toContainText('Planda 2. · başlangıç', { timeout: 20_000 });
    await expect(p.getByRole('row').filter({ hasText: 'ORN-UE-009913' })).toContainText('Planda yok');
    expect(await tasan(page, '.tc-ay1-is-neden')).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
});
