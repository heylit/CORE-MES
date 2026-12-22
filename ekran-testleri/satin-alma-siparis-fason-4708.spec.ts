import { acilisCevabi, siparisTakibiCevabi, type SiparisFasonu } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 4708: siparişin sebebi, listede Giden ve Dönen, sipariş içinde "Fason gidiş ve dönüş" sekmesi. Veriler sentetiktir (ORN-), sözleşmeye karşı doğrulanır.
test.use({ hesap: 'ornek.satinalma' });
const TALEP = '00000000-0000-4000-8000-000000441805';
const TEKLIF = '00000000-0000-4000-8000-000044190501';
const acilis = () => acilisCevabi.parse({
  kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: TALEPLER.map((t) => ({ ...t, sebep: t['id'] === TALEP ? 'fason' : 'elle' })), tedarikciler: TEDARIKCILER, firmaKartlari: [],
  katalog: [], ayarlar: AYARLAR, siparisFasonlari: [{ talepId: TALEP, teklifId: TEKLIF, giden: 45, donen: 30, firmada: 14, ortak: false }],
});
const sefer = { isEmriId: 77, giden: null, donen: null, hurda: null, depoda: 0, belgeNo: null, kisiAdi: 'ORN Depo Görevlisi', gerekce: null };
const FASON: SiparisFasonu = {
  adimlar: [{ isEmriId: 77, emirNo: 'ORN-UE-0101', opNo: 30, ad: 'ORN Kaplama', acik: true, siparisSayisi: 1, teslimYeri: null, kaynaktaMuayene: false }],
  siparisAdedi: 60, giden: 45, donen: 30, hurda: 1, depoda: 0, firmada: 14, donmeyen: 0,
  hareketler: [
    { ...sefer, anahtar: 'hareket:1', tarih: '2026-12-08', yon: 'gidis', giden: 25, firmadaKalan: 25, belgeNo: 'ORN-SVK-0001' },
    { ...sefer, anahtar: 'hareket:2', tarih: '2026-12-12', yon: 'donus', donen: 20, hurda: 1, firmadaKalan: 4, belgeNo: 'ORN-MK-0011' },
    { ...sefer, anahtar: 'hareket:3', tarih: '2026-12-15', yon: 'gidis', giden: 20, firmadaKalan: 24 },
    { ...sefer, anahtar: 'hareket:4', tarih: '2026-12-19', yon: 'donus', donen: 10, firmadaKalan: 14, belgeNo: 'ORN-MK-0014' },
  ],
};
const takip = () => siparisTakibiCevabi.parse({ siparisler: [{
  teklifId: TEKLIF, satirIdleri: [], paraBirimi: 'TRY', kdvOrani: '20', kdvElle: false, kdvSecenekleri: ['0', '10', '20'], faturalar: [], odemePlani: [], fason: FASON,
}] });

test.describe('4708 siparişte fason gidiş ve dönüş', () => {
  test('listede sebep, Giden, Dönen ve Fasonda süzgeci; siparişin sekmesinde her sefer görünür; taşma yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await page.route('**/api/satin-alma-talepleri/*/siparis-takibi', (r) => r.fulfill({ json: takip() }));
    await ac('/satin-alma/siparisler');
    const satir = page.locator('tbody tr', { hasText: 'SP-ORN-0105' }).first();
    await expect(satir.locator('td[data-baslik="Sipariş sebebi"]')).toHaveText('Fason adım', { timeout: 15_000 });
    await expect(satir.locator('td[data-baslik="Giden"]')).toHaveText('45');
    await expect(satir.locator('td[data-baslik="Dönen"]')).toHaveText('30');
    await expect(satir.locator('td[data-baslik="Dönen"]')).toBeVisible();
    await page.getByRole('group', { name: 'Durum' }).getByRole('button', { name: /^Fasonda/ }).click();
    await expect(page.locator('tbody tr[data-satir]')).toHaveCount(1);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

    await satir.click();
    await expect(page.locator('[data-sp-sayfa]')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Fason adım · ORN-UE-0101 · OP 30 ORN Kaplama')).toBeVisible();
    const sekme = page.getByRole('tab', { name: /^Fason gidiş ve dönüş/ });
    await sekme.click();
    await expect(sekme).toHaveAttribute('aria-selected', 'true');
    const seferler = page.locator('[data-sa-fason-sefer] tr[data-sefer]');
    await expect(seferler).toHaveCount(4);
    await expect(seferler.locator('td[data-l="Firmada kalan"]')).toHaveText(['25', '4', '24', '14']);
    for (const s of await seferler.all()) {
      await s.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
      await expect(s.locator('td[data-l="Firmada kalan"]')).toBeInViewport();
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
