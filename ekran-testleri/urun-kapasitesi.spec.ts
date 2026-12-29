import type { Page } from '@playwright/test';
import type { KapasiteIstasyonu, KapasiteOperasyonu, KapasiteUrunu, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// Planlama, Ürün kapasite planı (kart 5548). Cevap karşılanır, veritabanına yazılmaz. Her test 360, 768 ve 1280 genişlikte koşar. Değerler uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const AYLAR = ['2099-03', '2099-04', '2099-05', '2099-06', '2099-07', '2099-08', '2099-09', '2099-10', '2099-11', '2099-12', '2100-01', '2100-02'];
const PLAN = [180, 180, 200, 200, 200, 160, 220, 220, 220, 200, 200, 180];
const GUN = [21, 22, 20, 21, 23, 15, 22, 20, 21, 22, 20, 20];
const istasyon = (id: number, ad: string, gunlukDk: number, p: Partial<KapasiteIstasyonu> = {}): KapasiteIstasyonu => ({
  id, ad, kaynak: 'makine', kaynakSayisi: 1, takvimsiz: 0, neden: null, gun: GUN, takvimDk: GUN.map((g) => g * gunlukDk), kapasiteDk: GUN.map((g) => g * gunlukDk * 0.85), hizOrani: 1, olcum: null, ...p,
});
const op = (opNo: number, ad: string, istasyonId: number | null, dk: number, adet: number[], p: Partial<KapasiteOperasyonu> = {}): KapasiteOperasyonu => ({
  anahtar: `r${String(opNo)}|${String(istasyonId)}`, opNo, ad, tur: 'rota', istasyonId, fason: false, terminGun: null, dkAdet: dk, ayarDk: 60, cevrimdeParca: 1, birimDk: dk,
  adet, yukDk: adet.map((x) => x * dk + 60), suresizAdet: 0, ...p,
});
const urun = (id: number, kod: string, ad: string, plan: number[], oplar: KapasiteOperasyonu[], p: Partial<KapasiteUrunu> = {}): KapasiteUrunu => ({
  id, kod, ad, emirli: plan.map((x) => Math.min(x, 80)), acilmamis: plan.map((x) => x - Math.min(x, 80)), gecikmis: 0, terminsiz: 0, sonraki: 0, taslak: 0, elleTaslak: 0, rotasizEmir: 0, rotaYok: false,
  altParcali: 0, serbestStok: 12, oplar, ...p,
});
const YARIM = PLAN.map((x) => x / 2);
const CEVAP: UrunKapasitesiCevabi = {
  hesaplanan: '2099-03-01T08:00:00+03:00', buAy: AYLAR[0]!, ilkAy: AYLAR[0]!, aylar: AYLAR, etkinlik: 'hedef', gerceklesenAcik: true, kullanilabilirlik: 0.85, varsayilanOran: false, gizli: [], stokGorunur: true,
  istasyonlar: [istasyon(1, 'ORNEK Torna hattı', 1920, { kaynakSayisi: 2 }), istasyon(2, 'ORNEK 5 eksen freze', 960), istasyon(3, 'ORNEK Çapak alma', 960, { kaynak: 'insan', kaynakSayisi: 2 }), istasyon(4, 'ORNEK Ölçüm', 960)],
  urunler: [
    urun(1, 'ORN-GOVDE-01', 'ORNEK Pompa gövdesi', PLAN, [
      op(10, 'Tornalama', 1, 55, PLAN), op(20, '5 eksen frezeleme', 2, 95, PLAN), op(30, 'Çapak alma', 3, 20, PLAN),
      op(40, 'Kaplama', null, 0, PLAN, { fason: true, terminGun: 7, dkAdet: null, birimDk: null, yukDk: PLAN.map(() => 0) }), op(50, 'Son ölçüm', 4, 15, PLAN),
    ], { gecikmis: 20, taslak: 40 }),
    urun(2, 'ORN-KAPAK-02', 'ORNEK Kapak', YARIM, [op(10, 'Tornalama', 1, 30, YARIM), op(20, 'Frezeleme', 2, 40, YARIM)]),
    urun(3, 'ORN-MIL-03', 'ORNEK Mil', YARIM, [op(10, 'Tornalama', 1, 25, YARIM), op(20, 'Taşlama', null, 0, YARIM.map(() => 0), { suresizAdet: 600, dkAdet: null, birimDk: null, istasyonId: 4 })]),
  ],
};
async function kur(page: Page): Promise<string[]> {
  const istekler: string[] = [];
  await page.route('**/api/plan/urun-kapasitesi*', (r) => { istekler.push(new URL(r.request().url()).search); return r.fulfill({ json: CEVAP }); });
  return istekler;
}
const tasmaz = async (page: Page) => { expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0); };

test('Ürün kapasite planı: yetişmeyen ürün, darboğaz, operasyonun hesabı; sayfa yana taşmaz', async ({ page, ac }) => {
  await kur(page); await ac('/plan/urun-kapasitesi');
  const sonuc = page.getByRole('region', { name: 'Sonuç' });
  await expect(sonuc.getByRole('heading')).toContainText('eksik kalır');
  await expect(sonuc).toContainText('ORNEK 5 eksen freze');
  await tasmaz(page);
  await page.getByRole('button', { name: /OP 20/ }).click();
  await expect(page.getByRole('rowheader', { name: 'Tezgâhın toplam saati' })).toBeVisible();
  await expect(page.getByText('Dönüş 7 gün; firmanın adet sınırı bilinmiyor')).toBeAttached();
  await tasmaz(page);
  // Ayrıntı açılınca satır başlığı dar ekranda da kesilmeden durur ve basılacak alan en az 44 pikseldir.
  expect((await page.getByRole('button', { name: /OP 30/ }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('Ürün kapasite planı: ürün ve dönem adreste kalır; süresi olmayan operasyonda "yetişir" yazmaz', async ({ page, ac }) => {
  const istekler = await kur(page); await ac('/plan/urun-kapasitesi?urun=3');
  await expect(page.getByRole('region', { name: 'Sonuç' })).toContainText('ORN-MIL-03');
  await expect(page.getByText(/OP 20 Taşlama: süresi yok, 600 adedin yükü sayılmadı/)).toBeVisible();
  await expect(page.getByText('Her ay yetişir')).toHaveCount(0);
  await page.getByRole('button', { name: '3 ay ileri' }).click();
  await expect.poll(() => istekler.at(-1)).toBe('?ilkAy=2099-06');
  await expect(page).toHaveURL(/urun=3&ilkAy=2099-06/);
  await tasmaz(page);
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('Ürün kapasite planı: planlamayı okuyamayan kişi sayfayı görmez, sunucu da vermez', async ({ page, ac }) => {
    await ac('/plan/urun-kapasitesi');
    await expect(page.getByText('Bu bölümü görme yetkiniz yok.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Rota ve aylar' })).toHaveCount(0);
    expect((await page.request.get('/api/plan/urun-kapasitesi')).status()).toBe(403);
  });
});
