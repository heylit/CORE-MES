import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4206 D1a: PPAP dosyasında öğe seçilince o adımın gerçek verisi (1 balon listesi, 8 MSA, 14 numuneler) ayrıntıda tablo olarak görünür.
// Üç genişlikte yatay taşma yok, yazma yok. Cevap sahte veridir (ORN-).
const oge = (n: number, ek: Record<string, unknown> = {}) => ({
  oge: n, ad: `ORN- öğe ${String(n)}`, gerek: n === 15 || n === 16 ? 'sakla' : 'gonder', kaynak: 'elle', durum: null, ozet: null, yol: null,
  elleDurum: null, musteriGeregi: null, aciklama: null, guncelleyenAd: null, guncelleme: null, ...ek,
});
const DOSYA = {
  dosya: {
    id: 7, resimId: 3, malzemeNo: 40, parcaKodu: 'ORN-001', parcaAdi: 'ORN- Flanş', revizyon: 'B', seviye: 3, neden: 'yeni-parca', pswDurumu: 'hazirlaniyor',
    acilis: '2026-11-30T07:30:00.000Z', aciklama: null, acanAd: 'Deneme Mühendis', surum: 4, kapali: false, gonderilecek: 16, hazir: 2,
  },
  ogeler: Array.from({ length: 18 }, (_, i) => {
    const n = i + 1;
    if (n === 1) return oge(1, { ad: 'Tasarım kaydı (balonlu resim)', kaynak: 'resim', durum: 'tamam', ozet: 'Rev B, 3 balon' });
    if (n === 8) return oge(8, { ad: 'Ölçüm sistemi analizi (MSA)', kaynak: 'msa', durum: 'bekliyor', ozet: '2 çalışma, 1 ölçümü eksik' });
    if (n === 14) return oge(14, { ad: 'Örnek parçalar' });
    if (n === 5) return oge(5, { ad: 'Proses akış şeması', kaynak: 'proses', durum: 'tamam', ozet: 'Rota Rev B' });
    if (n === 6) return oge(6, { ad: 'PFMEA', kaynak: 'pfmea', durum: 'bekliyor', ozet: 'Yayın yok' });
    if (n === 16) return oge(16, { ad: 'Kontrol aparatları', kaynak: 'proses' });
    if (n === 10) return oge(10, { ad: 'Malzeme ve performans test kayıtları' });
    if (n === 7) return oge(7, { ad: 'Kontrol planı' });
    if (n === 9) return oge(9, { ad: 'Boyutsal sonuçlar' });
    if (n === 11) return oge(11, { ad: 'İlk proses çalışmaları (Cpk)' });
    return oge(n);
  }),
};
const ICERIK: Record<number, unknown> = {
  1: { tur: 'resim', resimId: 3, revizyon: 'B', balonlar: [
    { no: 1, nominal: 'Ø10', tolerans: null, alt: '9.95', ust: '10.05', tur: null, kritik: false, sinif: 'CC' },
    { no: 2, nominal: 'Ra 1,6', tolerans: null, alt: null, ust: '1.6', tur: 'Yüzey', kritik: true, sinif: null },
    { no: 3, nominal: '45°', tolerans: '±0,5°', alt: null, ust: null, tur: null, kritik: false, sinif: 'SC' },
  ] },
  8: { tur: 'msa', calismalar: [
    { id: 21, balonNo: 1, olcu: 'Ø10', alet: 'ORN- mikrometre 0-25', yuzdeGrr: 12.5, yuzdeGrrTolerans: 8.25, ndc: 7, durum: 'yeterli', guncellendi: '2026-11-28T08:00:00.000Z' },
    { id: 23, balonNo: 3, olcu: '45°', alet: 'ORN- açı ölçer', yuzdeGrr: 21.4, yuzdeGrrTolerans: null, ndc: 4, durum: 'sartli', guncellendi: '2026-11-28T09:00:00.000Z' },
    { id: 22, balonNo: 4, olcu: null, alet: null, yuzdeGrr: null, yuzdeGrrTolerans: null, ndc: null, durum: null, guncellendi: '2026-11-29T08:00:00.000Z' },
  ] },
  7: { tur: 'kontrol-plani', kapali: false, seciliRevizyon: 2, secim: { secenAd: 'Deneme Mühendis', secildi: '2026-12-01T08:00:00.000Z' }, yayinlar: [
    { revizyon: 3, resimId: 3, cizimRevizyonu: 'B', asama: 'seri', yayin: '2026-12-02T08:00:00.000Z' },
    { revizyon: 2, resimId: 3, cizimRevizyonu: 'B', asama: 'on_seri', yayin: '2026-11-20T08:00:00.000Z' },
    { revizyon: 1, resimId: 2, cizimRevizyonu: 'A', asama: 'prototip', yayin: '2026-10-02T08:00:00.000Z' },
  ] },
  9: { tur: 'boyutsal', kapali: false, secili: [31], secim: { secenAd: 'Deneme Mühendis', secildi: '2026-12-01T08:00:00.000Z' }, numuneler: [
    { id: 31, emirNo: 'ORN-UE-0042', opNo: 10, neden: 'İlk parça', balonSayisi: 3, parcaSayisi: 5, karar: 'onay', istendi: '2026-11-27T08:00:00.000Z' },
    { id: 32, emirNo: 'ORN-UE-0043', opNo: 20, neden: 'Periyodik kontrol', balonSayisi: 1, parcaSayisi: null, karar: null, istendi: '2026-11-26T08:00:00.000Z' },
  ], olcumler: [
    { numuneId: 31, balonNo: 1, nominal: 'Ø10', tolerans: null, alt: '9.95', ust: '10.05', deger: '10.02', nitel: null, uygun: true, zaman: '2026-11-27T09:00:00.000Z' },
    { numuneId: 31, balonNo: 2, nominal: 'Ra 1,6', tolerans: null, alt: null, ust: '1.6', deger: '1.8', nitel: null, uygun: false, zaman: '2026-11-27T09:00:00.000Z' },
    { numuneId: 31, balonNo: 3, nominal: '45°', tolerans: '±0,5°', alt: null, ust: null, deger: null, nitel: 'gecer', uygun: true, zaman: '2026-11-27T09:00:00.000Z' },
  ] },
  11: { tur: 'yeterlilik', esikler: { ppkEnAz: 1.33, enAzOlcum: 3 }, balonlar: [
    { no: 1, nominal: 'Ø10', tolerans: null, alt: '9.95', ust: '10.05', tur: null, kritik: false, sinif: 'CC' },
    { no: 2, nominal: 'Ra 1,6', tolerans: null, alt: null, ust: '1.6', tur: 'Yüzey', kritik: true, sinif: null },
    { no: 3, nominal: '45°', tolerans: '±0,5°', alt: null, ust: null, tur: null, kritik: false, sinif: 'SC' },
  ], olcumler: [
    { no: 1, degerler: [10, 10.01, 9.99, 10, 10.01, 10.02, 9.98], emirSayisi: 3, ilk: '2026-11-20T08:00:00.000Z', son: '2026-11-27T08:00:00.000Z', kirpildi: false },
    { no: 2, degerler: [1.1, 1.2, 1.15], emirSayisi: 1, ilk: '2026-11-20T08:00:00.000Z', son: '2026-11-27T08:00:00.000Z', kirpildi: false },
    { no: 3, degerler: [], emirSayisi: 0, ilk: null, son: null, kirpildi: false },
  ] },
  // 4206 D2a: 5 rota adımları, 6 PFMEA taslağı, 16 ölçü aletleri ve bağlama.
  5: { tur: 'akis', bagli: true, rotaRevizyonu: 'B', adimlar: [
    { opNo: 10, ad: 'ORN- CNC torna ön işleme', fason: false, tezgah: 'ORN-T1', olusan: 2, kontrolEdilen: 2 },
    { opNo: 20, ad: 'ORN- freze son işleme', fason: false, tezgah: 'ORN-F2', olusan: 1, kontrolEdilen: 3 },
    { opNo: 30, ad: 'ORN- çinko kaplama', fason: true, tezgah: null, olusan: null, kontrolEdilen: null },
  ] },
  6: { tur: 'pfmea', bagli: true, pfmea: { yayinliRevizyon: null, zincirler: [
    { zincirNo: 1, opNo: 10, balonNo: 1, hataTuru: 'ORN- çap büyük', etki: null, siddet: 8, neden: 'ORN- takım aşınması', onleme: 'ORN- takım ömrü sayacı', tespit: 'ORN- ilk parça ölçümü', oncelik: 'yuksek' },
    { zincirNo: 2, opNo: 20, balonNo: 2, hataTuru: 'ORN- yüzey pürüzlü', etki: null, siddet: 5, neden: 'ORN- ilerleme yüksek', onleme: null, tespit: 'ORN- profilometre', oncelik: 'orta' },
    { zincirNo: 3, opNo: 30, balonNo: null, hataTuru: 'ORN- kaplama kalınlığı düşük', etki: null, siddet: 6, neden: null, onleme: null, tespit: null, oncelik: null },
  ] } },
  16: { tur: 'aparat', aletler: [
    { alet: 'ORN- açı ölçer', balonlar: [3], kalibrasyon: { eslesme: 'yok' } },
    { alet: 'ORN- mikrometre 0-25', balonlar: [1], kalibrasyon: { eslesme: 'alet', no: 'ORN-MK-0025', durum: 'yaklasan', vade: '2026-12-20' } },
    { alet: 'ORN- kumpas', balonlar: [4, 5], kalibrasyon: { eslesme: 'tur', toplam: 4, gecerli: 3 } },
  ], aletsiz: [2], balonSayisi: 5, baglama: { durum: 'tamam', ozet: 'ORN- 2 bağlama aparatı tanımlı' } },
  // 4206 D2b-2b: 2 değişiklik kayıtları; uzun başlık dar ekranda taşma denetimi.
  2: { tur: 'degisiklik', bagli: true, toplam: 51, kayitlar: [
    { tur: 'emir', no: 'ECO-0041', baslik: 'ORN- Ø45 yatak yerinin toleransı h6 yerine g6, yüzey pürüzlülüğü Ra 0,8 ve ilk parça onayı', sinif: 'D2', durum: 'uygulamada', acilis: '2026-11-10T08:00:00.000Z', kapanis: null },
    { tur: 'emir', no: 'ECO-0038', baslik: 'ORN- pah ölçüsü', sinif: 'P2', durum: 'kapandi', acilis: '2026-10-02T08:00:00.000Z', kapanis: '2026-10-20' },
    { tur: 'talep', no: 'ECR-0102', baslik: 'ORN- kaplama kalınlığı', sinif: null, durum: 'analizde', acilis: '2026-12-01T09:00:00.000Z', kapanis: null },
  ] },
  // 4206 D2b-2a: 10 malzeme partileri (öğe 9 numunelerinin emirleri); uzun malzeme adı dar ekranda taşma denetimi.
  10: { tur: 'malzeme', numuneSayisi: 3, emirSayisi: 2, partisizSarf: 1, satirlar: [
    { emirNo: 'UE-000041', malzemeKodu: 'ORN-HM-0012', malzemeAdi: 'ORN- 42CrMo4 soğuk çekme yuvarlak çubuk Ø45', lotNo: 'LT-000107', tedarikciPartiNo: null, dokumNo: 'ORN-D-7781', sertifikaNo: 'ORN-3.1-5520', miktar: '3.000', birim: 'kg',
      partiId: 107, belgeSayisi: 2, belgeler: [{ belgeId: 51, ad: 'ORN- Malzeme sertifikası EN 10204 3.1 döküm ORN-D-7781.pdf', revKodu: 'B' }, { belgeId: 52, ad: 'ORN- Kimyasal analiz.pdf', revKodu: null }] },
    { emirNo: 'UE-000042', malzemeKodu: 'ORN-HM-0012', malzemeAdi: 'ORN- 42CrMo4 soğuk çekme yuvarlak çubuk Ø45', lotNo: 'LT-000108', tedarikciPartiNo: 'ORN-T-B', dokumNo: null, sertifikaNo: null, miktar: '2.000', birim: 'kg', partiId: 108, belgeSayisi: 0, belgeler: [] },
  ] },
  // 4206 D2c: ek öğesi 3'te iki kanıt dosyası (biri uzun adlı: dar ekranda taşma denetimi).
  3: { tur: 'ek', kapali: false, ekler: [
    { ozet: 'a'.repeat(64), ad: 'ORN- müşteri mühendislik onayı rev B imzalı tarama dosyası.pdf', boyut: 248_000, tur: 'pdf', ekleyenAd: 'Deneme Mühendis', zaman: '2026-12-01T08:00:00.000Z' },
    { ozet: 'b'.repeat(64), ad: 'ORN- onay e-postasi.png', boyut: 1_400_000, tur: 'png', ekleyenAd: 'Deneme Kalite', zaman: '2026-12-02T08:00:00.000Z' },
  ] },
  14: { tur: 'numune', numuneler: [
    { id: 31, emirNo: 'ORN-UE-0042', opNo: 10, neden: 'İlk parça', balonSayisi: 3, parcaSayisi: 5, karar: 'onay', istendi: '2026-11-27T08:00:00.000Z' },
    { id: 32, emirNo: null, opNo: 20, neden: 'Periyodik kontrol', balonSayisi: 1, parcaSayisi: null, karar: null, istendi: '2026-11-26T08:00:00.000Z' },
  ] },
};

async function sahte(page: Page): Promise<void> {
  await page.route(/\/api\/kalite-merkezi\/ppap(\?.*)?$/, (r) => r.fulfill({ json: { dosyalar: [DOSYA.dosya] } }));
  await page.route('**/api/kalite-merkezi/ppap/7', (r) => r.fulfill({ json: DOSYA }));
  await page.route(/\/api\/kalite-merkezi\/ppap\/7\/ogeler\/\d+\/icerik$/, (r) => {
    const n = Number(/ogeler\/(\d+)\//.exec(r.request().url())?.[1]);
    return r.fulfill({ json: { icerik: ICERIK[n] ?? { tur: 'yok' } } });
  });
  await page.route('**/api/kalite-merkezi/ppap/7/paketler', (r) => r.fulfill({ json: { paketler: [] } }));
}

// 4206 D3a: paket şeridi. Hazırlama sürümle yazar; cevap güncel listedir (yeniden eskiye). Uzun hazırlayan adı dar ekranda taşma denetimi.
async function paketSahte(page: Page, yazmalar: unknown[], bekle?: Promise<void>): Promise<void> {
  const paketler: Record<string, unknown>[] = [
    { no: 1, hazirlayanAd: 'ORN- Deneme Mühendis', hazirlama: '2026-12-05T08:00:00.000Z', pdfOzeti: null, hazirlayanUnvan: null, onaylayanAd: null, onaylayanUnvan: null, onaylandi: null, gonderenAd: null, gonderme: null, musteriKarari: null, musteriKararNotu: null, kararVerenAd: null, kararZamani: null, musteriPswVar: false },
  ];
  await page.route('**/api/kalite-merkezi/ppap/7/paketler', async (r) => {
    if (r.request().method() === 'POST') {
      if (bekle !== undefined) await bekle;
      yazmalar.push(r.request().postDataJSON());
      paketler.unshift({ no: paketler.length + 1, hazirlayanAd: 'ORN- Uzun Adlı Kalite Planlama Mühendisi', hazirlama: '2026-12-06T11:05:00.000Z', pdfOzeti: null, hazirlayanUnvan: null, onaylayanAd: null, onaylayanUnvan: null, onaylandi: null, gonderenAd: null, gonderme: null, musteriKarari: null, musteriKararNotu: null, kararVerenAd: null, kararZamani: null, musteriPswVar: false });
    }
    return r.fulfill({ json: { paketler } });
  });
}

test.use({ hesap: 'ornek.yonetici' });
test('PPAP öğe ayrıntısında balon listesi, MSA ve numuneler tablo olarak görünür; taşma yok, yazma yok', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const nav = page.getByRole('navigation', { name: 'PPAP öğeleri' });
  await expect(nav).toBeVisible();
  const genis = (page.viewportSize()?.width ?? 0) >= 768;
  const sec = async (ad: string) => {
    if (!genis && await page.getByRole('button', { name: 'Öğeler' }).isVisible()) await page.getByRole('button', { name: 'Öğeler' }).click();
    await nav.getByText(ad).click();
  };
  await sec('Tasarım kaydı (balonlu resim)');
  const balon = page.getByRole('table', { name: 'Balon listesi' });
  await expect(balon).toBeVisible();
  await expect(balon.getByText('9,95 – 10,05')).toBeVisible();
  await expect(balon.getByText('≤ 1,6')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (balon listesi)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-balon.png'), fullPage: true });
  await sec('Ölçüm sistemi analizi (MSA)');
  const msa = page.getByRole('table', { name: 'MSA çalışmaları' });
  await expect(msa.getByText('Değerlendirilmedi')).toBeVisible();
  await expect(msa.getByText('Balon kaldırıldı')).toBeVisible();
  // %GRR tabanı satırda yazılır: toleranslı çalışma "tolerans", toleranssız "toplam".
  await expect(msa.getByRole('row', { name: /Ø10/ })).toContainText('8,25 tolerans');
  await expect(msa.getByRole('row', { name: /45°/ })).toContainText('21,40 toplam');
  expect((await tasmaOlc(page)).belge, 'yatay taşma (MSA)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-msa.png'), fullPage: true });
  await sec('Örnek parçalar');
  const numune = page.getByRole('table', { name: 'Numuneler' });
  await expect(numune.getByText('ORN-UE-0042')).toBeVisible();
  await expect(numune.getByText('Kararsız')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (numuneler)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-numune.png'), fullPage: true });
  await sec('ORN- öğe 18');
  await expect(page.getByRole('heading', { name: '18. ORN- öğe 18' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Öğenin verisi' })).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'yazma yok').toEqual([]);
});

// 4206 D1b: 7 kontrol planı yayınları (pakete girecek yayın, daha yeni yayın uyarısı), 9 numune seçimi ve seçilenin ölçümleri, 11 Cpk tablosu.
// Seçim yalnız seçim ucuna, dosyanın sürümüyle gider; gönderilen dosyada seçim kapalıdır.
test('PPAP 7, 9, 11: yayın ve numune seçimi sürümle yazılır, ölçümler ve Cpk tablosu görünür; gönderilen dosyada seçim yok; taşma yok', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  const secimler: unknown[] = [];
  await page.route(/\/api\/kalite-merkezi\/ppap\/7\/ogeler\/\d+\/secim$/, (r) => {
    const n = Number(/ogeler\/(\d+)\//.exec(r.request().url())?.[1]);
    secimler.push({ oge: n, govde: r.request().postDataJSON() as unknown });
    return r.fulfill({ json: { icerik: ICERIK[n] } });
  });
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const nav = page.getByRole('navigation', { name: 'PPAP öğeleri' });
  const genis = (page.viewportSize()?.width ?? 0) >= 768;
  const sec = async (ad: string) => {
    if (!genis && await page.getByRole('button', { name: 'Öğeler' }).isVisible()) await page.getByRole('button', { name: 'Öğeler' }).click();
    await nav.getByText(ad, { exact: true }).click();
  };
  await sec('Kontrol planı');
  const yayin = page.getByRole('table', { name: 'Kontrol planı yayınları' });
  await expect(yayin.getByText('Pakete girecek')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Daha yeni yayın var (Rev 3)' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (kontrol planı)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-kontrol-plani.png'), fullPage: true });
  await yayin.getByRole('button', { name: 'Pakete al' }).first().click();
  await expect.poll(() => secimler).toEqual([{ oge: 7, govde: { kayitlar: [3], surum: 4 } }]);

  await sec('Boyutsal sonuçlar');
  const olcum = page.getByRole('table', { name: 'Boyutsal sonuçlar' });
  // Durumu elle verilen ama verisi gösterilen öğe "kaynağı yok" demez.
  await expect(page.getByText('Veri sistemden gösterilir; durumu inceleyip elle işaretleyin.')).toBeVisible();
  await expect(page.getByText(/sistemde kaynağı yok/)).toHaveCount(0);
  await expect(olcum.getByText('Uygun değil')).toBeVisible();
  await expect(olcum.getByText('Geçer')).toBeVisible();
  await page.getByRole('table', { name: 'Numuneler' }).getByLabel('Numune ORN-UE-0043 op 20 pakete al').check();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (boyutsal)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-boyutsal.png'), fullPage: true });
  await page.getByRole('button', { name: 'Seçimi kaydet' }).click();
  await expect.poll(() => secimler.length).toBe(2);
  expect(secimler[1]).toEqual({ oge: 9, govde: { kayitlar: [31, 32], surum: 4 } });

  await sec('İlk proses çalışmaları (Cpk)');
  const yt = page.getByRole('table', { name: 'İlk proses çalışmaları' });
  await expect(yt.getByText('Sınır yok')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (Cpk)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-cpk.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
});

test('PPAP 7 ve 9: gönderilen dosyada seçim düğmesi ve işaret kutusu yok', async ({ page, ac }) => {
  await sahte(page);
  const gonderilen = { ...DOSYA, dosya: { ...DOSYA.dosya, pswDurumu: 'gonderildi' } };
  await page.route('**/api/kalite-merkezi/ppap/7', (r) => r.fulfill({ json: gonderilen }));
  await page.route(/\/api\/kalite-merkezi\/ppap\/7\/ogeler\/(7|9)\/icerik$/, (r) => {
    const n = Number(/ogeler\/(\d+)\//.exec(r.request().url())?.[1]);
    return r.fulfill({ json: { icerik: { ...(ICERIK[n] as object), kapali: true } } });
  });
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const nav = page.getByRole('navigation', { name: 'PPAP öğeleri' });
  const genis = (page.viewportSize()?.width ?? 0) >= 768;
  const sec = async (ad: string) => {
    if (!genis && await page.getByRole('button', { name: 'Öğeler' }).isVisible()) await page.getByRole('button', { name: 'Öğeler' }).click();
    await nav.getByText(ad, { exact: true }).click();
  };
  await sec('Kontrol planı');
  await expect(page.getByRole('table', { name: 'Kontrol planı yayınları' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pakete al' })).toHaveCount(0);
  await sec('Boyutsal sonuçlar');
  await expect(page.getByRole('table', { name: 'Numuneler' })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByText('Gönderilen ya da kapanan dosyada seçim değişmez.')).toBeVisible();
});

// 4206 D2a: 5 proses akışı, 6 PFMEA, 16 ölçü aletleri ve bağlama; okuma, yazma yok.
test('PPAP 5, 6, 10, 16: rota adımları, PFMEA zincirleri, malzeme partileri ve ölçü aletleri tablo olarak görünür; taşma yok, yazma yok', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const nav = page.getByRole('navigation', { name: 'PPAP öğeleri' });
  await expect(nav).toBeVisible();
  const genis = (page.viewportSize()?.width ?? 0) >= 768;
  const sec = async (ad: string) => {
    if (!genis && await page.getByRole('button', { name: 'Öğeler' }).isVisible()) await page.getByRole('button', { name: 'Öğeler' }).click();
    await nav.getByText(ad, { exact: true }).click();
  };
  await sec('Proses akış şeması');
  const akis = page.getByRole('table', { name: 'Proses akışı' });
  await expect(akis.getByText('ORN- çinko kaplama')).toBeVisible();
  await expect(akis.getByText('Fason')).toBeVisible();
  await expect(page.getByText('Rota Rev B · 3 operasyon')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (akış)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-akis.png'), fullPage: true });
  await sec('PFMEA');
  const pfmea = page.getByRole('table', { name: 'PFMEA zincirleri' });
  await expect(pfmea.getByText('ORN- çap büyük')).toBeVisible();
  await expect(pfmea.getByText('Yüksek', { exact: true })).toBeVisible();
  await expect(page.getByText('Taslak', { exact: true })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (PFMEA)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-pfmea.png'), fullPage: true });
  await sec('Malzeme ve performans test kayıtları');
  const malzeme = page.getByRole('table', { name: 'Malzeme partileri' });
  await expect(malzeme.getByText('ORN-3.1-5520')).toBeVisible();
  // Sarf tr-TR biçimi ve birimiyle: "3.000" üç bin okunurdu.
  await expect(malzeme.getByText('3 kg', { exact: true })).toBeVisible();
  await expect(malzeme.getByText('3.000')).toHaveCount(0);
  // Kart kipinde kısa alanlar iki sütun: yer varsa emir ile lot, tedarikçi partisi ile döküm aynı satırda; malzeme tam satır.
  const ilk = malzeme.getByRole('row').nth(1);
  if (await page.locator('.km-ppap-malzeme [data-kip="kart"]').count() > 0 && ((await ilk.boundingBox())?.width ?? 0) >= 480) {
    const y = async (b: string) => Math.round((await ilk.locator(`td[data-baslik="${b}"]`).boundingBox())?.y ?? -1);
    expect(await y('Lot'), 'emir ve lot yan yana').toBe(await y('Emir'));
    expect(await y('Döküm no'), 'tedarikçi partisi ve döküm yan yana').toBe(await y('Tedarikçi parti'));
  }
  await expect(page.getByText('Numunelerin emirlerine sarf edilen partiler; fason ve yarı mamul belgeleri dahil değil. 3 numune, 2 emir.')).toBeVisible();
  await expect(page.getByText('Partisi olmayan sarf: 1 satır (listede yok).')).toBeVisible();
  // 4206 D2b-2c: sertifika dosyası Stok'un parti belge ucundan yeni sekmede; uzun ad hücresinden taşmaz.
  const sertifika = malzeme.getByRole('link', { name: 'ORN- Malzeme sertifikası EN 10204 3.1 döküm ORN-D-7781.pdf (Rev B)' });
  await expect(sertifika).toBeVisible();
  await expect(sertifika).toHaveAttribute('href', '/api/stok/partiler/107/belgeler/51');
  await expect(sertifika).toHaveAttribute('target', '_blank');
  await expect(malzeme.getByRole('link', { name: 'ORN- Kimyasal analiz.pdf' })).toHaveAttribute('href', '/api/stok/partiler/107/belgeler/52');
  // Uzun ad satır kırar: bağlantıdan sayfa gövdesine kadar hiçbir kutu yatay kaymaz (tablo kabı dahil).
  expect(await sertifika.evaluate((a) => {
    const tasan: string[] = [];
    for (let e = a.parentElement; e !== null && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1) tasan.push(`${e.tagName}.${e.className}`);
    return tasan;
  }), 'sertifika bağlantısı kabını kaydırmaz').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma (malzeme)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-malzeme.png'), fullPage: true });
  await sec('Kontrol aparatları');
  const alet = page.getByRole('table', { name: 'Ölçü aletleri' });
  await expect(alet.getByText('ORN- mikrometre 0-25')).toBeVisible();
  // 4206 D2b: Kalibrasyon sütunu (sahte cevap; eşleme kuralı sunucu testinde PPAP-17/19).
  await expect(alet.getByText('Vadesi yaklaşıyor')).toBeVisible();
  await expect(alet.getByText('ORN-MK-0025', { exact: true })).toBeVisible();
  await expect(alet.getByText('vade 20.12.2026', { exact: true })).toBeVisible();
  await expect(alet.getByText('3/4 alet geçerli')).toBeVisible();
  await expect(alet.getByText('Kayıtlı alet değil')).toBeVisible();
  await expect(page.getByText('Aleti yazılmamış: 1 balon (no 2)')).toBeVisible();
  await expect(page.getByText('ORN- 2 bağlama aparatı tanımlı')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (aparat)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-aparat.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'yazma yok').toEqual([]);
});

// 4206 D2b-2b: öğe 2 değişiklik kayıtları tablo; sınır notu; değişiklik okuyamayana yalnız toplam. Üç genişlikte taşma yok.
test('PPAP 2 değişiklik kayıtları: tablo, durum adı, sınır notu; okuyamayana yalnız toplam; taşma yok', async ({ page, ac }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const sec = async () => {
    if (await page.getByRole('button', { name: 'Öğeler' }).isVisible()) await page.getByRole('button', { name: 'Öğeler' }).click();
    await page.getByRole('navigation', { name: 'PPAP öğeleri' }).getByText('ORN- öğe 2', { exact: true }).click();
  };
  await sec();
  const t = page.getByRole('table', { name: 'Değişiklik kayıtları' });
  await expect(t.getByText('ECO-0041')).toBeVisible();
  await expect(t.getByText('Uygulama ve ilk parça')).toBeVisible();
  await expect(t.getByText('Etki analizi')).toBeVisible();
  await expect(t.getByText('20.10.2026')).toBeVisible();
  await expect(page.getByText(/Son 3 gösteriliyor \(toplam 51\)\./)).toBeVisible();
  expect(await t.getByText(/^ORN- Ø45 yatak yerinin/).evaluate((e) => {
    const tasan: string[] = [];
    for (let x = e.parentElement; x !== null && x !== document.body; x = x.parentElement) if (x.scrollWidth > x.clientWidth + 1) tasan.push(`${x.tagName}.${x.className}`);
    return tasan;
  }), 'uzun başlık kabını kaydırmaz').toEqual([]);
  // Kart kipinde `kartTamSatir` düz metin hücresi: metin başlığın yanında değil altında, hücrenin sol kenarından başlar.
  expect(await t.getByText(/^ORN- Ø45 yatak yerinin/).evaluate((e) => {
    if (e.closest('[data-kip="kart"]') === null) return 0;
    const metin = [...e.childNodes].find((n) => n.nodeType === Node.TEXT_NODE);
    if (metin === undefined) return -1;
    const r = document.createRange();
    r.selectNodeContents(metin);
    const sol = e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft);
    return Math.round((r.getClientRects()[0]?.left ?? -1) - sol);
  }), 'kart kipinde düz metin başlığın altında').toBe(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma (değişiklik)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-degisiklik.png'), fullPage: true });
  await page.route(/\/api\/kalite-merkezi\/ppap\/7\/ogeler\/2\/icerik$/, (r) => r.fulfill({ json: { icerik: { tur: 'degisiklik', bagli: true, toplam: 51 } } }));
  await page.reload();
  await page.getByText('PPAP-7').first().click();
  await sec();
  await expect(page.getByText('51 değişiklik kaydı; ayrıntıyı değişiklik okuma izni olan görür.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Değişiklik kayıtları' })).toHaveCount(0);
});

// 4206 D2b-2c: stok okuma izni olmayana sunucu belge adı göndermez; ekranda yalnız sayı, bağlantı yok.
test('PPAP 10 sertifika dosyası: stok okuyamayan yalnız belge sayısını görür', async ({ page, ac }) => {
  await sahte(page);
  const on = ICERIK[10] as { satirlar: Record<string, unknown>[] };
  await page.route(/\/api\/kalite-merkezi\/ppap\/7\/ogeler\/10\/icerik$/, (r) => r.fulfill({ json: { icerik: { ...on, satirlar: on.satirlar.map(({ belgeler: _b, ...x }) => x) } } }));
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  if (await page.getByRole('button', { name: 'Öğeler' }).isVisible()) await page.getByRole('button', { name: 'Öğeler' }).click();
  await page.getByRole('navigation', { name: 'PPAP öğeleri' }).getByText('Malzeme ve performans test kayıtları', { exact: true }).click();
  const malzeme = page.getByRole('table', { name: 'Malzeme partileri' });
  await expect(malzeme.getByText('(stok izni gerekir)', { exact: true })).toBeVisible();
  await expect(malzeme.getByText(/^2 belge/).first()).toHaveText('2 belge (stok izni gerekir)');
  await expect(malzeme.getByRole('link')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
});

// 4206 D2b: 360 %130'da kalibrasyon rozeti metni kutusundan taşmaz, vade tarihi tek satırda kalır.
test.describe('PPAP 16 dar ekran büyük yazı', () => {
  test.use({ viewport: { width: 360, height: 800 } });
  test('kalibrasyon rozeti taşmaz, vade bölünmez', async ({ page, ac }) => {
    await sahte(page);
    await yazi130(page);
    await ac('/kalite-merkezi/ppap');
    await page.getByText('PPAP-7').first().click();
    if (await page.getByRole('button', { name: 'Öğeler' }).isVisible()) await page.getByRole('button', { name: 'Öğeler' }).click();
    await page.getByRole('navigation', { name: 'PPAP öğeleri' }).getByText('Kontrol aparatları', { exact: true }).click();
    const rozet = page.locator('.km-ppap-kalibrasyon .tc-rozet', { hasText: 'Vadesi yaklaşıyor' });
    await expect(rozet).toBeVisible();
    const olcu = await rozet.evaluate((e) => ({ s: e.scrollWidth, c: e.clientWidth }));
    expect(olcu.s, 'rozet metni taşıyor').toBeLessThanOrEqual(olcu.c);
    const vade = page.locator('.km-ppap-vade', { hasText: '20.12.2026' });
    const kutu = await vade.boundingBox();
    const satir = await vade.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight));
    expect(kutu?.height ?? 0, 'vade tek satır').toBeLessThan(satir * 1.5);
  });
});

// 4206 D2c: ek öğesinde kanıt dosyaları listelenir, indirilir; yazan önce dosya şeridiyle yükler, sonra sürümle bağlar; kaldırır.
// "Gerekmez" gerekçesiz kaydedilmez. Bağ ve kaldırma yazmaları sahte cevapla döner; taşma yok.
test('PPAP ek öğesi: ekler, indirme, ekleme ve kaldırma sürümle; gerekmez gerekçe ister; taşma yok', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  const ekYazmalari: { yol: string; govde: unknown }[] = [];
  await page.route('**/api/dosyalar/eksikler', (r) => r.fulfill({ json: { eksikler: [] } }));
  await page.route(/\/api\/kalite-merkezi\/ppap\/7\/ogeler\/3\/ekler(\/[0-9a-f]{64}(\/kaldir)?)?$/, (r) => {
    const yol = new URL(r.request().url()).pathname;
    if (r.request().method() === 'GET') return r.fulfill({ body: Buffer.from('%PDF-1.4 ORN'), contentType: 'application/pdf' });
    ekYazmalari.push({ yol, govde: r.request().postDataJSON() as unknown });
    return r.fulfill({ json: { icerik: ICERIK[3] } });
  });
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const nav = page.getByRole('navigation', { name: 'PPAP öğeleri' });
  const genis = (page.viewportSize()?.width ?? 0) >= 768;
  const sec = async (ad: string) => {
    if (!genis && await page.getByRole('button', { name: 'Öğeler' }).isVisible()) await page.getByRole('button', { name: 'Öğeler' }).click();
    await nav.getByText(ad, { exact: true }).click();
  };
  await sec('ORN- öğe 3');
  const ekler = page.getByRole('table', { name: 'Ekler' });
  await expect(ekler.getByRole('button', { name: 'ORN- onay e-postasi.png', exact: true })).toBeVisible();
  await expect(ekler.getByText('1,3 MB')).toBeVisible();
  await expect(page.getByText('Ek dosya (durum elle)')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (ekler)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-ekler.png'), fullPage: true });
  // İndirilen dosya ekin adını taşır. (Bu Linux kabında Chromium ASCII dışı adı "download" diye önerir; ad ASCII seçildi.)
  const indirme = page.waitForEvent('download');
  await ekler.getByRole('button', { name: 'ORN- onay e-postasi.png', exact: true }).click();
  expect((await indirme).suggestedFilename()).toBe('ORN- onay e-postasi.png');

  await page.getByLabel('Ek dosya seç').setInputFiles({ name: 'ORN- lab.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 ORN lab') });
  await expect.poll(() => ekYazmalari.length).toBe(1);
  const bag = ekYazmalari[0]!;
  expect(bag.yol).toBe('/api/kalite-merkezi/ppap/7/ogeler/3/ekler');
  expect(bag.govde).toMatchObject({ ad: 'ORN- lab.pdf', surum: 4 });
  await ekler.getByRole('button', { name: 'ORN- onay e-postasi.png ekini kaldır' }).click();
  await expect.poll(() => ekYazmalari.length).toBe(2);
  expect(ekYazmalari[1]).toEqual({ yol: `/api/kalite-merkezi/ppap/7/ogeler/3/ekler/${'b'.repeat(64)}/kaldir`, govde: { surum: 4 } });

  // Gerekmez: gerekçesiz Kaydet kapalı, nedeni yazılı; gerekçe yazılınca açılır.
  await page.getByLabel('İşaret').selectOption('gerekmez');
  await expect(page.getByRole('status').filter({ hasText: '"Gerekmez" için gerekçe yazın' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  await page.screenshot({ path: bilgi.outputPath('ppap-ek-gerekce.png'), fullPage: true });
  await page.getByLabel('Açıklama ve kanıt').fill('ORN- müşteri istemiyor');
  await expect(page.getByRole('button', { name: 'Kaydet' })).toBeEnabled();
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar.filter((y) => !y.includes('/ekler') && !y.endsWith('/dosyalar/eksikler')), 'başka yazma yok').toEqual([]);
});

test('PPAP paket şeridi: son paket, sayı; Paketi hazırla sürümle yazar ve P2 görünür; taşma yok', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  const yazmalar: unknown[] = [];
  let birak = (): void => undefined;
  await paketSahte(page, yazmalar, new Promise<void>((t) => { birak = t; }));
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const serit = page.getByRole('region', { name: 'Gönderim paketleri' });
  await expect(serit.getByText('P1', { exact: true })).toBeVisible();
  await expect(serit.getByText('hazırlayan: ORN- Deneme Mühendis')).toBeVisible();
  // Paket kalıcıdır: düğmenin yanında ne yapacağı yazar; istek sürerken düğme kapalı (ikinci tık ikinci paket açmaz).
  await expect(serit.getByText('Geçerli içeriği P2 olarak dondurur; silinemez.')).toBeVisible();
  await serit.getByRole('button', { name: 'Paketi hazırla' }).click();
  await expect(serit.getByRole('button', { name: 'Hazırlanıyor…' })).toBeDisabled();
  birak();
  await expect(serit.getByText('P2', { exact: true })).toBeVisible();
  await expect(serit.getByText('Geçerli içeriği P3 olarak dondurur; silinemez.')).toBeVisible();
  await expect(serit.getByText('2 paket')).toBeVisible();
  expect(yazmalar).toEqual([{ surum: 4 }]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma (paket şeridi)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('paket-seridi.png') });
  expect(ag.hatalar).toEqual([]);
});

test.describe('PPAP paket şeridi dar ekran büyük yazı', () => {
  test.use({ viewport: { width: 360, height: 800 } });
  test('uzun hazırlayan adı ve düğme şeride sığar', async ({ page, ac }) => {
    await sahte(page);
    await paketSahte(page, []);
    await yazi130(page);
    await ac('/kalite-merkezi/ppap');
    await page.getByText('PPAP-7').first().click();
    const serit = page.getByRole('region', { name: 'Gönderim paketleri' });
    await serit.getByRole('button', { name: 'Paketi hazırla' }).click();
    await expect(serit.getByText('ORN- Uzun Adlı Kalite Planlama Mühendisi')).toBeVisible();
    // Şeridin her parçası şeridin içinde kalır (kendi kutusundan taşan metin de sayılır).
    const tasan = await serit.evaluate((e) => {
      const kutu = e.getBoundingClientRect();
      return [...e.querySelectorAll('span, button')].filter((c) => {
        const r = c.getBoundingClientRect();
        return r.right > kutu.right + 0.5 || c.scrollWidth > c.clientWidth + 0.5;
      }).map((c) => c.textContent);
    });
    expect(tasan, 'paket şeridi taşıyor').toEqual([]);
    await page.screenshot({ path: test.info().outputPath('paket-seridi-360-130.png') });
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  });
});

// 4206 D3c-2: son paketin PDF'i tarayıcıda gerçekten üretilir (paket içeriği sahte), dosya şeridiyle yüklenir ve özet son pakete yazılır;
// sonra "PDF indir" gelir. İç kopya yalnız indirilir. Şerit dar ekranda taşmaz.
test('PPAP paket PDF: PDF üret yükler ve son pakete yazar, PDF indir gelir; iç kopya iner; taşma yok', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  // 4206 D4: paket onaysız gelir; PDF üret onaydan sonra açılır (karar 11).
  const paketler: Record<string, unknown>[] = [
    { no: 1, hazirlayanAd: 'ORN- Deneme Mühendis', hazirlama: '2026-12-05T08:00:00.000Z', pdfOzeti: null, hazirlayanUnvan: 'ORN- Kalite mühendisi', onaylayanAd: null, onaylayanUnvan: null, onaylandi: null, gonderenAd: null, gonderme: null, musteriKarari: null, musteriKararNotu: null, kararVerenAd: null, kararZamani: null, musteriPswVar: false },
  ];
  const onayYazmalari: unknown[] = [];
  const pdfYazmalari: unknown[] = [];
  const yuk: { veri: Buffer | null } = { veri: null };
  await page.route('**/api/kalite-merkezi/ppap/7/paketler', (r) => r.fulfill({ json: { paketler } }));
  await page.route('**/api/kalite-merkezi/ppap/7/paketler/1', (r) => r.fulfill({ json: { paket: paketler[0], icerik: { bicim: 1, dosya: DOSYA, ogeler: ICERIK } } }));
  await page.route(/\/api\/kalite-merkezi\/ppap\/7\/paketler\/1\/ekler\//, (r) => r.fulfill({ body: Buffer.from('ORN bozuk'), contentType: 'application/pdf' }));
  await page.route('**/api/dosyalar/eksikler', (r) => r.fulfill({ json: { eksikler: (r.request().postDataJSON() as { ozetler: string[] }).ozetler } }));
  await page.route(/\/api\/dosyalar\/[0-9a-f]{64}\/parca$/, (r) => {
    yuk.veri = Buffer.from((r.request().postDataJSON() as { veri: string }).veri, 'base64');
    return r.fulfill({ json: { tamam: true } });
  });
  await page.route('**/api/kalite-merkezi/ppap/7/paketler/1/onayla', (r) => {
    onayYazmalari.push(r.request().postDataJSON());
    paketler[0] = { ...paketler[0]!, onaylayanAd: 'ORN- Deneme Onaylayan', onaylayanUnvan: 'ORN- Kalite sorumlusu', onaylandi: '2026-12-05T09:30:00.000Z' };
    return r.fulfill({ json: { paketler } });
  });
  await page.route('**/api/kalite-merkezi/ppap/7/paketler/1/pdf', (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ body: yuk.veri ?? Buffer.from(''), contentType: 'application/pdf' });
    pdfYazmalari.push(r.request().postDataJSON());
    paketler[0] = { ...paketler[0]!, pdfOzeti: (r.request().postDataJSON() as { ozet: string }).ozet };
    return r.fulfill({ json: { paketler } });
  });
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const serit = page.getByRole('region', { name: 'Gönderim paketleri' });
  await expect(serit.getByText('PDF için önce paket onaylanır')).toBeVisible();
  await expect(serit.getByRole('button', { name: 'PDF üret' })).toHaveCount(0);
  await serit.getByRole('button', { name: 'P1 onayla' }).click();
  const paketOnayi = serit.getByRole('group', { name: 'Paket onayı' });
  await expect(paketOnayi).toContainText('P1 onaylanır; onaydan sonra PDF üretilir, onay geri alınmaz.');
  expect(onayYazmalari, 'onay sorusundan önce yazma yok').toEqual([]);
  await paketOnayi.getByRole('button', { name: 'Onayla' }).click();
  await expect(serit.getByText('Onaylayan: ORN- Deneme Onaylayan (ORN- Kalite sorumlusu) · 05.12.2026 09:30')).toBeVisible();
  expect(onayYazmalari).toEqual([{}]);
  await serit.getByRole('button', { name: 'PDF üret' }).click();
  const onay = serit.getByRole('group', { name: 'PDF onayı' });
  await expect(onay).toContainText("P1 PDF'i pakete bir kez saklanır, sonra yeniden üretilmez.");
  await expect(onay).toContainText('öğe EKSİK sayfası olarak girer.');
  expect((await tasmaOlc(page)).belge, 'yatay taşma (PDF onayı)').toBeLessThanOrEqual(0);
  expect(pdfYazmalari, 'onaydan önce yazma yok').toEqual([]);
  await onay.getByRole('button', { name: 'Üret ve sakla' }).click();
  await expect(serit.getByRole('button', { name: 'PDF indir' })).toBeVisible({ timeout: 30_000 });
  await expect(serit.getByRole('button', { name: 'PDF üret' })).toHaveCount(0);
  expect(pdfYazmalari).toHaveLength(1);
  const ozet = (pdfYazmalari[0] as { ozet: string }).ozet;
  expect(ozet).toMatch(/^[0-9a-f]{64}$/);
  expect(yuk.veri?.subarray(0, 5).toString()).toBe('%PDF-');
  expect(createHash('sha256').update(yuk.veri!).digest('hex')).toBe(ozet);
  const [indirme] = await Promise.all([page.waitForEvent('download'), serit.getByRole('button', { name: 'PDF indir' }).click()]);
  expect(indirme.suggestedFilename()).toBe('PPAP-7 P1.pdf');
  const [ic] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), serit.getByRole('button', { name: 'İç kopya (müşteriye verilmez)' }).click()]);
  // Ortak pdfIndir blob adresini hemen bıraktığı için başsız tarayıcı adı bazen 'download' verir (siparisler-formu.spec.ts ile aynı); içerik ölçülür.
  expect(ic.suggestedFilename()).toMatch(/^(PPAP-7 P1 iç kopya\.pdf|download)$/);
  const icYol = await ic.path();
  expect(icYol && readFileSync(icYol).subarray(0, 5).toString(), 'iç kopya PDF').toBe('%PDF-');
  expect(pdfYazmalari, 'iç kopya sunucuya yazılmaz').toHaveLength(1);
  expect((await tasmaOlc(page)).belge, 'yatay taşma (paket PDF)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('paket-pdf.png') });
  expect(ag.hatalar).toEqual([]);
});

// 4206 D4: PSW bilgileri. Müşteri sunucuda aranır, sipariş no ve virgüllü ağırlık yazılır; Kaydet sürümle yazar. Uzun müşteri adı
// dar ekranda büyük yazıda satırı taşırmaz.
async function pswSahte(page: Page, yazmalar: unknown[]): Promise<void> {
  const psw: { musteriFirmaId: number | null; musteriAd: string | null; siparisNo: string | null; parcaAgirligiKg: string | null } =
    { musteriFirmaId: null, musteriAd: null, siparisNo: null, parcaAgirligiKg: null };
  const d = { ...DOSYA, dosya: { ...DOSYA.dosya, ...psw } };
  await page.route('**/api/kalite-merkezi/ppap/7', (r) => r.fulfill({ json: d }));
  await page.route(/\/api\/kalite-merkezi\/ppap\/musteriler(\?.*)?$/, (r) => r.fulfill({ json: { musteriler: [
    { id: 5, ad: 'ORN- Uzun Adlı Otomotiv Yan Sanayi Müşterisi Anonim Şirketi', kod: 'ORN-M5' }, { id: 6, ad: 'ORN- Müşteri B', kod: null },
  ] } }));
  await page.route('**/api/kalite-merkezi/ppap/7/psw-alanlari', (r) => {
    const g = r.request().postDataJSON() as { musteriFirmaId: number | null; siparisNo: string | null; parcaAgirligiKg: string | null };
    yazmalar.push(g);
    d.dosya = { ...d.dosya, musteriFirmaId: g.musteriFirmaId, siparisNo: g.siparisNo, parcaAgirligiKg: g.parcaAgirligiKg,
      musteriAd: g.musteriFirmaId === 5 ? 'ORN- Uzun Adlı Otomotiv Yan Sanayi Müşterisi Anonim Şirketi' : null, surum: d.dosya.surum + 1 };
    return r.fulfill({ json: d });
  });
}

test('PPAP PSW bilgileri: müşteri aranıp seçilir, sipariş no ve ağırlık sürümle yazılır, satırda görünür; taşma yok', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  const yazmalar: unknown[] = [];
  await pswSahte(page, yazmalar);
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const satir = page.getByRole('region', { name: 'PSW bilgileri' });
  await satir.getByRole('button', { name: 'Düzenle' }).click();
  const pencere = page.getByRole('dialog', { name: 'PSW bilgileri' });
  await pencere.getByRole('searchbox', { name: 'Müşteri ara' }).fill('ORN');
  await pencere.getByLabel('Müşteri', { exact: true }).selectOption('5');
  await pencere.getByLabel('Sipariş no').fill('ORN-SP-2026-0042');
  await pencere.getByLabel('Parça ağırlığı (kg)').fill('0');
  await expect(pencere.getByText('Sıfırdan büyük bir sayı yazın; en çok 4 ondalık (ör. 1,25).')).toBeVisible();
  await expect(pencere.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  await pencere.getByLabel('Parça ağırlığı (kg)').fill('1,25');
  expect((await tasmaOlc(page)).belge, 'yatay taşma (PSW penceresi)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('psw-pencere.png') });
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pencere).toHaveCount(0);
  expect(yazmalar).toEqual([{ musteriFirmaId: 5, siparisNo: 'ORN-SP-2026-0042', parcaAgirligiKg: '1.25', surum: 4 }]);
  await expect(satir.getByText('ORN- Uzun Adlı Otomotiv Yan Sanayi Müşterisi Anonim Şirketi')).toBeVisible();
  await expect(satir.getByText('1,25 kg')).toBeVisible();
  const tasan = await satir.evaluate((e) => {
    const kutu = e.getBoundingClientRect();
    return [...e.querySelectorAll('dt, dd, button')].filter((c) => c.getBoundingClientRect().right > kutu.right + 0.5 || c.scrollWidth > c.clientWidth + 0.5).map((c) => c.textContent);
  });
  expect(tasan, 'PSW satırı taşıyor').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma (PSW satırı)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('psw-satir.png') });
  expect(ag.hatalar).toEqual([]);
});

test.describe('PPAP PSW bilgileri dar ekran büyük yazı', () => {
  test.use({ viewport: { width: 360, height: 800 } });
  test('uzun müşteri adı satıra ve pencereye sığar', async ({ page, ac }) => {
    await sahte(page);
    await pswSahte(page, []);
    await yazi130(page);
    await ac('/kalite-merkezi/ppap');
    await page.getByText('PPAP-7').first().click();
    const satir = page.getByRole('region', { name: 'PSW bilgileri' });
    await satir.getByRole('button', { name: 'Düzenle' }).click();
    const pencere = page.getByRole('dialog', { name: 'PSW bilgileri' });
    await pencere.getByLabel('Müşteri', { exact: true }).selectOption('5');
    expect((await tasmaOlc(page)).belge, 'yatay taşma (PSW penceresi)').toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Kaydet' }).click();
    await expect(satir.getByText('ORN- Uzun Adlı Otomotiv Yan Sanayi Müşterisi Anonim Şirketi')).toBeVisible();
    const tasan = await satir.evaluate((e) => {
      const kutu = e.getBoundingClientRect();
      return [...e.querySelectorAll('dt, dd, button')].filter((c) => c.getBoundingClientRect().right > kutu.right + 0.5 || c.scrollWidth > c.clientWidth + 0.5).map((c) => c.textContent);
    });
    expect(tasan, 'PSW satırı taşıyor').toEqual([]);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  });
});

// 4206 D5: PSW durumu elle seçilmez. Onaylı ve PDF'li son paket "Müşteriye gönder" ile (paketin donmuş içeriği okunur, onay sorulur)
// gönderilir; paket şeridinde gönderim satırı çıkar; müşteri kararı pencereden (şartlı onay not ister, imzalı PSW yüklenir) yazılır.
type AcFn = (yol: string) => Promise<unknown>;
async function gonderimAkisi(page: Page, ac: AcFn, cek: (ad: string) => Promise<void>): Promise<{ gonder: unknown[]; karar: unknown[]; yuklenen: string[] }> {
  await sahte(page);
  const yazma = { gonder: [] as unknown[], karar: [] as unknown[], yuklenen: [] as string[] };
  const d = { ...DOSYA, dosya: { ...DOSYA.dosya, musteriFirmaId: 5, musteriAd: 'ORN- Müşteri A', siparisNo: 'ORN-SP-0042', parcaAgirligiKg: '1.25' } };
  const donmus = { ...d, ogeler: d.ogeler.map((o) => (o.gerek === 'gonder' && o.oge !== 18 ? { ...o, durum: 'tamam' } : o)) };
  const paketler: Record<string, unknown>[] = [{
    no: 2, hazirlayanAd: 'ORN- Deneme Mühendis', hazirlama: '2026-12-05T08:00:00.000Z', pdfOzeti: 'd'.repeat(64), hazirlayanUnvan: 'ORN- Kalite mühendisi',
    onaylayanAd: 'ORN- Deneme Onaylayan', onaylayanUnvan: 'ORN- Kalite sorumlusu', onaylandi: '2026-12-05T09:30:00.000Z',
    gonderenAd: null, gonderme: null, musteriKarari: null, musteriKararNotu: null, kararVerenAd: null, kararZamani: null, musteriPswVar: false,
  }];
  const imzali = Buffer.from('%PDF-1.4\n% ORN- müşteri imzalı PSW\n%%EOF\n');
  await page.route('**/api/kalite-merkezi/ppap/7', (r) => r.fulfill({ json: d }));
  await page.route('**/api/kalite-merkezi/ppap/7/paketler', (r) => r.fulfill({ json: { paketler } }));
  await page.route('**/api/kalite-merkezi/ppap/7/paketler/2', (r) => r.fulfill({ json: { paket: paketler[0], icerik: { bicim: 1, dosya: donmus, ogeler: {} } } }));
  await page.route('**/api/kalite-merkezi/ppap/7/paketler/2/musteri-psw', (r) => r.fulfill({ body: imzali, contentType: 'application/pdf' }));
  await page.route('**/api/dosyalar/eksikler', (r) => r.fulfill({ json: { eksikler: (r.request().postDataJSON() as { ozetler: string[] }).ozetler } }));
  await page.route(/\/api\/dosyalar\/[0-9a-f]{64}\/parca$/, (r) => {
    yazma.yuklenen.push(createHash('sha256').update(Buffer.from((r.request().postDataJSON() as { veri: string }).veri, 'base64')).digest('hex'));
    return r.fulfill({ json: { tamam: true } });
  });
  await page.route('**/api/kalite-merkezi/ppap/7/gonder', (r) => {
    yazma.gonder.push(r.request().postDataJSON());
    d.dosya = { ...d.dosya, pswDurumu: 'gonderildi', surum: d.dosya.surum + 1 };
    paketler[0] = { ...paketler[0]!, gonderenAd: 'ORN- Deneme Onaylayan', gonderme: '2026-12-05T10:15:00.000Z' };
    return r.fulfill({ json: d });
  });
  await page.route('**/api/kalite-merkezi/ppap/7/musteri-karari', (r) => {
    const g = r.request().postDataJSON() as { karar: string; not: string | null; ek: { ozet: string } | null };
    yazma.karar.push(g);
    d.dosya = { ...d.dosya, pswDurumu: g.karar, surum: d.dosya.surum + 1 };
    paketler[0] = { ...paketler[0]!, musteriKarari: g.karar, musteriKararNotu: g.not, kararVerenAd: 'ORN- Deneme Onaylayan', kararZamani: '2026-12-08T14:00:00.000Z', musteriPswVar: g.ek !== null };
    return r.fulfill({ json: d });
  });
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const ozet = page.getByRole('region', { name: 'Dosya özeti' });
  const serit = page.getByRole('region', { name: 'Gönderim paketleri' });
  await expect(ozet.getByLabel('PSW durumu')).toHaveCount(0);
  await ozet.getByRole('button', { name: 'Müşteriye gönder' }).click();
  const soru = ozet.getByRole('group', { name: 'Müşteriye gönderim' });
  await expect(soru).toContainText('P2 müşteriye gönderilir; gönderilen dosyanın seviye ve öğeleri değişmez.');
  expect(yazma.gonder, 'onaydan önce yazma yok').toEqual([]);
  await cek('gonder-sorusu');
  await soru.getByRole('button', { name: 'Gönder' }).click();
  await expect(ozet.getByText('Gönderildi', { exact: true })).toBeVisible();
  const gonderim = serit.getByRole('group', { name: 'Gönderim' });
  await expect(gonderim).toContainText('P2 gönderildi: ORN- Deneme Onaylayan · 05.12.2026 10:15');
  await expect(gonderim.getByText('Müşteri kararı bekleniyor')).toBeVisible();
  await cek('gonderildi');
  await ozet.getByRole('button', { name: 'Müşteri kararı' }).click();
  const pencere = page.getByRole('dialog', { name: 'Müşteri kararı' });
  await pencere.getByLabel('Karar').selectOption('sartli');
  await expect(pencere.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  await pencere.getByLabel(/Müşterinin notu/).fill('ORN- 3 numaralı ölçüde müşteri sapma onayı verdi; seri üretimde düzeltilecek');
  await pencere.getByLabel('İmzalı PSW seç').setInputFiles({ name: 'ORN- imzali PSW.pdf', mimeType: 'application/pdf', buffer: imzali });
  await expect(pencere.getByText('ORN- imzali PSW.pdf')).toBeVisible();
  await cek('karar-penceresi');
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pencere).toHaveCount(0);
  await expect(ozet.getByText('Şartlı onay', { exact: true })).toBeVisible();
  await expect(gonderim.getByText('Müşteri notu: ORN- 3 numaralı ölçüde müşteri sapma onayı verdi; seri üretimde düzeltilecek')).toBeVisible();
  await expect(ozet.getByRole('button', { name: 'Yeniden sunum' })).toBeVisible();
  await cek('sartli');
  return yazma;
}

test('PPAP gönderim ve müşteri kararı: gönder onayı, gönderim satırı, şartlı karar notla ve imzalı PSW ile; imzalı PSW iner; taşma yok', async ({ page, ag, ac }, bilgi) => {
  const cek = async (ad: string) => {
    expect((await tasmaOlc(page)).belge, `yatay taşma (${ad})`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath(`d5-${ad}.png`) });
  };
  const yazma = await gonderimAkisi(page, ac, cek);
  expect(yazma.gonder).toEqual([{ surum: 4 }]);
  const imzaliOzet = createHash('sha256').update(Buffer.from('%PDF-1.4\n% ORN- müşteri imzalı PSW\n%%EOF\n')).digest('hex');
  expect(yazma.yuklenen).toEqual([imzaliOzet]);
  expect(yazma.karar).toEqual([{ karar: 'sartli', not: 'ORN- 3 numaralı ölçüde müşteri sapma onayı verdi; seri üretimde düzeltilecek', ek: { ozet: imzaliOzet, ad: 'ORN- imzali PSW.pdf' }, surum: 5 }]);
  const gonderim = page.getByRole('region', { name: 'Gönderim paketleri' }).getByRole('group', { name: 'Gönderim' });
  const [indirme] = await Promise.all([page.waitForEvent('download'), gonderim.getByRole('button', { name: 'İmzalı PSW' }).click()]);
  expect(indirme.suggestedFilename()).toMatch(/^(PPAP-7 P2 imzalı PSW\.pdf|download)$/);
  const yol = await indirme.path();
  expect(yol && readFileSync(yol).subarray(0, 5).toString(), 'imzalı PSW içeriği').toBe('%PDF-');
  expect(ag.hatalar).toEqual([]);
});

test.describe('PPAP gönderim dar ekran büyük yazı', () => {
  test.use({ viewport: { width: 360, height: 800 } });
  test('gönder sorusu, gönderim satırı ve karar penceresi 360 genişlikte %130 yazıda taşmaz', async ({ page, ac }) => {
    await yazi130(page);
    await gonderimAkisi(page, ac, async (ad) => { expect((await tasmaOlc(page)).belge, `yatay taşma (${ad})`).toBeLessThanOrEqual(0); });
  });
});
