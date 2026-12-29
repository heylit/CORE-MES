import { expect, tasmaOlc, test } from './ortak.ts';

// Bağlantı izleme (3313): üç kart, görünüm çipleri ve liste her genişlikte taşmasız; akışlarda okunmamış gelen akış "Henüz okunmadı".
test.use({ hesap: 'ornek.yonetici' });

test('bağlantı izleme: kartlar, çipler ve liste taşmaz; ayrıntı paneli açılır', async ({ page, ag, ac }) => {
  // Eski adres: gönderilmiş bildirimler ve yer imleri bununla açılır.
  await ac('/guvenlik/baglantilar');
  await expect(page).toHaveURL(/\/sistem\/bakim\/baglantilar$/);
  await expect(page.getByRole('region', { name: 'Gitmeyen belgeler' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Logo yardımcısı' })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  const satir = page.getByRole('table', { name: 'Gitmeyen belgeler' }).getByRole('row').nth(1);
  if (await satir.count() > 0 && !(await satir.textContent())?.includes('Gitmeyen belge yok')) {
    await satir.click();
    await expect(page.getByRole('heading', { name: 'Ne yapmalı' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button', { name: 'Akışlar' }).click();
  await expect(page.getByText('Henüz okunmadı').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

// 3315: projesi Logo'ya gitmemiş belge "Proje bekliyor" sayılır; rozet yalnız sayaç 0'dan büyükken, çip her zaman. Logo listesi sahte cevapla.
test('bağlantı izleme: Proje bekliyor rozeti ve çipi taşmaz; çip listeyi süzer', async ({ page, ag, ac }) => {
  const satir = (no: number, durum: string, neden: string, belgeAdi: string) => ({
    belge: 'satin-alma-talebi', belgeAdi, no, islem: 'gonder', durum, neden, neYapmali: 'Proje Logo\'ya gidince belge kendiliğinden gider.',
    yenidenGonderilebilir: false, denemeSayisi: null, sonDeneme: null, sonrakiDeneme: null, kayit: null, eksikKartlar: [],
  });
  await page.route('**/api/logo/giden', (r) => r.fulfill({ json: {
    sayac: { durdu: 0, yenidenDenenecek: 0, kartBekliyor: 1, projeBekliyor: 2, sirada: 0 },
    belgeler: [
      satir(901, 'proje-bekliyor', "ORN_EK.PRJ01 Logo'ya gidince belge kendiliğinden gider.", 'Satın alma talebi ST-ORN-901'),
      satir(902, 'proje-bekliyor', "ORN_EK.PRJ01 Logo'ya gidince belge kendiliğinden gider.", 'Satın alma talebi ST-ORN-902'),
      satir(903, 'kart-bekliyor', 'Kart bekliyor: HM-ORN-00903.', 'Satın alma talebi ST-ORN-903'),
    ],
    kesildi: false,
  } }));
  await ac('/sistem/bakim/baglantilar');
  const kart = page.getByRole('region', { name: 'Gitmeyen belgeler' });
  await expect(kart.getByText('2 proje bekliyor')).toBeVisible();
  const cip = page.getByRole('button', { name: 'Proje bekliyor 2' });
  await expect(cip).toHaveAttribute('aria-pressed', 'false');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  for (const d of await page.getByRole('group', { name: 'Görünüm' }).getByRole('button').all()) {
    expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth), 'çip metni kesilmez').toBeLessThanOrEqual(0);
  }
  await page.screenshot({ path: test.info().outputPath('proje-cip-secili-degil.png'), fullPage: true });
  await cip.click();
  await expect(cip).toHaveAttribute('aria-pressed', 'true');
  const tablo = page.getByRole('table', { name: 'Gitmeyen belgeler' });
  await expect(tablo.getByText('Satın alma talebi ST-ORN-901')).toBeVisible();
  await expect(tablo.getByText('Satın alma talebi ST-ORN-903')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('proje-cip-secili.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
});

// SmartES'in kesin reddettiği iş emri "Durdu": ayrıntıda ne yapılacağı ve "Yeniden gönder"; yinelenecek satırda düğme yok. SmartES listesi sahte cevapla.
test('bağlantı izleme: SmartES Durdu satırı ve Yeniden gönder taşmaz', async ({ page, ag, ac }) => {
  const zaman = '2026-11-16T09:30:00.000Z';
  await page.route('**/api/smartes/giden/sorunlar', (r) => r.fulfill({ json: {
    belgeler: [
      { isEmriId: 9101, smartesIsEmriNo: 'ORN-IE-9101-10', denemeSayisi: 1, sonDeneme: zaman, neden: 'SmartES reddetti: İstasyon tanımsız', sonrakiDeneme: null, durdu: true, kayit: null },
      { isEmriId: 9102, smartesIsEmriNo: 'ORN-IE-9102-20', denemeSayisi: 3, sonDeneme: zaman, neden: 'SmartES servisine bağlanılamadı.', sonrakiDeneme: zaman, durdu: false, kayit: null },
    ],
    kesildi: false,
  } }));
  await page.route('**/api/logo/giden', (r) => r.fulfill({ json: {
    sayac: { durdu: 1, yenidenDenenecek: 0, kartBekliyor: 0, projeBekliyor: 0, sirada: 0 },
    belgeler: [{ belge: 'satin-alma-talebi', belgeAdi: 'Satın alma talebi ST-ORN-911', no: 911, islem: 'gonder', durum: 'durdu', neden: 'Firmanın Logo cari kodu boş.',
      neYapmali: 'Firma kartına Logo cari kodunu yazın, sonra "Yeniden gönder".', yenidenGonderilebilir: true, denemeSayisi: 1, sonDeneme: zaman, sonrakiDeneme: null, kayit: null, eksikKartlar: [] }],
    kesildi: false,
  } }));
  await ac('/sistem/bakim/baglantilar');
  const tablo = page.getByRole('table', { name: 'Gitmeyen belgeler' });
  await expect(tablo.getByText('İş emri ORN-IE-9101-10')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('smartes-durdu-liste.png'), fullPage: true });
  await tablo.getByText('İş emri ORN-IE-9101-10').click();
  await expect(page.getByText(/^Nedeni düzeltin \(istasyon/)).toBeVisible();
  const dugme = page.getByRole('button', { name: 'Yeniden gönder', exact: true });
  await expect(dugme).toBeVisible();
  expect(await dugme.evaluate((e) => e.scrollWidth - e.clientWidth), 'düğme metni kesilmez').toBeLessThanOrEqual(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('smartes-durdu-ayrinti.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await tablo.getByText('İş emri ORN-IE-9102-20').click();
  await expect(page.getByText(/kendiliğinden yeniden denenir/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yeniden gönder', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // Toplu pencerede Logo ve SmartES nedenleri ayrı gruplar.
  await page.getByRole('button', { name: /Düzelttiklerimi yeniden gönder/ }).click();
  const pencere = page.getByRole('dialog');
  await expect(pencere.getByLabel('SmartES reddetti: İstasyon tanımsız (1 belge)')).toBeVisible();
  await expect(pencere.getByLabel('Firmanın Logo cari kodu boş. (1 belge)')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('smartes-durdu-toplu.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
});

// 4947: satırda belgenin numarası, firması ve günü; "Git" ile "Gönder" her genişlikte yan yana ve taşmaz. Liste sahte cevapla.
test('bağlantı izleme: satırda numara, Git ve Gönder yan yana; eksik kart kodu karta gider', async ({ page, ag, ac }) => {
  const zaman = '2026-11-16T09:30:00.000Z';
  const satir = (ek: object) => ({ belge: 'siparis', belgeAdi: 'Satın alma siparişi', no: 41, islem: 'gonder', durum: 'durdu', neden: 'Firmanın Logo cari kodu boş.', neYapmali: 'Nedeni düzeltin.',
    yenidenGonderilebilir: true, kontrolEdilebilir: false, denemeSayisi: 1, sonDeneme: zaman, sonrakiDeneme: null, eksikKartlar: [],
    kayit: { no: 'ORN-SP-2026-0041', tarih: '2026-11-14', firma: 'ORN Örnek Metal Sanayi ve Ticaret', yol: '/satin-alma/siparisler?talep=orn&siparis=orn' }, ...ek });
  await page.route('**/api/smartes/giden/sorunlar', (r) => r.fulfill({ json: { belgeler: [], kesildi: false } }));
  await page.route('**/api/logo/giden', (r) => r.fulfill({ json: {
    sayac: { durdu: 1, yenidenDenenecek: 0, kartBekliyor: 1, projeBekliyor: 0, sirada: 0 },
    belgeler: [satir({}), satir({ belge: 'talep', belgeAdi: 'Talep fişi', no: 42, durum: 'kart-bekliyor', yenidenGonderilebilir: false, neden: 'Kart bekliyor: HM-ORN-00903.',
      kayit: { no: 'ORN-ST-2026-0042', tarih: '2026-11-15', firma: null, yol: '/satin-alma/talepler?talep=orn' }, eksikKartlar: [{ kod: 'HM-ORN-00903', yol: '/malzemeler?kart=orn' }] })],
    kesildi: false,
  } }));
  await ac('/sistem/bakim/baglantilar');
  const tablo = page.getByRole('table', { name: 'Gitmeyen belgeler' });
  const git = tablo.getByRole('link', { name: 'ORN-SP-2026-0041: kayda git' });
  const gonder = tablo.getByRole('button', { name: 'ORN-SP-2026-0041: yeniden gönder' });
  // İki kutu ayrı anlarda ölçülür; üstteki bölümün cevabı arada gelirse satır kayar, o ölçüm yinelenir.
  await expect(async () => {
    const [g, d] = [await git.boundingBox(), await gonder.boundingBox()];
    expect(Math.abs((g?.y ?? 0) - (d?.y ?? 99)), 'yan yana').toBeLessThanOrEqual(2);
    expect((d?.x ?? 0) - ((g?.x ?? 0) + (g?.width ?? 0)), 'arada boşluk').toBeGreaterThan(0);
  }).toPass({ timeout: 10_000 });
  await expect(tablo.getByRole('link', { name: 'HM-ORN-00903' })).toHaveAttribute('href', '/malzemeler?kart=orn');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('gitmeyen-satir.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
});
