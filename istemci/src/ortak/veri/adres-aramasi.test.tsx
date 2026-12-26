import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { useAdresAramasi, useAramaliSuzgec } from './adres-aramasi.ts';

let git: NavigateFunction;
let adres: string;
let durum: unknown;
function Izle() {
  git = useNavigate();
  const y = useLocation();
  adres = y.pathname + y.search + y.hash;
  durum = y.state;
  return null;
}
// Aynı tıklamada hem aramayı hem adresi değiştiren düğmeler.
const TIKLAMALAR: Record<string, (araYaz: (m: string) => void) => void> = {
  'boşalt, sekme': (araYaz) => { araYaz(''); void git('/liste?sekme=b', { state: 'b' }); },
  'sekme, boşalt': (araYaz) => { void git('/liste?sekme=b', { state: 'b' }); araYaz(''); },
  'yaz, kayıt aç': (araYaz) => { araYaz('Torna'); void git('/liste?kayit=5'); },
  'yaz, başka sayfa': (araYaz) => { araYaz('Torna'); void git('/oteki'); },
};
function Liste({ iki = false }: { iki?: boolean }) {
  const [ara, araYaz] = useAdresAramasi();
  const [agac, agacYaz] = useAdresAramasi('agac');
  return (
    <>
      <input aria-label="Ara" value={ara} onChange={(o) => { araYaz(o.target.value); }} />
      {iki && <input aria-label="Ağaç" value={agac} onChange={(o) => { agacYaz(o.target.value); }} />}
      {Object.entries(TIKLAMALAR).map(([ad, tikla]) => <button key={ad} type="button" onClick={() => { tikla(araYaz); }}>{ad}</button>)}
    </>
  );
}
const ac = (ilk: string, iki = false) => render(
  <MemoryRouter initialEntries={[ilk]}><Izle /><Routes><Route path="/liste" element={<Liste iki={iki} />} /><Route path="*" element={<p>öteki</p>} /></Routes></MemoryRouter>,
);
const kutu = (ad = 'Ara') => screen.getByLabelText(ad) as HTMLInputElement;
const yaz = (deger: string, ad?: string) => { fireEvent.change(kutu(ad), { target: { value: deger } }); };
const gez = (yol: string) => { act(() => { void git(yol); }); };
const geri = () => { act(() => { void git(-1); }); };

afterEach(cleanup);

describe('useAdresAramasi (kart 5237)', () => {
  it('başka sayfaya gidip Geri dönünce arama durur; yazarken geçmiş dolmaz', () => {
    ac('/once');
    gez('/liste');
    yaz('OR');
    yaz('ORN');
    expect(adres).toBe('/liste?ara=ORN');
    gez('/baska');
    geri();
    expect(kutu().value).toBe('ORN');
    geri();
    expect(adres).toBe('/once');
  });

  it('adresle açılan arama gelir; silinince adresten çıkar; öteki değerlere ve konuma dokunmaz', () => {
    ac('/liste?sekme=pasif&ara=ORN#alt');
    expect(kutu().value).toBe('ORN');
    yaz('');
    expect(adres).toBe('/liste?sekme=pasif#alt');
  });

  it('ekran adresi kendisi değiştirince (kayıt açma) arama düşmez, sayfa durumu korunur', () => {
    ac('/liste');
    yaz('ORN');
    act(() => { void git('/liste?kayit=5', { state: { nereden: 'liste' } }); });
    expect(kutu().value).toBe('ORN');
    expect(adres).toBe('/liste?kayit=5&ara=ORN');
    expect(durum).toEqual({ nereden: 'liste' });
  });

  it('aynı sayfaya başka aramayla gelen bağlantı aramayı değiştirir', () => {
    ac('/liste');
    yaz('ORN');
    gez('/liste?ara=TORNA');
    expect(kutu().value).toBe('TORNA');
  });

  it.each([
    ['boşalt, sekme', '/liste?sekme=b', 'b'],
    ['sekme, boşalt', '/liste?sekme=b', 'b'],
    ['yaz, kayıt aç', '/liste?kayit=5&ara=Torna', null],
    ['yaz, başka sayfa', '/oteki', null],
  ])('aynı tıklama aramayı da adresi de değiştirince ikisi de olur: %s', (ad, beklenen, beklenenDurum) => {
    ac('/liste?ara=ORN');
    fireEvent.click(screen.getByRole('button', { name: ad }));
    expect(adres).toBe(beklenen);
    expect(durum).toBe(beklenenDurum);
    if (beklenen.startsWith('/liste')) expect(kutu().value).toBe(new URLSearchParams(beklenen.split('?')[1]).get('ara') ?? '');
  });

  // Tarayıcıdaki gibi: adresin çizimi daha gelmeden ikinci tuş basılır (`act` adresi hemen çizdirir, yarışı gizler).
  it('adres daha çizilmeden silinen yazı geri gelmez', async () => {
    ac('/liste');
    const ortam = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const onceki = ortam.IS_REACT_ACT_ENVIRONMENT;
    ortam.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      const deger = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
      for (const metin of ['O', '']) {
        deger.set!.call(kutu(), metin);
        kutu().dispatchEvent(new Event('input', { bubbles: true }));
        await Promise.resolve();
      }
      await new Promise((bitti) => { setTimeout(bitti, 50); });
    } finally { ortam.IS_REACT_ACT_ENVIRONMENT = onceki; }
    expect([kutu().value, adres]).toEqual(['', '/liste']);
  });

  it('bir harf yazıp silmek adresle yarışmaz', () => {
    ac('/liste');
    for (const m of ['a', 'ab', 'a', 'ab', '']) yaz(m);
    expect([kutu().value, adres]).toEqual(['', '/liste']);
  });

  it('aynı sayfadaki iki arama birbirini ezmez', () => {
    ac('/liste?ara=x&agac=y', true);
    act(() => { yaz('ORN'); yaz('CNC', 'Ağaç'); });
    expect([kutu().value, kutu('Ağaç').value]).toEqual(['ORN', 'CNC']);
    expect(new URLSearchParams(adres.split('?')[1]).toString()).toBe('ara=ORN&agac=CNC');
  });

  it('sayfa değişince ekranda kalan liste başka sayfanın adresine yazmaz, oradaki aramayı da almaz', () => {
    render(<MemoryRouter initialEntries={['/liste']}><Izle /><Liste /></MemoryRouter>);
    yaz('ORN');
    gez('/baska');
    expect([kutu().value, adres]).toEqual(['ORN', '/baska']);
    gez('/baska?ara=Torna');
    expect([kutu().value, adres]).toEqual(['ORN', '/baska?ara=Torna']);
    gez('/liste');
    expect([kutu().value, adres]).toEqual(['ORN', '/liste?ara=ORN']);
  });

  it('süzgeç nesnesinde yalnız arama adreste durur, öteki süzgeçler ekranda kalır', () => {
    function Suzgecli() {
      const [s, sYaz] = useAramaliSuzgec({ ara: '', tur: '' });
      return (
        <>
          <input aria-label="Ara" value={s.ara} onChange={(o) => { sYaz({ ...s, ara: o.target.value }); }} />
          <input aria-label="Tür" value={s.tur} onChange={(o) => { sYaz({ ...s, tur: o.target.value }); }} />
        </>
      );
    }
    render(<MemoryRouter initialEntries={['/liste?ara=x']}><Izle /><Suzgecli /></MemoryRouter>);
    yaz('izin', 'Tür');
    yaz('ORN');
    expect([kutu().value, kutu('Tür').value, adres]).toEqual(['ORN', 'izin', '/liste?ara=ORN']);
  });
});
