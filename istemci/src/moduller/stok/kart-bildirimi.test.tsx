import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { AcilanKart, RefakatPartisi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { cihazYazicisiKaydet } from '../etiket-merkezi/disari.ts';
import { kendiligindenBasilanlariSifirla, useAcilanKartBildirimi, useKartBildirimi, type KartTeslimi } from './kart-bildirimi.tsx';
import { DEPOCU, OKUYUCU, json, sunucuKur } from './test-ortak.tsx';

// 2931 a: kart sunucuda açılır; bildirim kartı söyler, düğme Etiket Merkezi'ni o kart seçili açar. 4348 A3 (2944 kalktı): bu cihazda
// refakat kartının varsayılan yazıcısı ve basma izni varsa yeni açılan kart oraya iki kopya basılır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); kendiligindenBasilanlariSifirla(); });

const MERKEZLI: Kullanici = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'sayfa.etiket-merkezi'] };
const BASAN: Kullanici = { ...MERKEZLI, islemler: [...MERKEZLI.islemler, 'etiket-merkezi.bas'] };
const BAS = 'POST /etiket-merkezi/sablonlar/refakat-100x150/bas';
const varsayilanYazici = () => cihazYazicisiKaydet('refakat', { yaziciId: 3, yaziciAd: 'Depo yazıcısı', sablonAnahtar: 'refakat-100x150', sablonAd: 'Refakat kartı 100x150' });
const KART: RefakatPartisi = {
  id: 51, qr: 'RP:51', etiket: 'UE-000077-P1', uretimEmriId: 77, emirNo: 'UE-000077', sira: 1, malzemeId: 901, malzemeKod: 'HM-1', malzemeAd: 'Deneme sac', birim: 'adet',
  partiId: 8, lotNo: 'LT-8', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, lotaBaglanmaZamani: null, verilen: '3', adet: null, durum: 'acik', surum: 1,
  kayitZamani: '2026-11-11T08:00:00Z', ust: null, birlestigi: null, birlesmeZamani: null,
};
const BASKA_LOT: RefakatPartisi = { ...KART, id: 50, etiket: 'UE-000077-P2', sira: 2, partiId: 9 };
const ISTISNA: RefakatPartisi = { ...KART, id: 60, etiket: 'UE-000077-P3', sira: 3, partiId: null, lotNo: null };

function Adres() { return <p data-testid="adres">{useLocation().pathname + useLocation().search}</p>; }

function DepoTeslimi({ t }: { t: KartTeslimi }) {
  const soyle = useKartBildirimi();
  // Oturum gelmeden basılırsa sayfa izni henüz bilinmez; düğme oturumla çıkar.
  if (!useOturum().data) return null;
  return <button type="button" onClick={() => { void soyle(t); }}>Teslim</button>;
}
function Gonderim({ kartlar = [{ id: 51, etiket: 'UE-000077-P1' }] }: { kartlar?: AcilanKart[] }) {
  const soyle = useAcilanKartBildirimi('gidiyor');
  if (!useOturum().data) return null;
  return <button type="button" onClick={() => soyle(kartlar)}>Gönder</button>;
}

function ciz(ogesi: ReactNode, yonlendiricili = true) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const ic = <BildirimSaglayici>{ogesi}</BildirimSaglayici>;
  render(
    <QueryClientProvider client={istemci}>
      {yonlendiricili ? (
        <MemoryRouter initialEntries={['/stok/hazirlik']}>
          <Routes><Route path="*" element={<><Adres />{ic}</>} /></Routes>
        </MemoryRouter>
      ) : ic}
    </QueryClientProvider>,
  );
}

describe('refakat kartı bildirimi', () => {
  it('depo teslimi lotun açık kartını söyler; düğme kart kimliğiyle (lot kimliği değil) Etiket Merkezi\'ni açar', async () => {
    sunucuKur(MERKEZLI, { 'GET /stok/uretim-emirleri/77/refakat-partileri': () => json(200, { partiler: [BASKA_LOT, KART, ISTISNA] }) });
    ciz(<DepoTeslimi t={{ uretimEmriId: 77, partiId: 8, malzemeId: 901 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Teslim' }));
    expect(await screen.findByText("Refakat kartı UE-000077-P1 bu teslimle gidiyor; kâğıdı Etiket Merkezi'nden basın.")).toBeTruthy();
    expect(screen.queryByText(/UE-000077-P2|UE-000077-P3/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Etiketlere git' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/etiket-merkezi?tur=refakat-partisi&id=51'));
  });

  it('lotsuz teslimde aynı malzemenin istisna kartı söylenir', async () => {
    sunucuKur(MERKEZLI, { 'GET /stok/uretim-emirleri/77/refakat-partileri': () => json(200, { partiler: [KART, ISTISNA] }) });
    ciz(<DepoTeslimi t={{ uretimEmriId: 77, partiId: null, malzemeId: 901 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Teslim' }));
    expect(await screen.findByText(/Refakat kartı UE-000077-P3 bu teslimle gidiyor/)).toBeTruthy();
    expect(screen.queryByText(/UE-000077-P1/)).toBeNull();
  });

  it('Etiket Merkezi\'ni göremeyene basan rol adıyla söylenir, düğme yoktur (yasak)', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emirleri/77/refakat-partileri': () => json(200, { partiler: [KART] }) });
    ciz(<DepoTeslimi t={{ uretimEmriId: 77, partiId: 8, malzemeId: 901 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Teslim' }));
    expect(await screen.findByText('Refakat kartı UE-000077-P1 bu teslimle gidiyor; kâğıdı Depo ya da Vardiya Sorumlusu basar.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Etiketlere git' })).toBeNull();
  });

  it('istasyon gönderimi cevaptaki açılan kartı söyler; kart okuması yapılmaz', async () => {
    const istekler = sunucuKur(MERKEZLI, {});
    ciz(<Gonderim />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gönder' }));
    expect(await screen.findByText("Refakat kartı UE-000077-P1 açıldı ve bu teslimle gidiyor; kâğıdı Etiket Merkezi'nden basın.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Etiketlere git' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/etiket-merkezi?tur=refakat-partisi&id=51'));
    expect(istekler.some((i) => i.yol.includes('refakat-partileri'))).toBe(false);
  });

  it('çok parçalı gönderimde açılan kartlar tek iletide söylenir; düğme hepsini seçili açar', async () => {
    sunucuKur(MERKEZLI, {});
    ciz(<Gonderim kartlar={[{ id: 51, etiket: 'UE-000077-P1' }, { id: 52, etiket: 'UE-000077-P2' }]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gönder' }));
    expect(await screen.findByText("Refakat kartları UE-000077-P1, UE-000077-P2 açıldı ve bu teslimle gidiyor; kâğıdı Etiket Merkezi'nden basın.")).toBeTruthy();
    expect(screen.getAllByText(/UE-000077-P1/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Etiketlere git' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/etiket-merkezi?tur=refakat-partisi&id=51,52'));
  });

  it('kart açılmadıysa ileti çıkmaz', async () => {
    sunucuKur(MERKEZLI, {});
    ciz(<Gonderim kartlar={[]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gönder' }));
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByText(/Refakat kart/)).toBeNull();
  });

  it('yönlendiricisiz çizimde ileti çıkar, düğme çıkmaz', async () => {
    sunucuKur(MERKEZLI, {});
    ciz(<Gonderim />, false);
    fireEvent.click(await screen.findByRole('button', { name: 'Gönder' }));
    expect(await screen.findByText(/UE-000077-P1 açıldı ve bu teslimle gidiyor/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Etiketlere git' })).toBeNull();
  });
});

describe('Açılan kart varsayılan yazıcıya basılır (4348 A3)', () => {
  const basimlar = (istekler: { yontem: string; yol: string; govde: unknown }[]) => istekler.filter((i) => `${i.yontem} ${i.yol}` === BAS);

  it('gönderimle açılan kart bu cihazın varsayılan yazıcısına iki kopya gider; baskı Etiket Merkezi ucundan, ileti yazıcıyı söyler', async () => {
    varsayilanYazici();
    const istekler = sunucuKur(BASAN, { [BAS]: () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }) });
    ciz(<Gonderim />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gönder' }));
    const ileti = await screen.findByText('Refakat kartı UE-000077-P1 açıldı ve bu teslimle gidiyor; 2 kopya yazıcıya gönderildi (Depo yazıcısı).');
    expect(ileti.closest('.tc-bildirim')?.className).toContain('tc-bildirim-bilgi');
    await waitFor(() => expect(basimlar(istekler)).toHaveLength(1));
    expect(basimlar(istekler)[0]?.govde).toEqual({ yaziciId: 3, adet: 2, kayit: { tur: 'refakat-partisi', idler: [51] } });
    expect(screen.queryByRole('button', { name: 'Etiketlere git' })).toBeNull();
  });

  it('yinelenen istek aynı kartı yeniden getirse de kart bir kez basılır', async () => {
    varsayilanYazici();
    const istekler = sunucuKur(BASAN, { [BAS]: () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }) });
    ciz(<Gonderim />);
    const dugme = await screen.findByRole('button', { name: 'Gönder' });
    fireEvent.click(dugme);
    await waitFor(() => expect(basimlar(istekler)).toHaveLength(1));
    fireEvent.click(dugme);
    await new Promise((r) => setTimeout(r, 100));
    expect(basimlar(istekler)).toHaveLength(1);
  });

  it('varsayılan yazıcı yoksa basılmaz; bugünkü ileti ve Etiket Merkezi düğmesi çıkar (kart Basılacaklar\'da kalır)', async () => {
    const istekler = sunucuKur(BASAN, {});
    ciz(<Gonderim />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gönder' }));
    expect(await screen.findByText("Refakat kartı UE-000077-P1 açıldı ve bu teslimle gidiyor; kâğıdı Etiket Merkezi'nden basın.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Etiketlere git' })).toBeTruthy();
    expect(basimlar(istekler)).toHaveLength(0);
  });

  it('basma izni yoksa varsayılan yazıcı olsa da basılmaz', async () => {
    varsayilanYazici();
    const istekler = sunucuKur(MERKEZLI, {});
    ciz(<Gonderim />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gönder' }));
    expect(await screen.findByText(/kâğıdı Etiket Merkezi'nden basın/)).toBeTruthy();
    expect(basimlar(istekler)).toHaveLength(0);
  });

  it('yazıcı hata verirse kişi uyarılır (kart Basılacaklar\'da kalır, sunucu başarısız baskıyı basılmış saymaz)', async () => {
    varsayilanYazici();
    sunucuKur(BASAN, { [BAS]: () => json(200, { baskiId: 1, sonuc: 'hata', ileti: 'Yazıcıya ulaşılamadı.' }) });
    ciz(<Gonderim />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gönder' }));
    expect(await screen.findByText(/Yazıcıya ulaşılamadı\. Yazıcıyı kontrol edin/)).toBeTruthy();
  });

  it('depo teslimi: bu teslimle açılan kart basılır; önceden açılmış kart basılmaz, bugünkü gibi söylenir', async () => {
    varsayilanYazici();
    const istekler = sunucuKur(BASAN, {
      'GET /stok/uretim-emirleri/77/refakat-partileri': () => json(200, { partiler: [BASKA_LOT, KART] }),
      [BAS]: () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
    });
    ciz(<><DepoTeslimi t={{ uretimEmriId: 77, partiId: 8, malzemeId: 901, acilanKartlar: [{ id: 51, etiket: 'UE-000077-P1' }] }} /></>);
    fireEvent.click(await screen.findByRole('button', { name: 'Teslim' }));
    expect(await screen.findByText(/UE-000077-P1 açıldı ve bu teslimle gidiyor; 2 kopya yazıcıya gönderildi/)).toBeTruthy();
    await waitFor(() => expect(basimlar(istekler).map((i) => (i.govde as { kayit: { idler: number[] } }).kayit.idler)).toEqual([[51]]));
    cleanup();
    const ikinci = sunucuKur(BASAN, { 'GET /stok/uretim-emirleri/77/refakat-partileri': () => json(200, { partiler: [BASKA_LOT] }), [BAS]: () => json(200, {}) });
    ciz(<DepoTeslimi t={{ uretimEmriId: 77, partiId: 9, malzemeId: 901 }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Teslim' }));
    expect(await screen.findByText("Refakat kartı UE-000077-P2 bu teslimle gidiyor; kâğıdı Etiket Merkezi'nden basın.")).toBeTruthy();
    expect(basimlar(ikinci)).toHaveLength(0);
  });

  it('iptal ya da birleşmiş kart açılan listede olsa da basılmaz', async () => {
    varsayilanYazici();
    const istekler = sunucuKur(BASAN, {
      'GET /stok/uretim-emirleri/77/refakat-partileri': () => json(200, { partiler: [{ ...KART, durum: 'iptal' }] }),
      [BAS]: () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
    });
    ciz(<DepoTeslimi t={{ uretimEmriId: 77, partiId: 8, malzemeId: 901, acilanKartlar: [{ id: 51, etiket: 'UE-000077-P1' }] }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Teslim' }));
    await new Promise((r) => setTimeout(r, 150));
    expect(basimlar(istekler)).toHaveLength(0);
    expect(screen.queryByText(/Refakat kartı/)).toBeNull();
  });
});

// 4348 A1: kart reçete dışı lotla açıldıysa (Uyarır) uyarı iletinin başında söylenir.
describe('Reçete dışı lotla açılan kart (4348 A1)', () => {
  const UYARI = 'Deneme sac emir UE-000077 reçetesinde yok. Yanlış lot olabilir.';
  it('gönderimle açılan kartın uyarısı iletinin başında, baskıyla birlikte söylenir', async () => {
    varsayilanYazici();
    sunucuKur(BASAN, { [BAS]: () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }) });
    ciz(<Gonderim kartlar={[{ id: 51, etiket: 'UE-000077-P1', uyari: UYARI }]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gönder' }));
    const ileti = await screen.findByText(`${UYARI} Refakat kartı UE-000077-P1 açıldı ve bu teslimle gidiyor; 2 kopya yazıcıya gönderildi (Depo yazıcısı).`);
    // 4348 A5: uyarı turuncu tonda (pencereyle aynı); uyarısız ileti bilgi tonunda kalır.
    expect(ileti.closest('.tc-bildirim')?.className).toContain('tc-bildirim-uyari');
  });
  it('depo teslimi: açılan listedeki uyarı kart okumasından gelen karta taşınır; yazıcı yoksa bugünkü iletinin başında', async () => {
    sunucuKur(MERKEZLI, { 'GET /stok/uretim-emirleri/77/refakat-partileri': () => json(200, { partiler: [KART] }) });
    ciz(<DepoTeslimi t={{ uretimEmriId: 77, partiId: 8, malzemeId: 901, acilanKartlar: [{ id: 51, etiket: 'UE-000077-P1', uyari: UYARI }] }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Teslim' }));
    expect(await screen.findByText(new RegExp(`^${UYARI.replace(/\./g, '\\.')} Refakat kartı UE-000077-P1 açıldı ve bu teslimle gidiyor;`))).toBeTruthy();
  });
});
