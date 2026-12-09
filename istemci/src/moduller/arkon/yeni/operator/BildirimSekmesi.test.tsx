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
const satir = (metin: string) => screen.getAllByRole('row').find((r) => r.textContent?.includes(metin))!;

describe('İş ayrıntısı · Bildirimler (4240 D5)', () => {
  it('tablo tür, bildirim ve eylem sütunlarıyla; tür tondan (Engel, Bekleme, Uyarı, Bilgi)', () => {
    ciz(BILDIRIMLER);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Tür', 'Bildirim', 'Eylem']);
    expect(within(satir('ORN neden')).getByText('Bekleme')).toBeTruthy();
    expect(within(satir('eksik: ORN')).getByText('Engel')).toBeTruthy();
    expect(within(satir('ORN iş notu')).getByText('Uyarı')).toBeTruthy();
    expect(within(satir('ORN bilgi')).getByText('Bilgi')).toBeTruthy();
    expect(satir('eksik: ORN').querySelector('[data-ton="hata"]')).not.toBeNull();
    expect(satir('ORN neden').querySelector('[data-ton="uyari"]')).not.toBeNull();
    expect(satir('ORN iş notu').querySelector('[data-ton="uyari"]')).not.toBeNull();
    expect(satir('ORN bilgi').querySelector('[data-ton]')).toBeNull();
    // Simge de türden gelir: saat simgeli bildirim "Bekleme" değilse saatle çizilmez (Arayüz ön bakışı 4240-D5 madde 3).
    const simge = (metin: string) => satir(metin).querySelector('td[data-sutun="tur"] path')?.getAttribute('d');
    expect(simge('ORN neden')).toBe(SIMGELER.pause);
    expect(simge('eksik: ORN')).toBe(SIMGELER.x);
    expect(simge('ORN iş notu')).toBe(SIMGELER.alert);
    expect(simge('ORN bilgi')).toBe(SIMGELER.bell);
  });

  it('kendi yeri olan bildirimde "Aç" pencereyi kapatıp onu açar; olmayanda eylem yok', () => {
    const olan = ciz(BILDIRIMLER);
    expect(within(satir('ORN iş notu')).queryByRole('button')).toBeNull();
    expect(within(satir('ORN iş notu')).getByLabelText('Eylem yok')).toBeTruthy();
    fireEvent.click(within(satir('eksik: ORN')).getByRole('button', { name: 'Başlatılamaz · eksik: ORN · aç' }));
    expect(olan).toEqual(['kapat', 'ac:hz']);
  });

  it('tablo dışı parçalar altta; bildirim yoksa tablo çizilmez, hiçbir şey yoksa "uyarı ya da not yok"', () => {
    ciz([], { ek: <p>ORN refakat kartı</p>, ekSayisi: 1 });
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('ORN refakat kartı')).toBeTruthy();
    expect(screen.queryByText('Bu iş için uyarı ya da not yok')).toBeNull();
    cleanup();
    ciz([]);
    expect(screen.getByText('Bu iş için uyarı ya da not yok')).toBeTruthy();
  });
});
