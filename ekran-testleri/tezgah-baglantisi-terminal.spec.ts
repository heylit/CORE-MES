import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { ORNEK_DURUM } from '../istemci/src/moduller/tezgah-baglantisi/fikstur.ts';
import { ORNEK_DURUS, ORNEK_SAYIM } from '../istemci/src/moduller/tezgah-baglantisi/fikstur-deneme.ts';

// Örnek makine terminali (kart 4286): pano ve terminal her genişlikte taşmaz; kadranın altındaki göstergeler büyük yazıda da ayrık ve alttaki satıra binmez.
// Uçlar ORN fikstürüyle sahte. Kart 4289: yazma yalnız terminal komut uçlarına gider; pencereler her genişlikte taşmaz.
// Kart 4289 D3: Doğrudan kipte kip satırı ve bekleme kutusu (Yeniden dene) her genişlikte taşmaz.
test.use({ hesap: 'ornek.yonetici' });

const KOMUT_UCU = /\/api\/tezgah-baglantisi\/terminal\/ORN-T01\/(sayim-onayla|fire|durdur|devam|bitir|yeniden-dene)$/;
const ONAYLA = { kip: 'onayla', bekleme: null, beklemeMetni: null, hata: null };

async function kur(page: Page, smartessiz = false, kipBilgisi: Record<string, unknown> = ONAYLA): Promise<string[]> {
  const yazmalar: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/tezgah-baglantisi') && r.method() !== 'GET') yazmalar.push(r.url()); });
  const sayim = ORNEK_SAYIM();
  sayim.makineler.push({ ...sayim.makineler[0]!, cihazAdi: 'ORN-T05', makine: { id: 5, kod: 'ORN-M-005', ad: 'ORN torna 2' }, isler: [], programKullanimi: [] });
  const durum = ORNEK_DURUM();
  if (smartessiz) durum.tezgahlar.find((t) => t.cihazAdi === 'ORN-T01')!.smartes = null;
  await page.route('**/api/tezgah-baglantisi/durum', (r) => r.fulfill({ json: durum }));
  await page.route('**/api/tezgah-baglantisi/deneme/sayim**', (r) => r.fulfill({ json: sayim }));
  await page.route('**/api/tezgah-baglantisi/deneme/durus**', (r) => r.fulfill({ json: ORNEK_DURUS() }));
  let yazildi = false;
  await page.route('**/api/tezgah-baglantisi/terminal/ORN-T01**', (r) => {
    if (r.request().method() !== 'GET') { yazildi = true; return r.fulfill({ json: { emirId: 11, isEmriId: 21 } }); }
    return r.fulfill({ json: { is: { emirId: 11, isEmriId: 21, durdu: false }, fark: yazildi ? 0 : 3, tezgah: 10, terminal: yazildi ? 10 : 7, neden: null, ...(yazildi ? ONAYLA : kipBilgisi) } });
  });
  await page.route('**/api/hurda-nedenleri**', (r) => r.fulfill({ json: { nedenler: [{ id: 4, kod: 'ORN-H', ad: 'ORN Ölçü dışı', aktif: true }] } }));
  return yazmalar;
}

for (const buyuk of [false, true]) {
  test(`makine terminali: pano -> terminal -> pano taşmaz${buyuk ? ' (%130)' : ''}`, async ({ page, ac, ag }, bilgi) => {
    if (buyuk && bilgi.project.name !== 'g360') test.skip();
    if (buyuk) await yazi130(page);
    const yazmalar = await kur(page);
    await ac('/tezgah-baglantisi/terminal');
    await page.getByRole('button', { name: /ORN-T01/ }).click();
    const is = page.getByRole('region', { name: 'Aktif iş' });
    await expect(is.getByText('ORN-IE-1044 · OP 30')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    const [sol, sag] = await is.locator('.tc-tzb-mt-kadran-alt > *').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
    const ayrik = sol!.right < sag!.left || sol!.bottom <= sag!.top;
    expect(ayrik, 'kadran altı göstergeler birbirine değmez').toBe(true);
    const alt = await is.getByText(/Deneme\/ayar artışı/).boundingBox();
    expect(Math.max(sol!.bottom, sag!.bottom), 'göstergeler alttaki satıra binmez').toBeLessThanOrEqual(alt!.y);
    await page.getByRole('button', { name: 'Panoya dön' }).click();
    await expect(page.getByRole('button', { name: /ORN-T05/ })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
}

test('makine terminali: sayım onayı ve fire penceresi taşmaz, yazma yalnız komut ucuna gider', async ({ page, ac, ag }) => {
  const yazmalar = await kur(page, true);
  await ac('/tezgah-baglantisi/terminal?tezgah=ORN-T01');
  const grup = page.getByRole('group', { name: 'Operatör düğmeleri' });
  const onay = grup.getByRole('button', { name: /^Sayımı onayla/ });
  await expect(onay).toBeEnabled();
  await onay.click();
  const p = page.getByRole('dialog');
  await expect(p.getByRole('button', { name: /3 sağlam yaz/ })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await p.getByRole('button', { name: /3 sağlam yaz/ }).click();
  await expect(p).toBeHidden();
  await expect(onay).toBeDisabled();
  await grup.getByRole('button', { name: /^Fire/ }).click();
  await expect(page.getByRole('dialog').getByRole('option', { name: 'ORN Ölçü dışı' })).toBeAttached();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(yazmalar).toHaveLength(1);
  expect(yazmalar[0]).toMatch(KOMUT_UCU);
  expect(ag.hatalar).toEqual([]);
});

test('makine terminali: Doğrudan kipte kip satırı ve bekleme kutusu taşmaz; Yeniden dene yalnız kendi ucuna yazar', async ({ page, ac, ag }) => {
  const yazmalar = await kur(page, true, {
    kip: 'dogrudan', bekleme: 'hata', beklemeMetni: 'Sayım yazılamadı; yeniden denenecek.', hata: 'ORN uzun bir ret iletisi: adımın kabul edebileceği adet aşıldı ve kayıt geri alındı',
  });
  await ac('/tezgah-baglantisi/terminal?tezgah=ORN-T01');
  const is = page.getByRole('region', { name: 'Aktif iş' });
  await expect(is.getByText('Sayım kendiliğinden yazılıyor (Doğrudan).')).toBeVisible();
  const yeniden = is.getByRole('button', { name: /Yeniden dene/ });
  await expect(yeniden).toBeVisible();
  await expect(page.getByRole('group', { name: 'Operatör düğmeleri' }).getByRole('button', { name: /^Sayımı onayla/ })).toBeDisabled();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await yeniden.click();
  await expect(yeniden).toBeHidden();
  expect(yazmalar).toHaveLength(1);
  expect(yazmalar[0]).toMatch(/\/yeniden-dene$/);
  expect(ag.hatalar).toEqual([]);
});

// Kart 4289 D4: iş açılmadan çalışan tezgâhın pano rozeti ve terminal üst satırı her genişlikte taşmaz.
test('makine terminali: iş açılmadan çalışıyor rozeti ve terminal uyarısı taşmaz', async ({ page, ac, ag }) => {
  const yazmalar = await kur(page, true);
  const durum = ORNEK_DURUM();
  durum.tezgahlar.find((t) => t.cihazAdi === 'ORN-T01')!.smartes = null;
  // Uyarı kuralı yalnız çalışan tezgâhta tutar: örnek tezgâh alarmda değil, SmartES'e bağlı değil (Arayüz D4 b1, b2).
  Object.assign(durum.tezgahlar.find((t) => t.cihazAdi === 'ORN-T05')!, { durum: 'calisiyor', calisma: 'ACTIVE', mod: 'AUTOMATIC', alarm: null, smartes: null, isMiliHizi: 1800, isMiliYuku: 40, ilerleme: 100 });
  durum.makineUyarilari = [
    { cihazAdi: 'ORN-T01', isAcilmadan: null, bekleme: 'hata', beklemeMetni: 'Sayım yazılamadı; yeniden denenecek.' },
    { cihazAdi: 'ORN-T05', isAcilmadan: { bas: '2026-12-08T08:40:00Z' }, bekleme: null, beklemeMetni: null },
  ];
  await page.route('**/api/tezgah-baglantisi/durum', (r) => r.fulfill({ json: durum }));
  await page.route('**/api/tezgah-baglantisi/terminal/ORN-T05', (r) => r.fulfill({ json: { is: null, fark: null, tezgah: null, terminal: null, neden: null, ...ONAYLA } }));
  await ac('/tezgah-baglantisi/terminal');
  const kart = page.getByRole('button', { name: /ORN-T05/ });
  await expect(kart.getByText('İş açılmadan çalışıyor')).toBeVisible();
  await expect(page.getByRole('button', { name: /ORN-T01/ }).getByText('Sayım bekliyor')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await kart.click();
  await expect(page.getByRole('region', { name: 'Aktif iş' }).getByText(/İş açılmadan çalışıyor \(.+ itibarıyla\)\. İşi Üretim Terminali'nden açın\./)).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

// 4623: düğmeleri kapatan SmartES nedeni sunucunun kaynak ve sahip kuralıdır (kaynakReddi); SmartES'in makineyi okuması tek başına kapatmaz.
test('makine terminali: SmartES okusa da sunucu kapatmıyorsa düğmeler açık; kaynakReddi gelince kapalı ve nedeni yazar, taşmaz', async ({ page, ac, ag }) => {
  const NEDEN = 'Bu çalışmayı SmartES başlattı; sayım, duruş ve bitiş de SmartES ile girilir.';
  await kur(page, false, { ...ONAYLA, kaynakReddi: null });
  await ac('/tezgah-baglantisi/terminal?tezgah=ORN-T01');
  const grup = page.getByRole('group', { name: 'Operatör düğmeleri' });
  await expect(grup.getByRole('button', { name: /^Sayımı onayla/ })).toBeEnabled();
  await expect(grup.getByRole('button', { name: /^Fire/ })).toBeEnabled();
  await page.route('**/api/tezgah-baglantisi/terminal/ORN-T01', (r) => r.fulfill({ json: {
    is: { emirId: 11, isEmriId: 21, durdu: false }, fark: 3, tezgah: 10, terminal: 7, neden: null, ...ONAYLA, kaynakReddi: NEDEN } }));
  await page.reload();
  await expect(page.getByRole('region', { name: 'Aktif iş' }).getByText(NEDEN)).toBeVisible();
  for (const ad of [/^Sayımı onayla/, /^Duruş nedeni/, /^Fire/, /^Bitir/]) await expect(grup.getByRole('button', { name: ad })).toBeDisabled();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test.describe('makine terminali yetkisiz', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('örnek terminal yalnız yöneticidedir: operatör sayfayı açamaz, düğme yok', async ({ page, ac }) => {
    await kur(page, false, { ...ONAYLA, kaynakReddi: null });
    await ac('/tezgah-baglantisi/terminal?tezgah=ORN-T01');
    await expect(page.getByText('Bu bölümü görme yetkiniz yok.')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Operatör düğmeleri' })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
