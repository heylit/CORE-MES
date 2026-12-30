import { acilisCevabi, type EmirOnerileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 5672: iptal edilen emrin bekleyen alımı öneride kaydı ve geçen terminiyle, siparişte listede ve sayfada işaretle okunur; 360, 768 ve 1280'de
// taşmaz. Cevaplar sentetiktir (ORN-), yazma ucu çağrılmaz.
test.use({ hesap: 'ornek.satinalma' });
const alim = (no: string, miktar: number, termin: string | null) => ({ tur: 'siparis' as const, no, emirNo: 'ORN-UE-UZUN-NUMARA-0030', emirHali: 'iptal' as const, miktar, termin });
const ALIMLAR = [alim('SP-ORN-0201', 5, null), alim('SP-ORN-0202', 5, '2020-02-03'), alim('SP-ORN-0203', 5, null), alim('SP-ORN-0204', 3, null), alim('SP-ORN-0205', 5, null)];
const ONERI = {
  emirId: 31, emirNo: 'ORN-UE-0031', sabitCizim: null, hizmet: [],
  malzeme: { durum: 'hesaplandi', gerekenTarih: null, uyarilar: [], listeDisi: [], kartsiz: 0, satirlar: [
    { malzeme: { no: 9001, kod: 'ORN-HM-010', ad: 'ORN çubuk' }, miktar: 0, birim: 'adet', acik: [], baskaEmir: 23, anaIs: 0, bagsiz: 0, baskaBirim: [], baskaAlimlar: { dusulen: 23, satirlar: ALIMLAR } },
  ] },
} satisfies EmirOnerileriCevabi;

test('5672: önerideki alım kaydıyla yazar, gecikmişse bölüm açık gelir; iptal emrin siparişi listede ve sayfada işaretli', async ({ page, ac }) => {
  await page.route('**/api/satin-alma-acik-emirler', (r) => r.fulfill({ json: { emirler: [{ id: 31, emirNo: 'ORN-UE-0031', parcaNo: 'ORN-P-9', parcaAd: 'ORN burç', durum: 'planli', proje: null }] } }));
  await page.route('**/api/satin-alma-talepleri/emir-onerileri?*', (r) => r.fulfill({ json: ONERI }));
  await ac('/satin-alma/talepler?bolum=yeni');
  const form = page.getByRole('dialog', { name: 'Yeni talep' });
  await form.getByRole('button', { name: 'Üretim emri', exact: true }).click();
  await page.getByRole('listbox', { name: 'Üretim emri' }).getByRole('option', { name: /ORN-UE-0031/ }).click();
  const bolum = form.getByRole('region', { name: 'Bu emrin ihtiyaçları' });
  for (const m of ['SP-ORN-0202 siparişinden 5 adet bekleniyor, termini 03.02.2020 tarihinde geçti; öneriden düşüldü.', 'Ve 2 alım daha, toplam 8 adet; öneriden düşüldü.', 'Bekleyen malın termini geçti.']) {
    const satir = bolum.getByText(m);
    await satir.scrollIntoViewIfNeeded();
    await expect(satir).toBeInViewport();
  }
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(await bolum.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);

  const talepler = structuredClone(TALEPLER) as { kalemler: { id: string }[]; karar: { siparisler: { no: string; satirlar: { kalemId: string }[] }[] } | null; iptalEmirler?: unknown; emirliKalemler?: string[] }[];
  const talep = talepler.find((t) => t.karar?.siparisler.some((s) => s.no === 'SP-ORN-0105'))!;
  const kalemId = talep.karar!.siparisler.find((s) => s.no === 'SP-ORN-0105')!.satirlar[0]!.kalemId;
  Object.assign(talep, { iptalEmirler: [{ kalemId, emirNo: 'ORN-UE-0030' }], emirliKalemler: talep.kalemler.map((k) => k.id) });
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilisCevabi.parse({
    kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR }) }));
  await page.route('**/api/satin-alma-talepleri/*/siparis-takibi', (r) => r.fulfill({ json: { siparisler: [] } }));
  await ac('/satin-alma/siparisler');
  const satir = page.locator('tbody tr', { hasText: 'SP-ORN-0105' }).first();
  await expect(satir).toContainText(/Emri iptal/, { timeout: 15_000 });
  await expect(page.locator('tbody tr').filter({ hasText: /Emri iptal/ })).toHaveCount(1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await satir.click();
  const bant = page.getByText('Siparişin üretim emri iptal edildi');
  await bant.scrollIntoViewIfNeeded();
  await expect(bant).toBeInViewport();
  await expect(page.getByText(/ORN-UE-0030.* bekleniyor/)).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
