import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { rotalar } from '../../rotalar.tsx';

// 4210 A: 3D Atölyesi > Talimat. Biçimler sözleşmeden (paylasilan/sozlesme/rota.ts, geometri.ts); örnek veri uydurmadır. Stüdyo
// (WebGL) yerine geçen sahte bileşen aldığı ürün, OP, revizyon, talimat sürümü ve yazma bayrağını yazar; stüdyonun kendisi Studyo.test'te.
vi.mock('./Studyo.tsx', () => ({
  Studyo: (o: { urunId: number; opNo: number; revizyonId: number | null; talimat: { surum: number } | null; yazabilir: boolean; kapat: () => void }) => (
    <div role="dialog" aria-label="stüdyo">
      {`${String(o.urunId)}/${String(o.opNo)}/${String(o.revizyonId)}/${String(o.talimat?.surum ?? null)}/${String(o.yazabilir)}`}
      <button type="button" onClick={o.kapat}>Kapat</button>
    </div>
  ),
}));

const islemler = vi.hoisted(() => ({ liste: [] as string[] }));
vi.mock('../../../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const model = (malzemeNo: number, kod: string, revizyonId: number) => ({
  malzemeNo, malzemeKodu: kod, malzemeAdi: 'ORN montaj', belgeId: 1, belgeAdi: `${kod}.step`, revizyonId, harf: 'A', revKodu: 'B',
  dosyaTuru: 'step', durum: 'hazir', hataMetni: null, yayinda: true,
});
const MODELLER = { satirlar: [model(7, 'ORN-MNT-104', 41), model(7, 'ORN-MNT-104', 40), model(8, 'ORN-PRC-221', 42)], toplam: 3 };
const URUN = {
  rotalar: [{ id: 3, standart: false }, { id: 4, standart: true }],
  revizyonlar: [{ id: 30, rotaId: 3, durum: 'yururlukte' }, { id: 31, rotaId: 4, durum: 'yururlukte' }, { id: 32, rotaId: 4, durum: 'taslak' }],
};
const revizyon = (id: number, harf: string, durum: string) => ({
  urun: { id: 7, stokKodu: 'ORN-MNT-104' }, revizyon: { id, harf, durum },
  adimlar: [{ id: 1, opNo: 10, ad: 'Talaşlı işleme' }, { id: 2, opNo: 20, ad: 'Montaj' }],
});
const talimat = (surum: number | null, taslak: number | null) => ({
  surumler: surum === null ? [] : [{ surum, metin: '', adimli: true, yazan: { id: 1, ad: 'ORN' }, yazma: '2026-01-02T08:00:00Z', koken: null, adimlar: [] }],
  taslak: taslak === null ? null : { surum: taslak, tabanSurum: surum, yazan: { id: 1, ad: 'ORN' }, yazma: '2026-01-02T08:00:00Z', koken: null, adimlar: [] },
});
const hareket = (parcalar: number[]) => ({ parcalar, yon: 'yukari', mesafeMm: 60, sureSn: 1.5, sirali: false, kamera: null });
const SAHNE20 = { sahneler: [{ talimatSurum: 4, sahneSurum: 2, modelRevizyonId: 41, yazan: { id: 1, ad: 'ORN' }, yazma: '2026-01-02T08:00:00Z',
  adimlar: [{ sira: 1, hareket: hareket([0]) }, { sira: 2, hareket: hareket([1, 2]) }] }] };

function sunucuKur() {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol.startsWith('/geometri/modeller?')) return json(200, MODELLER);
    if (yol === '/rota/urunler/7') return json(200, URUN);
    if (yol === '/rota/revizyonlar/31') return json(200, revizyon(31, 'C', 'yururlukte'));
    if (yol === '/rota/revizyonlar/32') return json(200, revizyon(32, 'D', 'taslak'));
    const t = /^\/rota\/urunler\/7\/talimatlar\/(\d+)(\/sahneler)?/.exec(yol);
    if (t?.[2] !== undefined) return json(200, t[1] === '20' ? SAHNE20 : { sahneler: [] });
    if (t !== null) return json(200, t[1] === '20' ? talimat(4, 5) : talimat(null, null));
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return yollar;
}

const adres = { son: '' };
function Adres() {
  const { pathname, search } = useLocation();
  adres.son = pathname + search;
  return null;
}

function cizdir(yol: string) {
  const sayfa = rotalar.find((r) => r.yol === '/geometri/talimat');
  if (sayfa === undefined) throw new Error('Talimat rotası Reçete ve Rota rotalarında yok.');
  const Ekran = sayfa.ekran;
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[yol]}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici><Routes><Route path="*" element={<><Ekran /><Adres /></>} /></Routes></BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const tablo = () => screen.findByRole('table', { name: 'Rota adımları' });
const satirlar = async () => within(await tablo()).getAllByRole('row').slice(1);

beforeEach(() => { islemler.liste = ['sayfa.geometri', 'recete-rota.oku', 'rota.talimat-yaz']; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3D Atölyesi > Talimat (4210 A)', () => {
  it('parça listesi tek satır parça; seçilen parçanın standart rotasının yürürlükteki adımları talimat ve 3B durumuyla', async () => {
    const yollar = sunucuKur();
    cizdir('/geometri/talimat');
    expect(await screen.findByText('Talimatını görmek için parça seçin.')).toBeTruthy();
    const parcalar = within(await screen.findByRole('list', { name: 'Parçalar' })).getAllByRole('button');
    expect(parcalar.map((b) => b.textContent)).toEqual(['ORN-MNT-104ORN montaj · rev B', 'ORN-PRC-221ORN montaj · rev B']);
    fireEvent.click(parcalar[0]!);
    expect(adres.son).toBe('/geometri/talimat?urun=7');
    const s = await satirlar();
    await within(s[1]!).findByText('Sürüm 4');
    expect(s.map((r) => r.textContent)).toEqual(['10Talaşlı işlemeTalimat yok3B sahne yok3B stüdyo', '20MontajSürüm 4Taslak 53B: 2 adım · 3 parça3B stüdyo']);
    expect(screen.getByText(/rota rev C/).textContent).toBe('ORN-MNT-104 · rota rev C (yürürlükte)');
    expect(yollar).toContain('/rota/revizyonlar/31');
    expect(screen.getByText(/^Operatör yayınlanan sürümü görür/).textContent).toContain('Taslağı operatör görmez.');
    expect(yollar.filter((y) => y.includes('revizyonId'))).toEqual([]);
  });

  it('parça araması adreste durur; parça ve adım seçilince düşmez, adresle açılınca süzülü okunur (5237)', async () => {
    sunucuKur();
    cizdir('/geometri/talimat');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Parça ara' }), { target: { value: 'ORN-MNT' } });
    await waitFor(() => { expect(adres.son).toBe('/geometri/talimat?ara=ORN-MNT'); });
    fireEvent.click(within(await screen.findByRole('list', { name: 'Parçalar' })).getAllByRole('button')[0]!);
    await waitFor(() => { expect(adres.son).toBe('/geometri/talimat?urun=7&ara=ORN-MNT'); });
    fireEvent.click(within((await satirlar())[1]!).getByRole('button', { name: '3B stüdyo' }));
    await waitFor(() => { expect(adres.son).toBe('/geometri/talimat?urun=7&op=20&ara=ORN-MNT'); });
    cleanup();
    const yollar = sunucuKur();
    cizdir('/geometri/talimat?urun=7&ara=ORN-MNT');
    expect((await screen.findByRole<HTMLInputElement>('searchbox', { name: 'Parça ara' })).value).toBe('ORN-MNT');
    expect(yollar.filter((y) => y.startsWith('/geometri/modeller?')).every((y) => y.includes('ara=ORN-MNT'))).toBe(true);
  });

  it('adımın 3B stüdyosu aynı sayfada açılır, OP adrese yazılır; kapatınca adresten düşer', async () => {
    sunucuKur();
    cizdir('/geometri/talimat?urun=7');
    fireEvent.click(within((await satirlar())[1]!).getByRole('button', { name: '3B stüdyo' }));
    expect(adres.son).toBe('/geometri/talimat?urun=7&op=20');
    expect((await screen.findByRole('dialog', { name: 'stüdyo' })).textContent).toBe('7/20/null/4/trueKapat');
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(adres.son).toBe('/geometri/talimat?urun=7');
    expect(screen.queryByRole('dialog', { name: 'stüdyo' })).toBeNull();
  });

  it('Reçete ve Rota\'dan gelen revizyon adreste kalır: adımlar o revizyondan, stüdyo o revizyonla açılır', async () => {
    const yollar = sunucuKur();
    cizdir('/geometri/talimat?urun=7&op=10&revizyon=32');
    expect((await screen.findByRole('dialog', { name: 'stüdyo' })).textContent).toBe('7/10/32/null/trueKapat');
    expect((await screen.findByText(/rota rev D/)).textContent).toBe('ORN-MNT-104 · rota rev D (taslak)');
    expect(yollar).toContain('/rota/urunler/7/talimatlar/10?revizyonId=32');
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(adres.son).toBe('/geometri/talimat?urun=7&revizyon=32');
  });

  it('talimat yazamayan yalnız yayında talimatı olan adımın sahnesini izler', async () => {
    islemler.liste = ['sayfa.geometri', 'recete-rota.oku'];
    sunucuKur();
    cizdir('/geometri/talimat?urun=7');
    const s = await satirlar();
    await within(s[1]!).findByRole('button', { name: '3B sahneyi izle' });
    expect(within(s[0]!).queryByRole('button')).toBeNull();
    fireEvent.click(within(s[1]!).getByRole('button', { name: '3B sahneyi izle' }));
    expect((await screen.findByRole('dialog', { name: 'stüdyo' })).textContent).toBe('7/20/null/4/falseKapat');
  });
});
