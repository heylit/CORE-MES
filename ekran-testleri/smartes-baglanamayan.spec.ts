import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4622 D2: SmartES > Üretim sayıları; alınmış emrin adıma bağlanamayan satırı rozet ve nedenle, üstte bütün listedeki sayı.
// Liste sahte cevapla gelir; kodlar uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const satir = (id: number, no: string, op: string | null, baglanamadi: string | null, onay: string | null) => ({
  smartesId: id, isEmriNo: no, erpId: null, istasyonKodu: 'ORN-IST-2', operasyonKodu: op, makineKodu: 'ORN-CNC-02', stokNo: 'ORN-PRC-2',
  saglam: 12, red: 0, makineSaglam: 12, makineRed: 0, baslangic: '2026-12-19T06:10:00.000Z', bitis: '2026-12-19T09:40:00.000Z',
  sonOkuma: '2026-12-19T10:00:00.000Z', onay, baglanamadi,
});
const CEVAP = {
  toplam: 4, sayfa: 1, sayfaBoyu: 50, baglanamayan: 3,
  satirlar: [satir(1, 'ORN-IE-72', null, 'kod-yok', null), satir(2, 'ORN-IE-72', 'ORN55', 'kod-tutmuyor', null), satir(3, 'ORN-IE-73', 'ORN20', 'belirsiz', null), satir(4, 'ORN-IE-74', 'ORN10', null, 'bekliyor')],
};

for (const buyuk of [false, true]) {
  test(`Üretim sayıları: bağlanamayan bandı ve satır nedeni görünür, yana taşmaz${buyuk ? ' (%130)' : ''}`, async ({ page, ac, ag }, bilgi) => {
    if (buyuk && bilgi.project.name !== 'g360') test.skip();
    if (buyuk) await yazi130(page);
    await page.route(/\/api\/smartes\/is-emri-durumlari(\?.*)?$/, (r) => r.fulfill({ json: CEVAP }));
    await ac('/smartes/is-emri-durumlari');
    await expect(page.getByText('3 okuma adıma bağlanmadı')).toBeVisible();
    await expect(page.getByText('Okumada operasyon kodu yok')).toBeVisible();
    await expect(page.getByText('Kod emrin adımlarında yok')).toBeVisible();
    await expect(page.getByText('Kod birden çok adımda')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
}
