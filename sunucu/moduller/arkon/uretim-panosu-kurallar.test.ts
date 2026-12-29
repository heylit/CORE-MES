import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ARKON_SEKME_KAPILARI } from '#paylasilan/arkon-sekmeleri.ts';
import type { KaynakHedefi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import type { MakineBolumu, SapmaBolumu } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { PANO_MAKINE_DURUMLARI, uretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { panoOzeti } from '#paylasilan/uretim-hedefi.ts';
import { acilanPaketler, terminaldeMi } from './kurallar.ts';
import {
  acikCagrilar, bakimBolumuKur, bolumAcikMi, gonderimOzeti, hazirlikSay, isDikkati, isPaketDurumu, isSirasi, istasyonDikkati, kaydinYeri, makineDikkati, makineDurumu, plansizDurusTopla, sapmaBolumuKur, siradakiPlanliDurus,
  type DurumGirdisi, type PanoYerleri,
} from './uretim-panosu-kurallar.ts';

const SIMDI = Date.parse('2026-03-10T08:00:00Z');
const an = (dk: number): string => new Date(SIMDI + dk * 60_000).toISOString();
const yerler: PanoYerleri = {
  istasyonlar: new Map([['ORN-I1', 1], ['ORN-I2', 2]]),
  makineler: new Map([['ORN-M1', { id: 11, istasyonId: 1 }], ['ORN-M2', { id: 21, istasyonId: 2 }], ['ORN-M3', { id: 22, istasyonId: 2 }]]),
  istasyonMakineleri: new Map([[1, [11]], [2, [21, 22]]]),
};
const durumlar = (ek: Partial<MakineBolumu['durumlar'][number]>[]): MakineBolumu['durumlar'] =>
  ek.map((x, i) => ({ makineId: i + 1, durum: 'is-yok', isEmriId: null, neden: null, beri: null, hal: 'calisir', planliDurus: null, bugunHatali: 0, ...x }));
const oran = { oee: null, kullanilabilirlik: null, performans: null, kalite: null };
const makine = (d: Partial<MakineBolumu['durumlar'][number]>[], cagrilar: MakineBolumu['cagrilar'] = []): MakineBolumu => ({ durumlar: durumlar(d), oee: { tesis: oran, vardiyasiz: 0, makineler: [] }, cagrilar, plansizDuruslar: [] });
const olay = (ek: Partial<SapmaBolumu['olaylar'][number]>): SapmaBolumu['olaylar'][number] => ({
  id: 1, tur: 'gec-giris', isEmriId: 5, uretimEmriId: 1, emirNo: 'ORN-1', opNo: 10, istasyon: null, kaynak: null, planAni: null, tabanAni: null, tabanDakika: null, gercekAni: null,
  dakika: 10, kokOlayId: null, acilis: an(-60), kapanis: null, ...ek,
});
const eksikIs = (ek: Partial<SapmaBolumu['eksikIsler'][number]>): SapmaBolumu['eksikIsler'][number] => ({
  id: 1, tur: 'yarim-is', konu: 'is_emri', isEmriId: 5, uretimEmriId: 1, emirNo: 'ORN-1', opNo: 10, istasyon: null, kaynak: null, deger: 40, kalanAdet: null, planaGore: false,
  dayanakAni: null, nedenler: [], acilis: an(-60), kapanis: null, ...ek,
});
const kaynak = (ek: Partial<KaynakHedefi>): KaynakHedefi => ({
  tur: 'makine', id: 1, kod: 'ORN-M1', ad: 'ORN', istasyon: null, isMerkeziId: null, vardiya: null, vardiyaDk: null, planlanan: 10, kesin: null, yapilan: 4, planaGore: null, doluluk: null,
  makineler: [], isler: [], neden: null, ...ek,
});
const pay = (isEmriId: number, planlanan: number | null, yapilan: number, ek: Partial<KaynakHedefi['isler'][number]> = {}): KaynakHedefi['isler'][number] => ({
  isEmriId, emirNo: 'ORN-1', parcaNo: null, parcaAd: null, opNo: 10, opAd: 'Freze', planBaslangic: null, planBitis: null, durum: 'calisiyor', baslama: null,
  planlanan, kesin: null, yapilan, planaGore: null, planDisi: false, neden: null, ...ek,
});

describe('üretim panosu: bölüm kapıları', () => {
  const bolumler = (islem: string): string[] => (['pano', 'sapma', 'hazirlik', 'bakim'] as const).filter((b) => bolumAcikMi(b, [islem]));
  test('her rol yalnız bugünkü sekmelerinin bölümünü görür', () => {
    assert.deepEqual(bolumler('arkon.planlama'), ['pano', 'sapma', 'hazirlik']);
    assert.deepEqual(bolumler('arkon.hazirlik'), ['pano', 'sapma', 'hazirlik']);
    assert.deepEqual(bolumler('arkon.amir'), ['pano', 'sapma', 'bakim']);
    assert.deepEqual(bolumler('arkon.bakim'), ['pano', 'bakim']);
    assert.deepEqual(bolumler('arkon.kalite'), ['pano']);
    assert.deepEqual(bolumler('arkon.yonetici'), ['pano', 'sapma', 'hazirlik', 'bakim']);
    assert.deepEqual(bolumler('arkon.operator'), []);
    assert.deepEqual(bolumler('uretim-emirleri.hazirlik-muaf'), ['hazirlik']);
    assert.deepEqual(bolumler('sayfa.kuyruk'), []);
  });
  test('ucun kapısını geçen her işlem Pano bölümünü açar', () => {
    for (const i of [ARKON_SEKME_KAPILARI.pano.islem, ...ARKON_SEKME_KAPILARI.pano.veya]) assert.equal(bolumAcikMi('pano', [i]), true, i);
  });
});

describe('üretim panosu: makine durumu', () => {
  const bos: DurumGirdisi = { acikIs: null, isler: [], planliNeden: () => false, hazirlikDurusBasi: () => null, sonBitis: null, planliDurus: null, ariza: null, bakim: null, tezgahCalisiyor: false, vardiyaDisi: false, simdi: SIMDI };
  const durum = (ek: Partial<DurumGirdisi>) => makineDurumu({ ...bos, ...ek });
  const is = (isEmriId: number, d: DurumGirdisi['isler'][number]['durum'], bekleme: string | null = null) => ({ isEmriId, durum: d, bekleme });
  const acikIs = { isEmriId: 7, baslama: an(-120) };
  const sonBitis = an(-30);

  test('açık kullanım çalışıyor demektir ve bu makinede başladığı andan beri sürer', () => {
    assert.deepEqual(durum({ acikIs, isler: [is(7, 'calisiyor')] }), { durum: 'calisiyor', isEmriId: 7, neden: null, beri: an(-120) });
  });
  test('durdurulan iş nedenini ve son kullanımın bitişini verir; planlı neden plansız duruşa sayılmaz', () => {
    const isler = [is(8, 'durakli'), is(7, 'durdu', 'ORN takım bekliyor')];
    assert.deepEqual(durum({ isler, sonBitis }), { durum: 'durdu', isEmriId: 7, neden: 'ORN takım bekliyor', beri: an(-30) });
    assert.equal(durum({ isler, sonBitis, planliNeden: (id) => id === 7 }).durum, 'planli-durus');
    assert.equal(durum({ isler: [is(8, 'durakli')] }).durum, 'durakli');
  });
  test('iş yoksa "iş yok"; hiç kullanım yoksa süre bilinmez', () => {
    assert.deepEqual(durum({ isler: [is(9, 'bekliyor')] }), { durum: 'is-yok', isEmriId: null, neden: null, beri: null });
  });
  test('5344: hazırlıkta duran işin duruşu kendi başından sürer, makinenin önceki işinin bitişinden değil; süren iş önündedir', () => {
    const g = { isler: [is(7, 'durdu', 'Hazırlıkta: ORN takım')], sonBitis, hazirlikDurusBasi: (id: number) => (id === 7 ? an(-12) : null) };
    assert.deepEqual(durum(g), { durum: 'durdu', isEmriId: 7, neden: 'Hazırlıkta: ORN takım', beri: an(-12) });
    assert.deepEqual(durum({ ...g, planliNeden: () => true }), { durum: 'planli-durus', isEmriId: 7, neden: 'Hazırlıkta: ORN takım', beri: an(-12) });
    assert.equal(durum({ ...g, acikIs: { isEmriId: 8, baslama: an(-5) } }).durum, 'calisiyor');
    assert.equal(durum({ ...g, sonBitis: an(-4) }).beri, an(-4), 'araya giren iş bitince süre onun bitişinden sayılır');
    assert.equal(durum({ ...g, sonBitis: null }).beri, an(-12));
  });
  test('süren planlı duruş durur makineyi planlı yapar, çalışanı değiştirmez; başlamamış duruş durumu değiştirmez', () => {
    const suren = { baslik: 'ORN temizlik', baslangic: an(-10), bitis: an(20) };
    assert.deepEqual(durum({ planliDurus: suren }), { durum: 'planli-durus', isEmriId: null, neden: 'ORN temizlik', beri: an(-10) });
    assert.equal(durum({ planliDurus: suren, acikIs }).durum, 'calisiyor');
    assert.equal(durum({ planliDurus: { ...suren, baslangic: an(5) } }).durum, 'is-yok');
  });
  test('5338: arıza bütün hâllerin önündedir, süresi arızanındır, içeriği yazılmaz; makinedeki iş görünür', () => {
    const ariza = { beri: an(-5) };
    assert.deepEqual(durum({ ariza, acikIs, planliDurus: { baslik: 'ORN', baslangic: an(-10), bitis: an(20) } }), { durum: 'ariza', isEmriId: 7, neden: null, beri: an(-5) });
    assert.deepEqual(durum({ ariza, isler: [is(8, 'durdu', 'ORN neden')], sonBitis }), { durum: 'ariza', isEmriId: 8, neden: null, beri: an(-5) });
  });
  // Bağımsız yazılmış beklenti tablosu: girdilerin bütün birleşimlerinde sıradaki ilk uyan hâl çıkar.
  test('5338: dokuz hâl, girdilerin bütün birleşimlerinde kuralın sırasıyla', () => {
    const suren = { baslik: 'ORN bakım', baslangic: an(-10), bitis: an(20) };
    const gorulen = new Set<string>();
    for (let n = 0; n < 2 ** 8; n++) {
      const v = (b: number): boolean => (n & (1 << b)) !== 0;
      const [ariza, acik, planda, planliIs, bakim, durdu, durakli, tezgah] = [0, 1, 2, 3, 4, 5, 6, 7].map(v) as [boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean];
      for (const vardiyaDisi of [false, true]) {
        const beklenen = ariza ? 'ariza' : acik ? 'calisiyor' : planda || (durdu && planliIs) ? 'planli-durus' : bakim ? 'bakim' : durdu ? 'durdu' : durakli ? 'durakli'
          : tezgah ? 'kayitsiz' : vardiyaDisi ? 'vardiya-disi' : 'is-yok';
        const g: Partial<DurumGirdisi> = {
          ariza: ariza ? { beri: null } : null, acikIs: acik ? acikIs : null, planliDurus: planda ? suren : null, planliNeden: () => planliIs, bakim: bakim ? { beri: null } : null,
          isler: [...(durakli ? [is(8, 'durakli')] : []), ...(durdu ? [is(9, 'durdu')] : []), is(10, 'bekliyor')], tezgahCalisiyor: tezgah, vardiyaDisi,
        };
        assert.equal(durum(g).durum, beklenen, JSON.stringify({ ariza, acik, planda, planliIs, bakim, durdu, durakli, tezgah, vardiyaDisi }));
        gorulen.add(beklenen);
      }
    }
    assert.deepEqual([...gorulen].sort(), [...PANO_MAKINE_DURUMLARI].sort());
  });
  test('sıradaki planlı duruş: biten ve bir günden uzak olan gelmez, tesis saati ana çevrilir', () => {
    const d = (baslik: string, bas: string, bit: string) => ({ baslik, bas, bit });
    assert.equal(siradakiPlanliDurus([d('biten', '2026-03-10 09:00', '2026-03-10 11:00'), d('uzak', '2026-03-11 12:00', '2026-03-11 13:00')], SIMDI), null);
    assert.deepEqual(
      siradakiPlanliDurus([d('sonra', '2026-03-10 15:00', '2026-03-10 15:30'), d('gece', '2026-03-09 23:00', '2026-03-10 11:30')], SIMDI),
      { baslik: 'gece', baslangic: '2026-03-09T20:00:00.000Z', bitis: '2026-03-10T08:30:00.000Z' });
  });
});

describe('üretim panosu: çağrı, bakım, sapma, hazırlık', () => {
  test('kaydın yeri: makine kodu, yoksa istasyonun tek makinesi; birden çoksa makine bilinmez', () => {
    assert.deepEqual(kaydinYeri(yerler, 'ORN-I2', 'ORN-M3'), { istasyonId: 2, makineId: 22 });
    assert.deepEqual(kaydinYeri(yerler, 'ORN-I1', null), { istasyonId: 1, makineId: 11 });
    assert.deepEqual(kaydinYeri(yerler, 'ORN-I2', ''), { istasyonId: 2, makineId: null });
    assert.deepEqual(kaydinYeri(yerler, 'ORN-YOK', undefined), { istasyonId: null, makineId: null });
  });
  test('açık çağrı: kapanan, iptal edilen, açılışı görülmeyen ve 12 saati geçen gelmez; eski önce', () => {
    const k = (callId: string, phase: string, dk: number) => ({ callId, phase, at: SIMDI + dk * 60_000, team: 'bakim', machine: 'ORN-I1', userName: 'ORN kişi' });
    const l = acikCagrilar([
      k('yeni', 'open', -5), k('eski', 'open', -90), k('eski', 'ack', -80), k('eski', 'esc', -60), k('biten', 'open', -50), k('biten', 'done', -40),
      k('iptal', 'open', -50), k('iptal', 'cancel', -40), k('acilissiz', 'ack', -10), k('bayat', 'open', -12 * 60),
    ], yerler, SIMDI);
    assert.deepEqual(l.map((c) => [c.id, c.makineId, c.ustlenildi, c.yukseltildi]), [['eski', 11, true, true], ['yeni', 11, false, false]]);
    const temel = [{ ...k('yeni', 'open', -5), note: 'Takım kırıldı' }];
    assert.deepEqual(acikCagrilar([{ ...k('yeni', 'msg', -6), note: 'Acil' }, ...temel, { ...k('yeni', 'msg', -1), note: 'Acil' }], yerler, SIMDI), acikCagrilar(temel, yerler, SIMDI), '4876: mesaj çağrının hâlini ve notunu değiştirmez');
  });
  test('bakım: kapanan arıza ve kapalı plan gelmez; hiç yapılmamış plan gecikmiştir ve tarihi yazılmaz', () => {
    const gun = 86_400_000;
    const b = (kimlik: string, govde: object) => ({ kimlik, govde });
    const c = bakimBolumuKur([
      b('a1', { type: 'ariza', status: 'open', st: 'ORN-I1', title: 'ORN basınç', openedAt: SIMDI - 1000 }), b('a2', { type: 'ariza', status: 'done', st: 'ORN-I1', title: 'x' }),
      b('p1', { type: 'plan', mc: 'ORN-M2', title: 'gecikti', everyDays: 10, lastAt: SIMDI - 12 * gun }), b('p2', { type: 'plan', mc: 'ORN-M2', title: 'yaklasti', everyDays: 10, lastAt: SIMDI - 5 * gun }),
      b('p3', { type: 'plan', mc: 'ORN-M3', title: 'var', everyDays: 30, lastAt: SIMDI }), b('p4', { type: 'plan', mc: 'ORN-M3', title: 'yapilmamis', everyDays: 30 }),
      b('p5', { type: 'plan', mc: 'ORN-M3', title: 'kapali', everyDays: 1, active: false }), b('k', { type: 'pm', mc: 'ORN-M3', title: 'yapilan', at: SIMDI }),
    ], yerler, SIMDI);
    assert.deepEqual(c.arizalar.map((a) => [a.id, a.makineId, a.baslik]), [['a1', 11, 'ORN basınç']]);
    assert.deepEqual(c.planlar.map((p) => [p.id, p.durum, p.kalanGun]).sort(), [['p1', 'gecikti', -2], ['p2', 'yaklasti', 5], ['p3', 'var', 30], ['p4', 'gecikti', null]]);
  });
  test('sapma: iş başına en çok dakikalı açık olay; başka birimli olay dakika yazmaz, kapanan sayılmaz', () => {
    const s = sapmaBolumuKur(
      [olay({}), olay({ id: 2, tur: 'sure-asimi', dakika: 55 }), olay({ id: 3, isEmriId: 6, kapanis: an(-1) })],
      [eksikIs({}), eksikIs({ id: 2, isEmriId: 7 }), eksikIs({ id: 3, tur: 'bayat-plan', isEmriId: null })],
    );
    assert.deepEqual(s.isler, [{ isEmriId: 5, tur: 'sure-asimi', dakika: 55, olay: 3 }, { isEmriId: 7, tur: 'yarim-is', dakika: null, olay: 1 }]);
    assert.deepEqual([s.olaylar.length, s.eksikIsler.length], [2, 3]);
  });
  test('hazırlık: durduran maddenin eksiği eksik, öbürününki uyarı; gerekmeyen ve muaf paydaya girmez', () => {
    const say = (cnc: 'durdur' | 'sor' | 'gec') => hazirlikSay([
      ['cnc', { hal: 'eksik', etki: cnc }], ['malzeme', { hal: 'eksik', etki: 'gec' }], ['cizim', { hal: 'tamam', etki: 'durdur' }],
      ['aparat', { hal: 'gerekmez', etki: 'gec' }], ['makine', { hal: 'bilinmiyor', etki: 'gec' }], ['rota', { hal: 'muaf', etki: 'gec' }]]);
    const h = say('durdur');
    assert.deepEqual([h.eksik, h.uyari, h.tamam, h.gerekli], [1, 1, 1, 4]);
    // 4960: Uyarır ve Gerekçeyle geç başlatmayı durdurmaz.
    for (const e of ['gec', 'sor'] as const) assert.deepEqual([say(e).eksik, say(e).uyari], [0, 2]);
    assert.deepEqual(h.maddeler.slice(0, 2), [{ madde: 'cnc', hal: 'eksik' }, { madde: 'malzeme', hal: 'uyari' }]);
  });
});

describe('üretim panosu: sıra, dikkat ve özet', () => {
  const hazirlik = (ek: object) => ({ isler: [{ isEmriId: 5, maddeler: [], eksik: 0, uyari: 0, tamam: 0, gerekli: 0, paket: null, gonderilecek: null, uyariylaGitti: false, eksikleGitti: false, acikNot: 0, planlanmadi: false, kontrolPlani: null, ilkParca: null, ...ek }] });
  const sapma: SapmaBolumu = sapmaBolumuKur([olay({})], []);

  test('sıra: çalışan, kuyruk sırası, plan, termin; plansız iş sonda', () => {
    const i = (isEmriId: number, durum: 'calisiyor' | 'bekliyor', baslar: string | null, termin: string | null = null) => ({ isEmriId, durum, baslar, termin, emirNo: 'ORN-1', opNo: isEmriId });
    const l = [i(1, 'bekliyor', null), i(2, 'bekliyor', an(60)), i(3, 'bekliyor', an(10)), i(4, 'bekliyor', an(90)), i(5, 'calisiyor', null), i(6, 'bekliyor', null, '2026-03-20')];
    assert.deepEqual(l.sort(isSirasi(new Map([[4, 1]]))).map((x) => x.isEmriId), [5, 4, 3, 2, 6, 1]);
  });
  test('iş dikkati en ağırdan: sapma, eksik, uyarı, ilk parça', () => {
    assert.equal(isDikkati(5, { sapma, hazirlik: hazirlik({ eksik: 1 }) }), 'sapma');
    assert.equal(isDikkati(5, { sapma: null, hazirlik: hazirlik({ eksik: 1, uyari: 2 }) }), 'eksik');
    assert.equal(isDikkati(5, { sapma: null, hazirlik: hazirlik({ uyari: 2, ilkParca: 'bekliyor' }) }), 'uyari');
    assert.equal(isDikkati(5, { sapma: null, hazirlik: hazirlik({ ilkParca: 'bekliyor' }) }), 'ilk-parca');
    assert.equal(isDikkati(5, { sapma: null, hazirlik: null }), null);
  });
  test('makine dikkati en ağırdan: arıza, sapma, çağrı, bakım; kapalı bölüm iz bırakmaz', () => {
    const cagri = { id: 'c', ekip: 'kalite', istasyonId: 1, makineId: 1, acilis: an(-5), ustlenildi: false, yukseltildi: false, acan: null, ustlenen: null, not: null };
    const m = { id: 1, isler: [5] };
    const bakim = { arizalar: [], planlar: [{ id: 'p', makineId: 1, baslik: 'ORN', sonraki: null, kalanGun: null, durum: 'gecikti' as const }] };
    assert.equal(makineDikkati(m, { makine: makine([{ durum: 'ariza' }], [cagri]), sapma, bakim }), 'ariza');
    assert.equal(makineDikkati(m, { makine: makine([{}], [cagri]), sapma, bakim }), 'sapma');
    assert.equal(makineDikkati(m, { makine: makine([{}], [cagri]), sapma: null, bakim }), 'cagri');
    assert.equal(makineDikkati(m, { makine: makine([{}]), sapma: null, bakim }), 'bakim');
    assert.equal(makineDikkati(m, { makine: makine([{}]), sapma: null, bakim: null }), null);
  });
  test('makinesiz istasyonun dikkati yalnız istasyona yazılan kayıttan gelir; makineye yazılan sayılmaz', () => {
    const cagri = { id: 'c', ekip: 'kalite', istasyonId: 3, makineId: null, acilis: an(-5), ustlenildi: false, yukseltildi: false, acan: null, ustlenen: null, not: null };
    const ariza = { id: 'a', istasyonId: 3, makineId: null, baslik: 'ORN', acilis: null, acan: null, ustlenen: null };
    const i = { id: 3, isler: [5] };
    const bakim = { arizalar: [ariza], planlar: [] };
    assert.equal(istasyonDikkati(i, { makine: makine([], [cagri]), sapma, bakim }), 'ariza');
    assert.equal(istasyonDikkati(i, { makine: makine([], [cagri]), sapma, bakim: null }), 'sapma');
    assert.equal(istasyonDikkati(i, { makine: makine([], [cagri]), sapma: null, bakim: null }), 'cagri');
    assert.equal(istasyonDikkati(i, { makine: makine([], [{ ...cagri, makineId: 9 }]), sapma: null, bakim: null }), null);
    assert.equal(istasyonDikkati(i, { makine: null, sapma: null, bakim: null }), null);
  });
  test('özet: kapalı bölümün kutusu null; hedef yalnız makinelerden, hedefi olmayan makine sıfır sayılmaz', () => {
    assert.deepEqual(panoOzeti({ makine: null, hedef: null, sapma: null, hazirlik: null, bakim: null }), { makine: null, hedef: null, sapma: null, hazirlik: null, bakim: null });
    const o = panoOzeti({
      makine: makine([{ durum: 'calisiyor' }, { durum: 'durdu' }, { durum: 'ariza', hal: 'ariza' }, { durum: 'planli-durus' }, {}]), sapma, bakim: null, hazirlik: hazirlik({ uyari: 1 }),
      hedef: { kaynaklar: [kaynak({ isler: [pay(5, 10, 4)] }), kaynak({ id: 2, isler: [pay(6, null, 1)] }), kaynak({ tur: 'kisi', id: 3, isler: [pay(5, 10, 4)] })] },
    });
    assert.deepEqual(o.makine, { toplam: 5, calisiyor: 1, plansizDurus: 1, planliDurus: 1, acikCagri: 0, yukseltilenCagri: 0, arizali: 1 });
    assert.deepEqual([o.hedef, o.sapma, o.hazirlik, o.bakim], [{ planlanan: 10, yapilan: 4, planDisi: 0, hedefsiz: 1 }, { is: 1, olay: 1 }, { eksikIs: 0, uyariliIs: 1 }, null]);
    assert.deepEqual(panoOzeti({ makine: null, sapma: null, bakim: null, hazirlik: null, hedef: { kaynaklar: [kaynak({ planlanan: null, yapilan: 0 })] } }).hedef, { planlanan: null, yapilan: 0, planDisi: 0, hedefsiz: 0 });
  });
  test('günün neti eksiye düşse de özet cevap şemasından geçer', () => {
    const o = panoOzeti({ makine: null, sapma: null, bakim: null, hazirlik: null, hedef: { kaynaklar: [kaynak({ isler: [pay(5, 10, 1)] }), kaynak({ id: 2, isler: [pay(6, 10, -3)] })] } });
    assert.equal(uretimPanosuCevabi.shape.ozet.parse(o).hedef?.yapilan, -2);
  });
});

describe('üretim panosu: plansız duruş süresi', () => {
  const m = (bas: number, bit: number) => ({ bas: SIMDI + bas * 60_000, bit: SIMDI + bit * 60_000 });
  const d = (istasyonId: number, bas: number, bit: number) => ({ istasyonId, ...m(bas, bit) });
  test('yalnız vardiya içi sayılır, üst üste binen duruş bir kez; vardiyası bilinmeyen ya da duruşu vardiya dışında kalan istasyon listede yok', () => {
    const calisma = new Map([[1, [m(0, 60), m(90, 120)]], [2, null], [3, [m(0, 60)]], [4, [m(0, 60)]]]);
    assert.deepEqual(plansizDurusTopla([d(1, -30, 10), d(1, 5, 20), d(1, 50, 100), d(2, 0, 30), d(3, 70, 80), d(5, 0, 30)], calisma), [{ istasyonId: 1, dakika: 40 }]);
    assert.deepEqual(plansizDurusTopla([], calisma), []);
  });
});

test('4714, 5363: bölünmüş işin paket durumu terminalin açtığı paylarınkidir; gönderilmemiş tek pay işi taslak bırakır', () => {
  const durum = (butun: string | null, paylar: (string | null)[], canli: number[]) => isPaketDurumu(
    butun === null ? null : { durum: butun }, new Map(paylar.flatMap((d, i) => (d === null ? [] : [[i + 1, { durum: d }] as const]))), canli);
  assert.equal(durum(null, [], []), null);
  assert.equal(durum('bilinmeyen', [], []), null);
  assert.equal(durum('draft', [], [1, 2]), 'draft');
  assert.equal(durum(null, [], [1, 2]), null);
  // Kendi kaydı olmayan pay gönderilmiş bütünle açılır.
  assert.equal(durum('published', [], [1, 2]), 'published');
  assert.equal(durum('published', ['published'], [1, 2]), 'published');
  assert.equal(durum('published', ['published', 'draft'], [1, 2]), 'draft');
  assert.equal(durum(null, ['published'], [1, 2]), 'draft');
  assert.equal(durum(null, [null, 'published'], [1, 2]), 'draft');
  assert.equal(durum(null, ['published', 'published'], [1, 2]), 'published');
  assert.equal(durum('draft', ['published', 'done'], [1, 2]), 'published');
  assert.equal(durum('draft', ['done', 'done'], [1, 2]), 'done');
  // Bölmesi kalkmış ya da azalmış işin eski payı okunmaz.
  assert.equal(durum('published', ['draft'], []), 'published');
  assert.equal(durum(null, ['published', 'published', 'draft'], [1, 2]), 'published');
});

// 5363: beklenen değerler terminalin kapısından elle yazıldı (bütün, p1, p2; - kayıt yok, t taslak, g gönderilmiş): pay kendi kaydıyla,
// kaydı yoksa yalnız gönderilmiş bütünle açılır; iki pay da açılıyorsa iş terminaldedir.
test('5363: iki paylı işin 27 hâlinde tablo ve hazırlık listesi terminalin kapısıyla aynı şeyi söyler', () => {
  const terminalde = new Set(['g--', 'g-g', 'gg-', '-gg', 'tgg', 'ggg']);
  const kayit = (h: string) => (h === '-' ? null : { durum: h === 'g' ? 'published' : 'draft', surum: h === 'g' ? 1 : 0, yayinAni: null });
  let hal = 0;
  for (const b of '-tg') for (const p1 of '-tg') for (const p2 of '-tg') {
    const paylar = new Map([p1, p2].flatMap((h, i) => { const k = kayit(h); return k === null ? [] : [[i + 1, k] as const]; }));
    const ad = `${b}${p1}${p2}`;
    assert.equal(terminaldeMi(acilanPaketler(kayit(b), paylar, [1, 2]), false), terminalde.has(ad), ad);
    assert.equal(isPaketDurumu(kayit(b), paylar, [1, 2]) === 'published', terminalde.has(ad), ad);
    hal += 1;
  }
  assert.equal(hal, 27);
});

test('5363: elle onay yalnız hiç gönderilmemiş paketi açar; geri çekilmiş paket kapalı kalır', () => {
  const taslak = { durum: 'draft', surum: 0, yayinAni: null }, cekilmis = { durum: 'draft', surum: 2, yayinAni: 1 };
  assert.deepEqual([null, taslak, cekilmis].map((p) => [terminaldeMi([p], false), terminaldeMi([p], true)]), [[false, true], [false, true], [false, false]]);
  // Geri çekilmiş bütünün kayıtsız payı terminalde yeni taslaktır.
  assert.equal(terminaldeMi(acilanPaketler(cekilmis, new Map(), [1, 2]), true), true);
});

describe('5560: işin gönderim özeti', () => {
  type Kayit = Parameters<typeof gonderimOzeti>[0] & object;
  const k = (o: Partial<Kayit> = {}): Kayit => ({ durum: 'published', surum: 1, yayinAni: 1000, sonGonderim: { v: 1, at: 1000, by: 'ORN A', gonderimAt: 2000 }, ...o });
  const taslak = k({ durum: 'draft', surum: 0, yayinAni: null, sonGonderim: null });
  const cekilmis = k({ durum: 'draft' });
  const iso = (n: number) => new Date(n).toISOString();
  const oz = (butun: Kayit | null, paylar: (Kayit | null)[] = [], canli: number[] = [], onayli = false) => {
    const g = gonderimOzeti(butun, new Map(paylar.flatMap((p, i) => (p === null ? [] : [[i + 1, p] as const]))), canli, onayli);
    return [`${String(g.giden)}/${String(g.toplam)}`, g.an, g.kisi, g.gonderilmedenAcik];
  };
  test('an ve kişi son gönderim satırından; geri çekilince boş, eski ya da bozuk geçmişte kişi uydurulmaz', () => {
    assert.deepEqual(oz(k()), ['1/1', iso(2000), 'ORN A', false]);
    assert.deepEqual(oz(cekilmis), ['0/1', null, null, false]);
    assert.deepEqual(oz(null), ['0/1', null, null, false]);
    assert.deepEqual(oz(k({ sonGonderim: { v: 1, at: 1000, by: 'ORN A' } })), ['1/1', iso(1000), 'ORN A', false]);
    for (const sonGonderim of [null, 'x', { v: 7, by: 'ORN B', gonderimAt: 9 }]) assert.deepEqual(oz(k({ sonGonderim })), ['1/1', iso(1000), null, false]);
    assert.deepEqual(oz(k({ yayinAni: 9e99, sonGonderim: null })), ['1/1', null, null, false]);
  });
  test('bölünmüş iş: payları terminalin açtığı gibi sayar; eksik payda an yazılmaz, hepsi gidince en yenisi yazılır', () => {
    const yeni = k({ sonGonderim: { v: 1, by: 'ORN B', gonderimAt: 5000 } });
    assert.deepEqual(oz(null, [k(), null], [1, 2]), ['1/2', null, null, false]);
    assert.deepEqual(oz(taslak, [k(), yeni], [1, 2]), ['2/2', iso(5000), 'ORN B', false]);
    // Bütün gönderilmiş: kaydı olmayan pay onunla açılır; geri çekilen pay kapalıdır.
    assert.deepEqual(oz(k(), [], [1, 2, 3]), ['3/3', iso(2000), 'ORN A', false]);
    assert.deepEqual(oz(k(), [cekilmis], [1, 2]), ['1/2', null, null, false]);
    // Biten pay gönderilmiştir; bölmeden çıkmış payın kaydı okunmaz.
    assert.deepEqual(oz(null, [k({ durum: 'done' }), k(), taslak], [1, 2, 3]), ['2/3', null, null, false]);
    assert.deepEqual(oz(null, [k(), k(), yeni], [1, 2]), ['2/2', iso(2000), 'ORN A', false]);
  });
  test('elle onay yalnız hiç gönderilmemiş paketi açar; geri çekilmiş iş açık sayılmaz', () => {
    assert.deepEqual([oz(null, [], [], true), oz(taslak, [], [], true), oz(cekilmis, [], [], true), oz(k(), [], [], true)].map((x) => x[3]), [true, true, false, false]);
    assert.deepEqual(oz(null, [k(), null], [1, 2], true), ['1/2', null, null, true]);
    assert.deepEqual(oz(null, [k(), cekilmis], [1, 2], true), ['1/2', null, null, false]);
  });
});
