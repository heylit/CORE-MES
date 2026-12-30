import { ayrintilariAc, expect, tasmaOlc, test } from './ortak.ts';
import { ACIK_TALEP, acilis, EMIR, IKINCI_SIPARIS, ikiSiparisliAcilis, KISMI_TALEP, talepleriKur } from './kapanis-5692.veri.ts';

// 5692: kalanı kapatılan sipariş 360, 768 ve 1280'de doğru yazar ve taşmaz; kapatma penceresi neyin kapanacağını gösterir. Yazma yok.
const YANLIS = /Teslim alındı|Bekleniyor/;

test.describe('5692 satın almacı', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test.beforeEach(async ({ page }) => { await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() })); });

  test('liste ve sipariş sayfası: rozet, gelen miktar ve Logo bilgisi; taşma yok', async ({ page, ac, ag }) => {
    await ac('/satin-alma/siparisler?durum=hepsi');
    const satir = (no: string) => page.locator('tbody tr[data-satir]', { hasText: no }).first();
    await expect(satir('SP-ORN-0105')).toContainText('Gelmeden kapatıldı', { timeout: 20_000 });
    await expect(satir('SP-ORN-0106')).toContainText(/Kalanı kapatıldı\s*10 \/ 20 geldi/);
    await expect(satir('SP-ORN-0106')).not.toContainText(YANLIS);
    await expect(satir('SP-ORN-0107')).toContainText('Geldi');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.getByRole('group', { name: 'Durum' }).getByRole('button', { name: /^Açık 1$/ }).click();
    await expect(satir('SP-ORN-0105')).toHaveCount(0);
    await expect(satir('SP-ORN-0108')).toBeVisible();
    await ac(`/satin-alma/talepler?talep=${KISMI_TALEP}&bolum=order`);
    const sayfa = page.locator('.sa-ekran-siparis');
    await expect(sayfa).toContainText('Kalanı kapatıldı', { timeout: 20_000 });
    await expect(sayfa).toContainText('Artık beklenmiyor');
    await expect(sayfa).not.toContainText(/Teslim edildi|Tamamlandı|gecikti/);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('kapatma penceresi: sipariş, kalemler, kapanacak miktar, emir ve uyarı; gerekçesiz kapanmaz; taşma yok', async ({ page, ac, ag }) => {
    await ac(`/satin-alma/talepler?talep=${ACIK_TALEP}&bolum=order`);
    await page.locator('.sa-ekran-siparis').getByRole('button', { name: /işlem|menü|Diğer/i }).first().click({ timeout: 20_000 });
    await page.getByRole('menuitem', { name: /Kalanı kapat/ }).click();
    const p = page.getByRole('dialog', { name: 'SP-ORN-0108 kalanını kapat' });
    await expect(p.getByRole('heading', { name: 'SP-ORN-0108 kalanını kapat' })).toBeVisible();
    await expect(p.locator('tbody tr')).toHaveCount(2);
    await expect(p.getByText('ORN Çelik Ticaret')).toBeInViewport();
    await expect(p.locator('tbody tr').first()).toBeInViewport();
    await expect(p.locator('tbody tr').first()).toContainText(/ORN-MIL-Ø40.*12 adet.*5 adet.*7 adet.*ORN-UE-26-12-030/s);
    await expect(p.locator('tbody tr').nth(1)).toContainText('emri iptal edildi');
    await expect(p.getByText(`${EMIR} için 7 adet gelmeyecek; yeniden alınması gerekir.`)).toBeVisible();
    await expect(p.getByText('Bu işlem geri alınamaz.')).toBeVisible();
    await p.getByRole('button', { name: 'SP-ORN-0108 kalanını kapat' }).click();
    await expect(p).toBeVisible();
    expect(await p.evaluate((e) => [...e.querySelectorAll('.mb'), e].every((x) => x.scrollWidth <= x.clientWidth + 1))).toBe(true);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('iki siparişli talepte pencere seçilen siparişi gösterir; değerlendirme bekleyen kapanış satırda iki rozetle; taşma yok', async ({ page, ac, ag }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: ikiSiparisliAcilis() }));
    await ac('/satin-alma/siparisler?durum=hepsi');
    const satir = page.locator('tbody tr[data-satir]', { hasText: 'SP-ORN-0106' }).first();
    await expect(satir).toContainText(/Kalanı kapatıldı\s*10 \/ 20 geldi\s*Değerlendirme bekliyor/, { timeout: 20_000 });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await ac(`/satin-alma/talepler?talep=${ACIK_TALEP}&bolum=order`);
    await page.locator('.sa-ekran-siparis').getByRole('button', { name: /işlem|menü|Diğer/i }).first().click({ timeout: 20_000 });
    await page.getByRole('menuitem', { name: /Kalanı kapat/ }).click();
    const p = page.getByRole('dialog');
    await p.locator('#cl-order').selectOption({ label: `${IKINCI_SIPARIS} · ORN Takım Sanayi` });
    await expect(p.getByRole('heading', { name: `${IKINCI_SIPARIS} kalanını kapat` })).toBeVisible();
    await expect(p.locator('tbody tr')).toHaveCount(1);
    await expect(p.locator('tbody tr')).toContainText('ORN-LAMA-20x5');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});

test.describe('5692 talep eden', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('Talepler ve talebin sayfası: kapanış yazar, fiyat yok, taşma yok', async ({ page, ac, ag }) => {
    await talepleriKur(page);
    await ac('/satin-alma/talepler');
    const durum = page.getByRole('group', { name: 'Durum' });
    await durum.getByRole('button', { name: /^Kapatıldı 2$/ }).click({ timeout: 20_000 });
    const tablo = page.getByRole('table', { name: 'Talepler' });
    if ((page.viewportSize()?.width ?? 1280) < 768) await ayrintilariAc(tablo);
    await expect(tablo).toContainText('Gelmeden kapatıldı');
    await expect(tablo).toContainText('Kalanı kapatıldı');
    await expect(tablo).not.toContainText(YANLIS);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await tablo.getByText('ORN-ST-2026-002').first().click();
    await page.getByRole('tab', { name: /Siparişler/ }).click();
    const siparisler = page.getByRole('table', { name: 'ORN-ST-2026-002 siparişleri' });
    await expect(siparisler).toContainText('Kalanı kapatıldı');
    await expect(page.locator('.sa-ts')).not.toContainText(/Teslim alındı|Bekleniyor|₺/);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
