import { useMemo, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { PLANLAMA_ISLEMI } from '../../planlama-menusu.ts';
import { ACILIS_OLCEGI, BOS_SECIM } from '../gorunumler.ts';
import type { CalismaKomutu } from '../kayit.ts';
import { otomatikUygulaSifirla } from '../motor/atolye/gonder.ts';
import { planKurSifirla } from '../motor/coz.ts';
import { SeritYuvasi, type SeritYuvalari } from '../motor/ust/yuva.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { saatiSabitle } from '../test-saati.ts';
import type { PlanlamaDeposu } from '../veri.ts';
import { yetkiKur } from '../yetki.ts';
import { Kokpit } from './index.tsx';
import { GORUNUM_ANAHTARI, gorunumCoz } from './kokpit-gorunum.ts';
import { bakisSec, kipSec } from './kokpit-test-gorunum.ts';
import { TERCIH_ANAHTARI as ESKI_SIRA_ANAHTARI } from './plan-sirasi-bakis.ts';

// 4662: Kokpit'in tek seçicisi (Bakış: Emirler, Siparişler, İstasyonlar; Kip: Tablo, Kanban, Gantt) ve tam sayfa. Örnek çalışma uydurmadır;
// sunucu çağrısı yok.
saatiSabitle(ornekCalisma);
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); otomatikUygulaSifirla(); planKurSifirla(); localStorage.clear(); });

const DEPO = { durum: null, planSurumu: null, senaryolar: null, calismaSurumu: 4, receteRotaKaydi: null } as unknown as PlanlamaDeposu;
const KOMUT: CalismaKomutu = {
  degistir: () => false, geriAl: () => true, geriAlinabilir: () => false, geriAdimlari: () => [],
  geriDon: () => true, yinele: () => true, yinelenebilir: () => false, kaydet: () => Promise.resolve(4),
};
function Yuvali({ children }: { children: ReactNode }) {
  const [y, kur] = useState<SeritYuvalari>({ satir: null, alt: null });
  const bag = useMemo(() => ({
    satir: (el: HTMLElement | null) => { kur((x) => (x.satir === el ? x : { ...x, satir: el })); },
    alt: (el: HTMLElement | null) => { kur((x) => (x.alt === el ? x : { ...x, alt: el })); },
  }), []);
  return (
    <SeritYuvasi.Provider value={{ ...y, dis: null }}>
      <div ref={bag.satir} /><div ref={bag.alt} />
      {children}
    </SeritYuvasi.Provider>
  );
}
function ac() {
  render(
    <MemoryRouter initialEntries={['/']}><BildirimSaglayici><Yuvali>
      <Kokpit
        depo={DEPO} calisma={ornekCalisma()} komut={KOMUT} git={vi.fn()} yenile={vi.fn()} yetki={yetkiKur([PLANLAMA_ISLEMI, 'plan.yaz'])}
        olcek={ACILIS_OLCEGI} olcekSec={vi.fn()} kaydir={vi.fn()} secim={BOS_SECIM} sec={vi.fn()}
      />
    </Yuvali></BildirimSaglayici></MemoryRouter>,
  );
}
const bas = (grup: 'Bakış' | 'Kip', ad: string): void => { if (grup === 'Bakış') bakisSec(ad as Parameters<typeof bakisSec>[0]); else kipSec(ad as Parameters<typeof kipSec>[0]); };
// Açılır menünün düğmesi seçili olanın adını yazar.
const basili = (grup: 'Bakış' | 'Kip') => [document.querySelector(grup === 'Bakış' ? '.tc-pyq-kg-bakis > button' : '.tc-pyq-kg-kip > button')?.textContent];

describe('Kokpit tek görünüm seçici (4662)', () => {
  it('ilk açılış Emirler · Tablo: Plan sırası tabloda, Gantt yok; ikinci bir mod ya da Plan sırası seçicisi yoktur', () => {
    ac();
    expect(basili('Bakış')).toEqual(['Emirler']);
    expect(basili('Kip')).toEqual(['Tablo']);
    const sira = screen.getByRole('region', { name: 'Plan sırası' });
    expect(sira.getAttribute('data-ps-bakis')).toBe('emir');
    expect(sira.getAttribute('data-ps-kip')).toBe('tablo');
    expect(document.querySelector('.tc-pyq-tahta')).toBeNull();
    expect(screen.queryByRole('group', { name: /modu$/ })).toBeNull();
    expect(within(sira).queryByRole('button', { name: /Tam sayfa/ })).toBeNull();
    // Bakış menüsü her bakışın sayısını yazar (Arayüz 4662 tur 3).
    fireEvent.click(document.querySelector<HTMLButtonElement>('.tc-pyq-kg-bakis > button')!);
    expect(screen.getAllByRole('menuitemradio').map((x) => x.querySelector('.tc-pyq-menu-say')?.textContent)).toEqual([expect.stringMatching(/^\d+$/), expect.stringMatching(/^\d+$/), expect.stringMatching(/^\d+$/)]);
  });

  it('bakış ve kip birlikte seçilir: Gantt kipinde bakış tahtanın satırıdır; seçim saklanır ve yeniden açılışta geri gelir', () => {
    ac();
    bas('Kip', 'Gantt');
    expect(screen.queryByRole('region', { name: 'Plan sırası' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Emirler' })).toBeTruthy();
    bas('Bakış', 'İstasyonlar');
    expect(screen.getByRole('region', { name: 'Tezgâhlar' })).toBeTruthy();
    bas('Kip', 'Kanban');
    const sira = screen.getByRole('region', { name: 'Plan sırası' });
    expect([sira.getAttribute('data-ps-bakis'), sira.getAttribute('data-ps-kip')]).toEqual(['istasyon', 'kanban']);
    expect(JSON.parse(localStorage.getItem(GORUNUM_ANAHTARI) ?? 'null')).toEqual({ bakis: 'istasyon', kip: 'kanban' });
    cleanup();
    ac();
    expect([basili('Bakış'), basili('Kip')]).toEqual([['İstasyonlar'], ['Kanban']]);
    bas('Bakış', 'Siparişler');
    expect(screen.getByRole('region', { name: 'Plan sırası' }).getAttribute('data-ps-bakis')).toBe('siparis');
  });

  it('Tam sayfa Kokpit\'i pencereye yayar; Küçült ve Esc geri döner', () => {
    ac();
    const kok = (): Element | null => document.querySelector('.tc-pyq[data-tam]');
    expect(kok()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tam sayfa' }));
    expect(kok()).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Küçült' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(kok()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tam sayfa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Küçült' }));
    expect(kok()).toBeNull();
  });
});

describe('gorunumCoz (4662)', () => {
  it('saklı görünümü okur; bozuk ya da bilinmeyen değer ilk görünüme düşer; yeni kayıt yoksa eski Plan sırası tercihi alınır', () => {
    expect(gorunumCoz(JSON.stringify({ bakis: 'siparis', kip: 'gantt' }), null)).toEqual({ bakis: 'siparis', kip: 'gantt' });
    expect(gorunumCoz('{bozuk', null)).toEqual({ bakis: 'emir', kip: 'tablo' });
    expect(gorunumCoz(JSON.stringify({ bakis: 'x', kip: 'kanban' }), null)).toEqual({ bakis: 'emir', kip: 'kanban' });
    expect(gorunumCoz(null, null)).toEqual({ bakis: 'emir', kip: 'tablo' });
    expect(gorunumCoz(null, JSON.stringify({ bakis: 'istasyon', kip: 'kanban' }))).toEqual({ bakis: 'istasyon', kip: 'kanban' });
    expect(gorunumCoz(JSON.stringify({ bakis: 'siparis', kip: 'tablo' }), JSON.stringify({ bakis: 'istasyon', kip: 'kanban' }))).toEqual({ bakis: 'siparis', kip: 'tablo' });
  });
  it('eski tercih anahtarı açılışta okunur', () => {
    localStorage.setItem(ESKI_SIRA_ANAHTARI, JSON.stringify({ bakis: 'siparis', kip: 'kanban' }));
    ac();
    expect([basili('Bakış'), basili('Kip')]).toEqual([['Siparişler'], ['Kanban']]);
  });
});
