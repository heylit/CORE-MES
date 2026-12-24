import { describe, expect, it } from 'vitest';
import { bosProfil, depoMetni, depoOku, yeniDenetim } from '../normalize.ts';
import type { Depo, IcYurutme, Profil } from '../tipler.ts';
import { birlestirDepo, birlestirProfil, cakismaKapandiMi, cakismayiYaz, yazilabilirMi, yolaYaz, yoldanOku } from './birlestir.ts';
import { dofSonGunuEsitle } from './denetim-takvimi.ts';
import { icBitir } from './ic-denetim.ts';

const kopya = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const degis = (p: Profil, f: (t: Profil) => void): Profil => { const t = kopya(p); f(t); return t; };
const P = (f: (t: Profil) => void = () => undefined): Profil => degis(bosProfil(), f);
const yurutme = (id: string, f: (r: IcYurutme) => void = () => undefined): IcYurutme => {
  const r: IcYurutme = { id, pid: 's1', pname: 'Üretim', date: '2026-12-01', aud: '', done: false, audId: '', items: ['A', 'B', 'C'].map((t) => ({ t, c: '9.2', g: '9', h: '', r: '', n: '' })) };
  f(r);
  return r;
};
const denetim = (id: string) => yeniDenetim({ id, prog: 'iso9001', date: '2027-01-10' });
const tur = (id: string) => ({ id, date: '2026-12-01', by: '', kind: 'rot', qids: ['q1', 'q2'], items: {} });
const depo = (veri: Record<string, Profil>, active = Object.keys(veri)[0] ?? ''): Depo => ({ active, order: Object.keys(veri), data: veri, lastBackup: 0 });
const w = (p: Profil) => p.pw.iso9001;

describe('birlestir: temel kurallar', () => {
  it('C1, C2 farklı soruya yazılan cevapların hepsi kalır; aynı değer çakışma değildir (C7)', () => {
    const t = P((x) => { w(x).ans['q1'] = '0'; });
    const r = birlestirProfil(t, degis(t, (x) => { w(x).ans['q2'] = '2'; w(x).ans['q4'] = '1'; }), degis(t, (x) => { w(x).ans['q3'] = '3'; w(x).ans['q4'] = '1'; }));
    expect(w(r.sonuc).ans).toEqual({ q1: '0', q2: '2', q3: '3', q4: '1' });
    expect(r.cakismalar).toEqual([]);
  });

  it('C3 aynı soruda önce kaydedilen kalır, öteki değer çakışmada durur; temizleme de çakışmadır (C3d)', () => {
    const t = P((x) => { w(x).ans['q1'] = '1'; });
    const r = birlestirProfil(t, degis(t, (x) => { delete w(x).ans['q1']; }), degis(t, (x) => { w(x).ans['q1'] = '3'; }));
    expect(w(r.sonuc).ans['q1']).toBe('3');
    expect(r.cakismalar).toHaveLength(1);
    expect(r.cakismalar[0]).toMatchObject({ tur: 'alan', parcalar: [{ yol: ['pw', 'iso9001', 'ans', 'q1'] }] });
    expect(r.cakismalar[0]?.parcalar[0]?.benim).toBeUndefined();
  });

  it('C3b puan ile not ayrı kişilerdense birleşir; puan çakışırsa not başka puanın yanına yazılmaz', () => {
    const t = P();
    const birlesen = birlestirProfil(t, degis(t, (x) => { w(x).ans['q1'] = '2'; }), degis(t, (x) => { w(x).notes['q1'] = 'not'; }));
    expect(birlesen.cakismalar).toEqual([]);
    expect([w(birlesen.sonuc).ans['q1'], w(birlesen.sonuc).notes['q1']]).toEqual(['2', 'not']);
    const c = birlestirProfil(t, degis(t, (x) => { w(x).ans['q1'] = '0'; w(x).notes['q1'] = 'kanıt yok'; }), degis(t, (x) => { w(x).ans['q1'] = '3'; }));
    expect(w(c.sonuc).notes['q1']).toBeUndefined();
    expect(c.cakismalar).toHaveLength(1);
    expect(c.cakismalar[0]?.parcalar.map((p) => p.benim)).toEqual(['0', 'kanıt yok']);
    const i = P((x) => { x.ic.runs = [yurutme('r1')]; });
    const m = birlestirProfil(i, degis(i, (x) => { Object.assign(x.ic.runs[0]!.items[0]!, { r: 'M', n: 'eksik' }); }), degis(i, (x) => { x.ic.runs[0]!.items[0]!.r = 'u'; }));
    expect(m.sonuc.ic.runs[0]?.items[0]).toMatchObject({ r: 'u', n: '' });
    expect(m.cakismalar[0]?.parcalar[0]?.benim).toMatchObject({ r: 'M', n: 'eksik' });
  });

  it('C4 iki kişinin eklediği denetim, saha turu ve yürütme kalır; bulgu satırları da (T3)', () => {
    const t = P((x) => { x.audits = [denetim('d1')]; });
    const bulgu = (m: string) => ({ lvl: 'minor' as const, g: '', c: '', t: m });
    const r = birlestirProfil(t,
      degis(t, (x) => { x.audits.push(denetim('d2')); x.audits[0]!.res.items.push(bulgu('ortak'), bulgu('bir')); x.ic.runs.unshift(yurutme('r1')); }),
      degis(t, (x) => { x.audits.push(denetim('d3')); x.audits[0]!.res.items.push(bulgu('ortak'), bulgu('iki')); x.ic.runs.unshift(yurutme('r2')); }));
    expect(r.sonuc.audits.map((a) => a.id)).toEqual(['d1', 'd3', 'd2']);
    expect(r.sonuc.audits[0]?.res.items.map((b) => b.t)).toEqual(['ortak', 'iki', 'bir']);
    expect(r.sonuc.ic.runs.map((x) => x.id).sort()).toEqual(['r1', 'r2']);
    expect(r.cakismalar).toEqual([]);
  });

  it('kimliksiz listede silme ile değiştirme karışırsa liste karıştırılmaz, çakışma söylenir', () => {
    const bulgu = (m: string) => ({ lvl: 'minor' as const, g: '', c: '', t: m });
    const t = P((x) => { x.audits = [denetim('d1')]; x.audits[0]!.res.items = [bulgu('a'), bulgu('b')]; });
    const r = birlestirProfil(t, degis(t, (x) => { x.audits[0]!.res.items.pop(); }), degis(t, (x) => { x.audits[0]!.res.items[1]!.t = 'b2'; }));
    expect(r.sonuc.audits[0]?.res.items.map((b) => b.t)).toEqual(['a', 'b2']);
    expect(r.cakismalar).toHaveLength(1);
  });

  it('C5 silinen ve değişen kayıt kalır, iki yönde de söylenir; değişmeyen silinmiş kalır', () => {
    const t = P((x) => { x.audits = [denetim('d1'), denetim('d2')]; });
    const silen = degis(t, (x) => { x.audits = []; });
    const degisen = degis(t, (x) => { x.audits[0]!.note = 'yeni not'; });
    for (const [a, b, tip] of [[silen, degisen, 'silinmedi'], [degisen, silen, 'kaldi']] as const) {
      const r = birlestirProfil(t, a, b);
      expect(r.sonuc.audits.map((x) => [x.id, x.note])).toEqual([['d1', 'yeni not']]);
      expect(r.cakismalar.map((c) => c.tur)).toEqual([tip]);
    }
  });

  it('C5b silinen denetime öteki son gün eklediyse denetim kalır; eklemediyse bağlı kayıt da gider', () => {
    const alt = yeniDenetim({ id: 's1', kind: 'deadline', sub: 'docs', parent: 'd1', date: '2027-02-01' });
    const t = P((x) => { x.audits = [denetim('d1')]; });
    const silen = degis(t, (x) => { x.audits = []; });
    const ekleyen = degis(t, (x) => { x.audits.push(alt); });
    for (const [a, b] of [[silen, ekleyen], [ekleyen, silen]] as const) {
      const r = birlestirProfil(t, a, b);
      expect(r.sonuc.audits.map((x) => x.id).sort()).toEqual(['d1', 's1']);
      expect(r.cakismalar).toHaveLength(1);
    }
  });

  it('işaret dizisi ilk kez yazılırken de sırayla birleşir; aylar küme gibi birleşir', () => {
    const t = P((x) => { x.ic.plan.rows = [{ pid: 's1', aud: '', months: ['2027-01', '2027-05'] }]; });
    const r = birlestirProfil(t,
      degis(t, (x) => { w(x).ev['q1'] = [true, false, false]; x.ic.plan.rows[0]!.months = ['2027-01', '2027-03', '2027-05']; }),
      degis(t, (x) => { w(x).ev['q1'] = [false, false, true]; x.ic.plan.rows[0]!.months = ['2027-05', '2027-09']; }));
    expect(w(r.sonuc).ev['q1']).toEqual([true, false, true]);
    expect(r.sonuc.ic.plan.rows[0]?.months).toEqual(['2027-03', '2027-05', '2027-09']);
    expect(r.cakismalar).toEqual([]);
  });

  it('C16 ekran durumu ve türetilen alanlar çakışma açmaz; değişiklik zamanı en yenisidir', () => {
    const t = P();
    const yaz = (n: number) => degis(t, (x) => { w(x).curQ = n; w(x).filter = `f${String(n)}`; w(x).quick = [String(n)]; w(x).wkAnchor = { ad: `2026-12-0${String(n)}` }; x.view = `v${String(n)}`; x.ic.cur = `r${String(n)}`; x.kys.tab = n === 1 ? 'yol' : 'blok'; x.updated = n; });
    const r = birlestirProfil(t, yaz(1), yaz(2));
    expect(r.cakismalar).toEqual([]);
    expect(r.sonuc.updated).toBe(2);
    expect(r.sonuc.ic.cur).toBe('r1');
  });
});

describe('birlestir: öz değerlendirme turu ve iç denetim', () => {
  it('T1 iki ayrı tur karışmaz: önce kaydedilen tur kalır, ötekinin cevapları gösterilir', () => {
    const t = P();
    const r = birlestirProfil(t,
      degis(t, (x) => { w(x).oz.cur = { ...tur('t1'), items: { q1: { v: '1', n: 'a' } } }; }),
      degis(t, (x) => { w(x).oz.cur = { ...tur('t2'), items: { q2: { v: '3', n: '' } } }; }));
    expect(w(r.sonuc).oz.cur).toEqual({ ...tur('t2'), items: { q2: { v: '3', n: '' } } });
    expect(r.cakismalar.map((c) => c.tur)).toEqual(['kapandi']);
  });

  it('T2 biten ya da iptal edilen tur geç gelen cevapla geri açılmaz; cevap gösterilir', () => {
    const t = P((x) => { w(x).oz.cur = tur('t1'); });
    const biten = degis(t, (x) => { w(x).oz.cur = null; w(x).oz.rounds.push({ id: 't1', date: '2026-12-01', by: '', kind: 'rot', items: { q1: { v: '2', n: '', pv: '' } } }); });
    const gec = degis(t, (x) => { w(x).oz.cur!.items['q2'] = { v: '3', n: 'geç' }; });
    const r = birlestirProfil(t, gec, biten);
    expect(w(r.sonuc).oz.cur).toBeNull();
    expect(w(r.sonuc).oz.rounds).toHaveLength(1);
    expect(r.cakismalar).toMatchObject([{ tur: 'kapandi', parcalar: [{ benim: { v: '3', n: 'geç' } }] }]);
  });

  it('turu bu ekran bitirirken ötekinin kaydettiği cevap biten tura girer', () => {
    const t = P((x) => { w(x).oz.cur = tur('t1'); });
    const biten = degis(t, (x) => { w(x).oz.cur = null; w(x).ans['q1'] = '2'; w(x).oz.rounds.push({ id: 't1', date: '2026-12-01', by: '', kind: 'rot', items: { q1: { v: '2', n: '', pv: '' } } }); });
    const r = birlestirProfil(t, biten, degis(t, (x) => { w(x).oz.cur!.items['q2'] = { v: '3', n: 'önce' }; }));
    expect(w(r.sonuc).oz.cur).toBeNull();
    expect(w(r.sonuc).oz.rounds[0]?.items['q2']).toEqual({ v: '3', n: 'önce', pv: '' });
    expect(w(r.sonuc).ans).toEqual({ q1: '2', q2: '3' });
  });

  it('tur iptal edilirken öteki o tura cevap yazdıysa tur kalır ve sorulur; "Yine de iptal et" yalnız o turu kapatır', () => {
    const t = depo({ p1: P((x) => { w(x).oz.cur = tur('t1'); }) });
    const yap = (f: (x: Profil) => void): Depo => ({ ...t, data: { p1: degis(t.data['p1']!, f) } });
    const iptal = yap((x) => { w(x).oz.cur = null; });
    const yazan = yap((x) => { w(x).oz.cur!.items['q2'] = { v: '3', n: 'önce' }; });
    const r = birlestirDepo(t, iptal, yazan);
    expect(w(r.sonuc.data['p1']!).oz.cur?.items['q2']).toEqual({ v: '3', n: 'önce' });
    expect(r.cakismalar).toMatchObject([{ tur: 'silinmedi', acikTur: 't1', parcalar: [{ yol: ['data', 'p1', 'pw', 'iso9001', 'oz', 'cur'], benim: null }] }]);
    const c = r.cakismalar[0]!;
    expect([yazilabilirMi(r.sonuc, c), cakismaKapandiMi(r.sonuc, c)]).toEqual([true, false]);
    expect(w(cakismayiYaz(r.sonuc, c).data['p1']!).oz.cur).toBeNull();
    const yeniTur = yap((x) => { w(x).oz.cur = tur('t2'); });
    expect([yazilabilirMi(yeniTur, c), w(cakismayiYaz(yeniTur, c).data['p1']!).oz.cur?.id]).toEqual([false, 't2']);
    expect(cakismaKapandiMi(iptal, c)).toBe(true);
    // Öteki tura dokunmadıysa ya da turdaki cevap bu ekranın kaybolan yazmasıysa iptal geçer.
    for (const s of [birlestirDepo(t, iptal, yap((x) => { w(x).ans['q1'] = '1'; })), birlestirDepo(t, iptal, yazan, yazan)]) {
      expect([w(s.sonuc.data['p1']!).oz.cur, s.cakismalar]).toEqual([null, []]);
    }
  });

  it('kapatılan turun yerine başlatılan yeni tur kaybolmaz', () => {
    const t = P((x) => { w(x).oz.cur = tur('t1'); });
    const bitir = (x: Profil) => { w(x).oz.cur = null; w(x).oz.rounds.push({ id: 't1', date: '2026-12-01', by: '', kind: 'rot', items: { q1: { v: '2', n: '', pv: '' } } }); };
    const yeni = { ...tur('t2'), items: { q1: { v: '1' as const, n: 'yeni' } } };
    const oteki = birlestirProfil(t, degis(t, (x) => { w(x).oz.cur = null; }), degis(t, (x) => { bitir(x); w(x).oz.cur = yeni; }));
    expect([w(oteki.sonuc).oz.cur, oteki.cakismalar]).toEqual([yeni, []]);
    const ben = birlestirProfil(t, degis(t, (x) => { bitir(x); w(x).oz.cur = yeni; }), degis(t, (x) => { w(x).oz.cur!.items['q2'] = { v: '3', n: 'önce' }; }));
    expect([w(ben.sonuc).oz.cur, ben.cakismalar]).toEqual([yeni, []]);
    expect(w(ben.sonuc).oz.rounds[0]?.items['q2']).toMatchObject({ v: '3', n: 'önce' });
  });

  it('aynı yürütmeyi iki kişi bitirirse takvimde tek kayıt olur; bulgular iki kişinin cevaplarını kapsar', () => {
    const t = P((x) => { x.ic.runs = [yurutme('r1')]; });
    const bitir = (k: number) => degis(t, (x) => { const r = x.ic.runs[0]!; r.items[k]!.r = 'M'; icBitir(x, r); });
    const r = birlestirProfil(t, bitir(0), bitir(1));
    const ana = r.sonuc.audits.filter((a) => a.kind === 'audit');
    expect(ana).toHaveLength(1);
    expect(r.sonuc.ic.runs[0]?.audId).toBe(ana[0]?.id);
    expect(ana[0]?.res).toMatchObject({ major: 2 });
    expect(r.sonuc.audits.filter((a) => a.sub === 'ncr')).toHaveLength(1);
    expect(r.cakismalar).toEqual([]);
  });

  it('biten yürütmeye geç gelen cevap raporu değiştirmez, gösterilir', () => {
    const t = P((x) => { x.ic.runs = [yurutme('r1')]; });
    const biten = degis(t, (x) => { icBitir(x, x.ic.runs[0]!); });
    const r = birlestirProfil(t, degis(t, (x) => { x.ic.runs[0]!.items[2]!.r = 'm'; }), biten);
    expect(r.sonuc.ic.runs[0]).toEqual(biten.ic.runs[0]);
    expect(r.cakismalar.map((c) => c.tur)).toEqual(['kapandi']);
  });
});

describe('birlestir: profil listesi', () => {
  it('T4 silinen profil geri gelmez, cevap gösterilir; açık firma değişmez', () => {
    const t = depo({ p1: P(), p2: P() });
    const yazan: Depo = { ...t, active: 'p2', data: { p1: t.data['p1']!, p2: degis(t.data['p2']!, (x) => { w(x).ans['q1'] = '1'; }) } };
    const r = birlestirDepo(t, yazan, depo({ p1: t.data['p1']! }));
    expect([r.sonuc.order, Object.keys(r.sonuc.data), r.sonuc.active]).toEqual([['p1'], ['p1'], 'p1']);
    expect(r.cakismalar.map((c) => c.tur)).toEqual(['kapandi']);
    const acik = birlestirDepo(t, yazan, { ...t, active: 'p1', lastBackup: 5 });
    expect(acik.sonuc.active).toBe('p2');
    expect(acik.cakismalar).toEqual([]);
  });

  it('C12 cevabı kaybolan yazma sunucuya vardıysa kendi eski değeriyle çakışmaz', () => {
    const t = depo({ p1: P() });
    const yaz = (n: string): Depo => depo({ p1: degis(t.data['p1']!, (x) => { w(x).notes['q1'] = n; }) });
    const r = birlestirDepo(t, yaz('uzun not'), yaz('uzun'), yaz('uzun'));
    expect(w(r.sonuc.data['p1']!).notes['q1']).toBe('uzun not');
    expect(r.cakismalar).toEqual([]);
    expect(birlestirDepo(t, yaz('uzun not'), yaz('başkası'), yaz('uzun')).cakismalar).toHaveLength(1);
  });

  it('C20 üç yazar art arda birleşir', () => {
    const t = depo({ p1: P() });
    const yaz = (q: string): Depo => depo({ p1: degis(t.data['p1']!, (x) => { w(x).ans[q] = '2'; }) });
    const iki = birlestirDepo(t, yaz('q2'), yaz('q1')).sonuc;
    expect(w(birlestirDepo(t, yaz('q3'), iki).sonuc.data['p1']!).ans).toEqual({ q1: '2', q2: '2', q3: '2' });
  });
});

describe('birlestir: sayılar ve seçim', () => {
  it('iki kişinin bulguları birleşince sayılar ve DÖF son günü listeden yeniden kurulur', () => {
    const t = P((x) => { x.audits = [{ ...denetim('d1'), status: 'done' }]; });
    const sonuc = (lvl: 'major' | 'minor', m: string) => degis(t, (x) => { const r = x.audits[0]!.res; r.items = [{ lvl, g: '', c: '', t: m }]; r[lvl] = 1; });
    const r = birlestirProfil(t, sonuc('minor', 'bir'), sonuc('minor', 'iki'));
    expect(r.sonuc.audits[0]?.res).toMatchObject({ major: 0, minor: 2 });
    expect(r.sonuc.audits.filter((x) => x.sub === 'ncr').map((x) => x.note)).toEqual(['2 uygunsuzluk']);
    expect(r.cakismalar).toEqual([]);
  });

  it('iki kişi aynı denetime aynı bulguyu yazarsa tek DÖF son günü kalır', () => {
    const t = P((x) => { x.audits = [{ ...denetim('d1'), status: 'done' }]; });
    const yaz = () => degis(t, (x) => { const a = x.audits[0]!; a.res.items = [{ lvl: 'minor', g: '', c: '', t: 'aynı' }]; a.res.minor = 1; dofSonGunuEsitle(a, x); });
    const [a, o] = [yaz(), yaz()];
    expect(a.audits[1]?.id).not.toBe(o.audits[1]?.id);
    const r = birlestirProfil(t, a, o);
    expect(r.sonuc.audits.map((x) => x.id)).toEqual(['d1', o.audits[1]?.id]);
    expect(r.cakismalar).toEqual([]);
  });

  it('silinen firmaya yazılanlar tek tek gösterilir, kayda yazılamaz', () => {
    const t = depo({ p1: P(), p2: P() });
    const yazan = { ...t, data: { ...t.data, p2: degis(t.data['p2']!, (x) => { w(x).ans['q1'] = '1'; w(x).notes['q2'] = 'n'; x.updated = 9; }) } };
    const r = birlestirDepo(t, yazan, depo({ p1: t.data['p1']! }));
    expect(r.cakismalar.map((c) => c.parcalar[0]?.benim)).toEqual(['1', 'n']);
    expect(r.cakismalar.some((c) => yazilabilirMi(r.sonuc, c))).toBe(false);
  });

  it('"Benimkini yaz" puanı ve notunu birlikte yazar, başka yere dokunmaz', () => {
    const t = depo({ p1: P() });
    const puan = (v: '0' | '3', n?: string) => depo({ p1: degis(t.data['p1']!, (x) => { w(x).ans['q1'] = v; if (n) w(x).notes['q1'] = n; }) });
    const r = birlestirDepo(t, puan('0', 'kanıt yok'), puan('3'));
    const c = r.cakismalar[0]!;
    const guncel = degis(r.sonuc.data['p1']!, (x) => { w(x).ans['q2'] = '2'; });
    const son = cakismayiYaz({ ...r.sonuc, data: { p1: guncel } }, c);
    expect([w(son.data['p1']!).ans, w(son.data['p1']!).notes]).toEqual([{ q1: '0', q2: '2' }, { q1: 'kanıt yok' }]);
    expect([cakismaKapandiMi(r.sonuc, c), cakismaKapandiMi(son, c)]).toEqual([false, true]);
  });

  it('açık tur sonradan değiştiyse eski turun cevabı yeni tura yazılmaz', () => {
    const t = depo({ p1: P((x) => { w(x).oz.cur = tur('t1'); }) });
    const yaz = (v: '0' | '3') => depo({ p1: degis(t.data['p1']!, (x) => { w(x).oz.cur!.items['q1'] = { v, n: '' }; }) });
    const r = birlestirDepo(t, yaz('0'), yaz('3'));
    expect(yazilabilirMi(r.sonuc, r.cakismalar[0]!)).toBe(true);
    const yeniTur = depo({ p1: degis(r.sonuc.data['p1']!, (x) => { w(x).oz.cur = tur('t2'); }) });
    expect(yazilabilirMi(yeniTur, r.cakismalar[0]!)).toBe(false);
    expect(cakismayiYaz(yeniTur, r.cakismalar[0]!)).toEqual(yeniTur);
  });

  it('"Yine de sil" denetime bağlı son günü de siler; bitmiş yürütmeye yazılan cevap takvimdeki sonucu günceller', () => {
    const alt = yeniDenetim({ id: 's1', kind: 'deadline', sub: 'docs', parent: 'd1', date: '2027-02-01' });
    const t = depo({ p1: P((x) => { x.audits = [denetim('d1'), alt]; }) });
    const r = birlestirDepo(t, depo({ p1: degis(t.data['p1']!, (x) => { x.audits = []; }) }), depo({ p1: degis(t.data['p1']!, (x) => { x.audits[0]!.note = 'n'; }) }));
    expect(cakismayiYaz(r.sonuc, r.cakismalar.find((c) => c.tur === 'silinmedi')!).data['p1']!.audits).toEqual([]);
    const i = depo({ p1: P((x) => { x.ic.runs = [yurutme('r1')]; }) });
    const bitir = (v: 'M' | 'u') => depo({ p1: degis(i.data['p1']!, (x) => { const y = x.ic.runs[0]!; y.items[0]!.r = v; icBitir(x, y); }) });
    const b = birlestirDepo(i, bitir('M'), bitir('u'));
    expect(b.sonuc.data['p1']!.audits[0]?.res.major).toBe(0);
    expect(cakismayiYaz(b.sonuc, b.cakismalar[0]!).data['p1']!.audits[0]?.res.major).toBe(1);
  });
});

// Kararlı üreteç: aynı tohum aynı hâlleri verir.
const uretec = (tohum: number) => { let s = tohum; return (n: number) => { s = (s * 1103515245 + 12345) % 2147483648; return s % n; }; };
const rastgele = (p: Profil, r: (n: number) => number): Profil => degis(p, (x) => {
  for (let i = 0; i < 6; i++) {
    const q = `q${String(r(4))}`;
    const id = `d${String(r(5))}`;
    [
      () => { w(x).ans[q] = String(r(4)) as '0'; }, () => { delete w(x).ans[q]; }, () => { w(x).notes[q] = `n${String(r(3))}`; },
      () => { x.audits = x.audits.filter((a) => a.id !== id); }, () => { if (!x.audits.some((a) => a.id === id)) x.audits.push(denetim(id)); },
      () => { const a = x.audits.find((y) => y.id === id); if (a) a.note = `m${String(r(3))}`; },
      () => { const a = x.audits[0]; if (a) a.res.items.push({ lvl: 'obs', g: '', c: '', t: `b${String(r(4))}` }); },
      () => { w(x).oz.cur = r(2) ? tur(`t${String(r(2))}`) : null; }, () => { w(x).ev[q] = [r(2) === 1, r(2) === 1]; },
      () => { const y = x.ic.runs[0]; if (y && !y.done) y.items[r(3)]!.r = r(2) ? 'M' : 'u'; }, () => { const y = x.ic.runs[0]; if (y && !y.done) icBitir(x, y); },
    ][r(11)]?.();
  }
});

describe('birlestir: değişmezler (200 rastgele üçlü)', () => {
  it('tek taraf değiştiyse o taraf; aynı değişiklikte çakışma yok; girdiler değişmez; sonuç okununca aynı kalır; yön değişince çakışan alanlar aynı', () => {
    for (let i = 1; i <= 200; i++) {
      const r = uretec(i);
      const temel = rastgele(P((x) => { x.ic.runs = [yurutme('r1')]; x.audits = [denetim('d0'), denetim('d1')]; }), r);
      const [a, b] = [rastgele(temel, r), rastgele(temel, r)];
      const once = JSON.stringify([temel, a, b]);
      const [T, A, B] = [depo({ p: temel }), depo({ p: a }), depo({ p: b })];
      expect(birlestirDepo(T, A, T)).toEqual({ sonuc: A, cakismalar: [] });
      expect(birlestirDepo(T, T, B)).toEqual({ sonuc: B, cakismalar: [] });
      expect(birlestirDepo(T, A, A)).toEqual({ sonuc: A, cakismalar: [] });
      const ab = birlestirDepo(T, A, B);
      const ba = birlestirDepo(T, B, A);
      expect(JSON.stringify([temel, a, b])).toBe(once);
      expect(depoOku(depoMetni(ab.sonuc))).toEqual(ab.sonuc);
      const alanlar = (x: typeof ab) => x.cakismalar.filter((c) => c.tur === 'alan' && c.parcalar[0]?.yol.includes('ans')).map((c) => c.anahtar).sort();
      expect(alanlar(ab)).toEqual(alanlar(ba));
      const kimlikler = ab.sonuc.data['p']!.audits.map((x) => x.id);
      expect(new Set(kimlikler).size).toBe(kimlikler.length);
    }
  });
});

describe('yol', () => {
  it('yazar, siler; üstü silinmiş yola yazmaz', () => {
    const p = P((x) => { x.audits = [denetim('d1')]; });
    expect(yolaYaz(p, ['audits', '#d1', 'note'], 'x')).toBe(true);
    expect(yoldanOku(p, ['audits', '#d1', 'note'])).toBe('x');
    expect(yolaYaz(p, ['audits', '#yok', 'note'], 'x')).toBe(false);
    expect(yolaYaz(p, ['audits', '#d1'], undefined)).toBe(true);
    expect(p.audits).toEqual([]);
  });
});
