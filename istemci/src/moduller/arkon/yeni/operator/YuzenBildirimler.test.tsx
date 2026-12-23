import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { YUZEN_BILDIRIM_MS } from './kurallar.ts';
import type { TerminalUyarisi } from './Parcalar.tsx';
import { YuzenBildirimler } from './YuzenBildirimler.tsx';

const engel: TerminalUyarisi = { anahtar: 'hz', simge: 'x', metin: 'Başlatılamaz · eksik: ORN aparat', ton: 'durdu' };
const uyari: TerminalUyarisi = { anahtar: 'not', simge: 'alert', metin: 'ORN bağlama notu', ton: 'ayar' };
const uyari2: TerminalUyarisi = { anahtar: 'devir', simge: 'alert', metin: 'ORN vardiya notu', ton: 'ayar' };
const ac = vi.fn();
const ciz = (liste: readonly TerminalUyarisi[], ek: { is?: string; gizli?: boolean; yuva?: HTMLElement | null } = {}) => (
  <YuzenBildirimler liste={liste} is={ek.is ?? 'IE-1'} ac={ac} yuva={ek.yuva ?? null} geriAlTusta gizli={ek.gizli ?? false} />
);
const kartlar = () => [...document.querySelectorAll('.tc-ay1-yuzen-kart')].map((e) => e.getAttribute('aria-label'));
const gec = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('yüzen bildirimler (4696)', () => {
  beforeEach(() => { vi.useFakeTimers(); ac.mockClear(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('uyarı süresi dolunca çekilir; engel kapatılana kadar durur ve alert olarak okunur', () => {
    render(ciz([uyari, engel]));
    expect(kartlar()).toEqual([engel.metin]);
    expect(screen.getByRole('button', { name: '+1 bildirim daha' })).toBeTruthy();
    gec(YUZEN_BILDIRIM_MS);
    expect(kartlar()).toEqual([engel.metin]);
    expect(screen.queryByRole('button', { name: /bildirim daha/ })).toBeNull();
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

  it('tek kart durur, engel öndedir; kalanın sayısı listeyi açar (4749)', () => {
    render(ciz([uyari, uyari2, engel]));
    expect(kartlar()).toEqual([engel.metin]);
    fireEvent.click(screen.getByRole('button', { name: '+2 bildirim daha' }));
    expect(ac).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Bildirimi kapat' }));
    expect(kartlar()).toEqual([uyari.metin]);
  });

  it('yeni sonuç eski hatanın önündedir, arkadaki hata sayıyı kırmızı yapar; sonuç kalkınca hata görünür (4749)', () => {
    const ileti = (no: number, ton: 'calisiyor' | 'durdu', metin: string): TerminalUyarisi => ({ anahtar: `ileti:${String(no)}`, simge: 'check', metin, ton, kapat: () => undefined });
    const sonuc = ileti(2, 'calisiyor', '5 adet alındı'), hata = ileti(1, 'durdu', 'ORN teslim alınamadı');
    const { rerender } = render(ciz([sonuc, hata]));
    expect(kartlar()).toEqual([sonuc.metin]);
    expect(screen.getByRole('button', { name: '+1 bildirim daha' }).getAttribute('data-durum')).toBe('durdu');
    rerender(ciz([hata, uyari]));
    expect(kartlar()).toEqual([hata.metin]);
    expect(screen.getByRole('button', { name: '+1 bildirim daha' }).getAttribute('data-durum')).toBeNull();
  });

  it('kart verilen yuvada çizilir; pencere açıkken kabuğun köşesine çıkar, kapanınca yuvaya döner (4749)', async () => {
    vi.useRealTimers();
    const yuva = document.body.appendChild(document.createElement('div'));
    render(ciz([engel], { yuva }));
    expect(yuva.querySelector('.tc-ay1-yuzen-kart')).not.toBeNull();
    const perde = document.createElement('div');
    perde.className = 'tc-perde';
    document.body.appendChild(perde);
    await waitFor(() => { expect(document.querySelector('body > .tc-bildirimler .tc-ay1-yuzen-kart')).not.toBeNull(); });
    expect(yuva.querySelector('.tc-ay1-yuzen-kart')).toBeNull();
    perde.remove();
    await waitFor(() => { expect(yuva.querySelector('.tc-ay1-yuzen-kart')).not.toBeNull(); });
    expect(kartlar()).toEqual([engel.metin]);
    yuva.remove();
  });

  it('metne dokununca bildirimin kendi yeri, yoksa liste açılır; eylem kartı kapatıp işi yapar', () => {
    const git = vi.fn(), yap = vi.fn(), kapat = vi.fn();
    const { rerender } = render(ciz([{ ...engel, ac: git }]));
    fireEvent.click(screen.getByRole('button', { name: engel.metin }));
    expect(git).toHaveBeenCalledTimes(1);
    expect(ac).not.toHaveBeenCalled();
    expect(kartlar()).toEqual([]);
    rerender(ciz([{ ...engel, ac: git }, { ...uyari, anahtar: 'ileti:1', kapat, eylem: { etiket: 'Bekleyenleri aç', yap } }]));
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
