import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SiparisBagiBekleyenlerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { MalKabul } from './MalKabul.tsx';
import { SiparisBagiBekleyenler } from './SiparisBagiBekleyenler.tsx';
import { DEPOCU, acEkran, json, sunucuKur } from './test-ortak.tsx';

// 4828: siparişin birimindeki karşılığı bilinmeyen fason dönüşü bağlanırken miktar istenir. Değerler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BEKLEYEN: SiparisBagiBekleyenlerCevabi = { satirlar: [{
  satirId: 71, malKabulId: 31, malKabulNo: 'MK-ORN-031', zaman: '2026-12-17T08:10:00.000+00:00', isEmriId: 44, emirNo: 'ORN-UE-7', opNo: 40, firmaId: 5, firmaAdi: 'ORN Kaplamacı',
  malzeme: { malzemeId: 9, kod: 'ORN-YM-9', ad: 'ORN çubuk', birim: 'kg' }, miktar: '2.5',
  adaylar: [{ siparisSatirId: 501, siparisNo: 'ORN-SA-501', kalemAdi: 'ORN Kaplama', kalanMiktar: '10', birim: 'm2', isineBagli: true, farkliKart: false },
    { siparisSatirId: 502, siparisNo: 'ORN-SA-502', kalemAdi: 'ORN Boya', kalanMiktar: '4', birim: 'm2', isineBagli: false, farkliKart: false }],
}] };

describe('sipariş bağı bekleyen fason dönüşü', () => {
  it('sunucu sipariş miktarını isterse nedeni ve alanı çıkar; boşken bağlanmaz, yazılan miktar gider', async () => {
    const NEDEN = 'Sipariş m2, dönen parça kg; kartta dönüşüm yok. Siparişe teslim edilen miktarı (m2) yazın.';
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/fason-siparis-bekleyenler': () => json(200, BEKLEYEN),
      'POST /stok/mal-kabul-satirlari/71/siparis-bagla': (g) => ((g as { siparisMiktari?: string }).siparisMiktari === undefined
        ? json(400, { kod: 'DOGRULAMA', mesaj: NEDEN, alan: 'siparisMiktari' }) : json(200, { satirId: 71, siparisSatirId: 501 })),
    });
    const gidenler = () => istekler.filter((x) => x.yontem === 'POST').map((x) => x.govde);
    acEkran(<SiparisBagiBekleyenler />);
    fireEvent.click(await screen.findByRole('button', { name: 'Siparişe bağla' }));
    const pencere = within(await screen.findByRole('dialog', { name: 'Hizmet siparişine bağla' }));
    expect(pencere.queryByLabelText(/Siparişe teslim/)).toBeNull();
    const siparisSec = (id: string) => { fireEvent.change(pencere.getByLabelText(/Hizmet sipariş satırı/), { target: { value: id } }); };
    siparisSec('501');
    const bagla = () => pencere.getByRole<HTMLButtonElement>('button', { name: 'Bağla' });
    fireEvent.click(bagla());
    const kutu = await pencere.findByLabelText(/Siparişe teslim \(m2\)/);
    expect(screen.getAllByText(NEDEN)).toHaveLength(1);
    expect(bagla().disabled).toBe(true);
    // Bir siparişe yazılan miktar başka siparişe gitmez.
    fireEvent.change(kutu, { target: { value: '9' } });
    siparisSec('502');
    expect(pencere.queryByLabelText(/Siparişe teslim/)).toBeNull();
    siparisSec('501');
    fireEvent.click(bagla());
    fireEvent.change(await pencere.findByLabelText(/Siparişe teslim \(m2\)/), { target: { value: '1,2' } });
    expect(screen.queryByText(NEDEN)).toBeNull();
    expect(pencere.getByText('Siparişte kalan 10 m2')).toBeTruthy();
    fireEvent.click(bagla());
    await waitFor(() => { expect(gidenler()).toEqual([{ siparisSatirId: 501, farkliKartOnayi: false }, { siparisSatirId: 501, farkliKartOnayi: false }, { siparisSatirId: 501, farkliKartOnayi: false, siparisMiktari: '1.2' }]); });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Hizmet siparişine bağla' })).toBeNull(); });
    expect(screen.getByText('MK-ORN-031 siparişe bağlandı; teslim yazıldı.')).toBeTruthy();
  });

  it('5591: satırdan açılan mal kabul penceresinde de bekleyenler sekmesi görünür ve açılır; yazılan kabul durur', async () => {
    const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
    sunucuKur(DEPOCU, {
      'GET /stok/fason-siparis-bekleyenler': () => json(200, BEKLEYEN), 'GET /stok/konumlar': () => json(200, bos), 'GET /stok/mal-kabul': () => json(200, bos), 'GET /stok/depo-sevk': () => json(200, { satirlar: [] }),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [] }), 'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: null }),
    });
    acEkran(<MalKabul gomulu siparisSatirId={41} />);
    fireEvent.change(await screen.findByLabelText(/^İrsaliye no/), { target: { value: 'ORN-IRS-1' } });
    fireEvent.click(await screen.findByRole('tab', { name: /Sipariş bağı bekliyor \(1\)/ }));
    expect(await screen.findByRole('button', { name: 'Siparişe bağla' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Mal kabul' }));
    expect(screen.getByLabelText<HTMLInputElement>(/^İrsaliye no/).value).toBe('ORN-IRS-1');
  });
});
