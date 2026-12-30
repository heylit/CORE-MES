import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { CAKISMA_YOLLARI, baskasiYazarkenKaydet, cakismaSunucusu } from '../../../../ortak/veri/cakisma-test-ortak.ts';
import { ornekHamVeri } from '../ornek-ham-veri.ts';
import { ILK_SINIR } from './kurallar.ts';
import { finansAc, json, OKUYAN, sunucuKur, YAZAN, type Istek } from '../test-ortak.tsx';

// Açılışta günlük skor kendiliğinden yazılabilir (F0); testler yalnız ekranın kendi yazmalarına bakar.
const kayitYazmasi = (i: Istek) => i.yontem === 'POST';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const YONETEN: Kullanici = { ...YAZAN, id: 9, islemler: [...YAZAN.islemler, 'finans.iptal'] as Kullanici['islemler'] };
const ADRES = '/finans/kayitlar';
// Belge 2 (Hammadde) mahsupla kapanan parça ve açık kalan olarak iki satırdır; açık kalan (gecikmiş) alınır.
const hammaddeSatiri = async () => (await screen.findAllByRole('row', { name: /gecikti.*Hammadde/ }))[0]!;

describe('Kayıtlar', () => {
  it('kayıtlar ay ay listelenir; süzgeç ve arama satırları daraltır', async () => {
    sunucuKur(OKUYAN);
    finansAc(ADRES);
    await hammaddeSatiri();
    expect(screen.getByRole('button', { name: /Excel'e aktar/ })).toBeTruthy();
    // 4947: numara kendi sütununda; açıklaması olmayan belgede açıklama sütununda yinelenmez.
    expect(screen.getByRole('columnheader', { name: 'Fatura no' })).toBeTruthy();
    // 5584: tablette yalnız ilk sütunlar kaydırmadan görünür.
    expect(screen.getAllByRole('columnheader').slice(0, 4).map((b) => b.textContent)).toEqual(['Tarih', 'Cari', 'Tutar (KDV dahil)', 'Durum']);
    const s1 = screen.getAllByRole('row').filter((r) => (r as HTMLTableRowElement).cells[4]?.textContent === 'S-1');
    expect(s1.length).toBeGreaterThan(0);
    for (const r of s1) expect((r as HTMLTableRowElement).cells[5]?.textContent).toBe('');
    const suzgec = screen.getByRole('group', { name: 'Kayıt süzgeci' });
    fireEvent.click(within(suzgec).getByRole('button', { name: /^Satışlar/ }));
    await waitFor(() => expect(screen.queryAllByRole('row', { name: /Hammadde/ })).toHaveLength(0));
    fireEvent.click(within(suzgec).getByRole('button', { name: /^Tümü/ }));
    await hammaddeSatiri();
    fireEvent.change(screen.getByLabelText('Kayıtlarda ara'), { target: { value: 'yok böyle bir şey' } });
    await screen.findByText('Bu filtrede kayıt yok.');
  });

  it('5047: belge satırı belgenin, avans satırı ödemenin izini gösterir', async () => {
    const ham = ornekHamVeri();
    const iz = (ad: string) => ({ acan: { ad, zaman: '2026-08-05T08:00:00.000Z' }, duzenleyen: null });
    sunucuKur(OKUYAN, {}, {
      ...ham,
      belgeler: ham.belgeler.map((b) => (b.id === 2 ? { ...b, iz: iz('Örnek Belgeci') } : b)),
      odemeler: ham.odemeler.map((o) => (o.id === 4 ? { ...o, iz: iz('Örnek Ödemeci') } : o)),
    });
    finansAc(ADRES);
    const son = (r: HTMLElement) => (r as HTMLTableRowElement).cells[7]!;
    expect(within(son(await hammaddeSatiri())).getByText('Örnek Belgeci')).toBeTruthy();
    expect(screen.getAllByRole('columnheader').at(-1)?.textContent).toBe('Açan / düzenleyen');
    expect(screen.getAllByText('Örnek Ödemeci').length).toBeGreaterThan(0);
    const izsiz = screen.getAllByRole('row').find((r) => (r as HTMLTableRowElement).cells[4]?.textContent === 'S-1')!;
    expect(son(izsiz).textContent).toBe('—');
  });

  it('yazma yetkisi olmayan satırı açar ama düzeltemez, iptal göremez', async () => {
    const istekler = sunucuKur(OKUYAN);
    finansAc(ADRES);
    fireEvent.click(await hammaddeSatiri());
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/Düzeltme yetkiniz yok/)).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: /İptal et/ })).toBeNull();
    // 2675: siparişli gider belgesinde eşleme bağlantısı okuyana da görünür.
    expect(within(pencere).getByRole('button', { name: 'Sipariş satırlarına eşle' })).toBeTruthy();
    expect(istekler.some(kayitYazmasi)).toBe(false);
  });

  it('finans.yaz olan belgeyi düzeltir: tek uca, sürümle; iptal düğmesi yonet ister', async () => {
    const istekler = sunucuKur(YAZAN, { 'POST /finans/belgeler/2/duzelt': () => json(200, { belge: ornekHamVeri().belgeler[1] }) });
    finansAc(ADRES);
    fireEvent.click(await hammaddeSatiri());
    const pencere = await screen.findByRole('dialog', { name: 'Kaydı düzenle' });
    expect(within(pencere).queryByRole('button', { name: /İptal et/ })).toBeNull();
    const esle = () => within(pencere).getByRole('button', { name: 'Sipariş satırlarına eşle' }) as HTMLButtonElement;
    expect(esle().disabled).toBe(false);
    fireEvent.change(within(pencere).getByLabelText('Açıklama'), { target: { value: 'Duzeltilen not' } });
    // Arayüz B3 (2675): kaydedilmemiş değişiklik varken eşleme sayfasına geçilmez.
    expect(esle().disabled).toBe(true);
    expect(within(pencere).getByText(/Eşlemeye geçmeden önce/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.filter(kayitYazmasi)).toHaveLength(1));
    const yazma = istekler.find(kayitYazmasi)!;
    expect(yazma.yol).toBe('/finans/belgeler/2/duzelt');
    expect(yazma.govde).toMatchObject({ aciklama: 'Duzeltilen not', firmaId: 2, tutar: 1000, surum: 1 });
  });

  it('4947: fatura no yazılır; aynı numara reddi alanın altında görünür ve pencere açık kalır', async () => {
    const ham = ornekHamVeri();
    const istekler = sunucuKur(YAZAN, {
      'GET /finans/belgeler': () => json(200, { belgeler: ham.belgeler.map((b) => (b.id === 2 ? { ...b, kapanan: '0.00', kalan: b.toplam } : b)) }),
      'POST /finans/belgeler/2/duzelt': () => json(409, { kod: 'CAKISMA', mesaj: 'Bu belge no bu firmada zaten var.', alan: 'belgeNo' }),
    });
    finansAc(ADRES);
    fireEvent.click(await hammaddeSatiri());
    const pencere = await screen.findByRole('dialog', { name: 'Kaydı düzenle' });
    const alan = within(pencere).getByLabelText('Fatura no') as HTMLInputElement;
    expect(alan.disabled).toBe(false);
    fireEvent.change(alan, { target: { value: 'A-77' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.find(kayitYazmasi)?.govde).toMatchObject({ belgeNo: 'A-77' }));
    await waitFor(() => expect(within(pencere).getByLabelText('Fatura no').getAttribute('aria-invalid')).toBe('true'));
    expect(within(pencere).getAllByText('Bu belge no bu firmada zaten var.').length).toBeGreaterThan(0);
  });

  it('3165 a: iptal eylemi dışındaki yedi yönetim eylemi belgede "İptal et" düğmesini açmaz', async () => {
    const yedi = ['finans.cek-yonet', 'finans.hesap-yonet', 'finans.oran-yaz', 'finans.sabit-kiymet', 'finans.maliyet-yaz', 'finans.duzenli-odeme', 'finans.ayar'] as const;
    sunucuKur({ ...YAZAN, id: 33, islemler: [...YAZAN.islemler, ...yedi] as Kullanici['islemler'] }, {});
    finansAc(ADRES);
    fireEvent.click(await hammaddeSatiri());
    const pencere = await screen.findByRole('dialog', { name: 'Kaydı düzenle' });
    await new Promise((r) => setTimeout(r, 40));
    expect(within(pencere).queryByRole('button', { name: /İptal et/ })).toBeNull();
  });

  it.each([['finans.iptal', true], ['finans.cek-yonet', false]] as const)('3165 a: yazamayan kişide kayıt penceresindeki "İptal et" yalnız iptal eylemiyle görünür (%s)', async (eylem, beklenen) => {
    sunucuKur({ ...OKUYAN, id: 34, islemler: [...OKUYAN.islemler, eylem] as Kullanici['islemler'] }, {});
    finansAc(ADRES);
    fireEvent.click(await hammaddeSatiri());
    const pencere = await screen.findByRole('dialog', { name: 'Kayıt' });
    await within(pencere).findByText(/Düzeltme yetkiniz yok/);
    await new Promise((r) => setTimeout(r, 40));
    expect(within(pencere).queryByRole('button', { name: /İptal et/ }) !== null).toBe(beklenen);
  });

  it('finans.iptal olan belgeyi nedeniyle iptal eder: nedensiz ve kısa nedenle istek gitmez, çift Enter tek istektir', async () => {
    const istekler = sunucuKur(YONETEN, { 'POST /finans/belgeler/2/iptal': () => json(200, { belge: ornekHamVeri().belgeler[1] }) });
    finansAc(ADRES);
    fireEvent.click(await hammaddeSatiri());
    const pencere = await screen.findByRole('dialog', { name: 'Kaydı düzenle' });
    fireEvent.click(within(pencere).getByRole('button', { name: /İptal et/ }));
    expect(istekler.some(kayitYazmasi)).toBe(false);
    const onayla = () => fireEvent.click(within(pencere).getByRole('button', { name: 'İptali onayla' }));
    const neden = within(pencere).getByLabelText('İptal nedeni');
    onayla();
    expect(await within(pencere).findByText('İptal nedeni en az 3 karakter.')).toBeTruthy();
    fireEvent.change(neden, { target: { value: '  ab  ' } });
    onayla();
    expect(await within(pencere).findByText('İptal nedeni en az 3 karakter.')).toBeTruthy();
    expect(istekler.some(kayitYazmasi)).toBe(false);
    fireEvent.change(neden, { target: { value: ' Yanlış firmaya yazıldı ' } });
    fireEvent.keyDown(neden, { key: 'Enter' });
    fireEvent.keyDown(neden, { key: 'Enter' });
    await waitFor(() => expect(istekler.some(kayitYazmasi)).toBe(true));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(istekler.filter(kayitYazmasi)).toEqual([{ yontem: 'POST', yol: '/finans/belgeler/2/iptal', govde: { surum: 1, neden: 'Yanlış firmaya yazıldı' } }]);
  });

  it('avans ödemesi de nedeniyle iptal edilir: istek ödeme ucuna, yazılan nedenle ve ödemenin sürümüyle gider', async () => {
    const ham = ornekHamVeri();
    const avans = { ...ham.odemeler[0]!, id: 77, surum: 6, yon: 'gider' as const, tutar: '4500.00', kalan: '4500.00', aciklama: 'ORN avans' };
    ham.odemeler = [...ham.odemeler, avans];
    const istekler = sunucuKur(YONETEN, { 'POST /finans/odemeler/77/iptal': () => json(200, { odeme: avans }) }, ham);
    finansAc(ADRES);
    await hammaddeSatiri();
    fireEvent.click((await screen.findAllByRole('row', { name: /ORN avans|4\.500/ }))[0]!);
    const pencere = await screen.findByRole('dialog', { name: 'Kayıt' });
    fireEvent.click(within(pencere).getByRole('button', { name: /İptal et/ }));
    fireEvent.change(within(pencere).getByLabelText('İptal nedeni'), { target: { value: 'Yanlış hesaptan yazıldı' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'İptali onayla' }));
    await waitFor(() => expect(istekler.filter(kayitYazmasi)).toEqual([{ yontem: 'POST', yol: '/finans/odemeler/77/iptal', govde: { surum: 6, neden: 'Yanlış hesaptan yazıldı' } }]));
  });

  it('"İptal edilen" süzgeci kayıtları nedeniyle listeler; öteki süzgeçlerin sayısı değişmez, satır pencere açmaz', async () => {
    const ham = ornekHamVeri();
    ham.belgeler = ham.belgeler.map((b) => (b.id === 6 ? { ...b, belgeNo: 'ORN-6', iptalNedeni: 'İki kez kesildi' } : b));
    sunucuKur(OKUYAN, {}, ham);
    finansAc(ADRES);
    await hammaddeSatiri();
    const suzgec = screen.getByRole('group', { name: 'Kayıt süzgeci' });
    const yazilar = () => within(suzgec).getAllByRole('button').map((d) => d.textContent);
    const cip = await within(suzgec).findByRole('button', { name: 'İptal edilen 2' });
    const once = yazilar();
    fireEvent.click(cip);
    const tablo = await screen.findByRole('table', { name: 'İptal edilen kayıtlar' });
    const satir = within(tablo).getByRole('row', { name: /ORN-6/ });
    expect(satir.textContent).toContain('İki kez kesildi');
    // Bu listede ay başlığı yok: yılı satırın kendisi söyler.
    expect(satir.textContent).toMatch(/^\S*\d{1,2} \p{L}+ \d{4}/u);
    expect(screen.getByPlaceholderText('Cari, fatura no, tür veya iptal nedeni ara')).toBeTruthy();
    expect(within(tablo).getAllByText('Yazılmamış')).toHaveLength(1);
    expect(screen.queryByRole('table', { name: 'Kayıtlar' })).toBeNull();
    expect(screen.getByText('İptal edilen kayıtlar toplamlara girmez.')).toBeTruthy();
    expect(cip.getAttribute('aria-pressed')).toBe('true');
    expect(within(suzgec).getByRole('button', { name: /^Tümü/ }).getAttribute('aria-pressed')).toBe('false');
    expect(yazilar()).toEqual(once);
    fireEvent.click(satir);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(screen.getByLabelText('Kayıtlarda ara'), { target: { value: 'iki kez' } });
    await waitFor(() => expect(within(tablo).queryByText('Yazılmamış')).toBeNull());
    fireEvent.change(screen.getByLabelText('Kayıtlarda ara'), { target: { value: '' } });
    fireEvent.click(within(suzgec).getByRole('button', { name: /^Tümü/ }));
    expect(await screen.findByRole('table', { name: 'Kayıtlar' })).toBeTruthy();
    expect(screen.getByPlaceholderText('Cari, fatura no, açıklama veya kategori ara')).toBeTruthy();
  });

  it('uzun iptal listesi sınırla açılır, kalanı düğmeyle gelir', async () => {
    const ham = ornekHamVeri();
    const iptal = ham.belgeler.find((b) => b.id === 6)!;
    ham.belgeler = [...ham.belgeler, ...Array.from({ length: ILK_SINIR }, (_, i) => ({ ...iptal, id: 1000 + i }))];
    sunucuKur(OKUYAN, {}, ham);
    finansAc(ADRES);
    await hammaddeSatiri();
    fireEvent.click(await screen.findByRole('button', { name: `İptal edilen ${String(ILK_SINIR + 2)}` }));
    const satirSayisi = () => within(screen.getByRole('table', { name: 'İptal edilen kayıtlar' })).getAllByRole('row').length - 1;
    await waitFor(() => expect(satirSayisi()).toBe(ILK_SINIR));
    fireEvent.click(screen.getByRole('button', { name: /Daha/ }));
    await waitFor(() => expect(satirSayisi()).toBe(ILK_SINIR + 2));
  });

  it('iptaller okunamazsa Kayıtlar çalışır; süzgeçte hata yazar, boş liste gösterilmez', async () => {
    sunucuKur(OKUYAN);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((adres: string, s?: RequestInit) => (adres.includes('yalnizIptal=true') ? Promise.resolve(json(500, { kod: 'SUNUCU', mesaj: 'Sunucu hatası.' })) : asil(adres, s))));
    finansAc(ADRES);
    await hammaddeSatiri();
    fireEvent.click(screen.getByRole('button', { name: 'İptal edilen' }));
    expect(within(await screen.findByRole('alert')).getByRole('button', { name: 'Yeniden dene' })).toBeTruthy();
    expect(screen.queryByText('İptal edilen kayıt yok.')).toBeNull();
  });

  it('cari adı firma kartına gider', async () => {
    const f = { ...ornekHamVeri().firmalar[1]!, ulkeKodu: 'TR', vergiDairesi: null, paraBirimi: 'TRY', vadeGunu: null, adres: null, ilce: null, postaKodu: null,
      enlem: null, boylam: null, telefon: null, ePosta: null, logoKayitNo: null, logoGonderimDurumu: null, olusturma: '2026-09-01T09:00:00.000Z', guncelleme: null, surum: 1 };
    sunucuKur(OKUYAN, { 'GET /musteri-tedarikci/firmalar/2': () => json(200, { firma: f, adresler: [] }) });
    finansAc(ADRES);
    const satir = await hammaddeSatiri();
    fireEvent.click(within(satir).getByRole('link', { name: 'Deneme Tedarik' }));
    // Ad iki kez başlıktır (kart ve altındaki cari hesap, prototipteki gibi).
    expect((await screen.findAllByRole('heading', { name: 'Deneme Tedarik' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Kaydı düzenle açıkken belgeyi başkası düzeltir', () => {
  const ac = async () => {
    const ham = ornekHamVeri();
    sunucuKur(YAZAN);
    const d = cakismaSunucusu({
      oku: (y) => y.startsWith('/finans/belgeler') && !/belgeler\/\d/.test(y), yaz: /belgeler\/2\/duzelt$/, yeniSurum: 2,
      yeni: { satirlar: ham.belgeler.map((b) => (b.id === 2 ? { ...b, vade: '2026-09-20', surum: 2 } : b)), toplam: ham.belgeler.length, sayfa: 1, sayfaBoyu: 200 },
      cevap: () => ({ belge: { ...ham.belgeler[1], surum: 3 } }),
    });
    finansAc('/finans/kayitlar');
    fireEvent.click((await screen.findAllByRole('row', { name: /gecikti.*Hammadde/ }))[0]!);
    const p = await screen.findByRole('dialog', { name: 'Kaydı düzenle' });
    fireEvent.change(within(p).getByLabelText('Açıklama'), { target: { value: 'Benim notum' } });
    return { d, p, kaydet: () => { fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' })); } };
  };

  it.each(CAKISMA_YOLLARI)('%s: onun düzeltmesi silinmez', async (yol) => {
    const { d, kaydet } = await ac();
    expect(new Set(await baskasiYazarkenKaydet(yol, d, kaydet))).toEqual(new Set([409]));
  });

  it('"Kaydı yenile" onun yazdığını forma getirir; üstüne yapılan değişiklik kaydedilir', async () => {
    const { d, p, kaydet } = await ac();
    await baskasiYazarkenKaydet('arkada yenilendi', d, kaydet);
    fireEvent.click(await within(p).findByRole('button', { name: 'Kaydı yenile' }));
    expect(within(p).getByLabelText<HTMLInputElement>('Vade tarihi').value).toBe('2026-09-20');
    expect(within(p).getByLabelText<HTMLInputElement>('Açıklama').value).not.toBe('Benim notum');
    // Yenilenen kayıt kaydedilmemiş değişiklik sayılmaz: eşlemeye geçilebilir.
    expect(within(p).getByRole<HTMLButtonElement>('button', { name: 'Sipariş satırlarına eşle' }).disabled).toBe(false);
    fireEvent.change(within(p).getByLabelText('Açıklama'), { target: { value: 'Benim notum' } });
    kaydet();
    await waitFor(() => { expect(d.istekler.at(-1)?.durum).toBe(200); });
  });
});
