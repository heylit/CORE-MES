import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { AramaliSecim } from './AramaliSecim.tsx';

afterEach(() => { cleanup(); });

const SECENEKLER = [
  { deger: '1', baslik: 'ORN-EKIP Deneme', alt: 'IS-1 Deneme torna' },
  { deger: '2', baslik: 'ORN-FRZ Freze', alt: 'IS-2 Deneme freze' },
];
const kur = (deger = '1') => {
  const sec = vi.fn();
  render(<div className="tc-tablo"><AramaliSecim etiket="Deneme" secenekler={SECENEKLER} deger={deger} bos="Yok" sec={sec} /></div>);
  fireEvent.click(screen.getByRole('button', { name: 'Deneme' }));
  return { sec, ara: screen.getByRole('combobox', { name: 'Deneme ara' }), liste: () => within(screen.getByRole('listbox', { name: 'Deneme' })) };
};

describe('AramaliSecim', () => {
  it('liste body altında açılır; yazınca başlık ve alt satırda harf büyüklüğü ve ı/i gözetmeden süzer', () => {
    const { ara, liste } = kur();
    expect(screen.getByRole('listbox').closest('.tc-tablo')).toBeNull();
    expect(liste().getAllByRole('option')).toHaveLength(3);
    fireEvent.change(ara, { target: { value: 'ekip' } });
    expect(liste().getAllByRole('option').map((o) => o.textContent)).toEqual(['ORN-EKIP DenemeIS-1 Deneme torna']);
    fireEvent.change(ara, { target: { value: 'IS-2' } });
    expect(liste().getAllByRole('option').map((o) => o.textContent)).toEqual(['ORN-FRZ FrezeIS-2 Deneme freze']);
  });

  it('ok ve Enter seçer; seçili satırda Enter ya da aynı satır seçimi sec çağırmaz', () => {
    const { sec, ara } = kur();
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(sec).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Deneme' }));
    const ara2 = screen.getByRole('combobox', { name: 'Deneme ara' });
    fireEvent.keyDown(ara2, { key: 'ArrowDown' });
    fireEvent.keyDown(ara2, { key: 'Enter' });
    expect(sec).toHaveBeenCalledWith('2');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Deneme' }));
  });

  it('ok tuşuyla gezilen satır görünür alana kaydırılır', () => {
    const kaydir = vi.fn();
    Element.prototype.scrollIntoView = kaydir;
    const { ara } = kur();
    kaydir.mockClear();
    fireEvent.keyDown(ara, { key: 'ArrowDown' });
    expect(kaydir).toHaveBeenCalledWith({ block: 'nearest' });
    expect(kaydir.mock.contexts.at(-1)).toBe(screen.getByRole('option', { name: /ORN-FRZ/ }));
  });

  it('boş seçenek yalnız aranmazken görünür; dışarı basmak ve Escape kapatır', () => {
    const { sec, ara, liste } = kur('');
    expect(screen.getByRole('button', { name: 'Deneme' }).textContent).toBe('Yok');
    expect(liste().getAllByRole('option')[0]?.textContent).toBe('Yok');
    fireEvent.change(ara, { target: { value: 'orn' } });
    expect(liste().queryByRole('option', { name: 'Yok' })).toBeNull();
    fireEvent.keyDown(ara, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Deneme' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deneme' }));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(sec).not.toHaveBeenCalled();
  });

  it('uyar verilirse eşleşmeye o karar verir: görünmeyen sözcük bulunur, görünen metin tek başına yetmez (4674)', () => {
    render(<AramaliSecim etiket="Deneme" secenekler={SECENEKLER} deger="" sec={vi.fn()} uyar={(deger, aranan) => deger === '2' && aranan === 'gizli'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Deneme' }));
    const ara = screen.getByRole('combobox', { name: 'Deneme ara' });
    expect(screen.getAllByRole('option')).toHaveLength(2);
    fireEvent.change(ara, { target: { value: 'gizli' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['ORN-FRZ FrezeIS-2 Deneme freze']);
    fireEvent.change(ara, { target: { value: 'ORN-EKIP' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('araDegisti arama metnini her değişimde, kapanınca boş verir; ek listenin altında çizilir (4508 D4)', () => {
    const ara = vi.fn();
    render(<AramaliSecim etiket="Deneme" secenekler={SECENEKLER} deger="" sec={vi.fn()} araDegisti={ara} ek={<p role="status">ORN durum</p>} />);
    fireEvent.click(screen.getByRole('button', { name: 'Deneme' }));
    expect(screen.getByRole('status').textContent).toBe('ORN durum');
    fireEvent.change(screen.getByRole('combobox', { name: 'Deneme ara' }), { target: { value: 'frz' } });
    expect(ara).toHaveBeenLastCalledWith('frz');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Deneme ara' }), { key: 'Escape' });
    expect(ara).toHaveBeenLastCalledWith('');
    expect(screen.queryByRole('status')).toBeNull();
  });

  // 5307: işaret sıra numarasıyla tutulurken sonradan gelen satır Enter'a başka kaydı yazdırıyordu.
  describe('liste açıkken seçenekler değişince', () => {
    const [EKIP, FRZ] = SECENEKLER as [typeof SECENEKLER[number], typeof SECENEKLER[number]];
    const GELEN = { deger: '9', baslik: 'ORN-SON Son şoför' };
    const kurDegisen = (ilk: typeof SECENEKLER, deger: string) => {
      const sec = vi.fn();
      const ciz = (secenekler: readonly { deger: string; baslik: string }[]) => <AramaliSecim etiket="Deneme" secenekler={secenekler} deger={deger} sec={sec} />;
      const { rerender } = render(ciz(ilk));
      fireEvent.click(screen.getByRole('button', { name: 'Deneme' }));
      return { sec, gelsin: (y: readonly { deger: string; baslik: string }[]) => { rerender(ciz(y)); }, ara: () => screen.getByRole('combobox', { name: 'Deneme ara' }) };
    };
    const isaretli = () => screen.getAllByRole('option').filter((o) => o.dataset.etkin === 'true').map((o) => o.textContent);

    it('seçili kayıt işaretli kalır; Enter üste gelen kaydı yazmaz', () => {
      const { sec, gelsin, ara } = kurDegisen([EKIP], '1');
      gelsin([GELEN, EKIP, FRZ]);
      expect(isaretli()).toEqual(['ORN-EKIP DenemeIS-1 Deneme torna']);
      expect(ara().getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: /ORN-EKIP/ }).id);
      fireEvent.keyDown(ara(), { key: 'Enter' });
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(sec).not.toHaveBeenCalled();
    });

    it('okla gelinen kayıt yazılır, yerine kayan değil', () => {
      const { sec, gelsin, ara } = kurDegisen([EKIP, FRZ], '');
      fireEvent.keyDown(ara(), { key: 'ArrowDown' });
      gelsin([GELEN, EKIP, FRZ]);
      fireEvent.keyDown(ara(), { key: 'Enter' });
      expect(sec.mock.calls).toEqual([['2']]);
    });

    it('işaretli kayıt listeden düşerse Enter bir şey yazmaz; ok baştan başlar', () => {
      const { sec, gelsin, ara } = kurDegisen([EKIP, FRZ], '');
      fireEvent.keyDown(ara(), { key: 'ArrowDown' });
      gelsin([GELEN, EKIP]);
      expect(isaretli()).toEqual([]);
      fireEvent.keyDown(ara(), { key: 'Enter' });
      expect(sec).not.toHaveBeenCalled();
      expect(screen.getByRole('listbox')).toBeTruthy();
      fireEvent.keyDown(ara(), { key: 'ArrowDown' });
      fireEvent.keyDown(ara(), { key: 'Enter' });
      expect(sec.mock.calls).toEqual([['9']]);
    });

    it('boş açılan listeye sonradan gelenlerde seçili kayıt, yoksa ilk satır işaretlenir', () => {
      const { gelsin } = kurDegisen([], '2');
      gelsin([GELEN, EKIP, FRZ]);
      expect(isaretli()).toEqual(['ORN-FRZ FrezeIS-2 Deneme freze']);
      cleanup();
      const ikinci = kurDegisen([], '');
      ikinci.gelsin([GELEN, EKIP]);
      expect(isaretli()).toEqual(['ORN-SON Son şoför']);
    });
  });

  it('5307: yazınca eşleşenlerin ilki işaretlenir, seçili kayıt değil; işaret farenin altına kayan satıra geçmez, kımıldayınca geçer', () => {
    const { sec, ara, liste } = kur('2');
    fireEvent.change(ara, { target: { value: 'orn' } });
    const [ilk, ikinci] = liste().getAllByRole('option') as [HTMLElement, HTMLElement];
    expect([ilk.dataset.etkin, ikinci.dataset.etkin]).toEqual(['true', 'false']);
    fireEvent.mouseEnter(ikinci);
    expect(ilk.dataset.etkin).toBe('true');
    fireEvent.mouseMove(ikinci);
    expect([ilk.dataset.etkin, ikinci.dataset.etkin]).toEqual(['false', 'true']);
    fireEvent.mouseMove(ilk);
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(sec.mock.calls).toEqual([['1']]);
  });

  it('geniş kip yalnız istenince açılır; satırın iki parçası da yazılır', () => {
    kur();
    const katman = () => document.querySelector('.tc-ksecici-acilir')!;
    expect(katman().getAttribute('data-genis')).toBeNull();
    cleanup();
    render(<AramaliSecim genis etiket="Deneme" secenekler={SECENEKLER} deger="" sec={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Deneme' }));
    expect(katman().getAttribute('data-genis')).toBe('true');
    expect(screen.getAllByRole('option')[1]!.textContent).toBe('ORN-FRZ FrezeIS-2 Deneme freze');
  });
});
