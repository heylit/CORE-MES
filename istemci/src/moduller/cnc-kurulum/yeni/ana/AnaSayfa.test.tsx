import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { TezgahAyari } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import { save, state } from '../depo.ts';
import { defaults } from '../durum.ts';
import { S } from '../parca-durumu.ts';
import type { HamSonuc } from '../hesap/ham.ts';
import { allMachines, dirtyUsage, magaziniYaz, machine, tezgahlariKur, tools } from '../secici.ts';
import { calisanlariKur, hData } from './ana.ts';

vi.mock('../depo.ts', async (asil) => ({ ...await asil<object>(), save: vi.fn() }));
vi.mock('../gorunum.ts', async (asil) => ({ ...await asil<object>(), useGorunum: () => ({ gorunum: 'home', burada: true, git: vi.fn() }) }));
const yetki = vi.hoisted(() => ({ yazabilir: true }));
vi.mock('../veri.ts', () => ({ useCncYetkisi: () => yetki, seciliEmir: () => null }));

const { AnaSayfa } = await import('./AnaSayfa.tsx');

function ac() { return render(<MemoryRouter><AnaSayfa /></MemoryRouter>); }
function sifirla(): void {
  for (const k of Object.keys(state)) delete (state as Record<string, unknown>)[k];
  Object.assign(state, defaults());
  dirtyUsage();
  S.res = null;
}
afterEach(cleanup);
beforeEach(() => { sifirla(); yetki.yazabilir = true; vi.mocked(save).mockClear(); });

describe('Ana sayfa tezgâh durumu', () => {
  it('yazabilen kişi durumu seçer; seçim kayda yazılır', () => {
    ac();
    const m = allMachines()[0]!;
    fireEvent.change(screen.getByLabelText(`${m.name}: durum`), { target: { value: 'down' } });
    expect((state.mstat as Record<string, string>)[m.id]).toBe('down');
    expect(save).toHaveBeenCalled();
  });

  it('yazamayan kişide durum seçimi yok, yalnız metin', () => {
    yetki.yazabilir = false;
    ac();
    expect(screen.queryByLabelText(`${allMachines()[0]!.name}: durum`)).toBeNull();
    expect(screen.getAllByText('Boşta').length).toBeGreaterThan(0);
  });
});

describe('Girilmemiş veri ve çalışan tezgâh (4957)', () => {
  it('girilmemiş magazin "Girilmedi" yazar ve sayılara girmez; ekranın önerisi kayda yazılmaz', () => {
    expect(tools().some((x) => x !== 'empty')).toBe(true);
    expect(state.tools).toEqual({});
    ac();
    expect(screen.getAllByText('Girilmedi')).toHaveLength(allMachines().length);
    expect(screen.queryByText(/ömürler iyi/)).toBeNull();
    const D0 = hData();
    expect([D0.machines.every((x) => x.fill === 0 && x.cards.length === 0), D0.urgent.length]).toEqual([true, 0]);
    cleanup();
    magaziniYaz();
    dirtyUsage();
    expect(Object.keys(state.tools)).toEqual([machine().id]);
    ac();
    expect(screen.getAllByText('Girilmedi')).toHaveLength(allMachines().length - 1);
  });

  it('üretimde çalışan tezgâh "Çalışıyor" yazar ve elle değiştirilemez; elle seçilmiş eski "çalışıyor" sayılmaz', () => {
    const ayar: TezgahAyari = { tur: 'mill', kontrol: 'heid', konik: 'BT40', cepSayisi: 20, devir: 8000, isMiliDevri: null, canliTakim: null, canliDevir: null, elle: null, modelTuru: null };
    tezgahlariKur([41, 42].map((makineId) => ({ makineId, kod: `ORN-CNC-${String(makineId)}`, ad: 'Deneme freze', istasyonId: 1, aktif: true, ayar, surum: 1 })));
    try {
      calisanlariKur([41]);
      const [bir, iki] = allMachines();
      (state as Record<string, unknown>).mstat = { [bir!.id]: 'down', [iki!.id]: 'run' };
      ac();
      expect(screen.getAllByText('Çalışıyor')).toHaveLength(1);
      expect(screen.getAllByLabelText(/: durum$/).map((x) => (x as HTMLSelectElement).value)).toEqual(['idle']);
    } finally { calisanlariKur([]); tezgahlariKur(null); }
  });
});

describe('Bugünkü üretim kartı', () => {
  // Adet Üretim Terminali'nden girilir (311 a): bugün satır yoksa sıfır değil "Veri yok" görünür.
  it('bugün kayıt yokken sıfır göstermez; bugünkü satırların adedini toplar', () => {
    state.wearLog = [{ ts: new Date(2000, 0, 1).getTime(), mid: 'x', n: 7 }];
    ac();
    expect(screen.getByText('bugün kayıt yok')).toBeTruthy();
    cleanup();
    state.wearLog = [{ ts: Date.now(), mid: 'x', n: 3 }, { ts: Date.now(), mid: 'x', n: 4 }];
    ac();
    expect(screen.getByText('adet kaydedildi')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
  });
});

describe('Program ve ham malzeme kartı', () => {
  it('Ham Malzeme sayfası satırı yalnız ham hesabı varken görünür', () => {
    ac();
    expect(screen.queryByText('Ham Malzeme sayfası')).toBeNull();
    cleanup();
    S.res = { ok: true, label: 'Ø40 × 60', Vp: 1, ratio: 0.42, ms: 1.234 } as HamSonuc;
    ac();
    expect(screen.getByText('Ham Malzeme sayfası')).toBeTruthy();
    expect(screen.getByText('%42')).toBeTruthy();
    expect(screen.getByText('elle girilen')).toBeTruthy();
  });
});
