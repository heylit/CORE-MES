import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { GelecekSepetCevabi, IstasyonSepetiSatiri, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { CikanSepet } from './disari.ts';
import { json, onayla, sunucuKur } from './test-ortak.tsx';

// 4808: terminalin "İş emri tamamlandı" özetinde (CikanSepet) biten emrin bu istasyona yoldaki, alınmamış teslimi. Veriler ORN-/Deneme.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const yer = (konumId: number, kod: string, istasyonId: number) => ({ tur: 'istasyon', konumId, kod, ad: null, istasyonId });
const teslim = (id: number, miktar: string): Teslim => ({
  id, no: `TS-0000${String(id)}`, malzemeId: 900, malzemeAd: 'ORN-Deneme çubuk', miktar, partiId: null, statuId: null, kaynak: yer(2, 'ORN-T1', 3), hedef: yer(1, 'ORN-F1', 2),
  uretimEmriId: 42, istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Deneme Kişi', kapatanAd: null, aliciAd: null,
  gonderim: '2026-12-22T08:00:00.000Z', kapanis: null, surum: 3,
} as unknown as Teslim);
const parca = (miktar: string, koken: 'uretim' | 'teslim'): IstasyonSepetiSatiri => ({
  malzemeId: koken === 'uretim' ? 901 : 900, kod: 'ORN-YM-1', ad: koken === 'uretim' ? 'ORN-Deneme mil' : 'ORN-Deneme çubuk', partiId: null, partiEtiketi: null, statuId: null, miktar, yolda: '0.000', uretimEmriId: 42,
  getiren: 'Deneme Kişi', gelis: '2026-12-22T07:00:00+03:00', koken, sonraki: { istasyonId: 5, kod: 'ORN-K1', ad: 'ORN-Kalite', opNo: 30, opAd: 'ORN-Kontrol' },
} as unknown as IstasyonSepetiSatiri);
const BEKLEYEN = { ...parca('7.000', 'uretim'), kaynak: { id: 3, kod: 'ORN-T1', ad: 'ORN-Torna 1' } } as unknown as GelecekSepetCevabi['satirlar'][number];

function kur(yolda: Teslim[], ek: { bekleyen?: typeof BEKLEYEN[]; red?: () => Response; okuma?: () => Response | null } = {}) {
  const h = { yolda, cikan: [parca('40.000', 'uretim')] };
  const kapat = (id: number) => () => { h.yolda = h.yolda.filter((t) => t.id !== id); return json(200, { teslim: teslim(id, '5.000') }); };
  const istekler = sunucuKur(OPERATOR, {
    'GET /stok/statuler': () => json(200, { statuler: [] }),
    'GET /stok/teslim-kutusu/istasyon-sepetleri': () => ek.okuma?.() ?? json(200, { istasyon: { id: 2, kod: 'ORN-F1', ad: 'ORN-Freze 1' }, gelen: { bekleyen: ek.bekleyen ?? [], yolda: h.yolda }, cikan: h.cikan, edilen: [] }),
    ...Object.fromEntries([71, 72].flatMap((id) => [[`POST /stok/teslimler/${String(id)}/teslim-al`, ek.red ?? kapat(id)], [`POST /stok/teslimler/${String(id)}/reddet`, kapat(id)]])),
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><CikanSepet istasyonId={2} uretimEmriId={42} /></BildirimSaglayici></QueryClientProvider>);
  return { h, istemci, yazilan: () => istekler.filter((i) => i.yontem === 'POST').map((i) => ({ yol: i.yol, govde: i.govde })) };
}
const bolum = async () => within(await screen.findByRole('region', { name: 'Alınmamış teslim' }));
const yok = async () => { await waitFor(() => { expect(screen.queryByRole('region', { name: 'Alınmamış teslim' })).toBeNull(); }); expect(screen.queryByText(/Alınmamış teslim/)).toBeNull(); };
const cikan = () => within(screen.getByRole('list', { name: 'Çıkan' })).getAllByRole('listitem');

describe('biten işin alınmamış teslimi (4808)', () => {
  it('iki teslim iki satırdır; biri alınınca öteki kalır, ikincisi de alınınca başlık kalkar, Çıkan durur', async () => {
    const { yazilan } = kur([teslim(71, '5.000'), teslim(72, '3.000')]);
    const satir = (await bolum()).getAllByRole('listitem');
    expect(satir).toHaveLength(2);
    expect(satir[0]!.textContent).toContain('TS-000071');
    expect(satir[1]!.textContent).toContain('TS-000072');
    fireEvent.click(within(satir[0]!).getByRole('button', { name: /Teslim al, 5/ }));
    await onayla();
    await waitFor(async () => { expect((await bolum()).getAllByRole('listitem')).toHaveLength(1); });
    expect((await bolum()).getByRole('listitem').textContent).toContain('TS-000072');
    fireEvent.click((await bolum()).getByRole('button', { name: /Teslim al, 3/ }));
    await onayla();
    await yok();
    expect(cikan()).toHaveLength(1);
    expect(yazilan()).toEqual([
      { yol: '/stok/teslimler/71/teslim-al', govde: { surum: 3, alinan: '5.000' } },
      { yol: '/stok/teslimler/72/teslim-al', govde: { surum: 3, alinan: '3.000' } },
    ]);
  });

  it('yoldaki teslim yokken bölüm çizilmez; önceki istasyonda bekleyen parça bölümü açmaz', async () => {
    kur([], { bekleyen: [BEKLEYEN] });
    await screen.findByRole('list', { name: 'Çıkan' });
    await yok();
  });

  it('sayı düzeltilir: azı alınır, fazlası uyarı ve onayla gider', async () => {
    const { yazilan } = kur([teslim(71, '5.000'), teslim(72, '5.000')]);
    for (const [i, sayi, dugme] of [[0, '3', 'Bu adedi al'], [1, '6', 'Fazlayla al']] as const) {
      const li = within((await bolum()).getAllByRole('listitem')[i === 0 ? 0 : 0]!);
      fireEvent.click(li.getByRole('button', { name: 'Sayıyı düzelt' }));
      fireEvent.change(li.getByLabelText(/Sayılan/), { target: { value: sayi } });
      fireEvent.click(li.getByRole('button', { name: dugme }));
      await onayla();
      await waitFor(() => { expect(yazilan()).toHaveLength(i + 1); });
      await waitFor(() => { expect(screen.queryAllByText(i === 0 ? /TS-000071 ·/ : /TS-000072 ·/)).toHaveLength(0); });
    }
    expect(yazilan().map((x) => x.govde)).toEqual([{ surum: 3, alinan: '3' }, { surum: 3, alinan: '6', fazlaOnayi: true }]);
  });

  it('reddet nedensiz gitmez; nedenle gidince satır kalkar, Çıkan durur', async () => {
    const { yazilan } = kur([teslim(71, '5.000')]);
    const b = await bolum();
    fireEvent.click(b.getByRole('button', { name: 'Reddet' }));
    const gonder = b.getByRole('button', { name: 'Reddi gönder' }) as HTMLButtonElement;
    expect(gonder.disabled).toBe(true);
    fireEvent.change(b.getByLabelText('Red nedeni'), { target: { value: 'Yanlış parça' } });
    fireEvent.click(gonder);
    await yok();
    expect(cikan()).toHaveLength(1);
    expect(yazilan()).toEqual([{ yol: '/stok/teslimler/71/reddet', govde: { surum: 3, neden: 'Yanlış parça' } }]);
  });

  it('sunucu almazsa nedeni yazar, satır ve Çıkan durur; teslim başka cihazda alındıysa sonraki okumada kalkar', async () => {
    const { h, istemci } = kur([teslim(71, '5.000')], { red: () => json(409, { kod: 'CAKISMA', mesaj: 'ORN teslim bu arada değişti.' }) });
    fireEvent.click((await bolum()).getByRole('button', { name: /Teslim al/ }));
    await onayla();
    expect(await screen.findByText(/ORN teslim bu arada değişti/)).toBeTruthy();
    expect((await bolum()).getAllByRole('listitem')).toHaveLength(1);
    expect(cikan()).toHaveLength(1);
    h.yolda = [];
    await istemci.invalidateQueries();
    await yok();
  });

  it('alınan teslim istasyonda Elde kalır, Çıkan bölümüne girmez', async () => {
    const { h } = kur([teslim(71, '5.000')]);
    h.cikan = [parca('40.000', 'uretim'), parca('5.000', 'teslim')];
    fireEvent.click((await bolum()).getByRole('button', { name: /Teslim al/ }));
    await onayla();
    await yok();
    expect(cikan()).toHaveLength(1);
    expect(cikan()[0]!.textContent).toContain('ORN-Deneme mil');
    expect(screen.queryByText(/ORN-Deneme çubuk/)).toBeNull();
  });

  it('okuma hatasında tek hata kutusu; yenileyince bölüm gelir, okunurken teslim yok denmez', async () => {
    let bozuk = true;
    kur([teslim(71, '5.000')], { okuma: () => (bozuk ? json(500, { kod: 'HATA', mesaj: 'ORN okunamadı' }) : null) });
    expect(screen.queryByText(/yok/)).toBeNull();
    const yenile = await screen.findAllByRole('button', { name: /[Yy]en/ });
    expect(yenile).toHaveLength(1);
    bozuk = false;
    fireEvent.click(yenile[0]!);
    expect((await bolum()).getAllByRole('listitem')).toHaveLength(1);
  });
});
