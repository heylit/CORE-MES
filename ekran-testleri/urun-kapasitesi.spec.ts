import type { Page } from '@playwright/test';
import type { KapasiteIstasyonu, KapasiteOperasyonu, KapasiteUrunu, PlanAdediGovdesi, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// Planlama, Ürün kapasite planı (kart 5548). Cevap karşılanır, veritabanına yazılmaz. Her test 360, 768 ve 1280 genişlikte koşar. Değerler uydurmadır.
test.use({ hesap: 'ornek.yonetici' });

const AYLAR = ['2099-03', '2099-04', '2099-05', '2099-06', '2099-07', '2099-08', '2099-09', '2099-10', '2099-11', '2099-12', '2100-01', '2100-02'];
const PLAN = [180, 180, 200, 200, 200, 160, 220, 220, 220, 200, 200, 180];
const GUN = [21, 22, 20, 21, 23, 15, 22, 20, 21, 22, 20, 20];
const istasyon = (id: number, ad: string, gunlukDk: number, p: Partial<KapasiteIstasyonu> = {}): KapasiteIstasyonu => ({
  id, ad, kaynak: 'makine', kaynakSayisi: 1, takvimsiz: 0, neden: null, gun: GUN, takvimDk: GUN.map((g) => g * gunlukDk), kapasiteDk: GUN.map((g) => g * gunlukDk * 0.85), hizOrani: 1, olcum: null,
  tezgahGun: GUN.map((g) => g * (p.kaynakSayisi ?? 1)), bosCumartesi: GUN.map(() => 4 * (p.kaynakSayisi ?? 1)), olcumSaat: null, ...p,
});
const op = (opNo: number, ad: string, istasyonId: number | null, dk: number, adet: number[], p: Partial<KapasiteOperasyonu> = {}): KapasiteOperasyonu => ({
  anahtar: `r${String(opNo)}|${String(istasyonId)}`, opNo, ad, tur: 'rota', istasyonId, fason: false, terminGun: null, dkAdet: dk, ayarDk: 60, cevrimdeParca: 1, birimDk: dk,
  adet, yukDk: adet.map((x) => x * dk + 60), suresizAdet: 0, ...p,
});
const urun = (id: number, kod: string, ad: string, plan: number[], oplar: KapasiteOperasyonu[], p: Partial<KapasiteUrunu> = {}): KapasiteUrunu => ({
  id, kod, ad, emirli: plan.map((x) => Math.min(x, 80)), acilmamis: plan.map((x) => x - Math.min(x, 80)), gecikmis: 0, terminsiz: 0, sonraki: 0, taslak: 0, elleTaslak: 0, rotasizEmir: 0, rotaYok: false,
  altParcali: 0, serbestStok: 12, oplar, plan: null, aylik: plan.map((adet, i) => ({ ay: AYLAR[i]!, adet, gelen: adet })), ...p,
});
const YARIM = PLAN.map((x) => x / 2);
const CEVAP: UrunKapasitesiCevabi = {
  hesaplanan: '2099-03-01T08:00:00+03:00', buAy: AYLAR[0]!, ilkAy: AYLAR[0]!, aylar: AYLAR, etkinlik: 'hedef', gerceklesenAcik: true, kullanilabilirlik: 0.85, varsayilanOran: false, gizli: [], stokGorunur: true, yazabilir: true, planGizli: false,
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
// Yazılan plan sahte sunucuda durur: sayfa yenilenince de gelir. Yük, yazılan adede göre yeniden kurulur.
async function kur(page: Page, gecikme = 0): Promise<{ istekler: string[]; yazilan: PlanAdediGovdesi[] }> {
  const istekler: string[] = [], yazilan: PlanAdediGovdesi[] = [];
  const yazildiysa = (u: KapasiteUrunu): KapasiteUrunu => {
    const g = yazilan.findLast((x) => x.malzemeNo === u.id);
    if (g === undefined || g.aylar.length === 0) return u;
    const adet = AYLAR.map((a) => g.aylar.find((x) => x.ay === a)?.adet ?? 0);
    let siparis = 0, plan = 0, onceki = 0;
    const gec = adet.map((x, t) => { siparis += PLAN[t]!; plan += x; const simdi = Math.max(0, siparis - plan), n = Math.max(0, onceki - Math.max(0, simdi - PLAN[t]!)); onceki = simdi; return Math.min(n, x); });
    return {
      ...u, aylik: g.aylar.map((a) => ({ ...a })), oplar: u.oplar.map((o) => (o.fason ? o : op(o.opNo, o.ad, o.istasyonId, o.dkAdet!, adet))),
      plan: { surum: yazilan.length, yazan: 'ORNEK Planlamacı', yazildi: '2099-03-01T09:30:00+03:00', aylar: g.aylar.map((a) => ({ ...a })), gec, gecToplam: gec.reduce((a, b) => a + b, 0), tahmin: 0, plansiz: 0, eklenen: [] },
    };
  };
  await page.route('**/api/plan/urun-kapasitesi*', (r) => { istekler.push(new URL(r.request().url()).search); return r.fulfill({ json: { ...CEVAP, urunler: CEVAP.urunler.map(yazildiysa) } }); });
  await page.route('**/api/plan/urun-kapasitesi/plan-adedi', async (r) => {
    // Sunucu gibi eski sürümü reddeder: ekran eski plana dayanarak yazarsa ay kaydolmaz.
    const g = r.request().postDataJSON() as PlanAdediGovdesi, eski = g.surum !== (yazilan.some((x) => x.malzemeNo === g.malzemeNo) ? yazilan.length : null);
    if (eski) return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Kayıt değişti', ayrinti: { neden: 'eski-surum' } } });
    yazilan.push(g);
    await new Promise((t) => { setTimeout(t, gecikme); });
    return r.fulfill({ json: { surum: yazilan.length } });
  });
  return { istekler, yazilan };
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
  const { istekler } = await kur(page); await ac('/plan/urun-kapasitesi?urun=3');
  await expect(page.getByRole('region', { name: 'Sonuç' })).toContainText('ORN-MIL-03');
  await expect(page.getByText(/OP 20 Taşlama: süresi yok, 600 adedin yükü sayılmadı/)).toBeVisible();
  await expect(page.getByText('Her ay yetişir')).toHaveCount(0);
  await page.getByRole('button', { name: '3 ay ileri' }).click();
  await expect.poll(() => istekler.at(-1)).toBe('?ilkAy=2099-06');
  await expect(page).toHaveURL(/urun=3&ilkAy=2099-06/);
  await tasmaz(page);
});

test('Ürün kapasite planı: plan adedi yazılır, yenilenince durur, dağıtılır ve geri alınır; sayfa yana taşmaz', async ({ page, ac }) => {
  const { yazilan } = await kur(page); await ac('/plan/urun-kapasitesi?urun=1');
  const kutu = page.getByRole('textbox', { name: 'Mart 2099 plan adedi' });
  await expect(kutu).toHaveValue('180');
  expect((await kutu.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await kutu.fill('100');
  await kutu.press('Enter');
  await expect(page.getByText(/Elle yazıldı: ORNEK Planlamacı/)).toBeVisible();
  await page.reload();
  await expect(kutu).toHaveValue('100');
  await expect(page.getByRole('rowheader', { name: /Siparişten gelen/ })).toBeVisible();
  // Denemenin sonucu düğmesinden taşmaz.
  await expect(page.getByText('Fason hariç kapasite yeter').first()).toBeVisible();
  const tasan = await page.getByRole('region', { name: 'Ne yaparsam yetişir?' }).getByRole('button').evaluateAll((l) => l.filter((d) => d.scrollWidth > d.clientWidth).length);
  expect(tasan).toBe(0);
  await page.getByRole('button', { name: 'Kalanı güne göre dağıt' }).click();
  await page.getByRole('button', { name: 'geri al' }).click();
  await expect.poll(() => yazilan.length).toBe(3);
  expect(yazilan[2]!.aylar).toEqual(yazilan[0]!.aylar);
  expect(yazilan[1]!.aylar.reduce((a, b) => a + b.adet, 0)).toBe(PLAN.reduce((a, b) => a + b, 0) - 80);
  await tasmaz(page);
});

for (const gecikme of [150, 400]) test(`Ürün kapasite planı: ${String(gecikme)} ms süren kayıtta art arda yazılan dört ay aynen kaydolur; uzun adet kutuda kesilmez`, async ({ page, ac }) => {
  const { yazilan } = await kur(page, gecikme); await ac('/plan/urun-kapasitesi?urun=1');
  await page.getByRole('textbox', { name: 'Mart 2099 plan adedi' }).click();
  for (const n of ['150', '250', '1200', '12500']) { await page.keyboard.type(n, { delay: 90 }); await page.keyboard.press('Tab'); }
  const kutu = (ay: string) => page.getByRole('textbox', { name: `${ay} 2099 plan adedi` });
  await expect.poll(() => yazilan.at(-1)!.aylar.slice(0, 5).map((a) => a.adet)).toEqual([150, 250, 1200, 12500, 200]);
  await expect(page.getByText('Kaydediliyor')).toHaveCount(0);
  for (const [ay, deger] of [['Mart', '150'], ['Nisan', '250'], ['Mayıs', '1.200'], ['Haziran', '12.500']] as const) {
    await expect(kutu(ay)).toHaveValue(deger);
    expect(await kutu(ay).evaluate((k) => k.scrollWidth - k.clientWidth)).toBeLessThanOrEqual(0);
  }
  await expect(kutu('Mart')).toHaveAttribute('title', 'Siparişten gelen 180');
  await tasmaz(page);
});

test('Ürün kapasite planı: Tab ile gidilen ay kutusu sabit sütunun altında kalmaz, iki yönde de', async ({ page, ac }) => {
  await kur(page); await ac('/plan/urun-kapasitesi?urun=1');
  await page.getByRole('textbox', { name: 'Mart 2099 plan adedi' }).focus();
  const ortulen = () => page.evaluate(() => {
    const k = document.activeElement!, sabit = k.closest('tr')!.querySelector('th')!.getBoundingClientRect();
    return Math.round(sabit.right - k.getBoundingClientRect().left);
  });
  for (const tus of ['Tab', 'Shift+Tab']) for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press(tus);
    await expect(page.locator('.tc-ykp-kutu:focus')).toHaveCount(1);
    await expect.poll(ortulen, { message: `${tus} ${String(i + 1)}` }).toBeLessThanOrEqual(0);
  }
});

test('Ürün kapasite planı: deneme sonucu basmadan yazar, basınca ekran değişir, istek gitmez, yenilenince kalkar', async ({ page, ac }) => {
  const { istekler, yazilan } = await kur(page); await ac('/plan/urun-kapasitesi?urun=1');
  const bolum = page.getByRole('region', { name: 'Ne yaparsam yetişir?' }), baslik = page.getByRole('region', { name: 'Sonuç' }).getByRole('heading');
  const once = await baslik.textContent(), n = istekler.length;
  const dugme = bolum.getByRole('button', { name: /1 tezgâh daha/ }).first();
  expect((await dugme.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await dugme.click();
  await expect(page.getByRole('region', { name: 'Denenen' })).toContainText('plana ve vardiyalara dokunmaz');
  await expect(baslik).not.toHaveText(once!);
  await tasmaz(page);
  expect([istekler.length, yazilan.length]).toEqual([n, 0]);
  await page.reload();
  await expect(baslik).toHaveText(once!);
  await expect(page.getByRole('region', { name: 'Denenen' })).toHaveCount(0);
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
