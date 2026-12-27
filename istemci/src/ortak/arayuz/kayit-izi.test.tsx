import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { KayitIzi, KayitOnayi } from '#paylasilan/kayit-izi.ts';
import { kayitIziSutunu, onaylayanSutunu } from './kayit-izi.tsx';
import { Tablo, tabloCsvSatirlari, type Sutun } from './Tablo.tsx';
import { siraHucresi } from './yerel-siralama.ts';

interface Satir { id: number; iz: KayitIzi | null }
const ACILIS = '2026-12-01T09:00:00+03:00';
const SONRA = '2026-12-02T10:30:00+03:00';
const iz = (acan: string | null, duzenleyen?: string | null): KayitIzi => ({
  acan: { ad: acan, zaman: ACILIS }, duzenleyen: duzenleyen === undefined ? null : { ad: duzenleyen, zaman: SONRA },
});
const sutun = kayitIziSutunu<Satir>((s) => s.iz);
const SUTUNLAR: Sutun<Satir>[] = [{ anahtar: 'id', baslik: 'No', hucre: (s) => String(s.id) }, sutun];

const hucre = (satir: Satir): HTMLElement => {
  render(<Tablo etiket="Deneme" sutunlar={SUTUNLAR} satirlar={[satir]} satirAnahtari={(s) => s.id} />);
  return within(screen.getByRole('table')).getAllByRole('cell')[1]!;
};

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T12:00:00+03:00') }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Açan / düzenleyen sütunu (5047)', () => {
  it('açanı ve son düzenleyeni zamanıyla ayrı satırda yazar', () => {
    const h = hucre({ id: 1, iz: iz('ORN Açan', 'ORN Düzenleyen') });
    expect(screen.getByRole('columnheader', { name: /Açan \/ düzenleyen/ })).toBeTruthy();
    expect(h.textContent).toContain('Açan: ORN Açan01.12 09:00');
    expect(h.textContent).toContain('Düzenleyen: ORN Düzenleyen02.12 10:30');
    expect(within(h).getByTitle('Düzenleyen: ORN Düzenleyen, 02.12.2026 10:30')).toBeTruthy();
  });

  it('düzenlenmemiş kayıtta düzenleyen satırı yoktur', () => {
    const h = hucre({ id: 1, iz: iz('ORN Açan') });
    expect(h.textContent).toContain('ORN Açan');
    expect(h.textContent).not.toContain('Düzenleyen');
  });

  it('kişisi bilinmeyen kayıtta ad uydurulmaz, zamanı durur; izi hiç olmayan kayıtta yalnız çizgi', () => {
    expect(hucre({ id: 1, iz: iz(null) }).textContent).toBe('Açan: —01.12 09:00');
    cleanup();
    expect(hucre({ id: 2, iz: null }).textContent).toBe('—');
    cleanup();
    expect(hucre({ id: 3, iz: { acan: { ad: null, zaman: null }, duzenleyen: null } }).textContent).toBe('—');
  });

  it('başka yılın kaydında kısa zaman yerine yılıyla tarih yazar; yıl tesis saatine göredir', () => {
    // 31.12.2025 21:30 UTC, tesiste 01.01.2026 00:30: bu yılın kaydıdır.
    const h = hucre({ id: 1, iz: { acan: { ad: 'ORN Açan', zaman: '2025-12-24T21:13:00+03:00' }, duzenleyen: { ad: 'ORN Düzenleyen', zaman: '2025-12-31T21:30:00Z' } } });
    expect(h.textContent).toContain('ORN Açan24.12.2025');
    expect(h.textContent).not.toContain('21:13');
    expect(h.textContent).toContain('ORN Düzenleyen01.01 00:30');
    expect(within(h).getByTitle('Açan: ORN Açan, 24.12.2025 21:13')).toBeTruthy();
  });

  it('CSV iki kişiyi tam tarihle taşır; sıralama son dokunulan zamana göredir', () => {
    const satirlar: Satir[] = [{ id: 1, iz: iz('ORN Açan', 'ORN Düzenleyen') }, { id: 2, iz: iz('ORN Açan') }, { id: 3, iz: null }];
    expect(tabloCsvSatirlari([sutun], satirlar).satirlar).toEqual([
      ['Açan: ORN Açan, 01.12.2026 09:00; Düzenleyen: ORN Düzenleyen, 02.12.2026 10:30'], ['Açan: ORN Açan, 01.12.2026 09:00'], [''],
    ]);
    expect(satirlar.map((s) => siraHucresi(sutun, s))).toEqual([Date.parse(SONRA), Date.parse(ACILIS), null]);
  });
});

describe('Onaylayan sütunu (5047)', () => {
  interface Kayit { id: number; onaylar?: KayitOnayi[] | null }
  const onay = (ad: string, zaman: string | null, ek: Partial<KayitOnayi> = {}): KayitOnayi => ({ ad, zaman, vekaleten: null, ne: null, ...ek });
  const IKI = [onay('ORN Son', SONRA, { vekaleten: 'ORN Asıl', ne: 'Termin onayı' }), onay('ORN İlk', ACILIS)];
  const onaylayan = onaylayanSutunu<Kayit>((s) => s.onaylar);
  const KOLONLAR: Sutun<Kayit>[] = [{ anahtar: 'id', baslik: 'No', hucre: (s) => String(s.id) }, onaylayan];
  const satirTiklandi = vi.fn();
  const ciz = (kayit: Kayit): HTMLElement => {
    satirTiklandi.mockReset();
    render(<Tablo etiket="Deneme" sutunlar={KOLONLAR} satirlar={[kayit]} satirAnahtari={(s) => s.id} satirSec={satirTiklandi} />);
    return within(screen.getByRole('table')).getAllByRole('cell')[1]!;
  };
  const dugme = () => screen.getByRole('button', { name: /^Onaylayan: ORN Son/ });

  it('tek onayda ad ve zaman yazar, balon düğmesi yoktur; onayı olmayan kayıtta yalnız çizgi', () => {
    const h = ciz({ id: 1, onaylar: [onay('ORN Son', SONRA)] });
    expect(h.textContent).toBe('ORN Son02.12 10:30');
    expect(within(h).queryByRole('button')).toBeNull();
    expect(within(h).getByTitle('Onaylayan: ORN Son, 02.12.2026 10:30')).toBeTruthy();
    for (const onaylar of [[], null, undefined]) {
      cleanup();
      expect(ciz({ id: 2, ...(onaylar === undefined ? {} : { onaylar }) }).textContent).toBe('—');
    }
  });

  it('vekaleten verilen tek onayda da balon açılır: kimin adına verildiği dokununca görünür', () => {
    const h = ciz({ id: 1, onaylar: [onay('ORN Vekil', SONRA, { vekaleten: 'ORN Müdür' })] });
    expect(h.textContent).toBe('ORN Vekil02.12 10:30');
    fireEvent.click(within(h).getByRole('button', { name: 'Onaylayan: ORN Vekil (vekaleten ORN Müdür adına), 02.12.2026 10:30' }));
    expect(screen.getByRole('dialog', { name: 'Onaylayanlar' }).textContent).toContain('vekaleten ORN Müdür adına');
  });

  it('çok onayda hücre yalnız sonuncuyu yazar; fareyle üzerine gelince hepsi yeniden eskiye görünür, ayrılınca kapanır', () => {
    expect(ciz({ id: 1, onaylar: IKI }).textContent).toBe('ORN Son02.12 10:30');
    fireEvent.pointerEnter(dugme(), { pointerType: 'mouse' });
    const balon = screen.getByRole('tooltip', { name: 'Onaylayanlar' });
    expect(within(balon).getAllByRole('listitem').map((x) => x.textContent)).toEqual([
      'ORN Son (vekaleten ORN Asıl adına), 02.12.2026 10:30, Termin onayı', 'ORN İlk, 01.12.2026 09:00',
    ]);
    fireEvent.pointerLeave(dugme(), { pointerType: 'mouse' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('dokununca ya da basınca açık kalır, satırı açmaz; ikinci basış, Esc ve dışarı basış kapatır', () => {
    ciz({ id: 1, onaylar: IKI });
    fireEvent.pointerEnter(dugme(), { pointerType: 'touch' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    const ac = () => { fireEvent.click(dugme()); expect(screen.getByRole('dialog', { name: 'Onaylayanlar' })).toBeTruthy(); };
    ac();
    fireEvent.pointerLeave(dugme(), { pointerType: 'mouse' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(dugme());
    expect(screen.queryByRole('dialog')).toBeNull();
    ac();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    ac();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(satirTiklandi).not.toHaveBeenCalled();
  });

  it('CSV son onayı tam tarihle ve vekaletle yazar; süzgeç ve sıralama hücredeki ada göredir', () => {
    expect(tabloCsvSatirlari([onaylayan], [{ id: 1, onaylar: IKI }, { id: 2, onaylar: [] }]).satirlar).toEqual([
      ['ORN Son (vekaleten ORN Asıl adına), 02.12.2026 10:30, Termin onayı'], [''],
    ]);
    expect([onaylayan.suzgecMetni!({ id: 1, onaylar: IKI }), onaylayan.siraDegeri!({ id: 1, onaylar: IKI }), onaylayan.siraDegeri!({ id: 2 })]).toEqual(['ORN Son', 'ORN Son', null]);
  });
});
