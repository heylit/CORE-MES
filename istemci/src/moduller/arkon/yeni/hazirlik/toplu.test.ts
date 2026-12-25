import { describe, expect, it } from 'vitest';
import type { Plant } from '../cekirdek/tipler.ts';
import {
  benzerAdaylar, benzerKopya, eksikAnahtari, gelecekler, gerekceIster, kopyaAcikMi, gidecekMi, gitmemeNedeni, gonderDugmesi, KAYNAK_BEKLIYOR, gonderimHali, gonderimSayilari, silinecekler, topluGonderilebilir,
  uyariAnahtari, uyariKumeleri, varsayilanKopya, type KopyaAlani,
} from './toplu.ts';
import type { Pkg } from './tipler.ts';
import type { GondermeEtkileri } from './kurallar.ts';
import { GONDERME_MADDELERI } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import type { TerminalEtkisi } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';

// 3362: toplu gönderim kapıları ve benzer paketten doldurma. Adlar ve sayılar uydurmadır (ORN-).
const TESIS = { wcs: [{ id: 'TAL', name: 'ORN merkez' }], sts: [{ id: 'ORN-IST', name: 'ORN tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] } as unknown as Plant;
const plan1 = [{ id: 1, nom: '10', lsl: 9.9, usl: 10.1, freq: 'İlk parça', crit: true, kmBalon: 71 }] as unknown as Pkg['plan'];
const paket = (ek: Partial<Pkg> = {}): Pkg => ({
  id: 'tmi-ie-1', no: 'ORN-UE-1', opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN parça', rev: 'B', op: 'Op 20 · Freze', machine: 'ORN-IST', target: 40, cycle: 30,
  due: '', priority: 'normal', material: '', note: '', files: [], primary: 'r.pdf', plan: plan1, steps: [{ id: 's1', t: 'Bağla', d: '', r: false }], status: 'draft',
  version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'ORN', malzemeNo: 7, tmi: { emirId: 3, isEmriId: 1, opNo: 20 }, ...ek,
} as Pkg);
const hepsi = (e: TerminalEtkisi): GondermeEtkileri => Object.fromEntries(GONDERME_MADDELERI.map((m) => [m, e]));
const DURDUR = hepsi('durdur'), SOR = hepsi('sor');

describe('3362-1 toplu gönderim kapıları', () => {
  it('gönderilebilir: taslak ya da değişikliği gönderilmemiş, işi bitmemiş paket', () => {
    expect(topluGonderilebilir(paket(), null)).toBe(true);
    expect(topluGonderilebilir(paket({ status: 'published', dirty: true }), { state: 'queued' })).toBe(true);
    expect(topluGonderilebilir(paket({ status: 'published', dirty: false }), null)).toBe(false);
    expect(topluGonderilebilir(paket(), { state: 'done' })).toBe(false);
  });

  it('tek paketteki sırayla: eksik durdurur, plan yok ve plan dışı uyarı ister; eski onay kaydı sonucu değiştirmez', () => {
    expect(gonderimHali(paket({ primary: null }), TESIS, DURDUR)).toEqual({ tur: 'engel', neden: 'Gönderilemez, eksik: Teknik resim' });
    // 4471: kaynağı atanmamış iş engel değil, planlamada bekler ve gönderim sayısına girmez
    expect(gonderimHali(paket({ machine: '' }), TESIS)).toEqual({ tur: 'bekliyor', neden: KAYNAK_BEKLIYOR });
    expect(gonderimHali(paket(), TESIS)).toEqual({ tur: 'terminal', uyarilar: [] });
    expect(gonderimHali(paket({ plan: [] }), TESIS)).toMatchObject({ tur: 'terminal', uyarilar: [{ tur: 'planYok' }] });
    const disi = paket({ tmi: { emirId: 3, isEmriId: 1, opNo: 20, plan: { canli: false, sira: null, eslesiyor: false } } });
    expect(gonderimHali(disi, TESIS)).toMatchObject({ tur: 'terminal', uyarilar: [{ tur: 'planDisi' }] });
    // 4713: eskiden onaya gönderilmiş ya da kalitenin geri gönderdiği paket beklemez.
    const eskiOnayli = (ek: object) => gonderimHali(paket(ek as Partial<Pkg>), TESIS);
    expect(eskiOnayli({ apReq: { at: 5, by: 'ORN' } })).toEqual({ tur: 'terminal', uyarilar: [] });
    expect(eskiOnayli({ apReq: { at: 5, by: 'ORN' }, approval: { ok: false, at: 6, by: 'ORN' } })).toEqual({ tur: 'terminal', uyarilar: [] });
  });

  it('4471: Uyarır eksik gider ve adları taşır; Gerekçeyle geç terminale gerekçeyle gider; Durdurur ve rota engel kalır', () => {
    const resimsiz = paket({ id: 'r', primary: null });
    expect(gonderimHali(resimsiz, TESIS)).toEqual({ tur: 'terminal', uyarilar: [], uyarili: ['Teknik resim'] });
    expect(gonderimHali(resimsiz, TESIS, DURDUR).tur).toBe('engel');
    expect(gonderimHali(resimsiz, TESIS, SOR)).toEqual({ tur: 'terminal', uyarilar: [], eksik: ['Teknik resim'] });
    expect(gonderimHali(paket({ primary: null, machine: '' }), TESIS, SOR)).toMatchObject({ tur: 'bekliyor' });
    expect(gonderimHali(paket({ primary: null, steps: [] }), TESIS, { 'gonderme-resim': 'sor', 'gonderme-adim': 'durdur' })).toEqual({ tur: 'engel', neden: 'Gönderilemez, eksik: Operasyon adımı' });
    const rotasiz = paket({ tmi: { emirId: 1, isEmriId: 2, opNo: 10, rotaEksik: 'Girdi yok' } as Pkg['tmi'] });
    expect(gonderimHali(rotasiz, TESIS, SOR)).toMatchObject({ tur: 'engel', neden: expect.stringContaining('Girdi yok') });
    expect(gonderimHali(paket(), TESIS, SOR)).toEqual({ tur: 'terminal', uyarilar: [] });
    const h = gonderimHali(resimsiz, TESIS, SOR);
    expect(gerekceIster(h)).toBe(true);
    expect(gidecekMi('r', h, new Set())).toBe(false);
    expect(gidecekMi('r', h, new Set([eksikAnahtari('r')]))).toBe(false);
    expect(gidecekMi('r', h, new Set([eksikAnahtari('r')]), new Map([['r', '   ']]))).toBe(false);
    expect(gidecekMi('r', h, new Set(), new Map([['r', 'ORN gerekçe']]))).toBe(false);
    expect(gidecekMi('r', h, new Set([eksikAnahtari('r')]), new Map([['r', 'ORN gerekçe']]))).toBe(true);
    // karışık seçim: Durdurur ve kaynak bekleyen sayılmaz, Gerekçeyle geç gerekçeyle, Uyarır doğrudan
    const durdu = gonderimHali(paket({ id: 'd', steps: [] }), TESIS, { 'gonderme-adim': 'durdur' });
    const bekler = gonderimHali(paket({ id: 'b', machine: '' }), TESIS);
    const uyarir = gonderimHali(paket({ id: 'u', primary: null }), TESIS);
    expect(gonderimSayilari([{ p: { id: 'r' }, h }, { p: { id: 'd' }, h: durdu }, { p: { id: 'b' }, h: bekler }, { p: { id: 'u' }, h: uyarir }],
      new Set([eksikAnahtari('r')]), new Map([['r', 'ORN gerekçe']]))).toEqual({ terminal: 2, eksikle: 1 });
  });

  it('3717: planın hiçbir ölçüsü Kalite Merkezi balonuna bağlı değilse ayrı uyarı ister; kısmen bağlı ya da boş plan istemez', () => {
    const bagsiz = [{ id: 1, nom: '10', lsl: 9.9, usl: 10.1, freq: 'İlk parça', crit: true }] as unknown as Pkg['plan'];
    expect(gonderimHali(paket({ plan: bagsiz }), TESIS)).toMatchObject({ tur: 'terminal', uyarilar: [{ tur: 'kmBagsiz' }] });
    expect(gonderimHali(paket({ plan: [...bagsiz, ...plan1] }), TESIS)).toEqual({ tur: 'terminal', uyarilar: [] });
    expect(gonderimHali(paket({ plan: [] }), TESIS)).toMatchObject({ uyarilar: [{ tur: 'planYok' }] });
    const h = gonderimHali(paket({ id: 'z', plan: bagsiz }), TESIS);
    expect(gidecekMi('z', h, new Set())).toBe(false);
    expect(gidecekMi('z', h, new Set([uyariAnahtari('z', 'kmBagsiz')]))).toBe(true);
  });

  it('Risk K1: her uyarı ayrı onaylanır', () => {
    const a = paket({ id: 'a' }), b = paket({ id: 'b', plan: [], tmi: { emirId: 3, isEmriId: 2, opNo: 30, plan: { canli: false, sira: null, eslesiyor: false } } });
    const l = [{ p: a, h: gonderimHali(a, TESIS) }, { p: b, h: gonderimHali(b, TESIS) }];
    const yalnizPlanYok = new Set([uyariAnahtari('b', 'planYok')]);
    expect(gidecekMi('b', l[1]!.h, yalnizPlanYok)).toBe(false);
    const ikisi = new Set([...yalnizPlanYok, uyariAnahtari('b', 'planDisi')]);
    expect(gidecekMi('b', l[1]!.h, ikisi)).toBe(true);
    expect(gonderimSayilari(l, new Set())).toEqual({ terminal: 1 });
    expect(gonderimSayilari(l, ikisi)).toEqual({ terminal: 2 });
    expect(gonderDugmesi({ terminal: 3 })).toBe('3 işi gönder');
    expect(gonderDugmesi({ terminal: 0 })).toBe('Gönderilecek iş yok');
    expect(gonderDugmesi({ terminal: 3 }, true)).toBe('3 paketi gönder');
    expect(gonderDugmesi({ terminal: 0 }, true)).toBe('Gönderilecek paket yok');
  });
  it('gitmeyen paketin nedeni: engelin cümlesi, verilmeyen onaylar, yazılmayan gerekçe; hepsi verilmişse paket bu arada değişmiştir', () => {
    const uyarili = { tur: 'terminal' as const, uyarilar: [{ tur: 'planYok' as const, neden: 'x' }, { tur: 'planDisi' as const, neden: 'y' }], eksik: ['Teknik resim'] };
    expect(gitmemeNedeni('a', { tur: 'engel', neden: 'ORN engel' }, new Set())).toBe('ORN engel');
    expect(gitmemeNedeni('a', { tur: 'bekliyor', neden: KAYNAK_BEKLIYOR }, new Set())).toBe(KAYNAK_BEKLIYOR);
    expect(gitmemeNedeni('a', uyarili, new Set(['a:planYok', 'b:planDisi']))).toBe('Gerekçe yazılmadı, eksik: Teknik resim · Onaylanmadı: Canlı planda değil');
    expect(gitmemeNedeni('a', uyarili, new Set(['a:planYok', 'a:planDisi', 'a:eksik']), new Map([['a', 'ORN kağıtta var']]))).toBe('Bu arada değişti');
  });
});

describe('4691 uyarılar nedene göre toplanır', () => {
  const satir = (id: string, ek: Partial<Pkg>) => { const p = paket({ id, ...ek }); return { p, h: gonderimHali(p, TESIS) }; };
  const plan = (ek: object) => ({ tmi: { emirId: 3, isEmriId: 1, opNo: 20, plan: { canli: false, sira: null, eslesiyor: false, ...ek } } }) as Partial<Pkg>;

  it('aynı neden tek küme; sıra kontrol planı, Kalite Merkezi, canlı plan; anahtar paket ve uyarı başına kalır', () => {
    const l = [satir('a', plan({})), satir('b', { plan: [], ...plan({}) }), satir('c', { plan: [] }), satir('d', {})];
    expect(uyariKumeleri(l).map((k) => [k.tur, k.satirlar.map((x) => x.anahtar)])).toEqual([
      ['planYok', [uyariAnahtari('b', 'planYok'), uyariAnahtari('c', 'planYok')]],
      ['planDisi', [uyariAnahtari('a', 'planDisi'), uyariAnahtari('b', 'planDisi')]],
    ]);
  });

  it('nedeni farklı olan (planda yok, taslakta, başka kaynakta) aynı kutuya girmez; gönderilemeyen iş kümede yoktur', () => {
    const l = [satir('a', plan({})), satir('b', plan({ taslakta: true })), satir('c', plan({ canli: true })), satir('e', { plan: [], machine: '' })];
    expect(uyariKumeleri(l).map((k) => k.satirlar.map((x) => x.satir.p.id))).toEqual([['a'], ['b'], ['c']]);
  });
});

describe('3362-2 benzer paketten doldurma', () => {
  const hedef = paket({ id: 'h', rev: 'C', plan: [], steps: [], primary: null, tmi: { emirId: 9, isEmriId: 90, opNo: 20 }, rules: { q: { firstPiece: false } } });
  const gonderilmis = (ek: Partial<Pkg>) => paket({ status: 'published', dirty: false, publishedAt: 10, ...ek });

  it('aday yalnız gönderilmiş paket; sıra aynı OP, aynı parça başka OP, aynı tür ve istasyon', () => {
    const turdas = gonderilmis({ id: 't', malzemeNo: 8, partNo: 'ORN-Q', publishedAt: 30 });
    const baskaOp = gonderilmis({ id: 'o', tmi: { emirId: 4, isEmriId: 41, opNo: 10 }, publishedAt: 20 });
    const ayniOp = gonderilmis({ id: 's', rev: 'B', tmi: { emirId: 5, isEmriId: 51, opNo: 20 }, publishedAt: 5 });
    const taslak = paket({ id: 'd', tmi: { emirId: 6, isEmriId: 61, opNo: 20 } });
    expect(benzerAdaylar(hedef, [turdas, baskaOp, ayniOp, taslak, hedef]).map((a) => [a.p.id, a.derece])).toEqual([
      ['s', 'ayni-op'], ['o', 'ayni-parca'], ['t', 'ayni-tur'],
    ]);
  });

  it('revizyon farkında resim ve kontrol planı alınmaz; numune ölçüleri hedefin planına göre süzülür', () => {
    const kaynak = gonderilmis({ id: 's', rev: 'B', files: [{ name: 'r.pdf', kind: 'pdf' }] as Pkg['files'], samp: [{ when: 'every', n: 5, who: ['q'], items: [1] }] });
    const alanlar = varsayilanKopya(hedef, kaynak);
    expect([...alanlar].sort()).toEqual(['material', 'rules', 'samp', 'steps']);
    const hepsi = new Set<KopyaAlani>(['steps', 'rules', 'samp', 'material', 'resim', 'plan']);
    const k = benzerKopya(hedef, kaynak, hepsi);
    expect(k.files).toBeUndefined();
    expect(k.plan).toBeUndefined();
    expect(k.samp).toEqual([{ when: 'every', n: 5, who: ['q'], items: 'all' }]);
    const ayniRev = benzerKopya({ ...hedef, rev: 'B' }, kaynak, hepsi);
    expect(ayniRev.files).toHaveLength(1);
    expect(ayniRev.plan).toEqual(plan1);
    expect(ayniRev.samp).toEqual([{ when: 'every', n: 5, who: ['q'], items: [1] }]);
  });

  it('Risk K2: onay, kayıt, kişi ve geçmiş alanları taşınmaz; hedefte kapalı ilk parça kapalı kalır', () => {
    const kaynak = gonderilmis({
      id: 's', rev: 'B', rules: { q: { firstPiece: true, who: 'quality' } },
      history: [{ v: 1, rev: 'B', at: 1, by: 'ORN', ap: null, st: 'ORN-IST', planYok: true }] as unknown as Pkg['history'], fpRe: { on: true, key: 'x', why: 'red' },
      yayinImza: { a: '1' },
    });
    const k = benzerKopya(hedef, kaynak, varsayilanKopya(hedef, kaynak));
    expect(Object.keys(k).sort()).toEqual(['material', 'rules', 'samp', 'steps']);
    expect(k.rules).toEqual({ q: { firstPiece: false, who: 'quality' } });
    expect(kaynak.rules).toEqual({ q: { firstPiece: true, who: 'quality' } });
  });

  it('dolu hedefte silinecek ve gelecek alanlar söylenir', () => {
    const dolu = { ...hedef, steps: [{ id: 'a', t: 'x', d: '', r: false }, { id: 'b', t: 'y', d: '', r: false }] } as unknown as Pkg;
    const kaynak = gonderilmis({ id: 's', rev: 'B', steps: [{ id: 'c', t: 'z', d: '', r: false }] as unknown as Pkg['steps'] });
    const k = benzerKopya(dolu, kaynak, new Set<KopyaAlani>(['steps']));
    expect(silinecekler(dolu, k)).toEqual(['2 adım']);
    expect(gelecekler(k)).toEqual(['1 adım']);
  });
});

describe('3362 Test bakışı ekleri', () => {
  const gonderilmis = (ek: Partial<Pkg>) => paket({ status: 'published', dirty: false, publishedAt: 10, ...ek });

  it('T3: malzeme notu başka parçada, resim ve plan hedef revizyonu boşken kapalı; plan Kalite Merkezi bağıyla gelir', () => {
    const hedef = paket({ id: 'h', rev: 'B' });
    const baskaParca = gonderilmis({ id: 'x', malzemeNo: 8, partNo: 'ORN-Q', material: 'ORN-S355' });
    expect(kopyaAcikMi(hedef, baskaParca, 'material')).toBe(false);
    expect(benzerKopya(hedef, baskaParca, new Set<KopyaAlani>(['material'])).material).toBeUndefined();
    const revsiz = paket({ id: 'r', rev: '' });
    expect(kopyaAcikMi(revsiz, gonderilmis({ id: 's', rev: '' }), 'resim')).toBe(false);
    expect(kopyaAcikMi(revsiz, gonderilmis({ id: 's', rev: '' }), 'plan')).toBe(false);
    const k = benzerKopya(hedef, gonderilmis({ id: 's', kmResim: { id: 4, surum: 2 } }), new Set<KopyaAlani>(['plan']));
    expect(k.plan).toEqual(plan1);
    expect(k['kmResim']).toEqual({ id: 4, surum: 2 });
  });

  it('3701: hedef Kalite Merkezi\'nden dolduysa resim ve kontrol planı varsayılan işaretsizdir; kişi isterse işaretler', () => {
    const hedef = paket({ id: 'h', kmResim: { id: 9, surum: 1 } });
    const kaynak = gonderilmis({ id: 's', files: [{ name: 'r.pdf', kind: 'pdf' }] as Pkg['files'], kmResim: { id: 4, surum: 2 } });
    expect([...varsayilanKopya(hedef, kaynak)].sort()).toEqual(['material', 'rules', 'samp', 'steps']);
    expect(benzerKopya(hedef, kaynak, new Set<KopyaAlani>(['plan', 'resim'])).plan).toEqual(plan1);
    expect([...varsayilanKopya(paket({ id: 'b' }), kaynak)].sort()).toContain('plan');
    // Plan kopyalanınca Kalite Merkezi kaynak satırı kopya kaynağına döner.
    expect(benzerKopya(paket({ id: 'b', otoKaynak: { plan: { kaynak: 'km' } } }), kaynak, new Set<KopyaAlani>(['plan'])).otoKaynak?.plan).toMatchObject({ kaynak: 'sablon', etiket: expect.stringContaining('Benzer paketten') });
  });

  it('T5: aynı iş emrinin kendi (başka kimlikli) paketi aday olmaz', () => {
    const hedef = paket({ id: 'h' });
    const kendi = gonderilmis({ id: 'h-parca-1' });
    expect(benzerAdaylar(hedef, [kendi])).toEqual([]);
  });
});
