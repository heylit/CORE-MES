import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ComponentType } from 'react';
import { MaliyetSayfasi, MalzemeSayfasi, SiparislerSayfasi } from './bolumlu-sayfalar.tsx';
import type { PlanlamaEkranOzellikleri } from './gorunumler.ts';

// Her sekme kendi eski ekranını açar (4246-D2 Test bulgusu): ekranlar adını başlık olarak çizen yerine geçenlerdir; eşleme bu tablodadır,
// kaynaktaki eşlemeden okunmaz.
const ekran = (ad: string) => () => <h2>{ad}</h2>;
vi.mock('./siparis/index.tsx', () => ({ Siparisler: ekran('Siparisler'), Terminler: ekran('Terminler'), TerminVeKar: ekran('TerminVeKar') }));
vi.mock('./sevkiyat/index.tsx', () => ({ Sevkiyat: ekran('Sevkiyat') }));
vi.mock('./malzeme/index.tsx', () => ({ MalzemePlani: ekran('MalzemePlani') }));
vi.mock('./maliyet/index.tsx', () => ({ Maliyetler: ekran('Maliyetler'), GenelGider: ekran('GenelGider') }));

afterEach(cleanup);

const o = { git: vi.fn() } as unknown as PlanlamaEkranOzellikleri;
const BEKLENEN: readonly [string, ComponentType<PlanlamaEkranOzellikleri>, string, readonly [string | null, string, RegExp][]][] = [
  ['siparisler', SiparislerSayfasi, 'Siparişler bölümleri', [[null, 'Siparisler', /^Termin riski/], ['sevkiyat', 'Sevkiyat', /^Sevk takvimi/]]],
  ['malzeme', MalzemeSayfasi, 'Malzeme bölümleri', [[null, 'MalzemePlani', /^İhtiyaç ve satın alma/], ['terminler', 'Terminler', /^Malzeme ve fason terminleri/]]],
  ['maliyetler', MaliyetSayfasi, 'Maliyet bölümleri', [
    [null, 'Maliyetler', /^Maliyetler/], ['giderler', 'GenelGider', /^Genel gider/], ['denge', 'TerminVeKar', /^Termin ve kâr/],
  ]],
];

describe('sekmeli planlama sayfaları', () => {
  for (const [sayfa, Sayfa, etiket, sekmeler] of BEKLENEN) {
    for (const [bolum, ad, sekme] of sekmeler) {
      it(`${sayfa}${bolum ? `?bolum=${bolum}` : ''} ${ad} ekranını açar, sekmesi seçilidir`, async () => {
        render(<MemoryRouter initialEntries={[bolum ? `/plan/${sayfa}?bolum=${bolum}` : `/plan/${sayfa}`]}><Sayfa {...o} /></MemoryRouter>);
        expect(await screen.findByRole('heading', { name: ad })).toBeTruthy();
        expect(screen.getAllByRole('heading')).toHaveLength(1);
        expect(within(screen.getByRole('tablist', { name: etiket })).getByRole('tab', { name: sekme }).getAttribute('aria-selected')).toBe('true');
      });
    }
  }
});
