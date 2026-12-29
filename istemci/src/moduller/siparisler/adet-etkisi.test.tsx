import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type {
  AdetEtkisi, OdemeSecenekleriCevabi, SiparisAyrintisi, SiparisBirimleriCevabi, SiparisRevizyonGovdesi, SiparisRevizyonlariCevabi,
} from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { SiparisSurumleri } from './SiparisSurumleri.tsx';

// 4895: onaylı siparişte adet değişikliği; etkisi kaydetmeden önce sorulur. Veriler ORN- örnektir.
const ONAYCI: Kullanici = { id: 3, ad: 'Deneme Yonetici', islemler: ['sayfa.siparisler', 'siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku', 'siparisler.onayla'] };
type Kalem = SiparisAyrintisi['satirlar'][number];
const kalem = (degisen: Partial<Kalem> = {}): Kalem => ({
  id: 50, sira: 1, malzemeNo: 31, malzemeKodu: 'ORN-PRC-1001', malzemeAdi: 'ORN Flans', aciklamalar: [], birim: 'adet', miktar: '20.000', birimFiyat: '10.0000',
  tutar: '200.00', termin: null, aciklama: null, partiler: [], teslimTakvimi: [], karsilama: 'uret', emreBagli: true, revizyon: null, eskiRevizyonGerekcesi: null,
  siparisBirimi: null, ...degisen,
});
const siparis = (...satirlar: Kalem[]): SiparisAyrintisi => ({
  id: 5, no: 'SS-2026-0005', durum: 'onayli', firmaId: 7, firmaAd: 'ORN Musteri A', firmaKodu: null, musteriSiparisNo: null,
  siparisTarihi: '2026-12-01', termin: '2027-01-20', paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null,
  araToplam: '200.00', kdvTutari: '40.00', genelToplam: '240.00', iptalNedeni: null,
  olusturma: '2026-12-01T09:00:00+03:00', guncelleme: null, onayZamani: '2026-12-02T09:00:00+03:00', surum: 3, arsiv: null, topluYukleme: false, logoBaglanacak: false,
  satirlar,
});
const OZET = 'a'.repeat(64);
const etki = (degisen: Partial<AdetEtkisi['kalemler'][number]> = {}, ozet = OZET): AdetEtkisi => ({
  ozet, uyarilar: [],
  kalemler: [{
    satirId: 50, sira: 1, malzemeKodu: 'ORN-PRC-1001', malzemeAdi: 'ORN Flans', birim: 'adet', eski: 20, yeni: 30, sevkEdilen: 8,
    emirler: [
      { no: 'EM-2026-00001', tur: 'seri', islem: 'buyur', eski: 12, yeni: 15, rota: null },
      { no: null, tur: 'seri', islem: 'yeni', eski: null, yeni: 7, rota: 'Standart' },
    ],
    notlar: ['ORN not.'], ...degisen,
  }],
});
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const etkiCevabi = (e: AdetEtkisi) => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Etkisini onaylayın.', ayrinti: { adetEtkisi: e } } satisfies HataGovdesi);

function kur(s: SiparisAyrintisi, cevap: (g: SiparisRevizyonGovdesi, kacinci: number) => Response, revizyonlar: SiparisRevizyonlariCevabi['revizyonlar'] = []) {
  const yazmalar: SiparisRevizyonGovdesi[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici: ONAYCI } satisfies OturumCevabi);
    if (secenek?.method === 'POST' && yol === '/siparisler/5/yeni-surum') {
      yazmalar.push(JSON.parse(String(secenek.body)) as SiparisRevizyonGovdesi);
      return cevap(yazmalar.at(-1)!, yazmalar.length);
    }
    if (yol === '/siparisler/siparis-birimleri') return json(200, { birimler: [], temelBirimler: ['adet'] } satisfies SiparisBirimleriCevabi);
    if (yol === '/siparisler/odeme-secenekleri') return json(200, { secenekler: [] } satisfies OdemeSecenekleriCevabi);
    if (yol === '/siparisler/5') return json(200, s);
    if (yol === '/siparisler/5/surumler') return json(200, { revizyonlar } satisfies SiparisRevizyonlariCevabi);
    // Ekran yalnız kalemin kimliğini ve sevk edilenini okur.
    if (yol === '/akis/siparisler/5') return json(200, { kalemler: s.satirlar.map((k) => ({ id: k.id, sevkEdilen: 8 })) });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={['/siparisler/5/yeni-surum']}>
          <Routes>
            {rotalar.map((r) => <Route key={r.yol} path={r.yol} element={r.yol === '/siparisler/:id' ? <p>Sipariş sayfası</p> : <r.ekran />} />)}
          </Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return { yazmalar, istemci };
}
const alan = (ad: RegExp) => screen.getByLabelText(ad) as HTMLInputElement;
const yaz = (ad: RegExp, value: string) => fireEvent.change(alan(ad), { target: { value } });
const kaydet = () => fireEvent.click(screen.getByRole('button', { name: /^Yeni sürümü kaydet/ }));
async function ac() {
  await screen.findByRole('heading', { name: 'Yeni sürüm: SS-2026-0005' });
  yaz(/^Neden değişti/, 'Deneme adet artisi');
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4895: onaylı siparişte adet değişikliği', () => {
  it('A43: sevk edilen alanın altında; kaydedince etki kalem kalem sorulur, onay aynı isteği özetle yollar', async () => {
    const s = siparis(kalem());
    const { yazmalar } = kur(s, (_g, n) => (n === 1 ? etkiCevabi(etki()) : json(200, { ...s, surum: 4 })));
    await ac();
    expect(await screen.findByText('Sevk edilen 8 adet')).toBeTruthy();
    yaz(/^Kalem 1 miktar/, '30');
    kaydet();
    const p = within(await screen.findByRole('dialog', { name: 'Sipariş adedi değişiyor' }));
    const k = p.getByRole('listitem', { name: 'Kalem 1' });
    expect(k.textContent).toContain('20 yerine 30 adet · sevk edilen 8');
    expect(k.textContent).toContain('EM-2026-00001 12 yerine 15 adet olur.');
    expect(k.textContent).toContain('7 adetlik yeni Seri emri açılır. Rota: Standart.');
    expect(within(k).getByText('ORN not.')).toBeTruthy();
    expect(yazmalar[0]).not.toHaveProperty('adetOnayi');
    fireEvent.click(p.getByRole('button', { name: 'Onayla ve kaydet' }));
    expect(await screen.findByText('Sipariş sayfası')).toBeTruthy();
    expect(yazmalar).toHaveLength(2);
    expect(yazmalar[1]).toEqual({ ...yazmalar[0], adetOnayi: OZET });
    expect(yazmalar[1]).toMatchObject({ surum: 3, gerekce: 'Deneme adet artisi', satirlar: [{ id: 50, miktar: '30' }] });
  });

  it('A43: "Vazgeç" hiçbir şey yazmaz, formu ve yazılanı bozmaz; yeniden kaydedince yine sorulur', async () => {
    const { yazmalar } = kur(siparis(kalem()), () => etkiCevabi(etki()));
    await ac();
    yaz(/^Kalem 1 miktar/, '30');
    kaydet();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect([alan(/^Kalem 1 miktar/).value, alan(/^Neden değişti/).value]).toEqual(['30', 'Deneme adet artisi']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(yazmalar).toHaveLength(1);
    await waitFor(() => expect((screen.getByRole('button', { name: /^Yeni sürümü kaydet/ }) as HTMLButtonElement).disabled).toBe(false));
    kaydet();
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(yazmalar[1]).not.toHaveProperty('adetOnayi');
  });

  it('A39: onaylarken karar değiştiyse yeni hâli sorulur ve ikinci onay yeni özetle gider', async () => {
    const s = siparis(kalem());
    const yeniOzet = 'b'.repeat(64);
    const { yazmalar } = kur(s, (g) => (g.adetOnayi === undefined ? etkiCevabi(etki())
      : g.adetOnayi === OZET ? etkiCevabi(etki({ emirler: [{ no: 'EM-2026-00001', tur: 'seri', islem: 'iptal', eski: 12, yeni: 0, rota: null }] }, yeniOzet)) : json(200, { ...s, surum: 4 })));
    await ac();
    yaz(/^Kalem 1 miktar/, '30');
    kaydet();
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla ve kaydet' }));
    expect(await screen.findByText(/Siz bakarken üretim ya da sevk değişti/)).toBeTruthy();
    expect(screen.getByText(/12 adetlik emir iptal olur\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Onayla ve kaydet' }));
    expect(await screen.findByText('Sipariş sayfası')).toBeTruthy();
    expect(yazmalar.map((g) => g.adetOnayi)).toEqual([undefined, OZET, yeniOzet]);
  });

  it('A5: sevk edilenin altı pencere açmadan miktar alanında yazar', async () => {
    kur(siparis(kalem()), () => json(400, { kod: 'DOGRULAMA', mesaj: 'En az 8 olabilir: 8 adet sevk edildi.', alan: 'satirlar.0.miktar' } satisfies HataGovdesi));
    await ac();
    yaz(/^Kalem 1 miktar/, '5');
    kaydet();
    expect(await screen.findByText('En az 8 olabilir: 8 adet sevk edildi.')).toBeTruthy();
    expect(alan(/^Kalem 1 miktar/).getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('partili kalemde parti adetleri açılır, toplam tutmadan gitmez; türü ve rotası değişmez', async () => {
    const s = siparis(kalem({ miktar: '21.000', partiler: [{ emirTuru: 'fai', adet: '1.000', rotaId: null }, { emirTuru: 'seri', adet: '20.000', rotaId: 9 }] } as Partial<Kalem>));
    const { yazmalar } = kur(s, () => json(200, { ...s, surum: 4 }));
    await ac();
    yaz(/^Kalem 1 miktar/, '31');
    const seri = await screen.findByLabelText(/^Kalem 1 Seri adedi/);
    expect(screen.getByText('Toplam 21 / 31')).toBeTruthy();
    kaydet();
    expect(await screen.findByText('Parti adetlerinin toplamı kalem miktarına eşit olmalı.')).toBeTruthy();
    expect(yazmalar).toHaveLength(0);
    fireEvent.change(seri, { target: { value: '30' } });
    expect(screen.getByText('Toplam 31 / 31')).toBeTruthy();
    kaydet();
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(yazmalar[0]?.satirlar[0]).toMatchObject({ miktar: '31', partiler: [{ emirTuru: 'fai', adet: '1', rotaId: null }, { emirTuru: 'seri', adet: '30', rotaId: 9 }] });
    expect(yazmalar[0]?.satirlar[0]).not.toHaveProperty('teslimTakvimi');
  });

  it('takvimli kalemde yalnız teslim adetleri açılır; satır hatası kendi alanında yazar', async () => {
    const s = siparis(kalem({ teslimTakvimi: [{ id: 71, sira: 1, adet: '8.000', termin: '2027-01-10' }, { id: 72, sira: 2, adet: '12.000', termin: '2027-01-20' }] } as Partial<Kalem>));
    const { yazmalar } = kur(s, () => json(400, { kod: 'DOGRULAMA', mesaj: '1. teslim en az 8 olabilir: 8 adet sevk edildi.', alan: 'satirlar.0.teslimTakvimi.0.adet' } satisfies HataGovdesi));
    await ac();
    yaz(/^Kalem 1 miktar/, '17');
    const takvim = within(await screen.findByLabelText('Kalem 1 teslim takvimi'));
    expect((takvim.getByLabelText(/^Teslim 1 termin/) as HTMLInputElement).disabled).toBe(true);
    expect(takvim.queryByRole('button')).toBeNull();
    fireEvent.change(takvim.getByLabelText(/^Teslim 1 adet/), { target: { value: '5' } });
    kaydet();
    expect(await screen.findByText('1. teslim en az 8 olabilir: 8 adet sevk edildi.')).toBeTruthy();
    expect(takvim.getByLabelText(/^Teslim 1 adet/).getAttribute('aria-invalid')).toBe('true');
    expect(yazmalar[0]?.satirlar[0]).toMatchObject({ miktar: '17', teslimTakvimi: [{ id: 71, adet: '5', termin: '2027-01-10' }, { id: 72, adet: '12', termin: '2027-01-20' }] });
  });

  it('A12: sürüm geçmişi adedi, partileri, takvimi ve emir sonucunu okunur yazar', async () => {
    const s = siparis(kalem());
    const { istemci } = kur(s, () => json(200, s), [{
      revNo: 1, gerekce: 'Deneme adet artisi', kisi: 'Deneme Yonetici', an: '2026-12-04T10:00:00+03:00', logoGitmisti: false, kaynakSurumNo: null,
      degisiklikler: [
        { alan: 'miktar', kalemSira: 1, eski: '20.000', yeni: '30.000', fiyat: false },
        { alan: 'takvim', kalemSira: 1, eski: '1. teslim 8, 2. teslim 12', yeni: '1. teslim 8, 2. teslim 22', fiyat: false },
        { alan: 'emir', kalemSira: 1, eski: null, yeni: 'EM-2026-00001: 20 yerine 30 adet', fiyat: false },
      ],
    }]);
    cleanup();
    render(<QueryClientProvider client={istemci}><SiparisSurumleri siparis={s} /></QueryClientProvider>);
    const rev = await screen.findByRole('listitem', { name: 'Rev 1' });
    expect(within(rev).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      'Kalem 1 miktar: 20 → 30', 'Kalem 1 teslim takvimi: 1. teslim 8, 2. teslim 12 → 1. teslim 8, 2. teslim 22', 'Kalem 1 üretim emri: EM-2026-00001: 20 yerine 30 adet',
    ]);
  });

  it('tek parti ve tek teslim kalem miktarını kendiliğinden izler', async () => {
    const s = siparis(kalem({ partiler: [{ emirTuru: 'numune', adet: '20.000', rotaId: null }], teslimTakvimi: [{ id: 71, sira: 1, adet: '20.000', termin: '2027-01-10' }] } as Partial<Kalem>));
    const { yazmalar } = kur(s, () => json(200, { ...s, surum: 4 }));
    await ac();
    yaz(/^Kalem 1 miktar/, '30');
    kaydet();
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(yazmalar[0]?.satirlar[0]).toMatchObject({ miktar: '30', partiler: [{ adet: '30' }], teslimTakvimi: [{ id: 71, adet: '30' }] });
  });
});
