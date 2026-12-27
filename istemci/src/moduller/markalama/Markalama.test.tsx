import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { HurdaNedenleriCevabi } from '#paylasilan/sozlesme/durus-nedenleri.ts';
import type { IstasyonSecimiCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type {
  BirimAyrintisi, BirimHurdaCevabi, BirimlerCevabi, EmirAraCevabi, EmirOzetiCevabi, EmirSecimi, IsTanimiCevabi, MarkalamaBirimi, MarkalamaTanimi, OnizlemeCevabi,
  HurdaKontrolCevabi, HurdaSecenekleriCevabi, MarkalamaModelleriCevabi, OperasyonlarCevabi, TanimlarCevabi, IstasyonOperasyonlariCevabi, MarkalananMalzemelerCevabi
} from '#paylasilan/sozlesme/markalama.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { MalzemeAraCevabi } from '#paylasilan/sozlesme/rota.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '../../ortak/veri/api.ts';
import { emirsizSoruyuDene } from '../../ortak/yururluk/test-ortak.ts';
import { Istasyon } from './Istasyon.tsx';
import { Izleme } from './Izleme.tsx';
import { Tanimlar } from './Tanimlar.tsx';

// Model okuyucu Web Worker ve WASM ister; ekran testinde sahne kurulmaz.
vi.mock('../belge-merkezi/disari.ts', () => ({ modelOku: vi.fn(() => new Promise(() => {})), birak: vi.fn() }));

const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['sayfa.markalama', 'markalama.tanim-yaz', 'markalama.seri-ver', 'markalama.durum-yaz'] };
const IZLEYICI: Kullanici = { id: 2, ad: 'Deneme İzleyici', islemler: ['sayfa.markalama'] };

const TANIM: MarkalamaTanimi = {
  id: 7, malzemeId: 11, malzemeKodu: 'ORN-A', opNo: 40, uretimEmriId: null, emirNo: null, cizimRevizyonKodu: null, seriSablonu: '{PARCA}-{SEQ:5}', sayacKapsami: 'malzeme', baslangicSirasi: 1, dogrulama: true, aktif: true,
  model: null, surum: 3, degismeZamani: '2026-10-27T08:00:00Z',
  iz: { acan: { ad: 'Örnek Açan', zaman: '2026-10-20T08:00:00Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-10-27T08:00:00Z' } },
  alanlar: [{
    sira: 1, ad: 'Seri no', icerik: 'seri', sabitMetin: null, kodTuru: 'datamatrix', yontem: 'lazer', yaziYuksekligiMm: 2, yaziDerinligiMm: null, yaziTipi: null, program: null, yuzey: 'Flanş yüzü', yer: null,
  }],
};

const birim = (b: Partial<MarkalamaBirimi> = {}): MarkalamaBirimi => ({
  id: 31, seriNo: 'ORN-A-00005', tanimId: 7, malzemeId: 11, uretimEmriId: 5, istasyonId: null, durum: 'saglam', dogrulamaZamani: null, surum: 1,
  zaman: '2026-10-27T09:00:00Z', ...b,
});

const EMIR: EmirSecimi = { id: 5, emirNo: 'UE-DNM-1', malzemeId: 11, malzemeKodu: 'ORN-A', adet: 10, durum: 'acik', cizimRevizyonKodu: 'B' };

// 4072: markalama istasyonuna giden operasyonlar; OP40'ın tanımı var, OP30'un yok.
const ISTASYON_OPERASYONLARI: IstasyonOperasyonlariCevabi = {
  operasyonlar: [
    { malzemeId: 11, malzemeKodu: 'ORN-A', opNo: 30, ad: 'Deneme damga', istasyonKodu: 'DNM-1', tanimSayisi: 0, tanimId: null },
    { malzemeId: 11, malzemeKodu: 'ORN-A', opNo: 40, ad: 'Deneme lazer', istasyonKodu: 'DNM-1', tanimSayisi: 1, tanimId: 7 },
  ],
};

const OPERASYONLAR: OperasyonlarCevabi = {
  operasyonlar: [
    { opNo: 30, ad: 'Deneme tornalama', istasyonKodu: 'DNM-3', markalama: false },
    { opNo: 40, ad: 'Deneme lazer', istasyonKodu: 'DNM-1', markalama: true },
  ],
};

interface SunucuSecenekleri {
  // Ret, sıradaki numara başka istasyona gittiği için olabilir: retten sonraki öngörü yenilenir.
  retSonrasiNumara?: string;
  markalaRetleri?: HataGovdesi[]; isTanimi?: IsTanimiCevabi; operasyonlar?: OperasyonlarCevabi;
  hurda?: Partial<HurdaSecenekleriCevabi>; kontrol?: Partial<HurdaKontrolCevabi>; hurdaRetleri?: HataGovdesi[]; aktarilan?: number; markalananToplam?: number }

const HURDA_SECENEKLERI: HurdaSecenekleriCevabi = {
  operasyonlar: [
    { isEmriId: 71, opNo: 40, ad: 'Deneme lazer', saglam: 5, hurda: 1, kilit: null, bagsizHurda: 0, onSecim: null, operatorId: 3 },
    { isEmriId: 72, opNo: 50, ad: 'Deneme taşlama', saglam: 4, hurda: 2, kilit: null, bagsizHurda: 2, onSecim: null, operatorId: null },
    { isEmriId: 73, opNo: 60, ad: 'Deneme kaplama', saglam: 0, hurda: 0, kilit: 'Fason operasyon.', bagsizHurda: 0, onSecim: null, operatorId: null },
  ],
  secili: 71, otekiler: [], yalnizSeri: null, sevkEdilen: null, kisiler: [{ id: 3, ad: 'Deneme Operatör' }, { id: 4, ad: 'Deneme Usta' }],
};
const HURDA_KONTROLU: HurdaKontrolCevabi = {
  ret: null, yalnizSeri: null, gorulen: { saglam: 5, hurda: 1 }, lotlar: ['ORN-L-1'], engeller: [], uyarilar: [], yenidenAcilir: false, stok: [{ malzeme: 'ORN-MLZ-11', birim: 'adet', fark: '-1' }],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Cagri { yol: string; yontem: string; govde: unknown; kimlik: string | null }

const ISTASYONLAR: IstasyonSecimiCevabi = {
  gruplar: [{
    isMerkeziId: 1, isMerkeziKod: 'DNM', isMerkeziAd: 'Deneme Merkezi',
    istasyonlar: [
      { id: 21, kod: 'DNM-1', ad: 'Lazer 1', isMerkeziId: 1, tip: 'markalama', aktif: true },
      { id: 22, kod: 'DNM-2', ad: 'Eski Lazer', isMerkeziId: 1, tip: 'markalama', aktif: false },
      { id: 23, kod: 'DNM-3', ad: 'Torna 1', isMerkeziId: 1, tip: 'talasli', aktif: true },
    ],
  }],
};

// 4527: markalanan malzemeler; biri teslim edilmiş (müşteri adı sunucudan null gelir: sevkiyat.oku yok), biri bölünmüş, biri sevksiz ve kesintili.
const MARKALANANLAR: MarkalananMalzemelerCevabi = {
  satirlar: [
    {
      uretimEmriId: 5, emirNo: 'UE-DNM-1', tanimId: 7, malzemeId: 11, malzemeKod: 'ORN-MLZ-11', malzemeAd: 'Deneme parça', ilkSeri: 'ORN-A-00001', sonSeri: 'ORN-A-00005',
      revizyon: 'C', uretimLotlari: ['ORN-UL-1'], sonrakiSeri: 'ORN-A-00006', yapanlar: ['Deneme Operatör'], aciklamalar: ['Deneme açıklama'],
      kesintili: false, sayilar: { saglam: 4, red: 0, rework: 0, hurda: 1 }, ilkZaman: '2026-10-27T09:00:00Z', sonZaman: '2026-10-27T09:20:00Z',
      lotlar: [{ lotNo: 'LT-DNM-1', malzemeKod: 'ORN-HAM-1', tedarikciPartiNo: null, dokumNo: 'ORN-D-1', miktar: '5' }],
      sevkler: [{ isId: 41, kalemId: 141, tarih: '2026-10-28', durum: 'tamamlandi', adet: '4', firmaAdi: null }],
    },
    {
      uretimEmriId: 6, emirNo: 'UE-DNM-2', tanimId: 7, malzemeId: 11, malzemeKod: 'ORN-MLZ-11', malzemeAd: 'Deneme parça', ilkSeri: 'ORN-A-00006', sonSeri: 'ORN-A-00009',
      revizyon: null, uretimLotlari: [], sonrakiSeri: null, yapanlar: [], aciklamalar: [],
      kesintili: false, sayilar: { saglam: 4, red: 0, rework: 0, hurda: 0 }, ilkZaman: '2026-10-28T09:00:00Z', sonZaman: '2026-10-28T09:20:00Z',
      lotlar: [], sevkler: [
        { isId: 44, kalemId: 144, tarih: '2026-10-29', durum: 'yolda', adet: '3', firmaAdi: 'ORN Alıcı' },
        { isId: null, kalemId: 145, tarih: '2026-10-30', durum: 'tamamlandi', adet: '1', firmaAdi: 'ORN Alıcı' },
      ],
    },
    {
      uretimEmriId: 8, emirNo: 'UE-DNM-3', tanimId: 7, malzemeId: 11, malzemeKod: 'ORN-MLZ-11', malzemeAd: 'Deneme parça', ilkSeri: 'ORN-A-00010', sonSeri: 'ORN-A-00014',
      revizyon: null, uretimLotlari: [], sonrakiSeri: null, yapanlar: [], aciklamalar: [],
      kesintili: true, sayilar: { saglam: 3, red: 0, rework: 0, hurda: 0 }, ilkZaman: '2026-10-29T09:00:00Z', sonZaman: '2026-10-29T09:20:00Z',
      lotlar: [], sevkler: [],
    },
  ],
  toplam: 3, sayfa: 1, sayfaBoyu: 50,
};

function sunucuKur(
  kullanici: Kullanici, birimDurumu: MarkalamaBirimi['durum'] = 'saglam', istasyonlar: IstasyonSecimiCevabi = ISTASYONLAR,
  modeller: MarkalamaModelleriCevabi = { modeller: [], taslakGorur: true }, secenek: SunucuSecenekleri = {},
) {
  const cagrilar: Cagri[] = [];
  let retlendi = false;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = istek?.method ?? 'GET';
    const basliklar = new Headers(istek?.headers);
    cagrilar.push({ yol, yontem, govde: typeof istek?.body === 'string' ? JSON.parse(istek.body) : undefined, kimlik: basliklar.get(ISTEK_KIMLIGI_BASLIGI) });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/istasyonlar/secim') return json(200, istasyonlar);
    if (yol === '/markalama/istasyon-operasyonlari') return json(200, ISTASYON_OPERASYONLARI);
    if (yol === '/markalama/tanimlar') return json(200, { tanimlar: [TANIM, { ...TANIM, id: 8, opNo: 50, seriSablonu: '{PARCA}-{SEQ:6}', aktif: false, model: { belgeId: 5, revizyon: 'A' } }] } satisfies TanimlarCevabi);
    if (yol === '/markalama/tanimlar/7/aktiflik') return json(200, { ...TANIM, aktif: false, surum: 4 });
    if (yol.startsWith('/markalama/tanimlar/7/onizleme')) return json(200, { numaralar: retlendi && secenek.retSonrasiNumara !== undefined ? [secenek.retSonrasiNumara] : ['ORN-A-00005', 'ORN-A-00006'] } satisfies OnizlemeCevabi);
    if (yol.startsWith('/markalama/emir-ara?')) return json(200, { emirler: [EMIR] } satisfies EmirAraCevabi);
    if (yol.startsWith('/rota/malzeme-ara?')) {
      return json(200, { satirlar: [{ id: 11, stokKodu: 'ORN-MLZ-11', ad: 'Deneme parça', tur: 'mamul', stokBirimi: 'adet', onayDurumu: 'onayli' }], toplam: 1, sayfaBoyu: 20 } satisfies MalzemeAraCevabi);
    }
    if (yol === '/markalama/malzemeler/11/operasyonlar') return json(200, secenek.operasyonlar ?? OPERASYONLAR);
    if (yol === '/markalama/emirler/5/operasyonlar') return json(200, secenek.operasyonlar ?? OPERASYONLAR);
    if (yol === '/markalama/emirler/5/tanim?opNo=40') return json(200, secenek.isTanimi ?? ({ durum: 'bulundu', tanim: TANIM, emir: EMIR } satisfies IsTanimiCevabi));
    if (yol === '/markalama/tanimlar/ekle') return json(200, { ...TANIM, id: 9, uretimEmriId: 5, emirNo: 'UE-DNM-1', cizimRevizyonKodu: 'B', surum: 1 });
    if (yol === '/markalama/tanimlar/7/kaydet') return json(200, { ...TANIM, surum: 4 });
    if (yol === '/markalama/emirler/5/ozet?tanimId=7') {
      return json(200, { uretimEmriId: 5, sayilar: { saglam: 4, red: 0, rework: 0, hurda: 1 }, dogrulanan: 3, sinir: { emirAdedi: 10, giren: null, ilkAdim: false, onayBekleyen: 0, verilen: 12, iyi: 11, kalan: -2 } } satisfies EmirOzetiCevabi);
    }
    if (secenek.aktarilan !== undefined && yol.includes('sayfaBoyu=200')) {
      const sayfa = Number(new URLSearchParams(yol.split('?')[1]).get('sayfa'));
      const n = Math.min(200, secenek.aktarilan - (sayfa - 1) * 200);
      return json(200, { satirlar: Array.from({ length: n }, () => MARKALANANLAR.satirlar[(sayfa + 1) % 3]!), toplam: secenek.aktarilan, sayfa, sayfaBoyu: 200, toplamSinirli: true } satisfies MarkalananMalzemelerCevabi);
    }
    if (yol.startsWith('/markalama/markalanan-malzemeler?')) return json(200, { ...MARKALANANLAR, toplam: secenek.markalananToplam ?? MARKALANANLAR.toplam });
    if (yol.startsWith('/markalama/birimler?') || yol === '/markalama/birimler') return json(200, { birimler: [{ ...birim({ durum: birimDurumu }), revizyon: 'C', uretimLotlari: ['ORN-UL-1'], markalayan: 'Deneme Operatör', aciklama: null }] } satisfies BirimlerCevabi);
    if (yol === '/markalama/birimler/markala') { const r = secenek.markalaRetleri?.shift(); retlendi ||= r !== undefined; return r ? json(409, r) : json(200, { ...birim(), uyari: null, verilen: 13 }); }
    if (yol === '/markalama/birimler/31') {
      return json(200, {
        ...birim({ durum: birimDurumu }), emirNo: 'UE-DNM-1', hurda: birimDurumu === 'hurda' ? { opNo: 40, ayniSeriNo: null, yazilmamaNedeni: null } : null,
        olaylar: [
          { id: 1, olay: 'markalandi', hurdaNedeniId: null, hurdaNedeni: null, aciklama: null, kisiId: 1, kisiAd: 'Deneme Operatör', zaman: '2026-10-27T09:00:00Z' },
          { id: 2, olay: 'red', hurdaNedeniId: null, hurdaNedeni: null, aciklama: 'Deneme açıklama', kisiId: 2, kisiAd: 'Deneme Kalite', zaman: '2026-10-27T09:10:00Z' },
          ...(birimDurumu === 'hurda'
            ? [{ id: 3, olay: 'hurda' as const, hurdaNedeniId: 9, hurdaNedeni: 'H-01 · Deneme hurda', aciklama: null, kisiId: 2, kisiAd: 'Deneme Kalite', zaman: '2026-10-27T09:20:00Z' }]
            : []),
        ],
      } satisfies BirimAyrintisi);
    }
    if (yol === '/markalama/birimler/31/hurda' && yontem === 'GET') return json(200, { ...HURDA_SECENEKLERI, ...secenek.hurda });
    if (yol === '/markalama/birimler/31/hurda/kontrol') return json(200, { ...HURDA_KONTROLU, ...secenek.kontrol });
    if (yol === '/markalama/birimler/31/hurda') { const r = secenek.hurdaRetleri?.shift(); return r ? json(409, r) : json(200, { ...birim({ durum: 'hurda', surum: 2 }), uyarilar: [] } satisfies BirimHurdaCevabi); }
    if (yol === '/markalama/birimler/31/yeniden-yazildi') return json(200, birim({ surum: 2 }));
    if (yol === '/markalama/birimler/31/durum') return json(200, birim({ durum: 'red', surum: 2 }));
    if (yol.startsWith('/hurda-nedenleri')) {
      return json(200, { nedenler: [{ id: 9, kod: 'H-01', ad: 'Deneme hurda', aktif: true, sira: 1, surum: 1 }], onerilenKod: 'H-02' } satisfies HurdaNedenleriCevabi);
    }
    if (yol === '/markalama/malzemeler/11/modeller') return json(200, modeller);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return cagrilar;
}

function ac(ekran: ReactNode, adres = '/markalama') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

// Markalama terminali emirden başlar: emir okutulur (Enter), tek markalama adımı kendiliğinden seçilir.
async function emirOkut(etiket = 'Emri ya da malzeme kartını okut') {
  const girdi = await screen.findByLabelText(etiket);
  // Okuyucu gibi: yazar ve arama dönmeden Enter'a basar.
  fireEvent.change(girdi, { target: { value: 'UE-DNM-1' } });
  fireEvent.keyDown(girdi, { key: 'Enter' });
}

describe('Markalama tanımları', () => {
  it('tanım seçilince düzenleyici açılır; marka eklenip kaydedilince sürümle ve sıralı markalarla gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByText('{PARCA}-{SEQ:5}'));
    expect(await screen.findByText('ORN-A-00006')).toBeTruthy();
    expect(await screen.findByText('Bu malzemeye bağlı model yok; Çizim Merkezi\'nden STEP ya da STL ekleyin.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Marka ekle/ }));
    fireEvent.change(screen.getByLabelText('Sabit metin'), { target: { value: 'C' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Nokta vuruş' }));
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/markalama/tanimlar/7/kaydet')).toBe(true));
    const govde = cagrilar.find((c) => c.yol === '/markalama/tanimlar/7/kaydet')!.govde as { surum: number; alanlar: { icerik: string; yontem: string; sabitMetin: string | null }[] };
    expect(govde.surum).toBe(3);
    expect(govde.alanlar.map((a) => [a.icerik, a.yontem, a.sabitMetin])).toEqual([['seri', 'lazer', null], ['sabit', 'nokta_vurus', 'C']]);
  });

  it('3788: yeni tanım emirden başlar; revizyon emirden kilitli gelir, yalnız bu emre seçilince emir kimliğiyle gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByRole('button', { name: /Yeni tanım/ }));
    await emirOkut('Emir ya da malzeme ara');
    expect(await screen.findByText('Rev B · emrin çizimi')).toBeTruthy();
    expect(screen.queryByLabelText('Teknik resim revizyonu')).toBeNull();
    fireEvent.click(await screen.findByRole('option', { name: /OP40/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Yalnız UE-DNM-1' }));
    const op = await screen.findByRole('option', { name: /OP40/ });
    expect(op.getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('option', { name: /OP30/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tümünü göster/ }));
    expect(await screen.findByRole('option', { name: /OP30/ })).toBeTruthy();
    fireEvent.click(op);
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/markalama/tanimlar/ekle')).toBe(true));
    const govde = cagrilar.find((c) => c.yol === '/markalama/tanimlar/ekle')!.govde as { malzemeId: number; opNo: number; uretimEmriId: number | null; cizimRevizyonKodu: string | null };
    expect([govde.malzemeId, govde.opNo, govde.uretimEmriId, govde.cizimRevizyonKodu]).toEqual([11, 40, 5, 'B']);
  });

  it('3788: bütün emirler seçilirse tanım emre bağlanmaz, emrin revizyonuyla gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByRole('button', { name: /Yeni tanım/ }));
    await emirOkut('Emir ya da malzeme ara');
    expect((await screen.findByRole('radio', { name: 'Bütün emirler' })).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(await screen.findByRole('option', { name: /OP40/ }));
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/markalama/tanimlar/ekle')).toBe(true));
    const govde = cagrilar.find((c) => c.yol === '/markalama/tanimlar/ekle')!.govde as { uretimEmriId: number | null; cizimRevizyonKodu: string | null };
    expect([govde.uretimEmriId, govde.cizimRevizyonKodu]).toEqual([null, 'B']);
  });

  it('3914: arama tek kutudur; sonuçlar altında listelenir, boş açılır liste ve "önce arayın" yoktur; malzemeden başlanır', async () => {
    sunucuKur(YONETICI);
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByRole('button', { name: /Yeni tanım/ }));
    const girdi = await screen.findByLabelText('Emir ya da malzeme ara');
    expect(screen.queryByText(/Önce arayın/)).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Emir' })).toBeNull();
    fireEvent.change(girdi, { target: { value: 'ORN' } });
    expect(await screen.findByRole('button', { name: /UE-DNM-1/ })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /ORN-MLZ-11/ }));
    expect(await screen.findByLabelText('Teknik resim revizyonu')).toBeTruthy();
    expect(await screen.findByRole('option', { name: /OP40/ })).toBeTruthy();
    expect(screen.getByText(/Deneme parça/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Seçimi değiştir/ })).toBeTruthy();
  });

  it('3914: düzenleyicide form önce, 3B önizleme altında gelir; markalar tabloda', async () => {
    sunucuKur(YONETICI);
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByText('{PARCA}-{SEQ:5}'));
    const kaydet = await screen.findByRole('button', { name: /Kaydet/ });
    const sahne = await screen.findByText('3B önizleme');
    expect(kaydet.compareDocumentPosition(sahne) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Markalar/ })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Yer' })).toBeTruthy();
  });

  it('3788: listede teknik resim revizyonu ve emir sütunu görünür', async () => {
    sunucuKur(YONETICI);
    ac(<Tanimlar />);
    expect(await screen.findByRole('columnheader', { name: 'Teknik resim' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: /Açan \/ düzenleyen/ })).toBeTruthy();
    expect(screen.getAllByText(/Örnek Açan/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Örnek Düzenleyen/).length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'Emir' })).toBeTruthy();
  });

  it('2138-2: model seçeneği merkezin harfini değil revizyon kodunu yazar; kodsuz revizyon adıyla', async () => {
    const model = { belgeId: 5, belgeAdi: 'Deneme model', bicim: 'step' as const };
    sunucuKur(YONETICI, 'saglam', ISTASYONLAR, { taslakGorur: true, modeller: [
      { ...model, revizyonId: 52, harf: 'B', revKodu: null, durum: 'taslak' }, { ...model, revizyonId: 51, harf: 'A', revKodu: '03', durum: 'yayinda' },
    ] });
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByText('{PARCA}-{SEQ:5}'));
    const secim = await screen.findByLabelText<HTMLSelectElement>('3B model');
    await waitFor(() => { expect(secim.options.length).toBe(3); });
    expect([...secim.options].map((o) => o.textContent)).toEqual(['Model yok', 'Deneme model · Kodsuz revizyon (taslak)', 'Deneme model · Rev 03']);
  });

  it('5316: tanımdaki model listede yoksa taslağı göremeyene yer işaretletilmez; görebilene yeni revizyon seçtirilir', async () => {
    for (const [taslakGorur, metin] of [[false, /size açık değil ya da eskidi; tanımı yapana sorun/], [true, /yeni revizyonu seçip yerleri yeniden işaretleyin/]] as const) {
      sunucuKur(YONETICI, 'saglam', ISTASYONLAR, { modeller: [], taslakGorur });
      ac(<Tanimlar />);
      fireEvent.click(await screen.findByText('{PARCA}-{SEQ:6}'));
      expect(await screen.findByText(metin)).toBeTruthy();
      expect(screen.queryByText(/Çizim Merkezi'nden STEP ya da STL ekleyin/) !== null).toBe(taslakGorur);
      cleanup();
    }
  });

  it('5316: liste açıkken eskiyen modelin dosyası gelmezse yenileme istenir, boş sahne kalmaz', async () => {
    const cagrilar = sunucuKur(YONETICI, 'saglam', ISTASYONLAR, { taslakGorur: false, modeller: [
      { belgeId: 5, belgeAdi: 'Deneme model', bicim: 'step', revizyonId: 51, harf: 'A', revKodu: '03', durum: 'yayinda' },
    ] });
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByText('{PARCA}-{SEQ:6}'));
    expect(await screen.findByText('Model bu arada eskidi ya da kaldırıldı; sayfayı yenileyin.')).toBeTruthy();
    expect(cagrilar.map((c) => c.yol)).toContain('/markalama/malzemeler/11/modeller/5/revizyonlar/51/dosya');
    expect(cagrilar.some((c) => c.yol.startsWith('/cizimler'))).toBe(false);
  });

  it('kayıtlı tanım pasif yapılır; listede durum rozeti görünür', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Tanimlar />);
    expect(await screen.findByText('Pasif')).toBeTruthy();
    // 2138-2: tanımdaki harf (merkezin iç sırası) listede görünmez.
    expect(screen.getByText('Model var')).toBeTruthy();
    expect(screen.queryByText('Rev A')).toBeNull();
    fireEvent.click(await screen.findByText('{PARCA}-{SEQ:5}'));
    fireEvent.click(await screen.findByRole('button', { name: /Pasif yap/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/markalama/tanimlar/7/aktiflik')).toBe(true));
    expect(cagrilar.find((c) => c.yol === '/markalama/tanimlar/7/aktiflik')!.govde).toEqual({ aktif: false, surum: 3 });
    expect(await screen.findByRole('button', { name: /Etkinleştir/ })).toBeTruthy();
  });

  it('4952: kaydetme ve pasif yapma emirsiz yürürlük uyarısını sorar; vazgeçilince düzenleyicide yazılan durur', async () => {
    sunucuKur(YONETICI);
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByText('{PARCA}-{SEQ:5}'));
    fireEvent.click(await screen.findByRole('button', { name: /Marka ekle/ }));
    fireEvent.change(screen.getByLabelText('Sabit metin'), { target: { value: 'C' } });
    await emirsizSoruyuDene({
      yolSonu: '/markalama/tanimlar/7/kaydet', tur: 'markalama', kimliksiz: true, basari: () => screen.queryByText('Markalama tanımı kaydedildi'),
      gonder: async () => {
        expect((screen.getByLabelText('Sabit metin') as HTMLInputElement).value).toBe('C');
        await waitFor(() => { expect((screen.getByRole('button', { name: /Kaydet/ }) as HTMLButtonElement).disabled).toBe(false); });
        fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
      },
    });
    await emirsizSoruyuDene({
      yolSonu: '/markalama/tanimlar/7/aktiflik', tur: 'markalama', kimliksiz: true, basari: () => screen.queryByText('Tanım pasif yapıldı'),
      gonder: async () => {
        await waitFor(() => { expect((screen.getByRole('button', { name: /Pasif yap/ }) as HTMLButtonElement).disabled).toBe(false); });
        fireEvent.click(screen.getByRole('button', { name: /Pasif yap/ }));
      },
    });
  });

  it('yükseklik ve derinlik virgülle ondalık girilir, yazı tipi seçilir ve kayda gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByText('{PARCA}-{SEQ:5}'));
    const yukseklik = await screen.findByLabelText(/Yazı yüksekliği/);
    for (const v of ['0', '0,', '0,5']) fireEvent.change(yukseklik, { target: { value: v } });
    expect((yukseklik as HTMLInputElement).value).toBe('0,5');
    const derinlik = screen.getByLabelText(/Yazı derinliği/);
    for (const v of ['0', '0,', '0,0', '0,05']) fireEvent.change(derinlik, { target: { value: v } });
    expect((derinlik as HTMLInputElement).value).toBe('0,05');
    fireEvent.change(screen.getByLabelText('Yazı tipi'), { target: { value: 'gotik' } });
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/markalama/tanimlar/7/kaydet')).toBe(true));
    const govde = cagrilar.find((c) => c.yol === '/markalama/tanimlar/7/kaydet')!.govde as { alanlar: Record<string, unknown>[] };
    expect(govde.alanlar[0]).toMatchObject({ yaziYuksekligiMm: 0.5, yaziDerinligiMm: 0.05, yaziTipi: 'gotik' });
  });

  it('0 yükseklik istek gönderilmeden markanın sırası ve alan adıyla söylenir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByText('{PARCA}-{SEQ:5}'));
    fireEvent.change(await screen.findByLabelText(/Yazı yüksekliği/), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('1. marka (Seri no): Yazı yüksekliği 0\'dan büyük olmalı.');
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
  });

  it('4072: markalama istasyonundaki tanımsız operasyon listeye gelir, süzülür; Tanım aç malzeme ve operasyonu dolu açar', async () => {
    sunucuKur(YONETICI);
    ac(<Tanimlar />);
    const satir = (await screen.findByText('Deneme damga')).closest('tr')!;
    expect(within(satir).getByText('Tanım yok')).toBeTruthy();
    expect(within(satir).getByText('DNM-1')).toBeTruthy();
    expect(within((screen.getByText('Deneme lazer')).closest('tr')!).getByText('Etkin')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tanım yok 1' }));
    expect(screen.queryByText('{PARCA}-{SEQ:5}')).toBeNull();
    expect(screen.getByText('Deneme damga')).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: /Tanım aç/ }));
    expect(await screen.findByLabelText('Teknik resim revizyonu')).toBeTruthy();
    expect((await screen.findByRole('option', { name: /OP30/ })).getAttribute('aria-selected')).toBe('true');
  });

  it('4072: tanım yazamayan kişi tanımsız operasyonu görür, Tanım aç düğmesi yoktur', async () => {
    sunucuKur(IZLEYICI);
    ac(<Tanimlar />);
    expect(await screen.findByText('Deneme damga')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Tanım aç/ })).toBeNull();
  });

  it('düzenleme yetkisi olmayan kişi tanımı görür, kaydedemez', async () => {
    sunucuKur(IZLEYICI);
    ac(<Tanimlar />);
    fireEvent.click(await screen.findByText('{PARCA}-{SEQ:5}'));
    expect(await screen.findByRole('heading', { name: /Markalar/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeni tanım/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Kaydet/ })).toBeNull();
  });
});

describe('Markalama istasyonu', () => {
  it('3788: emir okutulunca tek markalama adımı seçilir, sıradaki seri görünür; Markalandı istek kimliğiyle gider ve doğrulama bekler', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Istasyon />);
    await emirOkut();
    expect(await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-buyuk' })).toBeTruthy();
    const istasyon = screen.getByLabelText('Bu cihazın istasyonu');
    await screen.findByRole('option', { name: /Lazer 1/ });
    expect(screen.queryByRole('option', { name: /Eski Lazer/ })).toBeNull();
    expect(screen.queryByRole('option', { name: /Torna 1/ })).toBeNull();
    expect((screen.getByRole('button', { name: /Markalandı/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(istasyon, { target: { value: '21' } });
    fireEvent.click(screen.getByRole('button', { name: /Markalandı/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/markalama/birimler/markala')).toBe(true));
    const c = cagrilar.find((x) => x.yol === '/markalama/birimler/markala')!;
    expect(c.govde).toEqual({ tanimId: 7, uretimEmriId: 5, istasyonId: 21, sonuc: 'iyi', hurdaNedeniId: null, asimGerekcesi: null, refakatPartisiId: null, yenidenYazim: null });
    expect(c.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    expect(cagrilar.some((x) => x.yol === '/markalama/birimler?emirId=5&tanimId=7')).toBe(true);
    expect(await screen.findByText('4')).toBeTruthy();
    expect(await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-bolum .mono' })).toBeTruthy();
  });
});

describe('Çift dokunuş', () => {
  it('MRK-1: Markalandı çift dokunuşta tek istek, tek seri; sonraki parça yeni kimlikle', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Istasyon />);
    await emirOkut();
    await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-buyuk' });
    await screen.findByRole('option', { name: /Lazer 1/ });
    fireEvent.change(screen.getByLabelText('Bu cihazın istasyonu'), { target: { value: '21' } });
    const markalar = () => cagrilar.filter((c) => c.yol === '/markalama/birimler/markala');
    const dugme = screen.getByRole('button', { name: /Markalandı/ });
    fireEvent.click(dugme);
    fireEvent.click(dugme);
    await waitFor(() => expect(screen.getByRole('button', { name: /Markalandı/ }).hasAttribute('disabled')).toBe(false));
    expect(markalar()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Markalandı/ }));
    await waitFor(() => expect(markalar()).toHaveLength(2));
    expect(markalar()[1]!.kimlik).not.toBe(markalar()[0]!.kimlik);
    await waitFor(() => expect(screen.getByRole('button', { name: /Markalandı/ }).hasAttribute('disabled')).toBe(false));
    // MRK-4: art arda markalamada tek bildirim yenilenir.
    await waitFor(() => expect(screen.getAllByText('Son: ORN-A-00005 · bu emirde 13')).toHaveLength(1));
  });
});

describe('Markalama istasyonu, istasyon listesi boş', () => {
  it('2036: markalama istasyonu yoksa seri verilmez; düğmeler kapalı kalır', async () => {
    const cagrilar = sunucuKur(YONETICI, 'saglam', { gruplar: [] });
    ac(<Istasyon />);
    await emirOkut();
    await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-buyuk' });
    await screen.findByRole('option', { name: 'Markalama istasyonu yok' });
    expect((screen.getByRole('button', { name: /Markalandı/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Hatalı markalama/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Seri vermek için markalama istasyonunu seçin.')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/markalama/birimler/markala')).toBe(false);
  });
});

describe('Markalama terminali, emirden iş', () => {
  it('3788: cihazın istasyonu saklanır; sonraki açılışta seçili gelir', async () => {
    sunucuKur(YONETICI);
    ac(<Istasyon />);
    await screen.findByRole('option', { name: /Lazer 1/ });
    fireEvent.change(screen.getByLabelText('Bu cihazın istasyonu'), { target: { value: '21' } });
    expect(window.localStorage.getItem('markalama.terminal.istasyon')).toBe('21');
    cleanup();
    ac(<Istasyon />);
    await screen.findByRole('option', { name: /Lazer 1/ });
    expect((screen.getByLabelText('Bu cihazın istasyonu') as HTMLSelectElement).value).toBe('21');
  });

  it('3788: saklanan istasyon artık markalama istasyonu değilse seçili sayılmaz', async () => {
    window.localStorage.setItem('markalama.terminal.istasyon', '23');
    sunucuKur(YONETICI);
    ac(<Istasyon />);
    await screen.findByRole('option', { name: /Lazer 1/ });
    expect((screen.getByLabelText('Bu cihazın istasyonu') as HTMLSelectElement).value).toBe('');
  });

  it('3788: okutulan kod tek emre çözülürse Enter o emri seçer', async () => {
    sunucuKur(YONETICI);
    ac(<Istasyon />);
    const girdi = await screen.findByLabelText('Emri ya da malzeme kartını okut');
    fireEvent.change(girdi, { target: { value: 'UE:5' } });
    fireEvent.keyDown(girdi, { key: 'Enter' });
    expect(await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-buyuk' })).toBeTruthy();
  });

  it('3788: emrin revizyonuna tanım yoksa nedeni yazılır, seri ekranı açılmaz; tanım yazabilene bağlantı çıkar', async () => {
    const cagrilar = sunucuKur(YONETICI, 'saglam', ISTASYONLAR, undefined, { isTanimi: { durum: 'revizyon-tanimi-yok', tanim: null, emir: EMIR } });
    ac(<Istasyon />);
    await emirOkut();
    expect(await screen.findByText(/teknik resim revizyonu için markalama tanımı yok/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Tanım yaz' })).toBeTruthy();
    expect(screen.getByText('Teknik resim Rev B')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Markalandı/ })).toBeNull();
    expect(cagrilar.some((c) => c.yol.includes('/onizleme'))).toBe(false);
  });

  it('3788: tanım yazamayan kişiye bağlantı çıkmaz', async () => {
    sunucuKur({ ...YONETICI, islemler: ['sayfa.markalama', 'markalama.seri-ver'] }, 'saglam', ISTASYONLAR, undefined, { isTanimi: { durum: 'tanim-yok', tanim: null, emir: EMIR } });
    ac(<Istasyon />);
    await emirOkut();
    expect(await screen.findByText(/markalama tanımı yok; seri verilmez/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Tanım yaz' })).toBeNull();
  });

  it('3788: emre özel tanım kullanıldığı söylenir', async () => {
    sunucuKur(YONETICI, 'saglam', ISTASYONLAR, undefined, { isTanimi: { durum: 'bulundu', tanim: { ...TANIM, uretimEmriId: 5, emirNo: 'UE-DNM-1' }, emir: EMIR } });
    ac(<Istasyon />);
    await emirOkut();
    expect(await screen.findByText('Bu emre özel tanım kullanılıyor.')).toBeTruthy();
    expect(await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-buyuk' })).toBeTruthy();
  });

  it('3788: markalama istasyonunda birden çok adım varsa kendiliğinden seçilmez; operatör seçer', async () => {
    const cagrilar = sunucuKur(YONETICI, 'saglam', ISTASYONLAR, undefined, {
      operasyonlar: { operasyonlar: [...OPERASYONLAR.operasyonlar, { opNo: 60, ad: 'Deneme ikinci lazer', istasyonKodu: 'DNM-1', markalama: true }] },
    });
    ac(<Istasyon />);
    await emirOkut();
    const secenek = await screen.findByRole('option', { name: /OP40/ });
    expect(screen.getByRole('option', { name: /OP60/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /OP30/ })).toBeNull();
    expect(cagrilar.some((c) => c.yol.startsWith('/markalama/emirler/5/tanim'))).toBe(false);
    expect(screen.queryByText('Tanım yok')).toBeNull();
    fireEvent.click(secenek);
    expect(await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-buyuk' })).toBeTruthy();
  });

  it('3788: emirde markalama adımı yoksa uyarılır, bütün adımlar seçilebilir', async () => {
    sunucuKur(YONETICI, 'saglam', ISTASYONLAR, undefined, { operasyonlar: { operasyonlar: [OPERASYONLAR.operasyonlar[0]!] } });
    ac(<Istasyon />);
    await emirOkut();
    expect(await screen.findByText(/markalama istasyonuna giden adım yok\. Doğru emri/)).toBeTruthy();
    expect(await screen.findByRole('option', { name: /OP30/ })).toBeTruthy();
    expect(screen.getAllByText(/markalama istasyonuna giden adım yok/)).toHaveLength(1);
  });
});

describe('Hatalı markalama', () => {
  it('onay sormadan numara yakmaz; Vazgeç istek göndermez, onayla hatalı sonuçla gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Istasyon />);
    await emirOkut();
    await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-buyuk' });
    await screen.findByRole('option', { name: /Lazer 1/ });
    fireEvent.change(screen.getByLabelText('Bu cihazın istasyonu'), { target: { value: '21' } });
    const markalar = () => cagrilar.filter((c) => c.yol === '/markalama/birimler/markala');
    fireEvent.click(screen.getByRole('button', { name: /Hatalı markalama/ }));
    const pencere = await screen.findByRole('dialog');
    expect(markalar()).toHaveLength(0);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(markalar()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Hatalı markalama/ }));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('button', { name: /Numarayı yak|kaydet/ })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /^Hurda/ }));
    const yak = screen.getByRole('button', { name: /Numarayı yak/ });
    expect((yak as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Deneme hurda' }));
    fireEvent.click(yak);
    await waitFor(() => expect(markalar()).toHaveLength(1));
    expect(markalar()[0]!.govde).toEqual({ tanimId: 7, uretimEmriId: 5, istasyonId: 21, sonuc: 'hatali', hurdaNedeniId: 9, asimGerekcesi: null, refakatPartisiId: null, yenidenYazim: null });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('4959: fazla verilen adet yazılır, bilinmeyen gelen sıfır gösterilmez; aşımda gerekçeyle yeniden gönderilir', async () => {
    const cagrilar = sunucuKur(YONETICI, 'saglam', ISTASYONLAR, undefined, { markalaRetleri: [{ kod: 'CAKISMA', mesaj: 'Emrin adedi 10, 12 numara verildi.', ayrinti: { seriAsimi: {} } }] });
    ac(<Istasyon />);
    await emirOkut();
    expect((await screen.findByLabelText('Seri durumu')).textContent).toBe('Emir adedi10Gelen—Verilen12Fazla verildi2');
    await screen.findByRole('option', { name: /Lazer 1/ });
    fireEvent.change(screen.getByLabelText('Bu cihazın istasyonu'), { target: { value: '21' } });
    fireEvent.click(screen.getByRole('button', { name: /Markalandı/ }));
    expect(await screen.findByText('Emrin adedi 10, 12 numara verildi.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Başka gerekçe'), { target: { value: 'Deneme gerekçe' } });
    fireEvent.click(screen.getByRole('button', { name: /Yine de ver/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(cagrilar.filter((c) => c.yol === '/markalama/birimler/markala').map((c) => (c.govde as { asimGerekcesi: string | null }).asimGerekcesi)).toEqual([null, 'Deneme gerekçe']);
  });

  it('4959: hatalı markalama sorulursa gerekçeyle giden istek hatalı kalır, hurda nedenini taşır', async () => {
    const cagrilar = sunucuKur(YONETICI, 'saglam', ISTASYONLAR, undefined, { markalaRetleri: [{ kod: 'CAKISMA', mesaj: 'Önceki adımdan 3 parça geldi, 3 numara verildi.', ayrinti: { seriAsimi: {} } }] });
    ac(<Istasyon />);
    await emirOkut();
    await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-buyuk' });
    await screen.findByRole('option', { name: /Lazer 1/ });
    fireEvent.change(screen.getByLabelText('Bu cihazın istasyonu'), { target: { value: '21' } });
    fireEvent.click(screen.getByRole('button', { name: /Hatalı markalama/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Hurda/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Deneme hurda' }));
    fireEvent.click(screen.getByRole('button', { name: /Numarayı yak/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hatalının yerine' }));
    fireEvent.click(screen.getByRole('button', { name: /Yine de ver/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(cagrilar.filter((c) => c.yol === '/markalama/birimler/markala').at(-1)!.govde).toEqual({ tanimId: 7, uretimEmriId: 5, istasyonId: 21, sonuc: 'hatali', hurdaNedeniId: 9, asimGerekcesi: 'Hatalının yerine', refakatPartisiId: null, yenidenYazim: null });
  });

  it('4959: yeniden yazılan parça penceredeki numarayla sağlam gider; seçim ve neden zorunlu, seçenek değişince neden silinir, aşım ve numara reddinde ikisi de korunur', async () => {
    const cagrilar = sunucuKur(YONETICI, 'saglam', ISTASYONLAR, undefined, { retSonrasiNumara: 'ORN-A-00006', markalaRetleri: [
      { kod: 'CAKISMA', mesaj: 'Sıradaki numara değişti: parçada ORN-A-00005, şimdi ORN-A-00006.' }, { kod: 'CAKISMA', mesaj: 'Emrin adedi 10, 12 numara verildi.', ayrinti: { seriAsimi: {} } },
    ] });
    ac(<Istasyon />);
    await emirOkut();
    await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-buyuk' });
    await screen.findByRole('option', { name: /Lazer 1/ });
    fireEvent.change(screen.getByLabelText('Bu cihazın istasyonu'), { target: { value: '21' } });
    fireEvent.click(screen.getByRole('button', { name: /Hatalı markalama/ }));
    const sec = (ad: RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
    await screen.findByRole('dialog');
    sec(/^Yeniden yazıldı.*ORN-A-00005/);
    const kaydet = () => screen.getByRole<HTMLButtonElement>('button', { name: /Yeniden yazıldı, kaydet/ });
    expect(kaydet().disabled).toBe(true);
    sec(/^Silik$/);
    expect(kaydet().disabled).toBe(false);
    sec(/^Hurda/);
    fireEvent.click(await screen.findByRole('button', { name: 'Deneme hurda' }));
    sec(/^Yeniden yazıldı/);
    expect(kaydet().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Başka neden'), { target: { value: ' Deneme neden ' } });
    const kaydir = vi.fn();
    Element.prototype.scrollIntoView = kaydir;
    fireEvent.click(kaydet());
    const ret = await screen.findByText(/Sıradaki numara değişti/);
    expect(ret.getAttribute('role')).toBe('alert');
    expect(kaydir.mock.contexts).toEqual([ret]);
    // Arkadaki öngörü yenilense de istek parçaya yazılmış numarayı taşır.
    await screen.findByText('ORN-A-00006', { selector: '.tc-mrk-buyuk' });
    await waitFor(() => expect(kaydet().disabled).toBe(false));
    fireEvent.click(kaydet());
    fireEvent.click(await screen.findByRole('button', { name: 'Fazla üretildi' }));
    fireEvent.click(screen.getByRole('button', { name: /Yine de ver/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const govde = { tanimId: 7, uretimEmriId: 5, istasyonId: 21, sonuc: 'iyi', hurdaNedeniId: null, asimGerekcesi: null, refakatPartisiId: null, yenidenYazim: { neden: 'Deneme neden', seriNo: 'ORN-A-00005' } };
    expect(cagrilar.filter((c) => c.yol === '/markalama/birimler/markala').map((c) => c.govde)).toEqual([govde, govde, { ...govde, asimGerekcesi: 'Fazla üretildi' }]);
  });

  it('4959: numarası verilmiş önceki parça yeniden yazılınca yalnız o birime kayıt gider, yeni numara istenmez', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Istasyon />);
    await emirOkut();
    await screen.findByText('ORN-A-00005', { selector: '.tc-mrk-buyuk' });
    await screen.findByRole('option', { name: /Lazer 1/ });
    fireEvent.change(screen.getByLabelText('Bu cihazın istasyonu'), { target: { value: '21' } });
    fireEvent.click(screen.getByRole('button', { name: /Hatalı markalama/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Hurda/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /Hatalı markalama/ }));
    await screen.findByRole('dialog');
    expect(screen.queryAllByRole('button', { pressed: true })).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /^Önceki parça yeniden yazıldı.*Numarası verilmiş: ORN-A-00005/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Kayık' }));
    fireEvent.click(screen.getByRole('button', { name: /Yeniden yazıldı, kaydet/ }));
    expect(await screen.findByText('ORN-A-00005 yeniden yazıldı, sayım değişmedi')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(cagrilar.filter((c) => c.yol.endsWith('/yeniden-yazildi')).map((c) => [c.yol, c.govde])).toEqual([['/markalama/birimler/31/yeniden-yazildi', { neden: 'Kayık', surum: 1 }]]);
    expect(cagrilar.some((c) => c.yol === '/markalama/birimler/markala')).toBe(false);
  });
});

const serilereGec = async (): Promise<void> => { fireEvent.click(await screen.findByRole('tab', { name: /Seriler/ })); };

describe('Seri izleme', () => {
  it('4814: markalanan malzemeler sunucuda dizilir; ikinci sayfadan birinciye döner', async () => {
    const cagrilar = sunucuKur(YONETICI, 'saglam', ISTASYONLAR, undefined, { markalananToplam: 120 });
    ac(<Izleme />);
    await screen.findByText('UE-DNM-1');
    const son = () => cagrilar.filter((c) => c.yol.startsWith('/markalama/markalanan-malzemeler?')).at(-1)?.yol.split('?')[1];
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => expect(son()).toBe('donem=30&sevk=hepsi&sayfa=2&sayfaBoyu=50'));
    fireEvent.click(document.querySelector('[data-sutun="adet"] .tc-tablo-sirala')!);
    await waitFor(() => expect(son()).toBe('donem=30&sevk=hepsi&sayfa=1&sayfaBoyu=50&sirala=adet&yon=artan'));
  });

  it('4527: açılış markalanan malzemelerdir; sevk durumu, bölünmüş sevk, sevksiz ve kesintili aralık görünür', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Izleme />);
    expect(await screen.findByText('UE-DNM-1')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/markalama/markalanan-malzemeler?donem=30&sevk=hepsi&sayfa=1&sayfaBoyu=50')).toBe(true);
    expect(screen.getByText('Teslim edildi')).toBeTruthy();
    expect(screen.getByText('2 sevk')).toBeTruthy();
    // Biri süzgeç seçeneği, öteki sevksiz satırın rozeti.
    expect(screen.getAllByText('Sevk edilmedi').length).toBe(2);
    expect(screen.getByText('kesintili')).toBeTruthy();
    expect(screen.getByText('1 hurda')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol.startsWith('/markalama/birimler'))).toBe(false);
  });

  it('4720: firmanın depodan aldığı ürün ayrıntıda iş numarası yerine "Firma aldı" yazar', async () => {
    sunucuKur(YONETICI);
    ac(<Izleme />);
    fireEvent.click(await screen.findByText('UE-DNM-2'));
    expect(await screen.findByText(/ORN Alıcı · .* · 3 adet · Sevk #44/)).toBeTruthy();
    expect(screen.getByText(/ORN Alıcı · .* · 1 adet · Firma aldı$/)).toBeTruthy();
  });

  it('4961: takip bilgileri satırda ve ayrıntıda; bilinmeyen "—", lot boşluğu nedeniyle yazılır', async () => {
    sunucuKur(YONETICI);
    ac(<Izleme />);
    fireEvent.click(await screen.findByText('UE-DNM-1'));
    expect(screen.getByText('Rev C · Lot ORN-UL-1')).toBeTruthy();
    expect(screen.getAllByText('Çıkış yok').length).toBe(2);
    const takip = await screen.findByRole('region', { name: 'Takip bilgileri' });
    expect(takip.textContent).toMatch(/Sonraki numaraORN-A-00006.*YapanDeneme OperatörAçıklamaDeneme açıklama/);
  });

  it('4961: dışa aktarma süzülen satırların hepsini, süzgeçle ve bütün alanlarla yazar; sınır söylenir', async () => {
    const bloblar: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { bloblar.push(b as Blob); return 'blob:orn'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const cagrilar = sunucuKur(YONETICI, 'saglam', ISTASYONLAR, undefined, { aktarilan: 201 });
    ac(<Izleme />);
    await screen.findByText('UE-DNM-1');
    fireEvent.change(screen.getByLabelText('Dönem'), { target: { value: '90' } });
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: /Listeyi aktar/ }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /Listeyi aktar/ }));
    expect(await screen.findByText('En yeni 201 satır aktarıldı; eskileri için dönemi daraltın.')).toBeTruthy();
    expect(cagrilar.filter((c) => c.yol.includes('sayfaBoyu=200')).map((c) => c.yol.split('?')[1])).toEqual(
      ['donem=90&sevk=hepsi&sayfa=1&sayfaBoyu=200', 'donem=90&sevk=hepsi&sayfa=2&sayfaBoyu=200']);
    const okuyucu = new FileReader();
    const metin = new Promise<string>((c) => { okuyucu.onload = () => c(String(okuyucu.result)); });
    okuyucu.readAsText(bloblar[0]!);
    const satirlar = (await metin).split('\r\n');
    expect(satirlar).toHaveLength(202);
    expect(satirlar[0]).toContain('"Firma";"Parça tanımı";"Parça no";"Revizyon";"Kafile (üretim lotu)";"İlk seri no";"Son seri no";"Adet"');
    expect(satirlar.at(-1)).toBe('"UE-DNM-1";"—";"Deneme parça";"ORN-MLZ-11";"C";"ORN-UL-1";"ORN-A-00001";"ORN-A-00005";"5";"4";"0";"1";"ORN-A-00006";"27.10.2026";"27.10.2026";"Deneme Operatör";"LT-DNM-1";"Deneme açıklama"');
    vi.restoreAllMocks();
  });

  it('4527: ayrıntıda müşteri adı yoksa "—"; Serileri göster Seriler sekmesine geçer ve o emrin serilerini ister', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Izleme />);
    fireEvent.click(await screen.findByText('UE-DNM-1'));
    expect(await screen.findByText(/— · .* · 4 adet · Sevk #41/)).toBeTruthy();
    // Lot satırın sütununda ve açılan ayrıntıda.
    expect(screen.getAllByText('LT-DNM-1').length).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: /Serileri göster/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/markalama/birimler?emirId=5')).toBe(true));
    expect(screen.getByRole('tab', { name: /Seriler/ }).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('button', { name: /Emir süzgecini kaldır/ })).toBeTruthy();
  });

  it('4527: süzgeç değişince istek dönem ve sevkle gider, sayfa başa döner', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Izleme />);
    await screen.findByText('UE-DNM-1');
    fireEvent.change(screen.getByLabelText('Sevk'), { target: { value: 'edilmedi' } });
    fireEvent.change(screen.getByLabelText('Dönem'), { target: { value: 'hepsi' } });
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/markalama/markalanan-malzemeler?donem=hepsi&sevk=edilmedi&sayfa=1&sayfaBoyu=50')).toBe(true));
  });

  it('birim seçilince geçmiş görünür; red komutu açıklama ve sürümle gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Izleme />);
    await serilereGec();
    fireEvent.click(await screen.findByText('ORN-A-00005'));
    expect(await screen.findByText('UE-DNM-1')).toBeTruthy();
    expect(screen.getAllByText('Markalandı').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Rework$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Red$/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Red$/ }));
    await waitFor(() => expect(cagrilar.some((x) => x.yol === '/markalama/birimler/31/durum')).toBe(true));
    expect(cagrilar.find((x) => x.yol === '/markalama/birimler/31/durum')!.govde).toEqual({ komut: 'red', aciklama: null, surum: 1 });
  });

  describe('4961 hurda penceresi', () => {
    async function pencereAc(secenek: SunucuSecenekleri = {}) {
      const cagrilar = sunucuKur(YONETICI, 'saglam', ISTASYONLAR, undefined, secenek);
      ac(<Izleme />);
      await serilereGec();
      fireEvent.click(await screen.findByText('ORN-A-00005'));
      fireEvent.click(await screen.findByRole('button', { name: /^Hurda$/ }));
      const p = within(await screen.findByRole('dialog'));
      await p.findByRole('option', { name: /H-01/ });
      return {
        p, neden: () => fireEvent.change(p.getByLabelText(/Hurda nedeni/), { target: { value: '9' } }), sec: (ad: RegExp) => fireEvent.click(p.getByRole('button', { name: ad })),
        dugme: () => p.getByRole<HTMLButtonElement>('button', { name: /Hurdaya ayır|Yalnız seriyi/ }),
        yazilanlar: () => cagrilar.filter((x) => x.yol === '/markalama/birimler/31/hurda' && x.yontem === 'POST').map((x) => x.govde),
        kontroller: () => cagrilar.filter((x) => x.yol.endsWith('/hurda/kontrol')).map((x) => x.govde),
      };
    }

    it('nasıl sayıldığı sorulur; etki sunucudan görünür, görülen sayı ve lot kayda gider', async () => {
      const h = await pencereAc({ kontrol: { engeller: [{ isEmriId: 72, metin: 'Deneme engel' }], yenidenAcilir: true } });
      h.neden();
      expect(h.dugme().disabled).toBe(true);
      expect(h.kontroller()).toEqual([]);
      h.sec(/Sağlam sayıldı/);
      const etki = await h.p.findByRole('region', { name: 'Yazılacaklar' });
      expect(etki.textContent).toContain('OP 40 sağlam5 → 4OP 40 hurda1 → 2StokORN-MLZ-11: -1 adetAzalan lotORN-L-1');
      expect(etki.textContent).toContain('OP 40 bitmişti, yeniden açılır.');
      expect(etki.textContent).toContain('Deneme engel');
      fireEvent.click(h.dugme());
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(h.kontroller()).toEqual([{ yol: 'saglam', isEmriId: 71, operatorId: 3, hurdaNedeniId: 9 }]);
      expect(h.yazilanlar()).toEqual([{ hurdaNedeniId: 9, aciklama: null, surum: 1, hurda: {
        yol: 'saglam', isEmriId: 71, operatorId: 3, gorulen: { saglam: 5, hurda: 1 }, lotlar: ['ORN-L-1'], onaylanan: [{ isEmriId: 72, metin: 'Deneme engel' }] } }]);
    });

    it('etki, ret ve kayıt hatası kişinin önüne kaydırılır; cevapsızken ne eksik olduğu yazar', async () => {
      const kaydirilan: string[] = [];
      Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value(this: Element) { kaydirilan.push(this.textContent ?? ''); } });
      try {
        const h = await pencereAc({ hurdaRetleri: [{ kod: 'CAKISMA', mesaj: 'Deneme ret.' }] });
        expect(h.p.getByText('Hurda nedenini seçin.')).toBeTruthy();
        h.neden();
        expect(h.p.getByText(/Parçanın nasıl sayıldığını seçin/)).toBeTruthy();
        expect(kaydirilan).toEqual([]);
        h.sec(/Sağlam sayıldı/);
        await waitFor(() => expect(kaydirilan.at(-1)).toContain('Yazılınca'));
        fireEvent.click(h.dugme());
        await waitFor(() => expect(kaydirilan.at(-1)).toContain('Deneme ret.'));
      } finally {
        delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      }
    });

    it('kilitli operasyon seçilemez; operasyon değişince cevap ve üreten yeniden sorulur; yazılmış hurda denemesiz bağlanır', async () => {
      const h = await pencereAc();
      h.neden();
      expect(h.p.getByRole<HTMLButtonElement>('button', { name: /OP 60/ }).disabled).toBe(true);
      expect(h.p.queryByRole('button', { name: /Hurdası zaten yazıldı/ })).toBeNull();
      h.sec(/Sağlam sayıldı/);
      h.sec(/OP 50/);
      expect(h.p.getByRole('button', { name: /Sağlam sayıldı/ }).getAttribute('aria-pressed')).toBe('false');
      h.sec(/Hiç sayılmadı/);
      expect(h.p.getByLabelText<HTMLSelectElement>(/Üreten/).value).toBe('');
      expect(h.dugme().disabled).toBe(true);
      h.sec(/Hurdası zaten yazıldı/);
      expect(h.p.queryByLabelText(/Üreten/)).toBeNull();
      fireEvent.click(h.dugme());
      await waitFor(() => expect(h.yazilanlar()).toEqual([{ hurdaNedeniId: 9, aciklama: null, surum: 1, hurda: { yol: 'yazildi', isEmriId: 72 } }]));
    });

    it('sayılardan kesin çıkan cevap seçili gelir; aynı parçanın öteki numarası bağlanır', async () => {
      const h = await pencereAc({ hurda: { operasyonlar: [{ ...HURDA_SECENEKLERI.operasyonlar[0]!, onSecim: 'sayilmadi' }], otekiler: [{ birimId: 40, seriNo: 'ORN-B-00002', opNo: 70 }] } });
      expect(h.p.getByRole('button', { name: /Hiç sayılmadı/ }).getAttribute('aria-pressed')).toBe('true');
      h.neden();
      h.sec(/ORN-B-00002/);
      fireEvent.click(h.dugme());
      await waitFor(() => expect(h.yazilanlar()).toEqual([{ hurdaNedeniId: 9, aciklama: null, surum: 1, hurda: { yol: 'oteki', birimId: 40 } }]));
    });

    it('emre yazılamıyorsa yalnız seri kaydı açıklamayla hurda olur; yazılabilirken bu yol yoktur', async () => {
      const h = await pencereAc({ hurda: { yalnizSeri: 'emir-kapali', secili: null, operasyonlar: [HURDA_SECENEKLERI.operasyonlar[0]!] } });
      expect(h.p.getByText(/Hurda emre yazılamıyor: emir kapalı/)).toBeTruthy();
      expect(h.p.queryByRole('button', { name: /OP 40/ })).toBeNull();
      h.neden();
      expect(h.dugme().disabled).toBe(true);
      expect(h.p.getByText('Açıklama yazın.')).toBeTruthy();
      fireEvent.change(h.p.getByLabelText(/Açıklama/), { target: { value: 'Deneme iade' } });
      fireEvent.click(h.dugme());
      await waitFor(() => expect(h.yazilanlar()).toEqual([{ hurdaNedeniId: 9, aciklama: 'Deneme iade', surum: 1, hurda: { yol: 'yalniz-seri' } }]));
    });

    it('kapalı emirde yazılmış hurda varsa iki yol da sorulur, ön seçim yapılmaz', async () => {
      const h = await pencereAc({ hurda: { yalnizSeri: 'emir-kapali', secili: null } });
      h.neden();
      expect(h.p.getByRole('button', { name: /Yalnız seri kaydı/ }).getAttribute('aria-pressed')).toBe('false');
      expect(h.p.getByText('Hurdanın nereye yazılacağını seçin.')).toBeTruthy();
      expect(h.dugme().disabled).toBe(true);
      h.sec(/OP 50 hurdası zaten yazıldı/);
      fireEvent.click(h.dugme());
      await waitFor(() => expect(h.yazilanlar()).toEqual([{ hurdaNedeniId: 9, aciklama: null, surum: 1, hurda: { yol: 'yazildi', isEmriId: 72 } }]));
    });

    it('deneme reddedilirse neden görünür ve yazılamaz; hiçbir operasyona yazılamıyorsa yalnız seri açılır', async () => {
      const h = await pencereAc({ kontrol: { ret: 'Parça sevk edilmiş.', yalnizSeri: 'yazilamiyor' } });
      expect(h.p.queryByRole('button', { name: /Yalnız seri kaydı/ })).toBeNull();
      h.neden();
      h.sec(/Sağlam sayıldı/);
      expect(await h.p.findByText('Parça sevk edilmiş.')).toBeTruthy();
      expect(h.dugme().disabled).toBe(true);
      expect(h.p.getByRole('button', { name: /Yalnız seri kaydı/ })).toBeTruthy();
    });

    it('sayılar bu arada değiştiyse ret okunur, deneme yenilenir ve pencere açık kalır', async () => {
      const h = await pencereAc({ hurdaRetleri: [{ kod: 'CAKISMA', mesaj: 'Operasyonun sayıları değişti; pencereyi yenileyin.' }] });
      h.neden();
      h.sec(/Sağlam sayıldı/);
      await h.p.findByRole('region', { name: 'Yazılacaklar' });
      fireEvent.click(h.dugme());
      expect(await h.p.findByText(/sayıları değişti/)).toBeTruthy();
      await waitFor(() => expect(h.kontroller()).toHaveLength(2));
    });
  });

  it('genel aramadan gelen seri adresle aranır ve tam eşleşme açılır', async () => {
    const cagrilar = sunucuKur(YONETICI);
    ac(<Izleme />, '/markalama/izleme?seri=ORN-A-00005');
    expect(await screen.findByText('UE-DNM-1')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/markalama/birimler?seriNo=ORN-A-00005')).toBe(true);
  });

  it('geçmişte kişi adı ve hurda nedeni görünür', async () => {
    sunucuKur(YONETICI, 'hurda');
    ac(<Izleme />);
    await serilereGec();
    fireEvent.click(await screen.findByText('ORN-A-00005'));
    expect(await screen.findByText('Neden: H-01 · Deneme hurda')).toBeTruthy();
    expect(screen.getAllByText(/Deneme Kalite/).length).toBe(2);
    expect(screen.getAllByText(/Deneme Operatör/).length).toBe(2);
    expect(screen.getByText('OP 40')).toBeTruthy();
  });

  it('durum yazma yetkisi yoksa komut düğmesi yoktur', async () => {
    sunucuKur(IZLEYICI, 'red');
    ac(<Izleme />);
    await serilereGec();
    fireEvent.click(await screen.findByText('ORN-A-00005'));
    expect(await screen.findByText('UE-DNM-1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Rework$/ })).toBeNull();
  });
});
