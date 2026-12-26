import type { Page } from '@playwright/test';
import type { Talebim, TalepCizimleriCevabi, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { ayrintilariAc, expect, tasmaOlc, test } from './ortak.ts';

// 4414: Taleplerim ayrı sayfa değil; Satın Alma > Talepler tek tablodur (ön talepler ve talepler), talebe basınca talebin sayfası açılır
// (adım şeridi, Kalemler, Teklifler, Siparişler, Geçmiş). Üç genişlikte yatay taşma yok; 360'ta tablo kayıt kartıdır.
// Talepler ağ katmanında uydurmadır (page.route, ORN- veri); veritabanına yazılmaz.
test.use({ hesap: 'ornek.satinalma' });

const UZUN = 'ORN-Deneme çok uzun adlı alüminyum çubuk kalemi 6082 T6 ölçü ayrıntısıyla';
const kalem = (ad: string, ek: Partial<Talebim['kalemler'][number]> = {}): Talebim['kalemler'][number] =>
  ({ ad, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, ...ek });
const talep = (n: number, durum: Talebim['durum'], kalemler: Talebim['kalemler'], ek: Partial<Talebim> = {}): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ORN-ST-2026-${String(n).padStart(3, '0')}`, baslik: `ORN-Deneme talep ${n}`, durum,
  ihtiyacTarihi: '2026-12-10', olusturma: '2026-12-01T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', kalemler,
  talepEdenAdi: 'ORN Kişi', oncelik: 'normal', benim: false, ...ek,
});
const TALEPLER: Talebim[] = [
  talep(1, 'siparis_verildi', [kalem(UZUN, { siparisTermini: '2026-12-20', gelenMiktar: '2' }), kalem('ORN-Deneme levha')], {
    oncelik: 'acil', rfqNo: 'RFQ-2026-001', teklifOzeti: { soruldu: 3, fiyatVeren: 2 }, siparisler: [{ no: 'ORN-SA-0001', teslimDurumu: 'kismi' }],
  }),
  talep(2, 'teklif_isteniyor', [kalem('ORN-Deneme burç')], { rfqNo: 'RFQ-2026-002', teklifOzeti: { soruldu: 2, fiyatVeren: 0 } }),
  talep(3, 'teslim_alindi', [kalem('ORN-Deneme rulman', { gelenMiktar: '4' })]),
];
const surec = (t: Talebim): TalepSureci => ({ talepId: t.id, satinAlmaGorur: true, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [
  { zaman: '2026-12-01T08:00:00Z', olay: 'acildi', kisiAdi: 'ORN Kişi', ayrinti: null },
] });
async function ac(page: Page, git: (yol: string) => Promise<void>, talepler = TALEPLER) {
  await page.route('**/api/satin-alma-taleplerim?*', (r) => r.fulfill({ json: { talepler, toplam: talepler.length } satisfies TaleplerimCevabi }));
  await page.route('**/api/satin-alma-taleplerim/*/surec', (r) => {
    const id = new URL(r.request().url()).pathname.split('/').at(-2);
    return r.fulfill({ json: surec(talepler.find((t) => t.id === id)!) });
  });
  await page.route('**/api/satin-alma-on-talepleri', (r) => r.fulfill({ json: { onTalepler: [], yoksayilanlar: [] } }));
  await page.route('**/api/satin-alma-talepleri/*/cizimler', (r) => r.fulfill({ json: { cizimler: [], kaldirilanlar: [] } satisfies TalepCizimleriCevabi }));
  await git('/satin-alma/talepler');
}

test.describe('4414 Talepler tek tablo', () => {
  test('telefonda kayıt kartı, geniş ekranda tablo; RFQ ve sipariş no görünür, sayfa yana taşmaz, yazma yok', async ({ page, ac: git, ag }) => {
    await ac(page, git);
    const genislik = page.viewportSize()?.width ?? 1280;
    const tablo = page.getByRole('table', { name: 'Talepler' });
    await expect(tablo.getByText('ORN-ST-2026-001').first()).toBeVisible({ timeout: 20_000 });
    if (genislik < 768) {
      await expect(page.locator('.tc-tablo-kap[data-kip="kart"]')).toHaveCount(1);
      // 5238: kapalı kısa kayıtta acil, kalem özeti ve ihtiyaç tarihi yazar; belge numaraları "Ayrıntı"dadır.
      await expect(tablo.locator('tr[data-kisa="kapali"]').filter({ hasText: 'ORN-ST-2026-001' })).toContainText(/Acil.*2 kalem.*İhtiyaç 10\.12\.2026/);
      await ayrintilariAc(tablo);
    }
    await expect(tablo.getByRole('link', { name: 'RFQ-2026-001' })).toBeVisible();
    await expect(tablo.getByRole('link', { name: 'ORN-SA-0001' })).toBeVisible();
    if (genislik >= 768) {
      // Tablo kendi kabına sığar ya da kabında kayar; belge yana taşmaz.
      expect(await tablo.evaluate((t) => t.closest('.tc-tablo-kap') !== null)).toBe(true);
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('durum çipi süzer; Geldi çipinde yalnız gelen talep kalır', async ({ page, ac: git }) => {
    await ac(page, git);
    const tablo = page.getByRole('table', { name: 'Talepler' });
    await expect(tablo.getByText('ORN-ST-2026-001').first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole('group', { name: 'Durum' }).getByRole('button', { name: /^Geldi 1/ }).click();
    await expect(tablo.getByText('ORN-ST-2026-003').first()).toBeVisible();
    await expect(tablo.getByText('ORN-ST-2026-001')).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('talebe basınca talebin sayfası açılır; adım şeridi sayılarla, kalem tablosu Gelen ve Kalan ile; belge yana taşmaz, Taleplere dön tabloya getirir', async ({ page, ac: git, ag }) => {
    await ac(page, git);
    const tablo = page.getByRole('table', { name: 'Talepler' });
    await tablo.getByText('ORN-Deneme talep 1').first().click({ timeout: 20_000 });
    const serit = page.getByRole('list', { name: 'ORN-ST-2026-001 adımları' });
    await expect(serit).toBeVisible();
    await expect(serit).toContainText('3 firma · 2 fiyat');
    await expect(serit).toContainText('1 sipariş');
    const kalemler = page.getByRole('table', { name: 'ORN-ST-2026-001 kalemleri' });
    await expect(kalemler).toBeVisible();
    await expect(kalemler.getByText(UZUN)).toBeVisible();
    for (const ad of ['Teklifler', 'Siparişler', 'Geçmiş']) {
      await page.getByRole('tab', { name: new RegExp(`^${ad}`) }).click();
      expect((await tasmaOlc(page)).belge, ad).toBeLessThanOrEqual(0);
    }
    await expect(page.getByRole('table', { name: 'ORN-ST-2026-001 geçmişi' })).toContainText('Talep açıldı');
    await page.getByRole('button', { name: /Taleplere dön/ }).click();
    await expect(tablo).toBeVisible();
    expect(ag.yazmalar).toEqual([]);
  });

  test('talep yokken boş tablo metni ve Yeni talep düğmesi; Yeni talep form penceresini açar, pencere ekrana sığar', async ({ page, ac: git }) => {
    await ac(page, git, []);
    await expect(page.getByText('Bu süzgeçle talep yok.')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Yeni talep' }).click();
    const pencere = page.getByRole('dialog', { name: 'Yeni talep' });
    await expect(pencere.getByRole('button', { name: 'Talebi gönder' })).toBeVisible();
    const kutu = await pencere.boundingBox();
    const genislik = page.viewportSize()?.width ?? 1280;
    expect(kutu !== null && kutu.x >= 0 && kutu.x + kutu.width <= genislik + 1).toBe(true);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
