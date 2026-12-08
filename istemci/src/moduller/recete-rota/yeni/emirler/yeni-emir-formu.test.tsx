import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { json, KAPI, sunucuKur, yeniEmirAc } from '../test-ortak.tsx';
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
    const proje = await within(form).findByRole('combobox', { name: /^Proje/ }) as HTMLSelectElement;
    expect(proje.value).toBe('5');
    expect((within(form).getByRole('textbox', { name: 'Sipariş satırı' }) as HTMLInputElement).value).toBe('ORN-SS-9 / satır 1 · termin 01.03.2030');
    fireEvent.click(within(form).getByRole('button', { name: 'Emri oluştur' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === KOPYA)).toBeDefined());
    expect(screen.queryByRole('dialog', { name: 'Üretim emri için proje' })).toBeNull();
    expect(istekler.find((i) => i.yol === KOPYA)?.govde).toMatchObject({ projeId: 5 });
  });

  it('çok satırlı projede formda seçilen satır gövdeye girer; pencere açılmadan emir o satıra bağlı açılır', async () => {
    const istekler = sunucu(() => json(200, COK_SATIR));
    yeniEmirAc();
    const form = await formAc();
    fireEvent.change(await within(form).findByRole('combobox', { name: /^Sipariş satırı/ }), { target: { value: '52' } });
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
    expect(within(form).queryByRole('combobox', { name: /^Proje/ })).toBeNull();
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

  it('tür değişince proje seçimi sıfırlanır', async () => {
    sunucu(() => json(200, IKI));
    yeniEmirAc();
    const form = await formAc();
    const proje = await within(form).findByRole('combobox', { name: /^Proje/ }) as HTMLSelectElement;
    fireEvent.change(proje, { target: { value: '6' } });
    expect(proje.value).toBe('6');
    fireEvent.change(within(form).getByRole('combobox', { name: 'Emir türü' }), { target: { value: 'fai' } });
    await waitFor(() => expect((within(form).getByRole('combobox', { name: /^Proje/ }) as HTMLSelectElement).value).toBe(''));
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
