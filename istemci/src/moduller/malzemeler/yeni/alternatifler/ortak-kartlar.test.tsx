import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AlternatifTanimlariCevabi, KartAlternatifleriCevabi, OrtakAlternatifKarti, OrtakKartlarCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import type { KatalogKarti } from '../tipler.ts';
import { YETKISIZ, type MalzemeYetkisi } from '../yetki.ts';
import { OKUYAN, YONETICI, json, sunucuKur, yeniEkranAc, yeniIstemci } from '../test-ortak.tsx';
import { KartAlternatifleri } from './KartAlternatifleri.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4089 a (elle bağlama): ortak alternatif kartları sekmesi ve kart föyündeki bağlı alternatif kartı (ORN- örnek veri).
const ORTAK: OrtakAlternatifKarti = {
  id: 5, ad: 'ORN Paslanmaz mil, üst kalite', tur: 'ust', kullanimYerleri: ['talep', 'satin_alma', 'uretim'], notu: null, surum: 3,
  kosul: { kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null },
  guncelleme: '2026-12-01T11:00:00Z',
  nitelikler: [
    { nitelik: 'kalite', kip: null, degerler: ['316L', '316TI'], alt: null, ust: null, payAlt: null, payUst: null },
    { nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: 2 },
  ],
  bagli: [
    { setId: 71, anaNo: 7, kod: 'ORN-HM-0700', ad: 'ORN mil Ø14', uyanSayisi: 2, tur: 'ust' },
    { setId: 81, anaNo: 8, kod: 'ORN-HM-0800', ad: 'ORN mil Ø20', uyanSayisi: 0, tur: 'sartli' },
  ],
};
const IKINCI: OrtakAlternatifKarti = { ...ORTAK, id: 6, ad: 'ORN Alüminyum lama', tur: 'tam', bagli: [], surum: 1 };
const LISTE: OrtakKartlarCevabi = { kartlar: [ORTAK, IKINCI] };
const TANIMLAR: AlternatifTanimlariCevabi = { kurallar: [], kaliteMuadilleri: [], durumMuadilleri: [] };
const ADRES = '/malzemeler/alternatifler';
const sekmeyiAc = async () => {
  fireEvent.click(await screen.findByRole('tab', { name: /Ortak kartlar/ }));
  return screen.findByText('ORN Paslanmaz mil, üst kalite');
};

// 4629: eski kabul sınırı sekmeleri Genel kurallar altında; açılış görünümü eskisi gibi Kart sonucu.
const genelKurallar = async () => {
  fireEvent.click(await screen.findByRole('tab', { name: /Genel kurallar/ }));
  fireEvent.click(await screen.findByRole('tab', { name: /Kart sonucu/ }));
};

describe('Ortak alternatif kartları sekmesi (4089)', () => {
  test('okuyan listeyi koşul ve bağlı malzemeyle görür; ekleme, düzenleme ve bağlama düğmesi yok', async () => {
    sunucuKur(OKUYAN, { 'GET /malzeme-alternatifleri': () => json(200, TANIMLAR), 'GET /malzeme-alternatifleri/ortak-kartlar': () => json(200, LISTE) });
    yeniEkranAc(ADRES);
    await genelKurallar();
    await sekmeyiAc();
    expect(screen.getAllByText('2 malzeme').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/316L ya da 316TI/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Ortak kart ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /malzemelere bağla/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /düzenle$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /kaldır$/ })).toBeNull();
  });

  test('4280 D6b: Düzenle sihirbazı Özet adımında açar; değiştirmeden kaydedince kimlik, sürüm ve nitelikler aynen gider, liste sekmesine döner', async () => {
    const istekler = sunucuKur(YONETICI, {
      'GET /malzeme-alternatifleri': () => json(200, TANIMLAR), 'GET /malzeme-alternatifleri/ortak-kartlar': () => json(200, LISTE),
      'POST /malzeme-alternatifleri/ortak-kartlar/kaydet': () => json(200, { id: 5, bagli: ORTAK.bagli }),
    });
    yeniEkranAc(ADRES);
    await genelKurallar();
    await sekmeyiAc();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Paslanmaz mil, üst kalite düzenle' }));
    expect(await screen.findByRole('heading', { name: 'Özet ve kayıt' })).toBeTruthy();
    expect(screen.getByText('Bağlı malzemeler (2)')).toBeTruthy();
    expect(screen.getByText('Kaydedince bağlı 2 malzemenin alternatif kartı aynı anda değişir.')).toBeTruthy();
    expect(screen.queryByText(/ana kart:/)).toBeNull();
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Sihirbaz' })).getByRole('button', { name: 'Ortak kartı kaydet' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/ortak-kartlar/kaydet')?.govde).toEqual({
      id: 5, surum: 3, ad: 'ORN Paslanmaz mil, üst kalite', tur: 'ust', kullanimYerleri: ['talep', 'satin_alma', 'uretim'], notu: null, genisOnay: false,
      kosul: { kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null },
      nitelikler: ORTAK.nitelikler,
    }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/alternatifler'));
    expect(await screen.findByRole('tab', { name: /Ortak kartlar/, selected: true })).toBeTruthy();
  });

  test('Bağla yalnız bağlı olmayan aktif hammaddeleri listeler ve seçilenleri okunan sürümleriyle gönderir', async () => {
    const istekler = sunucuKur(YONETICI, {
      'GET /malzeme-alternatifleri': () => json(200, TANIMLAR), 'GET /malzeme-alternatifleri/ortak-kartlar': () => json(200, LISTE),
      'POST /malzeme-alternatifleri/ortak-kartlar/5/bagla': () => json(200, { baglar: [] }),
    });
    yeniEkranAc(ADRES);
    await genelKurallar();
    await sekmeyiAc();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Paslanmaz mil, üst kalite malzemelere bağla' }));
    const pencere = await screen.findByRole('dialog');
    const kutu = await within(pencere).findByLabelText(/HM-MET-C45-0001/);
    expect(within(pencere).queryByLabelText(/SF-GEN-00001/)).toBeNull();
    fireEvent.click(kutu);
    fireEvent.click(within(pencere).getByRole('button', { name: '1 malzemeye bağla' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/ortak-kartlar/5/bagla')?.govde)
      .toEqual({ surum: 3, hedefler: [{ no: 1, surum: 4 }], genisOnay: false }));
  });

  test('(Test2 C2) sunucu geniş derse onay işareti açılır ve ikinci gönderim genisOnay ile gider', async () => {
    let n = 0;
    const istekler = sunucuKur(YONETICI, {
      'GET /malzeme-alternatifleri': () => json(200, TANIMLAR), 'GET /malzeme-alternatifleri/ortak-kartlar': () => json(200, LISTE),
      'POST /malzeme-alternatifleri/ortak-kartlar/5/bagla': () => {
        n += 1;
        return n === 1 ? json(400, { kod: 'DOGRULAMA', mesaj: 'ORN-HM için 60 kart uyar', alan: 'genisOnay' }) : json(200, { baglar: [] });
      },
    });
    yeniEkranAc(ADRES);
    await genelKurallar();
    await sekmeyiAc();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Paslanmaz mil, üst kalite malzemelere bağla' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(await within(pencere).findByLabelText(/HM-MET-C45-0001/));
    fireEvent.click(within(pencere).getByRole('button', { name: '1 malzemeye bağla' }));
    fireEvent.click(await within(pencere).findByLabelText('Bu kadar geniş olduğunu biliyorum'));
    fireEvent.click(within(pencere).getByRole('button', { name: '1 malzemeye bağla' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/malzeme-alternatifleri/ortak-kartlar/5/bagla').map((i) => (i.govde as { genisOnay: boolean }).genisOnay))
      .toEqual([false, true]));
  });

  test('(Test2 C1) satırdaki Kaldır onaydan sonra kartın kimliği ve okunan sürümüyle gider', async () => {
    const istekler = sunucuKur(YONETICI, {
      'GET /malzeme-alternatifleri': () => json(200, TANIMLAR), 'GET /malzeme-alternatifleri/ortak-kartlar': () => json(200, LISTE),
      'POST /malzeme-alternatifleri/ortak-kartlar/5/kaldir': () => json(200, { tamam: true }),
    });
    yeniEkranAc(ADRES);
    await genelKurallar();
    await sekmeyiAc();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Paslanmaz mil, üst kalite kaldır' }));
    const onay = await screen.findByRole('dialog', { name: 'ORN Paslanmaz mil, üst kalite kaldırılsın mı?' });
    expect(within(onay).getByText(/Bağlı 2 malzemenin alternatif kartı silinmez/)).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('/kaldir'))).toBe(false);
    fireEvent.click(within(onay).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => expect(istekler.filter((i) => i.yol.endsWith('/kaldir')).map((i) => [i.yol, i.govde]))
      .toEqual([['/malzeme-alternatifleri/ortak-kartlar/5/kaldir', { surum: 3 }]]));
  });
});

// Kart föyü: ortak karta bağlı alternatif kartı.
const ANA = {
  kimlik: 'k7', no: 7, surum: 2, kayit: { id: 'k7', tur: 'hammadde', form: 'cubuk', com: { kod: 'ORN-HM-0700', ad: 'ORN mil Ø14', birim: 'm' } },
} as unknown as KatalogKarti;
const BAGLI_SET: KartAlternatifleriCevabi['setler'][number] = {
  id: 71, ad: ORTAK.ad, tur: 'ust', sira: 0, kullanimYerleri: ['talep', 'satin_alma', 'uretim'], notu: null, genisOnay: false, kosul: { kosullar: [], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null }, onaylar: [], onaySayisi: 0,
  nitelikler: ORTAK.nitelikler, uyanSayisi: 0, uyanlar: [], surum: 4, guncelleme: '2026-12-01T11:00:00Z', ortakKart: { id: 5, ad: ORTAK.ad },
};
const KENDI_SET: KartAlternatifleriCevabi['setler'][number] = { ...BAGLI_SET, id: 72, ad: 'ORN kendi kartı', sira: 1, ortakKart: null };
const BOLUM: KartAlternatifleriCevabi = { siniri: [], esdegerler: [], setler: [BAGLI_SET, KENDI_SET], secili: [], genisEsik: 50, hesap: '2026-12-01T11:00:00Z' };
const TANIM: MalzemeYetkisi = { ...YETKISIZ, oku: true, yaz: true, tanimYaz: true };
const foyAc = (yetki: MalzemeYetkisi) => render(
  <QueryClientProvider client={yeniIstemci()}><BildirimSaglayici><MemoryRouter>
    <KartAlternatifleri kart={ANA} kartlar={[ANA]} yetki={yetki} ac={vi.fn()} />
  </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
);
const foyYollari = (ek = {}) => ({
  'GET /malzeme-alternatifleri/zarf/7': () => json(200, { kart: { no: 7, kod: 'ORN-HM-0700', ad: 'ORN mil Ø14', aile: 'metal', sinif: 'paslanmaz' }, zarf: null, kartlar: [] }),
  'GET /malzeme-alternatifleri/kart/7': () => json(200, BOLUM),
  ...ek,
});

describe('Kart föyünde ortak karta bağlı alternatif kartı (4089)', () => {
  test('bağlı kart ortak kartın adını taşır; Düzenle yerine Ayır vardır ve Ayır sürümle gider; kendi kartı düzenlenir', async () => {
    const istekler = sunucuKur(YONETICI, foyYollari({ 'POST /malzeme-alternatifleri/setler/71/ayir': () => json(200, { tamam: true }) }));
    foyAc(TANIM);
    expect(await screen.findByText(`Ortak kart: ${ORTAK.ad}`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: `${ORTAK.ad} düzenle` })).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN kendi kartı düzenle' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `${ORTAK.ad} ortak karttan ayır` }));
    const onay = await screen.findByRole('dialog');
    expect(within(onay).getByText(/ortak kartın sonraki değişiklikleri buraya geçmez/)).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: 'Ayır' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/setler/71/ayir')?.govde).toEqual({ surum: 4 }));
  });

  test('Ortak kart bağla bağlı olmayan ortak kartları listeler ve bu malzemeyi okunan sürümüyle bağlar', async () => {
    const istekler = sunucuKur(YONETICI, foyYollari({
      'GET /malzeme-alternatifleri/ortak-kartlar': () => json(200, LISTE),
      'POST /malzeme-alternatifleri/ortak-kartlar/6/bagla': () => json(200, { baglar: [] }),
    }));
    foyAc(TANIM);
    fireEvent.click(await screen.findByRole('button', { name: 'Ortak kart bağla' }));
    const pencere = await screen.findByRole('dialog');
    const secenek = await within(pencere).findByRole('button', { name: /ORN Alüminyum lama/ });
    expect(within(pencere).queryByRole('button', { name: /ORN Paslanmaz mil/ })).toBeNull();
    fireEvent.click(secenek);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bağla' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-alternatifleri/ortak-kartlar/6/bagla')?.govde)
      .toEqual({ surum: 1, hedefler: [{ no: 7, surum: 2 }], genisOnay: false }));
  });

  test('okuyan bağlı kartı görür, Ayır ve Ortak kart bağla göremez', async () => {
    sunucuKur(OKUYAN, foyYollari());
    foyAc({ ...YETKISIZ, oku: true });
    expect(await screen.findByText(`Ortak kart: ${ORTAK.ad}`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /ortak karttan ayır/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ortak kart bağla' })).toBeNull();
  });
});
