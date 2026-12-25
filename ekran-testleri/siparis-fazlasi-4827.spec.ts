import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { fazlaAyrintisiCevabi, type FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import { expect, kutusundanTasanlar, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 4827: siparişten fazla gelen, satın alma listesinde ve siparişin içinde görünür; rozet hareketleri açar, "Fazla doğru" kapatır. Veriler
// sentetiktir (ORN-), sözleşmeye karşı doğrulanır.
test.use({ hesap: 'ornek.yonetici' });
const TALEP = '00000000-0000-4000-8000-000000441805';
const ozet = (kabul: boolean): FazlaOzeti => ({
  istenen: '12', gerceklesen: '19', birim: 'adet', fazla: '7', bildirilen: 0, durum: kabul ? 'kabul' : 'acik',
  kabul: kabul ? { kisiAd: 'ORN Depo Görevlisi', zaman: '2026-12-23T10:00:00.000000+03:00', aciklama: null } : null,
});
interface Karar { siparisler: { satirlar: Record<string, unknown>[] }[] }
const acilis = (kabul: boolean) => acilisCevabi.parse({
  kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR, siparisFasonlari: [],
  talepler: TALEPLER.map((t) => (t['id'] !== TALEP ? t : {
    ...t, karar: { ...(t['karar'] as Karar), siparisler: (t['karar'] as Karar).siparisler.map((s) => ({
      ...s, satirlar: s.satirlar.map((x, i) => (i === 0 ? { ...x, teslimAlinan: '19', fazlaTeslim: '7', fazla: ozet(kabul) } : x)),
    })) },
  })),
});
const ayrinti = (kabul: boolean) => fazlaAyrintisiCevabi.parse({
  belgeNo: 'SP-ORN-0105', kalemAdi: 'ORN mil malzemesi', firmaAd: 'ORN Çelik Ticaret', ozet: ozet(kabul), bildirimIdler: [],
  hareketler: [
    { anahtar: 'teslim:2', tur: 'teslim', belgeNo: 'ORN-MK-0014', malKabulId: 14, miktar: '7', birim: 'adet', zaman: '2026-12-23T09:30:00.000000+03:00', kisiAd: 'ORN Depo Görevlisi', engel: null },
    { anahtar: 'teslim:1', tur: 'teslim', belgeNo: 'ORN-MK-0011', malKabulId: 11, miktar: '12', birim: 'adet', zaman: '2026-12-20T09:30:00.000000+03:00', kisiAd: 'ORN Depo Görevlisi', engel: 'Partisi kullanılmış.' },
  ],
});

test('4827: fazla satırda ve süzgeçte görünür; rozetten hareketler açılır, "Fazla doğru" rozeti kabul edilmişe çevirir; taşma yok', async ({ page, ac }) => {
  let kabul = false;
  const komutlar: unknown[] = [];
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis(kabul) }));
  await page.route('**/api/stok/fazla?*', (r) => r.fulfill({ json: ayrinti(kabul) }));
  await page.route('**/api/stok/fazla/dogru', (r) => { komutlar.push(r.request().postDataJSON()); kabul = true; return r.fulfill({ json: ayrinti(true) }); });
  await ac('/satin-alma/siparisler');
  const satir = page.locator('tbody tr[data-satir]', { hasText: 'SP-ORN-0105' }).first();
  await expect(satir).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /^Fazla olanlar/ }).click();
  await expect(page.locator('tbody tr[data-satir]')).toHaveCount(1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, '.tc-fazla, .tc-fazla-pencere')).toEqual([]);
  const rozet = satir.getByRole('button', { name: /fazla/i });
  await rozet.scrollIntoViewIfNeeded();
  await rozet.click();
  const p = page.getByRole('dialog', { name: 'SP-ORN-0105: fazla' });
  await expect(p.getByRole('list', { name: 'Fazlayı oluşturan kayıtlar' }).getByRole('listitem')).toHaveCount(2);
  await expect(p.getByText('Partisi kullanılmış.')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, '.tc-fazla, .tc-fazla-pencere')).toEqual([]);
  await p.getByLabel('Not (isteğe bağlı)').fill('ORN not');
  await p.getByRole('button', { name: 'Fazla doğru' }).click();
  await expect(p).toHaveCount(0);
  expect(komutlar).toEqual([{ siparisSatirId: 50, fazla: '7', bildirimIdler: [], aciklama: 'ORN not' }]);
  await expect(page.locator('tbody tr[data-satir]', { hasText: 'SP-ORN-0105' }).first().getByText(/kabul edildi/)).toBeVisible();
});

test.describe('yetkisiz: satın alma görevlisi', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test('4827: fazlayı ve kayıtlarını görür, kabul düğmesi ve not alanı yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis(false) }));
    await page.route('**/api/stok/fazla?*', (r) => r.fulfill({ json: ayrinti(false) }));
    await ac('/satin-alma/siparisler');
    const rozet = page.locator('tbody tr[data-satir]', { hasText: 'SP-ORN-0105' }).first().getByRole('button', { name: /fazla/i });
    await expect(rozet).toBeVisible({ timeout: 15_000 });
    await rozet.scrollIntoViewIfNeeded();
    await rozet.click();
    const p = page.getByRole('dialog', { name: 'SP-ORN-0105: fazla' });
    await expect(p.getByRole('list', { name: 'Fazlayı oluşturan kayıtlar' }).getByRole('listitem')).toHaveCount(2);
    await expect(p.getByRole('button', { name: 'Kapat' }).last()).toBeVisible();
    await expect(p.getByRole('button', { name: 'Fazla doğru' })).toHaveCount(0);
    await expect(p.getByLabel('Not (isteğe bağlı)')).toHaveCount(0);
  });
});
