import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type {
  Proje, ProjeSiparisKalemleriCevabi, ProjeYonetimiCevabi, SiparisSecenekleriCevabi,
} from '#paylasilan/sozlesme/projeler.ts';
import type { AdimliEmirOzeti, AdimliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ProjeAyrinti } from './ProjeAyrinti.tsx';
import { ProjeFormu } from './ProjeFormu.tsx';

const YAZAR: Kullanici = { id: 1, ad: 'Deneme Planlama', islemler: ['sayfa.projeler', 'projeler.yaz', 'sayfa.uretim-emirleri'] };
const OKUR: Kullanici = { id: 2, ad: 'Deneme Okur', islemler: ['sayfa.projeler'] };

const proje = (ek: Partial<Proje>): Proje => ({
  id: 1, kod: 'ORN.01', ad: 'Deneme projesi', durum: 'aktif', firmaId: 7, firmaAd: 'ORN Müşteri', firmaKodu: null, siparisId: 21, baslangic: null,
  bitis: '2026-11-18', bitisBagli: false, aciklama: null, olusturma: '2026-10-12T09:00:00+03:00', guncelleme: null, surum: 3,
  statu: null, ilerleme: null, ...ek,
});
const KALEMLER = {
  enGecTermin: '2026-11-15',
  siparisler: [{
    id: 21, no: 'SS-2026-0021', termin: '2026-11-15', durum: 'onayli', ana: true, emirli: true,
    kalemler: [
      {
        id: 41, sira: 1, malzemeNo: 5, malzemeKodu: 'ORN-MAMUL-1', malzemeAdi: 'Deneme mil', birim: 'adet', miktar: '100.000',
        termin: '2026-11-15', terminElle: false,
        partiler: [{ id: 1, emirTuru: 'fai', adet: '10.000' }, { id: 2, emirTuru: 'seri', adet: '90.000' }],
      },
      { id: 42, sira: 2, malzemeNo: 6, malzemeKodu: 'ORN-MAMUL-2', malzemeAdi: 'Deneme burç', birim: 'adet', miktar: '20.000', termin: '2026-11-25', terminElle: true, partiler: [] },
    ],
  }],
} satisfies ProjeSiparisKalemleriCevabi;
// 4020 c: ikinci (ek) sipariş; emirsiz, çıkarılabilir.
const EK = {
  id: 22, no: 'SS-2026-0022', termin: '2026-12-20', durum: 'onayli', ana: false, emirli: false,
  kalemler: [{ id: 43, sira: 1, malzemeNo: 7, malzemeKodu: 'ORN-MAMUL-3', malzemeAdi: 'Deneme flanş', birim: 'adet', miktar: '5.000', termin: '2026-12-20', terminElle: false, partiler: [] }],
} satisfies ProjeSiparisKalemleriCevabi['siparisler'][number];
const emir = (id: number, emirNo: string, teslim: string): AdimliEmirOzeti => ({
  id, emirNo, urun: { id: 5, kod: 'ORN-MAMUL-1', ad: 'Deneme mil' }, adet: 10, oncelik: 2, baslangic: null, teslim,
  durum: 'planli', arsiv: false, kaynakRotaRevizyonId: null, adimSayisi: 3, tamamAdim: 0, siradaki: null, aciklama: null, surum: 1,
  acilma: '2026-10-12T09:00:00+03:00', projeId: 1, siparisSatiriId: 41, emirTuru: 'fai',
});
const EMIRLER = { emirler: [emir(11, 'ORN-EMR-11', '2026-11-15'), emir(12, 'ORN-EMR-12', '2026-11-10')] } satisfies AdimliListeCevabi;
const YONETIM = { statu: null, statuGecmisi: [], kilometreTaslari: [], gorevler: [], ilerleme: null, statuler: [], serbestStatu: true, gizliGorevVar: false } satisfies ProjeYonetimiCevabi;
const SIPARISLER = { siparisler: [{ id: 21, no: 'SS-2026-0021', firmaAd: 'ORN Müşteri', termin: '2026-11-15' }] } satisfies SiparisSecenekleriCevabi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(kullanici: Kullanici, ilk: Proje, kalemler: ProjeSiparisKalemleriCevabi = KALEMLER, emirler: AdimliListeCevabi = EMIRLER) {
  let p = ilk;
  const cagrilar: { yontem: string; yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/projeler/1') return json(200, p);
    if (yontem === 'GET' && yol === '/projeler/1/yonetim') return json(200, YONETIM);
    if (yontem === 'GET' && yol === '/projeler/1/siparis-kalemleri') return json(200, kalemler);
    if (yontem === 'GET' && yol === '/adimli-emirler?projeId=1') return json(200, emirler);
    if (yontem === 'GET' && yol.startsWith('/projeler/siparis-secenekleri')) return json(200, SIPARISLER);
    if (yontem === 'POST' && (yol === '/projeler/1/siparisler/ekle' || yol === '/projeler/1/siparisler/22/cikar')) {
      p = { ...p, surum: p.surum + 1 };
      return json(200, p);
    }
    if (yontem === 'POST' && yol === '/projeler/1/bitis-bagla') {
      p = { ...p, bitis: '2026-11-15', bitisBagli: true, surum: p.surum + 1 };
      return json(200, p);
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}

function sar(cocuk: React.ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={['/projeler/1']}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <Routes><Route path="/projeler/:id" element={cocuk} /></Routes>
        </BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Projede sipariş kalemleri (3244)', () => {
  it('kalemler terminleri, partileri ve kalemden açılan emirleriyle görünür; termin dışı teslim işaretlenir', async () => {
    sunucuKur(YAZAR, proje({}));
    sar(<ProjeAyrinti />);
    fireEvent.click(await screen.findByRole('tab', { name: /Siparişler/ }));
    const tablo = await screen.findByRole('table', { name: 'SS-2026-0021 kalemleri' });
    expect(await within(tablo).findByText('10 FAI')).toBeTruthy();
    expect(within(tablo).getByText('90 Seri')).toBeTruthy();
    expect(within(tablo).getByText('Sipariş termini')).toBeTruthy();
    expect(within(tablo).getByText('Elle')).toBeTruthy();
    expect(await within(tablo).findByText('ORN-EMR-11')).toBeTruthy();
    expect(within(tablo).getAllByText('Teslim termin dışı')).toHaveLength(1);
    expect(within(tablo).getByText('Seri')).toBeTruthy();
  });

  it('4763: terminsiz siparişin kalemi "Termin yok" yazar, "Sipariş termini" rozeti çıkmaz', async () => {
    const [s] = KALEMLER.siparisler;
    sunucuKur(YAZAR, proje({ bitis: null, bitisBagli: true }), { enGecTermin: null, siparisler: [{ ...s!, termin: null, kalemler: [{ ...s!.kalemler[0]!, termin: null }] }] }, { emirler: [{ ...EMIRLER.emirler[0]!, teslim: null }] });
    sar(<ProjeAyrinti />);
    fireEvent.click(await screen.findByRole('tab', { name: /Siparişler/ }));
    const tablo = await screen.findByRole('table', { name: 'SS-2026-0021 kalemleri' });
    expect(within(tablo).getByText('Termin yok')).toBeTruthy();
    expect(within(tablo).queryByText('Sipariş termini')).toBeNull();
    expect(await within(tablo).findByText('ORN-EMR-11')).toBeTruthy();
    expect(within(tablo).queryByText('Teslim termin dışı')).toBeNull();
    expect(screen.getByText('termin yok')).toBeTruthy();
  });

  it('4323 D4b: takvimli kalemin teslim satırları Termin sütununda; satıra bağlı parti satırın termininden ölçülür, bağsız farklı teslim işaretlenir', async () => {
    const [k1] = KALEMLER.siparisler[0]!.kalemler;
    const takvim = [{ id: 501, sira: 1, adet: '10.000', termin: '2026-11-05' }, { id: 502, sira: 2, adet: '90.000', termin: '2026-11-15' }];
    const kalemler = { ...KALEMLER, siparisler: [{ ...KALEMLER.siparisler[0]!, kalemler: [{ ...k1!, partiler: [], takvim }] }] } satisfies ProjeSiparisKalemleriCevabi;
    const emirler = { emirler: [
      { ...emir(11, 'ORN-EMR-11', '2026-11-15'), siparisTakvimId: 502 },
      { ...emir(12, 'ORN-EMR-12', '2026-11-05'), siparisTakvimId: 501 },
      { ...emir(13, 'ORN-EMR-13', '2026-11-10'), siparisTakvimId: null },
    ] } satisfies AdimliListeCevabi;
    sunucuKur(YAZAR, proje({}), kalemler, emirler);
    sar(<ProjeAyrinti />);
    fireEvent.click(await screen.findByRole('tab', { name: /Siparişler/ }));
    const tablo = await screen.findByRole('table', { name: 'SS-2026-0021 kalemleri' });
    expect(await within(tablo).findByText('2 teslim')).toBeTruthy();
    expect(within(within(tablo).getByRole('list', { name: 'Kalem 1 teslim takvimi' })).getAllByRole('listitem').map((l) => l.textContent))
      .toEqual(['1. 10 adet · 05.11.2026', '2. 90 adet · 15.11.2026']);
    expect(await within(tablo).findByText('ORN-EMR-13')).toBeTruthy();
    expect(within(tablo).getByText(/teslim 05\.11\.2026 · teslim satırı 1/)).toBeTruthy();
    const disi = within(tablo).getAllByText('Teslim termin dışı');
    expect(disi.map((r) => r.closest('li')?.textContent?.includes('ORN-EMR-13'))).toEqual([true]);
  });

  // 4384: takvimden iki partiye dağıtılan emir kalemin emirlerinde "0 ad" yazmaz; ana emir "2 parti, 100 ad", partiler altında.
  it('4384: dağıtılmış ana emir kalemde "2 parti, 100 ad" yazar; partiler ana emrin altında sıralanır', async () => {
    const [k1] = KALEMLER.siparisler[0]!.kalemler;
    const takvim = [{ id: 501, sira: 1, adet: '10.000', termin: '2026-11-05' }, { id: 502, sira: 2, adet: '90.000', termin: '2026-11-15' }];
    const kalemler = { ...KALEMLER, siparisler: [{ ...KALEMLER.siparisler[0]!, kalemler: [{ ...k1!, partiler: [], takvim }] }] } satisfies ProjeSiparisKalemleriCevabi;
    const parti = (id: number, no: string, adet: number, takvimId: number, teslim: string): AdimliEmirOzeti => ({
      ...emir(id, no, teslim), adet, siparisTakvimId: takvimId, ustKayit: false, partiOzeti: null, parti: { ustEmirId: 20, bolunmeSira: 1, altEmirIdleri: [], birlestigiEmirId: null },
    });
    const emirler = { emirler: [
      parti(21, 'ORN-EMR-20/1', 10, 501, '2026-11-05'),
      { ...emir(20, 'ORN-EMR-20', '2026-11-15'), adet: 0, ustKayit: true, partiOzeti: { parti: 2, adet: 100 } },
      parti(22, 'ORN-EMR-20/2', 90, 502, '2026-11-15'),
    ] } satisfies AdimliListeCevabi;
    sunucuKur(YAZAR, proje({}), kalemler, emirler);
    sar(<ProjeAyrinti />);
    fireEvent.click(await screen.findByRole('tab', { name: /Siparişler/ }));
    const tablo = await screen.findByRole('table', { name: 'SS-2026-0021 kalemleri' });
    await within(tablo).findByText('ORN-EMR-20');
    const satirlar = within(tablo).getAllByRole('listitem').filter((l) => l.textContent?.includes('ORN-EMR-'));
    expect(satirlar.map((l) => within(l).getByRole('link').textContent)).toEqual(['ORN-EMR-20', 'ORN-EMR-20/1', 'ORN-EMR-20/2']);
    expect(satirlar[0]!.textContent).toContain('2 parti, 100 ad · teslim 15.11.2026');
    expect(satirlar.some((l) => /(^|\D)0 ad ·/.test(l.textContent ?? ''))).toBe(false);
  });

  it('elle değişmiş bitiş "Siparişe bağla" ile termine bağlanır; okuyan bağlayamaz', async () => {
    const cagrilar = sunucuKur(YAZAR, proje({}));
    sar(<ProjeAyrinti />);
    fireEvent.click(await screen.findByRole('tab', { name: /Siparişler/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Siparişe bağla/ }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST' && c.yol === '/projeler/1/bitis-bagla')).toBe(true); });
    expect(cagrilar.find((c) => c.yol === '/projeler/1/bitis-bagla')?.govde).toEqual({ surum: 3 });
    expect(await screen.findByText('Sipariş terminine bağlı')).toBeTruthy();
    cleanup();
    sunucuKur(OKUR, proje({}));
    sar(<ProjeAyrinti />);
    fireEvent.click(await screen.findByRole('tab', { name: /Siparişler/ }));
    await screen.findByRole('table', { name: 'SS-2026-0021 kalemleri' });
    expect(screen.queryByRole('button', { name: /Siparişe bağla/ })).toBeNull();
    expect(screen.queryByText('ORN-EMR-11')).toBeNull();
  });

  it('siparişsiz projede Siparişler sekmesi yalnız yazana (sipariş eklemek için); okuyanda yok', async () => {
    sunucuKur(OKUR, proje({ siparisId: null }));
    sar(<ProjeAyrinti />);
    await screen.findByRole('tab', { name: /Özet/ });
    expect(screen.queryByRole('tab', { name: /Siparişler/ })).toBeNull();
    cleanup();
    sunucuKur(YAZAR, proje({ siparisId: null }), { enGecTermin: null, siparisler: [] });
    sar(<ProjeAyrinti />);
    fireEvent.click(await screen.findByRole('tab', { name: /Siparişler/ }));
    expect(await screen.findByText('Bu projeye bağlı sipariş yok.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Sipariş ekle/ })).toBeTruthy();
  });

  it('4020 c: siparişler ana önde gruplu; ek sipariş eklenir ve çıkarılır; ana ve emirli sipariş çıkmaz', async () => {
    const cagrilar = sunucuKur(YAZAR, proje({}), { enGecTermin: '2026-12-20', siparisler: [...KALEMLER.siparisler, EK] });
    sar(<ProjeAyrinti />);
    fireEvent.click(await screen.findByRole('tab', { name: /Siparişler/ }));
    const ana = await screen.findByRole('region', { name: 'Sipariş SS-2026-0021' });
    const ek = screen.getByRole('region', { name: 'Sipariş SS-2026-0022' });
    expect(within(ana).getByText('Ana sipariş')).toBeTruthy();
    expect(within(ana).queryByRole('button', { name: /Çıkar/ })).toBeNull();
    // Emri olan sipariş çıkmaz; neden düğme yerine yazıyla.
    expect(within(ana).queryByText('Emri var, çıkarılamaz')).toBeNull();
    expect(screen.getByText(/En geç termin 20\.12\.2026/)).toBeTruthy();
    expect(within(ek).getByText('ORN-MAMUL-3 · Deneme flanş')).toBeTruthy();
    fireEvent.click(within(ek).getByRole('button', { name: /Çıkar/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Çıkar' }));
    await waitFor(() => { expect(cagrilar.find((c) => c.yol === '/projeler/1/siparisler/22/cikar')?.govde).toEqual({ surum: 3 }); });
    fireEvent.click(screen.getByRole('button', { name: /Sipariş ekle/ }));
    const secim = await screen.findByLabelText(/^Sipariş/, { selector: 'select' });
    await waitFor(() => { expect(cagrilar.some((c) => c.yol.startsWith('/projeler/siparis-secenekleri') && c.yol.includes('firmaId=7') && c.yol.includes('bagsiz=1'))).toBe(true); });
    // Projeye bağlı sipariş seçicide yok.
    expect(within(secim).queryByText(/SS-2026-0021/)).toBeNull();
  });

  it('yeni projede sipariş seçilince bitiş sipariş termininden dolar', async () => {
    sunucuKur(YAZAR, proje({}));
    sar(<ProjeFormu proje={null} kapat={() => {}} />);
    fireEvent.change(await screen.findByLabelText(/^Kategori/, { selector: 'select' }), { target: { value: 'PRJ' } });
    const secim = await screen.findByLabelText(/^Sipariş/, { selector: 'select' });
    await within(secim).findByText(/SS-2026-0021/);
    fireEvent.change(secim, { target: { value: '21' } });
    expect((screen.getByLabelText('Bitiş') as HTMLInputElement).value).toBe('2026-11-15');
    expect(screen.getByText('Sipariş termininden; termin değişince bitiş de değişir.')).toBeTruthy();
  });
});
