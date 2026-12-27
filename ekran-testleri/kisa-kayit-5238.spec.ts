import type { Locator, Page, Route } from '@playwright/test';
import type { OnaylarCevabi, OnaySatiri } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import type { LogoRozetCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { IslerCevabi, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { izlemeListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ayrintilariAc, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5238: telefonda beş listenin kaydı kısadır; ekrana en az üç kayıt düğmesiyle sığar, kalan bilgi "Ayrıntı"da açılır. Cevaplar sahtedir
// (ORN-): kayıt boyu örnek veriye ve öteki testlerin açtığı kayda göre değişmesin. Sütun sütun denetim modüllerin `kisa-*.test.tsx`'indedir.
test.use({ hesap: 'ornek.yonetici' });
test.skip(({ viewport }) => (viewport?.width ?? 1280) >= 768, 'kısa kayıt yalnız telefondadır');

const cevap = (json: unknown) => (r: Route) => r.fulfill({ json });
// Ayraç noktası ayırdığı parçayla aynı satırdadır; satır sonunda tek başına kalan noktaların sayısı.
const asiliNokta = (t: Locator) => t.locator('.tc-kisa-ayrac').evaluateAll((l) => l.filter((nokta) => {
  const kalan = document.createRange();
  kalan.setStartAfter(nokta);
  kalan.setEndAfter(nokta.parentElement!.lastChild!);
  const ilk = [...kalan.getClientRects()].find((k) => k.width > 0);
  return ilk !== undefined && ilk.top >= nokta.getBoundingClientRect().bottom - 1;
}).length);
// Kapalı kayıtta kesilen yazının görünmeyen boyu.
const kesilen = (yazi: Locator) => yazi.evaluate((x) => x.scrollHeight - x.clientHeight);
// Geçmiş yılın anı yılıyla, yani en uzun hâliyle yazılır; sığma sonucu testin koştuğu güne bağlı olmasın.
const ZAMAN = '2025-12-01T08:07:00.000Z';

const is = (anahtar: string, ek: Partial<IsSatiri>): IsSatiri => ({
  anahtar, tur: 'istek', no: `ORN-${anahtar}`, ozet: 'ORN Torna 2 istiyor', malzeme: 'ORN Sac levha 10 mm', miktar: '51.000', birim: 'kg', nereden: 'Depo', nereye: 'ORN Torna 2',
  aciklama: 'ORN vardiya başı', durum: 'Açık', ton: 'bilgi', zaman: ZAMAN, kimden: 'ORN Operatör', eylemler: [{ anahtar: 'teslim-et', kayitId: 8 }], kalite: 'S235', olcu: '10×1500×3000 mm', ...ek,
});
const ISLER: IsSatiri[] = [
  is('istek:8', { aciklama: 'Malzeme eksikken üretim başladı · emir ORN-UE-26-12-002 · OP 10 · bulunduğu yer: ORN-ZEMIN-2 (280 kg), ORN-ZEMIN-3 (40 kg)' }),
  is('sayim-farki:1', { tur: 'sayim', malzeme: 'ORN Yuvarlak çubuk Ø50', miktar: '-51.5', nereden: 'OA-01-02', nereye: null, durum: 'Onay bekliyor', ton: 'uyari', aciklama: 'Sistem 300, sayılan 248,5; ORN Depocu saydı.', eylemler: [{ anahtar: 'incele', kayitId: 1 }] }),
  is('istek:3', { malzeme: 'ORN Mil', kalite: null, olcu: null, miktar: '5', birim: 'adet', nereye: null, durum: 'Stok yok', ton: 'uyari' }),
  is('istek:2', {}),
];
const SAYI: IslerCevabi['sayilar'] = { mal_kabul: 0, sevk: 0, transfer: 0, istek: 3, teslim: 0, fason: 0, sayim: 1, uyari: 0, uretim: 0, fazla: 0 };

// Üç emir: SmartES gönderimi durmuş; SmartES sayımı yazılamıyor; SmartES'e gönderilmeyen.
const EMIRLER = [
  { id: 1, durum: 'planli', baslama: null },
  { id: 2, durum: 'basladi', baslama: ZAMAN },
  { id: 3, durum: 'planli', baslama: null },
].map((e) => ({
  ...e, emirNo: `ORN-UE-26-12-00${String(e.id)}`, parcaNo: `ORN-P-${String(e.id)}`, parcaAd: `ORN Flanş ${String(e.id)}`, adet: 60, istasyon: { id: 1, ad: 'ORN Torna 1' }, acan: { id: 1, ad: 'ORN Planlamacı' },
  acilma: ZAMAN, bitis: null, iptal: null, saglamAdet: null, canli: null, malzemeNo: null, surum: 1, acikAdimlar: [], baslatilabilirAdimlar: [], kapanisSonucu: null, bekletme: null, rotaBekliyor: false,
  parcaRevizyonu: null, parcaRevizyonuSecimGerekli: false, birlestigiEmir: null, termin: '2027-01-08',
}));
const NEDEN = 'SmartES reddetti: operasyon kodu tanımsız (ORN-OP)';
const smartesAdimi = (isEmriId: number, opNo: number, durum: SmartesEmirDurumlariCevabi['emirler'][number]['adimlar'][number]['durum'], ek: object = {}) =>
  ({ isEmriId, opNo, ad: 'Frezeleme', durum, gonderilmez: durum === null ? 'esleme-yok' as const : null, smartesNo: null, neden: null, yazilamayan: null, ...ek });
const SMARTES: SmartesEmirDurumlariCevabi = { emirler: [
  { emirId: 1, devreye: null, toplam: { durum: 'durdu', gonderilmez: null, gonderilen: 0, toplam: 2, opNo: 20, neden: NEDEN }, adimlar: [smartesAdimi(11, 20, 'durdu', { neden: NEDEN })] },
  { emirId: 2, devreye: null, toplam: { durum: 'smartesten', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: null, neden: null },
    adimlar: [smartesAdimi(21, 40, 'smartesten', { yazilamayan: { saglam: 281, hatali: 0, duzeltme: 0, satir: 1, nedenler: [{ kisa: 'Önceki adımın parçası bu istasyonda yetmiyor', metin: 'ORN uzun neden' }] } })] },
  { emirId: 3, devreye: null, toplam: { durum: null, gonderilmez: 'esleme-yok', gonderilen: 0, toplam: 0, opNo: null, neden: null }, adimlar: [smartesAdimi(31, 10, null)] },
] };

const talep = (n: number, ek: Partial<Talebim>): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, sayi: n, no: `ORN-ST-${String(n)}`, baslik: `ORN Alüminyum lama ${String(n)}`, durum: 'talep_onayda', ihtiyacTarihi: '2027-01-12', olusturma: ZAMAN,
  uretimEmriNo: null, kaynak: 'elle', talepEdenAdi: 'ORN Planlamacı', oncelik: 'normal', benim: false,
  kalemler: [{ ad: 'ORN lama', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
const TALEPLER: Talebim[] = [
  talep(1, { durum: 'siparis_verildi', emirIptali: { iptal: 1, emirli: 1 } }), talep(2, { oncelik: 'acil' }), talep(3, {}),
  talep(4, { baslik: `ORN Alüminyum lama 4, ${Array.from({ length: 9 }, (_, i) => `ORN kalem ${String(i + 1)}`).join(', ')}` }),
];
const LOGO: LogoRozetCevabi = { durumlar: [
  { id: 1, durum: 'durdu', kayitNo: null, neden: 'ORN birim Logo\'da yok', elle: false }, { id: 2, durum: 'sirada', kayitNo: null, neden: null, elle: false },
] };

const muayene = (n: number, sonuc: string, uygun: string) => ({ koleksiyon: 'insp', kimlik: `orn-mua-${String(n)}`, surum: n, govde: {
  no: `ORN-MUA-000${String(n)}`, lot: `ORN-LOT-00${String(n)}`, not: '', rev: 'A', tur: 'Proses', emir: '', fchk: [], gchk: [], sonuc, tarih: '2026-12-26', miktar: 20, numune: 5, aqlPlan: '', cizimId: '', parcaNo: 'ORN-P-1',
  faiNeden: '', parcaAdi: 'ORN Flanş', faiKapsam: '', muayeneci: 'ORN Kaliteci', tedarikci: '', guncelleme: ZAMAN,
  chars: [{ ad: 'Delik çapı Ø12 H7', alt: '0', tip: 'Değişken', ust: '0.018', balon: 1, cihaz: '', olcum: '12.031', sonuc: uygun, nominal: '12' }],
} });
const BITEN = [muayene(1, 'Ret', 'NOK'), muayene(2, 'Kabul', 'OK'), muayene(3, 'Kabul', 'OK'), muayene(4, 'Kabul', 'OK')];
const BEKLEYEN = [muayene(1, 'Devam ediyor', ''), muayene(2, 'Beklemede', 'OK'), muayene(3, 'Devam ediyor', ''), muayene(4, 'Beklemede', 'OK')];

const onay = (id: number, ek: Partial<OnaySatiri> = {}): OnaySatiri => ({
  id, tur: 'malzemeler.kart-onay-bekliyor', modul: 'malzemeler', baslik: `Onay bekleyen malzeme kartı: ORN-K-0000${String(id)}`, metin: `ORN-K-0000${String(id)} · ORN Dolgu kartı 0${String(id)}`, yol: '/malzemeler',
  geldi: ZAMAN, kapandi: null, sonuc: null, kararVerenAdi: null, vekaletenAdi: null, kendiGonderdi: null, ...ek,
});
const ONAYLAR: OnaylarCevabi = { kayitlar: [onay(1, { kendiGonderdi: 'onaylayabilir' }), onay(2), onay(3), onay(4)], sayaclar: { bekleyen: 4 } };

interface Liste { ad: string; yol: string; tablo: string; dugme: RegExp | null; hazirla: (p: Page) => Promise<unknown> }
const LISTELER: readonly Liste[] = [
  { ad: 'Depo işleri', yol: '/stok', tablo: 'Bekleyen depo işleri', dugme: /^(Teslim et|Aç)$/,
    hazirla: (p) => p.route('**/api/stok/isler', cevap({ satirlar: ISLER, sayilar: SAYI, okunamayanlar: [] } satisfies IslerCevabi)) },
  { ad: 'Üretim Emirleri', yol: '/uretim-emirleri', tablo: 'Üretim emirleri', dugme: null, hazirla: emirleriHazirla },
  { ad: 'Talepler', yol: '/satin-alma/talepler', tablo: 'Talepler', dugme: null, hazirla: talepleriHazirla },
  { ad: 'Biten muayeneler', yol: '/kalite-merkezi/biten-muayeneler', tablo: 'Biten muayeneler', dugme: /^Rapor/,
    hazirla: (p) => p.route('**/api/kalite-merkezi/degisiklikler?*', (r) => r.fulfill({ json: { surum: 9, degisiklikler: r.request().url().endsWith('sonra=0') ? BITEN : [] } })) },
  { ad: 'Bekleyen muayeneler', yol: '/kalite-merkezi/muayeneler', tablo: 'Bekleyen muayeneler', dugme: /^Rapor/,
    hazirla: (p) => p.route('**/api/kalite-merkezi/degisiklikler?*', (r) => r.fulfill({ json: { surum: 9, degisiklikler: r.request().url().endsWith('sonra=0') ? BEKLEYEN : [] } })) },
  { ad: 'Onaylar', yol: '/onaylar', tablo: 'Bekleyen onaylar', dugme: null, hazirla: (p) => p.route('**/api/bildirimler/onaylar?durum=bekleyen', cevap(ONAYLAR)) },
];
async function emirleriHazirla(p: Page): Promise<void> {
  await p.route(/\/api\/uretim-emirleri\?/, cevap(izlemeListeCevabi.parse({ emirler: EMIRLER })));
  await p.route(/\/api\/smartes\/emir-durumlari\?/, cevap(SMARTES));
}
async function talepleriHazirla(p: Page): Promise<void> {
  await p.route('**/api/satin-alma-taleplerim?*', cevap({ talepler: TALEPLER, toplam: TALEPLER.length } satisfies TaleplerimCevabi));
  await p.route('**/api/satin-alma-on-talepleri', cevap({ onTalepler: [], yoksayilanlar: [] }));
  await p.route('**/api/logo/belge-durumlari?*', cevap(LOGO));
}

for (const l of LISTELER) {
  test(`${l.ad}: ekrana en az üç kayıt sığar, düğmesi görünür; "Ayrıntı" açılınca ve büyük yazıda sayfa taşmaz`, async ({ page, ac, ag }) => {
    await l.hazirla(page);
    await ac(l.yol);
    const tablo = page.getByRole('table', { name: l.tablo });
    const kayitlar = tablo.locator('tr[data-kisa]');
    await expect(kayitlar.nth(2)).toBeVisible({ timeout: 20_000 });
    // İlk kayıt listenin üstüne getirilince, menü şeridi ile alt çubuk arasındaki yere bütünüyle sığan kayıtlar.
    const sigan = () => kayitlar.evaluateAll((s) => { const [ust, alan] = [s[0]!.getBoundingClientRect().top, document.querySelector('main.tc-kabuk-icerik')!.clientHeight]; return s.filter((x) => x.getBoundingClientRect().bottom - ust <= alan).length; });
    await expect.poll(sigan, { message: 'ekrana sığan kayıt' }).toBeGreaterThanOrEqual(3);
    // Sayfa başı da kısadır: sayfa açılınca, kaydırmadan, ilk kayıt düğmesiyle birlikte görünür.
    const ilkinAlti = () => kayitlar.first().evaluate((x) => x.getBoundingClientRect().bottom - document.querySelector('main.tc-kabuk-icerik')!.getBoundingClientRect().bottom);
    await expect.poll(ilkinAlti, { message: 'ilk kaydın alt kenarı, alt çubuğa göre' }).toBeLessThanOrEqual(0);
    if (l.dugme !== null) for (let i = 0; i < 3; i++) await expect(kayitlar.nth(i).getByRole('button', { name: l.dugme })).toBeVisible();
    expect(await tasmaOlc(page)).toEqual({ belge: 0, cerceve: null });
    await page.screenshot({ path: test.info().outputPath('kapali.png') });
    expect(await asiliNokta(tablo), 'satır sonunda asılı nokta').toBe(0);
    await ayrintilariAc(tablo);
    expect(await tasmaOlc(page)).toEqual({ belge: 0, cerceve: null });
    await yazi130(page);
    await ac(l.yol);
    await expect(kayitlar.nth(2)).toBeVisible({ timeout: 20_000 });
    expect(await asiliNokta(tablo), 'yazı %130, asılı nokta').toBe(0);
    await ayrintilariAc(tablo);
    expect(await tasmaOlc(page), 'yazı %130').toEqual({ belge: 0, cerceve: null });
    expect(ag.yazmalar).toEqual([]);
  });
}

test('Depo işleri: sayılar tek ince sıradadır, sığmayan yana kayar; tanıtım cümlesi yazmaz; uzun açıklama kapalı kayıtta kısalır, "Ayrıntı"da bütündür', async ({ page, ac }) => {
  await LISTELER[0]!.hazirla(page);
  await ac('/stok');
  const serit = page.getByRole('group', { name: 'Depo işleri özeti' });
  await expect(serit.getByRole('button').first()).toBeVisible({ timeout: 20_000 });
  const olcu = await serit.evaluate((x) => ({ siralar: new Set([...x.children].map((k) => Math.round(k.getBoundingClientRect().top))).size, kayar: x.scrollWidth > x.clientWidth, boy: x.getBoundingClientRect().height }));
  expect(olcu).toMatchObject({ siralar: 1, kayar: true });
  expect(olcu.boy).toBeLessThanOrEqual(48);
  await expect(page.locator('.tc-stok-depo-isleri > .tc-stok-bas .tc-stok-alt')).toBeHidden();
  const tablo = page.getByRole('table', { name: 'Bekleyen depo işleri' });
  const aciklama = tablo.locator('tr[data-kisa] .tc-kisa-not').first();
  expect(await kesilen(aciklama)).toBeGreaterThan(8);
  await ayrintilariAc(tablo);
  expect(await kesilen(aciklama)).toBeLessThanOrEqual(1);
});

test('Üretim Emirleri: durmuş SmartES gönderimi ve yazılamayan sayım kapalı kayıtta görünür, nedeni "Ayrıntı"da okunur; gönderilmeyen emrin çizgisi yer tutmaz', async ({ page, ac }) => {
  await emirleriHazirla(page);
  await ac('/uretim-emirleri');
  const tablo = page.getByRole('table', { name: 'Üretim emirleri' });
  const kayit = (n: number) => tablo.locator('tr[data-kisa]').filter({ hasText: `ORN Flanş ${String(n)}` });
  await expect(kayit(1)).toContainText(/SmartES: Durdu.*OP 20 Frezeleme/, { timeout: 20_000 });
  await expect(kayit(2)).toContainText(/Yazılamayan sayım.*OP 40.*281 adet/);
  await expect(kayit(3)).not.toContainText('SmartES');
  await page.screenshot({ path: test.info().outputPath('uyarilar.png') });
  const boy = (await kayit(1).boundingBox())!.height;
  await ayrintilariAc(tablo);
  const neden = kayit(1).locator('td[data-sutun="smartes"]').getByText(NEDEN);
  expect((await neden.boundingBox())!.height, 'neden okunur').toBeGreaterThan(8);
  await expect(kayit(2).locator('td[data-sutun="smartes"]')).toBeVisible();
  // Açılan kayıtta uyarı yalnız kendi sütunundadır.
  await expect(kayit(1).locator('.tc-kisa')).not.toContainText('SmartES');
  await expect(kayit(2).locator('.tc-kisa')).not.toContainText('Yazılamayan');
  await expect(kayit(3).locator('td[data-sutun="smartes"]')).toBeHidden();
  expect((await kayit(1).boundingBox())!.height).toBeGreaterThan(boy);
  // Numaranın bağlantısı parmakla basılacak boydadır, "Ayrıntı" düğmesinin üstüne binmez.
  const [bag, dugme] = [(await kayit(3).getByRole('link', { name: /^ORN-UE-/ }).boundingBox())!, (await kayit(3).getByRole('button', { name: /^Ayrıntıyı gizle/ }).boundingBox())!];
  expect(bag.height).toBeGreaterThanOrEqual(44);
  expect(bag.y + bag.height).toBeLessThanOrEqual(dugme.y);
});

test('Talepler: Logo\'da duran talep, emri iptal edilen ve acil talep kapalı kayıtta görünür; sorunsuz Logo durumu ve uzun başlığın bütünü "Ayrıntı"da', async ({ page, ac }) => {
  await talepleriHazirla(page);
  await ac('/satin-alma/talepler');
  const tablo = page.getByRole('table', { name: 'Talepler' });
  const kayit = (n: number) => tablo.locator('tr[data-kisa]').filter({ hasText: `ORN Alüminyum lama ${String(n)}` });
  await expect(kayit(1)).toContainText('Logo: Durdu', { timeout: 20_000 });
  await expect(kayit(1)).toContainText('Emri iptal edildi');
  await expect(kayit(2)).toContainText('Acil');
  await expect(kayit(2)).not.toContainText('Logo');
  await page.screenshot({ path: test.info().outputPath('uyarilar.png') });
  // Çok kalemli talebin başlığı kapalı kaydı uzatmaz; açılınca bütünü okunur.
  const uzunBaslik = kayit(4).locator('.tc-kisa-baslik');
  expect(await kesilen(uzunBaslik)).toBeGreaterThan(8);
  await ayrintilariAc(tablo);
  expect(await kesilen(uzunBaslik)).toBeLessThanOrEqual(1);
  await expect(kayit(2).locator('td[data-sutun="logo"]')).toContainText('Sırada');
  await expect(kayit(1).locator('td[data-sutun="logo"]')).toContainText('Durdu');
  await expect(kayit(1).locator('.tc-kisa')).not.toContainText('Logo');
});
