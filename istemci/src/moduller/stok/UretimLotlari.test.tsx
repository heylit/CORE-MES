import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type {
  UretimLotlariCevabi, UretimLotuBirlesmeCevabi, UretimLotuBirlestirCevabi, UretimLotuBolCevabi, UretimLotuBolmeCevabi, UretimLotuSatiri, UretimLotuSoyuCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { cihazYazicisiKaydet } from '../etiket-merkezi/disari.ts';
import { DEPOCU, OKUYUCU, json, sunucuKur } from './test-ortak.tsx';
import { UretimLotlari } from './UretimLotlari.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const LOT: UretimLotuSatiri = {
  id: 7, lotNo: 'UL-2600123', kokLotNo: null, uretimEmriId: 120, emirNo: 'UE-000120', malzemeId: 901, malzemeAd: 'ORN-FLANS-001 Deneme flans',
  kaynakLotNo: 'LT-000310', mamulRevizyonu: 'C', adet: 40, durum: 'acik', kaliteKarariBekliyor: false, kaliteLotu: null, kayitZamani: '2026-12-19T08:10:00+03:00',
  rotaRevizyonu: 'A', atlananAdimlar: [], yoldaki: null, sonAdim: null, sonAdimBelirsiz: false, devredildigi: null,
  stok: [{ malzemeId: 901, konumId: 5, konumKod: 'ORN-IST1', statuId: null, kaliteDurumu: 'serbest', miktar: '10.000' }],
};

function goster(cevap: UretimLotlariCevabi, kim = DEPOCU, ek: Parameters<typeof sunucuKur>[1] = {}) {
  sunucuKur(kim, { 'GET /stok/uretim-lotlari': () => json(200, cevap), ...ek });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><UretimLotlari /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

describe('Üretim lotları (4620 D1)', () => {
  it('4620 D5c: -K lotu Kalitede yazar (kalite kararı bekler), Böl göstermez', async () => {
    goster({ akisAcik: true, lotlar: [LOT, { ...LOT, id: 9, lotNo: 'UL-2600123-K1', kokLotNo: 'UL-2600123', adet: 3, kaliteKarariBekliyor: true, kaliteLotu: 'kalitede' }], sinirda: false });
    const tablo = within(await screen.findByRole('table', { name: 'Üretim lotları' }));
    const k = (await tablo.findByText('UL-2600123-K1')).closest('tr')!;
    expect(within(k).getByText('Kalitede')).toBeTruthy();
    expect(within(k).queryByRole('button', { name: /lotunu böl/ })).toBeNull();
    const ana = tablo.getByText('UL-2600123').closest('tr')!;
    expect(within(ana).getByRole('button', { name: 'UL-2600123 lotunu böl' })).toBeTruthy();
  });
  it('4620 D5d: kararla kapanan -K Kapandı, -H Hurda (Böl yok), -W Rework (Böl var)', async () => {
    const ek = (id: number, lotNo: string, kaliteLotu: 'kapandi' | 'hurda' | 'rework') => ({ ...LOT, id, lotNo, kokLotNo: 'UL-2600123', adet: 2, kaliteLotu });
    goster({ akisAcik: true, lotlar: [ek(11, 'UL-2600123-K1', 'kapandi'), ek(12, 'UL-2600123-H1', 'hurda'), ek(13, 'UL-2600123-W1', 'rework')], sinirda: false });
    const tablo = within(await screen.findByRole('table', { name: 'Üretim lotları' }));
    for (const [no, rozet, bol] of [['UL-2600123-K1', 'Kapandı', false], ['UL-2600123-H1', 'Hurda', false], ['UL-2600123-W1', 'Rework', true]] as const) {
      const satir = (await tablo.findByText(no)).closest('tr')!;
      expect(within(satir).getByText(rozet)).toBeTruthy();
      expect(within(satir).queryByRole('button', { name: `${no} lotunu böl` }) !== null).toBe(bol);
    }
  });
  it('lotun künyesini satırda gösterir; akış açıkken kapalı uyarısı yok', async () => {
    goster({ akisAcik: true, lotlar: [LOT, { ...LOT, id: 8, lotNo: 'UL-2600124', emirNo: null, kaynakLotNo: null, mamulRevizyonu: null, adet: null, durum: 'iptal' }], sinirda: false });
    const tablo = within(await screen.findByRole('table', { name: 'Üretim lotları' }));
    const satir = (await tablo.findByText('UL-2600123')).closest('tr')!;
    for (const m of ['UE-000120', 'LT-000310', 'A / C', '40', 'Açık']) expect(within(satir).getByText(m)).toBeTruthy();
    const bos = tablo.getByText('UL-2600124').closest('tr')!;
    expect(within(bos).getByText('İptal')).toBeTruthy();
    expect(within(bos).queryByText('0')).toBeNull();
    expect(screen.queryByText(/Üretim lotu akışı kapalı/)).toBeNull();
  });
  it('4806: elde ve yolda parçası kalmayan lot Bitti yazar, Böl göstermez; yoldaki, stoklu ve hiç stoğu olmamış lotsuz malzemenin lotu Açık kalır', async () => {
    const son = { opNo: 30, ad: 'ORN Freze' };
    goster({ akisAcik: true, lotlar: [
      { ...LOT, id: 21, lotNo: 'UL-21', stok: [], sonAdim: son },
      { ...LOT, id: 22, lotNo: 'UL-22', stok: [], kaynakLotNo: null, sonAdimBelirsiz: true },
      { ...LOT, id: 23, lotNo: 'UL-23', stok: [], sonAdim: son, yoldaki: { teslimNo: 'T-ORN-1', hedefKod: 'ORN-IST2' } },
      { ...LOT, id: 24, lotNo: 'UL-24', sonAdim: son },
      { ...LOT, id: 25, lotNo: 'UL-25', stok: [], kaynakLotNo: null },
      { ...LOT, id: 26, lotNo: 'UL-26', stok: [] },
    ], sinirda: false });
    const tablo = within(await screen.findByRole('table', { name: 'Üretim lotları' }));
    for (const [no, rozet, bol] of [['UL-21', 'Bitti', false], ['UL-22', 'Bitti', false], ['UL-23', 'Açık', true], ['UL-24', 'Açık', true], ['UL-25', 'Açık', true], ['UL-26', 'Bitti', false]] as const) {
      const satir = within((await tablo.findByText(no)).closest('tr')!);
      expect(satir.queryByText(rozet), `${no} ${rozet}`).toBeTruthy();
      expect(satir.queryByRole('button', { name: `${no} lotunu böl` }) !== null, `${no} Böl`).toBe(bol);
    }
  });
  it('akış kapalıyken söyler; lot yokken boş iletisi', async () => {
    goster({ akisAcik: false, lotlar: [], sinirda: false });
    expect((await screen.findByText(/Üretim lotu akışı kapalı/)).textContent).toContain('Sistem Ayarları > Stok ve malzeme > Üretim lotu akışı');
    expect(await screen.findByText('Henüz üretim lotu yok')).toBeTruthy();
  });
});

// Fikstür sunucu cevabının biçimindedir (uretimLotuBolmeCevabi / uretimLotuBolCevabi; VT testi "D5: elle bol" aynı alanları ölçer).
const BOLME: UretimLotuBolmeCevabi = { lotNo: 'UL-2600123', sonrakiNo: 'UL-2600123-B', engel: null, malzemeler: [{ malzemeId: 901, malzemeAd: 'ORN-FLANS-001 Deneme flans', miktar: '10.000', konumKod: 'ORN-HZR', engel: null }] };
const BOLUNDU: UretimLotuBolCevabi = { yeni: { id: 9, lotNo: 'UL-2600123-B', partiId: 44, miktar: '3.000' }, ustKalan: '7.000' };

// Kart düğmesi Etiket Merkezi'ni açar; sayfa izni olmayana gösterilmez.
const MERKEZLI: typeof DEPOCU = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'sayfa.etiket-merkezi'] };

describe('Üretim lotları: elle bölme (4620 D5b)', () => {
  it('depocu Böl ile miktarı yazar; yeni numara ve kalan önizlenir; kayıttan sonra iki kart', async () => {
    const giden: unknown[] = [];
    goster({ akisAcik: true, lotlar: [LOT], sinirda: false }, MERKEZLI, {
      'GET /stok/uretim-lotlari/7/bolme': () => json(200, BOLME),
      'POST /stok/uretim-lotlari/7/bol': (g) => { giden.push(g); return json(200, BOLUNDU); },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'UL-2600123 lotunu böl' }));
    const alan = await screen.findByLabelText('Ayrılacak miktar');
    expect((screen.getByRole('button', { name: 'Böl' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(alan, { target: { value: '10' } });
    expect(await screen.findByText('Lotun tamamından (10) az ve sıfırdan büyük olur.')).toBeTruthy();
    fireEvent.change(alan, { target: { value: '3' } });
    expect(await screen.findByText('UL-2600123-B olur (3, yeni kart); UL-2600123 yerinde 7 kalır.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Böl' }));
    expect(await screen.findByText('UL-2600123-B doğdu (3); UL-2600123 yerinde 7 kaldı.')).toBeTruthy();
    expect(giden).toEqual([{ miktar: '3' }]);
    expect(screen.getByRole('button', { name: 'UL-2600123-B kartı' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'UL-2600123 kartı' })).toBeTruthy();
  });
  // 4694: bölmenin iki kartı teslim etiketiyle aynı yoldan çıkar.
  const BAS = 'POST /etiket-merkezi/sablonlar/teslim-100x100/bas';
  const BASAN: typeof DEPOCU = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'etiket-merkezi.bas'] };
  const bol = async (kim: typeof DEPOCU, basim: () => Response = () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null })) => {
    const baskilar: unknown[] = [];
    goster({ akisAcik: true, lotlar: [LOT], sinirda: false }, kim, {
      'GET /stok/uretim-lotlari/7/bolme': () => json(200, BOLME), 'POST /stok/uretim-lotlari/7/bol': () => json(200, BOLUNDU),
      [BAS]: (g) => { baskilar.push(g); return basim(); },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'UL-2600123 lotunu böl' }));
    fireEvent.change(await screen.findByLabelText('Ayrılacak miktar'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Böl' }));
    await screen.findByText('UL-2600123-B doğdu (3); UL-2600123 yerinde 7 kaldı.');
    return baskilar;
  };
  const yazicisiVar = () => cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'Depo yazıcısı', sablonAnahtar: 'teslim-100x100', sablonAd: 'Malzeme kartı 100x100' });
  it('bölününce yeni lotun ve kalan lotun kartı bu cihazın yazıcısına bir kez gider', async () => {
    yazicisiVar();
    const baskilar = await bol(BASAN);
    expect(await screen.findByText('İki kart basıldı: Depo yazıcısı.')).toBeTruthy();
    expect(baskilar).toEqual([{ yaziciId: 3, adet: 1, kayit: { tur: 'malzeme-karti', idler: [9, 7] } }]);
  });
  it('yazıcı hata verirse, seçili değilse ya da basma izni yoksa kartlar Basılacaklar’da; lot yine bölünür', async () => {
    yazicisiVar();
    await bol(BASAN, () => json(200, { baskiId: 1, sonuc: 'hata', ileti: 'Kâğıt yok.' }));
    expect(await screen.findByText("İki kart basılamadı; Basılacaklar'da bekliyor.")).toBeTruthy();
    cleanup(); localStorage.clear();
    expect(await bol(BASAN)).toEqual([]);
    expect(await screen.findByText("İki kart Basılacaklar'da (bu cihazda yazıcı seçili değil).")).toBeTruthy();
    cleanup(); yazicisiVar();
    expect(await bol(DEPOCU)).toEqual([]);
    expect(await screen.findByText("İki kart Basılacaklar'da (basma izni yok).")).toBeTruthy();
  });
  it('bölünemeyen lotta neden yazılır, Böl kapalı; depo işlemi olmayana Böl yok', async () => {
    goster({ akisAcik: true, lotlar: [LOT], sinirda: false }, DEPOCU, {
      'GET /stok/uretim-lotlari/7/bolme': () => json(200, { ...BOLME, engel: 'Lot yolda (TS-000004); önce alınsın ya da geri çekilsin.' }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'UL-2600123 lotunu böl' }));
    expect(await screen.findByText('Lot yolda (TS-000004); önce alınsın ya da geri çekilsin.')).toBeTruthy();
    expect(screen.queryByLabelText('Ayrılacak miktar')).toBeNull();
    expect((screen.getByRole('button', { name: 'Böl' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    goster({ akisAcik: true, lotlar: [LOT], sinirda: false }, OKUYUCU);
    expect(await screen.findByText('UL-2600123')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'UL-2600123 lotunu böl' })).toBeNull();
  });
});

// Fikstür sunucu cevabının biçimindedir (uretimLotuBirlesmeCevabi / uretimLotuBirlestirCevabi / uretimLotuSoyuCevabi; VT testi "D6: aynı emir ..." aynı alanları ölçer).
const LOT_A: UretimLotuSatiri = { ...LOT, id: 8, lotNo: 'UL-2600123-A', kokLotNo: 'UL-2600123', adet: 3 };
const BIRLESME: UretimLotuBirlesmeCevabi = {
  lotlar: [{ id: 7, lotNo: 'UL-2600123', adet: 7, miktar: '7.000', konumKod: 'ORN-IST1' }, { id: 8, lotNo: 'UL-2600123-A', adet: 3, miktar: '3.000', konumKod: 'ORN-IST1' }],
  sonrakiNo: 'UL-2600123-B', miktar: '10.000', adet: 10, engel: null, birim: 'kg',
};
const BIRLESTI: UretimLotuBirlestirCevabi = { yeni: { id: 9, lotNo: 'UL-2600123-B', adet: 10 }, birlesenler: ['UL-2600123', 'UL-2600123-A'] };
const SOY: UretimLotuSoyuCevabi = {
  lotNo: 'UL-2600123', birlestigi: { id: 9, lotNo: 'UL-2600123-B' },
  satirlar: [
    { yon: 'alt', lotId: 8, lotNo: 'UL-2600123-A', tur: 'bolme', miktar: '3.000', kisiAd: 'Deneme depo', zaman: '2026-12-20T09:00:00+03:00' },
    { yon: 'alt', lotId: 9, lotNo: 'UL-2600123-B', tur: 'birlesme', miktar: '7.000', kisiAd: 'Deneme depo', zaman: '2026-12-20T09:05:00+03:00' },
  ],
};

describe('Üretim lotları: elle birleştirme ve soy (4620 D6)', () => {
  it('birleşen lotun adedi bilinmiyorsa ileti miktarı yazar', async () => {
    goster({ akisAcik: true, lotlar: [LOT, LOT_A], sinirda: false }, MERKEZLI, {
      'GET /stok/uretim-lotlari/birlestirme': () => json(200, { ...BIRLESME, adet: null }),
      'POST /stok/uretim-lotlari/birlestir': () => json(200, { ...BIRLESTI, yeni: { ...BIRLESTI.yeni, adet: null } }),
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Seç: UL-2600123' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seç: UL-2600123-A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri birleştir' }));
    await screen.findByText(/^UL-2600123-B olur: 10 kg/);
    fireEvent.click(screen.getByRole('button', { name: 'Birleştir' }));
    expect(await screen.findByText(/^UL-2600123-B doğdu \(10 kg\); /)).toBeTruthy();
  });

  it('depocu lotları seçip birleştirir; pencere yeni numarayı ve toplamı önizler; kayıttan sonra yeni kart', async () => {
    const giden: unknown[] = [];
    goster({ akisAcik: true, lotlar: [LOT, LOT_A], sinirda: false }, MERKEZLI, {
      'GET /stok/uretim-lotlari/birlestirme': () => json(200, BIRLESME),
      'POST /stok/uretim-lotlari/birlestir': (g) => { giden.push(g); return json(200, BIRLESTI); },
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Seç: UL-2600123' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seç: UL-2600123-A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri birleştir' }));
    expect(await screen.findByText('UL-2600123-B olur: 10 kg · 10 adet, yeni kart. Seçilen kartlar "birleşti" olur.')).toBeTruthy();
    const lotlar = within(screen.getByRole('table', { name: 'Birleşecek lotlar' }));
    expect(lotlar.getByText('UL-2600123-A')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Birleştir' }));
    expect(await screen.findByText('UL-2600123-B doğdu (10 adet); UL-2600123, UL-2600123-A birleşti. Eski kartların yerine yeni kartı takın.')).toBeTruthy();
    expect(screen.getByText("Kart Basılacaklar'da (basma izni yok).")).toBeTruthy();
    expect(giden).toEqual([{ lotIdler: [7, 8] }]);
    expect(screen.getByRole('button', { name: 'UL-2600123-B kartı' })).toBeTruthy();
    // 4620 D7e (Arayüz D6 notu 2): başarıda seçim temizlenir; birleşen satırlar seçili kalmaz.
    expect(screen.queryByRole('toolbar', { name: 'Üretim lotları: toplu işlem' })).toBeNull();
    expect((screen.getByRole('checkbox', { name: 'Seç: UL-2600123' }) as HTMLInputElement).checked).toBe(false);
  });
  it('4706: birleşen lotun kartı bu cihazın yazıcısına bir kez gider, sonuç pencerede yazar', async () => {
    cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'Depo yazıcısı', sablonAnahtar: 'teslim-100x100', sablonAd: 'Malzeme kartı 100x100' });
    const baskilar: unknown[] = [];
    goster({ akisAcik: true, lotlar: [LOT, LOT_A], sinirda: false }, { ...DEPOCU, islemler: [...DEPOCU.islemler, 'etiket-merkezi.bas'] }, {
      'GET /stok/uretim-lotlari/birlestirme': () => json(200, BIRLESME), 'POST /stok/uretim-lotlari/birlestir': () => json(200, BIRLESTI),
      'POST /etiket-merkezi/sablonlar/teslim-100x100/bas': (g) => { baskilar.push(g); return json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }); },
    });
    for (const no of ['UL-2600123', 'UL-2600123-A']) fireEvent.click(await screen.findByRole('checkbox', { name: `Seç: ${no}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri birleştir' }));
    await screen.findByText(/yeni kart\. Seçilen/);
    fireEvent.click(screen.getByRole('button', { name: 'Birleştir' }));
    expect(await screen.findByText('Kart basıldı: Depo yazıcısı.')).toBeTruthy();
    expect(baskilar).toEqual([{ yaziciId: 3, adet: 1, kayit: { tur: 'malzeme-karti', idler: [9] } }]);
  });
  it('koşul tutmazsa neden yazılır, Birleştir kapalı; depo işlemi olmayana seçim yok; birleşen lot Birleşti yazar', async () => {
    goster({ akisAcik: true, lotlar: [LOT, { ...LOT_A, durum: 'birlesti' }], sinirda: false }, DEPOCU, {
      'GET /stok/uretim-lotlari/birlestirme': () => json(200, { ...BIRLESME, sonrakiNo: null, engel: 'UL-2600123-A: yer, son operasyon (statü) ya da kalite durumu farklı.' }),
    });
    const tablo = within(await screen.findByRole('table', { name: 'Üretim lotları' }));
    expect(within(tablo.getByText('UL-2600123-A').closest('tr')!).getByText('Birleşti')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tümünü seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri birleştir' }));
    expect(await screen.findByText('UL-2600123-A: yer, son operasyon (statü) ya da kalite durumu farklı.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Birleştir' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    goster({ akisAcik: true, lotlar: [LOT], sinirda: false }, OKUYUCU);
    expect(await screen.findByText('UL-2600123')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Seç: UL-2600123' })).toBeNull();
  });
  it('satır açılınca lotun soyu: doğan lotlar, işlem, miktar, kişi; birleştiyse birleştiği lot', async () => {
    goster({ akisAcik: true, lotlar: [{ ...LOT, durum: 'birlesti' }], sinirda: false }, OKUYUCU, { 'GET /stok/uretim-lotlari/7/soy': () => json(200, SOY) });
    fireEvent.click(await screen.findByRole('button', { name: 'Aç: UL-2600123' }));
    const soy = within(await screen.findByRole('table', { name: 'UL-2600123 soyu' }));
    const b = soy.getByText('UL-2600123-B').closest('tr')!;
    for (const m of ['Doğan lot', 'Birleşme', '7', 'Deneme depo']) expect(within(b).getByText(m)).toBeTruthy();
    expect(screen.getByText('UL-2600123, UL-2600123-B lotuna birleşti; kartı okutulunca o lot açılır.')).toBeTruthy();
  });
  it('başka emre devredilen lotun soyu "devredildi" der (4771)', async () => {
    const devir: UretimLotuSoyuCevabi = { lotNo: 'UL-2600123', birlestigi: { id: 9, lotNo: 'UL-2600124' },
      satirlar: [{ yon: 'alt', lotId: 9, lotNo: 'UL-2600124', tur: 'devir', miktar: '7.000', kisiAd: 'Deneme depo', zaman: '2026-12-20T09:05:00+03:00' }] };
    goster({ akisAcik: true, lotlar: [{ ...LOT, durum: 'birlesti', devredildigi: 'UL-2600124' }], sinirda: false }, OKUYUCU, { 'GET /stok/uretim-lotlari/7/soy': () => json(200, devir) });
    fireEvent.click(await screen.findByRole('button', { name: 'Aç: UL-2600123' }));
    expect(await screen.findByText('UL-2600123, UL-2600124 lotuna devredildi; kartı okutulunca o lot açılır.')).toBeTruthy();
    expect(screen.queryByText(/lotuna birleşti/)).toBeNull();
  });
});

describe('Üretim lotları: şimdiki hâl sütunları (4620 D7e)', () => {
  it('lotun durumu, operasyonu, kalitesi, yeri ve adedi künyeden önce; rev tek sütun', async () => {
    goster({ akisAcik: true, lotlar: [LOT], sinirda: false });
    const tablo = within(await screen.findByRole('table', { name: 'Üretim lotları' }));
    const basliklar = tablo.getAllByRole('columnheader').map((b) => b.textContent?.trim()).filter((b) => b);
    expect(basliklar).toEqual(['Ayrıntı', 'Üretim lotu', 'Durum', 'Operasyon', 'Kalite', 'Yer', 'Adet', 'Rev (rota / MM)', 'Malzeme', 'Üretim emri', 'Malzeme lotu', 'İşlem']);
  });
  it('sayılmamış stoklu lot Serbest; son adım, yol, kalite kararı, iki yer ve atlanan adım satırda; stoksuz lotta sıfır uydurulmaz', async () => {
    const st = (konumKod: string, kaliteDurumu: 'serbest' | 'karar_bekliyor' | 'red') => ({ malzemeId: 901, konumId: 5, konumKod, statuId: 3, kaliteDurumu, miktar: '2.000' });
    goster({ akisAcik: true, sinirda: false, lotlar: [
      LOT,
      { ...LOT, id: 21, lotNo: 'UL-2600124', sonAdim: { opNo: 20, ad: 'Tornalama' }, atlananAdimlar: [30], stok: [st('ORN-IST2', 'serbest'), st('ORN-IST3', 'red')] },
      { ...LOT, id: 22, lotNo: 'UL-2600125', yoldaki: { teslimNo: 'TS-000004', hedefKod: 'ORN-IST2' } },
      { ...LOT, id: 23, lotNo: 'UL-2600126-K1', kaliteLotu: 'kalitede', kaliteKarariBekliyor: true, stok: [st('ORN-KAL', 'karar_bekliyor')] },
      { ...LOT, id: 24, lotNo: 'UL-2600127', durum: 'birlesti', rotaRevizyonu: null, mamulRevizyonu: null, stok: [] },
      { ...LOT, id: 25, lotNo: 'UL-2600128-D', sonAdimBelirsiz: true },
      { ...LOT, id: 26, lotNo: 'UL-2600129', durum: 'birlesti', stok: [], devredildigi: 'UL-2600129-A' },
    ] });
    const tablo = within(await screen.findByRole('table', { name: 'Üretim lotları' }));
    const satir = (no: string) => within(tablo.getByText(no).closest('tr')!);
    // Sayımsız stoklu lot: operasyon "İşlem görmedi", kalite "Serbest" (iki anlam ayrı yazılır).
    expect(satir('UL-2600123').getByText('İşlem görmedi')).toBeTruthy();
    expect(satir('UL-2600123').getAllByText('Serbest')).toHaveLength(1);
    expect(satir('UL-2600128-D').getByText('Adımlar farklı')).toBeTruthy();
    expect(satir('UL-2600123').getByText('ORN-IST1')).toBeTruthy();
    expect(satir('UL-2600124').getByText('OP20 Tornalama')).toBeTruthy();
    expect(satir('UL-2600124').getByText('Red')).toBeTruthy();
    expect(satir('UL-2600124').getByTitle('ORN-IST2, ORN-IST3').textContent).toBe('ORN-IST2 +1');
    expect(satir('UL-2600124').getByText('OP30')).toBeTruthy();
    expect(satir('UL-2600125').getByText('Yolda › ORN-IST2')).toBeTruthy();
    expect(satir('UL-2600126-K1').getByText('Karar bekliyor')).toBeTruthy();
    const bos = satir('UL-2600127');
    expect(bos.queryByText('Serbest')).toBeNull();
    expect(bos.queryByText('İşlem görmedi')).toBeNull();
    // 4771: birleşen lot "Birleşti", başka emre devredilen lot devraldığı lotla "Devredildi (...)".
    expect(bos.getByText('Birleşti')).toBeTruthy();
    expect(satir('UL-2600129').getByText('Devredildi (UL-2600129-A)')).toBeTruthy();
    expect(satir('UL-2600129').queryByText('Birleşti')).toBeNull();
    expect(bos.queryByText('0')).toBeNull();
    expect(bos.getAllByText('—').length).toBeGreaterThanOrEqual(4);
  });
  it('birleştirme penceresinde adet bilinmiyorsa söylenir; birimsiz malzemede birim yazılmaz', async () => {
    goster({ akisAcik: true, lotlar: [LOT, LOT_A], sinirda: false }, DEPOCU, {
      'GET /stok/uretim-lotlari/birlestirme': () => json(200, { ...BIRLESME, adet: null, birim: null, miktar: '1.500' }),
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Seç: UL-2600123' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seç: UL-2600123-A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri birleştir' }));
    expect(await screen.findByText('UL-2600123-B olur: 1,5 · adet bilinmiyor, yeni kart. Seçilen kartlar "birleşti" olur.')).toBeTruthy();
  });
});
