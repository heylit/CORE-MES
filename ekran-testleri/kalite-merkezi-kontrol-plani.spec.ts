import type { Locator, Page } from '@playwright/test';
import { expect, kesilenBasliklar, masaustuDesteksiz, tasmaOlc, test } from './ortak.ts';

// Kontrol planı penceresi (3848-3): Resim ve modeller ekranında araç çubuğundan açılır; üç genişlikte yatay taşma yok; düzenleme
// açılır ve kaydetmeden kapanır (onaysız hesabın düzenleyememesi istemci testinde: örnek hesapların hepsi onaylıdır ya da sayfayı görmez). Cevap sahte veridir: örnek veride balonlu resim yoktur; biçim sunucu testiyle (kontrol-plani.test.ts) aynıdır.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const balon = (no: number, o: Record<string, unknown> = {}) => ({
  id: no, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.98', ust: '10.02', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 20 * no, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null, ...o,
});
const RESIM = {
  id: 1, malzemeNo: 900001, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN- gövde resmi', revizyon: 'C', aktif: true, surum: 3,
  eklendi: '2026-11-20T08:00:00.000Z', gruplarSurum: 2, karakteristikSurum: 2, kontrolAsamasi: 'on_seri', kontrolTablosuSurum: 4,
  balonlar: [
    balon(1, { kritik: true, sinif: 'CC', alet: 'ORN- mikrometre', yontem: 'elle', olusturanOperasyonId: 101, tepkiPlani: 'ORN- tezgâhı durdur, son 50 parçayı ayır, kaliteye haber ver' }),
    balon(2, { tolerans: '±0,05', alt: null, ust: null, sinif: 'SC', yontem: 'cmm', olusturanOperasyonId: 102, siklik: 'Her 20 parça' }),
    balon(3, { nominal: 'Ra 1,6', tur: 'Yüzey', alt: null, ust: '1.6' }),
  ],
  gruplar: [
    { id: 5, ad: 'Çaplar', balonlar: [1, 2], operasyonlar: [{ operasyonId: 101, opNo: 10 }, { operasyonId: 102, opNo: 20 }] },
  ],
};
const PARCA = {
  resimler: [RESIM], alinmamis: 0,
  operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Torna ön işleme' }, { operasyonId: 102, opNo: 20, ad: 'Freze son işleme' }],
  numunePlanlari: [
    { opNo: 10, surum: 1, kurallar: [{ kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }, { kimlik: 'b', ne: 'her', n: 50, kim: ['operator'], balonlar: 'kritik' }] },
  ],
};

// 3970 a: PFMEA bağlı görünüm; Z1 balon 1'e, Z3 proses satırına bağlı, Z4 karşılıksız yüksek AP (eksik satırı).
const PFMEA = { bagli: true, pfmea: { surum: 2, yayinliRevizyon: 2, zincirler: [
  { zincirNo: 1, opNo: 10, balonNo: 1, hataTuru: 'ORN- çap büyük', etki: null, siddet: 8, neden: 'ORN- takım aşınması', onleme: 'ORN- takım ömrü sayacı', tespit: 'ORN- ilk parça ölçümü', oncelik: 'yuksek' },
  { zincirNo: 3, opNo: 20, balonNo: null, hataTuru: 'ORN- sertlik düşük', etki: null, siddet: 7, neden: 'ORN- fırın sıcaklığı sapması', onleme: 'ORN- fırın kaydı', tespit: null, oncelik: 'orta' },
  { zincirNo: 4, opNo: 20, balonNo: null, hataTuru: 'ORN- çapak', etki: null, siddet: 6, neden: 'ORN- soğutma basıncı düşük', onleme: null, tespit: 'ORN- gözle kontrol', oncelik: 'yuksek' },
] } };
const PROSES = [{ operasyonId: 102, kayitliOpNo: 20, opNo: 20, karakteristik: 'ORN- fırın sıcaklığı', spesifikasyon: 'ORN-STD-1', olcum: 'Fırın kaydı', numune: '1', siklik: 'Her parti', tepki: 'ORN- partiyi ayır', zincirNo: 3 }];

async function sahte(page: Page, pfmea: unknown = { pfmea: null, bagli: false }, parca: unknown = PARCA): Promise<void> {
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: pfmea }));
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: parca }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: PDF, contentType: 'application/pdf' }));
}

// 4207 C, 4307 c: tablolar Tablo kipindeki çalışma alanının sekmeleridir (üç genişlikte aynı yol; sayfa kip=tablo ile açılır).
// 4207 dilim 4: ızgara hücresi; hücreye bas, yaz, alandan çık (Tab ile).
async function hucreYaz(p: Locator, ad: string, deger: string): Promise<void> {
  await p.getByRole('button', { name: new RegExp(`^${ad}:`) }).click();
  const g = p.getByLabel(ad, { exact: true });
  await g.fill(deger);
  // Tab yazar ve sağdaki hücreyi açar; o hücre Esc ile değişmeden kapanır (sonraki tıklama açık girdiye çarpmasın).
  await g.press('Tab');
  await acikHucreyiKapat(p);
}
async function acikHucreyiKapat(p: Locator): Promise<void> {
  const acik = p.locator('.tc-dt-girdi');
  if (await acik.count() > 0) await acik.first().press('Escape');
  await expect(acik).toHaveCount(0);
}

async function isSekmesi(page: Page, ad: string): Promise<Locator> {
  const alan = page.getByRole('region', { name: 'Çalışma alanı' });
  // 4307 c: sekmeler resmin üstündeki tek sıradadır, paneller çalışma alanında.
  await page.getByRole('tablist', { name: 'Çalışma alanı' }).getByRole('tab', { name: ad, exact: true }).click();
  const panel = alan.getByRole('tabpanel', { name: ad, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('kontrol planı açılır: aşama, sütunlar, tepki planı; yatay taşma yok; düzenleme penceresi kaydetmeden kapanır', async ({ page, ag, ac }, bilgi) => {
    await sahte(page);
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    await expect(p.getByText(/Aşama: Ön seri/)).toBeVisible();
    await expect(p.getByText('ORN- tezgâhı durdur, son 50 parçayı ayır, kaliteye haber ver').first()).toBeVisible();
    await expect(p.getByText('Ölçüm tanımlı değil').first()).toBeVisible();
    // 3998-4: yayınsız plan durumu ve Yayınla düğmesi alt şeritte (üç genişlikte).
    await expect(p.getByText('Kontrol planı yayınlanmadı.')).toBeVisible();
    await expect(p.getByRole('button', { name: 'Yayınla' })).toBeVisible();
    // Yayın geri alınmaz: düğme önce onay sorar; vazgeçince istek gitmez (aşağıda yazma yok denetlenir).
    await p.getByRole('button', { name: 'Yayınla' }).click();
    const onay = page.getByRole('dialog', { name: 'Kontrol planı yayınlansın mı?' });
    await expect(onay).toBeVisible();
    await onay.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(onay).toBeHidden();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(await kesilenBasliklar(page)).toEqual([]);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani.png'), fullPage: true });
    await p.getByRole('button', { name: 'Planı düzenle' }).click();
    await expect(p.getByLabel('Aşama')).toHaveValue('on_seri');
    await hucreYaz(p, 'Balon 3 Tepki planı', 'ORN- yeniden işle');
    expect((await tasmaOlc(page)).belge, 'yatay taşma (düzenleme)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-duzenle.png'), fullPage: true });
    await p.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(p.getByRole('button', { name: 'Planı düzenle' })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => y.includes('kontrol-tablosu') || y.includes('kontrol-plani/yayinla')), 'vazgeçince yazılmaz').toEqual([]);
  });

  test('4999: operasyonu belirsiz proses satırı ve numarasını başka operasyona bırakan numune planı görünür, taşmaz', async ({ page, ag, ac }, bilgi) => {
    const belirsiz = { ...PROSES[0], operasyonId: null, kayitliOpNo: 20, opNo: null, zincirNo: null };
    await sahte(page, PFMEA, {
      ...PARCA, resimler: [{ ...RESIM, prosesKarakteristikleri: [...PROSES, belirsiz] }],
      bagsizNumunePlanlari: [{ opNo: 20, operasyonId: 103, surum: 2, kurallar: [{ kimlik: 'e', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }] }],
    });
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    await expect(p.getByText('Belirsiz (eski Op 20)').first()).toBeVisible();
    await expect(p.getByText(/hangi operasyona ait olduğu bilinmiyor/)).toBeInViewport();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-belirsiz.png'), fullPage: true });
    await p.getByRole('button', { name: 'Planı düzenle' }).click();
    await expect(p.getByRole('button', { name: /^Proses satırı 2 Operasyon: Belirsiz/ })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma (düzenleme)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-belirsiz-duzenle.png'), fullPage: true });
    await p.getByRole('button', { name: 'Vazgeç' }).click();
    const n = await isSekmesi(page, 'Numune');
    await expect(n.getByText(/^Eski Op 20/)).toBeVisible();
    await expect(n.getByText('Rotada yok')).toBeVisible();
    await page.screenshot({ path: bilgi.outputPath('numune-bagsiz.png'), fullPage: true });
    expect(ag.hatalar).toEqual([]);
  });

  test('düzenlemede tablonun sonundaki düğme widget şeridinin altında kalmaz (5371 P7)', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g360', 'telefonda şerit yok');
    await masaustuDesteksiz(page);
    await sahte(page, PFMEA, { ...PARCA, resimler: [{ ...RESIM, prosesKarakteristikleri: PROSES }] });
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    await expect(page.getByRole('region', { name: 'Widget şeridi' })).toBeVisible();
    await p.getByRole('button', { name: 'Planı düzenle' }).click();
    const ekle = p.getByRole('button', { name: 'Proses satırı ekle' });
    await expect(ekle).toBeVisible();
    // Panel kendi içinde, dar ekranda sayfa da kayar. Sona inilip yerler oturunca düğmenin ortasında şerit ya da yapışkan çubuk değil düğmenin kendisi durur.
    let onceki = '';
    await expect(async () => {
      const [yer, ustteki] = await ekle.evaluate((d) => {
        for (let k = d.parentElement; k !== null; k = k.parentElement) k.scrollTop = k.scrollHeight;
        const r = d.getBoundingClientRect(), s = document.querySelector('.tc-wg-serit')?.getBoundingClientRect();
        const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return [`${String(r.top)} ${String(s?.top)}`, el !== null && d.contains(el) ? 'düğme' : el?.closest('.tc-wg-serit') ? 'şerit' : 'başka'] as const;
      });
      const oturdu = yer === onceki;
      onceki = yer;
      expect(oturdu, 'yerler oturdu').toBe(true);
      expect(ustteki).toBe('düğme');
    }).toPass({ intervals: [400], timeout: 10_000 });
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-serit.png') });
  });

  test('3970 a: PFMEA bağlı plan: yöntem ve zincir sütunu, proses satırı, eksik satırı; proses satırı düzenlemesi taşmaz', async ({ page, ag, ac }, bilgi) => {
    await sahte(page, PFMEA, { ...PARCA, resimler: [{ ...RESIM, prosesKarakteristikleri: PROSES }] });
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    await expect(p.getByText(/PFMEA Rev 2 ile bağlı · 1 eksik/)).toBeVisible();
    await expect(p.getByText('Önleme: ORN- takım ömrü sayacı · Tespit: ORN- ilk parça ölçümü').first()).toBeVisible();
    await expect(p.getByText(/^ORN- fırın sıcaklığı/).first()).toBeVisible();
    await expect(p.getByText('ORN- soğutma basıncı düşük').first()).toBeVisible();
    await expect(p.getByText(/Proses satırı yok$/).first()).toBeVisible();
    // Eksik yazısı hücresinden taşmaz (komşu Zincir sütununa binmez).
    const tasan = await p.locator('.km-st-kp-eksik').evaluateAll((l) => l.filter((e) => {
      const h = e.closest('td'); return h !== null && e.getBoundingClientRect().right > h.getBoundingClientRect().right + 1;
    }).length);
    expect(tasan, 'eksik yazısı hücrede').toBe(0);
    if (bilgi.project.name === 'g1280') {
      // PFMEA sütunları Sınıf'ın arkasında, kaydırmadan görünür.
      const baslik = await p.getByRole('columnheader', { name: 'Zincir' }).boundingBox();
      const pencere = await p.boundingBox();
      expect(baslik && pencere ? baslik.x + baslik.width <= pencere.x + pencere.width : false, 'Zincir ilk ekranda').toBe(true);
    }
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(await kesilenBasliklar(page)).toEqual([]);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-pfmea.png'), fullPage: true });
    await p.getByRole('button', { name: 'Planı düzenle' }).click();
    await p.getByRole('button', { name: 'Proses satırı ekle' }).click();
    // Yeni satırda karakteristik hücresi açılır; boş bırakılıp zincir seçilince zincirin nedeni ve operasyonu dolar.
    await p.getByLabel('Proses satırı 2 Karakteristik', { exact: true }).press('Escape');
    await hucreYaz(p, 'Proses satırı 2 PFMEA zinciri', '4');
    await expect(p.getByRole('button', { name: /^Proses satırı 2 Karakteristik: ORN- soğutma basıncı düşük/ })).toBeVisible();
    await expect(p.getByRole('button', { name: /^Proses satırı 2 Operasyon: Op 20/ })).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma (proses düzenleme)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-proses-duzenle.png'), fullPage: true });
    await p.getByRole('button', { name: 'Vazgeç' }).click();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => y.includes('kontrol-tablosu')), 'vazgeçince yazılmaz').toEqual([]);
  });
});

// 4207 dilim 4: balonun Excel alanları ızgarada yazılır; tek Kaydet önce balon planını (bütün balonlar), sonra tepkiyi dönen plan sürümüyle yazar.
// Ters sınır hücreyi kırmızı yapar ve Kaydet'i kapatır. Excel'e ver dosya indirir, yazmaz.
test.describe('yönetici ızgara', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('4207 dilim 4: hücre içinde yazılır, ters sınırda Kaydet kapalı, kayıt sırası balon planı sonra kontrol tablosu; Excel\'e ver', async ({ page, ag, ac }, bilgi) => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const resim = { ...RESIM, balonlar: RESIM.balonlar.map((b) => ({ ...b, ayrinti })) };
    await sahte(page, { pfmea: null, bagli: false }, { ...PARCA, resimler: [resim] });
    const yazilan: { uc: string; govde: unknown }[] = [];
    await page.route('**/api/kalite-merkezi/studyo/resimler/1/balonlar', (r) => {
      yazilan.push({ uc: 'balonlar', govde: r.request().postDataJSON() as unknown });
      return r.fulfill({ json: { resim: { ...resim, surum: 4 } } });
    });
    await page.route('**/api/kalite-merkezi/studyo/resimler/1/kontrol-tablosu', (r) => {
      yazilan.push({ uc: 'kontrol-tablosu', govde: r.request().postDataJSON() as unknown });
      return r.fulfill({ json: { resim: { ...resim, surum: 4, kontrolTablosuSurum: 5 } } });
    });
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    const indirme = page.waitForEvent('download');
    await p.getByRole('button', { name: "Excel'e ver" }).click();
    expect((await indirme).suggestedFilename()).toBe('kontrol-plani-1-rev-C.xlsx');
    await p.getByRole('button', { name: 'Planı düzenle' }).click();
    await hucreYaz(p, 'Balon 2 Tanım', 'ORN- yuva çapı');
    await hucreYaz(p, 'Balon 2 Ölçüm ekipmanı', 'Mikrometre');
    await hucreYaz(p, 'Balon 3 Alt sınır', '2');
    await expect(p.getByText('Üst sınır alttan küçük.').first()).toBeVisible();
    await expect(p.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
    // Kaydet kapalıyken neden düğmelerin yanında görünür; uzun ızgarada alt çubuk yapışık, Kaydet ekranda kalır.
    await expect(page.getByText('1 hücre hatalı: Balon 3 Üst sınır. Düzeltince Kaydet açılır.')).toBeVisible();
    const kaydetKutusu = await p.getByRole('button', { name: 'Kaydet' }).boundingBox();
    expect((kaydetKutusu?.y ?? Infinity) + (kaydetKutusu?.height ?? 0), 'Kaydet ekranda').toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma (ızgara)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-izgara.png'), fullPage: true });
    await hucreYaz(p, 'Balon 3 Alt sınır', '');
    await hucreYaz(p, 'Balon 2 Tepki planı', 'ORN- ayır');
    await p.getByRole('button', { name: 'Kaydet' }).click();
    await expect.poll(() => yazilan.map((y) => y.uc)).toEqual(['balonlar', 'kontrol-tablosu']);
    const balonlar = (yazilan[0]?.govde as { surum: number; balonlar: { no: number; alet: string | null; alt: string | null; ayrinti?: { tanim: string | null } }[] });
    expect(balonlar.surum).toBe(3);
    expect(balonlar.balonlar.map((b) => b.no)).toEqual([1, 2, 3]);
    expect(balonlar.balonlar[1]).toMatchObject({ alet: 'Mikrometre', ayrinti: { tanim: 'ORN- yuva çapı' } });
    expect(balonlar.balonlar[2]).toMatchObject({ alt: null });
    expect(yazilan[1]?.govde).toMatchObject({ surum: 4, planSurum: 4, tepkiler: [{ no: 1, tepki: RESIM.balonlar[0]?.tepkiPlani }, { no: 2, tepki: 'ORN- ayır' }] });
    expect(ag.hatalar).toEqual([]);
  });
});

// 4207 dilim 5: Excel'e ver dosyası Excel'de düzeltilip "Excel'den al" ile geri yüklenir; önizlemede fark görünür, Hepsini yaz aynı iki uçla yazar.
test.describe('yönetici Excel\'den al', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('4207 dilim 5: Excel\'e ver dosyası düzeltilip geri alınır; sınıf değişikliği satırı hatalı yapar', async ({ page, ag, ac }, bilgi) => {
    const ExcelJS = (await import('exceljs')).default;
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const resim = { ...RESIM, balonlar: RESIM.balonlar.map((b) => ({ ...b, ayrinti })) };
    await sahte(page, { pfmea: null, bagli: false }, { ...PARCA, resimler: [resim] });
    const yazilan: { uc: string; govde: unknown }[] = [];
    await page.route('**/api/kalite-merkezi/studyo/resimler/1/balonlar', (r) => {
      yazilan.push({ uc: 'balonlar', govde: r.request().postDataJSON() as unknown });
      return r.fulfill({ json: { resim: { ...resim, surum: 4 } } });
    });
    await page.route('**/api/kalite-merkezi/studyo/resimler/1/kontrol-tablosu', (r) => {
      yazilan.push({ uc: 'kontrol-tablosu', govde: r.request().postDataJSON() as unknown });
      return r.fulfill({ json: { resim: { ...resim, surum: 4, kontrolTablosuSurum: 5 } } });
    });
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    const indirme = page.waitForEvent('download');
    await p.getByRole('button', { name: "Excel'e ver" }).click();
    const yol = await (await indirme).path();
    // Excel'de düzeltme: balon 2'ye tanım (sütun 6) ve tepki (17); ikinci dosyada ayrıca balon 1'in sınıfı (3) değiştirilir.
    const duzelt = async (sinif: boolean): Promise<Buffer> => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(yol);
      const ws = wb.getWorksheet('Balonlama_Listesi');
      if (!ws) throw new Error('Balonlama_Listesi yok');
      ws.getRow(3).getCell(6).value = 'ORN- yuva çapı';
      ws.getRow(3).getCell(17).value = 'ORN- ayır';
      if (sinif) ws.getRow(2).getCell(3).value = 'SC';
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    await p.getByRole('button', { name: "Excel'den al" }).click();
    const pencere = page.getByRole('dialog', { name: /Kontrol planı: Excel ile toplu giriş/ });
    const dosyaAdi = 'kontrol-plani-1-rev-C.xlsx';
    const tur = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    await pencere.getByLabel('Excel dosyası').setInputFiles({ name: dosyaAdi, mimeType: tur, buffer: await duzelt(true) });
    await expect(pencere.getByText('Kritiklik Sınıfı bu sayfada değişmez.')).toBeVisible();
    await expect(pencere.getByRole('button', { name: /Hepsini yaz/ })).toBeDisabled();
    await pencere.getByRole('button', { name: 'Başka dosya' }).click();
    await pencere.getByLabel('Excel dosyası').setInputFiles({ name: dosyaAdi, mimeType: tur, buffer: await duzelt(false) });
    await expect(pencere.getByText('Teknik Resim Tanımı: (boş) → ORN- yuva çapı')).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma (Excel önizleme)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-excelden-al.png') });
    await pencere.getByRole('button', { name: /Hepsini yaz \(1 satır\)/ }).click();
    // Kontrol tablosu sürümü değişince sekme yeniden kurulur, pencere kapanır; sonuç bildirimde.
    await expect(page.getByText("Kontrol planı Excel'den alındı: 1 balon güncellendi.")).toBeVisible();
    expect(yazilan.map((y) => y.uc)).toEqual(['balonlar', 'kontrol-tablosu']);
    const balonlar = (yazilan[0]?.govde as { surum: number; balonlar: { no: number; alt: string | null; ust: string | null; ayrinti?: { tanim: string | null } }[] });
    expect(balonlar.balonlar.map((b) => b.no)).toEqual([1, 2, 3]);
    expect(balonlar.balonlar[1]).toMatchObject({ ayrinti: { tanim: 'ORN- yuva çapı' } });
    expect(balonlar.balonlar[2]).toMatchObject({ alt: null, ust: '1.6' });
    expect(yazilan[1]?.govde).toMatchObject({ surum: 4, planSurum: 4, tepkiler: [{ no: 1, tepki: RESIM.balonlar[0]?.tepkiPlani }, { no: 2, tepki: 'ORN- ayır' }] });
    expect(ag.hatalar).toEqual([]);
  });
});

// 4207 dilim 6b (kullanıcı kararı c, 06.12): sınıfa göre sıklık önerisi kaynaksız taslak tablodur; şerit bunu yazar, düğme yalnız
// sıklığı boş sınıflı balonu (örnek veride balon 1, CC) doldurur, dolu sıklık (balon 2, SC) ve sınıfsız balon (3) değişmez.
test.describe('yönetici sıklık önerisi', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('4207 dilim 6b: şerit taslak tabloyu söyler; öneri yalnız boş sıklığı doldurur ve Kaydet ile gider', async ({ page, ag, ac }, bilgi) => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const resim = { ...RESIM, balonlar: RESIM.balonlar.map((b) => ({ ...b, ayrinti })) };
    await sahte(page, { pfmea: null, bagli: false }, { ...PARCA, resimler: [resim] });
    const yazilan: { uc: string; govde: unknown }[] = [];
    await page.route('**/api/kalite-merkezi/studyo/resimler/1/balonlar', (r) => {
      yazilan.push({ uc: 'balonlar', govde: r.request().postDataJSON() as unknown });
      return r.fulfill({ json: { resim: { ...resim, surum: 4 } } });
    });
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    await expect(p.getByRole('button', { name: 'Sınıfa göre sıklık öner' })).toHaveCount(0);
    await p.getByRole('button', { name: 'Planı düzenle' }).click();
    const serit = p.getByRole('status').filter({ hasText: 'sınıflı balonun sıklığı boş' });
    await expect(serit).toContainText('1 sınıflı balonun sıklığı boş. Taslak öneri tablosu');
    await expect(serit).toContainText('kalite rehberi gelince değişir');
    expect((await tasmaOlc(page)).belge, 'yatay taşma (öneri şeridi)').toBeLessThanOrEqual(0);
    await serit.scrollIntoViewIfNeeded();
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-siklik-onerisi.png'), fullPage: true });
    await p.getByRole('button', { name: 'Sınıfa göre sıklık öner' }).click();
    await expect(p.getByRole('button', { name: /^Balon 1 Sıklık: Her parça, değişti/ }).first()).toBeVisible();
    await expect(p.getByRole('button', { name: /^Balon 2 Sıklık: Her 20 parça/ }).first()).toBeVisible();
    await expect(serit).toHaveCount(0);
    // Hücre ekran dışında olabilir; ne yazıldığı görünür durum satırında (Arayüz bakışı 6b tur 1).
    const onay = p.getByRole('status').filter({ hasText: 'balonun sıklığı dolduruldu' });
    await expect(onay).toHaveText('1 balonun sıklığı dolduruldu: Balon 1 Her parça. Kaydet ile yazılır.');
    await expect(onay).toBeInViewport();
    await p.getByRole('button', { name: /^Balon 1 Sıklık: Her parça, değişti/ }).first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-siklik-onerildi.png'), fullPage: true });
    await p.getByRole('button', { name: 'Kaydet' }).click();
    await expect.poll(() => yazilan.map((y) => y.uc)).toEqual(['balonlar']);
    const g = (yazilan[0]?.govde as { balonlar: { no: number; siklik: string | null }[] }).balonlar.map((b) => [b.no, b.siklik]);
    expect(g).toEqual([[1, 'Her parça'], [2, 'Her 20 parça'], [3, null]]);
    expect(ag.hatalar).toEqual([]);
  });
});

// 4207-7c: sınıf PFMEA şiddetiyle uyuşmazsa uyarı. Balon 1 CC ama en yüksek şiddet 8; balon 3 sınıfsız ama şiddet 9.
// Kontrol planında sınıfın yanında kısa rozet ("Şiddet 8"), tam metin başlıkta; karakteristik matrisinin düzenlemesinde şiddet sütunu
// taslaktaki sınıfla anında değişir. Uyarı kaydı durdurmaz. Taşma yok.
test.describe('yönetici şiddet uyarısı', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('4207-7c: kontrol planında kısa rozet; matris düzenlemesinde sınıf değişince uyarı kalkar', async ({ page, ag, ac }, bilgi) => {
    const pfmea = { ...PFMEA, pfmea: { ...PFMEA.pfmea, zincirler: [...PFMEA.pfmea.zincirler,
      { zincirNo: 5, opNo: 10, balonNo: 3, hataTuru: 'ORN- yüzey çizik', etki: null, siddet: 9, neden: null, onleme: null, tespit: null, oncelik: 'orta' }] } };
    await sahte(page, pfmea);
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    const cc = p.getByTitle('PFMEA şiddeti 8: CC için 9-10 beklenir').first();
    await expect(cc).toBeVisible();
    await expect(cc).toHaveText(/^Şiddet 8 · 9-10 beklenir/);
    await expect(p.getByTitle('PFMEA şiddeti 9: CC ya da KK beklenir').first()).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma (kontrol planı)').toBeLessThanOrEqual(0);
    expect(await kesilenBasliklar(page)).toEqual([]);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-siddet.png'), fullPage: true });
    const m = await isSekmesi(page, 'Karakteristik matrisi');
    await m.getByRole('button', { name: /^Hepsi/ }).click();
    await expect(m.getByTitle('PFMEA şiddeti 9: CC ya da KK beklenir').first()).toBeVisible();
    await page.screenshot({ path: bilgi.outputPath('matris-siddet-okuma.png'), fullPage: true });
    await m.getByRole('button', { name: 'Sınıf ve oluşturanı düzenle' }).click();
    const uyari = m.getByText('PFMEA şiddeti 9: CC ya da KK beklenir', { exact: true });
    await expect(uyari.first()).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma (matris düzenleme)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('matris-siddet-duzenle.png'), fullPage: true });
    await hucreYaz(m, 'Balon 3 Sınıf', 'CC');
    await expect(uyari).toHaveCount(0);
    await page.screenshot({ path: bilgi.outputPath('matris-siddet-degisti.png'), fullPage: true });
    await expect(m.getByRole('button', { name: 'Kaydet' })).toBeEnabled();
    expect(ag.hatalar).toEqual([]);
  });
});

// 4207-7a: Excel'den panoyla yapıştırma. Başlıklı satırlar balon numarasıyla eşlenir; resimde olmayan balon hatalı satırdır, eklenmez.
// Eklenen alanlar taslakta değişti işaretli; pencere ve ızgara taşmaz. Kaydet'e basılmaz (yazma yok).
test.describe('yönetici Excel\'den yapıştır', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('4207-7a: yapıştırılan satırlar önizlenir, hatalı satır eklenmez, geçerli satır taslağa girer', async ({ page, ag, ac }, bilgi) => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const resim = { ...RESIM, balonlar: RESIM.balonlar.map((b) => ({ ...b, ayrinti })) };
    await sahte(page, { pfmea: null, bagli: false }, { ...PARCA, resimler: [resim] });
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    await p.getByRole('button', { name: 'Planı düzenle' }).click();
    // Tablo işlemleri tek düğme satırında (Arayüz bakışı 7a): geniş ekranda öneri ve yapıştır aynı satırda.
    const arac = p.getByRole('group', { name: 'Tablo işlemleri' });
    if ((page.viewportSize()?.width ?? 0) >= 768) {
      const a = await arac.getByRole('button', { name: 'Sınıfa göre sıklık öner' }).boundingBox();
      const b = await arac.getByRole('button', { name: "Excel'den yapıştır" }).boundingBox();
      expect(a !== null && b !== null && Math.abs(a.y - b.y) < 2, 'öneri ve yapıştır aynı satırda').toBe(true);
    }
    await arac.getByRole('button', { name: "Excel'den yapıştır" }).click();
    const pencere = page.getByRole('dialog', { name: "Excel'den yapıştır" });
    await pencere.getByLabel("Excel'den kopyaladığınız satırlar").fill([
      'Balon No\tTeknik Resim Tanımı\tAlt Limit\tÖlçüm Ekipmanı',
      '3\tORN- yüzey pürüzlülüğü, uzun açıklama metni dar ekranda kırılır\t\tPürüzlülük ölçer',
      '9\tORN- yok\t\t',
    ].join('\n'));
    await expect(pencere.getByText(/2 satır, 4 sütun tanındı \(başlıktan\) · 1 satır hatalı, eklenmez/)).toBeVisible();
    await expect(pencere.getByText(/Resimde 9 numaralı balon yok/)).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma (yapıştırma penceresi)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-yapistir.png'), fullPage: true });
    await pencere.getByRole('button', { name: '1 satırı ekle' }).click();
    await expect(pencere).toBeHidden();
    await expect(p.getByText("1 balon Excel'den yapıştırıldı: Balon 3 (Tanım, Ölçüm ekipmanı). Kaydet ile yazılır.")).toBeVisible();
    // Eklenen satırın ilk yapıştırılan hücresi görünür alana gelir (tablo kıvrımın altında olabilir).
    await expect(p.getByRole('button', { name: /^Balon 3 Tanım: ORN- yüzey pürüzlülüğü.*değişti/ }).filter({ visible: true }).first()).toBeInViewport();
    expect((await tasmaOlc(page)).belge, 'yatay taşma (ızgara)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-yapistirildi.png'), fullPage: true });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => y.includes('balonlar') || y.includes('kontrol-tablosu')), 'Kaydet basılmadı').toEqual([]);
  });

  test('4207-7b: Shift ile aralık seçilir, seçilenlere tek sütun yazılır; çubuk dar ekranda taşmaz', async ({ page, ag, ac }, bilgi) => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    // Uzun liste (40 balon): çubuk kaydırınca üstte kalır, yazılan ilk hücre görünür alana gelir (Arayüz bakışı).
    const cok = Array.from({ length: 37 }, (_, i) => balon(i + 4, { nominal: `Ø${String(i + 4)}` }));
    const resim = { ...RESIM, balonlar: [...RESIM.balonlar, ...cok].map((b) => ({ ...b, ayrinti })) };
    await sahte(page, { pfmea: null, bagli: false }, { ...PARCA, resimler: [resim] });
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    await p.getByRole('button', { name: 'Planı düzenle' }).click();
    await expect(p.getByRole('group', { name: 'Seçilenlere yaz' })).toHaveCount(0);
    await p.getByRole('checkbox', { name: 'Balon 1 seç' }).click();
    await p.getByRole('checkbox', { name: 'Balon 3 seç' }).click({ modifiers: ['Shift'] });
    const cubuk = p.getByRole('group', { name: 'Seçilenlere yaz' });
    await expect(cubuk.getByText('3 satır seçili')).toBeVisible();
    await p.getByRole('checkbox', { name: 'Balon 2 seç' }).click();
    await expect(cubuk.getByText('2 satır seçili')).toBeVisible();
    await cubuk.getByLabel('Sütun').selectOption({ label: 'Ölçüm ekipmanı' });
    await cubuk.getByLabel('Değer').selectOption('Komparatör');
    await cubuk.scrollIntoViewIfNeeded();
    // Çubuk ve her parçası hem çubuğun hem kartın (üst kap) içinde kalır; dar ekranda satıra kırılır.
    const kap = await cubuk.evaluate((e) => { const r = e.parentElement?.getBoundingClientRect(); return r === undefined ? null : r.right; });
    const c = await cubuk.boundingBox();
    expect(kap !== null && c !== null && c.x + c.width <= kap + 1, 'çubuk kabın içinde').toBe(true);
    for (const parca of await cubuk.locator(':scope > *').all()) {
      const k = await parca.boundingBox();
      expect(k !== null && c !== null && k.x + k.width <= c.x + c.width + 1, 'çubuk parçası çubuğun içinde').toBe(true);
    }
    // Seçilen değer kesilmeden okunur (dar ekranda Değer alanı kendi satırına iner).
    expect(await cubuk.getByLabel('Değer').evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().width >= 120), 'Değer alanı dar değil').toBe(true);
    expect((await tasmaOlc(page)).belge, 'yatay taşma (toplu çubuk)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-toplu-secili.png'), fullPage: true });
    // ≥768'de çubuk kayan panelin üstüne yapışır; dar ekranda yapışmaz (birkaç satıra kırılır, listeyi kapatırdı).
    await p.getByRole('checkbox', { name: 'Balon 40 seç' }).scrollIntoViewIfNeeded();
    if ((page.viewportSize()?.width ?? 0) >= 768) await expect(cubuk, 'çubuk listenin sonunda da görünür').toBeInViewport();
    else await expect(cubuk, 'dar ekranda çubuk yapışmaz').not.toBeInViewport();
    await cubuk.getByRole('button', { name: 'Seçilenlere yaz' }).click();
    await expect(p.getByText('2 balonda Ölçüm ekipmanı yazıldı: Komparatör. Kaydet ile yazılır.')).toBeVisible();
    await expect(p.getByRole('button', { name: /^Balon 1 Ölçüm ekipmanı: Komparatör.*değişti/ }).filter({ visible: true }).first(), 'yazılan ilk hücre görünür').toBeInViewport();
    await expect(p.getByRole('button', { name: /^Balon 3 Ölçüm ekipmanı: Komparatör.*değişti/ }).first()).toBeAttached();
    await expect(p.getByRole('button', { name: /^Balon 2 Ölçüm ekipmanı: Komparatör/ })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma (yazıldı)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-toplu-yazildi.png'), fullPage: true });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => y.includes('balonlar') || y.includes('kontrol-tablosu')), 'Kaydet basılmadı').toEqual([]);
  });

  test('4207-7d: Tip hücresi listeden önerir, yazılan ad listedekine çevrilir; listede olmayan eski tip kalır', async ({ page, ag, ac }, bilgi) => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const resim = { ...RESIM, balonlar: RESIM.balonlar.map((b) => ({ ...b, ayrinti })) };
    await sahte(page, { pfmea: null, bagli: false }, { ...PARCA, resimler: [resim] });
    await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
    const p = await isSekmesi(page, 'Kontrol planı');
    await p.getByRole('button', { name: 'Planı düzenle' }).click();
    await p.getByRole('button', { name: /^Balon 1 Tip:/ }).click();
    const g = p.getByLabel('Balon 1 Tip', { exact: true });
    const secenekler = await g.evaluate((e) => [...((e as HTMLInputElement).list?.options ?? [])].map((o) => o.value));
    expect(secenekler).toEqual(['Çap', 'Uzunluk', 'Radyus', 'Açı', 'Diş', 'Pah', 'Yüzey pürüzlülüğü', 'Geometrik tolerans', 'Görsel']);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-tip-acik.png'), fullPage: true });
    await g.press('Escape');
    await hucreYaz(p, 'Balon 1 Tip', 'geometrik tolerans');
    await expect(p.getByRole('button', { name: /^Balon 1 Tip: Geometrik tolerans, değişti/ }).first()).toBeAttached();
    await expect(p.getByRole('button', { name: /^Balon 3 Tip: Yüzey/ }).first()).toBeAttached();
    expect((await tasmaOlc(page)).belge, 'yatay taşma (tip)').toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-tip-yazildi.png'), fullPage: true });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => y.includes('balonlar') || y.includes('kontrol-tablosu')), 'Kaydet basılmadı').toEqual([]);
  });
});
