import type { Page } from '@playwright/test';
import type { Talebim, TalepCizimleriCevabi, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { ayrintilariAc, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4417 T9: Talepler'de talebin o anki adımının tuşu İşlem sütununda (4433), talebin sayfasında birincil düğmededir. Tuş yalnız hedefe
// gider (yazma yok); 360, 768 ve 1280'de ve %130 yazıyla satır taşmaz. "Bugün" yoktur; kök Talepler'e düşer. Talepler ağ katmanında
// uydurmadır (page.route, ORN- veri).
const kalem = (ad: string): Talebim['kalemler'][number] => ({ ad, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null });
const talep = (n: number, durum: Talebim['durum'], ek: Partial<Talebim> = {}): Talebim => ({
  id: `00000000-0000-4000-8000-${String(4417_000 + n).padStart(12, '0')}`, no: `ORN-ST-2026-${String(n).padStart(3, '0')}`, baslik: `ORN-Deneme talep ${n} uzun başlıklı kalem grubu`,
  durum, ihtiyacTarihi: '2026-12-20', olusturma: '2026-12-01T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', kalemler: [kalem(`ORN-Deneme kalem ${n}`)],
  talepEdenAdi: 'ORN Kişi', oncelik: 'normal', benim: false, ...ek,
});
const TALEPLER: Talebim[] = [
  talep(1, 'taslak'),
  talep(2, 'onayda', { kararOnayli: false, rfqNo: 'RFQ-2026-002', teklifOzeti: { soruldu: 3, fiyatVeren: 3 } }),
  talep(3, 'onayda', { kararOnayli: true, rfqNo: 'RFQ-2026-003', teklifOzeti: { soruldu: 2, fiyatVeren: 2 } }),
  talep(4, 'siparis_verildi', { siparisler: [{ no: 'ORN-SA-0004', teslimDurumu: 'bekleniyor' }] }),
];
const surec = (t: Talebim): TalepSureci => ({ talepId: t.id, satinAlmaGorur: true, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] });

async function talepler(page: Page, git: (yol: string) => Promise<void>, yol = '/satin-alma/talepler') {
  await page.route('**/api/satin-alma-taleplerim?*', (r) => r.fulfill({ json: { talepler: TALEPLER, toplam: TALEPLER.length } satisfies TaleplerimCevabi }));
  await page.route('**/api/satin-alma-taleplerim/*/surec', (r) => {
    const id = new URL(r.request().url()).pathname.split('/').at(-2);
    return r.fulfill({ json: surec(TALEPLER.find((t) => t.id === id)!) });
  });
  await page.route('**/api/satin-alma-on-talepleri', (r) => r.fulfill({ json: { onTalepler: [], yoksayilanlar: [] } }));
  await page.route('**/api/satin-alma-talepleri/*/cizimler', (r) => r.fulfill({ json: { cizimler: [], kaldirilanlar: [] } satisfies TalepCizimleriCevabi }));
  await git(yol);
  await expect(page.getByRole('table', { name: 'Talepler' }).getByText('ORN-ST-2026-001').first()).toBeVisible({ timeout: 20_000 });
}
const satir = (page: Page, no: string) => page.getByRole('table', { name: 'Talepler' }).locator('tr', { hasText: no });
// Tuş satırının içinde kalır, görünür alanın dışına taşmaz ve tam dokunma yüksekliğindedir. 4433: tuş İşlem sütunundadır; 768-1023'te
// sütun satırla akar (ortak kural), tablo kaydırılınca görünür.
async function yerinde(page: Page, no: string, etiket: string) {
  const tus = satir(page, no).getByRole('button', { name: etiket });
  await expect(tus).toBeVisible();
  await tus.scrollIntoViewIfNeeded();
  const [t, s] = [await tus.boundingBox(), await satir(page, no).boundingBox()];
  const genislik = page.viewportSize()!.width;
  expect(t !== null && s !== null && t.x >= s.x - 1 && t.x + t.width <= s.x + s.width + 1 && t.x + t.width <= genislik + 1).toBe(true);
  expect(t!.height).toBeGreaterThanOrEqual(32);
}

test.describe('satın almacı (yaz, onay yok)', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('satırda adımın tuşu: taslakta Teklif al, onaylı kararda Siparişe çevir; onaysız onayda ve siparişte tuş yok; taşma yok', async ({ page, ac, ag }) => {
    await talepler(page, ac);
    await yerinde(page, 'ORN-ST-2026-001', 'Teklif al');
    await yerinde(page, 'ORN-ST-2026-003', 'Siparişe çevir');
    await expect(satir(page, 'ORN-ST-2026-002').locator('.sa-islem-dugme')).toHaveCount(0);
    await expect(satir(page, 'ORN-ST-2026-004').locator('.sa-islem-dugme')).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await yazi130(page);
    await yerinde(page, 'ORN-ST-2026-003', 'Siparişe çevir');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('tuşa basmak talebin sayfasını açmaz, Siparişler sayfasında talebin sipariş adımına gider (4443); talebin sayfasında aynı tuş birincil', async ({ page, ac, ag }) => {
    await talepler(page, ac);
    await Promise.all([
      page.waitForURL(new RegExp(`/satin-alma/siparisler\\?talep=${TALEPLER[2]!.id}`)),
      satir(page, 'ORN-ST-2026-003').getByRole('button', { name: 'Siparişe çevir' }).click(),
    ]);
    await expect(page.getByRole('list', { name: 'ORN-ST-2026-003 adımları' })).toHaveCount(0);
    await talepler(page, ac);
    await satir(page, 'ORN-ST-2026-003').getByText('ORN-ST-2026-003').first().click();
    await expect(page.getByRole('list', { name: 'ORN-ST-2026-003 adımları' })).toBeVisible();
    const birincil = page.locator('.tc-sbaslik').getByRole('button', { name: 'Siparişe çevir' });
    await expect(birincil).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});

test.describe('Bugün kalktı (D3)', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('satın almacı Satın Alma köküyle Talepler\'e düşer; ikinci menüde Bugün yok; merkez açılmaz', async ({ page, ac, ag }) => {
    await talepler(page, ac, '/satin-alma');
    await expect(page).toHaveURL(/\/satin-alma\/talepler(\?|$)/);
    const ikinci = page.getByRole('navigation', { name: 'Satın Alma Merkezi menüsü' });
    await expect(ikinci.locator('[data-anahtar="talepler"]')).toHaveAttribute('aria-current', 'page');
    await expect(ikinci.locator('[data-anahtar="is-kutusu"]')).toHaveCount(0);
    await expect(ikinci.getByRole('link', { name: /^Bugün/ })).toHaveCount(0);
    await expect(page.locator('.sa-kok')).toHaveCount(0);
    expect(ag.yazmalar).toEqual([]);
  });
});

test.describe('onaycı (onay var, yaz yok)', () => {
  test.use({ hesap: 'ornek.mudur' });

  // 4557: onaysız fiyat kararında satırda Onayla ve Reddet; basınca sayfa değişmez, pencere açılır (karşılaştırma bağlantısı pencerede).
  test('yalnız onaysız onayda fiyat Onayla/Reddet; basınca pencere açılır, sayfa değişmez', async ({ page, ac, ag }) => {
    await talepler(page, ac);
    await yerinde(page, 'ORN-ST-2026-002', 'ORN-ST-2026-002 fiyatı onayla');
    await yerinde(page, 'ORN-ST-2026-002', 'ORN-ST-2026-002 fiyatı reddet');
    await expect(satir(page, 'ORN-ST-2026-002').getByRole('button', { name: 'ORN-ST-2026-002 fiyatı reddet' })).toHaveAttribute('data-ton', 'ret');
    for (const no of ['ORN-ST-2026-001', 'ORN-ST-2026-003', 'ORN-ST-2026-004']) await expect(satir(page, no).locator('.sa-islem-dugme')).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    const adres = page.url();
    await satir(page, 'ORN-ST-2026-002').getByRole('button', { name: 'ORN-ST-2026-002 fiyatı onayla' }).click();
    const pencere = page.getByRole('dialog');
    await expect(pencere).toBeVisible();
    await expect(pencere.getByRole('link', { name: 'Karşılaştırmayı aç' })).toHaveAttribute('href', new RegExp(`/satin-alma/onaylar\\?talep=${TALEPLER[1]!.id}`));
    expect(page.url()).toBe(adres);
    expect(ag.yazmalar).toEqual([]);
  });
});

// 4433 T6: Talepler ortak veri ızgarasıdır; her bilgi kendi sütununda tek satır. Talep başlığı uzun olsa da tek satırda "…" ile biter.
test.describe('4433 sütunlar', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('Talep hücresi tek satır, bilgiler ayrı sütunda, başlık menüsünde süzgeç; sayfa taşmaz', async ({ page, ac, ag }) => {
    await talepler(page, ac);
    const r = satir(page, 'ORN-ST-2026-003');
    const telefon = page.viewportSize()!.width < 768;
    // Telefonda talep, durumu ve kalem özeti kısa kayıttadır (5238), başlığı sığmazsa alt satıra iner; kalan bilgi "Ayrıntı"da kendi satırında.
    if (telefon) {
      await expect(r.locator('.tc-kisa-baslik')).toHaveText('ORN-Deneme talep 3 uzun başlıklı kalem grubu');
      await expect(r.locator('.tc-kisa-satir').first()).toContainText('1 kalem');
      await ayrintilariAc(r);
      await expect(r.locator('td[data-sutun="teklif"]')).toHaveText('2 firma · 2 fiyat');
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
      await yazi130(page);
      await talepler(page, ac);
      await ayrintilariAc(r);
      expect((await tasmaOlc(page)).belge, 'yazı %130').toBeLessThanOrEqual(0);
      expect(ag.yazmalar).toEqual([]);
      return;
    }
    const baslik = r.locator('td[data-sutun="talep"] .sa-tl-tek');
    await expect(baslik).toHaveText('ORN-Deneme talep 3 uzun başlıklı kalem grubu');
    const tekSatir = async () => {
      const [k, y] = await baslik.evaluate((e) => [e.getBoundingClientRect().height, parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.6]);
      expect(k!).toBeLessThan(y! * 1.5);
    };
    await tekSatir();
    await expect(r.locator('td[data-sutun="kalem"]')).toHaveText(/1 kalem/);
    await expect(r.locator('td[data-sutun="teklif"]')).toHaveText('2 firma · 2 fiyat');
    await expect(r.locator('td[data-sutun="talep"]')).not.toContainText('kalem ·');
    await page.getByRole('button', { name: 'Durum sütunu' }).click();
    await expect(page.getByRole('searchbox', { name: 'Durum süzgeci' })).toBeVisible();
    await page.keyboard.press('Escape');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await yazi130(page);
    await tekSatir();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
