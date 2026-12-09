import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { EmirAlternatifBileseni, EmirAlternatifleriCevabi, EmirAlternatifSecenegi } from '#paylasilan/sozlesme/emir-alternatifleri.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import * as oturum from '../../ortak/veri/oturum.ts';
import { AlternatifSecimi } from './AlternatifSecimi.tsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const secenek = (x: Partial<EmirAlternatifSecenegi> & { no: number; kod: string }): EmirAlternatifSecenegi => ({
  ad: null, setId: 3, setAdi: 'ORN-SET', kosul: { sonuc: 'gecer', nedenler: [] }, ekIslem: null, onaylar: [], engel: null, ppap: false, ...x,
});
const bilesen = (x: Partial<EmirAlternatifBileseni> = {}): EmirAlternatifBileseni => ({
  anaNo: 10, anaKod: 'ORN-HAM-1', anaAd: 'Ornek hammadde', birim: 'kg', ihtiyac: '12.000', ikame: null, secenekler: [], satinAlmaUymayan: null, ...x,
});
const cevap = (b: EmirAlternatifBileseni[], acik = true): EmirAlternatifleriCevabi => ({ emirId: 7, surum: 4, acik, bilesenler: b });

function ac(veri: EmirAlternatifleriCevabi, islemler = ['uretim-emirleri.duzenle']) {
  vi.spyOn(oturum, 'useOturum').mockReturnValue({ data: { islemler } } as never);
  const get = vi.spyOn(api, 'get').mockResolvedValue(veri as never);
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
      <AlternatifSecimi emirId={7} />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  return get;
}

describe('4280 D4: emirde alternatif seçimi', () => {
  it('düzenleme yetkisi yoksa bölüm çizilmez ve sunucu çağrılmaz', () => {
    const get = ac(cevap([bilesen()]), ['uretim-emirleri.gor']);
    expect(screen.queryByText('Alternatif malzeme')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('koşul rozetleri görünür; koşul dışı seçenek seçilemez ve nedeni yazılır', async () => {
    ac(cevap([bilesen({
      secenekler: [
        secenek({ no: 21, kod: 'ORN-ALT-1', ekIslem: 'Isil islem' }),
        secenek({ no: 22, kod: 'ORN-ALT-2', kosul: { sonuc: 'gecmez', nedenler: ['mamul kapsam dışı'] }, engel: 'Koşul dışı: mamul kapsam dışı' }),
      ],
    })]));
    fireEvent.click(await screen.findByRole('button', { name: /Alternatif seç/ }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('Geçer')).toBeTruthy();
    expect(within(pencere).getByText('Koşul dışı')).toBeTruthy();
    expect(within(pencere).getByText('Ek işlem: Isil islem')).toBeTruthy();
    expect(within(pencere).getByText('Koşul dışı: mamul kapsam dışı')).toBeTruthy();
    const radyolar = within(pencere).getAllByRole('radio') as HTMLInputElement[];
    expect(radyolar[0]!.checked).toBe(true);
    expect(radyolar[1]!.disabled).toBe(true);
  });

  it('müşteri onayı gereken seçenekte onay seçilmeden gönderilmez; seçilince onayla gider', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ surum: 5 } as never);
    ac(cevap([bilesen({
      secenekler: [secenek({
        no: 21, kod: 'ORN-ALT-1', kosul: { sonuc: 'onay-ister', nedenler: ['müşteri onayı gerekir'] },
        onaylar: [
          { id: 51, onayNo: 'ORN-ONAY-1', firmaAd: 'ORN-FIRMA', baslangic: '2026-01-01', bitis: null, kalan: '20.000', neden: null, ozetDegisti: false },
          { id: 52, onayNo: 'ORN-ONAY-2', firmaAd: 'ORN-FIRMA', baslangic: '2026-01-01', bitis: '2026-02-01', kalan: '20.000', neden: 'süresi dolmuş', ozetDegisti: false },
        ],
      })],
    })]));
    fireEvent.click(await screen.findByRole('button', { name: /Alternatif seç/ }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('Müşteri onayıyla')).toBeTruthy();
    const gonder = within(pencere).getByRole('button', { name: /Alternatifle değiştir/ }) as HTMLButtonElement;
    expect(gonder.disabled).toBe(true);
    expect(within(pencere).getByText('Müşteri onayını seçin.')).toBeTruthy();
    const onay2 = within(pencere).getByRole('radio', { name: /ORN-ONAY-2/ }) as HTMLInputElement;
    expect(onay2.disabled).toBe(true);
    fireEvent.click(within(pencere).getByRole('radio', { name: /ORN-ONAY-1/ }));
    expect(gonder.disabled).toBe(false);
    fireEvent.click(gonder);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/uretim-emirleri/7/alternatif-sec',
      { anaNo: 10, alternatifNo: 21, onayId: 51, belirsizKabul: false, kapsamDegistiKabul: false, ppapKabul: false, surum: 4 }, expect.anything()));
  });

  it('belirsiz koşul ve kapsamı değişen onay teyit ister; teyitle gider', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ surum: 5 } as never);
    ac(cevap([bilesen({
      secenekler: [secenek({ no: 21, kod: 'ORN-ALT-1', kosul: { sonuc: 'belirsiz', nedenler: ['siparişsiz emirde müşteri bilinmiyor'] } })],
    })]));
    fireEvent.click(await screen.findByRole('button', { name: /Alternatif seç/ }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('Koşul doğrulanamadı')).toBeTruthy();
    const gonder = within(pencere).getByRole('button', { name: /Alternatifle değiştir/ }) as HTMLButtonElement;
    expect(gonder.disabled).toBe(true);
    fireEvent.click(within(pencere).getByLabelText('Okudum, yine de seç'));
    fireEvent.click(gonder);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/uretim-emirleri/7/alternatif-sec',
      { anaNo: 10, alternatifNo: 21, onayId: null, belirsizKabul: true, kapsamDegistiKabul: false, ppapKabul: false, surum: 4 }, expect.anything()));
  });

  it('kapsamı değişen onay seçilince uyarı ve teyit gelir', async () => {
    ac(cevap([bilesen({
      secenekler: [secenek({
        no: 21, kod: 'ORN-ALT-1', kosul: { sonuc: 'onay-ister', nedenler: [] },
        onaylar: [{ id: 51, onayNo: 'ORN-ONAY-1', firmaAd: 'ORN-FIRMA', baslangic: '2026-01-01', bitis: null, kalan: null, neden: null, ozetDegisti: true }],
      })],
    })]));
    fireEvent.click(await screen.findByRole('button', { name: /Alternatif seç/ }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('Kapsam değişti')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('radio', { name: /ORN-ONAY-1/ }));
    expect(within(pencere).getByRole('alert').textContent).toContain('kapsamı değişti');
    expect((within(pencere).getByRole('button', { name: /Alternatifle değiştir/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Geri al yalnız emirde elle seçilen ikamede görünür ve gönderilir', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ surum: 5 } as never);
    const ikame = { alternatifNo: 21, kod: 'ORN-ALT-1', kart: null, zaman: '2026-12-09T08:00:00+03:00', onayNo: 'ORN-ONAY-1', miktar: '12.000', asim: false };
    ac(cevap([
      bilesen({ anaNo: 10, ikame: { ...ikame, kaynak: 'Üretim emri', geriAlinir: true } }),
      bilesen({ anaNo: 11, anaKod: 'ORN-HAM-2', ikame: { ...ikame, alternatifNo: 22, kod: 'ORN-ALT-2', kaynak: 'Satın alma ORN-SA-1', onayNo: null, miktar: null, geriAlinir: false } }),
    ]));
    expect(await screen.findByText('Müşteri onayı ORN-ONAY-1 · 12 düşüldü')).toBeTruthy();
    const dugmeler = screen.getAllByRole('button', { name: /Geri al/ });
    expect(dugmeler).toHaveLength(1);
    fireEvent.click(dugmeler[0]!);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/uretim-emirleri/7/alternatif-geri-al', { alternatifNo: 21, surum: 4 }, expect.anything()));
  });

  it('kapanmış emirde seçim düğmesi yoktur', async () => {
    ac(cevap([bilesen({ secenekler: [secenek({ no: 21, kod: 'ORN-ALT-1' })] })], false));
    expect(await screen.findByText('Kapanmış emirde alternatif değiştirilmez.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Alternatif seç/ })).toBeNull();
  });

  it('D6a: onaylı PPAP uyarısı teyit ister ve ppapKabul ile gider', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ surum: 5 } as never);
    ac(cevap([bilesen({ secenekler: [secenek({ no: 21, kod: 'ORN-ALT-1', ppap: true })] })]));
    fireEvent.click(await screen.findByRole('button', { name: /Alternatif seç/ }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByRole('alert').textContent).toContain('onaylı PPAP');
    const gonder = within(pencere).getByRole('button', { name: /Alternatifle değiştir/ }) as HTMLButtonElement;
    expect(gonder.disabled).toBe(true);
    expect(within(pencere).getByText('Uyarıyı okuyup onaylayın.')).toBeTruthy();
    fireEvent.click(within(pencere).getByLabelText('Okudum, yine de seç'));
    fireEvent.click(gonder);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/uretim-emirleri/7/alternatif-sec',
      { anaNo: 10, alternatifNo: 21, onayId: null, belirsizKabul: false, kapsamDegistiKabul: false, ppapKabul: true, surum: 4 }, expect.anything()));
  });

  it('D6a r5: satın almadan gelip koşula uymayan alternatif bileşen satırında yazar; ihtiyaç Türkçe sayıyla', async () => {
    ac(cevap([bilesen({ ihtiyac: '12.500', satinAlmaUymayan: { talepNo: 'ORN-T-9', alternatifKod: 'ORN-ALT-2', neden: 'mamul kapsam dışı' } })]));
    expect(await screen.findByText('Satın alma ORN-T-9 ile ORN-ALT-2 alındı; bu emrin koşuluna uymadı (mamul kapsam dışı). Alternatif stokta.')).toBeTruthy();
    expect(screen.getByText('12,5 kg')).toBeTruthy();
  });
});
