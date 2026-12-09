import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4324: teslim performansı (OTD, In-Full, OTIF) ekranları üç genişlikte. Örnek veride teslim takvimi ve sevk yoktur; yalnız iki okuma ucu
// (GET) sabit cevapla beslenir. Dönem adreste sabit aralıktır (saat okunmaz). Veriler ORN-.
const cevap = (govde: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(govde) });
const oran = (evet: number, payda: number) => ({ evet, payda, oran: payda === 0 ? null : evet / payda });
const satir = (i: number, belgeId: number | string, otif: 'evet' | 'hayir' | 'beklemede') => ({
  anahtar: `s${String(i)}`, belgeId, belgeNo: `ORN-TP-${String(i)}`, kalemSira: 1, takvimSira: i === 1 ? 2 : null,
  firma: { id: 1, ad: 'ORN-Firma uzun adlı örnek' }, malzeme: { no: null, kod: 'ORN-KOD-0001', ad: null }, miktar: '1250', termin: '2026-11-05',
  fiiliGun: otif === 'beklemede' ? null : '2026-11-07', teslimEdilen: otif === 'beklemede' ? '0' : '1250', sapmaGun: otif === 'beklemede' ? null : 2,
  otd: otif === 'evet' ? 'evet' : otif, inFull: otif === 'beklemede' ? 'beklemede' : 'evet', otif, kokNeden: null,
});
const govde = (belge: (i: number) => number | string) => ({
  rapor: '2026-12-10',
  satirlar: [satir(1, belge(1), 'hayir'), satir(2, belge(2), 'evet'), satir(3, belge(3), 'beklemede')],
  ozet: { otd: oran(1, 2), inFull: oran(2, 2), otif: oran(1, 2), degerlendirilen: 2, beklemede: 1 },
  pareto: { nedenler: [], secilmedi: 0 },
});
const ARALIK = 'donem=aralik&baslangic=2026-11-01&bitis=2026-11-30';

async function besle(page: Page): Promise<string[]> {
  const istekler: string[] = [];
  await page.route('**/api/siparisler/teslim-performansi**', async (r) => { istekler.push(new URL(r.request().url()).search); await r.fulfill(cevap(govde((i) => 900 + i))); });
  await page.route('**/api/satin-alma/teslim-performansi**', async (r) => {
    istekler.push(new URL(r.request().url()).search);
    await r.fulfill(cevap(govde((i) => `00000000-0000-4000-8000-00000000000${String(i)}`)));
  });
  return istekler;
}

async function denetle(page: Page): Promise<void> {
  const ozet = page.getByRole('group', { name: 'Teslim performansı özeti' });
  await expect(ozet).toBeVisible({ timeout: 15_000 });
  await expect(ozet.getByText('%50')).toHaveCount(2);
  await expect(page.getByText('OTIF: Hayır').first()).toBeVisible();
  await expect(page.getByText('Termin 05.11.2026').first()).toBeVisible();
  await expect(page.getByText('Son sevk 07.11.2026').first()).toBeVisible();
  await page.getByText('OTIF: Beklemede').first().scrollIntoViewIfNeeded();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
}

test.describe('4324 teslim performansı', () => {
  test('Siparişler > Teslim performansı: özet ve satırlar, ikinci menü maddesi, taşma yok', async ({ page, ac }) => {
    const istekler = await besle(page);
    await ac(`/siparisler/teslim-performansi?${ARALIK}`);
    await denetle(page);
    expect(istekler).toContain('?baslangic=2026-11-01&bitis=2026-11-30');
    await expect(page.getByRole('heading', { name: 'Teslim performansı' })).toBeVisible();
  });

  test('Satın Alma > Siparişler > Teslim performansı sekmesi: aynı parça, Tedarikçi sütunu, taşma yok', async ({ page, ac }) => {
    const istekler = await besle(page);
    await ac(`/satin-alma/siparisler?bolum=performans&${ARALIK}`);
    await denetle(page);
    expect(istekler).toContain('?baslangic=2026-11-01&bitis=2026-11-30');
    await expect(page.getByRole('tab', { name: /Teslim performansı/ })).toHaveAttribute('aria-selected', 'true');
  });
});
