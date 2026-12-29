import type { ProjeSecenekleriCevabi, Talebim, TalepOnayAdimi, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { KategoriAyarlariCevabi } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

const adim = (hal: TalepOnayAdimi['hal']): TalepOnayAdimi => ({ hal, kisiAdi: null, zaman: null, vekaletenAdi: null, acan: false });
const talebim = (n: number, ek: Partial<Talebim>): Talebim => ({
  id: `00000000-0000-4000-8000-${String(5450 + n).padStart(12, '0')}`, no: `URT-2026-00${String(n)}`, baslik: `ORN-Deneme uzun adlı talep başlığı ${String(n)}`, durum: 'talep_onayda',
  statu: 'onay_bekliyor', talepOnayiReddi: null, ihtiyacTarihi: '2026-12-20', olusturma: '2026-12-12T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', surum: 2,
  kalemler: [{ ad: `ORN-Deneme kalem ${String(n)}`, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
const TALEPLER = [
  talebim(1, { talepOnayiReddi: 'ORN miktarı birimle yazın', onayAdimlari: { planlama: adim('ret'), onay: adim('sirada') } }),
  talebim(2, { onayAdimlari: { planlama: adim('beklenmedi'), onay: adim('kaldirildi') } }),
];

// 5450: iki onay kaydırmadan okunur; satın alma ayarı tek tablodur, yana kaymaz ve "Kim açar" kesilmez.
test.describe('Talepler', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('iki onay sabit İşlem sütununun altında kalmaz', async ({ page, ac }, bilgi) => {
    await page.route('**/api/satin-alma-taleplerim*', (r) => r.fulfill({ json: { talepler: TALEPLER, toplam: TALEPLER.length } satisfies TaleplerimCevabi }));
    await ac('/satin-alma/talepler');
    await expect(page.getByText('Reddedildi, sahibinde').first()).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    if (bilgi.project.name !== 'g1280') return;
    const kutu = async (sutun: string) => (await page.locator(`th[data-sutun="${sutun}"]`).boundingBox())!;
    const [onay, islem] = [await kutu('onaylar'), await kutu('islem')];
    expect(onay.x + onay.width).toBeLessThanOrEqual(islem.x + 1);
  });
});

test.describe('Talep kategorileri', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('uzun adlar ve on bir rolle tablo yana kaymaz, roller kesilmez', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-kategorileri', async (r) => {
      const c = await (await r.fetch()).json() as KategoriAyarlariCevabi;
      const kisi = { id: 999_999, ad: 'Örnek Uzunsoyadlıoğulları' };
      await r.fulfill({ json: { ...c, kisiler: [...c.kisiler, kisi],
        kategoriler: c.kategoriler.map((k, i) => (i > 0 ? k : { ...k, rolIdleri: c.roller.slice(0, 11).map((x) => x.id), sorumluKisiId: kisi.id, yedekKisiId: kisi.id })) } });
    });
    await ac('/ayarlar?bolum=satin-alma&konu=talep-kategorileri');
    const kap = page.locator('.sa-kat-tablo .tc-tablo-kap');
    await expect(kap.getByText('Örnek Uzunsoyadlıoğulları').first()).toBeVisible();
    expect(await kap.evaluate((e) => e.scrollWidth - e.clientWidth), 'tablo yana kaymaz').toBeLessThanOrEqual(0);
    const kesik = await kap.locator('td').evaluateAll((h) => h.flatMap((td) => [td, ...td.querySelectorAll('*')]
      .filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 1 && getComputedStyle(e).overflowX !== 'visible').map(() => td.textContent)));
    expect(kesik, 'kesilen hücre').toEqual([]);
  });
});

test.describe('Talep formu', () => {
  test.use({ hesap: 'ornek.planlama' });

  test('gönderilmeyince neden ekranda: eksik alan ve sunucunun reddi', async ({ page, ac }) => {
    // Örnek veride aktif proje yoktur; seçenek cevaptan gelir ki başka testin açtığı projeye bağlı kalınmasın.
    await page.route('**/api/satin-alma-talepleri/proje-secenekleri', (r) => r.fulfill({ json: { projeler: [{ id: 5450, kod: '26-ORN-005', ad: 'ORN gövde' }] } satisfies ProjeSecenekleriCevabi }));
    await page.route('**/api/satin-alma-talepleri/hizli-ac', (r) => r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'ORN sunucu talebi reddetti.' } }));
    await ac('/taleplerim?bolum=yeni');
    const gonder = page.getByRole('button', { name: 'Talebi gönder' });
    await page.getByRole('button', { name: 'URT · Üretim' }).click();
    const malzeme = page.getByRole('combobox', { name: 'Malzeme', exact: true }).last();
    await malzeme.fill('ORN');
    await page.getByRole('option').first().click();
    const miktar = page.getByRole('textbox', { name: /^Miktar/ }).last();
    await miktar.fill('2');
    await gonder.click();
    await expect(page.locator('#talep-proje').getByText('Proje seçin.')).toBeInViewport({ ratio: 1 });
    await page.locator('#talep-proje').getByRole('button', { name: 'Proje', exact: true }).click();
    await page.getByRole('option').first().click();
    await miktar.scrollIntoViewIfNeeded();
    await gonder.click();
    await expect(page.getByText('ORN sunucu talebi reddetti.')).toBeInViewport({ ratio: 1 });
  });
});
