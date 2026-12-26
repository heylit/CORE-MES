import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { SatinAlmaFasonPlani, SatinAlmaMalzemePlani } from '../../disari.ts';
import { SATIN_ALMA_CALISMASI } from './SatinAlmaPlanlari.tsx';
import { planAni } from '../test-saati.ts';

// 546 a: sayfalar sunucunun daraltılmış çalışmasıyla (satin-alma-gorunumu.ts beyaz listesi) planlama görünümünü yazmasız çizer. Çalışmalar
// planlama testlerinin örneklerinin daraltılmış halidir: müşteri, fiyat, tezgâh ve personel yoktur. Veri uydurmadır.
const G = 24;
const bugun = new Date().toISOString().slice(0, 10);

const fasonCalismasi = {
  surum: 2, dataVer: 1, plan: {
    dataVer: 1,
    ops: { 'S1.10': { id: 'S1.10', job: 'S1', S: 8, C: 10 }, 'S1.20': { id: 'S1.20', job: 'S1', S: 10, C: 58, fas: 1, m: '@F1' } },
    J: { S1: { C: 58 } },
  },
  olaylar: [], emirDurumu: { orders: [], opStatus: {} },
  D: {
    meta: { baslangic: '2026-01-05' },
    vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00', molalar: [] }],
    calismaGunleri: { pzt: ['V1'], sal: ['V1'], car: ['V1'], per: ['V1'], cum: ['V1'], cmt: [], paz: [] }, tatiller: [],
    urunler: [{ id: 'U1', rota: [{ k: '10' }, { k: '20', bag: [['10']] }] }],
    siparisler: [{ id: 'S1', no: 'DN-0001-26-01-001', urun: 'U1', adet: 2, termin: '2026-01-09 16:00', malzeme: [{ kod: 'M1', miktar: 1.5 }] }],
    malzemeler: [{ kod: 'M1', ad: 'Deneme çubuk', birim: 'kg', stok: 100 }],
    satinalma: [], tedarikciler: [], fasoncular: [{ id: 'F1', ad: 'Deneme kaplama', sureGun: 2, kapasite: 1 }],
    fasonTermin: {}, fasonRef: {}, opAdet: {}, tezgahlar: [], personel: [],
  },
};

const malzemeCalismasi = {
  surum: 2, dataVer: 1, olaylar: [], emirDurumu: { orders: [], opStatus: {} },
  plan: { dataVer: 1, ops: { 'E-1.10': { job: 'E-1', S: 5 * G, C: 6 * G, done: 0 } }, J: {} },
  D: {
    meta: { baslangic: bugun },
    siparisler: [{ id: 'E-1', no: 'DN-0002-26-01-002', urun: 'U1', adet: 10, termin: null, malzeme: [{ kod: 'M-1', miktar: 2 }] }],
    urunler: [{ id: 'U1', rota: [] }],
    malzemeler: [{ kod: 'M-1', ad: 'Deneme cubuk', birim: 'kg', stok: 5, tedarikGun: 2, muayeneGun: 0 }],
    satinalma: [{ kod: 'M-1', miktar: 3, gelis: '2099-01-01 08:00', tedarikci: 'T1' }],
    tedarikciler: [{ id: 'T1', ad: 'Deneme Tedarik' }], fasoncular: [], tezgahlar: [], personel: [],
  },
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucu(calisma: unknown, durum = 200, ek: Record<string, unknown> = {}): string[] {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    istekler.push(`${istek?.method ?? 'GET'} ${yol}`);
    if (yol === SATIN_ALMA_CALISMASI) return durum === 200 ? json(200, { calisma, surum: 7 }) : json(durum, { hata: 'YETKISIZ', mesaj: 'Yetkiniz yok.' });
    const cevap = ek[yol.split('?')[0]!];
    if (cevap !== undefined) return json(200, cevap);
    // Satın alma rolü stok uçlarını okuyamayabilir: sayfa planın kopyasına düşer.
    return json(403, { hata: 'YETKISIZ', mesaj: 'Yetkiniz yok.' });
  }));
  return istekler;
}

// Oturum okunamaz (uç reddeder): termin yazma yetkisi görünmez.
const ciz = (ekran: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <BildirimSaglayici><MemoryRouter>{ekran}</MemoryRouter></BildirimSaglayici>
  </QueryClientProvider>,
);
const BEKLE = { timeout: 10000 };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Satın Alma menüsünün plan sayfaları (546 a)', () => {
  it('fason planı daraltılmış çalışmayla planlamadaki hesabı verir; termin girişi ve planlamaya geçiş yoktur', async () => {
    // Ekranın şimdisi gerçek saattir; uydurma çalışmanın başlangıç günü 07:00'ına sabitlenir.
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(planAni(fasonCalismasi as unknown as Parameters<typeof planAni>[0]));
    const istekler = sunucu(fasonCalismasi);
    ciz(<SatinAlmaFasonPlani />);
    expect(await screen.findByRole('group', { name: 'Fasoncu × gün, kapasite ve gecikme' }, BEKLE)).toBeTruthy();
    expect(document.querySelector('.tc-pyk-durum')?.textContent).toContain('1 fason işinden 0 tanesi siparişi geciktiriyor, 1 tanesinin dönüş tarihi girilmedi');
    fireEvent.click(screen.getByRole('button', { name: /^Deneme kaplama, 05\.01 Pzt: 1 iş fasoncuda/ }));
    const acilim = screen.getByRole('region', { name: 'Deneme kaplama · 05.01 Pzt' });
    expect(within(acilim).queryByLabelText(/Dönüş günü/)).toBeNull();
    expect(within(acilim).queryByText(/Kokpit'te$/)).toBeNull();
    // 2717: emir no sunucunun çalışmasında siparişle gelir; adım adı tam no yazar.
    expect(within(acilim).getByText(/DN-0001-26-01-001\.20 /)).toBeTruthy();
    expect(within(acilim).queryByText(/\bS1\.20\b/)).toBeNull();
    fireEvent.click(screen.getByText('Tüm satırlar'));
    expect(screen.queryByLabelText('S1.20 fason dönüş termini')).toBeNull();
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
  }, 30000);

  it('malzeme planı tutarsız çizilir; stok okunamazsa planın kopyası kullanılır', async () => {
    const istekler = sunucu(malzemeCalismasi);
    ciz(<SatinAlmaMalzemePlani />);
    expect(await screen.findByText(/planın kendi kopyası kullanılıyor/, {}, BEKLE)).toBeTruthy();
    // 3666: sayfa Matris açılır (tutar yok); Satın Alma'da Kokpit yoktur.
    const matris = screen.getByRole('table', { name: 'Günlük tüketim' });
    expect(within(matris).getByText('Deneme cubuk')).toBeTruthy();
    expect(within(matris).queryByText(/ TL$/)).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Görünüm' })).getByRole('button', { name: 'Liste' }));
    // 3537 a: aynı görünümün Listesi; Satın Alma'da Kokpit yoktur, emir düğmesi çizilmez; termin yazmayan kişide termin kutusu yoktur.
    const tablo = screen.getByRole('table', { name: 'Malzemeler' });
    expect(within(tablo).getByText('M-1')).toBeTruthy();
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).not.toContain('Tutar');
    fireEvent.click(within(tablo).getByRole('button', { name: /^M-1/ }));
    expect(screen.getAllByText('DN-0002-26-01-002', { exact: false }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Kokpit'te aç/ })).toBeNull();
    expect(screen.queryByLabelText('M-1 tedarik termini')).toBeNull();
    expect(screen.queryByText(/ TL$/)).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Görünüm' })).getByRole('button', { name: 'Bütçe' }));
    expect((screen.getByRole('button', { name: 'Hesapla' }) as HTMLButtonElement).disabled).toBe(true);
    localStorage.removeItem('tmi.malzplan.gorunum');
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
  }, 30000);

  it('5195: açık siparişi okuyamayan satın almacıda miktar işe verileni düşer, toplu talep çizilir; verilen de okunamazsa uyarı yazar', async () => {
    const uclar = {
      '/oturum': { kullanici: { id: 1, ad: 'Deneme', kullaniciAdi: 'deneme', roller: [], islemler: ['satin-alma.talep-ac'] } },
      '/stok/malzemeler': { satirlar: [{ malzemeId: 7, ad: 'Deneme cubuk', stokKodu: 'ORN-7', birim: 'kg', serbest: '1' }], toplam: 1, sayfa: 1, sayfaBoyu: 200 },
      '/satin-alma-tedarik-terminleri': { takip: [] },
    };
    const D = malzemeCalismasi.D;
    // İhtiyaç 20, 8'i işe verildi, stokta 1 var, 3 yolda: eksik 8. Verilen düşülmezse 16 çıkar.
    const calisma = {
      ...malzemeCalismasi, plan: { ...malzemeCalismasi.plan, ops: { '1.10': { job: '1', S: 5 * G, C: 6 * G, done: 0 } } },
      D: { ...D, siparisler: [{ ...D.siparisler[0]!, id: '1', malzeme: [{ kod: '7', miktar: 2 }] }], malzemeler: [{ ...D.malzemeler[0]!, kod: '7' }], satinalma: [{ ...D.satinalma[0]!, kod: '7' }] },
    };
    sunucu(calisma, 200, { ...uclar, '/plan/malzeme-kalani': { emirler: { 1: [{ kod: '7', dugum: null, opNo: 10, kalan: 12 }] }, stok: { 7: { serbest: 1, yolda: 0 } } } });
    ciz(<SatinAlmaMalzemePlani />);
    expect(await screen.findByRole('region', { name: 'Toplu talep' }, BEKLE)).toBeTruthy();
    expect(screen.getAllByText('eksik 8 kg').length).toBeGreaterThan(0);
    expect(screen.getByText('Açık satın alma siparişleri planın kaydındandır.')).toBeTruthy();
    expect(screen.queryByText(/miktar fazla olabilir/)).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    sunucu(calisma, 200, uclar);
    ciz(<SatinAlmaMalzemePlani />);
    expect(await screen.findByText(/miktar fazla olabilir/, {}, BEKLE)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Toplu talep' })).toBeNull();
  }, 30000);

  it('uç reddederse hata ve yeniden dene görünür; çalışma yoksa plansız hal çizilir', async () => {
    sunucu(null, 403);
    ciz(<SatinAlmaMalzemePlani />);
    expect(within(await screen.findByRole('alert', {}, BEKLE)).getByRole('button', { name: 'Yeniden dene' })).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    sunucu(null);
    ciz(<SatinAlmaFasonPlani />);
    expect(await screen.findByText(/Plan kurulunca fasona giden işler/, {}, BEKLE)).toBeTruthy();
  }, 30000);
});
