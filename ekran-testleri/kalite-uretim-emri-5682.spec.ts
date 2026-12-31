import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page, TestInfo } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { sahteTerminal } from './sahte-terminal.ts';
import { cizimHazir, doluEmirSahte, EMIR, OLCULMEMIS_EMIR, SEYREK_EMIR, YENIDEN_BOLUNEN_EMIR } from './kalite-uretim-emri-sahte.ts';

// 5682: üretim emrinin kalite planı tek tabloda, ölçüm ve lot kararı pencerede. TMIV2_EKRAN_GORUNTU verilirse her ekranın çekimi oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
const cek = async (page: Page, ad: string): Promise<void> => {
  expect((await tasmaOlc(page)).belge, `${ad} yana taşmaz`).toBeLessThanOrEqual(0);
  if (!GORUNTU) return;
  const { width, height } = page.viewportSize()!;
  await page.screenshot({ path: `${GORUNTU}/${width === 1280 ? `1280x${String(height)}` : String(width)}-${ad}.png` });
  if (width === 360) writeFileSync(`${GORUNTU}/360-${ad}.tasma.json`, JSON.stringify(await tasmaOlc(page)));
};
async function bak(page: Page, bilgi: TestInfo, ad: string, yazi: number): Promise<void> {
  expect((await tasmaOlc(page)).belge, `${ad} yana taşmaz`).toBeLessThanOrEqual(0);
  if (!GORUNTU) return;
  mkdirSync(GORUNTU, { recursive: true });
  const { width, height } = page.viewportSize()!;
  const yol = `${GORUNTU}/${width === 1280 ? `1280x${String(height)}` : String(width)}${yazi === 100 ? '' : `-${String(yazi)}`}-${ad}`;
  await page.screenshot({ path: `${yol}.png` });
  if (bilgi.project.name === 'g1280' && height === 800 && width === 1280 && yazi === 100) {
    await page.setViewportSize({ width, height: 1000 });
    await page.screenshot({ path: `${GORUNTU}/1280x1000-${ad}.png` });
    await page.setViewportSize({ width, height });
  }
  if (bilgi.project.name === 'g360') writeFileSync(`${yol}.tasma.json`, JSON.stringify(await tasmaOlc(page)));
}

// Resim 1280'de açık gelir; görüntü açılmış resimle alınır.
const resimHazir = async (page: Page): Promise<void> => {
  if (page.viewportSize()!.width < 1280) return;
  await expect(page.getByRole('button', { name: /^Kontrol 3 / }).first()).toBeVisible({ timeout: 15_000 });
  await cizimHazir(page);
};

test.use({ hesap: 'ornek.yonetici' });

for (const yazi of [100, 130]) {
  test(`liste ve operasyon tablosu: sıradaki iş görünür, fason adım açılmaz (yazı %${String(yazi)})`, async ({ page, ac }, bilgi) => {
    if (yazi === 130) await yazi130(page);
    await doluEmirSahte(page);
    await ac('/kalite-merkezi/is-emirleri');
    await expect(page.getByText('OP 10: 2 ölçülecek').filter({ visible: true }).first()).toBeInViewport({ ratio: 1 });
    await bak(page, bilgi, '1-liste', yazi);
    await page.getByText(EMIR.no).filter({ visible: true }).first().click();
    await expect(page.getByRole('heading', { name: `${EMIR.no} kalite kontrolü` })).toBeVisible();
    await expect(page.getByRole('button', { name: 'OP 10 aç' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'OP 30 aç' })).toHaveCount(0);
    await expect(page.getByText('2 ölçülecek', { exact: true }).filter({ visible: true }).first()).toBeInViewport({ ratio: 1 });
    await bak(page, bilgi, '2-emir', yazi);
    // Yarım ekran pencere: 1280'in yarısından geniş, iki sütunlu düzenin sınırının altında.
    if (bilgi.project.name !== 'g1280') return;
    await page.setViewportSize({ width: 985, height: 800 });
    await bak(page, bilgi, '2-emir', yazi);
    await page.getByRole('button', { name: 'Üretim emirleri', exact: true }).last().click();
    await expect(page.getByText('OP 10: 2 ölçülecek').filter({ visible: true }).first()).toBeInViewport({ ratio: 1 });
    await bak(page, bilgi, '1-liste', yazi);
  });

  test(`ölçüm penceresi: yarım parça açılır, Enter ilerler, kaydedilen parçanın sırası gider (yazı %${String(yazi)})`, async ({ page, ac }, bilgi) => {
    if (yazi === 130) await yazi130(page);
    const { giden } = await doluEmirSahte(page);
    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'OP 10 aç' }).click();
    const pencere = page.getByRole('dialog', { name: /^OP 10 / });
    await expect(pencere.getByLabel('Ölçü 1, Ø52 H7: ölçülen')).toHaveValue('10,01');
    await resimHazir(page);
    await bak(page, bilgi, '3-olcum', yazi);
    const iki = pencere.getByLabel('Ölçü 2, 38: ölçülen');
    await iki.fill('10,2');
    await iki.press('Enter');
    await expect(pencere.getByLabel('Ölçü 3, Ø20 H7: ölçülen')).toBeFocused();
    // Resim yalnız geniş ekranda açık gelir; seçilen ölçünün balonu ve parçanın iki değeri resimde de vardır.
    if (bilgi.project.name === 'g1280') {
      await expect(pencere.getByRole('button', { name: /^Kontrol 3 / }).first()).toBeVisible({ timeout: 15_000 });
      await expect(pencere.getByText(/2\/12 ölçüldü · 1 red/)).toBeVisible();
    }
    await bak(page, bilgi, '4-olcum-yazilirken', yazi);
    // Dar ekranda numaraya basınca resim görünür yere gelir ve ölçünün balonunu gösterir.
    if (bilgi.project.name !== 'g1280') {
      await pencere.getByRole('button', { name: '9 numaralı ölçüyü resimde göster' }).click();
      await expect(pencere.getByRole('button', { name: /^Kontrol 9 / }).first()).toBeInViewport({ timeout: 15_000 });
      await cizimHazir(page);
      if (yazi === 100) await cek(page, '7-olcum-resim-acik');
      await pencere.getByRole('button', { name: 'Resmi kapat' }).click();
    } else if (yazi === 100) {
      await page.setViewportSize({ width: 985, height: 800 });
      await cek(page, '4-olcum-yazilirken');
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    const kaydet = pencere.getByRole('button', { name: /Kaydet/ });
    await kaydet.scrollIntoViewIfNeeded();
    await expect(kaydet).toBeInViewport({ ratio: 1 });
    await kaydet.click();
    await expect.poll(() => giden).toEqual([{ uretimEmriId: EMIR.id, isEmriId: 71, parcaSirasi: 10, olcumler: [{ balonId: 2, deger: '10.2' }] }]);
  });

  test(`kontrol lotu: kararın neyi değiştirdiği karardan önce yazar (yazı %${String(yazi)})`, async ({ page, ac }, bilgi) => {
    if (yazi === 130) await yazi130(page);
    const { giden, lot } = await doluEmirSahte(page);
    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'OP 40 aç' }).click();
    const pencere = page.getByRole('dialog', { name: /^OP 40 / });
    await expect(pencere.getByText('Birlikte kabul ya da ret edilen parçalar')).toBeVisible();
    await resimHazir(page);
    await bak(page, bilgi, '5-lot', yazi);
    const karar = pencere.getByRole('region', { name: 'Lot kararı' });
    if (bilgi.project.name === 'g1280') await expect(pencere.getByRole('button', { name: /^Kontrol 3 / }).first()).toBeVisible({ timeout: 15_000 });
    await karar.scrollIntoViewIfNeeded();
    await expect(karar.getByText('Kabul edilirse')).toBeVisible();
    await expect(karar.getByText("40 parça OP 40'da sağlam sayılır, stoğa ve sevke açılır.")).toBeVisible();
    await expect(karar.getByRole('button', { name: 'Lotu kabul et' })).toBeEnabled();
    await bak(page, bilgi, '6-lot-karari', yazi);
    // 5794: sağa dayalı sütunun sıralanmayan başlığı da değerlerin hizasındadır (tablo kart kipine geçmediyse).
    const kacik = await karar.getByRole('table', { name: 'Kontrol lotunun kabul sınırı' }).locator('th.tc-tablo-sag > .tc-tablo-baslik-yazi').evaluateAll((l) => l.filter((x) => x.closest('[data-kip]') === null)
      .map((x) => { const h = x.parentElement!; return h.getBoundingClientRect().right - parseFloat(getComputedStyle(h).paddingInlineEnd) - x.getBoundingClientRect().right; }).filter((n) => Math.abs(n) > 1));
    expect(kacik).toEqual([]);
    await karar.getByLabel('Majör sınıfında bulunan kusurlu parça').fill('2');
    await expect(karar.getByText(/40 parça stokta kırmızı olur/)).toBeVisible();
    const reddet = karar.getByRole('button', { name: 'Lotu reddet' });
    await expect(reddet).toBeDisabled();
    await karar.getByLabel('Ret gerekçesi').fill('Yüzeyde çizik var');
    await reddet.scrollIntoViewIfNeeded();
    await bak(page, bilgi, '23-lot-reddi', yazi);
    await reddet.click();
    await page.getByRole('dialog', { name: 'Lotu reddet' }).getByRole('button', { name: 'Reddet', exact: true }).click();
    await expect(karar.getByText('Lot reddedildi · LOT-2026-0008')).toBeVisible();
    await expect(karar.getByText('40 parça stokta kırmızıya geçti. Yüzeyde çizik var. Deneme Kaliteci, 04.12.2026. Karar değişmez')).toBeVisible();
    expect(giden).toEqual([{ parti: null, karar: 'ret', bulunan: { Kritik: 0, Majör: 2, Minör: 0 }, not: 'Yüzeyde çizik var', lotAdedi: 40, onceki: null, kabulAdedi: 0 }]);
    // Retten hemen sonra: kusurlu ayrılmadı, form kendiliğinden açılmaz.
    await expect(karar.getByText('Retten sonra parça ayrılmadı')).toBeVisible();
    await expect(karar.getByRole('button', { name: /^Lotu / })).toHaveCount(0);
    await karar.scrollIntoViewIfNeeded();
    await bak(page, bilgi, '24-lot-reddedildi', yazi);
    // Terminalde 3 parça ayrıldıktan sonra kalan 37 parça yeniden karara sunulur.
    lot.ayrilan = 3;
    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'OP 40 aç' }).click();
    await expect(karar.getByText('Yeniden karara sunulacak: 37 parça')).toBeVisible();
    await resimHazir(page);
    await karar.scrollIntoViewIfNeeded();
    await bak(page, bilgi, '25-lot-ayiklandi', yazi);
    await karar.getByRole('button', { name: 'Ayıklandı, yeniden karar ver' }).click();
    await expect(karar.getByLabel('Kabul edilen parça')).toHaveValue('37');
    await karar.getByRole('button', { name: 'Lotu kabul et' }).scrollIntoViewIfNeeded();
    await bak(page, bilgi, '26-yeniden-karar', yazi);
  });
}

for (const yazi of [100, 130]) {
  test(`kalite operasyonu lotlara bölünür, her lot kendi sekmesinde ölçülür; yeniden tek lot olur (yazı %${String(yazi)})`, async ({ page, ac }, bilgi) => {
    if (yazi === 130) await yazi130(page);
    const { giden, lot } = await doluEmirSahte(page, OLCULMEMIS_EMIR);
    lot.gelmeyen = 4;
    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'OP 40 aç' }).click();
    const pencere = page.getByRole('dialog', { name: /^OP 40 / });
    const bol = pencere.getByRole('button', { name: 'Lotlara böl' });
    await bol.scrollIntoViewIfNeeded();
    await resimHazir(page);
    await bak(page, bilgi, '30-tek-lot', yazi);
    await bol.click();
    const lotlar = page.getByRole('dialog', { name: /^Lotlara böl/ });
    await lotlar.getByLabel('Her lotta kaç parça').fill('15');
    await expect(lotlar.getByLabel('Lot 3 parça sayısı')).toHaveValue('10');
    await bak(page, bilgi, '31-lotlara-bol', yazi);
    await lotlar.getByLabel('Lot 3 parça sayısı').fill('9');
    await expect(lotlar.getByText('Lotların toplamı 39, operasyonun adedi 40; ikisi eşit olmalı.')).toBeVisible();
    const kaydet = lotlar.getByRole('button', { name: 'Böl', exact: true });
    await expect(kaydet).toBeDisabled();
    await lotlar.getByLabel('Lot 3 parça sayısı').fill('1');
    await expect(lotlar.getByText(/^Bir lottaki parça sayısı 2 ya da daha büyük/)).toBeInViewport();
    await bak(page, bilgi, '35-hatali-lot', yazi);
    await lotlar.getByLabel('Lot 3 parça sayısı').fill('10');
    await kaydet.scrollIntoViewIfNeeded();
    await expect(kaydet).toBeInViewport({ ratio: 1 });
    await kaydet.click();
    await expect.poll(() => giden).toEqual([{ adet: 40, adetler: [15, 15, 10] }]);
    await expect(lotlar).toHaveCount(0);
    const iki = pencere.getByRole('tab', { name: /^Lot 2 \/ 3/ });
    await iki.click();
    await expect(pencere.getByText('Her birinin kararı ayrı')).toBeVisible();
    await expect(pencere.getByRole('heading', { name: /Lot 2 \/ 3/ }).or(pencere.getByText(/^Lot 2 \/ 3/)).first()).toBeVisible();
    await resimHazir(page);
    await bak(page, bilgi, '32-uc-lot', yazi);
    // Parçası gelmemiş lot: karar baştan kapalıdır, ölçüm açıktır.
    await pencere.getByRole('tab', { name: /^Lot 3 \/ 3/ }).click();
    const karar = pencere.getByRole('region', { name: 'Lot kararı' });
    await expect(karar.getByText(/^Bu lotun 4 parçası daha gelmedi/)).toBeVisible();
    await expect(karar.getByRole('button', { name: 'Lotu kabul et' })).toBeDisabled();
    await expect(pencere.getByRole('button', { name: 'Kaydet, sonraki parça' })).toBeVisible();
    await resimHazir(page);
    await karar.evaluate((b) => { b.scrollIntoView({ block: 'start' }); });
    await bak(page, bilgi, '34-parcasi-gelmemis-lot', yazi);
    const degistir = pencere.getByRole('button', { name: 'Lotları değiştir' });
    await degistir.scrollIntoViewIfNeeded();
    await degistir.click();
    const yeni = page.getByRole('dialog', { name: /^Lotları değiştir/ });
    await expect(yeni.getByLabel('Lot 1 parça sayısı')).toHaveValue('15');
    await yeni.getByRole('button', { name: 'Tek lot yap' }).click();
    await page.getByRole('dialog', { name: 'Tek lot yap' }).getByRole('button', { name: 'Tek lot yap' }).click();
    await expect.poll(() => giden.length).toBe(2);
    await expect(pencere.getByRole('button', { name: 'Lotlara böl' })).toBeAttached();
  });
}

test('Üretim Terminali: her kontrol lotu kendi sırası ve adediyle ayrı iştir', async ({ page, ac }) => {
  const lot = (sira: number, adet: number, isEmriId: number) => ({ target: adet, op: 'Op 40 · Son kontrol', tmi: { emirId: 9907, isEmriId, opNo: 40, parca: { no: 1000 + sira, sayi: 3, adet, lot: { sira, toplam: 3 } } } });
  await sahteTerminal(page, { no: 'UE-ORN-5682', ...lot(1, 15, 99800) }, { durum: 'queued', gelen: false, eksik: false, digerleri: [{ ek: { no: 'UE-ORN-5682', ...lot(2, 15, 99801) } }, { ek: { no: 'UE-ORN-5682', ...lot(3, 10, 99802) } }] });
  await ac('/uretim-terminali');
  await expect(page.getByRole('region', { name: 'Aktif iş emri' }).getByText('Lot 1 / 3', { exact: true })).toBeInViewport({ timeout: 15_000 });
  await cek(page, '33-terminalde-lotlar');
});

test('seyrek hâller: bölünmüş iş, ölçüsüz operasyon ve reddedilmiş lot kendini anlatır', async ({ page, ac }) => {
  await doluEmirSahte(page, SEYREK_EMIR);
  await ac('/kalite-merkezi/is-emirleri');
  await page.getByText(EMIR.no).filter({ visible: true }).first().click();
  const ac2 = async (op: number, ad: string, gor: (p: ReturnType<Page['getByRole']>) => Promise<void>) => {
    await page.getByRole('button', { name: `OP ${String(op)} aç` }).click();
    const pencere = page.getByRole('dialog', { name: new RegExp(`^OP ${String(op)} `) });
    await gor(pencere);
    await cek(page, ad);
    await pencere.getByRole('button', { name: 'Kapat' }).first().click();
  };
  await ac2(10, '8-bolunmus-is', async (p) => { await p.getByRole('tab', { name: /^Parti 2/ }).click(); await expect(p.getByText('0 / 2 parça ölçüldü, 2 parça bekliyor')).toBeVisible(); await resimHazir(page); });
  await ac2(20, '9-olcusuz-operasyon', async (p) => { await expect(p.getByText('Bu operasyon için resimde işaretli ölçü yok')).toBeVisible(); });
  await ac2(40, '10-reddedilmis-lot', async (p) => { await expect(p.getByText('Operasyon bitti; reddedilen lot yeniden karara sunulmaz.')).toBeAttached(); const ret = p.getByText(/Lot reddedildi/); await ret.scrollIntoViewIfNeeded(); await expect(ret).toBeVisible(); await expect(p.getByText('Lot kararı verildi; ölçümler değişmez.')).toBeAttached(); await resimHazir(page); });
});

test('iş ölçüm yazılırken yeniden bölünürse yazılan değer ve nedeni ekranda kalır', async ({ page, ac }) => {
  await doluEmirSahte(page);
  await page.route('**/api/kalite-merkezi/studyo/olcumler/yaz', async (r) => {
    await page.route(new RegExp(`/api/kalite-merkezi/uretim-emirleri/${String(EMIR.id)}$`), (y) => y.fulfill({ json: YENIDEN_BOLUNEN_EMIR }));
    await r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Bu parça işin şimdiki partilerinde yok.' } });
  });
  await ac('/kalite-merkezi/is-emirleri');
  await page.getByText(EMIR.no).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'OP 10 aç' }).click();
  const pencere = page.getByRole('dialog', { name: /^OP 10 / });
  await pencere.getByLabel('Ölçü 2, 38: ölçülen').fill('10,02');
  await pencere.getByRole('button', { name: /Kaydet/ }).click();
  const bant = pencere.getByText('Yazdığınız ölçünün parçası artık listede yok');
  await expect(bant).toBeVisible();
  await expect(pencere.getByLabel('Ölçü 2, 38: ölçülen')).toHaveValue('10,02');
  await bant.scrollIntoViewIfNeeded();
  await resimHazir(page);
  await cek(page, '22-yeniden-bolunen-is');
});

test('koyu görünüm: emir ve ölçüm', async ({ page, ac }) => {
  await page.addInitScript(() => { localStorage.setItem('tmi-tema', 'dark'); });
  await doluEmirSahte(page);
  await ac('/kalite-merkezi/is-emirleri');
  await page.getByText(EMIR.no).filter({ visible: true }).first().click();
  await expect(page.getByRole('button', { name: 'OP 10 aç' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await cek(page, '11-koyu-emir');
  await page.getByRole('button', { name: 'OP 10 aç' }).click();
  await expect(page.getByLabel('Ölçü 1, Ø52 H7: ölçülen')).toHaveValue('10,01');
  await resimHazir(page);
  await cek(page, '12-koyu-olcum');
});

test.describe('yalnız okuyan kişi', () => {
  test.use({ hesap: 'ornek.mudur' });
  test('ölçüm alanları kapalıdır ve nedeni yazar', async ({ page, ac }) => {
    await doluEmirSahte(page);
    await ac('/kalite-merkezi/is-emirleri');
    await page.getByText(EMIR.no).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'OP 10 aç' }).click();
    const pencere = page.getByRole('dialog', { name: /^OP 10 / });
    await expect(pencere.getByLabel('Ölçü 1, Ø52 H7: ölçülen')).toBeDisabled();
    await expect(pencere.getByRole('button', { name: /Kaydet/ })).toHaveCount(0);
    const neden = pencere.getByText('Ölçüm yazma yetkiniz yok.');
    await neden.scrollIntoViewIfNeeded();
    await expect(neden).toBeVisible();
    await resimHazir(page);
    await cek(page, '13-yalniz-okuyan');
  });
});
