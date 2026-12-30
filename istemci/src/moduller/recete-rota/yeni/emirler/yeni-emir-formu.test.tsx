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
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).toMatchObject({ projeId: 5, siparisSatiriId: 51 });
  });

  // 4924: kendiliğinden dolu gelen ürün ve 100 adetle yanlış emir açılabiliyordu.
  it('boş pencerede ürün ve miktar boş, ikisi de zorunlu; proje kutusu ürün seçilene kadar kapalıdır', async () => {
    const istekler = sunucu(() => json(200, { projeZorunlu: false, rotasizAcik: false, projeler: [] }));
    yeniEmirAc(null, undefined, null);
    const form = await formAc();
    const miktar = () => within(form).getByLabelText('Miktar *') as HTMLInputElement;
    expect((await within(form).findByRole('button', { name: 'Ürün' })).textContent).toBe('Ürün seçin');
    expect([miktar().value, miktar().required]).toEqual(['', true]);
    expect(istekler.some((i) => i.yol.startsWith('/adimli-emirler/acilis-secenekleri'))).toBe(false);
    expect(within(form).queryByText(/rotası yok/)).toBeNull();
    const proje = () => within(form).queryByRole('button', { name: 'Proje' }) as HTMLButtonElement | null;
    expect([proje()?.textContent, proje()?.disabled]).toEqual(['Önce ürün seçin', true]);
    const olustur = within(form).getByRole('button', { name: 'Emri oluştur (2 eksik)' });
    fireEvent.click(olustur);
    // Eksikler hepsi birden, kendi alanının altında; imleç ilkinde.
    expect(within(form).getByText('Ürün seçin.')).toBeTruthy();
    expect(within(form).getByText('Miktarı girin.')).toBeTruthy();
    expect(within(form).getByText('Gönderilmedi: ürün, miktar')).toBeTruthy();
    await waitFor(() => { expect(document.activeElement).toBe(within(form).getByRole('button', { name: 'Ürün' })); });
    await aramaliSec(form, 'Ürün', 'MM-0001');
    expect(within(form).queryByText('Ürün seçin.')).toBeNull();
    await waitFor(() => { expect(proje()).toBeNull(); });
    fireEvent.click(olustur);
    expect(within(form).getByText('Miktarı girin.')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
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
    await waitFor(() => expect((within(form).getByLabelText('Teslim *') as HTMLInputElement).value).toBe('2030-04-01'));
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === KOPYA)).toBeDefined());
    expect(screen.queryByRole('dialog', { name: 'Üretim emri için proje' })).toBeNull();
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).toMatchObject({ projeId: 5, siparisSatiriId: 52 });
  });

  it('proje gerekmeyen türde proje kutusu yok, eksik de sayılmaz', async () => {
    sunucu(() => json(200, { projeZorunlu: false, rotasizAcik: false, projeler: [] }));
    yeniEmirAc();
    const form = await formAc();
    await within(form).findByRole('region', { name: 'Miktar ve tarih' });
    await waitFor(() => expect(within(form).queryByRole('button', { name: 'Proje' })).toBeNull());
    expect(within(form).getByRole('button', { name: 'Emri oluştur' })).toBeTruthy();
  });

  it('açık proje yoksa kartta uyarı ve Projeler bağlantısı; Emri oluştur kapalı', async () => {
    sunucu(() => json(200, { projeZorunlu: true, rotasizAcik: false, projeler: [] }));
    yeniEmirAc();
    const form = await formAc();
    const b = await within(form).findByRole('region', { name: 'Ürün, rota ve proje' });
    expect(await within(b).findByText(/Bu ürün için açık proje yok/)).toBeTruthy();
    expect(within(b).getByRole('link', { name: 'Projeler' }).getAttribute('href')).toBe('/projeler');
    expect(within(b).getByText(/Projesiz açmak için emir türünü Stoğa üretim seçin\./)).toBeTruthy();
    expect((within(form).getByRole('button', { name: 'Emri oluştur' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('açılış seçenekleri okunamazsa proje kutusu kapalıdır ve bunu söyler, eksik sayılmaz; köprü proje penceresiyle sorar', async () => {
    sunucu(() => json(500, { kod: 'IC_HATA', mesaj: 'Hata.' }), () => json(200, TEK));
    yeniEmirAc();
    const form = await formAc();
    await within(form).findByRole('region', { name: 'Miktar ve tarih' });
    const kutu = within(form).getByRole('button', { name: 'Proje' }) as HTMLButtonElement;
    await waitFor(() => { expect(kutu.textContent).toBe('Projeler okunamadı'); });
    expect(kutu.disabled).toBe(true);
    expect(within(form).getByText('Emri oluştururken sorulur.')).toBeTruthy();
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    expect(await screen.findByRole('dialog', { name: 'Üretim emri için proje' })).toBeTruthy();
  });

  it('4483: proje firma adıyla aranır; seçilince firma, sipariş ve müşteri sipariş numarası altında yazar', async () => {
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
    expect(within(liste).getAllByRole('option').map((x) => x.textContent)).toEqual(['ORN_PRJ.06 · Örnek proje iki1 sipariş satırı · ORN Firma B']);
    fireEvent.click(within(liste).getByRole('option'));
    const ozet = within(form).getByRole('group', { name: 'Seçilen proje ve sipariş' });
    expect(within(form).getByRole('button', { name: 'Proje' }).textContent).toBe('ORN_PRJ.06 · Örnek proje iki');
    for (const metin of ['ORN Firma B', 'ORN-SS-6', 'ORN-MS-77', '01.04.2030']) expect(ozet.textContent).toContain(metin);
  });

  it('4483: satır seçilmeden yalnız firma yazar; müşteri no ile aranan satır seçilince kutuda kalan, altında sipariş ve müşteri no', async () => {
    const ms = { projeZorunlu: true, rotasizAcik: false, projeler: [{ id: 5, kod: 'ORN_PRJ.05', ad: 'Örnek proje', firmaAd: 'ORN Firma A', satirlar: [
      { ...satir(51, '2030-03-01'), musteriSiparisNo: 'ORN-MS-11' },
      { ...satir(52, '2030-04-01'), musteriSiparisNo: 'ORN-MS-22', acikEmirAdedi: '15' },
    ] }] };
    sunucu(() => json(200, ms));
    yeniEmirAc();
    const form = await formAc();
    const ozet = await within(form).findByRole('group', { name: 'Seçilen proje ve sipariş' });
    expect(ozet.textContent).toBe('Firma ORN Firma A');
    expect(within(form).getByRole('button', { name: 'Sipariş satırı' }).textContent).toBe('Satır seçin');
    fireEvent.click(within(form).getByRole('button', { name: 'Sipariş satırı' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Sipariş satırı ara' }), { target: { value: 'ms-22' } });
    const liste = screen.getByRole('listbox', { name: 'Sipariş satırı' });
    expect(within(liste).getAllByRole('option')).toHaveLength(1);
    fireEvent.click(within(liste).getByRole('option'));
    const secili = within(form).getByRole('group', { name: 'Seçilen proje ve sipariş' });
    await waitFor(() => expect(secili.textContent).toBe('Firma ORN Firma ASipariş ORN-SS-9Müşteri sipariş no ORN-MS-22'));
    expect(within(form).getByRole('button', { name: 'Sipariş satırı' }).textContent).toBe('Satır 2 · kalan 25 · 01.04.2030');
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

  const SATIRSIZ = { id: 8, kod: 'ORN_PRJ.08', ad: 'Örnek siparişsiz', satirlar: [] };
  const SIPARISSIZ = 'Bu projede bu ürünün onaylı siparişi yok. Emir projeye bağlanır, siparişe bağlanmaz.';
  const miktarYaz = (form: HTMLElement, deger: string) => { fireEvent.change(within(form).getByLabelText('Miktar *'), { target: { value: deger } }); };

  it('5463: tek açık projede ürünün siparişi yoksa form bunu söyler, satır istemez; emir projeye bağlı, satırsız açılır', async () => {
    const istekler = sunucu(() => json(200, { ...TEK, projeler: [SATIRSIZ] }));
    yeniEmirAc();
    const form = await formAc();
    expect(await within(form).findByText(SIPARISSIZ)).toBeTruthy();
    expect(within(form).queryByRole('button', { name: 'Sipariş satırı' })).toBeNull();
    miktarYaz(form, '7');
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === KOPYA)?.govde).toMatchObject({ projeId: 8, adet: 7 }));
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).not.toHaveProperty('siparisSatiriId');
    expect(screen.queryByRole('dialog', { name: 'Üretim emri için proje' })).toBeNull();
  });

  it('5463: iki satırlı projede satır yine zorunlu; satırsız projeye geçip dönünce satır seçimi boştur', async () => {
    const istekler = sunucu(() => json(200, { ...TEK, projeler: [COK_SATIR.projeler[0]!, SATIRSIZ] }));
    yeniEmirAc();
    const form = await formAc();
    expect(await within(form).findByText('Projesiz açmak için emir türünü Stoğa üretim seçin.')).toBeTruthy();
    await aramaliSec(form, 'Proje', 'ORN_PRJ.05');
    expect(within(form).queryByText(/Projesiz açmak için/)).toBeNull();
    await aramaliSec(form, 'Sipariş satırı', 'Satır 2');
    await aramaliSec(form, 'Proje', 'ORN_PRJ.08');
    expect(within(form).getByText(SIPARISSIZ)).toBeTruthy();
    await aramaliSec(form, 'Proje', 'ORN_PRJ.05');
    expect(within(form).queryByText(SIPARISSIZ)).toBeNull();
    expect(within(form).getByRole('button', { name: 'Sipariş satırı' }).textContent).toBe('Satır seçin');
    miktarYaz(form, '7');
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur (1 eksik)' }));
    expect(within(form).getByText('Sipariş satırını seçin.')).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
  });

  it('5463: hiçbir projede satır yokken de tür değişince proje boşalır, yazılan miktar kalır', async () => {
    sunucu(() => json(200, { ...TEK, projeler: [SATIRSIZ, { ...SATIRSIZ, id: 9, kod: 'ORN_PRJ.09' }] }));
    yeniEmirAc();
    const form = await formAc();
    await aramaliSec(form, 'Proje', 'ORN_PRJ.08');
    miktarYaz(form, '7');
    fireEvent.change(within(form).getByRole('combobox', { name: 'Emir türü' }), { target: { value: 'fai' } });
    await waitFor(() => expect(within(form).getByRole('button', { name: 'Proje' }).textContent).toBe('Proje seçin'));
    expect((within(form).getByLabelText('Miktar *') as HTMLInputElement).value).toBe('7');
  });

  it('5463: form satırsız derken satır oluştuysa pencere formdaki projeyle açılır; vazgeçince emir açılmaz', async () => {
    const iki = [TEK.projeler[0]!, SATIRSIZ];
    const istekler = sunucu(() => json(200, { ...TEK, projeler: iki }), () => json(200, { ...TEK, projeler: [iki[0]!, { ...SATIRSIZ, satirlar: [satir(81, '2030-05-01')] }] }));
    yeniEmirAc();
    const form = await formAc();
    await aramaliSec(form, 'Proje', 'ORN_PRJ.08');
    miktarYaz(form, '7');
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    const pencere = await screen.findByRole('dialog', { name: 'Üretim emri için proje' });
    expect((within(pencere).getByRole('radio', { name: /ORN_PRJ\.08/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Üretim emri için proje' })).toBeNull());
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
    expect((within(form).getByLabelText('Miktar *') as HTMLInputElement).value).toBe('7');
  });

  it('5463: sunucu taslak sipariş yüzünden reddederse ileti görünür, form dolu kalır', async () => {
    sunucuKur(kisi, {
      durum: rotaDurumu(),
      yazmalar: {
        'GET /rota/urunler/11': () => json(200, { revizyonlar: [{ id: 71, rotaId: 1, harf: 'A', durum: 'yururlukte' }], rotalar: [{ id: 1, ad: 'Standart', standart: true, surum: 1, emirTurleri: [], taslakAcilabilir: false }] }),
        'GET /rota/revizyonlar/71/patlatma-onizleme': () => json(200, onizlemeOrnegi({ dugumler: onizlemeOrnegi().dugumler.slice(0, 1) })),
        'GET /adimli-emirler/acilis-secenekleri': () => json(200, { ...TEK, projeler: [SATIRSIZ, IKI.projeler[1]!] }),
        [`POST ${KOPYA}`]: () => json(409, { kod: 'CAKISMA', mesaj: 'Projenin siparişinin onayı geri alındı; sipariş yeniden onaylanınca emir açılır.' }),
      },
    });
    yeniEmirAc();
    const form = await formAc();
    await aramaliSec(form, 'Proje', 'ORN_PRJ.08');
    miktarYaz(form, '7');
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    expect(await within(form).findByText(/onayı geri alındı/)).toBeTruthy();
    expect((within(form).getByLabelText('Miktar *') as HTMLInputElement).value).toBe('7');
    expect(within(form).getByRole('button', { name: 'Proje' }).textContent).toContain('ORN_PRJ.08');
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
