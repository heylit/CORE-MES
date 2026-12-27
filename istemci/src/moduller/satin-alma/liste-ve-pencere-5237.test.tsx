import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { kirliAdlar } from '../../ortak/rota/kaydedilmemis-is.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { S } from './merkez/store.ts';
import { openModal } from './merkez/ui.ts';
import { render as merkezCiz } from './merkez/views.ts';
import { rotalar } from './rotalar.tsx';
import { ORNEK_LISTE } from './tedarikciler/ornek.ts';

// 5237: satın alma listelerinin araması adreste durur; merkezin kendi penceresi yazılanı sormadan silmez. Kişi ve firma uydurmadır.
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
const K1 = '00000000-0000-4000-8000-000000523701';
const talep = (no: number, baslik: string): Talep => ({
  id: `00000000-0000-4000-8000-00000052371${String(no)}`, no: `ST-ORN-${String(no)}`, baslik, birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN Kişi', teslimYontemi: null,
  uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: K1, katalogId: null, ad: 'ORN-RULMAN', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
  teklifIstekleri: [{ firmaId: 3, gonderimTarihi: '2026-12-01', sonCevapTarihi: '2099-01-01' }], teklifler: [], karar: null,
  onaylar: [], hareketler: [], senaryolar: [], surum: 3, olusturma: '2026-12-01T08:00:00.000Z', guncelleme: '2026-12-06T08:00:00.000Z',
} as unknown as Talep);
const ACILIS: AcilisCevabi = {
  kullanici: { id: 7, ad: 'Deneme Alıcı' }, talepler: [talep(1, 'ORN birinci alım'), talep(2, 'ORN ikinci alım')], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 3, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};
const CEVAPLAR: Record<string, unknown> = {
  '/satin-alma-acilis': ACILIS, '/satin-alma-onayli-liste': ORNEK_LISTE, '/satin-alma-dis-operasyonlar': { hazir: true, operasyonlar: [], partiOperasyonlari: [] },
  '/satin-alma-kg-fiyatlari': { fiyatlar: [], fiyatsizKaliteler: [], stokDegeri: null }, '/satin-alma-taleplerim': { talepler: [] },
};
const ISLEMLER = ['sayfa.satin-alma', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.fiyat-oku', 'satin-alma.talep-ac'];

function ac(adres: string) {
  window.history.replaceState(null, '', adres);
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(anahtarlar.oturum, { id: 7, ad: 'Deneme Alıcı', islemler: ISLEMLER } as unknown as Kullanici);
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <BrowserRouter><Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes></BrowserRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = String(a).replace('/api', '').split('?')[0]!;
    if (yol === '/oturum') return json({ kullanici: { id: 7, ad: 'Deneme Alıcı', islemler: ISLEMLER } });
    const govde = CEVAPLAR[yol];
    return govde === undefined ? json({ hata: 'yok' }, 404) : json(govde);
  }));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  S.requests = {};
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ''; window.history.replaceState(null, '', '/'); });

const kutu = (ad: string) => screen.findByRole<HTMLInputElement>('searchbox', { name: ad });
const sorgu = () => new URLSearchParams(window.location.search);
const LISTELER: [string, string, string][] = [
  ['/satin-alma/talepler', 'Ara', 'ara'], ['/satin-alma/teklifler', 'Tekliflerde ara', 'ara'], ['/satin-alma/siparisler', 'Siparişlerde ara', 'ara'],
  ['/satin-alma/malzemeler', 'Malzeme ara', 'ara'], ['/satin-alma/malzemeler?bolum=kg', 'Kalitelerde ara', 'ara'], ['/satin-alma/tedarikciler', 'Tedarikçi ara', 'ara'],
  ['/satin-alma/tedarikciler?sekme=onayli', 'Firma ara', 'onayli-ara'], ['/satin-alma/dis-operasyonlar', 'Dış operasyonlarda ara', 'ara'],
];

describe('5237: satın alma listelerinde arama adreste durur', () => {
  it.each(LISTELER)('%s: adresteki arama kutuda; yazınca adres değişir, geçmişe adım eklenmez, merkezin çizimi düşürmez', async (yol, ad, param) => {
    ac(`${yol}${yol.includes('?') ? '&' : '?'}${param}=ORN`);
    const k = await kutu(ad);
    expect(k.value).toBe('ORN');
    const adim = window.history.length;
    fireEvent.change(k, { target: { value: 'ORN ikinci' } });
    await waitFor(() => { expect(sorgu().get(param)).toBe('ORN ikinci'); });
    // Merkezin çizdiği listede 30 saniyede bir yenileme bu çizimi yapar.
    if (document.querySelector('[data-sa-merkez]')) act(() => { merkezCiz(); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    expect(sorgu().get(param)).toBe('ORN ikinci');
    expect((await kutu(ad)).value).toBe('ORN ikinci');
    fireEvent.change(await kutu(ad), { target: { value: '' } });
    await waitFor(() => { expect(sorgu().has(param)).toBe(false); });
    expect(window.history.length).toBe(adim);
  });

  it('Teklifler: talebi açıp geri dönünce arama ve liste süzülü kalır; başka sayfadan gelince boştur', async () => {
    ac('/satin-alma/teklifler');
    fireEvent.change(await kutu('Tekliflerde ara'), { target: { value: 'ikinci' } });
    const satirlar = () => screen.queryAllByRole('row').filter((r) => (r.textContent ?? '').includes('ST-ORN-'));
    await waitFor(() => { expect(satirlar()).toHaveLength(1); });
    fireEvent.click(within(satirlar()[0]!).getByText('ST-ORN-2'));
    await waitFor(() => { expect(sorgu().get('talep')).toBe(talep(2, '').id); });
    fireEvent.click(await screen.findByRole('button', { name: 'Tekliflere dön' }));
    await waitFor(() => { expect(sorgu().get('ara')).toBe('ikinci'); });
    expect((await kutu('Tekliflerde ara')).value).toBe('ikinci');
    expect(satirlar()).toHaveLength(1);
    cleanup();
    ac('/satin-alma/teklifler');
    expect((await kutu('Tekliflerde ara')).value).toBe('');
  });

  it.each([['/satin-alma/siparisler', 'satin-alma-siparisi', 'Siparişlere dön', 'Siparişlerde ara'], ['/satin-alma/talepler', 'satin-alma-talebi', 'Taleplere dön', 'Ara']])(
    '%s: bekleyen Logo belgesinden listeye dönünce arama durur', async (yol, tur, dugme, ad) => {
      CEVAPLAR[`/logo/ayna/${tur}/701/belge`] = { siparisId: null, talepId: null, belge: null };
      ac(`${yol}?ara=ORN&logo=701`);
      fireEvent.click(await screen.findByRole('button', { name: dugme }));
      expect((await kutu(ad)).value).toBe('ORN');
      expect(window.location.search).toBe('?ara=ORN');
    });

  it('Onaylı liste: tablonun ve firma × kategori görünümünün araması ayrıdır; Tedarikçiler sekmesinin araması ikisine de geçmez', async () => {
    ac('/satin-alma/tedarikciler?sekme=onayli&ara=ORN');
    fireEvent.change(await kutu('Firma ara'), { target: { value: 'tablo' } });
    await waitFor(() => { expect(sorgu().get('onayli-ara')).toBe('tablo'); });
    fireEvent.click(screen.getByRole('tab', { name: 'Firma × kategori' }));
    const matris = await screen.findByLabelText<HTMLInputElement>('Firma ara');
    expect(matris.value).toBe('');
    fireEvent.change(matris, { target: { value: 'matris' } });
    await waitFor(() => { expect(sorgu().get('matris-ara')).toBe('matris'); });
    expect([sorgu().get('ara'), sorgu().get('onayli-ara'), sorgu().get('sekme')]).toEqual(['ORN', 'tablo', 'onayli']);
  });
});

// Pencereler merkezin DOM'unda, soru React'tadır; sayfa uygulamadaki gibi açılır.
describe('5237: merkezin penceresi yazılanı sormadan silmez', () => {
  const ICERIK = '<div class="mh"><h2>ORN form</h2></div><div class="mb"><label>Not<textarea id="orn-not">eski</textarea></label></div><div class="mf"><button data-act="close">Vazgeç</button><button data-act="close">Kapat</button></div>';
  const pencere = () => screen.queryByRole('dialog', { name: 'ORN form' });
  const soru = () => screen.queryByRole('dialog', { name: 'Yazdıklarınız kaydedilmedi' });
  const not = () => screen.getByLabelText<HTMLTextAreaElement>('Not');
  const formAc = async () => {
    ac('/satin-alma/tedarikciler');
    await kutu('Tedarikçi ara');
    act(() => { openModal(ICERIK, true); });
  };
  const yaz = (deger: string) => { not().focus(); fireEvent.input(not(), { target: { value: deger } }); };
  const YOLLAR: [string, () => void][] = [
    ['Esc', () => { fireEvent.keyDown(not(), { key: 'Escape' }); }],
    ['çarpı', () => { fireEvent.click(within(pencere()!).getAllByRole('button', { name: 'Kapat' })[0]!); }],
    ['alttaki "Kapat"', () => { fireEvent.click(within(pencere()!).getAllByRole('button', { name: 'Kapat' })[1]!); }],
    ['perde', () => { fireEvent.click(pencere()!.closest('.tc-perde')!); }],
  ];

  it.each(YOLLAR)('%s: yazılmamışsa hemen kapanır; yazılmışsa sorar, "Yazmaya dön" yazıyı korur, "Kaydetmeden çık" kapatır', async (_ad, bas) => {
    await formAc();
    bas();
    expect(pencere()).toBeNull();
    act(() => { openModal(ICERIK, true); });
    yaz('yeni not');
    expect(kirliAdlar()).toEqual(['ORN form']);
    bas();
    expect(soru()).toBeTruthy();
    fireEvent.click(within(soru()!).getByRole('button', { name: 'Yazmaya dön' }));
    expect([soru(), not().value]).toEqual([null, 'yeni not']);
    bas();
    // Sorunun üstünde Esc yalnız soruyu kapatır.
    fireEvent.keyDown(within(soru()!).getByRole('button', { name: 'Yazmaya dön' }), { key: 'Escape' });
    expect([soru(), not().value]).toEqual([null, 'yeni not']);
    bas();
    fireEvent.click(within(soru()!).getByRole('button', { name: 'Kaydetmeden çık' }));
    expect([soru(), pencere(), kirliAdlar()]).toEqual([null, null, []]);
  });

  it('"Vazgeç" sormadan kapatır; yazıp geri silmek yazı sayılmaz; sonraki pencere temiz başlar', async () => {
    await formAc();
    yaz('yeni not');
    fireEvent.click(within(pencere()!).getByRole('button', { name: 'Vazgeç' }));
    expect([soru(), pencere()]).toEqual([null, null]);
    act(() => { openModal(ICERIK, true); });
    yaz('yeni not');
    yaz('eski');
    YOLLAR[0]![1]();
    expect([soru(), pencere()]).toEqual([null, null]);
    act(() => { openModal(ICERIK, true); });
    yaz('yeni not');
    // Pencere kapanmadan yerine başkası açılır (formdaki "Sil" gibi).
    act(() => { openModal(ICERIK, true); });
    expect(kirliAdlar()).toEqual([]);
    YOLLAR[1]![1]();
    expect([soru(), pencere()]).toEqual([null, null]);
  });
});
