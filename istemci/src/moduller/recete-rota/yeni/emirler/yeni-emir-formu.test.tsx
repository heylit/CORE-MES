import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { aramaliSec, json, KAPI, sunucuKur, yeniEmirAc } from '../test-ortak.tsx';
import { onizlemeOrnegi } from '../rotalar/onizleme-ornegi.ts';
import { rotaDurumu } from '../rotalar/test-veri.ts';

// Teslim satır termininden dolar; geçmiş teslim denetimi bugüne bakar: an sabit, terminler ondan sonra (saat denetimi).
const SABIT_AN = new Date('2030-01-15T09:00:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

// 4283: yeni emir formu büyük pencerede bölümlüdür; proje, sipariş satırı ve üretim çeşidi formda seçilir. Veriler uydurmadır.
const kisi: Kullanici = { id: 9, ad: 'Deneme 9', islemler: [KAPI, 'sayfa.recete-rota', 'recete-rota.oku', 'rota.emre-kopyala'] as Kullanici['islemler'] };
const KOPYA = '/rota/revizyonlar/71/emre-kopyala';
const satir = (id: number, termin: string) => ({ id, siparisNo: 'ORN-SS-9', satirNo: id - 50, adet: '40', acikEmirAdedi: '0', termin, partiler: [] });
const TEK = { projeZorunlu: true, rotasizAcik: false, projeler: [{ id: 5, kod: 'ORN_PRJ.05', ad: 'Örnek proje', satirlar: [satir(51, '2030-03-01')] }] };
const COK_SATIR = { projeZorunlu: true, rotasizAcik: false, projeler: [{ id: 5, kod: 'ORN_PRJ.05', ad: 'Örnek proje', satirlar: [satir(51, '2030-03-01'), satir(52, '2030-04-01')] }] };
const IKI = { projeZorunlu: true, rotasizAcik: false, projeler: [TEK.projeler[0]!, { id: 6, kod: 'ORN_PRJ.06', ad: 'Örnek proje iki', satirlar: [satir(61, '2030-04-01')] }] };

// acilis: her okumada sırayla verilen cevap (son cevap tekrarlanır); türe göre seçenek değişimi böyle sınanır.
function sunucu(...acilis: (() => Response)[]) {
  let n = 0;
  return sunucuKur(kisi, {
    durum: rotaDurumu(),
    yazmalar: {
      'GET /rota/urunler/11': () => json(200, { revizyonlar: [{ id: 71, rotaId: 1, harf: 'A', durum: 'yururlukte' }], rotalar: [{ id: 1, ad: 'Standart', standart: true, surum: 1, emirTurleri: [], taslakAcilabilir: false }] }),
      'GET /rota/revizyonlar/71/patlatma-onizleme': () => json(200, onizlemeOrnegi({ dugumler: onizlemeOrnegi().dugumler.slice(0, 1) })),
      'GET /adimli-emirler/acilis-secenekleri': () => (acilis[Math.min(n++, acilis.length - 1)] ?? (() => json(200, TEK)))(),
      [`POST ${KOPYA}`]: () => json(200, { uretimEmriId: 62, isEmriIdleri: [1] }),
    },
  });
}
const formAc = () => screen.findByRole('dialog', { name: 'Yeni üretim emri' });
const bolum = (form: HTMLElement, ad: string) => within(form).queryByRole('region', { name: ad });

describe('4283 yeni emir formu', () => {
  it('tek proje ve tek satır kendiliğinden seçili; Emri oluştur proje penceresi açmadan satıra bağlı açar', async () => {
    const istekler = sunucu(() => json(200, TEK));
    yeniEmirAc();
    const form = await formAc();
    expect((await within(form).findByRole('button', { name: 'Proje' })).textContent).toBe('ORN_PRJ.05 · Örnek proje');
    const ozet = within(form).getByRole('group', { name: 'Seçilen proje ve sipariş' });
    expect(ozet.textContent).toContain('ORN-SS-9');
    expect(ozet.textContent).toContain('Satır 1 · 40 adet');
    expect(ozet.textContent).toContain('01.03.2030');
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === KOPYA)).toBeDefined());
    expect(screen.queryByRole('dialog', { name: 'Üretim emri için proje' })).toBeNull();
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).toMatchObject({ projeId: 5 });
  });

  // 4924: kendiliğinden dolu gelen ürün ve 100 adetle yanlış emir açılabiliyordu.
  it('boş pencerede ürün ve miktar boş, ikisi de zorunlu; proje bölümü ürün seçilince gelir', async () => {
    const istekler = sunucu(() => json(200, { projeZorunlu: false, rotasizAcik: false, projeler: [] }));
    yeniEmirAc(null, undefined, null);
    const form = await formAc();
    const miktar = () => within(form).getByLabelText('Miktar *') as HTMLInputElement;
    expect((await within(form).findByRole('button', { name: 'Ürün' })).textContent).toBe('Ürün seçin');
    expect([miktar().value, miktar().required]).toEqual(['', true]);
    expect(istekler.some((i) => i.yol.startsWith('/adimli-emirler/acilis-secenekleri'))).toBe(false);
    expect(within(form).queryByText(/rotası yok/)).toBeNull();
    const olustur = within(form).getByRole('button', { name: 'Emri oluştur' });
    fireEvent.click(olustur);
    expect(within(form).getByRole('alert').textContent).toBe('Ürün seçin.');
    await aramaliSec(form, 'Ürün', 'MM-0001');
    fireEvent.click(olustur);
    expect(within(form).getByRole('alert').textContent).toBe('Miktarı girin.');
    fireEvent.change(miktar(), { target: { value: '7' } });
    fireEvent.click(olustur);
    await waitFor(() => expect(istekler.find((i) => i.yol === KOPYA)?.govde).toMatchObject({ adet: 7 }));
  });

  it('miktar üründen önce yazıldıysa ürün seçilince silinmez; ürün değişince boşalır', async () => {
    const d = rotaDurumu();
    const ikinci = { ...d.items![0]!, id: '13', kayitNo: 13, code: 'MM-0002', name: 'Örnek kapak' };
    sunucuKur({ ...kisi, islemler: [...kisi.islemler, 'uretim-emirleri.rotasiz-ac'] }, {
      durum: { ...d, items: [...d.items!, ikinci] },
      yazmalar: { 'GET /adimli-emirler/acilis-secenekleri': () => json(200, { projeZorunlu: false, rotasizAcik: true, projeler: [] }) },
    });
    yeniEmirAc(null, undefined, null);
    const form = await formAc();
    await within(form).findByRole('button', { name: 'Ürün' });
    const miktar = () => within(form).getByLabelText('Miktar *') as HTMLInputElement;
    fireEvent.change(miktar(), { target: { value: '25' } });
    await aramaliSec(form, 'Ürün', 'MM-0001');
    expect(miktar().value).toBe('25');
    await aramaliSec(form, 'Ürün', 'MM-0002');
    await waitFor(() => expect(miktar().value).toBe(''));
  });

  it('çok satırlı projede formda seçilen satır gövdeye girer; pencere açılmadan emir o satıra bağlı açılır', async () => {
    const istekler = sunucu(() => json(200, COK_SATIR));
    yeniEmirAc();
    const form = await formAc();
    await aramaliSec(form, 'Sipariş satırı', 'Satır 2');
    await waitFor(() => expect((within(form).getByLabelText('Teslim') as HTMLInputElement).value).toBe('2030-04-01'));
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === KOPYA)).toBeDefined());
    expect(screen.queryByRole('dialog', { name: 'Üretim emri için proje' })).toBeNull();
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).toMatchObject({ projeId: 5, siparisSatiriId: 52 });
  });

  it('proje gerekmeyen türde Proje ve sipariş bölümü yok', async () => {
    sunucu(() => json(200, { projeZorunlu: false, rotasizAcik: false, projeler: [] }));
    yeniEmirAc();
    const form = await formAc();
    await within(form).findByRole('region', { name: 'Miktar ve tarih' });
    await waitFor(() => expect(istekleriBekle()).toBe(true));
    expect(bolum(form, 'Proje ve sipariş')).toBeNull();
    expect(within(form).queryByRole('button', { name: 'Proje' })).toBeNull();
  });

  it('açık proje yoksa bölümde uyarı ve Projeler bağlantısı; Emri oluştur kapalı', async () => {
    sunucu(() => json(200, { projeZorunlu: true, rotasizAcik: false, projeler: [] }));
    yeniEmirAc();
    const form = await formAc();
    const b = await within(form).findByRole('region', { name: 'Proje ve sipariş' });
    expect(within(b).getByText(/Bu ürün için açık proje yok/)).toBeTruthy();
    expect(within(b).getByRole('link', { name: 'Projeler' }).getAttribute('href')).toBe('/projeler');
    expect((within(form).getByRole('button', { name: 'Emri oluştur' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('açılış seçenekleri okunamazsa bölüm yok; köprü proje penceresiyle sorar', async () => {
    sunucu(() => json(500, { kod: 'IC_HATA', mesaj: 'Hata.' }), () => json(200, TEK));
    yeniEmirAc();
    const form = await formAc();
    await within(form).findByRole('region', { name: 'Miktar ve tarih' });
    expect(bolum(form, 'Proje ve sipariş')).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    expect(await screen.findByRole('dialog', { name: 'Üretim emri için proje' })).toBeTruthy();
  });

  it('4483: proje firma adıyla aranır; seçilince özet ad, firma, sipariş ve müşteri sipariş numarasını gösterir', async () => {
    const firmali = { projeZorunlu: true, rotasizAcik: false, projeler: [
      { ...TEK.projeler[0]!, firmaAd: 'ORN Firma A' },
      { id: 6, kod: 'ORN_PRJ.06', ad: 'Örnek proje iki', firmaAd: 'ORN Firma B', satirlar: [{ ...satir(61, '2030-04-01'), siparisNo: 'ORN-SS-6', musteriSiparisNo: 'ORN-MS-77' }] },
    ] };
    sunucu(() => json(200, firmali));
    yeniEmirAc();
    const form = await formAc();
    fireEvent.click(await within(form).findByRole('button', { name: 'Proje' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Proje ara' }), { target: { value: 'firma b' } });
    const liste = screen.getByRole('listbox', { name: 'Proje' });
    expect(within(liste).getAllByRole('option').map((x) => x.textContent)).toEqual(['ORN_PRJ.06 · Örnek proje ikiORN Firma B · 1 uygun satır']);
    fireEvent.click(within(liste).getByRole('option'));
    const ozet = within(form).getByRole('group', { name: 'Seçilen proje ve sipariş' });
    for (const metin of ['Örnek proje iki', 'ORN Firma B', 'ORN-SS-6', 'ORN-MS-77', '01.04.2030']) expect(ozet.textContent).toContain(metin);
  });

  it('4483: satır seçilmeden özet proje, firma ve uygun satır sayısını; müşteri no ile aranan satır seçilince kalanı gösterir', async () => {
    const ms = { projeZorunlu: true, rotasizAcik: false, projeler: [{ id: 5, kod: 'ORN_PRJ.05', ad: 'Örnek proje', firmaAd: 'ORN Firma A', satirlar: [
      { ...satir(51, '2030-03-01'), musteriSiparisNo: 'ORN-MS-11' },
      { ...satir(52, '2030-04-01'), musteriSiparisNo: 'ORN-MS-22', acikEmirAdedi: '15' },
    ] }] };
    sunucu(() => json(200, ms));
    yeniEmirAc();
    const form = await formAc();
    const ozet = await within(form).findByRole('group', { name: 'Seçilen proje ve sipariş' });
    for (const metin of ['Örnek proje', 'ORN Firma A', '2 uygun satır; birini seçin']) expect(ozet.textContent).toContain(metin);
    fireEvent.click(within(form).getByRole('button', { name: 'Sipariş satırı' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Sipariş satırı ara' }), { target: { value: 'ms-22' } });
    const liste = screen.getByRole('listbox', { name: 'Sipariş satırı' });
    expect(within(liste).getAllByRole('option')).toHaveLength(1);
    fireEvent.click(within(liste).getByRole('option'));
    const secili = within(form).getByRole('group', { name: 'Seçilen proje ve sipariş' });
    await waitFor(() => expect(secili.textContent).toContain('Satır 2 · 40 adet · kalan 25'));
    expect(secili.textContent).toContain('ORN-MS-22');
    expect(secili.textContent).not.toContain('birini seçin');
  });

  it('tür değişince proje seçimi sıfırlanır', async () => {
    sunucu(() => json(200, IKI));
    yeniEmirAc();
    const form = await formAc();
    await aramaliSec(form, 'Proje', 'iki');
    expect(within(form).getByRole('button', { name: 'Proje' }).textContent).toBe('ORN_PRJ.06 · Örnek proje iki');
    fireEvent.change(within(form).getByRole('combobox', { name: 'Emir türü' }), { target: { value: 'fai' } });
    await waitFor(() => expect(within(form).getByRole('button', { name: 'Proje' }).textContent).toBe('Proje seçin'));
  });

  it('Vazgeç pencereyi kapatır, emir açılmaz', async () => {
    const istekler = sunucu(() => json(200, TEK));
    const kapat = vi.fn();
    yeniEmirAc(null, kapat);
    const form = await formAc();
    fireEvent.click(await within(form).findByRole('button', { name: 'Vazgeç' }));
    expect(kapat).toHaveBeenCalledTimes(1);
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
  });
});

// Açılış seçenekleri okunana kadar bölümün yokluğu anlamsızdır: fetch çağrısı görülmeli.
function istekleriBekle(): boolean {
  const f = globalThis.fetch as unknown as { mock: { calls: unknown[][] } };
  return f.mock.calls.some((c) => String(c[0]).includes('acilis-secenekleri'));
}
