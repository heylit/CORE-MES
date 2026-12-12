import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Süre önerisi (4407, CAPP K3): ön rota tablosunun çubuğundaki "Süre öner" penceresi iç operasyonlara benzer parçaların ölçülmüş ayar ve
// birim süresini önerir; seçilenler hücreye yazılır, Kaydet ile önerilen değerle birlikte gider. Talaştan tahmin yalnız kontrol satırıdır.
// Benzerlik ve ölçüm geometri analizi ile ölçüm defterinden gelir; örnek veride ikisi de yok, bu yüzden öneri cevabı sahte (biçim
// sure-onerisi.test.ts'ten, veri ORN-). Gerçek uç ayrıca bir kez sorulur (örnek kartta model yok). 360, 768 ve 1280'de taşma yok.
test.use({ hesap: 'ornek.yonetici' });

interface Tip { id: number; kod: string; ad: string; grup: string }

async function kurulum(page: Page, ad: string): Promise<{ id: number; malzemeNo: number }> {
  const s = await page.request.get(`${ADRES}/api/proses/on-rota-secenekleri`);
  expect(s.ok(), await s.text()).toBe(true);
  const tipler = ((await s.json()) as { operasyonTipleri: Tip[] }).operasyonTipleri;
  const tal = tipler.filter((t) => t.grup === 'TAL');
  const kart = ((await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json()) as { satirlar: { no: number; kod: string }[] }).satirlar[0];
  test.skip(tal.length < 2 || kart === undefined, 'örnek veride iki talaşlı tip ya da mamul kartı yok');
  const op = (opNo: number, t: Tip, tanim: string, ayarDk: number | null, birimDk: number | null) => ({
    opNo, sinif: 'diger', operasyonTipiId: t.id, tanim, disIslem: null, disTur: null, standart: null, istasyonId: null, makineIdleri: [], aparat: null, takim: null,
    takimNotu: null, olcumAleti: null, ayarDk, birimDk,
  });
  const c = await page.request.post(`${ADRES}/api/proses/on-rotalar/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { tanim: ad, malzemeNo: kart!.no, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null, teminTipi: 'uretim',
      sertifikalar: [], notlar: null, operasyonlar: [op(10, tal[0]!, 'ORN ön torna', null, null), op(20, tal[1]!, 'ORN freze', 20, null)] },
  });
  expect(c.ok(), await c.text()).toBe(true);
  const { id } = (await c.json()) as { id: number };
  const kaynak = (dk: number, n: number, opNo: number) => [{ malzeme: { id: 900_001, kod: 'ORN-BNZ-1', ad: null }, benzerlik: 0.91, opNo, olcumDk: dk, olcumAdedi: n }];
  const deger = (dk: number, n: number, opNo: number) => ({ dk, olcumAdedi: n, azOlcum: n < 3, kaynaklar: kaynak(dk, n, opNo) });
  await page.route('**/api/proses/sure-onerileri*', (r) => r.fulfill({ json: {
    benzer: 'tamam', adaySayisi: 3,
    satirlar: [
      { sira: 0, operasyonTipiId: tal[0]!.id, ayar: deger(25, 5, 10), birim: deger(4.5, 5, 10), neden: null },
      { sira: 1, operasyonTipiId: tal[1]!.id, ayar: deger(18, 2, 20), birim: deger(3.2, 2, 20), neden: null },
    ],
    tahmin: { altDk: 5.1, ortaDk: 8.4, ustDk: 14.2, kalibre: true, n: 7, hataYuzde: 18 },
  } }));
  return { id, malzemeNo: kart!.no };
}

test('süre öner: boş alan seçili, elle girilen korunur; uygula hücreye yazar, Kaydet önerilen değeri taşır, yeniden açınca kayıtlı süre; taşma yok', async ({ page, ag, ac }, bilgi) => {
  const { id, malzemeNo } = await kurulum(page, `ORN-Sure ${bilgi.project.name} ${randomUUID().slice(0, 6)}`);
  const gercek = await page.request.get(`${ADRES}/api/proses/sure-onerileri?malzemeNo=${String(malzemeNo)}`);
  expect(gercek.ok(), await gercek.text()).toBe(true);
  const yazmalar: { url: string; govde: unknown }[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/proses/')) yazmalar.push({ url: r.url(), govde: r.postDataJSON() as unknown }); });
  await ac(`/proses/on-rota?id=${String(id)}`);
  const bolum = page.getByRole('region', { name: /operasyonlar ve maddeler$/ });
  await expect(bolum.getByRole('table', { name: 'Operasyonlar ve maddeler' })).toBeVisible();
  await bolum.getByRole('button', { name: 'Süre öner' }).click();

  const p = page.getByRole('dialog', { name: /^Süre önerisi · / });
  await expect(p.getByText('Parça toplamı')).toBeVisible();
  await expect(p.getByRole('checkbox', { name: 'OP 10 ayar 25 dk uygula' })).toBeChecked();
  await expect(p.getByRole('checkbox', { name: 'OP 10 birim 4,5 dk uygula' })).toBeChecked();
  await expect(p.getByRole('checkbox', { name: 'OP 20 ayar 18 dk uygula' })).not.toBeChecked();
  await expect(p.getByText('elle girilmiş, korunur')).toBeVisible();
  await expect(p.getByText('Az ölçüm').first()).toBeVisible();
  await expect(p.getByText('Talaştan tahmin 5,1-14,2 dk · kalibre, 7 ölçülmüş parça, hata %18')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'pencere açıkken yatay taşma').toBeLessThanOrEqual(0);
  const pk = await p.boundingBox();
  const vp = page.viewportSize();
  expect((pk?.x ?? 0) + (pk?.width ?? 0), 'pencere ekrana sığar').toBeLessThanOrEqual((vp?.width ?? 0) + 0.5);
  await page.screenshot({ path: bilgi.outputPath('sure-pencere.png') });

  await p.getByRole('button', { name: '3 süreyi uygula' }).click();
  await expect(p).toHaveCount(0);
  await expect(page.getByText('2 operasyonda 3 süre uygulandı; kaydetmeden yazılmaz.')).toBeVisible();
  expect(yazmalar, 'kaydetmeden yazma isteği yok').toEqual([]);
  await expect(bolum.getByRole('button', { name: /^Kaydet \(\d+ değişiklik\)$/ })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('sure-uygulandi.png') });

  await bolum.getByRole('button', { name: /^Kaydet \(\d+ değişiklik\)$/ }).click();
  await expect(bolum.getByRole('button', { name: 'Kaydet', exact: true })).toBeVisible();
  const kayit = yazmalar.find((y) => y.url.endsWith(`/api/proses/on-rotalar/${String(id)}/kaydet`));
  const ops = (kayit?.govde as { operasyonlar: { opNo: number; ayarDk: number | null; birimDk: number | null; onerilenAyarDk: number | null; onerilenBirimDk: number | null }[] }).operasyonlar;
  expect(ops.map((o) => [o.opNo, o.ayarDk, o.birimDk, o.onerilenAyarDk, o.onerilenBirimDk])).toEqual([[10, 25, 4.5, 25, 4.5], [20, 20, 3.2, null, 3.2]]);

  // Yeniden aç: kayıtlı süre şimdiki değer olarak görünür, artık boş olmadığı için seçili gelmez.
  await bolum.getByRole('button', { name: 'Süre öner' }).click();
  await expect(p.getByText('Parça toplamı')).toBeVisible();
  await expect(p.locator('.tc-proses-sure-simdi', { hasText: '4,5 dk' })).toBeVisible();
  await expect(p.getByRole('checkbox', { name: 'OP 10 birim 4,5 dk uygula' })).not.toBeChecked();
  await p.getByRole('button', { name: 'Kapat' }).last().click();
  expect(ag.hatalar).toEqual([]);
});
