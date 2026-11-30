import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import type { ApqpCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { ApqpGantt } from './ApqpGantt.tsx';

type Gorev = ProjeYonetimiCevabi['gorevler'][number];
const gorev = (id: number, ad: string, asama: string, planBaslangic: string, planBitis: string, ek: Partial<Gorev> = {}): Gorev => ({
  id, ad, asama, planBaslangic, planBitis, gercekBaslangic: null, gercekBitis: null, ilerleme: 0, durum: 'yapilacak', aciklama: null,
  kilometreTasiId: null, sorumluKisiId: null, sorumluAd: 'ORN- Kalite', oncekiGorevId: null, yapanRolId: null, yapanRolAd: null,
  kontrolKisiId: null, kontrolKisiAd: null, kontrolRolId: null, kontrolRolAd: null, yedekKontrolKisiId: null, yedekKontrolKisiAd: null,
  yedekKontrolRolId: null, yedekKontrolRolAd: null, ...ek,
} as Gorev);
const APQP: ApqpCevabi = {
  apqp: { seviye: 3, durdu: false, pswDurumu: null, gecilenFaz: 1, acanAd: null, acilis: '2026-11-09T08:00:00Z', surum: 1 },
  kapilar: [{
    id: 1, faz: 1, karar: 'sartli', aciklama: null, kararVerenAd: null, kararAn: '2026-11-13T10:00:00Z',
    sartlar: [{ sira: 1, metin: 'ORN- şart', sorumluKisiId: 1, sorumluAd: null, sonGun: '2026-12-04', durum: 'acik', kapatanAd: null, kapanisAn: null, kapanisAciklama: null }],
    acikSartlaGecildi: false, yenidenAcanAd: null, yenidenAcmaGerekcesi: null, yenidenAcmaAn: null,
  }],
  ogeler: [], parcalar: [], teslimatlar: [], acikKapiTaslari: [],
};
const yonetim = (gorevler: Gorev[], gizliGorevVar = false): ProjeYonetimiCevabi => ({
  statu: null, statuGecmisi: [], kilometreTaslari: [], gorevler, ilerleme: null, statuler: [], serbestStatu: false, gizliGorevVar,
});

afterEach(cleanup);

describe('APQP Gantt (3976 a)', () => {
  it('faz başlıkları altında görevleri, kapı kararını ve gecikmeyi gösterir; faz kapanıp açılır', () => {
    render(<ApqpGantt apqp={APQP} bugun="2026-11-30" yonetim={yonetim([
      gorev(1, 'Müşteri istekleri', 'Faz 1 · Planlama', '2026-11-09', '2026-11-10', { durum: 'bitti', gercekBaslangic: '2026-11-09', gercekBitis: '2026-11-10' }),
      gorev(2, 'Kapı 1 · Planlama gözden geçirme', 'Faz 1 · Planlama', '2026-11-12', '2026-11-12'),
      gorev(3, 'GRR', 'Faz 3 · Proses', '2026-11-22', '2026-11-24', { gercekBaslangic: '2026-11-25', ilerleme: 60 }),
    ])} />);
    const tablo = screen.getByRole('table', { name: 'APQP zaman çizelgesi' });
    expect(within(tablo).getByRole('button', { name: /Faz 1 · Planlama/ }).getAttribute('aria-expanded')).toBe('true');
    expect(within(tablo).getAllByRole('img', { name: /Kapı 1.*Şartlı geç, 13\.11\.2026/ }).length).toBeGreaterThan(0);
    expect(within(tablo).getByRole('img', { name: /GRR: .*6 gün gecikti/ })).toBeTruthy();
    expect(screen.getByText('Geciken görev').parentElement?.textContent).toBe('Geciken görev1');
    fireEvent.click(within(tablo).getByRole('button', { name: /Faz 1 · Planlama/ }));
    expect(within(tablo).queryByText('Müşteri istekleri')).toBeNull();
    // Kapalı fazın başlığında şart günü noktası kalır (telefonda bitmiş faz kapalı açılır).
    expect(within(tablo).getAllByRole('img', { name: /Şart son günü 04\.12\.2026/ })).toHaveLength(1);
    expect(within(tablo).getByRole('button', { name: /Faz 1 · Planlama/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('görev ve kapı tarihi yoksa nedenini yazar; gizli görev varsa söyler (4025 B3)', () => {
    const kapisiz: ApqpCevabi = { ...APQP, kapilar: [] };
    render(<ApqpGantt apqp={kapisiz} bugun="2026-11-30" yonetim={yonetim([], true)} />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Bu projede görev yok. Kapı kararı ve şart tarihleri de yok.')).toBeTruthy();
    expect(screen.getByText(/Görme yetkiniz olmayan görevler/)).toBeTruthy();
    cleanup();
    render(<ApqpGantt apqp={kapisiz} bugun="2026-11-30" yonetim={yonetim([
      gorev(1, 'a', 'Mühendislik', '2026-11-01', '2026-11-02', { durum: 'iptal' }), gorev(2, 'b', 'Kalite', '2026-11-01', '2026-11-02', { durum: 'iptal' }),
    ])} />);
    expect(screen.getByText('Bu projenin 2 görevi iptal. Kapı kararı ve şart tarihleri de yok.')).toBeTruthy();
  });

  it('görevleri tümü iptal projede kapı ve şartlar çizilir; şart noktası durum renginde (4025 B1-B2)', () => {
    const apqp: ApqpCevabi = { ...APQP, kapilar: [
      ...APQP.kapilar,
      {
        id: 2, faz: 2, karar: 'sartli', aciklama: 'x', kararVerenAd: null, kararAn: '2026-11-15T10:00:00Z', acikSartlaGecildi: false,
        sartlar: [
          { sira: 1, metin: 'ORN- PSW', sorumluKisiId: 1, sorumluAd: null, sonGun: '2026-11-20', durum: 'acik', kapatanAd: null, kapanisAn: null, kapanisAciklama: null },
          { sira: 2, metin: 'ORN- rapor', sorumluKisiId: 1, sorumluAd: null, sonGun: '2026-11-22', durum: 'tamam', kapatanAd: 'ORN- K', kapanisAn: '2026-11-21T10:00:00Z', kapanisAciklama: null },
        ],
        yenidenAcanAd: null, yenidenAcmaGerekcesi: null, yenidenAcmaAn: null,
      },
    ] };
    render(<ApqpGantt apqp={apqp} bugun="2026-11-30" yonetim={yonetim([gorev(1, 'a', 'Mühendislik', '2026-11-01', '2026-11-02', { durum: 'iptal' })])} />);
    const tablo = screen.getByRole('table', { name: 'APQP zaman çizelgesi' });
    expect(within(tablo).getByRole('img', { name: /Şart son günü 04\.12\.2026, Açık/ }).getAttribute('data-durum')).toBe('acik');
    expect(within(tablo).getByRole('img', { name: /Şart son günü 20\.11\.2026, Gecikti/ }).getAttribute('data-durum')).toBe('gecikti');
    expect(within(tablo).getByRole('img', { name: /Şart son günü 22\.11\.2026, Tamam/ }).getAttribute('data-durum')).toBe('tamam');
    expect(within(tablo).getAllByRole('img', { name: /^Kapı 2: Şartlı geç, 15\.11\.2026/ })).toHaveLength(1);
  });

  it('telefonda bitmiş fazlar kapalı açılır, süren faz açık (Test2 N1)', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    try {
      render(<ApqpGantt apqp={APQP} bugun="2026-11-30" yonetim={yonetim([
        gorev(1, 'Müşteri istekleri', 'Faz 1 · Planlama', '2026-11-09', '2026-11-10', { durum: 'bitti', gercekBaslangic: '2026-11-09', gercekBitis: '2026-11-10' }),
        gorev(3, 'GRR', 'Faz 3 · Proses', '2026-11-22', '2026-11-24', { gercekBaslangic: '2026-11-25', ilerleme: 60 }),
        // Yarısı bitmiş faz kapanmaz: bütün görevleri bitmeli.
        gorev(4, 'PFMEA', 'Faz 3 · Proses', '2026-11-20', '2026-11-22', { durum: 'bitti', gercekBaslangic: '2026-11-20', gercekBitis: '2026-11-22' }),
      ])} />);
      const tablo = screen.getByRole('table', { name: 'APQP zaman çizelgesi' });
      expect(within(tablo).getByRole('button', { name: /Faz 1 · Planlama/ }).getAttribute('aria-expanded')).toBe('false');
      expect(within(tablo).queryByText('Müşteri istekleri')).toBeNull();
      expect(within(tablo).getByRole('button', { name: /Faz 3/ }).getAttribute('aria-expanded')).toBe('true');
      expect(within(tablo).getByText('GRR')).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
