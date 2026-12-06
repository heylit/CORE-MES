import type { Page } from '@playwright/test';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { R1 } from './satin-alma-siparis-degistir.veri.ts';

// 4224: ortak Tablo'da büyük seçim kipi (telefonda 44 px kutu). Başlıktaki "Tümünü seç" kutusu hücresinden taşmaz, kırpılmaz;
// toplu işlem çubuğu açıkken son satır çubuğun altında kalmaz, kaydırılınca görünür. Örnek ekran Satın alma > Talepler (sentetik ORN- talep).
test.use({ hesap: 'ornek.yonetici' });

const talep = (i: number): Record<string, unknown> => ({
  ...R1, id: `00000000-0000-4000-8000-0000000422${String(i).padStart(2, '0')}`, no: `ST-2026-9${String(i).padStart(2, '0')}`, baslik: `ORN toplu seçim ${String(i)}`,
  durum: 'taslak', karar: null, onaylar: [], teklifler: [], siparisOnerisi: null, siparisOzellikleri: [],
});

async function ac(page: Page, git: (yol: string) => Promise<void>): Promise<void> {
  const talepler = Array.from({ length: 12 }, (_, i) => talep(i + 1));
  const govde = acilisCevabi.parse({
    kullanici: { id: 3, ad: 'Deneme Yönetici' }, talepler, tedarikciler: [], firmaKartlari: [], katalog: [],
    ayarlar: {
      sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
      kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
    },
  });
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: govde }));
  await git('/satin-alma/talepler');
}

test('büyük seçimde "Tümünü seç" kutusu hücresinde tam; toplu çubuk son satırı örtmez', async ({ page, ac: git, ag }, bilgi) => {
  await ac(page, git);
  const tablo = page.getByRole('table', { name: 'Talepler' });
  const hepsi = tablo.getByRole('checkbox', { name: 'Tümünü seç' });
  await expect(hepsi).toBeVisible();
  const olc = await hepsi.evaluate((e) => {
    const k = e.getBoundingClientRect(); const h = e.closest('th')!.getBoundingClientRect();
    const satir = document.querySelector('tbody td.tc-tablo-sec input')!.getBoundingClientRect();
    return { sol: k.left - h.left, sag: h.right - k.right, gen: k.width, satirGen: satir.width };
  });
  expect(olc.sol, 'kutu hücrenin solundan taşıyor').toBeGreaterThanOrEqual(0);
  expect(olc.sag, 'kutu hücrenin sağından kırpılıyor').toBeGreaterThanOrEqual(0);
  expect(olc.gen, 'başlık kutusu satır kutusundan küçük').toBeGreaterThanOrEqual(olc.satirGen);

  await tablo.getByRole('checkbox', { name: /ORN toplu seçim 12|ST-2026-912/ }).first().check();
  const cubuk = page.getByRole('toolbar', { name: 'Talepler: toplu işlem' });
  await expect(cubuk).toBeVisible();
  // Sayfa sonuna inilince son satır çubuğun üstünde görünür kalır.
  // Tablonun bütün kaydırma kapları (tablo kabı, sayfa alanı, belge) sonuna kaydırılır; kaydırma bitene kadar beklenir.
  const sonaKaydir = () => tablo.evaluate((t) => {
    let kaydi = false;
    for (let e: Element | null = t; e !== null; e = e.parentElement) {
      if (e.scrollHeight > e.clientHeight + 1) { e.scrollTop = e.scrollHeight; kaydi ||= e !== t.closest('.tc-tablo-kap'); }
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    return kaydi || document.documentElement.scrollHeight > window.innerHeight;
  });
  const sayfaKayar = await sonaKaydir();
  const ortme = async () => {
    await sonaKaydir();
    const [s, c] = await Promise.all([tablo.locator('tbody tr').last().boundingBox(), cubuk.boundingBox()]);
    return (s?.y ?? 0) + (s?.height ?? 0) - (c?.y ?? 0);
  };
  await expect.poll(ortme, { message: 'son satır toplu çubuğun altında' }).toBeLessThanOrEqual(1);
  // Telefonda sayfa alanı kayar (çubuğun alt boşluğu burada ölçülür); geniş ekranda tablo kendi kabında kayar.
  if ((page.viewportSize()?.width ?? 0) < 768) expect(sayfaKayar, 'telefonda sayfa kaymıyor; ölçüm boş').toBe(true);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('toplu-secim.png') });
  expect(ag.hatalar).toEqual([]);
});
