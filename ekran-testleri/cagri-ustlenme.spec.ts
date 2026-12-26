import { randomUUID } from 'node:crypto';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 4911: çağrıyı gittiği ekip, amir ve yönetici görür ve üstlenir. Çağrıyı operatör duyurur; yetkisiz hesap bandı görmez, sunucu da reddeder.
test.use({ hesap: 'ornek.kalite' });
let no = 0;
type Kisi = { baglam: BrowserContext; page: Page };
async function kisiAc(browser: Browser, hesap: string, viewport: { width: number; height: number }, terminalden = false): Promise<Kisi> {
  const baglam = await browser.newContext({ storageState: oturumDosyasi(hesap), viewport, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  return bandiAc({ baglam, page: await baglam.newPage() }, terminalden);
}
async function bandiAc(kisi: Kisi, terminalden: boolean): Promise<Kisi> {
  const { page } = kisi;
  // Depo ve operatörün Üretim sayfası yoktur; bandı terminalde görürler.
  const ekiplerim = page.waitForResponse((r) => r.url().endsWith('/api/bildirimler/cagri-yonlendirme/benim'), { timeout: 20_000 });
  await page.goto(`${ADRES}${terminalden ? '/uretim-terminali' : '/arkon/ayarlar'}`);
  await ekiplerim;
  return kisi;
}

test('malzeme çağrısını depo üstlenir; kalite ve operatör yetkisiz: bandı görmez, sunucu 403 verir', async ({ browser, page, context }, bilgi) => {
  test.setTimeout(120_000);
  const viewport = bilgi.project.use.viewport ?? { width: 1280, height: 800 };
  const operator = await kisiAc(browser, 'ornek.operator1', viewport, true);
  const depo = await kisiAc(browser, 'ornek.depo', viewport, true);
  const kalite = await bandiAc({ baglam: context, page }, false);
  const mudur = await kisiAc(browser, 'ornek.mudur', viewport);
  const t0 = Date.now() + viewport.width; // üç genişlik aynı anda koşar
  // İstasyonu başka test kullanmaz: çağrının sonucu o istasyonun terminalinde Bildirim sayısına girer.
  const temel = { machine: 'ORN-TAL', callId: String(t0), team: 'malzeme' };
  const kaydet = (kim: { baglam: BrowserContext }, satir: Record<string, unknown>) =>
    kim.baglam.request.post(`${ADRES}/api/arkon/kayitlar/calls/ekle`, { headers: { origin: ADRES }, data: { satirlar: [{ ...temel, ...satir }], kaynak: `ek-${String(t0)}` } });

  // Kaydı depocu açar: çağrıyı açana "Acil" penceresi gitmez. Operatör açarsa pencere aynı anda koşan testlerdeki depocuya da çıkar ve düğmeleri kapatır.
  expect((await kaydet(depo, { cid: `${String(t0)}-ac`, phase: 'open' })).status()).toBe(200);
  const cagri = { type: 'call', k: 'malzeme', l: 'Malzeme', machine: 'ORN-TAL', by: 'ORN Operatör', t0, note: `ORN ${String(t0)}` };
  const yayin = await operator.baglam.request.post(`${ADRES}/api/arkon/iletiler`, { headers: { origin: ADRES, 'istek-kimligi': randomUUID() }, data: { ileti: cagri, kaynak: `ek-${String(t0)}` } });
  expect(yayin.status(), await yayin.text()).toBe(200);

  const satir = (p: Page) => p.getByRole('region', { name: 'Açık çağrılar' }).getByRole('alert').filter({ hasText: `ORN ${String(t0)}` });
  await expect(satir(depo.page).getByRole('button', { name: 'Üstlen' })).toBeVisible({ timeout: 20_000 });
  await expect(satir(mudur.page)).toBeVisible();
  expect((await tasmaOlc(depo.page)).belge).toBeLessThanOrEqual(0);
  for (const kim of [kalite, operator]) {
    await expect(satir(kim.page)).toHaveCount(0);
    const ret = await kaydet(kim, { cid: `${String(t0)}-${String(no += 1)}`, phase: 'ack' });
    expect(ret.status()).toBe(403);
    expect(await ret.text()).toContain('başka ekibe gitti');
  }
  await satir(depo.page).getByRole('button', { name: 'Üstlen' }).evaluate((d: HTMLButtonElement) => { d.click(); });
  await expect(satir(depo.page)).toHaveCount(0);
  await expect(satir(mudur.page)).toHaveCount(0);
  await kaydet(operator, { cid: `${String(t0)}-d`, phase: 'done' });
  for (const kim of [operator, depo, mudur]) await kim.baglam.close();
});
