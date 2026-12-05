import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { cleanup, fireEvent, render as ciz, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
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
  apqp: { seviye: 3, durdu: false, pswDurumu: null, gecilenFaz: 1, acanAd: null, acilis: '2026-11-09T08:00:00Z', sopTarihi: null, ppapSunumTarihi: null, ekip: [], surum: 1 },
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
// Görev adı görevin sayfasına bağlantıdır (4131): çizelge yönlendiricinin içinde çizilir.
const render = (el: ReactElement) => ciz(<MemoryRouter>{el}</MemoryRouter>);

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

  it('4131: plan çizgisi gerçekleşenden ayrı, geciken görevde plandan bugüne taşma; görev adı görev sayfasına gider', () => {
    const { container } = render(<ApqpGantt apqp={APQP} bugun="2026-11-30" yonetim={yonetim([
      gorev(3, 'Özel karakteristikler', 'Faz 2 · Resim', '2026-11-01', '2026-11-19', { gercekBaslangic: '2026-11-03', ilerleme: 60 }),
      gorev(4, 'Ön kontrol planı', 'Faz 3 · Proses', '2026-12-06', '2026-12-26', { oncekiGorevId: 3 }),
      gorev(5, 'MSA', 'Faz 4 · Doğrulama', '2026-12-10', '2026-12-20'),
    ])} />);
    const tablo = screen.getByRole('table', { name: 'APQP zaman çizelgesi' });
    expect(within(tablo).getByRole('link', { name: 'Özel karakteristikler' }).getAttribute('href')).toBe('/proje-gorevlerim/3');
    expect(container.querySelectorAll('.tc-apqp-g-plan')).toHaveLength(3);
    expect(container.querySelectorAll('.tc-apqp-g-tasma')).toHaveLength(1);
    // Kritik zincir: en çok geciken görev ve ardılı; ilgisiz görev girmez.
    expect(within(tablo).getByRole('img', { name: /Özel karakteristikler: .*kritik zincir/ })).toBeTruthy();
    expect(within(tablo).getByRole('img', { name: /Ön kontrol planı: .*Başlamadı, kritik zincir/ })).toBeTruthy();
    expect(within(tablo).getByRole('img', { name: /MSA: .*Başlamadı$/ })).toBeTruthy();
  });

  it('4131: Geciken ve Kritik süzgeci satırları daraltır; ölçek şeridi Gün, Hafta, Ay ile gelir', () => {
    render(<ApqpGantt apqp={APQP} bugun="2026-11-30" yonetim={yonetim([
      gorev(3, 'Özel karakteristikler', 'Faz 2 · Resim', '2026-11-01', '2026-11-19', { gercekBaslangic: '2026-11-03', ilerleme: 60 }),
      gorev(4, 'Ön kontrol planı', 'Faz 3 · Proses', '2026-12-06', '2026-12-26', { oncekiGorevId: 3 }),
      gorev(5, 'MSA', 'Faz 4 · Doğrulama', '2026-12-10', '2026-12-20'),
    ])} />);
    const olcek = screen.getByRole('group', { name: 'Ölçek' });
    expect(within(olcek).getAllByRole('button').map((b) => b.textContent)).toEqual(['Bugün', 'Gün', 'Hafta', 'Ay', '']);
    const tablo = () => screen.getByRole('table', { name: 'APQP zaman çizelgesi' });
    fireEvent.click(screen.getByRole('button', { name: 'Geciken (1)' }));
    expect(within(tablo()).queryByText('MSA')).toBeNull();
    expect(within(tablo()).queryByText('Ön kontrol planı')).toBeNull();
    expect(within(tablo()).getByText('Özel karakteristikler')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kritik (2)' }));
    expect(within(tablo()).getByText('Ön kontrol planı')).toBeTruthy();
    expect(within(tablo()).queryByText('MSA')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));
    expect(within(tablo()).getByText('MSA')).toBeTruthy();
  });

  it('4131: gecikme yoksa Kritik süzgeci kapalı', () => {
    render(<ApqpGantt apqp={APQP} bugun="2026-11-30" yonetim={yonetim([gorev(5, 'MSA', 'Faz 4 · Doğrulama', '2026-12-10', '2026-12-20')])} />);
    expect((screen.getByRole('button', { name: 'Kritik (0)' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('4205 D4: künyede SOP ve PPAP sunumu varsa sayılarda, eksende ve açıklamada görünür; eksen görevlerin ötesindeki SOP gününü kapsar', () => {
    const apqp: ApqpCevabi = { ...APQP, apqp: APQP.apqp === null ? null : { ...APQP.apqp, sopTarihi: '2027-03-30', ppapSunumTarihi: '2027-03-16' } };
    render(<ApqpGantt apqp={apqp} bugun="2026-11-30" yonetim={yonetim([
      gorev(1, 'Müşteri istekleri', 'Faz 1 · Planlama', '2026-11-09', '2026-11-10'),
    ])} />);
    expect(screen.getByText('SOP').parentElement?.textContent).toBe('SOP30.03.2027');
    expect(screen.getByText('PPAP sunumu').parentElement?.textContent).toBe('PPAP sunumu16.03.2027');
    const tablo = screen.getByRole('table', { name: 'APQP zaman çizelgesi' });
    expect(within(tablo).getByText('SOP 30.03')).toBeTruthy();
    expect(within(tablo).getByText('PPAP 16.03')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Açıklama' })).getByText('SOP ve PPAP sunumu')).toBeTruthy();
    // Eksen mart ayını kapsar (görev kasımda bitse de).
    expect(within(tablo).getByText('Mart 2027')).toBeTruthy();
    // Arayüz D4-2: bir gün arayla SOP ve PPAP tek etikette; bugüne yakın etiket bugün etiketine eklenir (üst üste binmez).
    cleanup();
    const yakin: ApqpCevabi = { ...APQP, apqp: APQP.apqp === null ? null : { ...APQP.apqp, sopTarihi: '2027-03-17', ppapSunumTarihi: '2027-03-16' } };
    render(<ApqpGantt apqp={yakin} bugun="2026-11-30" yonetim={yonetim([gorev(1, 'Müşteri istekleri', 'Faz 1 · Planlama', '2026-11-09', '2026-11-10')])} />);
    const t2 = screen.getByRole('table', { name: 'APQP zaman çizelgesi' });
    expect(t2.querySelectorAll('.tc-apqp-g-sop-et')).toHaveLength(1);
    expect(within(t2).getByText('PPAP 16.03 · SOP 17.03')).toBeTruthy();
    cleanup();
    const bugune: ApqpCevabi = { ...APQP, apqp: APQP.apqp === null ? null : { ...APQP.apqp, sopTarihi: '2026-12-01', ppapSunumTarihi: null } };
    render(<ApqpGantt apqp={bugune} bugun="2026-11-30" yonetim={yonetim([gorev(1, 'Müşteri istekleri', 'Faz 1 · Planlama', '2026-11-09', '2026-11-10')])} />);
    const t3 = screen.getByRole('table', { name: 'APQP zaman çizelgesi' });
    expect(t3.querySelectorAll('.tc-apqp-g-sop-et')).toHaveLength(0);
    expect(within(t3).getByText('Bugün 30.11 · SOP 01.12')).toBeTruthy();
    cleanup();
    render(<ApqpGantt apqp={APQP} bugun="2026-11-30" yonetim={yonetim([gorev(1, 'Müşteri istekleri', 'Faz 1 · Planlama', '2026-11-09', '2026-11-10')])} />);
    expect(screen.getByText('Plan bitiş')).toBeTruthy();
    expect(screen.queryByText('PPAP sunumu')).toBeNull();
    expect(screen.queryByText('SOP ve PPAP sunumu')).toBeNull();
  });

  it('Arayüz 4205 tur 2: eksenin başındaki bugün etiketi içeri kayar, soldan kesilmez', () => {
    render(<ApqpGantt apqp={{ ...APQP, kapilar: [] }} bugun="2026-11-27" yonetim={yonetim([gorev(1, 'Müşteri istekleri', 'Faz 1 · Planlama', '2026-11-30', '2026-12-10')])} />);
    const et = screen.getByRole('table', { name: 'APQP zaman çizelgesi' }).querySelector<HTMLElement>('.tc-apqp-g-bugun-et');
    // Etiketin ortası en az yarı eni kadar içeride: --sol (ortanın yarım gün gerisi) sıfırdan büyük.
    // Hafta ölçeğinde gün 9 px; bugün etiketinin yarı eni 48 px: orta >= 48, --sol >= 43,5.
    expect(Number.parseFloat(et?.style.getPropertyValue('--sol') ?? '')).toBeGreaterThanOrEqual(43.5);
  });
});

