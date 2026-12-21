import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonSepetiSatiri } from '#paylasilan/sozlesme/stok.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { cihazYazicisiKaydet } from '../etiket-merkezi/disari.ts';
import { json, sunucuKur } from './test-ortak.tsx';
import { SepetSatiri } from './sepet-satirlari.tsx';
import { etiketDurumu } from './uretim-etiketi.tsx';

// 4570 D2 (Test plan T23-T25): aynı istasyon ve fason satırında teslimsiz "Etiket bas"; adet etiketsiz kalanla sınırlı, "Etiketli X / Y",
// kalan sıfırsa "Yeniden bas". İki görünüm (terminal satırı ve Okut sade kartı) aynı davranır. Veriler ORN-/Deneme.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek', 'etiket-merkezi.bas'] };
const SATIR: IstasyonSepetiSatiri = {
  malzemeId: 901, kod: 'ORN-YM-1', ad: 'ORN-Deneme mil', partiId: 4, partiEtiketi: 'ORN-LT-1', statuId: 7, miktar: '399.000', yolda: '0.000', uretimEmriId: 30,
  getiren: 'Deneme Kişi', gelis: '2026-10-14T07:00:00+03:00', koken: 'uretim', sonraki: null, sonrakiYok: 'ayni-istasyon', sonrakiAdim: { opNo: 20, ad: 'ORN-Torna' },
};
const ETIKET = (id: number, miktar: string, etiketlenen: string, etiketsiz: string) => ({ etiket: { id, no: `ET-${String(id).padStart(6, '0')}`, miktar }, etiketlenen, etiketsiz });

function ac(x: IstasyonSepetiSatiri, sade: boolean) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><ul><SepetSatiri istasyonId={2} x={x} emirler={[]} emirli sade={sade} /></ul></BildirimSaglayici></QueryClientProvider>);
}
// Basma izni oturumdan okunur; ileti izin bilinmeden "basma izni yok" derdi.
const oturumOkundu = () => act(async () => { await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([a]) => String(a).endsWith('/oturum'))).toBe(true)); });
const ortak = { 'GET /stok/statuler': () => json(200, { statuler: [] }), 'GET /stok/teslim-kutusu': () => json(404, {}) };

describe('4570 teslimsiz üretim etiketi', () => {
  for (const sade of [false, true]) {
    const gorunum = sade ? 'Okut sade kartı' : 'terminal satırı';
    it(`${gorunum}: aynı istasyon satırında Etiket bas; adet varsayılanı etiketsiz kalan, fazlası girilemez; gövde satırın anahtarı ve istek kimliği`, async () => {
      cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'ORN yazıcı', sablonAnahtar: 'teslim-100x50', sablonAd: 'Malzeme etiketi' });
      const istekler = sunucuKur(OPERATOR, {
        ...ortak,
        'POST /stok/uretim-etiketleri': () => json(200, ETIKET(1, '150.000', '150', '249')),
        'POST /etiket-merkezi/sablonlar/teslim-100x50/bas': () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
      });
      ac({ ...SATIR, etiketlenen: '0' }, sade);
      const adet = await screen.findByLabelText('Etiketlenecek adet');
      expect((adet as HTMLInputElement).value).toBe('399');
      expect(screen.queryByRole('button', { name: 'Etiket bas ve teslim et' })).toBeNull();
      fireEvent.change(adet, { target: { value: '400' } });
      expect(screen.getByText('En çok 399.')).toBeTruthy();
      fireEvent.change(adet, { target: { value: '0' } });
      expect(screen.getByText('Sıfırdan büyük olmalı; en çok 399.')).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Etiket bas' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.change(adet, { target: { value: '150' } });
      fireEvent.click(screen.getByRole('button', { name: 'Etiket bas' }));
      expect(await screen.findByText('Etiket basıldı · ET-000001')).toBeTruthy();
      const yazma = istekler.find((i) => i.yol === '/stok/uretim-etiketleri')!;
      expect(yazma.govde).toMatchObject({ istasyonId: 2, malzemeId: 901, partiId: 4, statuId: 7, uretimEmriId: 30, miktar: '150' });
      expect(istekler.find((i) => i.yol === '/etiket-merkezi/sablonlar/teslim-100x50/bas')?.govde).toMatchObject({ kayit: { tur: 'uretim-etiketi', idler: [1] } });
      const cagri = vi.mocked(fetch).mock.calls.find(([a]) => String(a).endsWith('/stok/uretim-etiketleri'))!;
      expect(new Headers(cagri[1]?.headers).get(ISTEK_KIMLIGI_BASLIGI)).toBeTruthy();
    });
  }

  it('ardışık iki Etiket bas ayrı istek kimliğiyle gider (ikincisi ilk etiketi geri almaz)', async () => {
    let n = 0;
    const istekler = sunucuKur(OPERATOR, { ...ortak, 'POST /stok/uretim-etiketleri': () => { n += 1; return json(200, ETIKET(10 + n, '10.000', String(10 * n), String(399 - 10 * n))); } });
    ac(SATIR, false);
    const adet = await screen.findByLabelText('Etiketlenecek adet');
    for (let i = 0; i < 2; i += 1) {
      fireEvent.change(adet, { target: { value: '10' } });
      fireEvent.click(screen.getByRole('button', { name: 'Etiket bas' }));
      await waitFor(() => expect(istekler.filter((x) => x.yol === '/stok/uretim-etiketleri')).toHaveLength(i + 1));
      await waitFor(() => expect((screen.getByRole('button', { name: 'Etiket bas' }) as HTMLButtonElement).disabled).toBe(false));
    }
    const [ilk, ikinci] = istekler.filter((x) => x.yol === '/stok/uretim-etiketleri').map((x) => (x.govde as { kaynakKimligi: string }).kaynakKimligi);
    expect(ilk).toBeTruthy();
    expect(ikinci).not.toBe(ilk);
  });

  it('varsayılan adet değişmezse miktar gönderilmez (sunucu etiketsiz kalanın hepsini basar); fason satırı da etiketlenir', async () => {
    const istekler = sunucuKur(OPERATOR, { ...ortak, 'POST /stok/uretim-etiketleri': () => json(200, ETIKET(2, '30.000', '30', '0')) });
    ac({ ...SATIR, miktar: '30.000', sonrakiYok: 'fason', sonrakiAdim: { opNo: 30, ad: 'ORN-Isıl işlem' } }, true);
    fireEvent.click(await screen.findByRole('button', { name: 'Etiket bas' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/uretim-etiketleri')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/uretim-etiketleri')!.govde).not.toHaveProperty('miktar');
  });

  it('yazıcı yoksa kayıt yazılır, ileti satırdan yeniden basmayı söyler', async () => {
    sunucuKur(OPERATOR, { ...ortak, 'POST /stok/uretim-etiketleri': () => json(200, ETIKET(3, '399.000', '399', '0')) });
    ac(SATIR, false);
    await oturumOkundu();
    fireEvent.click(await screen.findByRole('button', { name: 'Etiket bas' }));
    expect(await screen.findByText("Etiket kaydedildi · ET-000003; bu cihazda yazıcı seçili değil. Etiket Basılacaklar'da bekliyor; satırdan da yeniden basabilirsiniz.")).toBeTruthy();
  });

  it('kısmi etiket: Etiketli X / Y ve kalan varsayılan; kalan sıfırsa adet yok, Yeniden bas son etiketi ister', async () => {
    const istekler = sunucuKur(OPERATOR, { ...ortak, 'POST /stok/uretim-etiketleri': () => json(200, ETIKET(4, '249.000', '399', '0')) });
    ac({ ...SATIR, etiketlenen: '150', sonEtiketId: 4 }, false);
    expect(await screen.findByText('Etiketli 150 / 399')).toBeTruthy();
    expect((screen.getByLabelText('Etiketlenecek adet') as HTMLInputElement).value).toBe('249');
    cleanup();
    ac({ ...SATIR, etiketlenen: '399', sonEtiketId: 4 }, true);
    expect(await screen.findByText('Etiketli 399 / 399')).toBeTruthy();
    expect(screen.queryByLabelText('Etiketlenecek adet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden bas' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/uretim-etiketleri')).toBe(true));
    expect(istekler.find((i) => i.yol === '/stok/uretim-etiketleri')!.govde).toMatchObject({ yeniden: true });
  });

  it('T24: sonraki istasyon satırında bugünkü Etiket bas ve teslim et; teslimsiz Etiket bas yok. Teslimden gelen satırda da yok', async () => {
    sunucuKur(OPERATOR, ortak);
    ac({ ...SATIR, sonraki: { istasyonId: 3, kod: 'TS3', ad: 'ORN-Taşlama', opNo: 30 }, sonrakiYok: null, sonrakiAdim: null }, false);
    expect(await screen.findByRole('button', { name: 'Etiket bas ve teslim et' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Etiket bas' })).toBeNull();
    cleanup();
    ac({ ...SATIR, koken: 'teslim' }, false);
    await screen.findByText(/ORN-Deneme mil/);
    expect(screen.queryByRole('button', { name: 'Etiket bas' })).toBeNull();
  });

  it('sayım düzeltmesi sepeti etiketlenenin altına indirince fazla söylenir', () => {
    expect(etiketDurumu({ miktar: '349.000', etiketlenen: '399' })).toEqual({ etiketli: 399000, toplam: 349000, etiketsiz: '0.000', fazla: '50.000' });
  });
});
