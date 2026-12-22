import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { YUZEN_BILDIRIM_MS } from './kurallar.ts';
import type { TerminalUyarisi } from './Parcalar.tsx';
import { YuzenBildirimler } from './YuzenBildirimler.tsx';

const engel: TerminalUyarisi = { anahtar: 'hz', simge: 'x', metin: 'Başlatılamaz · eksik: ORN aparat', ton: 'durdu' };
const uyari: TerminalUyarisi = { anahtar: 'not', simge: 'alert', metin: 'ORN bağlama notu', ton: 'ayar' };
const uyari2: TerminalUyarisi = { anahtar: 'devir', simge: 'alert', metin: 'ORN vardiya notu', ton: 'ayar' };
const ac = vi.fn();
const ciz = (liste: readonly TerminalUyarisi[], ek: { is?: string; yer?: 'ust' | 'alt'; gizli?: boolean } = {}) => (
  <YuzenBildirimler liste={liste} is={ek.is ?? 'IE-1'} ac={ac} yer={ek.yer ?? 'alt'} geriAlTusta gizli={ek.gizli ?? false} />
);
const kartlar = () => [...document.querySelectorAll('.tc-ay1-yuzen-kart')].map((e) => e.getAttribute('aria-label'));
const gec = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('yüzen bildirimler (4696)', () => {
  beforeEach(() => { vi.useFakeTimers(); ac.mockClear(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('uyarı süresi dolunca çekilir; engel kapatılana kadar durur ve alert olarak okunur', () => {
    render(ciz([engel, uyari]));
    expect(kartlar()).toEqual([engel.metin, uyari.metin]);
    gec(YUZEN_BILDIRIM_MS);
    expect(kartlar()).toEqual([engel.metin]);
    gec(YUZEN_BILDIRIM_MS * 20);
    expect(screen.getByRole('alert').getAttribute('aria-label')).toBe(engel.metin);
    fireEvent.click(screen.getByRole('button', { name: 'Bildirimi kapat' }));
    expect(screen.queryByRole('region', { name: 'Yeni bildirimler' })).toBeNull();
  });

  it('sonradan gelen bildirim öncekinin süresini baştan başlatmaz', () => {
    const { rerender } = render(ciz([uyari]));
    gec(YUZEN_BILDIRIM_MS - 1000);
    rerender(ciz([uyari2, uyari]));
    gec(1000);
    expect(kartlar()).toEqual([uyari2.metin]);
  });

  it('kapatılan bildirim durum kalkıp geri gelince yeniden açılır; başka işte de açılır', () => {
    const { rerender } = render(ciz([engel]));
    fireEvent.click(screen.getByRole('button', { name: 'Bildirimi kapat' }));
    rerender(ciz([{ ...engel }]));
    expect(kartlar()).toEqual([]);
    rerender(ciz([]));
    rerender(ciz([engel]));
    expect(kartlar()).toEqual([engel.metin]);
    fireEvent.click(screen.getByRole('button', { name: 'Bildirimi kapat' }));
    rerender(ciz([engel], { is: 'IE-2' }));
    expect(kartlar()).toEqual([engel.metin]);
  });

  it('altta en çok iki, üstte tek kart; kalanın sayısı listeyi açar', () => {
    const { rerender } = render(ciz([engel, uyari, uyari2]));
    expect(kartlar()).toEqual([engel.metin, uyari.metin]);
    fireEvent.click(screen.getByRole('button', { name: '+1 bildirim daha' }));
    expect(ac).toHaveBeenCalledTimes(1);
    rerender(ciz([engel, uyari, uyari2], { yer: 'ust' }));
    expect(kartlar()).toEqual([engel.metin]);
    expect(screen.getByRole('button', { name: '+2 bildirim daha' })).toBeTruthy();
  });

  it('metne dokununca bildirimin kendi yeri, yoksa liste açılır; eylem kartı kapatıp işi yapar', () => {
    const git = vi.fn(), yap = vi.fn(), kapat = vi.fn();
    render(ciz([{ ...engel, ac: git }, { ...uyari, anahtar: 'ileti:1', kapat, eylem: { etiket: 'Bekleyenleri aç', yap } }]));
    fireEvent.click(screen.getByRole('button', { name: engel.metin }));
    expect(git).toHaveBeenCalledTimes(1);
    expect(ac).not.toHaveBeenCalled();
    expect(kartlar()).toEqual([uyari.metin]);
    fireEvent.click(screen.getByRole('button', { name: 'Bekleyenleri aç' }));
    expect(kapat).toHaveBeenCalledTimes(1);
    expect(yap).toHaveBeenCalledTimes(1);
  });

  it('Bildirimler sekmesi açıkken kart çizilmez, süre işler', () => {
    const { rerender } = render(ciz([engel, uyari], { gizli: true }));
    expect(kartlar()).toEqual([]);
    gec(YUZEN_BILDIRIM_MS);
    rerender(ciz([engel, uyari]));
    expect(kartlar()).toEqual([engel.metin]);
  });
});
