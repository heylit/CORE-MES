import assert from 'node:assert/strict';
import vm from 'node:vm';
import { describe, test } from 'node:test';
import { TESIS_SAAT_DILIMI } from '#paylasilan/zaman.ts';
import { degerlendirmeKodu } from './degerlendirme.ts';
import { cozumGirdisi } from './plan-girdisi.ts';

// 4300: el işi kendi istasyonunun iş merkezi ve kişinin vardiyası aynı anda açıkken dizilir. Deneme: Montaj (20) yalnız gündüz açık,
// Çapak (21) gündüz ve akşam açık, ikisi insanlı; Torna (10) makineli, gündüz. Kişi 7 akşamcı yalnız montajda, 9 akşamcı montaj ve
// çapakta, 5 gündüzcü montaj ve çapakta yetkin; 3 vardiyasız; 4 tornacı. Plan yolu sunucunun (motor/emirler.js kisiTezgahlariniEkle).
// Veriler uydurmadır.
const V = '3', N = '4';
type Adim = Record<string, unknown>;
const adim = (id: string, istasyon: string): Adim => ({
  id, opNo: 10, seq: 10, opId: '13', name: 'Is', stationId: istasyon, machineId: null, kisiId: null, fasonId: null, terminGun: null,
  setup: 0, proc: 120, chg: null, cycle: 120, dep: 'bagimli', depQty: 1, rejectPct: 0, split: 'tek', minLot: 0, resetup: false, alts: [], altTimes: {},
  digerAdaylar: [], ins: [], outs: [],
});
interface Secenek { kapali?: string[]; insanli?: string[]; kisiler?: Record<string, unknown>[]; locks?: Record<string, unknown> }
const KISILER = [
  { id: '7', name: 'Ornek aksamci montaj', code: 'K7', skills: ['20'] },
  { id: '9', name: 'Ornek aksamci capak', code: 'K9', skills: ['20', '21'] },
  { id: '5', name: 'Ornek gunduzcu', code: 'K5', skills: ['20', '21'] },
  { id: '3', name: 'Ornek vardiyasiz', code: 'K3', skills: ['20'] },
  { id: '4', name: 'Ornek tornaci', code: 'K4', skills: ['10'], machines: ['100'] },
].map((k) => ({ wcId: '', stationId: '', active: true, machines: [], ...k }));
function kaynak(sec: Secenek = {}) {
  const { kapali = [], insanli = ['20', '21'], kisiler = KISILER } = sec;
  const hafta = (l: string[]) => Object.fromEntries([1, 2, 3, 4, 5].map((g) => [g, l]));
  const urun = (id: string, ad: string) => ({ id, code: `MM-${id}`, name: ad, type: 'mamul', unit: 'ad', stock: 0 });
  const emir = (id: string, item: string) => ({ id, no: `E-${id}`, itemId: item, qty: 1, start: '2026-10-19', due: '2026-12-30', priority: 2, status: 'serbest' });
  return {
    calisma: {
      surum: 2, rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali, kisitSurum: 99, olaylar: [], plan: null,
      w: { famK: 0.3, mat: 'uyari', dondurma: 0 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
      D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [{ id: V, bas: '08:00', bit: '16:00' }, { id: N, bas: '16:00', bit: '24:00' }],
        calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    },
    kayit: { version: 7, savedAt: 9, items: [], opdefs: [], machines: [], routes: {}, orders: [] },
    kaynak: {
      durum: {
        items: [urun('50', 'Montaj'), urun('51', 'Capak'), urun('52', 'Torna')],
        opdefs: [{ id: '13', code: 'IS', name: 'Is' }],
        routes: { 50: { base: null, steps: [adim('50-o10', '20')] }, 51: { base: null, steps: [adim('51-o10', '21')] }, 52: { base: null, steps: [adim('52-o10', '10')] } },
        routeRevs: ['50', '51', '52'].map((x) => ({ id: `7${x}`, itemId: x, no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } })),
        wcs: [{ id: '1', code: 'GM', name: 'Gunduz', aktif: true }, { id: '2', code: 'IV', name: 'Iki vardiya', aktif: true }, { id: '3', code: 'MK', name: 'Makine', aktif: true }],
        stations: [{ id: '20', code: 'MON', name: 'Montaj', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true },
          { id: '21', code: 'CAP', name: 'Capak', wcId: '2', eff: 100, opPer: 1, count: 1, aktif: true },
          { id: '10', code: 'TOR', name: 'Torna', wcId: '3', eff: 100, opPer: 1, count: 1, aktif: true }],
        machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', status: 'aktif', aktif: true }],
        cal: { shifts: [{ id: V, name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }, { id: N, name: 'Aksam', start: '16:00', end: '24:00', breaks: [] }], holidays: [] },
        people: kisiler,
        emirler: { orders: [emir('1', '50'), emir('2', '51'), emir('3', '52'), emir('4', '50'), emir('5', '51')], opStatus: {}, opProg: {} },
        calisanAdimlar: [],
      },
      ek: { takvim: { hafta: { 1: hafta([V]), 2: hafta([V, N]), 3: hafta([V]) }, kisiVardiyasi: { 7: N, 9: N, 5: V, 4: V } },
        makineNotu: null, kisiGorevi: {}, insanliIstasyonlar: insanli },
    },
  };
}
type Kuyruk = { kisiId: number; anahtarlar: string[] };
interface Sonuc { tezgahlar: Record<string, { grup: string; vardiyalar?: string[]; hafta?: Record<string, string[]> }>; makineler: Record<string, string[]>; fail: string[]; ops: Record<string, { m: string; S: number; C: number }>; anahtar: Record<string, string>; locks: Record<string, { m: string }> }
function coz(kisiKuyruklari: Kuyruk[], sec: Secenek = {}, kuyruklar: { makineId: number; anahtarlar: string[] }[] = []): Sonuc {
  const k = kaynak(sec);
  const g = cozumGirdisi({ ...k, istek: { simdi: '2026-10-19T05:00:00.000Z', kuyruklar, kisiKuyruklari, sabitler: [], calisanlar: [] } } as never);
  assert.ok(g !== null);
  const b = vm.createContext({ GIRDI_SAAT_DILIMI: TESIS_SAAT_DILIMI }); b['self'] = b;
  vm.runInContext(degerlendirmeKodu(), b);
  b['durum'] = g.st; b['kilit'] = sec.locks ?? null;
  return JSON.parse(vm.runInContext(`(() => {
    const st = stHazirla({ ...durum, w: { ...W0, ...(durum.w || {}) } });
    if (kilit) { st.locks = kilit; eskiKisiYerleri(st); }
    const cx = compile(st), p = schedule(st, 'dagit', null, { cx });
    const anahtar = {}; for (const s of st.D.siparisler) for (const u of st.D.urunler) if (u.id === s.urun) for (const r of u.rota) anahtar[s.id + '.' + r.k] = s.id;
    return JSON.stringify({ tezgahlar: Object.fromEntries(st.D.tezgahlar.map((t) => [String(t.id), t])), makineler: Object.fromEntries(st.D.personel.map((x) => [String(x.id), x.makineler])),
      fail: p.fail, ops: p.ops, anahtar, locks: st.locks });
  })()`, b) as string) as Sonuc;
}
// locks: çalışmanın kayıtlı kilitleri (sunucu yolu çalışmanın kilidini taşımaz; motor girdisinin çevirisi eskiKisiYerleri doğrudan sınanır).
// Sipariş kimliği emrin kimliğidir; işlemin anahtarı '<emir>.<adım>'.
const isOf = (s: Sonuc, emirId: string) => Object.keys(s.anahtar).find((x) => s.anahtar[x] === emirId)!;
const saat = (x: number) => ((x % 24) + 24) % 24;

describe('El işi: istasyonun iş merkezi ve kişinin vardiyası (4300)', () => {
  test('ET-01: kişi yetkin olduğu her insanlı istasyonda tezgâh alır; hafta istasyonun merkezinden, vardiya kişinin; vardiyasız kişiye tezgâh yok', () => {
    const s = coz([]);
    const el = Object.keys(s.tezgahlar).filter((x) => x.startsWith('kisi-')).sort();
    assert.deepEqual(el, ['kisi-5', 'kisi-5-21', 'kisi-7', 'kisi-9', 'kisi-9-21']);
    assert.deepEqual([s.tezgahlar['kisi-9']?.grup, s.tezgahlar['kisi-9']?.vardiyalar, s.tezgahlar['kisi-9']?.hafta?.['pzt']], ['20', [N], [V]]);
    assert.deepEqual([s.tezgahlar['kisi-9-21']?.grup, s.tezgahlar['kisi-9-21']?.vardiyalar, s.tezgahlar['kisi-9-21']?.hafta?.['pzt']], ['21', [N], [V, N]]);
    assert.deepEqual(s.makineler['9'], ['kisi-9', 'kisi-9-21']);
    assert.deepEqual(s.makineler['3'], []);
  });
  test('ET-02: akşamcı montaj kişisi montaj işi almaz (merkez yalnız gündüz açık)', () => {
    const s = coz([{ kisiId: 7, anahtarlar: ['E-1|10'] }]);
    assert.deepEqual(s.fail, [isOf(s, '1')]);
  });
  test('ET-03: çapağa yetkin akşamcı akşam çapak işi alır, akşam montaj işi almaz', () => {
    const s = coz([{ kisiId: 9, anahtarlar: ['E-2|10', 'E-1|10'] }]);
    const capak = s.ops[isOf(s, '2')]!;
    assert.equal(capak.m, 'kisi-9-21');
    assert.ok(saat(capak.S) >= 16, `çapak akşam başlar: ${String(capak.S)}`);
    assert.deepEqual(s.fail, [isOf(s, '1')]);
  });
  test('ET-04: personel kısıtı açık: iki istasyonda yetkin kişinin iki el işi üst üste binmez', () => {
    const s = coz([{ kisiId: 5, anahtarlar: ['E-1|10', 'E-2|10'] }]);
    const a = s.ops[isOf(s, '1')]!, c = s.ops[isOf(s, '2')]!;
    assert.deepEqual([a.m, c.m], ['kisi-5', 'kisi-5-21']);
    assert.ok(a.C <= c.S + 1e-9 || c.C <= a.S + 1e-9, `üst üste: ${JSON.stringify([a, c])}`);
  });
  test('ET-05: personel kısıtı kapalı: aynı kişinin iki el işi yine arka arkaya dizilir (4840)', () => {
    const s = coz([{ kisiId: 5, anahtarlar: ['E-1|10', 'E-2|10'] }], { kapali: ['personel'] });
    const a = s.ops[isOf(s, '1')]!, c = s.ops[isOf(s, '2')]!;
    assert.deepEqual([saat(a.S), saat(c.S)].sort((x, y) => x - y), [8, 10]);
    assert.ok(a.C <= c.S + 1e-9 || c.C <= a.S + 1e-9, `üst üste: ${JSON.stringify([a, c])}`);
  });
  test('ET-06: makine işi bugünkü gibi: torna tezgâhı merkezinin haftasıyla gündüz başlar', () => {
    const s = coz([], {}, [{ makineId: 100, anahtarlar: ['E-3|10'] }]);
    const t = s.ops[isOf(s, '3')]!;
    assert.deepEqual([t.m, saat(t.S)], ['100', 8]);
    assert.deepEqual(s.tezgahlar['100']?.hafta?.['pzt'], [V]);
  });
  test('ET-07: insanlı istasyon yoksa el tezgâhı kurulmaz, hata yok', () => {
    const s = coz([], { insanli: [] });
    assert.deepEqual(Object.keys(s.tezgahlar).filter((x) => x.startsWith('kisi-')), []);
  });
  test('ET-08: eski kayıtta kişinin ilk tezgâhına kilitli çapak işi kişinin çapak tezgâhına çevrilir; ilk istasyondaki iş değişmez', () => {
    const k0 = coz([{ kisiId: 5, anahtarlar: ['E-1|10', 'E-2|10'] }]);
    const mon = isOf(k0, '1'), cap = isOf(k0, '2');
    const s = coz([{ kisiId: 5, anahtarlar: ['E-1|10', 'E-2|10'] }], { locks: { [cap]: { m: 'kisi-5', S: 40 }, [mon]: { m: 'kisi-5', S: 56 } } });
    assert.deepEqual([s.locks[cap]?.m, s.locks[mon]?.m], ['kisi-5-21', 'kisi-5']);
    assert.equal(s.ops[cap]?.m, 'kisi-5-21');
  });
});
