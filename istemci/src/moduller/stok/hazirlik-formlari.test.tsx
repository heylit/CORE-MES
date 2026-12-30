import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { MalzemeIstegi, TeslimKutusuCevabi, YerdekiStokCevabi } from '#paylasilan/sozlesme/stok.ts';
import { IstekTeslimi } from './Hazirlik.tsx';
import { DEPOCU, ac, acEkran, json, sunucuKur, type Istek } from './test-ortak.tsx';

// Liste açma ve istek teslim pencereleri özetli formdadır (5502): eksik ve hedef çubukta yazar, eksikken istek gitmez. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const KUTU: Partial<TeslimKutusuCevabi> = { hedefIstasyonlar: [{ id: 4, kod: 'ORN-T1', ad: 'ORN Torna' }] };
const KISIYE: MalzemeIstegi = {
  id: 32, no: 'ORN-MI-32', kaynakKimligi: 'k', malzemeId: 901, malzemeAd: 'ORN sac', miktar: '100', karsilanan: null, istasyonId: null, istasyonAd: null,
  uretimEmriId: null, aciklama: null, durum: 'acik', acilis: '2026-10-14T08:00:00+03:00', guncelleme: '2026-10-14T08:00:00+03:00', kisiAd: 'ORN Kişi', kapatanKisiAd: null, surum: 2,
  toplamaId: null, toplamaNo: null, yoldaKismi: { yolda: '30', kalan: '70' },
};
const SATIR: YerdekiStokCevabi['satirlar'][number] = { malzemeId: 901, kod: 'ORN-1', ad: 'ORN sac', partiId: 8, partiEtiketi: 'ORN-TP-8', statuId: null, miktar: '90' };
const ONERI = { veriYetersiz: false, yeterli: true, mevcut: '90', oneriler: [{ bakiyeId: 2, konumId: 5, konumKod: 'ORN-A-01', partiId: 8, partiEtiketi: 'ORN-TP-8', miktar: '90' }] };
const cubuk = (p: HTMLElement) => ({ sonuc: p.querySelector('.tc-ozf-sonuc > b')?.textContent, not: p.querySelector('.tc-ozf-sonuc > span')?.textContent ?? null });
const kaydet = (p: HTMLElement) => p.querySelector('button[type=submit]') as HTMLButtonElement;
const gidenler = (l: Istek[]) => l.filter((i) => i.yontem === 'POST').map((i) => i.govde);

describe('İsteksiz liste', () => {
  const pencereAc = async () => {
    const istekler = sunucuKur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.istek'] }, {
      'GET /stok/teslim-kutusu': () => json(200, KUTU), 'GET /stok/toplamalar': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 }),
      'POST /stok/toplamalar': () => json(422, { kod: 'IS_KURALI', mesaj: 'ORN red' }),
    });
    ac('/stok?pencere=istekler');
    fireEvent.click(await screen.findByRole('button', { name: 'İsteksiz liste' }));
    return { istekler, p: await screen.findByRole('dialog', { name: 'İsteksiz liste' }) };
  };
  const malzeme = (p: HTMLElement, i: number) => within(p).getAllByRole('combobox', { name: /Malzeme/ })[i]!;
  const miktar = (p: HTMLElement, i: number) => within(p).getAllByRole('textbox', { name: /Miktar/ })[i]!;
  const yaz = (alan: HTMLElement, value: string) => { fireEvent.change(alan, { target: { value } }); };

  it('eksikler ve stoktan düşen hedef çubukta yazar; eksikken istek gitmez, imleç eksik alana gider', async () => {
    const { istekler, p } = await pencereAc();
    expect(cubuk(p)).toEqual({ sonuc: '0 kalem, sevk çıkışı', not: 'Eksik: liste adı, kalem' });
    fireEvent.click(kaydet(p));
    await waitFor(() => { expect(document.activeElement).toBe(within(p).getByRole('textbox', { name: /Liste adı/ })); });
    yaz(within(p).getByRole('textbox', { name: /Liste adı/ }), 'ORN liste');
    fireEvent.click(kaydet(p));
    await waitFor(() => { expect(document.activeElement).toBe(malzeme(p, 0)); });
    // En az bir kalem zorunludur: ilk kalemin iki kutusu da işaretlenir.
    for (const alan of [malzeme(p, 0), miktar(p, 0)]) expect([alan.getAttribute('aria-invalid'), (alan as HTMLInputElement).required]).toEqual(['true', true]);
    // Miktarı yazılıp malzemesi seçilmeyen kalem listeden sessizce düşmez; miktar silinince satır yeniden boştur.
    yaz(malzeme(p, 0), '901');
    yaz(miktar(p, 0), '2,5');
    fireEvent.click(within(p).getByRole('button', { name: 'Kalem ekle' }));
    yaz(miktar(p, 1), '4');
    expect(cubuk(p)).toEqual({ sonuc: '2 kalem, sevk çıkışı', not: 'Gönderilmedi: 2. kalemin malzemesi' });
    fireEvent.click(kaydet(p));
    await waitFor(() => { expect(document.activeElement).toBe(malzeme(p, 1)); });
    // Yazılıp listeden seçilmeyen metin malzeme değildir.
    yaz(malzeme(p, 1), 'orn sac');
    expect(cubuk(p).not).toBe('Gönderilmedi: 2. kalemin malzemesi');
    fireEvent.click(kaydet(p));
    expect(gidenler(istekler)).toEqual([]);
    yaz(malzeme(p, 1), '');
    yaz(miktar(p, 1), '');
    fireEvent.click(within(p).getByRole('button', { name: /İstasyona/ }));
    expect(cubuk(p)).toEqual({ sonuc: '1 kalem', not: 'Gönderilmedi: istasyon' });
    fireEvent.click(kaydet(p));
    expect(gidenler(istekler)).toEqual([]);

    yaz(within(p).getByRole('combobox', { name: /^İstasyon/ }), '4');
    expect(cubuk(p)).toEqual({ sonuc: '1 kalem, ORN Torna', not: null });
    fireEvent.click(kaydet(p));
    await waitFor(() => { expect(gidenler(istekler)).toEqual([{ ad: 'ORN liste', hedef: { istasyonId: 4 }, kalemler: [{ malzemeId: 901, miktar: '2.5' }] }]); });
    // Reddedilen liste girilenleri korur ve yeniden gönderilebilir.
    fireEvent.click(await within(p).findByRole('button', { name: /Sevk çıkışı/ }));
    await waitFor(() => { expect(kaydet(p).disabled).toBe(false); });
    fireEvent.click(kaydet(p));
    await waitFor(() => { expect(gidenler(istekler)).toHaveLength(2); });
    expect(gidenler(istekler)[1]).toEqual({ ad: 'ORN liste', hedef: null, kalemler: [{ malzemeId: 901, miktar: '2.5' }] });
  });
});

describe('Kişiye teslim', () => {
  const pencereAc = async (yerdeki: () => Response | Promise<Response>, kapat = vi.fn()) => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/teslim-kutusu': () => json(200, KUTU), 'GET /stok/teslim-kutusu/yerdeki-stok': yerdeki,
      'GET /stok/malzemeler/901/cikis-onerisi': () => json(200, ONERI),
      'POST /stok/malzeme-istekleri/32/teslim-et': () => json(200, {}),
    });
    acEkran(<IstekTeslimi istek={KISIYE} kapat={kapat} />);
    return { istekler, kapat, p: await screen.findByRole('dialog', { name: 'ORN-MI-32 · kişiye teslim' }) };
  };

  it('stok okununca eksik kendiliğinden düşer; art arda basış ve Ctrl+Enter tek istek yollar, miktar yoldakini saymaz', async () => {
    let cevapla: (r: Response) => void = () => undefined, okuma = 0;
    const { istekler, kapat, p } = await pencereAc(() => (okuma++ === 0 ? new Promise<Response>((c) => { cevapla = c; }) : json(200, { satirlar: [SATIR] })));
    await waitFor(() => { expect(cubuk(p).not).toBe('Bu konumdaki stok okunuyor.'); });
    expect(kaydet(p).disabled).toBe(true);
    cevapla(json(200, { satirlar: [SATIR] }));
    await waitFor(() => { expect(cubuk(p)).toEqual({ sonuc: 'Verilen 70', not: null }); });
    fireEvent.click(kaydet(p));
    fireEvent.click(kaydet(p));
    fireEvent.keyDown(within(p).getByRole('textbox', { name: /Verilen miktar/ }), { key: 'Enter', ctrlKey: true });
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(gidenler(istekler)).toEqual([{ surum: 2, karsilanan: '70', kaynakKonumId: 5, partiId: 8, statuId: null, istasyonId: null }]);
    // Pencere hâlâ çizili: teslim bitti, düğme yeniden göndermez.
    fireEvent.click(kaydet(p));
    expect(gidenler(istekler)).toHaveLength(1);
  });

  it('konumda verilebilir malzeme yoksa eksik olan konumdur; stok okunamazsa düğme nedeniyle kapalıdır', async () => {
    const { istekler, p } = await pencereAc(() => json(200, { satirlar: [{ ...SATIR, kaliteDurumu: 'red' }] }));
    await waitFor(() => { expect(cubuk(p).not).toBe('Eksik: verilebilir malzemesi olan konum'); });
    fireEvent.click(kaydet(p));
    await waitFor(() => { expect(document.activeElement).toBe(within(p).getByRole('combobox', { name: /Hangi konumdan/ })); });
    expect(within(p).getByText('Verilebilir malzemesi olan bir konum seçin.')).toBeTruthy();
    expect(gidenler(istekler)).toEqual([]);
    cleanup();
    vi.unstubAllGlobals();
    const hatali = await pencereAc(() => json(500, { kod: 'SUNUCU', mesaj: 'ORN hata' }));
    await waitFor(() => { expect(cubuk(hatali.p).not).toBe('Bu konumdaki stok okunamadı.'); });
    expect(kaydet(hatali.p).disabled).toBe(true);
  });
});
