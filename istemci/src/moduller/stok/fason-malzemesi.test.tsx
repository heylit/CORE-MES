import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AcikSiparisSatiri, FasonAktarimGovdesi, FasonIsleriCevabi, FasonMalzemeKalemi, FasonMalzemesiDuzeltGovdesi, Hareket, HareketlerCevabi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, MUDUR, OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';
import { FasonKabulOnayi } from './TerminalKabul.tsx';

// 5464: ilk operasyonu fason olan işin malzemesi. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const KALEM: FasonMalzemeKalemi = {
  satir: 0, isEmriId: 70, emirNo: 'ORN-UE-12', opNo: 10, adet: 7, malzemeler: [{
    malzemeId: 1, kod: 'ORN-HM-1', ad: 'ORN çubuk', birim: 'kg', gereken: '35.0000', eksik: '0.0000',
    satirlar: [{ konumId: 3, konum: 'ORN-A1', partiId: 12, parti: 'ORN-L-12', kaliteDurumu: 'serbest', miktar: '35.0000' }],
  }],
};
const DUSSUN = { malzemeId: 1, karar: 'dussun', satirlar: [{ konumId: 3, partiId: 12, kaliteDurumu: 'serbest', miktar: '35.0000' }] };
const SORU = (kalem = KALEM) => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Deneme sorusu.', ayrinti: { fasonMalzemesi: [kalem] } });
// Cevap yazılırken malzeme başka yere kalkmış: aynı soru yeni yeriyle gelir.
const TASINAN: FasonMalzemeKalemi = { ...KALEM, malzemeler: [{ ...KALEM.malzemeler[0]!, satirlar: [{ ...KALEM.malzemeler[0]!.satirlar[0]!, konumId: 4, konum: 'ORN-B2' }] }] };
type Donus = { malzemeler?: { satirlar?: { konumId: number }[] }[] | undefined } | undefined;
const yeriDegisen = (f: Donus) => { const m = f?.malzemeler?.[0]; return m === undefined ? SORU() : m.satirlar?.[0]?.konumId === 3 ? SORU(TASINAN) : null; };
const yenidenCevapla = async () => {
  await cevapla(/Şimdi stoktan düşülsün/);
  expect(await screen.findByText('Stok bu arada değişti')).toBeTruthy();
  const p = within(screen.getByRole('dialog', PENCERE));
  expect([p.getAllByRole<HTMLInputElement>('radio').map((r) => r.checked), p.getByText('ORN-B2 · ORN-L-12') !== null]).toEqual([[false, false], true]);
  await cevapla(/Şimdi stoktan düşülsün/);
};
const YENI_YER = { ...DUSSUN, satirlar: [{ ...DUSSUN.satirlar[0], konumId: 4 }] };
const BELGE = { id: 12, no: 'MK-000012', tur: 'satin_alma', irsaliyeNo: null, zaman: '2026-12-23T10:00:00+03:00', kisiAd: 'D', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null };
const BOS = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
const is = (d: Partial<FasonIsleriCevabi['isler'][number]> = {}): FasonIsleriCevabi['isler'][number] => ({
  isEmriId: 70, emirNo: 'ORN-UE-12', opNo: 10, adim: 'Kesim', gonderilen: 9, donen: 2, hurda: 0, donenKart: { malzemeId: 933, kod: 'ORN-YM-933', ad: 'ORN flanş', birim: 'adet' }, statulu: false, donusYolu: 'gkk', ...d,
});
const PENCERE = { name: 'Malzeme stoktan düşülsün mü?' };
const cevapla = async (ad: RegExp) => {
  const p = within(await screen.findByRole('dialog', PENCERE));
  fireEvent.click(p.getByRole('radio', { name: ad }));
  fireEvent.click(p.getByRole('button', { name: 'Dönüşü kaydet' }));
};
const gonderilen = (l: ReturnType<typeof sunucuKur>, yol: string) => l.filter((i) => i.yontem === 'POST' && i.yol === yol).map((i) => i.govde);

describe('5464 dönüş ekranlarında malzeme sorusu', () => {
  it('mal kabul: yazmadan sorulur, Vazgeç formu korur; cevap aynı gövdeyle gider, sonuç ve uyarı söylenir', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/depo-sevk': () => json(200, { satirlar: [{
        kalemId: 41, is: 'kabul', kaynak: 'fason-donus', uretimEmriId: 12, emirNo: 'ORN-UE-12', isEmriId: 70, opNo: 10, malzemeId: 933, malzemeAd: 'ORN flanş', adet: '9.0000', kabulAdet: '2.0000',
        firmaId: 9, firmaAd: 'ORN Fason', tasima: 'firma', tetiklendi: '2026-12-22T09:00:00+03:00', erken: false, siparisSatirId: null,
      }] }),
      'GET /stok/konumlar': () => json(200, BOS), 'GET /stok/mal-kabuller': () => json(200, BOS), 'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] }), 'GET /stok/fason-isleri': () => json(200, { isler: [is()] }),
      'POST /stok/mal-kabul': (g) => ((g as MalKabulGovdesi).satirlar[0]!.fasonIsi?.malzemeler === undefined ? SORU() : json(200, { belge: BELGE, hareketIdler: [1], uyarilar: ['ORN düşülmedi.'] })),
    });
    ac('/stok/mal-kabul?sevkKalemi=41');
    await screen.findByLabelText<HTMLInputElement>(/Dönen adet/);
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    fireEvent.click(within(await screen.findByRole('dialog', PENCERE)).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', PENCERE)).toBeNull(); });
    expect([screen.queryByText('Deneme sorusu.'), screen.queryByText('Yetersiz stok'), screen.getByLabelText<HTMLInputElement>(/Dönen adet/).value]).toEqual([null, null, '7']);
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Kabul et' }).disabled).toBe(false); });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await cevapla(/Zaten düşülmüş/);
    expect(await screen.findByText('ORN düşülmedi.')).toBeTruthy();
    const g = gonderilen(istekler, '/stok/mal-kabul') as MalKabulGovdesi[];
    expect(g).toHaveLength(3);
    expect(g[2]!.satirlar).toEqual([{ ...g[1]!.satirlar[0], fasonIsi: { isEmriId: 70, malzemeler: [{ malzemeId: 1, karar: 'dusuldu' }] } }]);
  });

  it('terminal: soru pencereyle gelir, hata yazılmaz; düşülecek yerler cevapla gider', async () => {
    const istekler = sunucuKur(DEPOCU, { 'POST /stok/mal-kabul': (g) => ((g as MalKabulGovdesi).satirlar[0]!.fasonIsi?.malzemeler === undefined ? SORU() : json(200, { belge: BELGE, hareketIdler: [1] })) });
    const yazildi = vi.fn();
    const satir = { id: 41, siparisNo: 'ORN-SAS-41', talepNo: 'ORN-TLP-41', tedarikciAdi: 'ORN Fason', malzemeId: 950, malzemeTur: 'hizmet', kalemAdi: 'ORN kesim', miktar: '9.000', kalanMiktar: '9.000', birim: 'adet', beklenenTeslim: null, isEmriId: 70, emirNo: 'ORN-UE-12' } as AcikSiparisSatiri;
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}><FasonKabulOnayi is={{ satir, tur: 'fason', fason: is(), hedef: 7 }} kabul={7} vazgec={() => undefined} yazildi={yazildi} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: /Kabulü yaz/ }));
    await screen.findByRole('dialog', PENCERE);
    expect(screen.queryByText('Deneme sorusu.')).toBeNull();
    await cevapla(/Şimdi stoktan düşülsün/);
    await waitFor(() => { expect(yazildi).toHaveBeenCalledTimes(1); });
    expect((gonderilen(istekler, '/stok/mal-kabul').at(-1) as MalKabulGovdesi).satirlar[0]!.fasonIsi).toEqual({ isEmriId: 70, malzemeler: [DUSSUN] });
  });

  it('stok arada değişirse pencere nedenini söyleyerek yeniden sorar: mal kabul ve terminal', async () => {
    const satir = { id: 41, siparisNo: 'ORN-SAS-41', talepNo: 'ORN-TLP-41', tedarikciAdi: 'ORN Fason', malzemeId: 950, malzemeTur: 'hizmet', kalemAdi: 'ORN kesim', miktar: '9.000', kalanMiktar: '9.000', birim: 'adet', beklenenTeslim: null, isEmriId: 70, emirNo: 'ORN-UE-12' } as AcikSiparisSatiri;
    const kabul = (g: unknown) => yeriDegisen((g as MalKabulGovdesi).satirlar[0]!.fasonIsi as Donus) ?? json(200, { belge: BELGE, hareketIdler: [1] });
    const terminal = sunucuKur(DEPOCU, { 'POST /stok/mal-kabul': kabul });
    const yazildi = vi.fn();
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}><FasonKabulOnayi is={{ satir, tur: 'fason', fason: is(), hedef: 7 }} kabul={7} vazgec={() => undefined} yazildi={yazildi} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: /Kabulü yaz/ }));
    expect(within(await screen.findByRole('dialog', PENCERE)).queryByText('Stok bu arada değişti')).toBeNull();
    await yenidenCevapla();
    await waitFor(() => { expect(yazildi).toHaveBeenCalledTimes(1); });
    expect((gonderilen(terminal, '/stok/mal-kabul').at(-1) as MalKabulGovdesi).satirlar[0]!.fasonIsi!.malzemeler).toEqual([YENI_YER]);
    cleanup();
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/depo-sevk': () => json(200, { satirlar: [{
        kalemId: 41, is: 'kabul', kaynak: 'fason-donus', uretimEmriId: 12, emirNo: 'ORN-UE-12', isEmriId: 70, opNo: 10, malzemeId: 933, malzemeAd: 'ORN flanş', adet: '9.0000', kabulAdet: '2.0000',
        firmaId: 9, firmaAd: 'ORN Fason', tasima: 'firma', tetiklendi: '2026-12-22T09:00:00+03:00', erken: false, siparisSatirId: null,
      }] }),
      'GET /stok/konumlar': () => json(200, BOS), 'GET /stok/mal-kabuller': () => json(200, BOS), 'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] }), 'GET /stok/fason-isleri': () => json(200, { isler: [is()] }), 'POST /stok/mal-kabul': kabul,
    });
    ac('/stok/mal-kabul?sevkKalemi=41');
    await screen.findByLabelText<HTMLInputElement>(/Dönen adet/);
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await yenidenCevapla();
    await waitFor(() => { expect(gonderilen(istekler, '/stok/mal-kabul')).toHaveLength(3); });
    expect((gonderilen(istekler, '/stok/mal-kabul').at(-1) as MalKabulGovdesi).satirlar[0]!.fasonIsi!.malzemeler).toEqual([YENI_YER]);
  });

  it('sonraki firmaya aktarım: soru onay penceresinin yerine gelir, cevap aktarımın gövdesine yazılır', async () => {
    const siparis = { id: 51, siparisNo: 'ORN-SA-51', talepNo: 'ORN-ST-51', tedarikciAdi: 'ORN Fason', malzemeId: 903, malzemeTur: 'hizmet', kalemAdi: 'ORN kesim', miktar: '9', kalanMiktar: '9', birim: 'adet', beklenenTeslim: null, isEmriId: 70, uygulananMalzeme: { no: 933, kod: 'ORN-YM-933', ad: 'ORN flanş' } };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, BOS), 'GET /stok/mal-kabuller': () => json(200, BOS), 'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [siparis] }),
      'GET /stok/fason-isleri': () => json(200, { isler: [is({ donusYolu: 'aktarim', sonrakiFirma: 'ORN İkinci' })] }),
      'POST /stok/fason-aktarimi': (g) => ((g as FasonAktarimGovdesi).malzemeler === undefined ? SORU() : json(200, { aktarimId: 1, uyarilar: ['ORN aktarım uyarısı.'] })),
    });
    ac('/stok/mal-kabul?fasonIsEmri=70&siparisSatiri=51');
    fireEvent.change(await screen.findByLabelText(/Sağlam adet/), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aktarımı kaydet' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydet' }));
    await screen.findByRole('dialog', PENCERE);
    expect(screen.queryByRole('dialog', { name: 'Aktarımı kaydet' })).toBeNull();
    await cevapla(/Şimdi stoktan düşülsün/);
    expect(await screen.findByText('ORN aktarım uyarısı.')).toBeTruthy();
    expect(gonderilen(istekler, '/stok/fason-aktarimi').at(-1)).toEqual({ isEmriId: 70, saglamAdet: 7, hurdaAdet: 0, malzemeler: [DUSSUN] });
  });
});

describe('5464 yanlış cevabın düzeltilmesi (Yapılanlar)', () => {
  const H = (d: Partial<Hareket>): Hareket => ({
    id: 5, zaman: '2026-12-28T10:00:00+03:00', tur: 'giris', malzemeId: 1, malzemeAd: 'ORN çubuk', birim: 'kg', partiId: null, partiEtiketi: null, kaynakKonumKod: null, hedefKonumKod: 'ORN-F1', miktar: '35.0000', onayliEksi: false,
    girisKaynagi: 'uretim', cikisNedeni: null, uretimEmriId: 12, emirNo: 'ORN-UE-12', geriAlinanId: null, geriAlindi: false, fisId: null, fisNo: null, kisiAd: 'D', aciklama: null, kaynakStatuId: null, hedefStatuId: null, otomatik: true, ...d,
  } as Hareket);
  const liste = (h: Hareket) => ({ 'GET /stok/hareketler': () => json(200, { satirlar: [h], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies HareketlerCevabi) });
  const DUS = H({ fasonMalzemesi: { eylem: 'dus', kalan: '35.0000' } });
  const YOL = '/stok/hareketler/5/fason-malzemesi';

  it('sonradan düşme: yerler sunucudan gelir, onaylanan yerlerle düşülür; stok araya girip değişirse yeni yerler gösterilir', async () => {
    const yeni = structuredClone(KALEM);
    yeni.malzemeler[0]!.satirlar[0]!.konum = 'ORN-B2';
    yeni.malzemeler[0]!.satirlar[0]!.konumId = 4;
    const istekler = sunucuKur(MUDUR, { ...liste(DUS), [`POST ${YOL}`]: (g) => {
      const yer = (g as FasonMalzemesiDuzeltGovdesi).malzemeler?.[0]?.satirlar?.[0]?.konumId;
      return yer === undefined ? SORU() : yer === 3 ? json(409, { kod: 'ONAY_GEREKLI', mesaj: 'x', ayrinti: { fasonMalzemesi: [yeni] } }) : json(200, { hareketIdler: [9], onayliEksi: false });
    } });
    ac('/stok/hareketler');
    fireEvent.click(await screen.findByRole('button', { name: 'Malzemeyi düş' }));
    expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull();
    const p = within(await screen.findByRole('dialog', { name: 'Malzemeyi stoktan düş' }));
    fireEvent.click(p.getByRole('button', { name: 'Yerleri göster' }));
    expect(await p.findByText('ORN-A1 · ORN-L-12')).toBeTruthy();
    expect([p.queryByRole('radio'), p.queryByText(/Stok bu arada değişti/)]).toEqual([null, null]);
    fireEvent.click(p.getByRole('button', { name: 'Stoktan düş' }));
    expect(await p.findByText('ORN-B2 · ORN-L-12')).toBeTruthy();
    expect(p.getByText(/Stok bu arada değişti/)).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Stoktan düş' }));
    expect(await screen.findByText('Malzeme stoktan düşüldü.')).toBeTruthy();
    expect(gonderilen(istekler, YOL)).toEqual([{}, { malzemeler: [DUSSUN] }, { malzemeler: [{ ...DUSSUN, satirlar: [{ ...DUSSUN.satirlar[0], konumId: 4 }] }] }]);
  });

  it('düşülecek malzeme yoksa neden yazar', async () => {
    sunucuKur(MUDUR, { ...liste(DUS), [`POST ${YOL}`]: () => json(409, { kod: 'CAKISMA', mesaj: 'ORN stokta yok.' }) });
    ac('/stok/hareketler');
    fireEvent.click(await screen.findByRole('button', { name: 'Malzemeyi düş' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Yerleri göster' }));
    expect(await screen.findByText('ORN stokta yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Stoktan düş' })).toBeNull();
  });

  const UYARI = 'Lot uygunsuzlukta (ORN-NCR-1); geri gelen 20 kg kırmızı girdi.';
  it('geri koyma: yer seçilmezse düştüğü yere, seçilirse oraya konur; yetkisi olmayan düğmeyi görmez', async () => {
    const h = H({ tur: 'transfer', girisKaynagi: null, kaynakKonumKod: 'ORN-A1', fasonMalzemesi: { eylem: 'geri_koy', kalan: '20.0000' } });
    const istekler = sunucuKur(MUDUR, { ...liste(h), [`POST ${YOL}`]: () => json(200, { hareketIdler: [9], onayliEksi: false, uyari: UYARI }) });
    ac('/stok/hareketler');
    fireEvent.click(await screen.findByRole('button', { name: 'Malzemeyi geri koy' }));
    const p = within(await screen.findByRole('dialog', { name: 'Malzemeyi geri koy' }));
    expect([p.getByText(/20 kg/) !== null, p.getByText('Boş bırakılırsa düştüğü yere konur: ORN-A1.') !== null]).toEqual([true, true]);
    fireEvent.click(p.getByRole('button', { name: 'Geri koy' }));
    expect(await screen.findByText('Malzeme geri kondu.')).toBeTruthy();
    expect(screen.getByText(UYARI)).toBeTruthy();
    expect(gonderilen(istekler, YOL)).toEqual([{}]);
    cleanup();
    sunucuKur(OKUYUCU, liste(h));
    ac('/stok/hareketler');
    expect(await screen.findByText('ORN çubuk')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Malzemeyi geri koy' })).toBeNull();
  });
});
