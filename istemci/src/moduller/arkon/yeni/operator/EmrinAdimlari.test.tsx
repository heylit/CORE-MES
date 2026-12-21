import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EmrinAdimlari, rotaAkisiAdimlari } from './EmrinAdimlari.tsx';

// 2893-3 b: operatör emrin adımlarını statüyle okur; kendi adımı işaretli. 3338-2 a: elle işareti ve tedarik notu satırda yok. Veriler uydurmadır.
const V: AdimDurumuTerminalCevabi = {
  emirId: 5,
  adimlar: [
    { isEmriId: 51, opNo: 10, ad: 'Testere kesim', statu: 'bitti', elle: false, yuzde: 100, nedenler: [], tedarik: [] },
    { isEmriId: 52, opNo: 20, ad: 'CNC torna', statu: 'uretimde', elle: false, yuzde: 45, nedenler: [], tedarik: [] },
    { isEmriId: 53, opNo: 30, ad: 'Kaplama', statu: 'siparis', elle: true, yuzde: 0, nedenler: ['Önceki adım bitmedi'], tedarik: [
      { asama: 'talep', fason: true, talepNo: 'ST-2099-004', siparisNo: null, termin: null },
      { asama: 'siparis', fason: false, talepNo: 'ST-2099-002', siparisNo: 'SP-2099-001', termin: '2099-03-01' },
      { asama: 'siparis', fason: false, talepNo: 'ST-2099-005', siparisNo: 'SP-2099-002', termin: '2020-01-02' },
    ] },
  ],
};
afterEach(cleanup);

describe('Üretim Terminali emrin adımları (2893-3 b)', () => {
  it('ilk adım üstte; kendi adımı işaretli; satır yalnız OP, ad, statü ve (bitmemişse) yüzde (elle ve tedarik yok); yazma düğmesi yok', () => {
    render(<EmrinAdimlari v={V} isEmriId={52} />);
    const l = within(screen.getByRole('region', { name: 'Emrin adımları' })).getAllByRole('listitem');
    expect(l.map((x) => x.textContent)).toEqual(['OP 10Testere kesimBitti', 'OP 20CNC torna · bu adımÜretimde%45', 'OP 30KaplamaSipariş bekliyor%0']);
    expect(l[1]?.getAttribute('aria-current')).toBe('step');
    expect(screen.queryByRole('button')).toBeNull();
  });

  // 3126: başlıkta kaç adımın bittiği, her satırda adımın yüzdesi; okunamazsa tek satır.
  it('ilerleme başlıkta ve satırda; okunamazsa bunu yazar', () => {
    render(<EmrinAdimlari v={V} isEmriId={52} />);
    expect(screen.getByRole('heading', { name: /1\/3 adım tamamlandı/ })).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'OP 20 ilerleme' }).getAttribute('value')).toBe('45');
    cleanup();
    render(<EmrinAdimlari v={null} hata isEmriId={52} />);
    expect(screen.getByRole('status').textContent).toBe('Rota adımları okunamadı');
  });

  it('4646: liste okununca ekrandaki adım görünür alana kaydırılır; aynı adımda yenileme yeniden kaydırmaz', () => {
    const kaydir = vi.fn();
    Element.prototype.scrollIntoView = kaydir;
    try {
      const r = render(<EmrinAdimlari v={null} isEmriId={52} />);
      expect(kaydir).not.toHaveBeenCalled();
      r.rerender(<EmrinAdimlari v={V} isEmriId={52} />);
      expect(kaydir).toHaveBeenCalledTimes(1);
      expect(kaydir.mock.contexts[0]).toBe(document.getElementById('tc-ay1-emrin-adimi-52'));
      r.rerender(<EmrinAdimlari v={{ ...V }} isEmriId={52} />);
      expect(kaydir).toHaveBeenCalledTimes(1);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });
  it('veri yoksa bölüm çizilmez', () => {
    render(<EmrinAdimlari v={null} isEmriId={52} />);
    expect(screen.queryByRole('region', { name: 'Emrin adımları' })).toBeNull();
  });

  // 3136 a: terminalin üstündeki rota akışı emrin adımlarını sırasıyla alır; yalnız bu iş emrinin adımı "bu".
  it('rota akışı adımları sırasıyla, yalnız bu adım işaretli', () => {
    const r = rotaAkisiAdimlari(V, 52);
    expect(r.map((a) => [a.anahtar, a.opNo, a.statu, a.yuzde, a.bu])).toEqual([['51-10', 10, 'bitti', 100, false], ['52-20', 20, 'uretimde', 45, true], ['53-30', 30, 'siparis', 0, false]]);
    expect(rotaAkisiAdimlari(V, null).some((a) => a.bu)).toBe(false);
  });

  it('4366: önceki adımın beklemesi sürüyorsa satırda bekleme bitişi; alan yoksa yazı yok', () => {
    render(<EmrinAdimlari v={{ ...V, adimlar: V.adimlar.map((a) => (a.opNo === 30 ? { ...a, beklemeBitisi: '2026-12-09T13:30:00.000Z' } : a)) }} isEmriId={52} />);
    expect(screen.getByText(/Bekleme bitişi 09\.12 16:30/)).toBeTruthy();
    expect(screen.getAllByText(/Bekleme bitişi/)).toHaveLength(1);
    cleanup();
    render(<EmrinAdimlari v={V} isEmriId={52} />);
    expect(screen.queryByText(/Bekleme bitişi/)).toBeNull();
  });
});
