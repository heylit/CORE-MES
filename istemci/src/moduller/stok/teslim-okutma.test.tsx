import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OkutCozCevabi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { json, ornekTeslim, sunucuKur } from './test-ortak.tsx';
import { OkutmaSonucu } from './OkutmaSonucu.tsx';
import { teslimOkutIletisi } from './okut-akisi.ts';

// 4404 D4 (A2, R1): malzeme etiketi okutulunca alan istasyon tek dokunuşla alır, eksik gelirse miktarı yazar ya da reddeder; alınca sonuç
// kapanır. Gönderen, başka istasyon ve eski etiket yalnız bilgi görür; eski etiketle teslim alınmaz, parçanın şimdiki yeri söylenir.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const uc = (konumId: number, kod: string, ad: string, istasyonId: number | null) => ({ konumId, kod, ad, istasyonId });
const TESLIM: Teslim = ornekTeslim({
  id: 124, no: 'TS-000124', malzemeAd: 'Deneme mil', miktar: '40.000', kaynak: uc(21, 'IST-2', 'Freze 2', 2), hedef: uc(22, 'IST-3', 'Taşlama 3', 3), uretimEmriId: 30, surum: 3,
});
type TeslimOkutmasi = Extract<OkutCozCevabi, { tur: 'teslim' }>;
const okutma = (ek: Partial<TeslimOkutmasi> = {}): TeslimOkutmasi => ({ tur: 'teslim', kod: 'TS:124', teslim: TESLIM, eylem: 'teslim-al', guncel: null, ...ek });

function ac(c: TeslimOkutmasi, salt = false) {
  const istekler = sunucuKur(OPERATOR, {
    'POST /stok/teslimler/124/teslim-al': () => json(200, { teslim: { ...TESLIM, durum: 'teslim', alinan: '40.000' } }),
    'POST /stok/teslimler/124/reddet': () => json(200, { teslim: { ...TESLIM, durum: 'red', redNedeni: 'Deneme' } }),
    'GET /stok/statuler': () => json(200, { statuler: [] }),
  });
  const kapat = vi.fn();
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici>
      <OkutmaSonucu okunan={{ kod: c.kod, cevap: c }} salt={salt} sec={() => undefined} kapat={kapat} />
    </BildirimSaglayici></QueryClientProvider>,
  );
  return { istekler, kapat };
}

describe('4404 malzeme etiketi okutma sonucu', () => {
  it('alan istasyon: "Teslim al, 40" gönderilen miktarı alır, sonuç kapanır', async () => {
    const { istekler, kapat } = ac(okutma());
    expect(screen.getByRole('status').textContent).toBe('TS-000124: etiketli, sizi bekliyor; teslim alın.');
    fireEvent.click(screen.getByRole('button', { name: 'Teslim al, 40' }));
    await waitFor(() => expect(kapat).toHaveBeenCalledTimes(1));
    expect(istekler.find((i) => i.yol === '/stok/teslimler/124/teslim-al')?.govde).toEqual({ surum: 3, alinan: '40.000' });
    expect(await screen.findByText('TS-000124 teslim alındı.')).toBeTruthy();
  });

  it('sayıyı düzelt ve reddet aynı satırda; reddedince sonuç kapanır', async () => {
    const { istekler, kapat } = ac(okutma());
    fireEvent.click(screen.getByRole('button', { name: 'Reddet' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Red nedeni' }), { target: { value: 'Kasa boş geldi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reddi gönder' }));
    await waitFor(() => expect(kapat).toHaveBeenCalledTimes(1));
    expect(istekler.find((i) => i.yol === '/stok/teslimler/124/reddet')?.govde).toEqual({ surum: 3, neden: 'Kasa boş geldi' });
    expect(screen.getByRole('button', { name: 'Sayıyı düzelt' })).toBeTruthy();
  });

  it('4404 k1 sayıyı düzelt: azı onaysız gider; fazlası uyarıyla "Fazlayla al" ve onay alanıyla gider', async () => {
    const { istekler } = ac(okutma());
    const tamAl = screen.getByRole('button', { name: /Teslim al, 40/ });
    expect(tamAl.classList.contains('tc-dugme-birincil')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Sayıyı düzelt' }));
    // Arayüz bakışı: düzeltme açıkken tek birincil düğme sayılan adedi alandır.
    expect(tamAl.classList.contains('tc-dugme-ikincil')).toBe(true);
    const girdi = screen.getByRole('textbox', { name: 'Sayılan adet' });
    expect((girdi as HTMLInputElement).value).toBe('40');
    fireEvent.change(girdi, { target: { value: '38' } });
    expect(screen.queryByText(/fazla:/)).toBeNull();
    fireEvent.change(girdi, { target: { value: '42' } });
    expect(screen.getByText(/Gönderilenden 2 fazla: gönderenin yerinde serbestse oradan düşülür ve gönderene bildirilir\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fazlayla al' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/124/teslim-al')?.govde).toEqual({ surum: 3, alinan: '42', fazlaOnayi: true }));
  });

  it('4404 k1: eksik sayım onay alanı taşımaz', async () => {
    const { istekler } = ac(okutma());
    fireEvent.click(screen.getByRole('button', { name: 'Sayıyı düzelt' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Sayılan adet' }), { target: { value: '38' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bu adedi al' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/124/teslim-al')?.govde).toEqual({ surum: 3, alinan: '38' }));
  });

  it('gönderen, başka istasyon ve Bilgi modu teslim alamaz; yalnız bilgi', () => {
    ac(okutma({ eylem: 'gonderdin' }));
    expect(screen.getByRole('status').textContent).toBe('TS-000124: bu teslimi siz gönderdiniz; Taşlama 3 alınca kapanır.');
    expect(screen.queryByRole('button', { name: /Teslim al/ })).toBeNull();
    cleanup();
    ac(okutma({ eylem: 'yolda' }));
    expect(screen.getByRole('status').textContent).toBe('TS-000124: yolda, hedef Taşlama 3; orada teslim alınır.');
    expect(screen.queryByRole('button', { name: /Teslim al/ })).toBeNull();
    cleanup();
    ac(okutma(), true);
    expect(screen.queryByRole('button', { name: /Teslim al/ })).toBeNull();
  });

  it('R1 eski etiket: teslim alınmaz, uyarı tonunda parçanın şimdiki yeri ve güncel etiket', () => {
    const guncel = { ...TESLIM, id: 130, no: 'TS-000130', kaynak: TESLIM.hedef, hedef: uc(23, 'KAL', 'Kalite alanı', 5) };
    ac(okutma({ eylem: 'kapandi', teslim: { ...TESLIM, durum: 'teslim', alinan: '40.000' }, guncel }));
    const ileti = screen.getByRole('status');
    expect(ileti.textContent).toBe('Bu etiket eski (TS-000124 kapandı). Parça şimdi: yolda, hedef Kalite alanı; güncel etiket TS-000130.');
    expect(ileti.classList.contains('tc-stok-bilgi-uyari')).toBe(true);
    expect(screen.queryByRole('button', { name: /Teslim al/ })).toBeNull();
  });

  it('R1 iletisi güncel teslim yoksa kapanan teslimden: alındıysa hedef, reddedildi ya da iptalse kaynak', () => {
    const kapali = (durum: Teslim['durum']) => okutma({ eylem: 'kapandi', teslim: { ...TESLIM, durum } });
    expect(teslimOkutIletisi(kapali('teslim'))).toBe('Bu etiket eski (TS-000124 kapandı). Parça şimdi: Taşlama 3.');
    expect(teslimOkutIletisi(kapali('red'))).toBe('Bu etiket eski (TS-000124 kapandı). Parça şimdi: Freze 2.');
    expect(teslimOkutIletisi(kapali('iptal'))).toBe('Bu etiket eski (TS-000124 kapandı). Parça şimdi: Freze 2.');
  });
});
