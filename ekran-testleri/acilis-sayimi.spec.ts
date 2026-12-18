import { expect, test } from './ortak.ts';

// 4596 B: açılış sayımı tek ekranı 360, 768 ve 1280'de. Sunucu cevapları tarayıcıda uydurulur (ORN- sentetik); yazma sunucuya gitmez.
// Ölçülen: form alanları ve "Kaydet ve bas" erişilir, kayıt sonrası palet tabloda/kartta görünür, miktar boşalır, sayfa yatay taşmaz.
const OTURUM = {
  id: 943460, depoId: 943461, depoKod: 'ORN-D', depoAd: 'ORN Ana depo', durum: 'acik', belgeId: null, belgeNo: null, acilis: '2026-12-17T09:00:00+03:00',
  acanAd: 'ORN Depocu', bitis: null, bitirenAd: null, iptalZamani: null, iptalEdenAd: null, goruntuSatiri: 0, sayilar: { satir: 0, yazildi: 0, bekliyor: 0, iptal: 0, malzeme: 0, konum: 0 },
  kapsamTur: 'raf', rafId: null, haritaRafId: 943464, rafKod: 'A', konumId: null, konumKod: null, yer: 'Raf A · ORN-D',
};
const satir = (id: number, miktar: string, lot: string | null) => ({
  id, konumId: 943462, konumKod: 'ORN-A-01', malzemeId: 943463, malzemeKod: 'ORN-MLZ-4596', malzemeAd: 'ORN deneme mili', birim: 'kg', lotNo: `LT-94${id}`,
  paletNo: id, miktar, tedarikciPartiNo: lot, dokumNo: null, sertifikaNo: null, sonKullanma: null, durum: 'yazildi', beklemeNedeni: null, kisiAd: 'ORN Depocu',
  zaman: '2026-12-17T09:12:00+03:00',
});

test('açılış sayımı: palet kaydedilir, tabloda görünür, miktar boşalır', async ({ page, ac }) => {
  const satirlar: ReturnType<typeof satir>[] = [];
  await page.route((u) => u.pathname === '/api/stok/acilis-sayimlari', (r) => r.fulfill({ json: { oturumlar: [OTURUM] } }));
  await page.route((u) => u.pathname === `/api/stok/acilis-sayimlari/${OTURUM.id}`, (r) => r.fulfill({ json: { oturum: OTURUM, satirlar: [...satirlar].reverse() } }));
  // 4614: göz kutusu sayımın yerinden arar.
  await page.route((u) => u.pathname === `/api/stok/acilis-sayimlari/${OTURUM.id}/konumlar`, (r) => r.fulfill({ json: { sonuclar: [{ tur: 'konum', konumId: 943462, kod: 'ORN-A-01', ad: null, satirSayisi: 0 }] } }));
  await page.route((u) => u.pathname === '/api/stok/acilis-kartlari', (r) => r.fulfill({ json: { kartlar: [{ id: 943463, kod: 'ORN-MLZ-4596', ad: 'ORN deneme mili', birim: 'kg', tur: 'hammadde', onayBekliyor: false }] } }));
  await page.route((u) => u.pathname === `/api/stok/acilis-sayimlari/${OTURUM.id}/satirlar`, (r) => {
    const g = r.request().postDataJSON() as { miktar: string; tedarikciPartiNo: string | null };
    const s = satir(satirlar.length + 1, g.miktar, g.tedarikciPartiNo);
    satirlar.push(s);
    return r.fulfill({ json: { oturum: OTURUM, satir: s } });
  });
  await ac('/stok/acilis-sayimi');
  const goz = page.getByRole('combobox', { name: /Raf gözü/ });
  await goz.fill('A-01');
  await page.getByRole('listbox', { name: /Raf gözü.* için bulunanlar/ }).getByRole('option', { name: /ORN-A-01/ }).click();
  await page.getByRole('combobox', { name: /Malzeme \(CORE/ }).fill('mil');
  await page.getByRole('listbox', { name: /Malzeme.* için bulunanlar/ }).getByRole('option', { name: /ORN deneme mili/ }).click();
  await page.getByRole('textbox', { name: 'Tedarikçi lotu' }).fill('ORN-L-1');
  const miktar = page.getByRole('textbox', { name: /Miktar/ });
  await miktar.fill('85');
  await page.getByRole('button', { name: 'Kaydet ve bas' }).click();
  await expect(page.getByText('LT-941').first()).toBeVisible();
  await expect(miktar).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Tedarikçi lotu' })).toHaveValue('ORN-L-1');
  const tasma = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(tasma).toBeLessThanOrEqual(1);
});
