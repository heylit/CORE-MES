import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonSepetiSatiri } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { json, sunucuKur } from './test-ortak.tsx';
import { SepetSatiri } from './sepet-satirlari.tsx';

// 4652 D3: Okut > Elimde (sade kart) ve terminalin Çıkan satırı aynı kalıp: emirli ham malzeme satırının başlığı emrin ürünüdür; ham malzeme,
// emir no ve adım durumu altında. Emirsiz satır ve ürün kartındaki satır (urunAd gelmez) bugünkü gibi. Veriler ORN-/Deneme.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const SATIR: IstasyonSepetiSatiri = {
  malzemeId: 901, kod: 'ORN-HM-1', ad: 'ORN-Lama 6061', partiId: 4, partiEtiketi: 'ORN-LT-1', statuId: 7, miktar: '5.000', yolda: '0.000', uretimEmriId: 30, emirNo: 'UE-000030',
  getiren: null, gelis: null, koken: 'uretim', sonraki: { istasyonId: 4, kod: 'F2', ad: 'Freze 2', opNo: 30 }, sonrakiYok: null,
};

function ac(satirlar: IstasyonSepetiSatiri[], sade: boolean) {
  sunucuKur(OPERATOR, { 'GET /stok/statuler': () => json(200, { statuler: [{ id: 7, ad: 'OP 20 torna bitti', malzemeNo: 'ORN-HM-1', urunKodu: 'ORN-FL-A', revizyon: null }] }), 'GET /stok/teslim-kutusu': () => json(404, {}) });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><ul>{satirlar.map((x) => <SepetSatiri key={`${x.uretimEmriId ?? 0}-${x.malzemeId}`} istasyonId={2} x={x} emirler={[]} sade={sade} />)}</ul></BildirimSaglayici></QueryClientProvider>);
}

describe('4652 D3 sepet satırında ürün adı', () => {
  for (const sade of [true, false]) {
    const gorunum = sade ? 'Okut Elimde kartı' : 'terminal Çıkan satırı';
    it(`${gorunum}: emirli satırda başlık ürün, altında ham malzeme ve emir no; aynı ham malzemeden iki emir ürünle ayrılır`, async () => {
      ac([{ ...SATIR, urunAd: 'ORN-Flanş A' }, { ...SATIR, uretimEmriId: 31, emirNo: 'UE-000031', urunAd: 'ORN-Flanş B' }], sade);
      const [a, b] = screen.getAllByRole('listitem').filter((l) => l.parentElement?.tagName === 'UL');
      const baslik = (l: HTMLElement) => within(l).getAllByText(/ORN-/, { selector: 'strong' })[0]!.textContent;
      expect(baslik(a!)).toMatch(/^ORN-Flanş A/);
      expect(baslik(b!)).toMatch(/^ORN-Flanş B/);
      expect(a!.textContent).toMatch(/ORN-Lama 6061 · UE-000030/);
      expect(b!.textContent).toMatch(/ORN-Lama 6061 · UE-000031/);
      if (sade) expect(await within(a!).findByText(/UE-000030 · ORN-FL-A · OP 20 torna bitti/)).toBeTruthy();
    });
    it(`${gorunum}: emirsiz ya da ürün kartındaki satır bugünkü gibi malzemenin adıyla; ürün adı uydurulmaz`, () => {
      ac([{ ...SATIR, uretimEmriId: null, emirNo: null, sonraki: null, sonrakiYok: 'rota-disi' }], sade);
      const strong = screen.getAllByText(/ORN-/, { selector: 'strong' })[0]!;
      expect(strong.textContent).toMatch(/^ORN-Lama 6061/);
      expect(screen.queryByText(/Flanş/)).toBeNull();
      expect(document.querySelector('.tc-stok-kart-alt')).toBeNull();
      const satir = screen.getAllByRole('listitem').find((l) => l.parentElement?.tagName === 'UL')!;
      expect(satir.textContent.match(/ORN-Lama 6061/g)).toHaveLength(1);
    });
  }
});
