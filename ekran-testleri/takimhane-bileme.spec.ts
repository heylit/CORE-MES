import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { AcikTeslim, AparatCevabi, TakimhaneOzeti, TakimSatiri } from '../paylasilan/sozlesme/takimhane.ts';
import { ADRES, expect, tasmaOlc, test, YAZI_130 } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 4968: aşınan takım iadede neden ve sonuçla alınır, bileme bekler, bilemeye gider, rafa döner; kritik uyarısı raftaki adede bakar.
// Üç genişlikte görünüm sahte listeyle (sunucuya yazmadan) sınanır; gerçek akış yalnız 1280'de, yerleşim testinin kartıyla koşar
// (o test operator1'in, bu test operator2'nin elindeki takımı kullanır).
const KOD = 'SF-ORN-00007';
const bos = { raf: null, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null };

async function sahteTakim(page: Page): Promise<void> {
  await page.route('**/api/takimhane/takimlar', async (r) => {
    const ornek: TakimSatiri = {
      kartKimlik: 9001, kod: 'SF-ORN-90001', ad: 'ORN Karbür parmak freze Ø10 uzun boy', kategori: 'Freze', sinif: 'freze', capMm: '10', kesiciSayisi: 4, isoKodu: null, malzemeGruplari: ['P'],
      yenidenBilenir: false, izleme: 'adet', rafKodu: null, konumlar: { ...bos, tezgah: 3, bekler: 3, bileme: 2 }, toplam: 8, kullanilabilir: 0, saglam: 3, kritikSeviye: 4,
      tasinabilir: [{ konumKimligi: 71, yer: 'bekler', adet: 3 }, { konumKimligi: 72, yer: 'bileme', adet: 2 }, { konumKimligi: 73, yer: 'hurda', adet: 1 }],
      kutuphaneKimligi: null, kartDurumu: 'aktif', gozler: [], omurYuzde: null,
    };
    // "Önce bunlar" ilk üç takımı gösterir; öteki testlerin rafta bitirdiği takımlar örneği dışarıda bırakmasın.
    await r.fulfill({ json: { takimlar: [ornek] } });
  });
  await page.route('**/api/takimhane/ozet', async (r) => {
    const c = await r.fetch();
    const g = await c.json() as TakimhaneOzeti;
    await r.fulfill({ response: c, json: { ...g, kritik: g.kritik + 1, konumlar: { ...g.konumlar, tezgah: 3, bekler: 3, bileme: 2 } } });
  });
  const uc = { kod: 'ORN-CNC-02', ad: 'ORN-CNC-02 Dik işleme', tur: 'istasyon' };
  await page.route('**/api/takimhane/takimlar/9001/gecmis', (r) => r.fulfill({ json: { hareketler: [
    { id: 2, zaman: '2026-11-24T08:00:00.000Z', tur: 'transfer', adet: 3, emirNo: null, kisiAd: 'ORN Depocu', geriAlindi: false, iade: { durum: 'asinmis', neden: 'Normal aşınma', sonuc: 'bileme' }, kaynak: uc, hedef: { kod: 'TKM-BILEME-BEKLER', ad: 'Bileme bekliyor', tur: 'bileme_bekler' } },
    { id: 1, zaman: '2026-11-23T08:00:00.000Z', tur: 'transfer', adet: 1, emirNo: null, kisiAd: 'ORN Depocu', geriAlindi: false, iade: { durum: 'kirik', neden: 'Çarpma', sonuc: null }, kaynak: uc, hedef: { kod: 'ORN-HURDA', ad: 'Hurda', tur: 'hurda' } },
  ] } }));
  const teslim: AcikTeslim = { konumKimligi: 81, kartKimlik: 9001, kod: 'SF-ORN-90001', ad: 'ORN Karbür parmak freze Ø10 uzun boy', adet: 3, alan: 'ORN-CNC-02 Dik işleme', alanTuru: 'istasyon', verildi: '2026-11-23T08:00:00.000Z', emirler: [] };
  await page.route('**/api/takimhane/teslimdekiler', (r) => r.fulfill({ json: { teslimler: [teslim] } }));
  await page.route('**/api/takimhane/aparat', async (r) => {
    const c = await r.fetch();
    const g = await c.json() as AparatCevabi;
    const aparat = { kartKimlik: 9002, kod: 'AP-ORN-90002', ad: 'ORN Mengene 125', konumlar: { ...bos, raf: 1, bekler: 1, bileme: 1 }, toplam: 3, ayrilan: 0, serbest: 1, bekleyenIade: 0, rafKodu: null,
      tasinabilir: [{ konumKimligi: 71, yer: 'bekler' as const, adet: 1 }, { konumKimligi: 72, yer: 'bileme' as const, adet: 1 }] };
    await r.fulfill({ response: c, json: { ...g, satirlar: [aparat, ...g.satirlar] } });
  });
}

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('ayrıntıda bileme yerleri, taşıma ve iade pencereleri her genişlikte çalışır; dokunma boyu, taşma yok', async ({ page, ac, ag }) => {
    test.setTimeout(90_000);
    const genislik = page.viewportSize()?.width ?? 0;
    const tasma = async (yer: string): Promise<void> => {
      expect((await tasmaOlc(page)).belge, yer).toBeLessThanOrEqual(0);
      const p = page.getByRole('dialog').last();
      if (await p.count() > 0) expect(await p.evaluate((d) => d.scrollWidth - d.clientWidth), yer).toBeLessThanOrEqual(0);
    };
    await sahteTakim(page);
    await ac('/takimhane');
    if (genislik < 768) await page.addStyleTag({ content: YAZI_130 });
    const kritik = page.getByRole('region', { name: 'Önce bunlar' }).or(page.getByRole('main')).getByRole('button', { name: /ORN Karbür parmak freze.*Rafta 0 \/ eşik 4.*dışarıda 3.*Kritik/ });
    await expect(kritik.first()).toBeVisible();
    await tasma('envanter');
    await kritik.first().click();
    const yan = genislik >= 1024 ? page.getByRole('complementary', { name: 'Takım ayrıntısı' }) : page.getByRole('dialog');
    const yerler = yan.getByRole('list', { name: 'Bileme ve hurda' });
    await expect(yerler.getByRole('listitem')).toHaveCount(3);
    await expect(yan.getByText('Aşınmış · Normal aşınma · Bilenecek')).toBeVisible();
    await expect(yan.getByText('Kırık · Çarpma', { exact: true })).toBeVisible();
    await tasma('ayrıntı');
    const gonder = yerler.getByRole('button', { name: 'Bilemeye gönder' });
    if (genislik < 1280) expect((await gonder.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await gonder.click();
    const tasi = page.getByRole('dialog', { name: /Taşı/ });
    await expect(tasi.getByRole('button', { name: 'Bilemeye gönder' })).toHaveAttribute('aria-pressed', 'true');
    await expect(tasi.getByRole('button', { name: 'Kaydet' })).toBeEnabled();
    await tasi.getByRole('button', { name: 'Rafa al' }).click();
    await expect(tasi.getByText('Raf gözü seçin.')).toBeVisible();
    await expect(tasi.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
    await tasma('taşıma');
    await tasi.getByRole('button', { name: 'Vazgeç' }).click();
    await yan.getByRole('list', { name: 'Nerede, ne zamandır' }).getByRole('button', { name: 'Teslim al' }).click();
    const iade = page.getByRole('dialog', { name: /İade al/ });
    await iade.getByRole('button', { name: /Aşınmış/ }).click();
    await expect(iade.getByRole('button', { name: 'İade al' })).toBeDisabled();
    await iade.getByRole('button', { name: 'Normal aşınma' }).click();
    await expect(iade.getByText('Bilenecek mi, hurda mı seçin.')).toBeVisible();
    await iade.getByRole('button', { name: /^Bilenecek/ }).click();
    await expect(iade.getByText(/yeniden bilenir diye işaretli değil/)).toBeVisible();
    await expect(iade.getByRole('button', { name: 'İade al' })).toBeEnabled();
    await tasma('iade');
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test('aşınmış iade bileme bekler, bilemeye gider ve rafa döner; geçmişte neden ve sonuç okunur', async ({ page, ac, browser }) => {
    test.skip((page.viewportSize()?.width ?? 0) !== 1280, 'Stok yazan akış tek genişlikte koşar');
    test.setTimeout(90_000);
    const oku = async (): Promise<TakimSatiri | undefined> =>
      (await (await page.request.get(`${ADRES}/api/takimhane/takimlar`)).json() as { takimlar: TakimSatiri[] }).takimlar.find((t) => t.kod === KOD);
    const yaz = async (yol: string, data: object): Promise<unknown> => {
      const c = await page.request.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
      expect(c.status(), await c.text()).toBe(200);
      return c.json();
    };
    const k = await (await page.request.get(`${ADRES}/api/cnc-kurulum/takimlar/stok-kartlari?metin=${KOD}`)).json() as { kartlar: { malzemeId: number; kod: string }[] };
    await yaz('/cnc-kurulum/takimlar/stok-karti', { kimlik: 'em6', malzemeId: k.kartlar.find((x) => x.kod === KOD)!.malzemeId });
    let t = (await oku())!;
    if (t.gozler.length === 0) {
      const g = await (await page.request.get(`${ADRES}/api/takimhane/raf-gozleri?kart=${String(t.kartKimlik)}`)).json() as { gozler: { konumKimligi: number; dolu: boolean }[] };
      // Yerleşim ve Hazırla testleri aynı karta aynı anda açılış yazabilir; ikincisi 409 alır, stok yine yazılmıştır.
      const a = await page.request.post(`${ADRES}/api/takimhane/giris`, { headers: { 'istek-kimligi': randomUUID() }, data: { kartKimlik: t.kartKimlik, konumKimligi: g.gozler.find((x) => !x.dolu)!.konumKimligi, adet: 20, istekKimligi: randomUUID() } });
      expect([200, 409], await a.text()).toContain(a.status());
      t = (await oku())!;
    }
    const { kisiId } = JSON.parse(readFileSync(oturumDosyasi('ornek.operator2'), 'utf8')) as { kisiId: number };
    const kisi = (await (await page.request.get(`${ADRES}/api/takimhane/secenekler`)).json() as { kisiler: { id: number; ad: string }[] }).kisiler.find((x) => x.id === kisiId)!.ad;
    const c = await yaz('/takimhane/cikis', { kartKimlik: t.kartKimlik, adet: 2, kisiId, istasyonId: null, uretimEmriId: null, istekKimligi: randomUUID() }) as { teslim: { id: number; surum: number } };
    const operator = await browser.newContext({ storageState: oturumDosyasi('ornek.operator2') });
    const al = await operator.request.post(`${ADRES}/api/stok/teslimler/${String(c.teslim.id)}/teslim-al`, { headers: { 'istek-kimligi': randomUUID() }, data: { surum: c.teslim.surum, alinan: '2' } });
    expect(al.status(), await al.text()).toBe(200);
    await operator.close();
    const once = (await oku())!.konumlar;

    await ac('/takimhane/yerlesim');
    await page.getByRole('list', { name: `${kisi} üzerindekiler` }).getByRole('button', { name: `${t.ad} teslim al` }).first().click();
    const iade = page.getByRole('dialog', { name: /İade al/ });
    await iade.getByRole('button', { name: /Aşınmış/ }).click();
    await iade.getByRole('button', { name: /^Bilenecek/ }).click();
    await iade.getByLabel('İade edilen adet').fill('2');
    await iade.getByRole('button', { name: 'Yanlış kesme değeri' }).click();
    await iade.getByRole('button', { name: 'İade al' }).click();
    await expect(page.getByText('İade alındı.')).toBeVisible();
    expect((await oku())!.konumlar.bekler).toBe((once.bekler ?? 0) + 2);

    await ac('/takimhane');
    await page.getByRole('main').getByRole('row').filter({ hasText: KOD }).first().getByText(KOD).first().click();
    const yan = page.getByRole('complementary', { name: 'Takım ayrıntısı' });
    await expect(yan.getByText('Aşınmış · Yanlış kesme değeri · Bilenecek').first()).toBeVisible();
    const tasi = page.getByRole('dialog', { name: /Taşı/ });
    await yan.getByRole('list', { name: 'Bileme ve hurda' }).getByRole('button', { name: 'Bilemeye gönder' }).click();
    await tasi.getByLabel('Adet').fill('2');
    await tasi.getByRole('button', { name: 'Kaydet' }).click();
    await expect(page.getByText('2 adet: Bilemeye gönder kaydedildi.')).toBeVisible();
    await yan.getByRole('list', { name: 'Bileme ve hurda' }).getByRole('button', { name: 'Rafa al' }).click();
    await tasi.getByLabel('Adet').fill('1');
    await tasi.getByRole('button', { name: 'Kaydet' }).click();
    await expect(page.getByText('1 adet: Rafa al kaydedildi.')).toBeVisible();
    const son = (await oku())!.konumlar;
    expect([son.bekler, son.bileme]).toEqual([once.bekler, (once.bileme ?? 0) + 1]);
  });
});

// Takımhane yetkisi olmayan hesap sayfayı açamaz, taşıyamaz; sayfayı görüp çıkış-iadesi olmayan rolde düğmelerin gizlendiğini birim testi dener.
test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('operatör bileme yerlerini göremez, takım taşıyamaz ve iade alamaz', async ({ page, ac }) => {
    await ac('/takimhane/aparat');
    await expect(page.getByText('Bu bölümü görme yetkiniz yok.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Bileme ve hurda' })).toHaveCount(0);
    const yaz = async (yol: string, data: object): Promise<number> =>
      (await page.request.post(`${ADRES}/api/takimhane/${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data: { kartKimlik: 1, konumKimligi: 1, adet: 1, istekKimligi: randomUUID(), ...data } })).status();
    expect(await yaz('tasima', { hedef: 'bileme' })).toBe(403);
    expect(await yaz('iade', { durum: 'asinmis', neden: 'Çarpma', sonuc: 'hurda' })).toBe(403);
  });
});
