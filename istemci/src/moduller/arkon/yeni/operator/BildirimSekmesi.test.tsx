import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BildirimSekmesi } from './BildirimSekmesi.tsx';
import { SIMGELER } from '../../../../ortak/tasarim/simgeler.ts';
import type { TerminalUyarisi } from './Parcalar.tsx';

// 4240 D5: İş ayrıntısı Bildirimler sekmesi (bugünkü Bilgiler penceresinin yerine). Bildirimler uydurmadır (ORN-).
afterEach(cleanup);

const BILDIRIMLER: TerminalUyarisi[] = [
  { anahtar: 'beklet', simge: 'clock', metin: 'Emir beklemede · ORN neden', ton: 'durakli' },
  { anahtar: 'hz', simge: 'x', metin: 'Başlatılamaz · eksik: ORN', ton: 'durdu', ac: () => undefined },
  { anahtar: 'not', simge: 'alert', metin: 'ORN iş notu', ton: 'ayar' },
  { anahtar: 'smartes', simge: 'laptop', metin: 'ORN bilgi', ton: 'sirada' },
];

function ciz(satirlar: readonly TerminalUyarisi[], ek: { ek?: React.ReactNode; ekSayisi?: number } = {}) {
  const olan: string[] = [];
  const s = satirlar.map((u) => (u.ac ? { ...u, ac: () => olan.push(`ac:${u.anahtar}`) } : u));
  render(<BildirimSekmesi bilgi={{ satirlar: s, ek: ek.ek ?? null, ekSayisi: ek.ekSayisi ?? 0 }} kapat={() => olan.push('kapat')} />);
  return olan;
}
const satir = (metin: string) => screen.getAllByRole('listitem').find((r) => r.textContent?.includes(metin))!;

describe('İş ayrıntısı · Bildirimler (4240 D5)', () => {
  it('her bildirim tek satır; tür simgesi ve adı tondan (Engel, Bekleme, Uyarı, Bilgi)', () => {
    ciz(BILDIRIMLER);
    expect(within(screen.getByRole('list', { name: 'İşin bildirimleri' })).getAllByRole('listitem')).toHaveLength(BILDIRIMLER.length);
    expect(within(satir('ORN neden')).getByRole('img', { name: 'Bekleme' })).toBeTruthy();
    expect(within(satir('eksik: ORN')).getByRole('img', { name: 'Engel' })).toBeTruthy();
    expect(within(satir('ORN iş notu')).getByRole('img', { name: 'Uyarı' })).toBeTruthy();
    expect(within(satir('ORN bilgi')).getByRole('img', { name: 'Bilgi' })).toBeTruthy();
    expect(satir('eksik: ORN').dataset['ton']).toBe('hata');
    expect(satir('ORN neden').dataset['ton']).toBe('uyari');
    expect(satir('ORN iş notu').dataset['ton']).toBe('uyari');
    expect(satir('ORN bilgi').dataset['ton']).toBeUndefined();
    // Simge de türden gelir: saat simgeli bildirim "Bekleme" değilse saatle çizilmez (Arayüz ön bakışı 4240-D5 madde 3).
    const simge = (metin: string) => satir(metin).querySelector('[role="img"] path')?.getAttribute('d');
    expect(simge('ORN neden')).toBe(SIMGELER.pause);
    expect(simge('eksik: ORN')).toBe(SIMGELER.x);
    expect(simge('ORN iş notu')).toBe(SIMGELER.alert);
    expect(simge('ORN bilgi')).toBe(SIMGELER.bell);
  });

  it('kendi yeri olan bildirimde "Aç" pencereyi kapatıp onu açar; olmayanda eylem yok', () => {
    const olan = ciz(BILDIRIMLER);
    expect(within(satir('ORN iş notu')).queryByRole('button')).toBeNull();
    fireEvent.click(within(satir('eksik: ORN')).getByRole('button', { name: 'Başlatılamaz · eksik: ORN · aç' }));
    expect(olan).toEqual(['kapat', 'ac:hz']);
  });

  it('liste dışı parçalar altta; bildirim yoksa liste çizilmez, hiçbir şey yoksa "uyarı ya da not yok"', () => {
    ciz([], { ek: <p>ORN refakat kartı</p>, ekSayisi: 1 });
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByText('ORN refakat kartı')).toBeTruthy();
    expect(screen.queryByText('Bu iş için uyarı ya da not yok')).toBeNull();
    cleanup();
    ciz([]);
    expect(screen.getByText('Bu iş için uyarı ya da not yok')).toBeTruthy();
  });
});
