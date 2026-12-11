import { useMemo, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { MOD_ANAHTARI } from './kokpit-modu.ts';

// 4395 D1: Tezgâhlar ve Siparişler'in üç modu (Gantt, Tablo · Gantt, Tablo · Kanban). Satırlar ve şerit sonraki dilimlerde; burada
// düğme, görünüm başına hatırlama ve kabuğun açılması sınanır. Örnek çalışma uydurmadır; sunucu çağrısı yok.
saatiSabitle(ornekCalisma);
afterEach(() => { cleanup(); vi.restoreAllMocks(); otomatikUygulaSifirla(); planKurSifirla(); localStorage.removeItem(MOD_ANAHTARI); });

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
const gorunumSec = (ad: string): void => { fireEvent.click(within(screen.getByRole('group', { name: 'Görünüm' })).getByRole('button', { name: ad })); };
const modlar = (g: string) => within(screen.getByRole('group', { name: `${g} modu` })).getAllByRole('button').map((x) => [x.getAttribute('aria-label'), x.getAttribute('aria-pressed')]);

describe('Kokpit Tezgâhlar ve Siparişler modları (4395 D1)', () => {
  it('Emirler\'de mod düğmesi yok; Tezgâhlar\'da üç mod, ilk açılış Gantt (bugünkü tahta)', () => {
    ac();
    expect(screen.queryByRole('group', { name: /modu$/ })).toBeNull();
    gorunumSec('Tezgâhlar');
    expect(modlar('Tezgâhlar')).toEqual([['Gantt', 'true'], ['Tablo · Gantt', 'false'], ['Tablo · Kanban', 'false']]);
    expect(screen.getByRole('region', { name: 'Tezgâhlar' })).toBeTruthy();
  });

  it('mod seçilince kabuk açılır, Gantt kaybolur; seçim görünüm başına saklanır ve yeniden açılışta geri gelir', () => {
    ac();
    gorunumSec('Tezgâhlar');
    fireEvent.click(screen.getByRole('button', { name: 'Tablo · Gantt' }));
    expect(screen.getByRole('region', { name: 'Tezgâhlar: tablo ve Gantt' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Tezgâhlar' })).toBeNull();
    gorunumSec('Siparişler');
    // Siparişler kendi modunda (Gantt) kalır; Tezgâhlar'daki seçim onu değiştirmez.
    expect(modlar('Siparişler')).toEqual([['Gantt', 'true'], ['Tablo · Gantt', 'false'], ['Tablo · Kanban', 'false']]);
    fireEvent.click(screen.getByRole('button', { name: 'Tablo · Kanban' }));
    expect(screen.getByRole('region', { name: 'Siparişler: tablo ve kanban' })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(MOD_ANAHTARI) ?? 'null')).toEqual({ tezgah: 'zaman', siparis: 'karma' });
    cleanup();
    ac();
    gorunumSec('Tezgâhlar');
    expect(modlar('Tezgâhlar')).toEqual([['Gantt', 'false'], ['Tablo · Gantt', 'true'], ['Tablo · Kanban', 'false']]);
    expect(screen.getByRole('region', { name: 'Tezgâhlar: tablo ve Gantt' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Gantt' }));
    expect(screen.getByRole('region', { name: 'Tezgâhlar' })).toBeTruthy();
  });

  it('telefon için kısa ad düğmede durur, tam ad ipucunda; Siparişler Tablo · Kanban emir satırlarıyla açılır', () => {
    ac();
    gorunumSec('Siparişler');
    const d = screen.getByRole('button', { name: 'Tablo · Kanban' });
    expect(d.getAttribute('title')).toBe('Tablo · Kanban');
    expect(d.querySelector('.tc-pyq-mod-kisa')?.textContent).toBe('Kanban');
    fireEvent.click(d);
    const bolum = screen.getByRole('region', { name: 'Siparişler: tablo ve kanban' });
    expect(within(bolum).getByRole('table', { name: 'Emirler' })).toBeTruthy();
    expect(within(bolum).getAllByRole('list', { name: /işleri$/ }).length).toBe(2);
  });

  // 4395 D2: karma mod Kokpit'in süzülmüş kart listesinden çizilir (Gantt'la aynı arama ve durum süzgeci).
  it('Kokpit araması ve Geç süzgeci Tablo · Kanban şeritlerini daraltır', () => {
    ac();
    gorunumSec('Tezgâhlar');
    fireEvent.click(screen.getByRole('button', { name: 'Tablo · Kanban' }));
    const bolum = (): HTMLElement => screen.getByRole('region', { name: 'Tezgâhlar: tablo ve kanban' });
    const emirler = (): string[] => [...new Set([...bolum().querySelectorAll('.tc-pyq-km-kart .tc-pyq-ig-no')].map((b) => b.getAttribute('title') ?? ''))].sort();
    expect(emirler()).toEqual(['2', '3']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: '3' } });
    expect(emirler()).toEqual(['3']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: '' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Durum süzgeci' })).getByRole('button', { name: /Geç/ }));
    expect(emirler()).toEqual(['2']);
  });

  it('planı yazan kişide Tablo · Kanban kartında Taşı ve sürükleme var (Kokpit taşımayı verir)', () => {
    ac();
    gorunumSec('Tezgâhlar');
    fireEvent.click(screen.getByRole('button', { name: 'Tablo · Kanban' }));
    const bolum = screen.getByRole('region', { name: 'Tezgâhlar: tablo ve kanban' });
    expect(within(bolum).getAllByRole('button', { name: /başka tezgâha taşı/ }).length).toBeGreaterThan(0);
    expect(bolum.querySelector('.tc-pyq-km-serit [draggable="true"]')).toBeTruthy();
    expect(within(bolum).queryByText('Planı yalnız yazabilen kişi taşır.')).toBeNull();
  });
});
