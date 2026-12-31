import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: görev penceresi ortak özetli formda. Her test kendi projesini açar, gerçek sunucuya yazar.
test.use({ hesap: 'ornek.yonetici' });

async function yaz<T>(istek: APIRequestContext, yol: string, govde: unknown): Promise<T> {
  const c = await istek.post(`${ADRES}/api${yol}`, { headers: { origin: ADRES, 'istek-kimligi': randomUUID() }, data: govde });
  expect(c.status(), `${yol}: ${await c.text()}`).toBe(200);
  return await c.json() as T;
}

test('görev formu: eksikler alanında yazar, iki basış tek görev açar, sunucunun reddi kendi kutusundadır', async ({ page, ac }) => {
  if (page.viewportSize()!.width === 360) await yazi130(page);
  const proje = await yaz<{ id: number }>(page.request, '/projeler', { ad: 'ORN görev formu projesi', kategori: 'ARG', genel: false, baslangic: '2027-01-04', bitis: '2027-03-01', sablonId: null });
  const ilkAd = `ORN ilk ${randomUUID().slice(0, 6)}`, ad = `ORN görev ${randomUUID().slice(0, 6)}`;
  const ilk = (await yaz<{ gorevler: { id: number; ad: string }[] }>(page.request, `/projeler/${String(proje.id)}/gorevler`, { ad: ilkAd, planBaslangic: '2027-01-04', planBitis: '2027-01-08' })).gorevler.find((g) => g.ad === ilkAd)!.id;
  const istek: Record<string, unknown>[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith(`/projeler/${String(proje.id)}/gorevler`)) istek.push(r.postDataJSON() as Record<string, unknown>); });
  await ac(`/proje-gorevlerim?proje=${String(proje.id)}`);
  await page.getByRole('button', { name: /Görev ekle/ }).click();
  const p = page.getByRole('dialog', { name: 'Yeni görev' }), kaydet = p.locator('button[type=submit]');
  await kaydet.click();
  await expect(p.getByText('Görev adı zorunlu.')).toBeVisible();
  await expect(p.getByLabel(/^Görev adı/)).toBeFocused();
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  await p.getByLabel(/^Görev adı/).fill(ad);
  await p.getByLabel(/^Plan başlangıç/).fill('2027-01-11');
  await p.getByRole('button', { name: '15 Ocak 2027' }).click();
  await expect(p.getByLabel(/^Plan bitiş/)).toHaveValue('2027-01-15');
  await p.getByText('Diğer', { exact: true }).click();
  await p.getByLabel(/^Önceki görev/).selectOption({ label: ilkAd });
  await p.getByLabel(/^Bitirmek için kanıt/).check();
  expect(await kutusundanTasanlar(page, '[role="dialog"] .tc-ozf-alanlar > *, [role="dialog"] button'), 'kutusundan taşan').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await kaydet.dblclick();
  await expect(p).toHaveCount(0);
  expect(istek).toHaveLength(1);
  expect(istek[0]).toMatchObject({ ad, oncekiGorevId: ilk, planBaslangic: '2027-01-11', planBitis: '2027-01-15', kanitZorunlu: true });

  // İlk görev ikincinin ardına alınırsa zincir kapanır: ret kapalı bölmedeki kutuda yazar.
  await ac(`/proje-gorevlerim/${String(ilk)}`);
  await page.getByRole('region', { name: 'Görev bilgisi' }).getByRole('button', { name: 'Düzenle' }).click();
  const d = page.getByRole('dialog', { name: `Görev: ${ilkAd}` });
  await d.getByText('Diğer', { exact: true }).click();
  await d.getByLabel(/^Önceki görev/).selectOption({ label: ad });
  await d.getByText('Diğer', { exact: true }).click();
  await expect(d.getByLabel(/^Önceki görev/)).toBeHidden();
  await d.locator('button[type=submit]').click();
  await expect(d.getByText(/zinciri kendine dönüyor/)).toBeVisible();
  await expect(d.getByLabel(/^Önceki görev/)).toBeFocused();
  // Kanıtsız bitirme "Durum"da durur, yazılanlar kalır.
  await d.getByLabel(/^Önceki görev/).selectOption('');
  await d.getByLabel(/^Bitirmek için kanıt/).check();
  await d.getByLabel(/^Durum/).selectOption('bitti');
  await d.getByLabel(/^Gerçek başlangıç/).fill('2026-12-01');
  await d.getByLabel(/^Gerçek bitiş/).fill('2026-12-02');
  await d.locator('button[type=submit]').click();
  await expect(d.getByLabel(/^Durum/)).toHaveAttribute('aria-invalid', 'true');
  await expect(d.getByLabel(/^Gerçek bitiş/)).toHaveValue('2026-12-02');
  await d.getByRole('button', { name: 'Vazgeç' }).click();
  await page.getByRole('button', { name: 'Kaydetmeden çık' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
