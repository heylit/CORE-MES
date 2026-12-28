import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BakiyeSatiri } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { SepeteEklePenceresi } from './SepeteEkle.tsx';

// 5419: sepet satırı statü taşımaz; işlem görmüş parça seçenek olmaz, pencere nereden gönderileceğini söyler. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const satir = (id: number, konumKod: string, statuId: number | null, kaliteDurumu: BakiyeSatiri['kaliteDurumu'] = 'serbest') =>
  ({ id, konumId: id, konumKod, malzemeId: 1, partiId: 4, partiEtiketi: null, statuId, kaliteDurumu, miktar: '5.000' }) as BakiyeSatiri;
const ac = (bakiyeler: BakiyeSatiri[], otomatikYok = true) => render(
  <QueryClientProvider client={new QueryClient()}><BildirimSaglayici>
    <SepeteEklePenceresi malzemeId={1} ad="Deneme mil" bakiyeler={bakiyeler} otomatikYok={otomatikYok} kapat={() => undefined} />
  </BildirimSaglayici></QueryClientProvider>);
const ISLENMIS = 'Bu parça işlem gördü, depo sepetine girmez. Sıradaki yeri kartında yazar.';

describe('sepete ekle penceresi', () => {
  it('işlem görmüş parçanın yeri seçenek değildir; işlenmemişin yeri seçili gelir', () => {
    ac([satir(1, 'ORN-A', 7), satir(2, 'ORN-B', null)]);
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.queryByText('ORN-A')).toBeNull();
    expect(screen.getByRole('radio', { name: /ORN-B/ })).toHaveProperty('checked', true);
    expect(screen.queryByText(ISLENMIS)).toBeNull();
  });

  it('lotun hepsi işlem gördüyse nedeni söyler ve eklemez', () => {
    ac([satir(1, 'ORN-A', 7)]);
    expect(screen.getByText(ISLENMIS)).toBeTruthy();
    expect(screen.queryByText('Bu lotun kullanılabilir bakiyesi yok.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sepete ekle' })).toHaveProperty('disabled', true);
  });

  it('hiç kullanılabilir bakiye yoksa bugünkü yazı kalır', () => {
    ac([satir(1, 'ORN-A', null, 'red')]);
    expect(screen.getByText('Bu lotun kullanılabilir bakiyesi yok.')).toBeTruthy();
    expect(screen.queryByText(ISLENMIS)).toBeNull();
  });
});
