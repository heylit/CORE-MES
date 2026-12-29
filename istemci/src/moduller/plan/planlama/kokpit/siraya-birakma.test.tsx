import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { istasyonaBirak } from './istasyon-sirasi.ts';
import type { KokpitEmri, KokpitIsi, KokpitModeli } from './kurallar.ts';
import { OrtakSabitSatiri, SiraSonucuSatiri } from './SiraSonucu.tsx';
import { ORTAK_SABIT, sabitinArdi, sabitlemeNedeni, siraSonucu, sirayaGirer, sirayaRet, ustundekiIs, type SonSiralama } from './siraya-birakma.ts';

// 5518: Gantt'ta işin üstüne bırakma. Veriler uydurmadır.
afterEach(cleanup);
const is = (id: string, S: number, C = S + 4, ek: Partial<KokpitIsi> = {}): KokpitIsi => ({ id, job: id.split('.')[0]!, ad: 'Torna', m: 'T1', S, C, basladi: false, fason: false, kilitli: false, sira: 0, ...ek });
const isler = (...l: KokpitIsi[]): Record<string, KokpitIsi> => Object.fromEntries(l.map((x) => [x.id, x]));
const UC = isler(is('A.10', 8), is('B.10', 12), is('C.10', 16), is('D.10', 30));

describe('imlecin altındaki iş', () => {
  it('sol yarı önüne, sağ yarı ardına; boş saat ve başka makine null', () => {
    expect(ustundekiIs(UC, 'T1', 'D.10', 13, 40)).toEqual({ komsu: 'B.10', once: true });
    expect(ustundekiIs(UC, 'T1', 'D.10', 15, 40)).toEqual({ komsu: 'B.10', once: false });
    expect(ustundekiIs(UC, 'T1', 'D.10', 24, 40)).toBeNull();
    expect(ustundekiIs(UC, 'T2', 'D.10', 13, 40)).toBeNull();
  });
  it('kendi yerinin üstü, biten iş ve fason boş sayılır', () => {
    expect(ustundekiIs(UC, 'T1', 'B.10', 13, 40)).toBeNull();
    expect(ustundekiIs(isler(is('A.10', 8, 12, { bitti: true }), is('F.10', 8, 12, { fason: true }), is('D.10', 30)), 'T1', 'D.10', 9, 40)).toBeNull();
  });
  it('çok dar çubuk en az 12 nokta sayılır; bitişik işlerde yakın kenar seçilir', () => {
    const dar = isler(is('A.10', 8, 8.5), is('B.10', 8.5, 9), is('D.10', 30));
    // Saat 4 nokta: 12 nokta 3 saattir.
    expect(ustundekiIs(dar, 'T1', 'D.10', 11, 4)).toEqual({ komsu: 'A.10', once: false });
    expect(ustundekiIs(dar, 'T1', 'D.10', 8.1, 4)).toEqual({ komsu: 'A.10', once: true });
    expect(ustundekiIs(dar, 'T1', 'D.10', 11.4, 4)).toEqual({ komsu: 'B.10', once: false });
    expect(ustundekiIs(dar, 'T1', 'D.10', 11.6, 4)).toBeNull();
    // Dar komşunun genişletilmiş alanı işin kendi yerini örtmez.
    expect(ustundekiIs(dar, 'T1', 'B.10', 8.7, 4)).toBeNull();
  });
  it('sabit ya da başlamış işin önüne geçilmez: bitişik sabitlerin sonuna girer', () => {
    const x = isler(is('A.10', 8, 12, { basladi: true }), is('B.10', 12, 16, { kilitli: true }), is('C.10', 16), is('E.10', 20, 24, { kilitli: true }), is('D.10', 30));
    expect(sabitinArdi(x, 'D.10', { komsu: 'A.10', once: true })).toEqual({ komsu: 'B.10', once: false, sabit: true });
    expect(sabitinArdi(x, 'D.10', { komsu: 'C.10', once: true })).toEqual({ komsu: 'C.10', once: true });
    expect(sabitinArdi(x, 'D.10', { komsu: 'E.10', once: false })).toEqual({ komsu: 'E.10', once: false, sabit: true });
  });
  it('bölünmüş pay, süren ve durdurulan iş sıraya girmez', () => {
    expect([is('A.10', 8), is('A.10', 8, 9, { basladi: true }), is('A.10', 8, 9, { durdurmaBekliyor: true }), is('A.10', 8, 9, { pay: { no: 1, n: 2, asil: 'A.10', adet: 1 } })].map(sirayaGirer)).toEqual([true, false, false, false]);
  });
});

describe('sıraya girme kararı', () => {
  const emir = (id: string, n: number): KokpitEmri => ({ id, no: `ORN-${id}`, adimlar: Array.from({ length: n }, (_, i) => ({ id: `${id}.${String((i + 1) * 10)}`, ad: '', adaylar: [], onculler: i === 0 ? [] : [[`${id}.${String(i * 10)}`, 'b']] })) }) as unknown as KokpitEmri;
  it('canlıda sabit iş ve rotaya uymayan yer nedeniyle geri çevrilir', () => {
    const x = isler(is('A.10', 8), is('A.20', 12), is('B.10', 16)), e = [emir('A', 2), emir('B', 1)];
    expect(sirayaRet(x, e, new Set(['B.10']), 'B.10', { tezgah: 'T1', komsu: 'A.10', once: true })).toBe(ORTAK_SABIT);
    expect(sirayaRet(x, e, new Set(), 'B.10', { tezgah: 'T1', komsu: 'A.10', once: true })).toBeNull();
    expect(sirayaRet(x, e, new Set(), 'A.20', { tezgah: 'T1', komsu: 'A.10', once: true })).toMatch(/önceki ya da sonraki adımı/);
  });
  it('kendi yerine bırakma yazmaz; kişinin sabitlediği iş aynı yerde de yazar, sabitleme kalkar', () => {
    expect(istasyonaBirak(UC, new Map(), 'B.10', { tezgah: 'T1', komsu: 'A.10', once: false })).toBeNull();
    const x = { ...UC, 'B.10': { ...UC['B.10']!, kilitli: true } };
    expect(istasyonaBirak(x, new Map(), 'B.10', { tezgah: 'T1', komsu: 'A.10', once: false })).toMatchObject({ komut: { tur: 'istasyon-sira', isId: 'B.10', sira: ['A.10', 'B.10'] } });
  });
  it('Sabitle ve Sabitlemeyi çöz neden kapalı', () => {
    const n = (ek: Partial<KokpitIsi>, simdi = 0, ortak = false, yetki = false) => sabitlemeNedeni(is('A.10', 8, 12, ek), simdi, ortak, yetki);
    expect([n({}), n({ kilitli: true }), n({ kilitli: true }, 0, true, true)]).toEqual([null, null, null]);
    expect(n({ basladi: true })).toMatch(/Başlamış/);
    expect(n({ pay: { no: 1, n: 2, asil: 'A.10', adet: 1 } })).toMatch(/Bölünmüş/);
    expect(n({}, 9)).toMatch(/geçmiş/);
    expect(n({ kilitli: true }, 0, true)).toMatch(/yetkisi/);
  });
});

describe('dizildikten sonra', () => {
  const model = (x: Record<string, KokpitIsi>): KokpitModeli => ({
    isler: x, tezgahlar: [{ id: 'T1', kod: 'CNC-001', ad: '', fason: false }],
    emirler: ['A', 'B', 'C', 'D'].map((id) => ({ id, no: `ORN-${id}`, adimlar: [{ id: `${id}.10`, onculler: [] }, { id: `${id}.20`, onculler: [[`${id}.10`, 'b']] }] })),
  }) as unknown as KokpitModeli;
  const son = (isId: string, komsu: string, once: boolean): SonSiralama => ({ isId, tezgah: 'T1', komsu, once, onceki: 0 }), ad = (id: string) => `<${id}>`;
  it('istenen yanda duruyorsa tuttu', () => {
    expect(siraSonucu(model(UC), null, son('B.10', 'C.10', true), ad)).toEqual({ isId: 'B.10', komsu: 'C.10', once: true, S: 12, tezgah: 'T1', tuttu: true, neden: null });
    expect(siraSonucu(model(UC), null, son('B.10', 'A.10', false), ad)?.tuttu).toBe(true);
    expect(siraSonucu(model(UC), null, son('B.10', 'A.10', true), ad)?.tuttu).toBe(false);
  });
  it('tutmadıysa neden: önceki adım (sabitse ayrıca), motorun uyarısı, araya giren iş', () => {
    const x = isler(is('A.10', 4, 20, { m: 'T2' }), is('B.10', 12), is('A.20', 20));
    expect(siraSonucu(model(x), null, son('A.20', 'B.10', true), ad)?.neden).toBe('emrin 1. adımını bekliyor');
    x['A.10']!.kilitli = true;
    expect(siraSonucu(model(x), null, son('A.20', 'B.10', true), ad)?.neden).toBe('emrin 1. adımı sabit, onu bekliyor');
    const warn = [{ t: 'sira', id: 'D.10', txt: 'ORN-D: elle verilen sırada tutulamadı; öndeki B.10 bekleniyor' }] as never;
    expect(siraSonucu(model(UC), { warn }, son('D.10', 'A.10', false), ad)?.neden).toBe('öndeki <B.10> bekleniyor');
    expect(siraSonucu(model(UC), null, son('D.10', 'A.10', false), ad)?.neden).toMatch(/araya aldı/);
  });
  it('şerit gerçek yeri ve saati yazar; tutmadıysa nedeni', () => {
    const m = model(UC), kapat = vi.fn(), geriAl = vi.fn(), z = (t: number) => `S${String(t)}`;
    const { rerender } = render(<SiraSonucuSatiri r={siraSonucu(m, null, son('B.10', 'C.10', true), ad)!} m={m} zaman={z} kapat={kapat} geriAl={geriAl} />);
    expect(screen.getByRole('status').textContent).toContain('ORN-B OP 10: CNC-001, S12. İstenen yerde, ORN-C OP 10 işinin önünde.');
    rerender(<SiraSonucuSatiri r={siraSonucu(m, null, son('D.10', 'A.10', false), ad)!} m={m} zaman={z} kapat={kapat} geriAl={geriAl} />);
    expect(screen.getByRole('status').textContent).toContain('S30. İstenen yer (ORN-A OP 10 işinin ardında) tutmadı: ');
    fireEvent.click(screen.getByRole('button', { name: 'Tamam' })); fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    expect([kapat.mock.calls.length, geriAl.mock.calls.length]).toEqual([1, 1]);
  });
  it('canlıda sabit iş: kilidi kaldırma yalnız yetkiliye, bütün emrin kilitleri kalkacağı yazar', () => {
    const m = model(UC), kaldir = vi.fn();
    const { rerender } = render(<OrtakSabitSatiri isId="B.10" neden={ORTAK_SABIT} m={m} kaldir={kaldir} kapat={() => undefined} />);
    expect(screen.getByRole('status').textContent).toContain('emrin bütün kilitleri kalkar');
    fireEvent.click(screen.getByRole('button', { name: 'Kilidi kaldır ve yeniden diz' }));
    expect(kaldir).toHaveBeenCalledTimes(1);
    rerender(<OrtakSabitSatiri isId="B.10" neden={ORTAK_SABIT} m={m} kaldir={null} kapat={() => undefined} />);
    expect(screen.queryByRole('button', { name: /Kilidi kaldır/ })).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('yetkisi ister');
  });
});
