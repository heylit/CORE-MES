import { randomUUID } from 'node:crypto';
import { request, type APIRequestContext } from '@playwright/test';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 4920, SA-6: gerçek sunucuyla teklif fiyatı onayı (Talepler), siparişin fiyat artışı ve artışın onayı (Onaylar). İki onay aynı pencereyi açar;
// artışta satır ve pencere onaylanacak yeni tutarı, önceki tutarı, farkı ve doğru rozeti gösterir. Test kendi talebini satın almacının
// oturumuyla API'den açar; iki teklif 38 ve 40 TL'dir, sipariş 45 TL'ye çıkar.
test.use({ hesap: 'ornek.mudur' });

const gun = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10); // saat-serbest: sipariş ve teklif tarihi yalnız "bugün"dür, beklenen sayılar tarihten bağımsız
const yaz = async <T>(k: APIRequestContext, yol: string, data: unknown): Promise<T> => {
  const c = await k.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
  expect(c.status(), `${yol}: ${await c.text()}`).toBe(200);
  return c.json() as Promise<T>;
};
// Örnek veride satın alma tedarikçisi yok; test kendi iki firmasını açar, sonraki koşuda aynısını kullanır.
async function tedarikci(sa: APIRequestContext, a: AcilisCevabi, ad: string): Promise<{ firmaId: number; ad: string }> {
  const kayitli = a.tedarikciler.find((x) => x.ad === ad);
  if (kayitli) return { firmaId: kayitli.firmaId, ad };
  const yonetici = await request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.yonetici') });
  try {
    const { firma } = await yaz<{ firma: { id: number } }>(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' });
    await yaz(sa, '/satin-alma-tedarikcileri/kaydet', { firmaId: firma.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
    return { firmaId: firma.id, ad };
  } finally { await yonetici.dispose(); }
}
const govde = (t: Talep) => { const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t; return g; };

test('fiyat onayı ve sipariş fiyat artışı aynı pencereden onaylanır; satır yeni tutarı, farkı ve "Ucuzu var" gösterir', async ({ page, ac }) => {
  test.setTimeout(120_000);
  const sa = await request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.satinalma') });
  try {
    const { malzemeler } = await (await sa.get('/api/satin-alma-malzeme-secenekleri?tur=malzeme')).json() as { malzemeler: { no: number }[] };
    const { id } = await yaz<{ id: string }>(sa, '/satin-alma-talepleri/hizli-ac', {
      id: randomUUID(), tur: 'malzeme', aciklama: 'ORN deneme', uretimEmriId: null, kalemler: [{ malzemeNo: malzemeler[0]!.no, ad: '', birim: '', miktar: '100', aciklama: '' }],
    });
    const oku = async (): Promise<{ t: Talep; a: AcilisCevabi }> => {
      const a = await (await sa.get('/api/satin-alma-acilis')).json() as AcilisCevabi;
      return { t: a.talepler.find((x) => x.id === id)!, a };
    };
    await yaz(page.request, `/satin-alma-talepleri/${id}/talep-onayi`, { sonuc: 'onay', notlar: '', surum: (await oku()).t.surum });
    const { t, a } = await oku();
    const firmalar = [await tedarikci(sa, a, 'ORN Deneme Tedarik A'), await tedarikci(sa, a, 'ORN Deneme Tedarik B')];
    const kalemId = t.kalemler[0]!.id;
    const teklifler = firmalar.map((f, i) => ({
      id: randomUUID(), firmaId: f.firmaId, tedarikciAdi: f.ad, teklifTarihi: gun(0), gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0',
      teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0,
      fiyatlar: [{ kalemId, birimFiyat: ['38', '40'][i] }],
    }));
    const teklifId = teklifler[0]!.id;
    const deg = await yaz<Talep>(sa, `/satin-alma-talepleri/${id}/kaydet`, { ...govde(t), durum: 'degerlendirme', teklifler });
    await yaz<Talep>(sa, `/satin-alma-talepleri/${id}/kaydet`, { ...govde(deg), durum: 'onayda',
      karar: { mod: 'tek', teklifId, bolunme: [], gerekce: 'ORN gerekçe', kararVerenKisiId: a.kullanici.id, kararTarihi: gun(0), ogrenilenler: '', sabitKurlar: [], siparisler: [] } });

    // Teklif fiyatının onayı, başkasının talebinde, Talepler tablosundan.
    await ac('/satin-alma/talepler');
    await page.getByRole('button', { name: `${t.no} fiyatı onayla`, exact: true }).first().click({ timeout: 20_000 });
    const pencere = page.getByRole('dialog');
    await expect(pencere.getByText(firmalar[0]!.ad)).toBeVisible();
    await expect(pencere.locator('.sa-fiyat-ozeti')).toContainText('3.800,00 TL');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Onayla', exact: true }).click();
    await expect(page.getByText(`${t.no} fiyatı onaylandı; sipariş verilebilir.`)).toBeVisible();

    const onayli = (await oku()).t;
    const verildi = await yaz<Talep>(sa, `/satin-alma-talepleri/${id}/siparis-ver`, {
      siparisler: [{ teklifId, yeniFirma: null, siparisNo: '', siparisTarihi: gun(0), beklenenTeslim: gun(7), vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '',
        tedarikciGerekcesi: 'ORN deneme tedarikçisi' }],
      paylar: [{ kalemId, teklifId, miktar: '100', birimFiyat: '38', beklenenTeslim: null, notlar: '' }], gerekce: '', surum: onayli.surum,
    });
    const teklif = verildi.teklifler.find((q) => q.id === teklifId)!;
    await yaz(sa, `/satin-alma-talepleri/${id}/siparis-degistir`, {
      teklifId, satirlar: [{ kalemId, miktar: '100', birim: verildi.kalemler[0]!.birim, birimFiyat: '45', beklenenTeslim: null, notlar: '', iptal: false }],
      baslik: { vadeGun: teklif.vadeGun, kdvOrani: null, teslimYeri: '', tedarikciNotu: '', icNot: '' }, gerekce: 'ORN zam', teyitKisi: '', teyitTarihi: null, surum: verildi.surum,
    });

    // Artışın onayı Onaylar tablosundan.
    await ac('/satin-alma/onaylar');
    const satir = page.locator(`tr[data-satir="s:${id}:${kalemId}"]`);
    await expect(satir.locator('td[data-sutun="tutar"]')).toContainText('4.500 TL', { timeout: 20_000 });
    await expect(satir.locator('td[data-sutun="fark"]')).toHaveText('+700 TL');
    await expect(satir.locator('td[data-sutun="onceki-tutar"]')).toContainText('3.800 TL');
    await expect(satir.locator('td[data-sutun="kars"]')).toContainText('Ucuzu var');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: `Onayla: ${t.no}`, exact: true }).click();
    const ozet = pencere.locator('.sa-fiyat-ozeti');
    for (const metin of [firmalar[0]!.ad, '3.800,00 TL', '4.500,00 TL', '+700 TL (+%18)', '4.000,00 TL', 'ORN zam']) await expect(ozet).toContainText(metin);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await pencere.getByRole('button', { name: 'Onayla', exact: true }).click();
    await expect(page.getByText('Değişiklik onaylandı, siparişe uygulandı')).toBeVisible();
    expect(Number((await oku()).t.teklifler.find((q) => q.id === teklifId)!.fiyatlar[0]!.birimFiyat)).toBe(45);
  } finally { await sa.dispose(); }
});
