import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { state } from './depo.ts';
import { defaults } from './durum.ts';
import { PR, PREP_DEF, PS, partiAdedi, partiElle, prAllSig, prIsDone, prSeq, prSig } from './hesap/hazirlik.ts';
import { prQty } from './kurulum/hazirlik-eylem.ts';
import { DegisinceGirdi } from './kurulum/parcalar.tsx';
import { EMIR, baglantiKur, type Baglanti } from './veri.ts';

const emir = (adet: number | null): void => {
  const metin = adet === null ? null : JSON.stringify({ id: 7, uretimEmriId: 3, emirNo: 'ORN-UE-1', opNo: 10, ad: 'Frezeleme', parcaNo: 'ORN-1', parcaAd: 'Örnek', adet, istasyon: 'ORN' });
  baglantiKur({ yazici: { deger: (k: string) => (k === EMIR ? metin : null) } } as unknown as Baglanti);
};
beforeEach(() => {
  for (const k of Object.keys(state)) delete (state as Record<string, unknown>)[k];
  Object.assign(state, defaults());
  state['prep'] = JSON.parse(JSON.stringify(PREP_DEF));
  emir(30);
});
afterEach(() => { cleanup(); baglantiKur(null); vi.restoreAllMocks(); });

describe('parti adedi', () => {
  it('elle yazılmadıysa işin adedidir; iş yoksa varsayılan kalır', () => {
    expect([partiAdedi(), partiElle()]).toEqual([30, false]);
    emir(null);
    expect(partiAdedi()).toBe(10);
  });

  it('ekranın eskiden kendisinin yazdığı 10 seçim sayılmaz; elle yazılan 10 ve başka sayı korunur', () => {
    PS().qty = 10;
    expect(partiAdedi()).toBe(30);
    PS().qty = 12;
    expect(partiAdedi()).toBe(12);
    prQty('10');
    expect([partiAdedi(), partiElle()]).toEqual([10, true]);
  });

  it('boşaltılan ya da işin adediyle aynı yazılan adet işe geri bağlanır', () => {
    for (const v of ['', '30']) {
      prQty('12');
      expect(partiAdedi()).toBe(12);
      prQty(v);
      emir(45);
      expect(partiAdedi()).toBe(45);
      emir(30);
    }
  });

  it('son onayı verilmiş eski kurulum 10 adetle geçerli kalır; açık kurulumda işin adedi değişince son onay düşer', () => {
    PR.seq = prSeq();
    for (const s of PR.seq) if (s.g !== 'final' && s.g !== 'trial') PS().done[s.key] = prSig(s);
    PS().qty = 10;
    PS().fin = { sig: prAllSig().replace(/#30$/, '#10') };
    expect([partiAdedi(), prIsDone({ key: 'final', g: 'final' })]).toEqual([10, true]);
    PS().qty = null;
    PS().fin = { sig: prAllSig() };
    expect(prIsDone({ key: 'final', g: 'final' })).toBe(true);
    emir(45);
    expect(prIsDone({ key: 'final', g: 'final' })).toBe(false);
  });

  it('işaretsiz 10 taşıyan açık kurulumda son onay verilir, geçerli kalır; adet işin adedi olarak durur', () => {
    PR.seq = prSeq();
    for (const s of PR.seq) if (s.g !== 'final' && s.g !== 'trial') PS().done[s.key] = prSig(s);
    PS().qty = 10;
    PS().fin = { sig: prAllSig() };
    expect([partiAdedi(), prIsDone({ key: 'final', g: 'final' })]).toEqual([30, true]);
  });

  it('boşaltılınca değişen değerin üstüne eski sayı yeniden yazılabilir', () => {
    function Sarmal() {
      const [d, dYaz] = useState(50);
      return <><DegisinceGirdi aria-label="Ölçü" deger={d} isle={(v) => { dYaz(v === '' ? 1 : Number(v)); }} /><output>{d}</output></>;
    }
    render(<Sarmal />);
    const yaz = (v: string): void => { const a = screen.getByLabelText('Ölçü'); fireEvent.change(a, { target: { value: v } }); fireEvent.blur(a); };
    yaz('');
    expect(screen.getByRole('status').textContent).toBe('1');
    yaz('50');
    expect([screen.getByRole('status').textContent, screen.getByLabelText<HTMLInputElement>('Ölçü').value]).toEqual(['50', '50']);
  });

  it('boşaltılan alan değer değişmediyse geçerli adedi geri gösterir', () => {
    const isle = vi.fn();
    render(<DegisinceGirdi aria-label="Parti" deger={30} isle={isle} />);
    const alan = screen.getByLabelText<HTMLInputElement>('Parti');
    fireEvent.change(alan, { target: { value: '' } });
    fireEvent.blur(alan);
    expect([isle.mock.calls, alan.value]).toEqual([[['']], '30']);
  });
});
