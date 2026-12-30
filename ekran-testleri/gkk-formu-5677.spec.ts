import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { kmGirisAyrintisi, kmGirisBekleyenCevabi, kmGirisCevabi, kmGirisGkkGovdesi, kmGirisKaydi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5677: GKK formu tam pencerede, bölümler solda; aletli ölçü, numune planı ve sahte parça kontrolü kayda gider. Kayıtlar uydurmadır (ORN-) ve
// sözleşmeye karşı doğrulanır; sunucunun kendisi gkk-talep-bilgisi.test.ts'te sınanır. TMIV2_EKRAN_GORUNTU verilirse çekimler oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
const KAYIT = {
  malKabulSatirId: 56, gkkNo: null, gkkTuru: 'hammadde', malKabulNo: 'ORN-MK-0056', zaman: '2026-12-28T08:00:00.000Z', malzemeId: 901, malzemeKod: 'ORN-HM-0056', malzemeAd: 'ORN alüminyum levha', kartTuru: 'Hammadde', birim: 'adet',
  partiId: 56, partiEtiketi: 'ORN-LT-000056', sertifikaVar: true, istenenSertifikalar: ['EN 10204 3.1'], tedarikciAdi: 'ORN Uzun Adlı Metal Sanayi ve Ticaret Firması', siparisNo: 'ORN-SA-0056', talepNo: 'ORN-ST-0056', talepEden: 'ORN Planlamacı',
  miktar: '120.000', durum: 'gkk_bekliyor', kabulMiktar: null, hataliMiktar: null, gkkKisiAd: null, gkkZaman: null, karar: null, ncrNo: null, kararKisiAd: null, kararZaman: null, not: null,
  parcaNo: 'ORN-MM-0056', olcu: '20×110×240 mm', emirNo: 'ORN-UE-0056 +1', musteriAdi: 'ORN Müşteri', projeKodu: 'ORN.P56', irsaliyeNo: 'ORN2026000056',
};
const AYRINTI = {
  kartTuru: 'Hammadde', kartTuruKodu: 'hammadde', gkkNoBicimi: 'GKK-HM-2026-0001', cinsi: 'Alüminyum', kalite: 'ORN 6082', form: 'Levha', durum: 'T6', yuzey: null, standartlar: ['ORN STD 485'], tolerans: null,
  istenenSertifikalar: ['EN 10204 3.1'], mensei: null, olculer: [{ ad: 'Kalınlık', deger: '20 mm' }, { ad: 'Genişlik', deger: '110 mm' }], resimNo: null, revizyon: null, islemler: [], dokumNo: 'ORN-D-56', tedarikciPartiNo: 'ORN-TP-56', sertifikaNo: 'ORN-SRT-56', kontrol: null,
  kunye: { irsaliyeTarihi: '2026-12-27', musteriSiparisNo: 'ORN-PO-56', parcaAdi: 'ORN gövde', parcaRev: 'B', kritik: true, anahtarSayisi: 2 },
  sonSinirlar: { gkkNo: 'ORN-GKK-0041', kimya: [['Si', '0,7', '1,3'], ['Fe', null, '0,5'], ['Cu', null, '0,1'], ['Mn', '0,4', '1,0'], ['Mg', '0,6', '1,2'], ['Cr', null, '0,25'], ['Zn', null, '0,2'], ['Ti', null, '0,1']].map(([ad, alt, ust]) => ({ ad, alt, ust })), sertlik: { birim: 'HB', alt: '90', ust: null }, iletkenlik: null },
};
const ISSIZ = { parcaNo: null, emirNo: null, musteriAdi: null, projeKodu: null };
const ISSIZ_KUNYE = { irsaliyeTarihi: null, musteriSiparisNo: null, parcaAdi: null, parcaRev: null, kritik: null, anahtarSayisi: null };
const ALETLER = { cihazlar: [
  { kimlik: 'orn-kmp-1', govde: { kod: 'ORN-KMP-1', ad: 'Dijital kumpas', kalibrasyonDurumu: 'gecerli', kalibrasyonVadesi: '2099-12-01', kalibrasyonKalanGun: 900 } },
  { kimlik: 'orn-mik-2', govde: { kod: 'ORN-MIK-2', ad: 'Mikrometre', kalibrasyonDurumu: 'gecmis', kalibrasyonVadesi: '2026-01-01', kalibrasyonKalanGun: -60 } },
] };

interface Sahte { gonderilen: ReturnType<typeof kmGirisGkkGovdesi.parse>[] }
async function sahte(page: Page, ek: object = {}, ayrintiEki: object = {}, cakisma = false): Promise<Sahte> {
  const s: Sahte = { gonderilen: [] };
  let kayit = kmGirisKaydi.parse({ ...KAYIT, ...ek });
  let ayrinti = kmGirisAyrintisi.parse({ ...AYRINTI, ...ayrintiEki });
  await page.route('**/api/kalite-merkezi/olcu-aletleri', (r) => r.fulfill({ json: ALETLER }));
  await page.route('**/api/kalite-merkezi/giris/bekleyenler', (r) => r.fulfill({ json: kmGirisBekleyenCevabi.parse({ kayitlar: kayit.durum === 'gkk_bekliyor' ? [kayit] : [], fason: [], kaynakta: [], muayeneler: [] }) }));
  await page.route('**/api/kalite-merkezi/giris/56', (r) => r.fulfill({ json: kmGirisCevabi.parse({ kayit, ayrinti }) }));
  await page.route('**/api/kalite-merkezi/giris/56/gkk', (r) => {
    const g = kmGirisGkkGovdesi.parse(r.request().postDataJSON());
    const kapanan = { gkkNo: 'ORN-GKK-0056', gkkKisiAd: 'ORN Kaliteci', gkkZaman: '2026-12-29T09:30:00.000000+03:00' };
    if (cakisma) {
      kayit = kmGirisKaydi.parse({ ...kayit, ...kapanan, durum: 'kapandi', kabulMiktar: '120.000', hataliMiktar: '0.000' });
      return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Bu lotun giriş kontrolü verilmiş.' } });
    }
    s.gonderilen.push(g);
    kayit = kmGirisKaydi.parse({ ...kayit, ...kapanan, durum: kayit.iade && Number(g.hatali) > 0 ? 'karar_bekliyor' : 'kapandi', kabulMiktar: g.kabul, hataliMiktar: g.hatali });
    ayrinti = kmGirisAyrintisi.parse({ ...ayrinti, kontrol: g.kontrol });
    return r.fulfill({ json: kmGirisCevabi.parse({ kayit, ayrinti }) });
  });
  return s;
}
async function formuAc(page: Page, ac: (yol: string) => Promise<void>) {
  await ac('/kalite-merkezi/giris-kontrolu');
  await page.getByText('ORN-MK-0056').locator('visible=true').first().click();
  const form = page.getByRole('dialog', { name: /^Giriş kontrolü · ORN-MK-0056/ });
  await expect(form.getByRole('navigation', { name: 'Bölümler' })).toBeVisible({ timeout: 20_000 });
  return form;
}
type Form = Awaited<ReturnType<typeof formuAc>>;
const sonucSec = (form: Form, ad: RegExp) => form.getByRole('group', { name: 'GKK sonucu' }).getByRole('button', { name: ad }).click();
async function kaydet(page: Page, form: Form): Promise<void> {
  const dugme = form.getByRole('button', { name: "GKK'yı kaydet" });
  await expect(dugme).toBeInViewport({ ratio: 1 });
  await dugme.click();
  await page.getByRole('dialog', { name: "GKK'yı kaydet" }).getByRole('button', { name: 'Kaydet' }).click();
}
// Tablo ve bölüm şeridi kendi içinde kayar; onların dışında hiçbir kutu formdan geniş olamaz.
async function sigar(page: Page): Promise<void> {
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(await page.locator('.tc-km-gf').evaluate((el) => {
    const kaydiran = el.closest<HTMLElement>('.tc-pencere-govde, [class*="pencere"]') ?? el.parentElement!;
    return Math.max(el.scrollWidth - el.clientWidth, kaydiran.scrollWidth - kaydiran.clientWidth);
  })).toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, '.tc-km-gf-ikili, .tc-km-gf-tek-ad, .tc-km-gf-tek-ad > *, .tc-km-gf-sonuclar button, .tc-km-gf-adet, .tc-km-gf-bolum, .tc-km-gf-kunyeler, .tc-km-gf-kimya-ust')).toEqual([]);
}

async function resimCek(page: Page, proje: string, yazi: number, ad: string): Promise<void> {
  if (!GORUNTU) return;
  mkdirSync(GORUNTU, { recursive: true });
  const olcu = proje.replace('g', ''), ek = yazi === 100 ? '' : '-130';
  const boylar = olcu === '1280' ? [[1280, 1000], [1920, 1000], [1280, 800]] as const : [[page.viewportSize()!.width, page.viewportSize()!.height]] as const;
  for (const [width, height] of boylar) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `${GORUNTU}/${olcu === '1280' ? `${String(width)}x${String(height)}` : olcu}${ek}-${ad}.png` });
  }
  if (olcu === '360') writeFileSync(`${GORUNTU}/360${ek}-${ad}.tasma.json`, JSON.stringify(await tasmaOlc(page)));
}

test.describe('5677 GKK formu', () => {
  test.use({ hesap: 'ornek.yonetici' });

  for (const yazi of [100, 130]) test(`aletli ölçü, numune planı ve sahte parça kontrolüyle doldurulup kaydedilir; kapanan kayıt aynı formda okunur (yazı %${String(yazi)})`, async ({ page, ac }, bilgi) => {
    test.slow();
    if (yazi === 130) await yazi130(page);
    const cek = (ad: string) => resimCek(page, bilgi.project.name, yazi, ad);
    const s = await sahte(page);
    const form = await formuAc(page, ac);
    const bolumler = form.getByRole('navigation', { name: 'Bölümler' });
    await expect(form.getByText('ORN2026000056 · 27.12.2026')).toBeVisible();
    await sigar(page);
    await cek('1-gelen');

    await form.getByRole('button', { name: 'Kalanı uygun' }).click();
    const madde = form.getByRole('group', { name: 'İrsaliye ve sipariş uyumlu' });
    const kontrolKaldi = async () => Number.parseInt((await form.getByText(/^\d+ kontrole bakılmadı; sonucu siz seçin\.$/).textContent())!, 10);
    const kalan = await kontrolKaldi();
    // Yanıt yeniden basınca kalkar, sayaç artar.
    await madde.getByRole('button', { name: 'Uygun', exact: true }).click();
    await expect.poll(kontrolKaldi).toBe(kalan + 1);
    await madde.getByRole('button', { name: 'Uygun', exact: true }).click();
    await expect.poll(kontrolKaldi).toBe(kalan);
    await cek('2-kontrol');

    await bolumler.getByRole('button', { name: /Ölçümler/ }).click();
    await expect(form.getByRole('region', { name: 'Ölçümler' }).getByRole('heading', { name: /Ölçümler/ })).toBeInViewport();
    await expect(bolumler.getByRole('button', { name: /Ölçümler/ })).toHaveAttribute('aria-current', 'step');
    for (const [ad, alt, ust, olculen, alet] of [['Kalınlık', '20', '21', '20,2', 'orn-kmp-1'], ['Genişlik', '109', '111', '110', 'orn-mik-2']] as const) {
      await form.getByLabel(`${ad} alt sınır`).fill(alt);
      await form.getByLabel(`${ad} üst sınır`).fill(ust);
      await form.getByLabel(`${ad} ölçülen`).fill(olculen);
      await form.getByLabel(`${ad} ölçü aleti`).selectOption(alet);
    }
    await expect(form.getByText('Kalibrasyonu geçmiş', { exact: true })).toBeVisible();
    await form.getByLabel('Ölçülen adet').fill('13');
    await sigar(page);
    await cek('3-olcum');

    await bolumler.getByRole('button', { name: /Sahte parça kontrolü/ }).click();
    await expect(form.getByText(/sınırlar ORN-GKK-0041 kaydından/)).toBeVisible();
    for (const [ad, deger] of [['Si', '1,02'], ['Fe', '0,31'], ['Cu', '0,08'], ['Mn', '0,55'], ['Mg', '0,85'], ['Cr', '0,12'], ['Zn', '0,09'], ['Ti', '0,03']] as const) await form.getByLabel(`${ad} sertifika`, { exact: true }).fill(deger);
    await form.getByLabel('Sertlik kontrolü ölçülen').fill('96');
    await sigar(page);
    // Tablo yana kaydırılınca satırın adı yerinde kalır.
    const satirAdi = form.getByRole('table', { name: 'Kimyasal bileşim' }).getByRole('rowheader', { name: 'Sertifika' });
    await form.getByLabel('Ti sertifika', { exact: true }).scrollIntoViewIfNeeded();
    await expect(satirAdi).toBeInViewport({ ratio: 1 });
    await cek('4-sahte-parca');

    await bolumler.getByRole('button', { name: /Sonuç/ }).click();
    await expect(form.getByText('Bütün kontroller yapıldı')).toBeAttached();
    const kabul = form.getByRole('group', { name: 'GKK sonucu' }).getByRole('button', { name: /^Kabul/ });
    await expect(kabul).toHaveAttribute('aria-pressed', 'true');
    await expect(kabul).toBeInViewport({ ratio: 1 });
    await expect(form.getByText('120 adet kabul.')).toBeInViewport({ ratio: 1 });
    await sigar(page);
    await cek('5-sonuc');
    await kaydet(page, form);

    await expect.poll(() => s.gonderilen.length).toBe(1);
    const k = s.gonderilen[0]!.kontrol!;
    expect(s.gonderilen[0]).toMatchObject({ kabul: '120', hatali: '0', karar: null });
    expect(k.olcumler.map((o) => [o.ad, o.olculen, o.sonuc, o.alet?.kod, o.alet?.kalibrasyon])).toEqual([['Kalınlık', '20,2', 'uygun', 'ORN-KMP-1', 'gecerli'], ['Genişlik', '110', 'uygun', 'ORN-MIK-2', 'gecmis']]);
    expect(k.numunePlani).toMatchObject({ planAdet: 13, olculenAdet: 13 });
    expect(k.dogrulama).toMatchObject({ kimya: { sonuc: 'uygun', elementler: expect.arrayContaining([expect.objectContaining({ ad: 'Mg', sertifika: '0,85' })]) as unknown }, sertlik: { olculen: '96', sonuc: 'uygun' }, iletkenlik: null });
    await expect(form.getByText('ORN-GKK-0056').first()).toBeVisible();
    await expect(form.getByRole('link', { name: 'GKK formu (PDF)' })).toHaveAttribute('href', /\/api\/kalite-merkezi\/giris\/56\/pdf$/);
    await expect(form.getByRole('table', { name: 'Ölçümler' }).getByText('ORN-MIK-2 Mikrometre')).toBeVisible();
    await expect(form.getByRole('button', { name: "GKK'yı kaydet" })).toHaveCount(0);
    await sigar(page);
    await cek('6-kapanan');
  });

  test('uygun olmayan ve bakılmayan: solda sayılır, Kabul önerilmez; kısmi kabul uygunsuz adetle ve ret kararıyla gider', async ({ page, ac }, bilgi) => {
    const s = await sahte(page);
    const form = await formuAc(page, ac);
    const bolumler = form.getByRole('navigation', { name: 'Bölümler' });
    const isaretle = (ad: string, yanit: string) => form.getByRole('group', { name: ad }).getByRole('button', { name: yanit, exact: true }).click();
    await form.getByRole('button', { name: 'Kalanı uygun' }).click();
    await isaretle('Pas, çatlak, eğrilik, darbe yok', 'Uygun değil');
    await isaretle('Ambalaj ve markalama uygun', 'Uygun');
    for (const [ad, alt, ust, olculen] of [['Kalınlık', '20', '21', '19,4'], ['Genişlik', '109', '111', '110']] as const) {
      await form.getByLabel(`${ad} alt sınır`).fill(alt);
      await form.getByLabel(`${ad} üst sınır`).fill(ust);
      await form.getByLabel(`${ad} ölçülen`).fill(olculen);
    }
    await expect(bolumler.getByRole('button', { name: /Belge ve gözle kontrol.*Uygun değil: 1.*Bakılmadı: 1/ })).toBeAttached();
    await expect(form.getByRole('group', { name: 'GKK sonucu' }).getByRole('button', { name: /^Kabul/ })).toHaveAttribute('aria-pressed', 'false');
    await sonucSec(form, /^Kısmi kabul/);
    await form.getByLabel(/^Uygunsuz adet/).fill('20');
    await form.getByLabel('Gerekçe').fill('ORN pas');
    await expect(form.getByText(/^100 adet kabul, 20 adet ret \(iade\)\./)).toBeInViewport({ ratio: 1 });
    await sigar(page);
    await resimCek(page, bilgi.project.name, 100, '7-kismi-sonuc');
    const olcumler = bolumler.getByRole('button', { name: /Ölçümler.*Uygun değil: 1/ });
    await olcumler.click();
    await expect(olcumler).toHaveAttribute('aria-current', 'step');
    await expect(form.getByLabel('Kalınlık ölçülen')).toBeInViewport({ ratio: 1 });
    await resimCek(page, bilgi.project.name, 100, '8-uygun-degil');
    await kaydet(page, form);
    await expect.poll(() => s.gonderilen).toEqual([expect.objectContaining({ kabul: '100', hatali: '20', karar: expect.objectContaining({ karar: 'red', not: 'ORN pas' }) as unknown })]);
    expect(s.gonderilen[0]!.kontrol!.bolumler.flatMap((b) => b.maddeler.map((m) => m.sonuc)).filter((x) => x !== 'uygun')).toEqual(['uygun_degil', 'bakilmadi']);
  });

  test('müşteri iadesi: bir kısmı hatalı yazılır, tedarikçiye iade kararı gönderilmez', async ({ page, ac }) => {
    const s = await sahte(page, {
      ...ISSIZ, gkkTuru: 'mamul', iade: true, siparisNo: null, talepNo: null, talepEden: null, tedarikciAdi: null, sertifikaVar: false, miktar: '10.000',
      iadeBilgisi: { musteriAdi: 'ORN Müşteri', neden: 'Ölçü dışı', aciklama: null, sevkZamani: null, irsaliyeNo: null, siparisNo: null, emirNo: null, asilLot: 'ORN-UL-0056', asilLotEldeki: '2', ncrNo: 'ORN-NCR-0056' },
    }, { kunye: ISSIZ_KUNYE, sonSinirlar: null });
    const form = await formuAc(page, ac);
    await expect(form.getByText('Aynı lottan depoda 2 adet var; onları da kontrol edin.')).toBeVisible();
    await expect(form.getByRole('navigation', { name: 'Bölümler' }).getByText('Sahte parça kontrolü')).toHaveCount(0);
    await sonucSec(form, /^Bir kısmı hatalı/);
    await form.getByLabel(/^Uygunsuz adet/).fill('3');
    await expect(form.getByLabel('Ciddiyet')).toHaveCount(0);
    await sigar(page);
    await kaydet(page, form);
    await expect.poll(() => s.gonderilen).toEqual([expect.objectContaining({ kabul: '7', hatali: '3', karar: null })]);
  });

  test('siparişsiz ve sertifikasız giriş: iş bilgisi çizilmez, Kabul önerilmez, uyarıyla kabul yazılır', async ({ page, ac }) => {
    const s = await sahte(page, { ...ISSIZ, siparisNo: null, talepNo: null, talepEden: null, sertifikaVar: false }, { olculer: [], kunye: ISSIZ_KUNYE, sonSinirlar: null, sertifikaNo: null });
    const form = await formuAc(page, ac);
    await expect(form.getByText('Kullanılacağı iş')).toHaveCount(0);
    await expect(form.getByText(/^Sertifika eklenmemiş/)).toBeVisible();
    await form.getByRole('button', { name: 'Kalanı uygun' }).click();
    const kabul = form.getByRole('group', { name: 'GKK sonucu' }).getByRole('button', { name: /^Kabul/ });
    await expect(kabul).toHaveAttribute('aria-pressed', 'false');
    await kabul.click();
    await sigar(page);
    await kaydet(page, form);
    await expect.poll(() => s.gonderilen).toEqual([expect.objectContaining({ kabul: '120', hatali: '0', karar: null })]);
  });

  test('yeniden girilen reddedilmiş mal: uyarı görünür, ret gerekçesiyle ve uygunsuzluk kararıyla gider', async ({ page, ac }) => {
    const s = await sahte(page, { yenidenGiris: 'ORN: bu lot daha önce reddedildi, yeniden girildi.' });
    const form = await formuAc(page, ac);
    await expect(form.getByText('ORN: bu lot daha önce reddedildi, yeniden girildi.')).toBeVisible();
    await sonucSec(form, /^Ret/);
    await form.getByLabel('Gerekçe').fill('ORN yüzeyde çizik');
    await expect(form.getByText(/ret \(iade\)\. Uygunsuzluk kaydı açılır\./)).toBeInViewport({ ratio: 1 });
    await sigar(page);
    await kaydet(page, form);
    await expect.poll(() => s.gonderilen).toEqual([expect.objectContaining({ kabul: '0', hatali: '120', karar: expect.objectContaining({ karar: 'red', not: 'ORN yüzeyde çizik' }) as unknown })]);
  });

  test('başkası önce yazdıysa yazılanların silindiği söylenir, form onun kaydıyla açılır', async ({ page, ac }) => {
    await sahte(page, {}, {}, true);
    const form = await formuAc(page, ac);
    await form.getByLabel('GKK notu').fill('ORN yazdığım not');
    await sonucSec(form, /^Kabul/);
    await kaydet(page, form);
    await expect(page.getByText(/yazdıklarınız silindi/i).first()).toBeVisible();
    await expect(form.getByText('ORN-GKK-0056').first()).toBeVisible();
    await expect(form.getByLabel('GKK notu')).toHaveCount(0);
  });

  test('boş form dört tür için de PDF olarak açılır, tanınmayan kod bulunamaz', async ({ page }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'genişlikten bağımsız');
    for (const kod of ['GKK-01', 'GKK-02', 'GKK-03', 'GKK-04']) {
      const c = await page.request.get(`${ADRES}/api/kalite-merkezi/giris/bos-form/${kod}`);
      expect([kod, c.status(), c.headers()['content-type']?.split(';')[0], (await c.body()).subarray(0, 5).toString()]).toEqual([kod, 200, 'application/pdf', '%PDF-']);
    }
    expect((await page.request.get(`${ADRES}/api/kalite-merkezi/giris/bos-form/ORN-99`)).status()).toBe(404);
  });
});
