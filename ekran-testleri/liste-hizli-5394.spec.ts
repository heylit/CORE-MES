import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 5394: sayfası ve araması adreste duran listeler hızlı kullanımda basış ya da harf yitirmez. Liste cevabı gerçek uçtan gelir;
// yalnız toplam ve sayfa numarası çok kayıt varmış gibi değiştirilir, cevap yavaş ağdaki gibi gecikir. Yazma ucu çağrılmaz.
test.use({ hesap: 'ornek.yonetici' });

const LISTELER = [
  { ad: 'stok malzemeleri', yol: '/stok/malzemeler', uc: '/stok/malzemeler' },
  { ad: 'konumlar', yol: '/stok/konumlar', uc: '/stok/konumlar' },
  { ad: 'hareketler', yol: '/stok/hareketler', uc: '/stok/hareketler' },
  { ad: 'malzeme fişleri', yol: '/stok/malzeme-fisleri', uc: '/stok/malzeme-fisleri' },
  { ad: 'mal kabulü yapılanlar', yol: '/stok/mal-kabul?sekme=yapilanlar', uc: '/stok/mal-kabul-satirlari' },
  { ad: 'satış siparişleri', yol: '/siparisler', uc: '/siparisler/birlesik' },
  { ad: 'satış teklifleri', yol: '/siparisler/teklifler', uc: '/siparisler/teklifler/birlesik' },
  { ad: 'RFQ', yol: '/siparisler/rfq', uc: '/siparisler/rfq' },
  { ad: 'projeler', yol: '/projeler', uc: '/projeler' },
  { ad: 'üretim akışı', yol: '/akis', uc: '/akis/emirler' },
  { ad: 'değişiklikler', yol: '/degisiklik-yonetimi/degisiklikler', uc: '/degisiklik-yonetimi/degisiklikler' },
  { ad: 'belgeler', yol: '/cizimler', uc: '/cizimler' },
  { ad: 'idari taleplerim', yol: '/idari-isler/taleplerim', uc: '/idari-isler/taleplerim' },
] as const;

// Gelen satırlar sayfa dolana kadar yeni kimlikle çoğaltılır: dolu liste boşalınca tablo düğmeleri yeniden kurar, odak gider.
type Satir = Record<string, unknown>;
const cogalt = (l: readonly Satir[]): Satir[] => (l.length === 0 ? [] : Array.from({ length: 50 }, (_, i) => {
  const s = l[i % l.length]!;
  const kopya = Math.floor(i / l.length) * 100_000;
  return Object.fromEntries(Object.entries(s).map(([ad, d]) => [ad, (ad === 'id' || ad === 'malzemeId') && typeof d === 'number' ? d + kopya : (ad === 'id' || ad === 'anahtar') && typeof d === 'string' ? `${d}-${kopya}` : d]));
}));
async function cokKayitli(page: Page, uc: string, gecikme: number) {
  await page.route((u) => u.pathname === `/api${uc}`, async (r) => {
    const adres = new URL(r.request().url());
    const sayfa = Number(adres.searchParams.get('sayfa') ?? 1);
    adres.searchParams.set('sayfa', '1');
    // Test biterken yolda kalan istek düşebilir.
    const cevap = await r.fetch({ url: adres.toString() }).catch(() => null);
    if (cevap === null) return;
    // Test biterken yolda kalan isteğin cevabı sayfayla birlikte kapanır.
    const govde = await cevap.json().catch(() => null) as { satirlar?: Satir[] } | null;
    if (govde === null) return;
    await new Promise((bitti) => { setTimeout(bitti, gecikme); });
    await r.fulfill({ response: cevap, json: { ...govde, satirlar: cogalt(govde.satirlar ?? []), toplam: 500, sayfa, sayfaBoyu: 50 } }).catch(() => undefined);
  });
}
const ikiBas = (page: Page) => page.evaluate(async () => {
  const dugme = () => document.querySelector<HTMLElement>('[aria-label="Sonraki sayfa"]');
  dugme()?.click();
  await Promise.resolve();
  dugme()?.click();
});

for (const { ad, yol, uc } of LISTELER) {
  test(`${ad}: klavyeyle hızlı iki basış iki sayfa ilerletir, odak düğmede kalır, Geri birer birer döner`, async ({ page, ac }) => {
    await cokKayitli(page, uc, 500);
    await ac(yol);
    // Ekranda toplamsız başka bir çubuk da olabilir (malzeme fişleri).
    const cubuk = page.locator('.tc-sayfalama').filter({ hasText: '500 kayıt' });
    const yer = cubuk.locator('.tc-sayfalama-yer');
    await expect(yer).toHaveText('1 / 10');
    const sonraki = cubuk.getByRole('button', { name: 'Sonraki sayfa' });
    await sonraki.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/[?&.]sayfa=3(&|$)/);
    await expect(yer).toHaveText('3 / 10');
    await expect(sonraki).toBeFocused();
    await page.goBack();
    await expect(yer).toHaveText('2 / 10');
    await page.goBack();
    await expect(yer).toHaveText('1 / 10');
  });
}

test('projeler: aynı anda gelen iki basış iki sayfa ilerletir', async ({ page, ac }) => {
  await cokKayitli(page, '/projeler', 500);
  await ac('/projeler');
  await expect(page.locator('.tc-sayfalama-yer')).toHaveText('1 / 10');
  await ikiBas(page);
  await expect(page.locator('.tc-sayfalama-yer')).toHaveText('3 / 10');
});

test('projeler: adreste duran arama kutusu hızlı yazılan harfi yitirmez', async ({ page, ac }) => {
  await ac('/projeler');
  const kutu = page.getByRole('searchbox', { name: 'Projelerde ara' });
  await kutu.focus();
  // Her harf, önceki harfin adresi çizilmeden gelir; tarayıcının yaptığı gibi kutudaki son metnin ucuna eklenir.
  await kutu.evaluate(async (e: HTMLInputElement) => {
    for (const harf of 'ORN-26') { document.execCommand('insertText', false, harf); await Promise.resolve(); }
    return e.value;
  });
  await expect(kutu).toHaveValue('ORN-26');
  await expect(page).toHaveURL(/[?&]ara=ORN-26(&|$)/);
});
