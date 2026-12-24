import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4623 B3: Terminal + SmartES istasyonunda işin SmartES çalışması yüzen bildirimde yazar (4696). SmartES başlattıysa
// Başlat kapalıdır; kişi eşlemesi bekleyen işte açıktır ve ileti önce "Kişi eşlemesi bekliyor"u söyler (dar kartta kesilmesin).
// Paketler tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const paket = (id: number, no: string, op: string, seq: number, tmi: Record<string, unknown>) => ({
  id: `ekran-smartes-${String(id)}`, no, opType: 'cnc', st: {}, partNo: 'ORN-PRC-2', part: 'ORN flanş', rev: 'A', op, machine: 'ORN-TORNA-1', mc: 'ORN-CNC-02',
  target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], tmi, seq,
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
});
const calisma = (ek: Record<string, unknown>) => ({ an: '2026-12-19T07:42:00.000Z', makineKodu: 'ORN-CNC-02', kullanici: 'ORN-OP1', kisiBekliyor: false, eski: false, basladi: true, ...ek });
const adim = (isEmriId: number, opNo: number, ad: string, statu: string) => ({ isEmriId, opNo, ad, statu, elle: false, yuzde: 0, nedenler: [], tedarik: [] });

async function kur(page: Page, tmi: Record<string, unknown>): Promise<void> {
  const p = paket(1, 'UE-ORN-SMC', 'Op 30 · Freze (CNC)', 1, { emirId: 9921, isEmriId: 99321, opNo: 30, ...tmi });
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: p.id, surum: 1, govde: p }] } }));
  await page.route('**/api/adimli-emirler/9921/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9921, adimlar: [adim(99321, 30, 'Freze (CNC)', 'baslayabilir')] } }));
  await page.route('**/api/adimli-emirler/9921/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route('**/api/uretim-emirleri/9921', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/uretim-emirleri/9921/is-emirleri/*/sartnameler', (r) => r.fulfill({ json: { isEmriId: 0, sartnameler: [] } }));
  await page.route('**/api/stok/teslim-kutusu/is-malzemeleri*', (r) => r.fulfill({ json: { isler: [] } }));
  await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri*', (r) => r.fulfill({ json: { gelen: { bekleyen: [], yolda: [] }, cikan: [], edilen: [] } }));
}
const satir = (page: Page) => page.locator('.tc-ay1-yuzen-kart').first();
const darMi = (ad: string) => ad !== 'g1280';

test.describe('Üretim Terminali SmartES çalışması (4623 B3)', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('SmartES başlattı: satır saat ve kullanıcıyı yazar, Başlat kapalı', async ({ page, ac }, bilgi) => {
    await kur(page, { uretimKaynagi: 'smartes', smartesCalisma: calisma({}) });
    await ac('/uretim-terminali');
    await expect(satir(page)).toContainText('SmartES’te başladı · 10:42 · ORN-OP1', { timeout: 15_000 });
    // Genişte düğme kapalı; darda tek tuş yerine "Üretim SmartES’ten" bilgisi durur, Başlat yoktur.
    if (darMi(bilgi.project.name)) {
      await expect(page.getByText('Üretim SmartES’ten').first()).toBeVisible();
      await expect(page.getByRole('button', { name: /İşi Başlat/ })).toHaveCount(0);
    } else {
      await expect(page.getByRole('button', { name: /İşi Başlat/ }).first()).toBeDisabled();
    }
  });

  test('kişi eşlemesi bekliyor: Başlat açık, satır kişi eşlemesi ve eski bilgiyle başlar, metin görünür kalır', async ({ page, ac }, bilgi) => {
    await kur(page, { smartesCalisma: calisma({ basladi: false, kisiBekliyor: true, eski: true, kullanici: 'ORN-OP9' }) });
    await ac('/uretim-terminali');
    const s = satir(page);
    await expect(s).toContainText('Kişi eşlemesi bekliyor · bilgi eski · SmartES’te çalışıyor', { timeout: 15_000 });
    await expect(page.getByRole('button', { name: /İşi Başlat/ }).first()).toBeEnabled();
    // Darda metin satıra kayar, yatayda kesilmez.
    if (darMi(bilgi.project.name)) expect(await s.locator('span').first().evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  });

  test('4623 B4b: makinede CORE\'da emri olmayan SmartES işi ayrı satırda; çalışma satırı da kalır, tezgâh eşli değilken de görünür', async ({ page, ac }) => {
    await kur(page, { smartesCalisma: calisma({ basladi: false, kisiBekliyor: true, kullanici: 'ORN-OP9' }) });
    await page.route('**/api/tezgah-baglantisi/makine-seridi/**', (r) => r.fulfill({ json: {
      esli: false, cihazAdi: null, durum: null, program: null, alarm: null, tezgah: null, terminal: null, fark: null, durumSn: null, okunduSn: null, eski: false,
      sonCevrimSn: null, isEmriId: null, yazilabilir: false, dusulebilir: false, durus: null,
      smartesEmirsiz: { isEmriNo: 'ORN-IE-91', baslangic: '2026-12-19T07:50:00.000Z' },
    } }));
    await ac('/uretim-terminali');
    await expect(satir(page)).toContainText('SmartES’te ORN-IE-91 çalışıyor · CORE’da emri yok · 10:50', { timeout: 15_000 });
    // Tek kart yüzer (4749); ikincisi listededir.
    await expect(page.getByRole('button', { name: '+1 bildirim daha' })).toBeVisible();
  });
  test('4851: terminal işi çalışırken SmartES\'in gösterdiği başka iş tek satırda; emirsiz iş satırı yinelenmez', async ({ page, ac }) => {
    await kur(page, {});
    await page.route('**/api/tezgah-baglantisi/makine-seridi/**', (r) => r.fulfill({ json: {
      esli: false, cihazAdi: null, durum: null, program: null, alarm: null, tezgah: null, terminal: null, fark: null, durumSn: null, okunduSn: null, eski: false,
      sonCevrimSn: null, isEmriId: null, yazilabilir: false, dusulebilir: false, durus: null,
      smartesEmirsiz: { isEmriNo: 'ORN-IE-91', baslangic: '2026-12-19T07:50:00.000Z' }, smartesBaska: { isEmriNo: 'ORN-IE-91', emirNo: null, opNo: null },
    } }));
    await ac('/uretim-terminali');
    await expect(page.getByText('SmartES bu tezgâhta başka iş gösteriyor: ORN-IE-91').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('CORE’da emri yok')).toHaveCount(0);
  });
});
