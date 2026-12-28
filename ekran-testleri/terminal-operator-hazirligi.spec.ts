import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4272-1 (karar 07.12 madde 1, 2): "Sıradaki işe hazırlan" listesi sunucudan (kurulum tohumu, genel liste) okunur, işaret sunucuya
// gider ve sayaç x/y olur; Proses ön hazırlık talimatı ayrı bölümde, sayaca girmez. Paketler tarayıcıda uydurulur (ORN- sentetik);
// uydurma paket sunucuda olmadığı için işaret yazma isteği tarayıcıda cevaplanır, gövdesi denetlenir.
const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const paket = {
  id: 'ekran-4272', no: 'UE-ORN-4272', opType: 'cnc', st: {}, partNo: 'ORN-PRC-2', part: 'ORN flanş', rev: 'A', op: 'Op 30 · Freze (CNC)',
  machine: 'ORN-TORNA-1', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [],
  primary: null, plan: [], steps: [], seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};
const sonraki = { ...paket, id: 'ekran-4272-40', no: 'UE-ORN-4272-40', op: 'Op 40 · Freze (CNC)', tmi: { emirId: 9904, isEmriId: 99400, opNo: 40 }, seq: 2 };
const talimat = { id: 1, sira: 1, ad: 'ORN aparatı hazırla', aciklama: 'ORN aparat rafı 3', asama: 'on_hazirlik', zorunlu: true, kontrol: null, tamam: false,
  tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null };

async function kur(page: Page, kimlik: string): Promise<Array<Record<string, unknown>>> {
  const govdeler: Array<Record<string, unknown>> = [];
  const hal = new Map<number, Record<string, unknown>>();
  const p = { ...paket, id: kimlik };
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [p, { ...sonraki, id: `${kimlik}-40` }].map((x) => ({ kimlik: x.id, surum: 1, govde: x })) } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/arkon/operator-hazirligi/99400/isaretle', (r) => {
    const g = r.request().postDataJSON() as Record<string, unknown>;
    govdeler.push(g);
    // Sunucu gibi işin bütün işaretlerini döner.
    hal.set(Number(g.maddeId), { maddeId: g.maddeId, isaretli: g.isaretli, sonOlay: govdeler.length, kisi: 'ORN Operatör', zaman: '2026-12-07T08:05:00Z' });
    return r.fulfill({ json: { isEmriId: 99400, isaretler: [...hal.values()] } });
  });
  // İş emri göndermeyen istek emrin sıradaki operasyonunun talimatını alır; pencere kendi işininkini istemelidir (5428).
  await page.route('**/api/uretim-emirleri/9904*', (r) => r.fulfill({ json: { adimlar: new URL(r.request().url()).searchParams.get('isEmriId') === '99400' ? [talimat] : [] } }));
  await page.route('**/api/adimli-emirler/9904/**', (r) => r.fulfill({ status: 404, json: { hata: 'BULUNAMADI', mesaj: 'yok' } }));
  return govdeler;
}

test.describe('4272-1 sıradaki işe hazırlan', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('liste sunucudan, işaret sunucuya gider, sayaç x/y; ön hazırlık talimatı ayrı; pencere taşmaz', async ({ page, ac }, bilgi) => {
    const govdeler = await kur(page, `ekran-4272-${bilgi.project.name}-${String(bilgi.retry)}-${String(process.pid)}`);
    await ac('/uretim-terminali');
    // Genişte eylem düğmeleri sayacın altında, darda alt çubukta: ikisinde de tek "İşi Başlat" vardır.
    await page.getByRole('button', { name: /İşi Başlat/ }).click();
    await expect(page.getByRole('button', { name: /Durdur/ }).first()).toBeVisible();
    // Sıradaki işin hazırlığı Sıradaki sekmesindedir; iş ekranını doldurmaz.
    const hazirlan = page.getByRole('button', { name: 'Sıradaki işe hazırlan' });
    if (!await hazirlan.isVisible()) await page.getByRole('button', { name: /^Sıradaki/ }).first().click();
    await hazirlan.click();
    const p = page.getByRole('dialog', { name: 'UE-ORN-4272-40 · Sıradaki işe hazırlan' });
    await expect(p.getByText('Hazırlık 0/4')).toBeVisible({ timeout: 15_000 });
    const kutular = p.getByRole('checkbox');
    await expect(kutular).toHaveCount(4);
    await expect(kutular.first()).toContainText('Malzeme makine yanında');
    await kutular.first().click();
    await expect(p.getByText('Hazırlık 1/4')).toBeVisible();
    await expect(kutular.first()).toHaveAttribute('aria-checked', 'true');
    await expect(kutular.first()).toContainText('ORN Operatör');
    expect(govdeler).toHaveLength(1);
    expect(govdeler[0]).toMatchObject({ isaretli: true, beklenen: null });
    expect(typeof govdeler[0]?.maddeId).toBe('number');
    await expect(p.getByText('Ön hazırlık talimatları (Proses) · sayaca girmez')).toBeVisible();
    await p.getByRole('button', { name: /ORN aparatı hazırla/ }).click();
    await expect(p.getByText('ORN aparat rafı 3')).toBeVisible();
    expect(await tasma(page)).toBeLessThanOrEqual(0);
  });
});
