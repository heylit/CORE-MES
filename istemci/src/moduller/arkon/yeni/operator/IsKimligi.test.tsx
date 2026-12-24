import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IsKimligi } from './IsKimligi.tsx';
import type { DurumOzeti } from './DurumGostergesi.tsx';
import type { Is } from './tipler.ts';

// 4696: ekrandaki işin tek kartı. Parça ve emir adları uydurmadır.
afterEach(cleanup);

const IS = {
  no: 'UE-ORN-1', part: 'ORN flanş', op: 'Op 30 · Freze', state: 'running', due: '', target: 1200, good: 0, scrap: 0, pins: [],
  pkg: { id: 'pk-1', no: 'UE-ORN-1', part: 'ORN flanş', partNo: 'ORN-MM-1', op: 'Op 30 · Freze', rev: 'B', proje: 'ORN-P' },
} as unknown as Is;
const OZET = { durum: 'calisiyor', kelime: 'Çalışıyor', simge: 'play', neden: null } as unknown as DurumOzeti;

function ciz(ek: Partial<Parameters<typeof IsKimligi>[0]> = {}) {
  const ac = vi.fn(), rotaAc = vi.fn(), siraAc = vi.fn();
  render(<IsKimligi is={IS} oz={OZET} since={null} ac={ac} rota={{ metin: '2/5', ac: rotaAc }} adim={{ sira: 3, toplam: 5 }} sira={{ n: 4, ac: siraAc }} {...ek} />);
  return { ac, rotaAc, siraAc, kart: screen.getByRole('region', { name: 'Aktif iş emri' }) };
}

describe('iş kartı (4696)', () => {
  it('önce parça adı, sonra üretim emri ve operasyon; kod, Rev ve proje ikincil satırda', () => {
    const { kart, ac } = ciz();
    const yazi = kart.textContent ?? '';
    const sira = ['Çalışıyor', 'ORN flanş', 'ORN-MM-1', 'Rev B', 'Proje ORN-P', 'UE-ORN-1', 'Op 30 · Freze'].map((x) => yazi.indexOf(x));
    expect(sira.every((x) => x >= 0)).toBe(true);
    expect([...sira].sort((a, b) => a - b)).toEqual(sira);
    fireEvent.click(within(kart).getByRole('button', { name: 'Aktif iş: ORN flanş · bilgileri aç' }));
    expect(ac).toHaveBeenCalledTimes(1);
  });

  it('genişte hedef, Sıradaki işler ve Rota karttadır; dokununca kendi pencerelerini açar', () => {
    const { kart, rotaAc, siraAc } = ciz();
    expect(kart.textContent).toMatch(/Hedef1\.200 adet/);
    fireEvent.click(within(kart).getByRole('button', { name: /^Sıradaki işler/ }));
    fireEvent.click(within(kart).getByRole('button', { name: 'Rota 2/5' }));
    expect([siraAc.mock.calls.length, rotaAc.mock.calls.length]).toEqual([1, 1]);
  });

  it('işlenecek parçası kalmayan CORE işinde hedef 0 yazar; hedefi girilmemiş yerel işte çizgi kalır (4755)', () => {
    const core = ciz({ is: { ...IS, target: 0, pkg: { ...IS.pkg, tmi: { isEmriId: 7 } } } as unknown as Is });
    expect(core.kart.textContent).toMatch(/Hedef0 adet/);
    cleanup();
    expect(ciz({ is: { ...IS, target: 0 } }).kart.textContent).toMatch(/Hedef—/);
  });

  it('telefonda adım sırası operasyonun yanında; hedef ve işler tekrarlanmaz, sayaç kartın içinde, operasyona dokununca rota açılır', () => {
    const { kart, rotaAc } = ciz({ telefon: true, children: <p>sayaç</p> });
    expect(within(kart).getByText('Operasyon · adım 3/5')).toBeTruthy();
    expect(within(kart).getByText('sayaç')).toBeTruthy();
    expect(kart.textContent).not.toContain('Hedef');
    expect(within(kart).getAllByRole('button')).toHaveLength(2);
    fireEvent.click(within(kart).getByRole('button', { name: /^Operasyon .* · rotayı aç$/ }));
    expect(rotaAc).toHaveBeenCalledTimes(1);
  });

  it('acil iş yazıyla belirtilir, durma nedeni durumun yanındadır; ikisi de yoksa yazmaz', () => {
    const { kart } = ciz({ is: { ...IS, urgent: true } as Is, oz: { ...OZET, neden: 'Takım kırıldı' } as DurumOzeti });
    expect(within(kart).getByText('Acil')).toBeTruthy();
    expect(within(kart).getByText('Takım kırıldı')).toBeTruthy();
    cleanup();
    expect(ciz().kart.textContent).not.toContain('Acil');
  });

  it('iş yokken durum hapı, işler ve bilgi düğmesi çizilmez', () => {
    const { kart } = ciz({ is: { ...IS, empty: true, no: '—', part: 'Bu istasyona atanmış iş yok', op: 'IST-1 · Deneme tezgah' } as Is });
    expect(within(kart).getByRole('heading', { name: 'Bu istasyonda iş yok' })).toBeTruthy();
    expect(kart.textContent).toMatch(/IST-1 · Deneme tezgah.*paket gönderilince burada görünür/);
    expect(kart.textContent).not.toContain('—');
    expect(within(kart).queryAllByRole('button')).toHaveLength(0);
    expect(within(kart).queryByRole('status')).toBeNull();
  });

  it('parça adı boşsa emir numarası, revizyon ve proje yoksa boş etiket yazmaz', () => {
    const { kart } = ciz({ is: { ...IS, part: '', pkg: { ...IS.pkg, rev: '', proje: '' } } as unknown as Is });
    expect(within(kart).getByRole('button', { name: 'Aktif iş: UE-ORN-1 · bilgileri aç' })).toBeTruthy();
    expect(kart.textContent).not.toMatch(/Rev|Proje/);
  });
});
