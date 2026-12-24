import { mkdirSync } from 'node:fs';
import { ORNEK_GECIS } from '../istemci/src/moduller/tezgah-baglantisi/fikstur-deneme.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4400 (kart a): OEE ekranında çalışma süresinin kaynağı (Terminal / Tezgâh / Karma) ve veri boşluğu; Tezgâh deneme Geçiş sekmesinde
// "OEE'yi tezgâhtan al" ve "Terminale dön". Uçlar sahte cevapla (ORN- fikstür); yazma ucu route'la yakalanır, veritabanına gitmez.
// Görüntü klasörü TMIV2_EKRAN_GORUNTU ile verilirse çekimler oraya yazılır.
const GORUNTU = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
test.use({ hesap: 'ornek.yonetici' });

const olcu = (o: Record<string, unknown> = {}) => ({
  planliDk: 6300, takvimDk: 10080, calismaDk: 5000, standartDk: 4200, saglam: 900, hurda: 20, red: 0, kararBekleyen: 0, suresizSaglam: 0,
  vardiyaDisi: { calismaDk: 0, standartDk: 0, saglam: 0, hurda: 0, red: 0 },
  kullanilabilirlik: 0.79, veriEksik: false, performans: 0.86, kalite: 0.98, oee: 0.667, teep: 0.417, kisiPayi: 1,
  makineMaliyeti: null, iscilikMaliyeti: null, birimMaliyet: null, ...o,
});
const OEE = {
  pencere: { baslangic: '2026-11-24T21:00:00.000Z', bitis: '2026-12-01T09:00:00.000Z' },
  maliyetGorunur: false,
  tesis: olcu({ planliDk: 25200, takvimDk: 40320 }),
  isMerkezleri: [{ id: 1, kod: 'ORN-IM-TOR', ad: 'Torna', ...olcu({ oee: 0.55 }) }],
  istasyonlar: [{ id: 11, kod: 'ORN-T1', ad: 'Torna hattı', isMerkeziId: 1, ...olcu({ oee: 0.55 }) }],
  makineler: [
    { id: 101, kod: 'ORN-CNC-01', ad: 'Torna 1', istasyonId: 11, isMerkeziId: 1, aktif: true, kaynak: 'tezgah', veriBosluguDk: 0, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ oee: 0.48, kullanilabilirlik: 0.57 }) },
    { id: 102, kod: 'ORN-CNC-02', ad: 'Torna 2 uzun adlı yatay işleme', istasyonId: 11, isMerkeziId: 1, aktif: true, kaynak: 'karma', veriBosluguDk: 95, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ oee: 0.62 }) },
    { id: 103, kod: 'ORN-CNC-03', ad: 'Torna 3', istasyonId: 11, isMerkeziId: 1, aktif: true, kaynak: 'terminal', veriBosluguDk: 0, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ oee: 0.71 }) },
  ],
};

for (const buyuk of [false, true]) {
  test(`OEE kaynak rozeti${buyuk ? ' (yazı %130)' : ''}: Terminal / Tezgâh / Karma ve veri boşluğu adın altında; tablo ve sayfa taşmaz`, async ({ page, ag, ac }, bilgi) => {
    test.skip(buyuk && bilgi.project.name !== 'g360', 'yazı %130 yalnız 360');
    if (buyuk) await yazi130(page);
    await page.route('**/api/oee?*', (r) => r.fulfill({ json: OEE }));
    await ac('/oee');
    const liste = page.locator('.tc-oee-liste');
    for (const metin of ['Tezgâh', 'Karma', 'Terminal']) await expect(liste.getByText(metin, { exact: true }).first()).toBeVisible();
    const bosluk = liste.getByText('Veri boşluğu 1,6 sa');
    await bosluk.scrollIntoViewIfNeeded();
    await expect(bosluk).toBeVisible();
    if (bilgi.project.name !== 'g360') {
      // Rozet ölçü sütunlarını kaydırmaz: 1280'de Kalite, 768'de OEE başlığı kaydırmadan görünür (oee-tek-sayfa ile aynı ölçü).
      const tablo = page.getByRole('table', { name: 'Makineler' });
      const kap = await tablo.evaluate((t) => (t.closest('.tc-tablo-kap') ?? t.parentElement ?? t).getBoundingClientRect().right);
      const son = bilgi.project.name === 'g1280' ? 'Kalite' : 'OEE';
      const kutu = await tablo.locator('thead th').filter({ hasText: son }).first().boundingBox();
      expect(kutu === null ? Infinity : kutu.x + kutu.width, `${son} sütunu kaydırmadan görünür`).toBeLessThanOrEqual(kap + 1);
    }
    expect((await tasmaOlc(page)).belge, 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    if (GORUNTU) {
      mkdirSync(GORUNTU, { recursive: true });
      await page.locator('.tc-oee-liste').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${GORUNTU}/oee-kaynak-${buyuk ? '130-' : ''}${bilgi.project.name}.png` });
    }
    expect(ag.hatalar).toEqual([]);
  });
}

for (const buyuk of [false, true]) {
  test(`Geçiş: hazır makinede "OEE'yi tezgâhtan al" onayla açılır, açık geçişte "Terminale dön"; taşmaz${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ag, ac }, bilgi) => {
    test.skip(buyuk && bilgi.project.name !== 'g360', 'yazı %130 yalnız 360');
    if (buyuk) await yazi130(page);
    let acik = false;
    const cagrilar: string[] = [];
    const cevap = () => {
      const v = ORNEK_GECIS();
      v.makineler[0] = { ...v.makineler[0]!, hazir: true, olcutler: v.makineler[0]!.olcutler.map((o) => ({ ...o, tamam: true, neden: null })),
        oeeGecisi: acik ? { baslangic: '2026-12-12T06:30:00+03:00', acan: 'ORN Yönetici' } : null };
      return v;
    };
    await page.route('**/api/tezgah-baglantisi/deneme/gecis?*', (r) => r.fulfill({ json: cevap() }));
    await page.route('**/api/tezgah-baglantisi/deneme/gecis/*/oee-*', (r) => {
      const yol = new URL(r.request().url()).pathname;
      cagrilar.push(`${r.request().method()} ${yol.replace(/^.*\/deneme\//, '')}`);
      acik = yol.endsWith('/oee-ac');
      return r.fulfill({ json: cevap() });
    });
    await ac('/tezgah-baglantisi/gecis');
    const kart = page.getByRole('region', { name: /ORN-T01/ });
    const al = kart.getByRole('button', { name: "OEE'yi tezgâhtan al" });
    await al.scrollIntoViewIfNeeded();
    await expect(al).toBeVisible();
    await expect(page.getByRole('region', { name: /ORNM002/ }).getByRole('button', { name: /tezgâhtan al/ })).toHaveCount(0);
    const cek = async (ad: string) => {
      if (!GORUNTU) return;
      mkdirSync(GORUNTU, { recursive: true });
      await page.screenshot({ path: `${GORUNTU}/gecis-${ad}-${buyuk ? '130-' : ''}${bilgi.project.name}.png` });
    };
    expect((await tasmaOlc(page)).belge, 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    await cek('dugme');
    await al.click();
    const pencere = page.getByRole('dialog', { name: /OEE tezgâhtan alınsın mı/ });
    await expect(pencere).toBeVisible();
    await cek('onay');
    await pencere.getByRole('button', { name: 'Tezgâhtan al' }).click();
    await expect(kart.getByText('OEE tezgâhtan')).toBeVisible();
    await expect(kart.getByText(/ORN Yönetici/)).toBeVisible();
    const don = kart.getByRole('button', { name: 'Terminale dön' });
    await don.scrollIntoViewIfNeeded();
    expect(await kart.evaluate((e) => e.scrollWidth - e.clientWidth), 'kart taşmaz').toBeLessThanOrEqual(0);
    expect((await tasmaOlc(page)).belge, 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    await cek('acik');
    await don.click();
    await page.getByRole('dialog', { name: /OEE terminale dönsün mü/ }).getByRole('button', { name: 'Terminale dön' }).click();
    await expect(al).toBeVisible();
    expect(cagrilar).toEqual(['POST gecis/ORN-T01/oee-ac', 'POST gecis/ORN-T01/oee-kapat']);
    expect(ag.hatalar).toEqual([]);
  });
}
