import { describe, expect, it } from 'vitest';
import { elleSiradaMi, gecKalanlar, istasyonSiralari, istasyonSirasiniKaldir, istasyonaBirak, komsuIs, rotayaUyar, type BirakmaYeri } from './istasyon-sirasi.ts';
import type { KokpitIsi } from './kurallar.ts';

// 4818: istasyon sırasının istemci kuralları. Veriler uydurmadır.
const is = (id: string, S: number, ek: Partial<KokpitIsi> = {}): KokpitIsi => ({ id, job: id.split('.')[0]!, ad: 'Torna', m: 'T1', S, C: S + 2, basladi: false, fason: false, kilitli: false, sira: 0, ...ek });
const isler = (...l: KokpitIsi[]): Record<string, KokpitIsi> => Object.fromEntries(l.map((x) => [x.id, x]));
const DORT = isler(is('A.10', 8), is('B.10', 10), is('C.10', 12), is('D.10', 14), is('E.10', 8, { m: 'T2' }));
const yok = new Map<string, string[]>();
const yer = (komsu: string, once: boolean, tezgah = 'T1'): BirakmaYeri => ({ tezgah, komsu, once });
const sira = (x: ReturnType<typeof istasyonaBirak>) => (x === null || x === 'sirada' ? x : x.komut.sira);

describe('istasyonaBirak', () => {
  it('önündekiler listeye girer, arkasındakiler girmez; yeniden dizilenler yalnız yeri değişenler', () => {
    const x = istasyonaBirak(DORT, yok, 'D.10', yer('B.10', false));
    expect(x).toEqual({ komut: { tur: 'istasyon-sira', tezgah: 'T1', isId: 'D.10', sira: ['A.10', 'B.10', 'D.10'] }, isler: ['D', 'C'], konum: 2 });
  });
  it('listedeki sıra korunur; bırakılan yerin arkasındaki elle sıralı iş listede kalır', () => {
    expect(sira(istasyonaBirak(DORT, new Map([['T1', ['A.10', 'C.10']]]), 'D.10', yer('B.10', true)))).toEqual(['A.10', 'D.10', 'C.10']);
  });
  it('elle sıradaki işin önündeki boşluğa girmiş iş listeye alınmaz', () => {
    // C sıranın birincisi ama 12:00'da hazır; A ve B boşluğa sığmış.
    expect(sira(istasyonaBirak(DORT, new Map([['T1', ['C.10']]]), 'E.10', yer('D.10', false)))).toEqual(['C.10', 'D.10', 'E.10']);
  });
  it('başlamış, kilitli ve bölünmüş iş listeye alınmaz', () => {
    const x = isler(is('A.10', 8, { basladi: true }), is('B.10', 10, { kilitli: true }), is('C.10', 12, { pay: { no: 1, n: 2, asil: 'C.10', adet: 1 } }), is('D.10', 14), is('F.10', 16));
    expect(sira(istasyonaBirak(x, yok, 'F.10', yer('C.10', false)))).toEqual(['F.10']);
  });
  it('aynı yer yazılmaz; listede zaten o yerde olan iş bildirilir', () => {
    expect(istasyonaBirak(DORT, yok, 'B.10', yer('A.10', false))).toBeNull();
    expect(istasyonaBirak(DORT, yok, 'B.10', yer('C.10', true))).toBeNull();
    expect(istasyonaBirak(DORT, new Map([['T1', ['C.10']]]), 'C.10', yer('A.10', true))).toBe('sirada');
  });
  it('biten iş yer sayılmaz; tam o saatte başlayan işin önüne konur', () => {
    const x = { ...DORT, ...isler(is('Z.10', 6, { bitti: true })) };
    expect(istasyonaBirak(x, yok, 'E.10', yer('B.10', true))).toMatchObject({ konum: 1, komut: { sira: ['A.10', 'E.10'] } });
    expect(istasyonaBirak(DORT, yok, 'E.10', { tezgah: 'T1', komsu: null, baslangic: 12 })).toMatchObject({ konum: 2 });
  });
  it('başka makineye: bırakılan yere; komşusuz yer verilen saatten sonraki ilk işin önü, yoksa son', () => {
    expect(istasyonaBirak(DORT, yok, 'E.10', yer('B.10', true))).toMatchObject({ konum: 1, isler: ['E', 'B', 'C', 'D'], komut: { sira: ['A.10', 'E.10'] } });
    expect(istasyonaBirak(DORT, yok, 'E.10', { tezgah: 'T1', komsu: null, baslangic: 11 })).toMatchObject({ konum: 2 });
    expect(istasyonaBirak(DORT, yok, 'E.10', { tezgah: 'T1', komsu: null, baslangic: 99 })).toMatchObject({ konum: 4 });
    expect(istasyonaBirak(DORT, yok, 'A.10', yer('E.10', false, 'T2'))).toMatchObject({ komut: { tezgah: 'T2', sira: ['E.10', 'A.10'] }, isler: ['A'] });
  });
});

describe('komşu, rota, kaldırma, etki', () => {
  it('↑ ↓ başlamış ve kilitli işi atlar; uçta komşu yok', () => {
    const x = isler(is('A.10', 8), is('B.10', 10, { kilitli: true }), is('C.10', 12));
    expect([komsuIs(x, 'C.10', -1), komsuIs(x, 'C.10', 1), komsuIs(x, 'A.10', 1), komsuIs(x, 'YOK', 1)]).toEqual(['A.10', null, 'C.10', null]);
  });
  it('rota: öncülün önüne ve ardılın arkasına bırakılmaz (aradaki adım başka makinede olsa da)', () => {
    const x = isler(is('A.10', 8), is('B.10', 10), is('A.30', 14), is('A.20', 11, { m: 'T2' }));
    const emirler = [{ id: 'A', adimlar: [{ id: 'A.10', ad: '', adaylar: [] }, { id: 'A.20', ad: '', adaylar: [], onculler: [['A.10', 'b'] as const] }, { id: 'A.30', ad: '', adaylar: [], onculler: [['A.20', 'b'] as const] }] }];
    expect(rotayaUyar(x, emirler, 'A.30', yer('A.10', true))).toBe(false);
    expect(rotayaUyar(x, emirler, 'A.30', yer('B.10', true))).toBe(true);
    expect(rotayaUyar(x, emirler, 'A.10', yer('A.30', false))).toBe(false);
    expect(rotayaUyar(x, emirler, 'B.10', yer('A.10', true))).toBe(true);
  });
  it('kaldırma yalnız sırası olan tezgâhları ve plandaki işleri yazar', () => {
    const s = new Map([['T1', ['B.10', 'ESKI.10']], ['T2', ['E.10']]]);
    expect(istasyonSirasiniKaldir(DORT, s, ['T1', 'T3'])).toEqual({ komut: { tur: 'istasyon-sira-kaldir', tezgahlar: ['T1'] }, isler: ['B'] });
    expect(istasyonSirasiniKaldir(DORT, s, ['T3'])).toBeNull();
  });
  it('geç kalan: termini bu değişiklikle geçen ya da daha çok geciken; zaten bu kadar geç olan ve terminsiz yazılmaz', () => {
    const e = (id: string, termin: number | null, bitis: number | null) => ({ id, no: `ORN-${id}`, termin, bitis });
    const plan = { ops: { a: { job: 'A', C: 12 }, a2: { job: 'A', C: 15 }, b: { job: 'B', C: 20 }, c: { job: 'C', C: 30 }, d: { job: 'D', C: 9 }, f: { job: 'F', C: 99 }, g: null } };
    expect(gecKalanlar([e('A', 13, 12), e('B', 10, 20), e('C', 10, 20), e('D', 10, 8), e('F', null, 5)], plan)).toEqual([{ no: 'ORN-C', saat: 20 }, { no: 'ORN-A', saat: 2 }]);
    expect(gecKalanlar([e('A', 1, 1)], null)).toEqual([]);
  });
  it('kayıt okunur; bozuk kayıt boş sayılır; işaret yalnız listesindeki tezgâhta duran işte', () => {
    const s = istasyonSiralari({ w: { istSira: { T1: ['A.10', 'A.10', 3], T2: 'x' } } } as never);
    expect([...s]).toEqual([['T1', ['A.10']]]);
    expect([elleSiradaMi(s, { tezgah: 'T1', isId: 'A.10' }), elleSiradaMi(s, { tezgah: 'T2', isId: 'A.10' }), elleSiradaMi(s, { tezgah: null, isId: 'A.10' })]).toEqual([true, false, false]);
    expect([istasyonSiralari({} as never).size, istasyonSiralari({ w: { istSira: ['A'] } } as never).size]).toEqual([0, 0]);
  });
});
