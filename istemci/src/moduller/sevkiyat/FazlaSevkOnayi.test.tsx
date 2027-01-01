import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { FazlaSevkOnayi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import { fazlaOnayiSatirlari, fazlaSevkOku, useFazlaSevkOnayi } from './FazlaSevkOnayi.tsx';
import { fazlaSevkSorusu } from './test-verisi.ts';

const ret = (...s: Parameters<typeof fazlaSevkSorusu>) => new ApiHatasi(409, fazlaSevkSorusu(...s));
type Gonder = (onay?: FazlaSevkOnayi) => Promise<string>;

function Deneme({ gonderimler }: { gonderimler: readonly Gonder[] }) {
  const { sor, pencere } = useFazlaSevkOnayi();
  const [sonuclar, setSonuclar] = useState<string[]>([]);
  const yaz = (s: string) => setSonuclar((l) => [...l, s]);
  return (
    <>
      <button type="button" onClick={() => { for (const g of gonderimler) sor(g).then((c) => yaz(c ?? 'vazgeçildi'), (h: unknown) => yaz(`hata: ${(h as Error).message}`)); }}>Yolla</button>
      <output>{sonuclar.join(', ')}</output>
      {pencere}
    </>
  );
}
const ac = (...gonderimler: Gonder[]) => { render(<Deneme gonderimler={gonderimler} />); fireEvent.click(screen.getByRole('button', { name: 'Yolla' })); };
const sonuc = () => screen.getByRole('status').textContent;
const pencere = () => screen.findByRole('dialog', { name: 'Siparişten fazla sevk' });
afterEach(cleanup);

describe('4819: siparişten fazla sevkin onayı', () => {
  it('fazla yoksa pencere açılmaz; başka hata sorulmadan yükselir', async () => {
    ac(() => Promise.resolve('yazıldı'), () => Promise.reject(new ApiHatasi(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok', ayrinti: { mevcut: '0' } })));
    await waitFor(() => expect(sonuc()).toBe('yazıldı, hata: Yetersiz stok'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sipariş, teslim, birim ve sayılar görünür; onaylanınca aynı komut görülen fazlayla gider', async () => {
    const gonder = vi.fn<Gonder>().mockRejectedValueOnce(ret(
      { takvimId: 7, teslimSira: 2, teslimSayisi: 3, birim: 'kg', siparis: 1000, onceki: 800.5, simdiki: 300, fazla: 100.5 },
      { satirId: 32, siparisNo: 'ORN-SIP-2', kalemSira: 4, satirdaSayilan: 2 },
    )).mockResolvedValue('yazıldı');
    ac(gonder);
    const p = await pencere();
    const satirlar = within(p).getAllByRole('listitem').map((l) => l.textContent);
    expect(satirlar).toHaveLength(2);
    for (const metin of ['ORN-SIP-1 kalem 1', 'Teslim 2/3', 'Sipariş1.000', 'Daha önce800,5', 'Şimdi300', 'Fazla100,5 kg']) expect(satirlar[0]).toContain(metin);
    expect(satirlar[1]).toContain('ORN-SIP-2 kalem 4');
    expect(satirlar[1]).toContain('Teslim satırlarındaki 2 adet fazla bu sayıya girmez.');
    expect(satirlar[1]).not.toMatch(/Teslim \d/);
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de sevk et' }));
    await waitFor(() => expect(sonuc()).toBe('yazıldı'));
    expect(gonder.mock.calls).toEqual([[undefined], [[{ satirId: 31, takvimId: 7, fazla: 100.5 }, { satirId: 32, takvimId: null, fazla: 3 }]]]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('5818: iadenin yerine gidecek adet ve karar bekleyen iade satırda yazar', async () => {
    ac(vi.fn<Gonder>().mockRejectedValue(ret({ iadeYerine: 2, bekleyenIade: 1 })));
    const satir = within(await pencere()).getByRole('listitem').textContent;
    expect(satir).toContain('Siparişin üstüne 2 adet iadenin yerine gider; fazlaya girmez.');
    expect(satir).toContain('Bu kalemde 1 adet iade var; yenisi gönderiliyorsa önce siparişte karar verin.');
  });

  it('vazgeçilince komut yinelenmez', async () => {
    const gonder = vi.fn<Gonder>().mockRejectedValue(ret({}));
    ac(gonder);
    fireEvent.click(within(await pencere()).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(sonuc()).toBe('vazgeçildi'));
    expect(gonder).toHaveBeenCalledTimes(1);
  });

  it('fazla arada büyürse yeni sayılarla yeniden sorulur', async () => {
    const gonder = vi.fn<Gonder>().mockRejectedValueOnce(ret({ fazla: 3 })).mockRejectedValueOnce(ret({ onceki: 2, fazla: 5 })).mockResolvedValue('yazıldı');
    ac(gonder);
    fireEvent.click(within(await pencere()).getByRole('button', { name: 'Yine de sevk et' }));
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('Fazla5 adet'));
    fireEvent.click(within(await pencere()).getByRole('button', { name: 'Yine de sevk et' }));
    await waitFor(() => expect(sonuc()).toBe('yazıldı'));
    expect(gonder.mock.calls[2]).toEqual([[{ satirId: 31, takvimId: null, fazla: 5 }]]);
  });

  it('aynı anda iki soru sırayla gösterilir, biri ötekini düşürmez', async () => {
    const gonder = (ad: string) => vi.fn<Gonder>().mockRejectedValueOnce(ret({ siparisNo: ad })).mockResolvedValue(ad);
    ac(gonder('ORN-A'), gonder('ORN-B'));
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('ORN-A'));
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('ORN-B'));
    fireEvent.click(screen.getByRole('button', { name: 'Yine de sevk et' }));
    await waitFor(() => expect(sonuc()).toBe('vazgeçildi, ORN-B'));
  });

  it('fazlaSevkOku yalnız bu sorunun gövdesini tanır; onay kaydı birim ve yıllı zamanla yazılır', () => {
    expect(fazlaSevkOku(ret({}))).toHaveLength(1);
    expect(fazlaSevkOku(new ApiHatasi(409, { ...fazlaSevkSorusu({}), kod: 'CAKISMA' }))).toBeNull();
    expect(fazlaSevkOku(new ApiHatasi(409, { kod: 'ONAY_GEREKLI', mesaj: 'x' }))).toBeNull();
    expect(fazlaSevkOku(new Error('ağ'))).toBeNull();
    expect(fazlaOnayiSatirlari({ birim: 'kg', fazlaOnaylari: [{ fazla: '2.5000', siparisAdedi: '10.0000', kisiAd: null, zaman: '2026-12-23T07:05:00Z' }] }))
      .toEqual([{ adet: '2,5 kg', siparis: '10', kisi: '—', zaman: '23.12.2026 10:05', not: null }]);
    expect(fazlaOnayiSatirlari({ birim: null })).toEqual([]);
  });
});
