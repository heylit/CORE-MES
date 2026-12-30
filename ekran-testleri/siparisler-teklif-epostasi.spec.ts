import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4516 a (D1): teklif formu penceresindeki "E-posta" düğmesi ekrandaki formun PDF'iyle e-posta penceresini açar. Düzenleme solda, müşterinin
// göreceği e-posta sağdadır (1100 pikselden dar ekranda altında); 360, 768 ve 1280 genişlikte yatay taşma yoktur. "E-postayı indir ve aç" .eml indirir.
test.use({ hesap: 'ornek.satis' });

test('Teklif e-postası: pencere formun PDF\'iyle açılır, ön izleme alanlarla değişir, .eml indirilir', async ({ page, ac }) => {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar[0];
  test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
  const ekle = await page.request.post(`${ADRES}/api/siparisler/teklifler/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { firmaId: firma?.id, baslik: 'Ekran testi teklif e-postası', satirlar: [{ malzemeNo: kart?.no, tanim: `Ekran testi ${randomUUID().slice(0, 8)}`, miktar: '40' }] },
  });
  expect(ekle.status(), await ekle.text()).toBe(200);
  const t = await ekle.json() as { id: number; no: string; surum: number; satirlar: { id: number }[] };
  const ver = await page.request.post(`${ADRES}/api/siparisler/teklifler/${String(t.id)}/surum-ver`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]?.id, birimFiyat: '10' }], teslimGun: 14, gecerlilik: '2099-01-01' },
  });
  expect(ver.status(), await ver.text()).toBe(200);

  await ac(`/siparisler/teklifler/${String(t.id)}`);
  await page.getByRole('button', { name: 'Teklif formu' }).click();
  const form = page.getByRole('dialog', { name: new RegExp(`Teklif formu · ${t.no}`) });
  await expect(form.getByRole('document', { name: `Teklif ${t.no} formunun ön izlemesi` }).getByRole('img', { name: /sayfa 1 \/ \d+$/ })).toBeVisible({ timeout: 15_000 });
  await form.getByRole('button', { name: 'E-posta' }).click();

  const pencere = page.getByRole('dialog', { name: `Teklif e-postası · ${t.no} · Sürüm 1` });
  const kime = pencere.getByRole('textbox', { name: /^Kime/ });
  await expect(kime).toBeVisible({ timeout: 15_000 });
  await expect(pencere.getByLabel(/^Konu/)).toHaveValue(new RegExp(`${t.no} · Sürüm 1`));
  await expect(pencere.getByLabel(/^Metin/)).toHaveValue(/01\.01\.2099 tarihine kadar geçerlidir/);
  await expect(pencere.getByRole('checkbox', { name: new RegExp(`${t.no}-S1\\.pdf`) })).toBeChecked();
  await kime.fill('alim@orn-musteri.example');
  const oniz = pencere.getByRole('article', { name: 'E-postanın ön izlemesi' });
  await expect(oniz).toContainText('<alim@orn-musteri.example>');
  await expect(oniz).toContainText(`${t.no}-S1.pdf`);
  // Örnek veride belge e-postası kapalıdır: Gönder kapalı, neden yazılı, geçmiş boş; .eml yolu açık (4516 D2).
  await expect(pencere.getByRole('button', { name: 'Gönder' })).toBeDisabled();
  await expect(pencere.getByRole('note')).toContainText('Sistemden gönderilemez');
  await expect(pencere.getByRole('region', { name: 'Gönderim geçmişi' })).toContainText('Bu teklif henüz e-postayla gönderilmedi.');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);

  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  if (klasor) await page.screenshot({ path: `${klasor}/4516-eposta-g${String(page.viewportSize()?.width ?? 0)}.png` });

  const indirme = page.waitForEvent('download');
  await pencere.getByRole('button', { name: 'E-postayı indir ve aç' }).click();
  expect((await indirme).suggestedFilename()).toBe(`${t.no}-S1.eml`);
  await expect(pencere.getByText(/^İnen dosyayı açın/)).toBeInViewport({ ratio: 1 });
  expect((await tasmaOlc(page)).belge, 'indirme satırıyla yatay taşma').toBeLessThanOrEqual(0);
});
