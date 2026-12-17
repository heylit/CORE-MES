import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonSepetiSatiri } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { cihazYazicisiKaydet } from '../etiket-merkezi/disari.ts';
import { CikanSepet } from './disari.ts';
import { json, sunucuKur } from './test-ortak.tsx';
import { ETIKET_BASILAMADI } from './uretim-etiketi.tsx';

// 4570 D4 (Test plan T26): terminalde Bitir'den sonraki "İş emri tamamlandı" özeti biten emrin çıkan sepetidir (BitenSepet -> CikanSepet,
// Sepetler.test 1337 a). Sonraki adımı aynı istasyondaki satırda özetten "Etiket bas" sepet satırıyla aynı gövdeyi yollar; baskı düşerse
// yalnız ileti çıkar, adım ya da teslim için istek gitmez (adım bitmiş kalır). Veriler ORN-/Deneme.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek', 'etiket-merkezi.bas'] };
const SATIR: IstasyonSepetiSatiri = {
  malzemeId: 901, kod: 'ORN-YM-1', ad: 'ORN-Deneme mil', partiId: 4, partiEtiketi: 'ORN-LT-1', statuId: 7, miktar: '40.000', yolda: '0.000', uretimEmriId: 42,
  getiren: 'Deneme Kişi', gelis: '2026-10-14T07:00:00+03:00', koken: 'uretim', sonraki: null, sonrakiYok: 'ayni-istasyon', sonrakiAdim: { opNo: 20, ad: 'ORN-Torna' },
};
const SEPET_YOLU = 'GET /stok/teslim-kutusu/istasyon-sepetleri';
const sepet = (x: IstasyonSepetiSatiri) => ({ istasyon: { id: 2, kod: 'ORN-T1', ad: 'ORN-Torna 1' }, gelen: { bekleyen: [], yolda: [] }, cikan: [x] });
const ETIKET = { etiket: { id: 61, no: 'ET-000061', miktar: '40.000' }, etiketlenen: '40.000', etiketsiz: '0.000' };

function ozetiAc() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><CikanSepet istasyonId={2} uretimEmriId={42} /></BildirimSaglayici></QueryClientProvider>);
}

describe('4570 D4 Bitir özeti', () => {
  it('aynı istasyon satırında Etiket bas satırın anahtarıyla basar; satır Etiketli 40 / 40 olur, teslim düğmesi yoktur', async () => {
    cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'ORN yazıcı', sablonAnahtar: 'teslim-100x50', sablonAd: 'Malzeme etiketi' });
    let satir = SATIR;
    const istekler = sunucuKur(OPERATOR, {
      'GET /stok/statuler': () => json(200, { statuler: [] }),
      [SEPET_YOLU]: () => json(200, sepet(satir)),
      'POST /stok/uretim-etiketleri': () => { satir = { ...SATIR, etiketlenen: '40', sonEtiketId: 61 }; return json(200, ETIKET); },
      'POST /etiket-merkezi/sablonlar/teslim-100x50/bas': () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
    });
    ozetiAc();
    const dugme = await screen.findByRole('button', { name: 'Etiket bas' });
    expect(screen.queryByRole('button', { name: 'Etiket bas ve teslim et' })).toBeNull();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/oturum')).toBe(true));
    fireEvent.click(dugme);
    await screen.findByText('Etiket basıldı · ET-000061');
    await screen.findByText('Etiketli 40 / 40');
    const govde = istekler.find((i) => i.yol === '/stok/uretim-etiketleri')!.govde as Record<string, unknown>;
    expect(govde).toMatchObject({ istasyonId: 2, malzemeId: 901, partiId: 4, statuId: 7, uretimEmriId: 42 });
    expect(govde).not.toHaveProperty('miktar');
    expect(istekler.find((i) => i.yol.endsWith('/bas'))!.govde).toMatchObject({ yaziciId: 3, kayit: { tur: 'uretim-etiketi', idler: [61] } });
  });

  it('baskı düşerse ileti satırdan yeniden basmayı söyler; adım ya da teslim için istek gitmez', async () => {
    cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'ORN yazıcı', sablonAnahtar: 'teslim-100x50', sablonAd: 'Malzeme etiketi' });
    const istekler = sunucuKur(OPERATOR, {
      'GET /stok/statuler': () => json(200, { statuler: [] }),
      [SEPET_YOLU]: () => json(200, sepet(SATIR)),
      'POST /stok/uretim-etiketleri': () => json(200, ETIKET),
      'POST /etiket-merkezi/sablonlar/teslim-100x50/bas': () => json(502, { kod: 'YAZICI_YOK', mesaj: 'Yazıcıya ulaşılamadı.' }),
    });
    ozetiAc();
    const dugme = await screen.findByRole('button', { name: 'Etiket bas' });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/oturum')).toBe(true));
    fireEvent.click(dugme);
    await screen.findByText(`ET-000061: ${ETIKET_BASILAMADI}`);
    const yazmalar = istekler.filter((i) => i.yontem !== 'GET').map((i) => i.yol);
    expect(yazmalar).toEqual(['/stok/uretim-etiketleri', '/etiket-merkezi/sablonlar/teslim-100x50/bas']);
  });
});
