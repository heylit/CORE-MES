import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 4661 D1: kayıtlı olmayan firmaya verilmiş (kart öncesi) sipariş Siparişler'de rozetle görünür. Satın almayı yazmayan (müdür: oku ve onayla)
// rozeti görür, "Firmaya bağla" eylemini görmez. Açılış cevabı sentetiktir (ORN-) ve sözleşmeye karşı doğrulanır; yazma uçları çağrılmaz.
test.use({ hesap: 'ornek.mudur' });
const acilis = () => {
  const talepler = structuredClone(TALEPLER) as { teklifler: { firmaId: number | null; tedarikciAdi: string }[] }[];
  const teklif = talepler[0]!.teklifler[0]!;
  teklif.firmaId = null;
  teklif.tedarikciAdi = 'ORN Kayıtsız Tedarik';
  return acilisCevabi.parse({
    kullanici: { id: 3, ad: 'Örnek Müdür' }, talepler, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
  });
};

test.describe('4661 Kayıtsız firmaya verilmiş sipariş, yetkisiz hesap', () => {
  test('müdür rozeti görür, Firmaya bağla yoktur; taşma yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await ac('/satin-alma/siparisler');
    const satir = page.locator('tbody tr, [data-kayit-karti]', { hasText: 'SP-ORN-0105' }).first();
    await expect(satir).toBeVisible({ timeout: 15_000 });
    await expect(satir.getByText('Firma kayıtlı değil')).toBeVisible();
    await expect(page.getByText('Firmaya bağla')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Firmaya bağla/ })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});
