import type { Page } from '@playwright/test';
import type { Talebim, TalepCizimleriCevabi, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// Taleplerim kalem kalemdir. Dar ekranda (1023 ve altı: telefon ve 768) tablo yerine kalem kartı çıkar ve kalem adı kesilmez; geniş ekranda tablo yatay taşmaz.
// Talepler ağ katmanında uydurmadır (page.route, ORN- veri); veritabanına yazılmaz.
test.use({ hesap: 'ornek.satinalma' });

const UZUN = 'ORN-Deneme çok uzun adlı alüminyum çubuk kalemi 6082 T6 ölçü ayrıntısıyla';
const kalem = (ad: string, ek: Partial<Talebim['kalemler'][number]> = {}): Talebim['kalemler'][number] =>
  ({ ad, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, ...ek });
const talep = (n: number, durum: Talebim['durum'], kalemler: Talebim['kalemler']): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ORN-ST-2026-${String(n).padStart(3, '0')}`, baslik: `ORN-Deneme talep ${n}`, durum,
  ihtiyacTarihi: '2026-12-10', olusturma: '2026-12-01T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', kalemler,
});
const TALEPLER: Talebim[] = [
  talep(1, 'siparis_verildi', [kalem(UZUN, { siparisTermini: '2026-12-20', siparisPayAdedi: 2 }), kalem('ORN-Deneme levha')]),
  talep(2, 'teklif_isteniyor', [kalem('ORN-Deneme burç')]),
  talep(3, 'teslim_alindi', [kalem('ORN-Deneme rulman')]),
];
async function ac(page: Page, git: (yol: string) => Promise<void>, talepler = TALEPLER) {
  await page.route('**/api/satin-alma-taleplerim*', (r) => r.fulfill({ json: { talepler, toplam: talepler.length } satisfies TaleplerimCevabi }));
  // Uydurma talebin çizim listesi de uydurmadır; yan pencere gerçek sunucuya talep kimliği sormaz.
  await page.route('**/api/satin-alma-talepleri/*/cizimler', (r) => r.fulfill({ json: { cizimler: [], kaldirilanlar: [] } satisfies TalepCizimleriCevabi }));
  await git('/taleplerim?bolum=liste');
}

test.describe('Taleplerim kalem kalem', () => {
  test('telefonda kalem kartı, geniş ekranda tablo; kalem adı tam, nerede noktaları ve beklenen geliş görünür, yatay taşma yok', async ({ page, ac: git, ag }) => {
    await ac(page, git);
    const genislik = page.viewportSize()?.width ?? 1280;
    const ad = page.getByText(UZUN, { exact: true });
    await expect(ad).toBeVisible({ timeout: 20_000 });
    if (genislik < 1024) {
      // Kartta ad kesilmez: yazının kapladığı genişlik kendi kutusuna sığar (üç nokta ya da gizlenen taşma yok).
      expect(await ad.evaluate((e) => e.scrollWidth <= e.clientWidth && getComputedStyle(e).textOverflow !== 'ellipsis')).toBe(true);
      await expect(page.locator('.sa-kalem-kart')).toHaveCount(3);
      await expect(page.locator('table[aria-label="Taleplerim kalemleri"]')).toHaveCount(0);
      const kart = page.locator('.sa-kalem-kart').filter({ hasText: UZUN });
      await expect(kart.locator('[role="img"]')).toBeVisible();
      await expect(kart).toContainText('+10 gün');
      await expect(kart).toContainText('2 firmada');
    } else {
      const tablo = page.getByRole('table', { name: 'Taleplerim kalemleri' });
      await expect(tablo).toBeVisible();
      await expect(tablo.locator('thead th[data-sutun]')).toHaveCount(5);
      await expect(tablo.locator('tbody tr[data-satir], tbody tr').filter({ hasText: UZUN }).first().locator('[role="img"]')).toBeVisible();
      await expect(tablo).toContainText('+10 gün');
      // Menü açıkken tablo kendi kabına sığar: sağdan kesilen sütun ve gizli kaydırma yok.
      expect(await tablo.evaluate((t) => { const kap = t.closest('.tc-tablo-kap'); return kap !== null && kap.scrollWidth <= kap.clientWidth + 1; })).toBe(true);
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('grup çipi gruba süzer; Geldi grubunda yalnız gelen kalem kalır', async ({ page, ac: git }) => {
    await ac(page, git);
    await expect(page.getByText(UZUN, { exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /^Geldi 1/ }).click();
    await expect(page.getByText('ORN-Deneme rulman', { exact: true })).toBeVisible();
    await expect(page.getByText(UZUN, { exact: true })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('kaleme basınca yan pencere açılır; adım şeridi ve beklenen geliş görünür, pencere ekrana sığar, belge yana taşmaz', async ({ page, ac: git, ag }) => {
    await ac(page, git);
    const genislik = page.viewportSize()?.width ?? 1280;
    await expect(page.getByText(UZUN, { exact: true })).toBeVisible({ timeout: 20_000 });
    if (genislik < 1024) await page.locator('.sa-kalem-kart').filter({ hasText: UZUN }).getByRole('button', { name: 'Ayrıntı' }).click();
    else await page.getByText(UZUN, { exact: true }).click();
    const pencere = page.getByRole('dialog', { name: UZUN });
    await expect(pencere).toBeVisible();
    await expect(pencere.getByRole('list', { name: 'Kalemin adımları' })).toBeVisible();
    await expect(pencere).toContainText('+10 gün');
    await expect(pencere.getByRole('table', { name: 'ORN-ST-2026-001 kalemleri' })).toBeVisible();
    const kutu = await pencere.boundingBox();
    expect(kutu !== null && kutu.x >= 0 && kutu.x + kutu.width <= genislik + 1).toBe(true);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Kapat' }).click();
    await expect(pencere).toHaveCount(0);
    expect(ag.yazmalar).toEqual([]);
  });

  test('talep yokken boş durum ve Yeni talep düğmesi görünür', async ({ page, ac: git }) => {
    await ac(page, git, []);
    await expect(page.getByText('Henüz talep yok.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Yeni talep' })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
