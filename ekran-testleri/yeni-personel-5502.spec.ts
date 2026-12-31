import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: Yeni personel penceresi ortak özetli formda. İşe alma cevabı sahtedir: açılan kişi ve hesap örnek veritabanında kalırdı.
test.use({ hesap: 'ornek.yonetici' });

test('Yeni personel: eksikler alanında, kapalı bölmedeki hata açılır, kart Enter\'ı göndermez, cevapsız kayıt aynı kimlikle yinelenir', async ({ page, ac }) => {
  if (page.viewportSize()!.width === 360) await yazi130(page);
  const istek: { yol: string; govde: Record<string, unknown> }[] = [];
  await page.route(/\/api\/ik\/personel\/[^/]+\/ise-al$/, async (r) => {
    istek.push({ yol: r.request().url(), govde: r.request().postDataJSON() as Record<string, unknown> });
    if (istek.length === 1) { await r.abort(); return; }
    const govde = istek[1]!.govde['govde'] as Record<string, unknown>;
    await r.fulfill({ json: { kayit: { kimlik: String(govde['id']), tur: 'emp', surum: 1, govde }, gecmis: [], hesap: { kisiId: 990077, kullaniciAdi: 'ornek.calisan', pin: '123456' }, kart: null } });
  });
  await ac('/ik/personel');
  await page.getByRole('button', { name: 'Personel ekle' }).click();
  const p = page.getByRole('dialog', { name: 'Yeni personel' }), kaydet = p.getByRole('button', { name: /^Kaydet/ });
  await expect(p.getByLabel(/^Rol( \*)?$/)).not.toHaveValue('');
  await kaydet.click();
  await expect(p.getByText('Bu alan zorunlu.').first()).toBeVisible();
  await expect(p.getByLabel('Ad *', { exact: true })).toBeFocused();
  await p.getByLabel('Ad *', { exact: true }).fill('Örnek');
  await p.getByLabel('Soyad *').fill('Çalışan');
  await p.getByLabel('İş merkezi *').selectOption({ index: 1 });
  await p.getByLabel('Pozisyon *').fill('Örnek ayarcı');
  await p.getByLabel('İşe giriş tarihi *').fill('2027-02-01');
  await p.locator('summary', { hasText: 'Ücret' }).click();
  await p.getByLabel('IBAN').fill('TR12');
  await p.locator('summary', { hasText: 'Ücret' }).click();
  await expect(p.getByLabel('IBAN')).toBeHidden();
  await kaydet.click();
  await expect(p.getByLabel('IBAN')).toBeFocused();
  expect(istek).toEqual([]);
  await p.getByLabel('IBAN').fill('');
  // Okuyucu rakamları ve Enter'ı art arda yazar.
  await p.getByLabel('Giriş kartı').click();
  await page.keyboard.type('0000123456');
  await page.keyboard.press('Enter');
  await expect(p.getByLabel('Giriş kartı')).toBeFocused();
  expect(istek).toEqual([]);
  expect(await kutusundanTasanlar(page, '[role="dialog"] .tc-ozf-alanlar > *, [role="dialog"] button'), 'kutusundan taşan').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await kaydet.click();
  await expect(p.getByText(/kayıt yazılmış olabilir/)).toBeVisible();
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  await kaydet.dblclick();
  const sonuc = page.getByRole('dialog', { name: 'Giriş hesabı açıldı' });
  await expect(sonuc.getByText('123456')).toBeVisible();
  expect(istek).toHaveLength(2);
  expect(istek[1]!.yol).toBe(istek[0]!.yol);
  expect(istek[1]!.govde).toMatchObject({ kartNo: '0000123456', govde: { ad: 'Örnek', soyad: 'Çalışan', iseGiris: '2027-02-01' } });
});

test('Yeni personel: PIN veremeyen işe alma yetkilisi yeni PIN\'i kimden isteyeceğini görür; hesap açamayanda giriş hesabı kartı yok', async ({ page, ac }) => {
  let kapali: readonly string[] = ['kisiler.parola-degistir'];
  await page.route(/\/api\/oturum$/, async (r) => {
    const c = await r.fetch(), g = await c.json() as { kullanici: { islemler: string[] } };
    g.kullanici.islemler = g.kullanici.islemler.filter((x) => !kapali.includes(x));
    await r.fulfill({ response: c, json: g });
  });
  let ilk: Record<string, unknown> | null = null;
  await page.route(/\/api\/ik\/personel\/[^/]+\/ise-al$/, async (r) => {
    if (ilk === null) { ilk = (r.request().postDataJSON() as { govde: Record<string, unknown> }).govde; await r.abort(); return; }
    await r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'ORN bu personel kaydı zaten var.' } });
  });
  // İlk basış sunucuda yazılmış gibi: liste o kişiyi taşır.
  await page.route(/\/api\/ik\/veri/, async (r) => {
    const c = await r.fetch(), g = await c.json() as { kayitlar: object[] };
    if (ilk !== null) g.kayitlar.push({ kimlik: ilk['id'], tur: 'emp', surum: 1, govde: ilk });
    await r.fulfill({ response: c, json: g });
  });
  await ac('/ik/personel');
  await page.getByRole('button', { name: 'Personel ekle' }).click();
  const p = page.getByRole('dialog', { name: 'Yeni personel' }), kaydet = p.getByRole('button', { name: /^Kaydet/ });
  await expect(p.getByLabel(/^Rol( \*)?$/)).not.toHaveValue('');
  await p.getByLabel('Ad *', { exact: true }).fill('Örnek');
  await p.getByLabel('Soyad *').fill('Çalışan');
  await p.getByLabel('İş merkezi *').selectOption({ index: 1 });
  await p.getByLabel('Pozisyon *').fill('Örnek ayarcı');
  await p.getByLabel('İşe giriş tarihi *').fill('2027-02-01');
  await kaydet.click();
  await expect(p.getByText(/kayıt yazılmış olabilir/)).toBeVisible();
  await kaydet.click();
  const sonuc = page.getByRole('dialog', { name: 'Kişi kaydedilmiş' });
  await expect(sonuc.getByText(/Sistem Yöneticisi'nden yeni PIN isteyin/)).toBeVisible();
  await expect(sonuc.getByRole('button', { name: 'Personel listesinde göster' })).toHaveCount(0);
  kapali = ['ik.hesap-ac'];
  await ac('/ik/personel');
  await page.getByRole('button', { name: 'Personel ekle' }).click();
  await expect(p.getByLabel('Soyad *')).toBeVisible();
  await expect(p.getByLabel(/^Rol( \*)?$/)).toHaveCount(0);
  await expect(p.getByLabel('Giriş kartı')).toHaveCount(0);
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.muhasebe' });
  test('Yeni personel: İK yetkisi olmayan düğmeyi görmez, sunucu da kaydetmez', async ({ page, ac }) => {
    await ac('/ik/personel');
    await expect(page.getByText('Bu bölümü görme yetkiniz yok.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Personel ekle' })).toHaveCount(0);
    const c = await page.request.post(`${ADRES}/api/ik/personel/emp_orn_yetkisiz/ise-al`, { data: { govde: { id: 'emp_orn_yetkisiz', kind: 'emp', ad: 'Örnek', soyad: 'Çalışan' }, rolId: 1 }, headers: { origin: ADRES } });
    expect(c.status()).toBe(403);
  });
});
