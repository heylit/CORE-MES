import { acilisCevabi, disOperasyonlarCevabi, fasonSureleriCevabi, siparisTakibiCevabi, type DisOperasyon, type SiparisFasonu } from '#paylasilan/sozlesme/satin-alma.ts';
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
  adimlar: [{ isEmriId: 77, emirNo: 'ORN-UE-0101', opNo: 30, ad: 'ORN Kaplama', acik: true, siparisSayisi: 1, teslimYeri: 'ORN İkinci Firma', kaynaktaMuayene: true }],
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
    await expect(page.getByText('Teslim yeri: ORN İkinci Firma. Kaynağında muayene var')).toBeVisible();
    const seferler = page.locator('[data-sa-fason-sefer] tr[data-sefer]');
    await expect(seferler).toHaveCount(4);
    await expect(seferler.locator('td[data-l="Firmada kalan"]')).toHaveText(['25', '4', '24', '14']);
    for (const s of await seferler.all()) {
      await s.evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
      await expect(s.locator('td[data-l="Firmada kalan"]')).toBeInViewport();
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  // Kullanıcı kararı 23.12: sayfa salt okunur takip tablosudur.
  test('Dış operasyonlar yalnız takip eder: satırda düğme yok, satır siparişi açar; grafikler uzun adla da telefonda yana kaymaz', async ({ page, ac }) => {
    const satir = (isEmriId: number, ek: Partial<DisOperasyon>): DisOperasyon => ({
      isEmriId, uretimEmriId: 10 + isEmriId, emirNo: `ORN-UE-00${String(isEmriId)}`, urun: 'ORN Deneme flanş', opNo: 30, adim: 'Kaplama', firmaId: 3, firmaAdi: 'ORN Kaplama',
      teslimYeri: 'TMI', kaynaktaMuayene: false, planlananGidis: '2026-11-26', gerceklesenGidis: null, termin: '2026-11-30', ilkDonus: null, sonDonus: null, gonderilen: null, donen: null,
      hurda: null, gecikmeGun: 0, gecikmeSonDonus: 0, gecikmeAgirlikli: 0, siparisSatirId: null, fasonKonumId: null, siparis: null, sirada: true, dieId: null, dieNo: null, durum: null, ...ek,
    });
    await page.route('**/api/satin-alma-dis-operasyonlar', (r) => r.fulfill({ json: disOperasyonlarCevabi.parse({
      hazir: true, partiOperasyonlari: [], operasyonlar: [satir(1, { gonderilen: 40, donen: 28, hurda: 2, gerceklesenGidis: '2026-11-25T08:00:00Z', siparis: { id: 105, no: 'SP-ORN-0105' } }), satir(2, {})],
    }) }));
    const ad = { malzemeAdi: 'ORN Isıl işlemli uzun adlı kademeli mil 40', operasyonAdi: 'ORN Isıl işlem ve taşlama', firmaAdi: 'ORN Isıl İşlem Sanayi Uzun Unvanlı Firma' };
    await page.route('**/api/satin-alma-fason-sureleri*', (r) => r.fulfill({ json: fasonSureleriCevabi.parse({
      sureler: [{ ...ad, malzemeNo: 1, operasyonTipiId: 2, firmaId: 3, adet: 45, ornekSayisi: 3, ortalamaSureGun: 8 }],
      terminUyumu: [{ firmaId: 3, firmaAdi: ad.firmaAdi, ornekSayisi: 3, gecKalanSayisi: 1, ortalamaFarkGun: 2.5 }],
    }) }));
    // Bağlantı siparişi kimliğiyle açar; örnek veride kimlik yok.
    const a = acilis();
    for (const t of a.talepler) for (const s of t.karar?.siparisler ?? []) if (s.no === 'SP-ORN-0105') Object.assign(s, { id: 105 });
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: a }));
    await page.route('**/api/satin-alma-talepleri/*/siparis-takibi', (r) => r.fulfill({ json: takip() }));
    await ac('/satin-alma/dis-operasyonlar');
    const satirlar = page.getByRole('table', { name: 'Dış operasyonlar' }).locator('tbody tr');
    await expect(satirlar).toHaveCount(2, { timeout: 15_000 });
    await expect(satirlar.getByRole('button')).toHaveCount(0);
    await expect(satirlar.first()).toContainText('Dışarıda');
    await expect(page.locator('.tc-grafik-karti', { hasText: 'Gerçekleşen fason süresi' }).getByText('8 gün').first()).toBeVisible();
    expect(await page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollWidth - m.clientWidth)).toBeLessThanOrEqual(0);
    await satirlar.first().getByRole('link', { name: 'SP-ORN-0105' }).click();
    await expect(page.getByRole('tab', { name: /Fason gidiş ve dönüş/ })).toBeVisible({ timeout: 15_000 });
  });
});
