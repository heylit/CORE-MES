import { expect, test } from './ortak.ts';

// 4084: OEE tek sayfa. Okuma sahte cevapla denenir (ortak veritabanına bağlı olmasın): makine sıralaması, A x P x Q halkaları,
// iş merkezine göre gruplu ısı haritası tablo; 360, 768 ve 1280'de sayfa yana taşmaz.
const olcu = (o: Record<string, unknown> = {}) => ({
  planliDk: 6300, takvimDk: 10080, calismaDk: 5000, standartDk: 4200, saglam: 900, hurda: 20, red: 0, kararBekleyen: 0, suresizSaglam: 0,
  vardiyaDisi: { calismaDk: 0, standartDk: 0, saglam: 0, hurda: 0, red: 0 },
  kullanilabilirlik: 0.79, veriEksik: false, performans: 0.86, kalite: 0.98, oee: 0.667, teep: 0.417, kisiPayi: 1,
  makineMaliyeti: null, iscilikMaliyeti: null, birimMaliyet: null, ...o,
});
const CEVAP = {
  pencere: { baslangic: '2026-11-24T21:00:00.000Z', bitis: '2026-12-01T09:00:00.000Z' },
  maliyetGorunur: false,
  tesis: olcu({ planliDk: 25200, takvimDk: 40320 }),
  isMerkezleri: [
    { id: 1, kod: 'ORN-IM-TOR', ad: 'Torna', ...olcu({ oee: 0.55 }) },
    { id: 2, kod: 'ORN-IM-FRZ', ad: 'Freze', ...olcu({ oee: 0.82 }) },
  ],
  istasyonlar: [
    { id: 11, kod: 'ORN-T1', ad: 'Torna hattı', isMerkeziId: 1, ...olcu({ oee: 0.55 }) },
    { id: 21, kod: 'ORN-F1', ad: 'Freze hattı', isMerkeziId: 2, ...olcu({ oee: 0.82 }) },
  ],
  makineler: [
    { id: 101, kod: 'ORN-CNC-01', ad: 'Torna 1', istasyonId: 11, isMerkeziId: 1, aktif: true, kaynak: 'terminal', veriBosluguDk: 0, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ oee: 0.48, kullanilabilirlik: 0.57 }) },
    { id: 102, kod: 'ORN-CNC-02', ad: 'Torna 2', istasyonId: 11, isMerkeziId: 1, aktif: true, kaynak: 'terminal', veriBosluguDk: 0, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ oee: 0.62 }) },
    { id: 201, kod: 'ORN-VMC-01', ad: 'Dik işlem 1', istasyonId: 21, isMerkeziId: 2, aktif: true, kaynak: 'terminal', veriBosluguDk: 0, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ oee: 0.88, kullanilabilirlik: 0.92 }) },
    { id: 202, kod: 'ORN-VMC-02', ad: 'Dik işlem 2', istasyonId: 21, isMerkeziId: 2, aktif: true, kaynak: 'terminal', veriBosluguDk: 0, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ oee: 0.76 }) },
  ],
};

for (const genislik of [360, 768, 1280]) {
  test(`OEE tek sayfa ${String(genislik)}: sıralama, halkalar ve gruplu ısı haritası; yana taşmaz`, async ({ page, ac }) => {
    await page.setViewportSize({ width: genislik, height: genislik >= 1280 ? 800 : 900 });
    await page.route('**/api/oee?*', (r) => r.fulfill({ json: CEVAP }));
    await ac('/oee');
    const sira = page.getByRole('figure', { name: 'Makine OEE sıralaması' });
    await expect(sira).toBeVisible();
    await expect(sira.getByRole('listitem').first()).toContainText('ORN-CNC-01');
    await expect(page.getByRole('figure', { name: 'Tesis A × P × Q' }).getByRole('img', { name: /^Kullanılabilirlik/ })).toBeVisible();
    // İkinci menüde ayrı Makineler bölümü yok.
    await expect(page.getByRole('link', { name: 'Makineler', exact: true })).toHaveCount(0);
    // Tablo iş merkezine göre gruplu, oran hücreleri tonlu (telefonda kayıt kartı).
    await expect(page.locator('.tc-oee-grup').filter({ hasText: 'ORN-IM-TOR Torna' }).first()).toBeVisible();
    await expect(page.locator('.tc-oee-isi[data-ton="zayif"]').first()).toBeVisible();
    if (genislik === 360) {
      // Telefon kartında OEE hücresi görünür ve etiketlidir (etiket kart kipinde data-baslik'tan CSS ile yazılır).
      const hucre = page.locator('.tc-oee-liste td[data-sutun="oee"]:not([data-kart-gizli])').first();
      await expect(hucre).toBeVisible();
      await expect(hucre).toHaveAttribute('data-baslik', 'OEE');
      expect(await hucre.evaluate((td) => getComputedStyle(td, '::before').content), 'OEE etiketi çizilir').toBe('"OEE"');
    } else {
      // Gruplanan iş merkezi sütunu çizilmez; ısı haritası hücreleri yana kaydırmadan görünür (768'de en az OEE, 1280'de Kalite'ye kadar).
      const tablo = page.getByRole('table', { name: 'Makineler' });
      const kap = await tablo.evaluate((t) => (t.closest('.tc-tablo-kap') ?? t.parentElement ?? t).getBoundingClientRect().right);
      const son = genislik >= 1280 ? 'Kalite' : 'OEE';
      const th = tablo.locator('thead th').filter({ hasText: son }).first();
      const kutu = await th.boundingBox();
      expect(kutu === null ? Infinity : kutu.x + kutu.width, `${son} sütunu kaydırmadan görünür`).toBeLessThanOrEqual(kap + 1);
      await expect(tablo.locator('thead th').filter({ hasText: 'İş merkezi' })).toHaveCount(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  });
}
