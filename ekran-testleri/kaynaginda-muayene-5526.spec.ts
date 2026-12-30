import { mkdirSync, writeFileSync } from 'node:fs';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { kmGirisBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { emrinMuayeneleriCevabi, muayeneAyrintisiCevabi } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { sevkiyatIsleriCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { acikSiparisSatirlariCevabi, depoSevkCevabi, fasonIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { emirKaliteSahte } from './kalite-uretim-emri-sahte.ts';
import { ayrintilariAc, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5526: kaynağında muayenenin randevusu ve kararı Kalite Merkezi'nde, tanımı rotadadır. Veriler uydurmadır (ORN-); hiçbir şey kaydedilmez.
// TMIV2_EKRAN_GORUNTU verilirse her ekranın çekimi oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
const cek = async (page: Page, bilgi: TestInfo, ad: string, yazi = 100): Promise<void> => {
  if (!GORUNTU) return;
  mkdirSync(GORUNTU, { recursive: true });
  const olcu = bilgi.project.name === 'g1280' ? `1280x${String(page.viewportSize()?.height ?? 800)}` : bilgi.project.name.replace('g', '');
  const yol = `${GORUNTU}/${olcu}${yazi === 100 ? '' : `-${String(yazi)}`}-${ad}`;
  await page.screenshot({ path: `${yol}.png` });
  if (olcu === '360') writeFileSync(`${yol}.tasma.json`, JSON.stringify(await tasmaOlc(page)));
};
const gun = (ek: number): string => tesisGunu(Date.now() + ek * 86_400_000); // saat-serbest: ekran da aynı gerçek günü okur
const RAPOR = 'Muayene raporu';
const satir = {
  isEmriId: 91, uretimEmriId: 9, emirNo: 'ORN-UE-0526', opNo: 20, parcaNo: 'ORN-MM-0009', parcaAd: 'ORN Flanş', yer: 'bizde', yerAdi: 'ORN Kalite istasyonu', yapan: 'musteri', istenen: [RAPOR],
  toplam: 13, bekleyen: 8, kabul: 5, red: 0, kararSayisi: 1, bitti: false, bekletildi: false, planlanan: gun(5), haberTarihi: gun(-2), randevu: null,
};
const randevu = { sira: 1, hal: 'acik', cagri: gun(-3), an: `${gun(0)}T09:00:00.000Z`, gelecek: 'ORN Kontrol Kuruluşu', aciklama: null, yazan: 'ORN Kalite', zaman: '2026-12-01T08:00:00.000Z' };
const bekleyenler = kmGirisBekleyenCevabi.parse({ kayitlar: [], fason: [], kaynakta: [], muayeneler: [satir, { ...satir, isEmriId: 92, emirNo: 'ORN-UE-0527', randevu, bekleyen: 13, kabul: 0, kararSayisi: 0 }] });
const karar = { kararNo: 1, kabul: 5, red: 0, muayeneEden: 'ORN Kişi', kurulus: 'ORN Kontrol Kuruluşu', muayeneTarihi: gun(-1), aciklama: null, yazan: 'ORN Kalite', zaman: '2026-12-01T08:00:00.000Z', geriAlma: null, belgeler: [] };
const ayrinti = (id: number) => {
  const s = bekleyenler.muayeneler!.find((x) => x.isEmriId === id)!;
  return muayeneAyrintisiCevabi.parse({ satir: s, kararNo: s.kararSayisi + 1, belgeler: [], kararlar: s.kararSayisi === 0 ? [] : [karar], randevular: s.randevu === null ? [] : [s.randevu], nedenler: [{ kod: 'ORN-H', ad: 'ORN ölçü dışı' }] });
};

const EMIR = { kimlik: 'ue-9', no: 'ORN-UE-0526', tip: 'İş emri', acik: true, malzemeNo: null, parcaNo: 'ORN-MM-0009', parcaAdi: 'ORN Flanş', miktar: 13, termin: null, firmaId: null, firmaAd: null };
const SEVK = sevkiyatIsleriCevabi.parse({ satirlar: [{
  anahtar: 'kalem:1', kaynak: 'urun', yon: 'gidis', asama: 'hazir', durum: 'hazir', kalemId: null, hazirTarihi: null, istenenTarih: null, uretimEmriId: 9, emirNo: 'ORN-UE-0526', isEmriId: null, opNo: null, adim: null,
  ilerleme: null, siparisNo: 'ORN-SIP-1', malzemeNo: 5, malzemeAd: 'ORN Flanş', adet: '9', birim: 'adet', firmaId: 9, firmaAd: 'ORN Müşteri', noktaId: 3, tasima: null, elleTuru: null, aciklama: null, is: null, depo: null,
  erken: null, sonYazan: null, bagliAnahtar: null, aractaKaldi: false, olcu: null, belgeNo: null, yer: { noktaId: 3, ad: 'ORN Müşteri', adres: 'ORN Cadde 1' }, kilogram: null, palet: null, paletOrtak: false, saat: null,
  arac: null, yapilamadi: null,
}] });
// Firmada verilmiş iki karar; emirde, Kalite Merkezi'nde ve sevkte aynı bölüm okunur.
const UZUN_FIRMA = 'ORN Uzun Adlı Isıl İşlem Sanayi ve Ticaret Firması';
const BELGE = { ozet: 'a'.repeat(64), ad: 'ORN-MUAYENE-RAPORU-2026-000123-imzali.pdf', tur: 'pdf', boyut: 1000, belgeTuru: RAPOR, ekleyenId: 1, zaman: '2026-12-01T08:00:00.000Z' };
const emrinMuayeneleri = (isEmriId: number) => emrinMuayeneleriCevabi.parse({ muayeneler: [{
  satir: { ...satir, isEmriId, yer: 'firmada', yerAdi: UZUN_FIRMA, bekleyen: 3, kabul: 9, red: 1, kararSayisi: 1 },
  kararlar: [{ ...karar, geriAlma: { neden: 'ORN yanlış adet', yazan: 'ORN Kalite', zaman: '2026-12-01T09:00:00.000Z' } }, { ...karar, kararNo: 2, kabul: 9, red: 1, belgeler: [BELGE] }],
}] });
const kararlariGor = async (yer: Locator): Promise<void> => {
  await expect(yer.getByText('9 kabul, 1 ret', { exact: true }).last()).toBeVisible();
  await expect(yer.getByText('Geri alındı')).toBeVisible();
  await expect(yer.getByText('3 adet muayene bekliyor.')).toBeVisible();
  await expect(yer.getByRole('link', { name: new RegExp(BELGE.ad) })).toBeVisible();
  await yer.evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
  expect(await yer.evaluate((el) => el.scrollWidth - el.clientWidth), 'bölüm taşmaz').toBeLessThanOrEqual(1);
};

test.describe('5526 kaynağında muayene', () => {
  test.use({ hesap: 'ornek.yonetici' });
  for (const yazi of [100, 130]) test(`liste, randevu ve karar penceresi taşmaz; belge yokken kabul kapalı, ret açık (yazı %${String(yazi)})`, async ({ page, ac }, bilgi) => {
    if (yazi === 130) await yazi130(page);
    await page.route('**/api/kalite-merkezi/giris/bekleyenler', (r) => r.fulfill({ json: bekleyenler }));
    for (const id of [91, 92]) await page.route(`**/api/kaynakta-muayeneler/${String(id)}`, (r) => r.fulfill({ json: ayrinti(id) }));
    await ac('/kalite-merkezi/giris-kontrolu');
    await page.getByRole('button', { name: /^Kaynağında muayene/ }).click();
    const tablo = page.getByRole('table', { name: 'Kaynağında muayene' });
    await expect(tablo.getByText('ORN-UE-0526 · OP 20')).toBeVisible({ timeout: 20_000 });
    await ayrintilariAc(tablo);
    await expect(tablo.getByText('8 adet', { exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'liste', yazi);

    const pencere = page.getByRole('dialog');
    await tablo.getByRole('button', { name: 'Randevu yaz' }).click();
    await expect(pencere.getByLabel('Randevu günü')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'randevu', yazi);
    await page.keyboard.press('Escape');
    await expect(pencere).toHaveCount(0);

    await tablo.getByRole('button', { name: 'Karar ver' }).click();
    await pencere.getByRole('button', { name: 'Tamamı kabul (13)' }).click();
    const kaydet = pencere.getByRole('button', { name: 'Kararı yaz' });
    await expect(kaydet).toBeDisabled();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'karar', yazi);
    await pencere.getByLabel('Kabul', { exact: true }).fill('0');
    await pencere.getByLabel('Ret', { exact: true }).fill('2');
    await expect(pencere.getByLabel('Ret nedeni')).toBeVisible();
    await cek(page, bilgi, 'karar-ret', yazi);
  });

  test('rotada: muayene operasyonunda yer, yapan ve belgeler seçilir; firmada yalnız fasonun ardındadır', async ({ page, ag, ac }, bilgi) => {
    await page.clock.install();
    await ac('/recete-rota/schema');
    const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
    const kutu = sema.locator('[data-hk]').nth(1);
    await expect(kutu).toBeVisible({ timeout: 15_000 });
    await kutu.click();
    const panel = sema.getByRole('complementary', { name: 'Düzenleme paneli' });
    await expect(panel).toBeVisible();
    // Sayfa saati durur: otomatik kayıt çalışmaz, rota değişmez.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5_000));
    await panel.getByRole('button', { name: 'Operasyon', exact: true }).click();
    await page.getByRole('combobox', { name: 'Operasyon ara' }).fill('KYM');
    await page.getByRole('option', { name: /KYM/ }).first().click();
    await expect(page.getByRole('combobox', { name: 'Operasyon ara' })).toHaveCount(0);
    const nerede = panel.locator('[data-parca="muayene-yeri"]');
    await nerede.getByRole('button', { name: 'Bizde' }).click();
    await panel.getByLabel('Muayeneyi kim yapar').selectOption('musteri');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await nerede.evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
    await cek(page, bilgi, 'rota');
    expect(ag.hatalar).toEqual([]);
  });

  test('operasyon tipinde işaret görünür', async ({ page, ac }, bilgi) => {
    await ac('/istasyonlar/operasyon-tipleri');
    const tablo = page.getByRole('table', { name: 'Operasyon tipleri' });
    await expect(tablo).toBeVisible({ timeout: 15_000 });
    await tablo.getByText('KYM', { exact: true }).first().click();
    const pencere = page.getByRole('dialog');
    await expect(pencere.getByLabel('Kaynağında muayene')).toBeChecked();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'operasyon-tipi');
  });

  for (const yazi of [100, 130]) test(`karar emirde, Kalite Merkezi'nde ve sevkte okunur (yazı %${String(yazi)})`, async ({ page, ac }, bilgi) => {
    if (yazi === 130) await yazi130(page);
    let muayeneAdimi = 0;
    await page.route(/\/api\/adimli-emirler\/\d+\/adim-durumu(\?|$)/, async (r) => {
      const c = await r.fetch();
      const g = await c.json() as { adimlar: { opNo: number; isEmriId: number; muayene?: boolean }[] };
      const a = g.adimlar.find((x) => x.opNo === 20)!;
      a.muayene = true;
      muayeneAdimi = a.isEmriId;
      await r.fulfill({ response: c, json: g });
    });
    await page.route(/\/api\/adimli-emirler\/\d+\/kaynakta-muayeneler$/, (r) => r.fulfill({ json: emrinMuayeneleri(muayeneAdimi || 91) }));

    await ac('/uretim-emirleri');
    await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-00002/ }).first().click();
    await expect(page.getByRole('region', { name: 'Adımlar ve hazırlık' })).toBeVisible();
    await page.goto(`${page.url().split('?')[0]!}?op=20`);
    await kararlariGor(page.getByRole('region', { name: 'OP 20 muayene kararları' }).filter({ visible: true }));
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'emir', yazi);

    await page.route('**/api/kalite-merkezi/emir-kaynaklari**', (r) => r.fulfill({ json: { emirler: [EMIR] } }));
    await emirKaliteSahte(page, [EMIR]);
    await page.goto('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).first().click();
    await kararlariGor(page.getByRole('region', { name: 'Kaynağında muayene', exact: true }));
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'kalite-emir', yazi);

    await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => r.fulfill({ json: SEVK }));
    await page.goto('/sevkiyat/tum-isler');
    await page.getByRole('table', { name: 'Sevkiyat işleri' }).getByRole('button', { name: /^Aç: / }).first().click();
    await kararlariGor(page.locator('.tc-si-ayrinti section').filter({ has: page.getByRole('heading', { name: 'Kaynağında muayene' }) }));
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'sevk', yazi);
  });
});

test.describe('5526 firmadan dönüş', () => {
  test.use({ hesap: 'ornek.depo' });
  for (const yazi of [100, 130]) test(`mal kabulde ret ve hasar ayrı yazılır, bekleyen parça söylenir (yazı %${String(yazi)})`, async ({ page, ac }, bilgi) => {
    if (yazi === 130) await yazi130(page);
    const yazilan: { satirlar: { miktar: string; fasonIsi: unknown }[] }[] = [];
    await page.route('**/api/stok/depo-sevk', (r) => r.fulfill({ json: depoSevkCevabi.parse({ satirlar: [{
      kalemId: 41, is: 'kabul', kaynak: 'fason-donus', uretimEmriId: 9, emirNo: 'ORN-UE-0526', isEmriId: 77, opNo: 10, malzemeId: 921, malzemeAd: 'ORN Flanş', adet: '13', kabulAdet: null,
      firmaId: 5, firmaAd: UZUN_FIRMA, tasima: 'firma', tetiklendi: '2026-12-22T09:00:00+03:00', erken: false, siparisSatirId: null,
    }] }) }));
    await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsleriCevabi.parse({ isler: [{
      isEmriId: 77, emirNo: 'ORN-UE-0526', opNo: 10, adim: 'Isıl işlem', gonderilen: 13, donen: 0, hurda: 0, donenKart: { malzemeId: 921, kod: 'ORN-MM-0009', ad: 'ORN Flanş', birim: 'adet' }, statulu: true,
      donusYolu: 'adet-hasar', kontrolModeli: 'karantina', muayene: { kabul: 6, ret: 2, bekleyen: 5 },
    }] }) }));
    await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: acikSiparisSatirlariCevabi.parse({ satirlar: [] }) }));
    await page.route('**/api/stok/mal-kabul', (r) => {
      yazilan.push(r.request().postDataJSON() as (typeof yazilan)[number]);
      return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'ORN ret.' } });
    });
    await ac('/stok/mal-kabul?sevkKalemi=41');
    const form = page.getByRole('dialog', { name: 'Mal kabul' });
    const adet = form.getByRole('textbox', { name: /Dönen adet/ });
    await expect(adet).toHaveValue('8', { timeout: 15_000 });
    const ozet = form.getByText('Firmada 6 kabul, 2 ret; 5 parça muayene kararı bekliyor, karar yazılmadan dönemez.');
    await expect(ozet).toBeVisible();
    const ret = form.getByRole('textbox', { name: /Ret adedi/ });
    await expect(ret).toHaveValue('2');
    const kabul = form.getByRole('button', { name: 'Kabul et', exact: true });
    await adet.fill('1');
    // Neden hem kutunun altında hem düğmenin yanındaki özette yazar.
    for (const yer of ['.tc-ozf-ana', '.tc-ozf-ozet']) await expect(form.locator(yer).getByText('Ret adedi dönen adetten büyük olamaz.')).toBeVisible();
    await expect(kabul).toBeDisabled();
    await adet.fill('7');
    await form.getByRole('textbox', { name: /Hasarlı adet/ }).fill('1');
    await ozet.evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await form.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await cek(page, bilgi, 'mal-kabul', yazi);
    await kabul.click();
    await expect.poll(() => yazilan.length).toBe(1);
    expect(yazilan[0]!.satirlar[0]).toMatchObject({ miktar: '7', fasonIsi: { isEmriId: 77, hasarAdet: 1, retAdet: 2 } });
  });
});
