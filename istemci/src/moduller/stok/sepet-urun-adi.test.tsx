import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonSepetiSatiri } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { json, sunucuKur } from './test-ortak.tsx';
import { SepetSatiri } from './sepet-satirlari.tsx';

// 4652 D3: Okut > Elimde (sade kart) ve terminalin Çıkan satırı aynı kalıp; statüsüz emirli satır ürünle başlar, ham ve emir altta.
// 4660 (kart 2, b): ara stok (statülü) ham malzemesiyle başlar; rozet biten adım, sönük "<ürün> için · <emir>". Serbest emirsiz satır bugünkü gibi. Veriler ORN-/Deneme.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const SATIR: IstasyonSepetiSatiri = {
  malzemeId: 901, kod: 'ORN-HM-1', ad: 'ORN-Lama 6061', partiId: 4, partiEtiketi: 'ORN-LT-1', statuId: 7, miktar: '5.000', yolda: '0.000', uretimEmriId: 30, emirNo: 'UE-000030',
  getiren: null, gelis: null, koken: 'uretim', sonraki: { istasyonId: 4, kod: 'F2', ad: 'Freze 2', opNo: 30 }, sonrakiYok: null,
};

function ac(satirlar: IstasyonSepetiSatiri[], sade: boolean) {
  sunucuKur(OPERATOR, { 'GET /stok/statuler': () => json(200, { statuler: [{ id: 7, ad: 'OP 20 Freze (CNC)', malzemeNo: 'ORN-HM-1', urunKodu: 'ORN-FL-A', urunAd: 'ORN-Flanş A', revizyon: null }] }), 'GET /stok/teslim-kutusu': () => json(404, {}) });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><ul>{satirlar.map((x) => <SepetSatiri key={`${x.uretimEmriId ?? 0}-${x.malzemeId}`} istasyonId={2} x={x} emirler={[]} sade={sade} />)}</ul></BildirimSaglayici></QueryClientProvider>);
}

describe('4652 D3 sepet satırında ürün adı', () => {
  for (const sade of [true, false]) {
    const gorunum = sade ? 'Okut Elimde kartı' : 'terminal Çıkan satırı';
    it(`${gorunum}: ara stokta başlık ham malzeme, rozet biten adım, altta hangi ürün ve emir için; aynı ham malzemeden iki emir ürünle ayrılır`, async () => {
      ac([{ ...SATIR, urunAd: 'ORN-Flanş A' }, { ...SATIR, uretimEmriId: 31, emirNo: 'UE-000031', urunAd: 'ORN-Flanş B' }], sade);
      const [a, b] = screen.getAllByRole('listitem').filter((l) => l.parentElement?.tagName === 'UL');
      const baslik = (l: HTMLElement) => within(l).getAllByText(/ORN-/, { selector: 'strong' })[0]!.textContent;
      expect(await within(a!).findByText('OP 20 ✓ Freze (CNC) bitti')).toBeTruthy();
      expect(baslik(a!)).toMatch(/^ORN-Lama 6061/);
      expect(baslik(b!)).toMatch(/^ORN-Lama 6061/);
      // Dar ekranda da kısa "OP 20 ✓" yok: rozet sarar, işlem adı ve "bitti" kalır (Arayüz 4660 notu 1).
      expect(within(a!).queryByText('OP 20 ✓')).toBeNull();
      expect(within(a!).getByText('ORN-Flanş A için · UE-000030')).toBeTruthy();
      expect(within(b!).getByText('ORN-Flanş B için · UE-000031')).toBeTruthy();
      // Eski uzun statü metni ("ORN-HM-1 (ORN-FL-A · OP 20 ...)") satırda yok; ham malzemenin adı bir kez.
      expect(a!.textContent).not.toContain('ORN-HM-1 (');
      expect(a!.textContent.match(/ORN-Lama 6061/g)).toHaveLength(1);
    });
    it(`${gorunum}: statüsüz emirli satır 4652 D3 gibi ürünle başlar, ham malzeme ve emir altta; rozet yok`, () => {
      ac([{ ...SATIR, statuId: null, urunAd: 'ORN-Flanş A' }], sade);
      const satir = screen.getAllByRole('listitem').find((l) => l.parentElement?.tagName === 'UL')!;
      expect(within(satir).getAllByText(/ORN-/, { selector: 'strong' })[0]!.textContent).toMatch(/^ORN-Flanş A/);
      expect(within(satir).getByText('ham: ORN-Lama 6061 · UE-000030')).toBeTruthy();
      expect(satir.querySelector('.tc-ara-stok')).toBeNull();
    });
    it(`${gorunum}: emirsiz ara stok ham malzemeyle, altta statünün ürünü için; emirsiz serbest satır bugünkü gibi, ürün uydurulmaz`, async () => {
      ac([{ ...SATIR, uretimEmriId: null, emirNo: null, sonraki: null, sonrakiYok: 'rota-disi' }], sade);
      const satir = screen.getAllByRole('listitem').find((l) => l.parentElement?.tagName === 'UL')!;
      expect(within(satir).getAllByText(/ORN-/, { selector: 'strong' })[0]!.textContent).toMatch(/^ORN-Lama 6061/);
      expect(await within(satir).findByText('ORN-Flanş A için')).toBeTruthy();
      cleanup();
      ac([{ ...SATIR, statuId: null, uretimEmriId: null, emirNo: null, sonraki: null, sonrakiYok: 'rota-disi' }], sade);
      const serbest = screen.getAllByRole('listitem').find((l) => l.parentElement?.tagName === 'UL')!;
      expect(within(serbest).getAllByText(/ORN-/, { selector: 'strong' })[0]!.textContent).toMatch(/^ORN-Lama 6061/);
      expect(screen.queryByText(/Flanş/)).toBeNull();
      expect(document.querySelector('.tc-stok-kart-alt, .tc-ara-stok')).toBeNull();
      expect(serbest.textContent.match(/ORN-Lama 6061/g)).toHaveLength(1);
    });
    it(`${gorunum}: 4700 payın bir kısmı başka konumdaysa adedi ve yeri yazar; yoksa not yok`, () => {
      ac([{ ...SATIR, miktar: '3.000', baskaYerde: [{ konumKod: 'IST-9', miktar: '5.000' }] }], sade);
      expect(screen.getByText('5 adet IST-9 konumunda bu emre ayrıldı.')).toBeTruthy();
      cleanup();
      ac([{ ...SATIR, miktar: '3.000', baskaYerde: [{ konumKod: 'IST-9', miktar: '4.000' }, { konumKod: 'ORN-RAF', miktar: '1.000' }] }], sade);
      expect(screen.getByText('4 adet IST-9, 1 adet ORN-RAF konumunda bu emre ayrıldı.')).toBeTruthy();
      cleanup();
      ac([SATIR], sade);
      expect(screen.queryByText(/bu emre ayrıldı/)).toBeNull();
    });
  }
});
