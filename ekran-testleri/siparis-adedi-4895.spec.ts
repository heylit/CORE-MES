import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test } from './ortak.ts';

// 4895: onaylı siparişte adet değişikliği gerçek sunucuyla; etki sorulur, "Vazgeç" yazmaz, onay yeni sürümü ve emri birlikte yazar.
test.use({ hesap: 'ornek.yonetici' });
// saat-serbest: sipariş tarihi sunucunun bugününe bağlı aralıkta olmalı.
const gun = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function onayliSiparis(page: Page): Promise<{ id: number; no: string }> {
  const yaz = async (yol: string, data: Record<string, unknown>) => {
    const c = await page.request.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
    expect(c.status(), await c.text()).toBe(200);
    return await c.json() as { id: number; no: string; surum: number };
  };
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar[0];
  test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
  const s = await yaz('/siparisler/ekle', {
    firmaId: firma?.id, musteriSiparisNo: null, siparisTarihi: gun(0), termin: gun(30), kdvOrani: '20', odemeKosulu: null, aciklama: null,
    satirlar: [{ malzemeNo: kart?.no, miktar: '40', birimFiyat: '10', termin: null, aciklama: null }],
  });
  return yaz(`/siparisler/${String(s.id)}/onayla`, { surum: s.surum });
}

test('4895: adet artışı önce etkisini gösterir; Vazgeç yazmaz, onay sürümü yazar ve emri büyütür; taşma yok', async ({ page, ac }) => {
  const s = await onayliSiparis(page);
  await ac(`/siparisler/${String(s.id)}/yeni-surum`);
  await page.getByLabel(/^Kalem 1 miktar/).fill('55');
  await page.getByLabel(/^Neden değişti/).fill('ORN müşteri artırdı');
  const kaydet = page.getByRole('button', { name: 'Yeni sürümü kaydet' });
  await kaydet.click();
  const pencere = page.getByRole('dialog', { name: 'Sipariş adedi değişiyor' });
  const kalem = pencere.getByRole('listitem', { name: 'Kalem 1' });
  await expect(kalem).toContainText('40 yerine 55');
  await expect(kalem).toContainText('40 yerine 55 adet olur.');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, '.tc-sp-etki, .tc-sp-etki-kalem')).toEqual([]);
  await pencere.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(pencere).toBeHidden();
  await expect(page.getByLabel(/^Kalem 1 miktar/)).toHaveValue('55');
  await kaydet.click();
  await pencere.getByRole('button', { name: 'Onayla ve kaydet' }).click();
  await expect(page).toHaveURL(new RegExp(`/siparisler/${String(s.id)}$`));
  await page.getByRole('tab', { name: /Sürümler/ }).click();
  const rev = page.getByRole('listitem', { name: 'Rev 1', exact: true });
  await expect(rev).toContainText('Kalem 1 miktar: 40 → 55');
  await expect(page.getByRole('listitem', { name: 'Rev 2', exact: true })).toHaveCount(0);
  const emirler = await (await page.request.get(`${ADRES}/api/akis/siparisler/${String(s.id)}`)).json() as { kalemler: { emirler: Pick<AdimliEmirCevabi['emir'], 'id'>[] }[] };
  expect(emirler.kalemler[0]?.emirler).toHaveLength(1);
});
