import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { motorKodu } from './plan-motoru.ts';

// 4375 a: emirler arası bağ (ekOncul, sunucunun parti kolu bağı), Kokpit kol bağı ve montaj bağı tek yardımcıdan (bagEkle) kurulur:
// öncül adımın beklemesi (4366, bitmiş adımın kalanı dahil) varsa ardıl beklemeyi bekler; bölünen adımın bütün payları bağlanır.
// Veriler uydurmadır: gündüz vardiyası 08-16 hafta içi, 2026-01-05 pazartesi 00:00'dan saat; şimdi pazartesi 08:00.
type Kayit = Record<string, unknown>;
interface Yer { S: number; C: number; job: string }
interface Plan { ops: Record<string, Yer>; fail?: string[]; cx?: { jobs: Record<string, { enGec: number | null }>; byId: Record<string, { pr: [string, string][] }>; succ: Record<string, [string, string][]> } }
interface Ic { W0: Kayit; stHazirla: (st: unknown) => Kayit; schedule: (st: unknown, kip: string, taban: unknown) => Plan; tmiBitenler: (emirler: unknown, D: unknown) => { bekleKalan: Record<string, number>; adim: Record<string, number> } }
function motor(): Ic {
  const b = vm.createContext({}); b['self'] = b;
  vm.runInContext(motorKodu(), b);
  return vm.runInContext('({ W0, stHazirla, schedule, tmiBitenler })', b) as Ic;
}
const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
const HAFTA_ICI = Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []]));
const adim = (k: string, tezgahlar: string[], ek: Kayit = {}) => ({ k, ad: 'OP ' + k, tezgahlar: tezgahlar.map((id) => ({ id, cevrim: 60, ayar: 0 })), ...ek });
function coz(urunler: Kayit[], siparisler: Kayit[], ek: Kayit = {}, w: Kayit = {}): Plan {
  const m = motor();
  const st = m.stHazirla({
    D: {
      meta: { baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00' }], calismaGunleri: HAFTA_ICI,
      tezgahlar: ['T1', 'T2', 'T3', 'T4'].map((id) => ({ id, grup: 'G' })),
      personel: [{ id: 'P1', vardiya: 'V1', gruplar: ['G'], ayar: true }, { id: 'P2', vardiya: 'V1', gruplar: ['G'] }, { id: 'P3', vardiya: 'V1', gruplar: ['G'] }],
      malzemeler: [], urunler, siparisler,
    },
    now: 8, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {},
    ...ek, w: { ...m.W0, tampon: false, ...w },
  });
  return m.schedule(st, 'yeni', null);
}
const yer = (p: Plan, id: string) => { const y = p.ops[id]; assert.ok(y, `${id} yerleşmedi; ${String(p.fail)}`); return y; };
const sip = (id: string, urun = 'U', adet = 2) => ({ id, urun, adet, termin: null });
// OP10 2 sa (T1) + 10 sa bekleme -> OP20 (T2) -> OP30 (T3).
const U = { id: 'U', rota: [adim('10', ['T1'], { bekleme: 10 }), adim('20', ['T2'], { bag: [['10', 'b']] }), adim('30', ['T3'], { bag: [['20', 'b']] })] };
const V = { id: 'V', rota: [adim('10', ['T4'])] };

describe('4375: emirler arası bağ (ekOncul) beklemeyi sayar', () => {
  test('öncül adımın beklemesi bitmeden bağlı iş başlamaz', () => {
    const p = coz([U, V], [sip('S1'), sip('S2', 'V')], { ekOncul: [['S2.10', 'S1.10']] });
    assert.ok(yer(p, 'S2.10').S >= yer(p, 'S1.b10').C - 1e-9, `bağlı ${yer(p, 'S2.10').S}, bekleme bitişi ${yer(p, 'S1.b10').C}`);
  });

  test('bölünmüş bağlı adımın iki payı da beklemeyi bekler', () => {
    const V2 = { id: 'V', rota: [adim('10', ['T2', 'T4'])] };
    const p = coz([U, V2], [sip('S1'), sip('S2', 'V')], { ekOncul: [['S2.10', 'S1.10']], elleBol: { 'S2.10': [{ adet: 1, m: 'T2' }, { adet: 1, m: 'T4' }] } });
    const b = yer(p, 'S1.b10').C;
    assert.ok(yer(p, 'S2.10').S >= b - 1e-9 && yer(p, 'S2.10~2').S >= b - 1e-9);
  });

  test('bitmiş öncülün kalan beklemesi sayılır; kalan yoksa bağ kurulmaz', () => {
    const p = coz([U, V], [sip('S1'), sip('S2', 'V')], { ekOncul: [['S2.10', 'S1.10']], bitti: { 'S1.10': 1 }, bekleKalan: { 'S1.10': 6 } });
    // Risk k3: kalan bir kez sayılır: ardıl tam şimdi + 6 sa.
    assert.equal(yer(p, 'S2.10').S, 8 + 6);
    const q = coz([U, V], [sip('S1'), sip('S2', 'V')], { ekOncul: [['S2.10', 'S1.10']], bitti: { 'S1.10': 1 } });
    assert.equal(yer(q, 'S2.10').S, 8);
  });

  test('aynı bağ rotadan ve ekOncul\'dan gelirse tek kayıttır', () => {
    const p = coz([U], [sip('S1')], { ekOncul: [['S1.20', 'S1.10']] });
    assert.deepEqual([...(p.cx?.byId['S1.20']?.pr ?? []).map((x) => [...x])], [['S1.b10', 'b']]);
  });

  test('geri planlama yalnız emrin kendi bağlarını sayar: bağlı emrin uzun adımı öncül emri öne çekmez', () => {
    // S2'nin adımı 20 sa (S1'in OP10'dan sonraki yolu 10 sa bekleme + 4 sa): emirler arası bağ sayılsaydı S1 iki gün önce başlardı.
    const V20 = { id: 'V', rota: [{ ...adim('10', ['T4']), tezgahlar: [{ id: 'T4', cevrim: 600, ayar: 0 }] }] };
    const S1 = { ...sip('S1'), termin: '2026-01-16 16:00', yon: 'geri' };
    const tek = coz([U, V20], [S1], {}, { yon: 'ileri' });
    const bagli = coz([U, V20], [S1, { ...sip('S2', 'V'), termin: '2026-01-16 16:00' }], { ekOncul: [['S2.10', 'S1.10']] }, { yon: 'ileri' });
    assert.equal(tek.cx?.jobs['S1']?.enGec, 10 * 24 + 14);
    assert.equal(bagli.cx?.jobs['S1']?.enGec, tek.cx?.jobs['S1']?.enGec);
  });

  test('bölünmüş öncülün bütün payları beklenir', () => {
    // S1.10 iki paya: ilk pay 1 adet (1 sa, T1), ikinci 3 adet (3 sa, T3); bağlı iş uzun payın bitişini bekler.
    const B = { id: 'B', rota: [adim('10', ['T1', 'T3'])] };
    const p = coz([B, V], [sip('S1', 'B', 4), sip('S2', 'V')], { ekOncul: [['S2.10', 'S1.10']], elleBol: { 'S1.10': [{ adet: 1, m: 'T1' }, { adet: 3, m: 'T3' }] } });
    assert.ok(yer(p, 'S1.10~2').C > yer(p, 'S1.10').C);
    assert.ok(yer(p, 'S2.10').S >= yer(p, 'S1.10~2').C - 1e-9, `bağlı ${yer(p, 'S2.10').S}, uzun pay ${yer(p, 'S1.10~2').C}`);
  });
});

describe('4375: Kokpit kol bağı ve montaj bağı beklemeyi sayar', () => {
  // Parti S2 üst emir S1'in OP10'undan sonra ayrılır, OP20'yi kendi işler, OP30'da üste katılır.
  const kol = { S2: { once: '10', onceUst: 'S1', sonra: '30', sonraUst: 'S1' } };
  test('kolun ilk adımı üstün ayrılma adımının beklemesini bekler', () => {
    const p = coz([U], [sip('S1'), sip('S2')], { kol, kolDisi: { 'S2.10': 1, 'S2.30': 1 } });
    assert.ok(yer(p, 'S2.20').S >= yer(p, 'S1.b10').C - 1e-9, `kol ${yer(p, 'S2.20').S}, bekleme bitişi ${yer(p, 'S1.b10').C}`);
    // Kanca derlenmiş plana bağlar: ardıl listesi de güncellenir (bolluk ve devir hesabı onu okur).
    assert.ok((p.cx?.succ['S1.b10'] ?? []).some(([id]) => id === 'S2.20'));
  });

  test('üstün ayrılma adımı bitmiş ve beklemesi sürüyorsa kol kalanı bekler', () => {
    const p = coz([U], [sip('S1'), sip('S2')], { kol, kolDisi: { 'S2.10': 1, 'S2.30': 1 }, bitti: { 'S1.10': 1 }, bekleKalan: { 'S1.10': 5 } });
    // Üst emrin OP20'si de aynı kalanı bekler, ikisi aynı tezgâhta (T2) sırayla: 13:00 ve 15:00; kalan bir kez sayılır.
    assert.deepEqual([yer(p, 'S1.20').S, yer(p, 'S2.20').S].sort((x, y) => x - y), [8 + 5, 8 + 5 + 2]);
  });

  test('kolun son adımında bekleme varsa üstün katılma adımı onu bekler', () => {
    const W = { id: 'U', rota: [adim('10', ['T1']), adim('20', ['T2'], { bag: [['10', 'b']], bekleme: 10 }), adim('30', ['T3'], { bag: [['20', 'b']] })] };
    const p = coz([W], [sip('S1'), sip('S2')], { kol, kolDisi: { 'S2.10': 1, 'S2.30': 1 } });
    assert.ok(yer(p, 'S1.30').S >= yer(p, 'S2.b20').C - 1e-9);
  });

  test('sunucu yolu (ekOncul, kolun son adımı) ile Kokpit yolu (kol bağı) katılma adımına aynı saati verir', () => {
    const W = { id: 'U', rota: [adim('10', ['T1']), adim('20', ['T2'], { bag: [['10', 'b']], bekleme: 10 }), adim('30', ['T3'], { bag: [['20', 'b']] })] };
    // Üst emir kendi OP20'sini bitirmiştir (kalan beklemesi yok): katılma adımını yalnız kol bekletir.
    const kolDisi = { 'S2.10': 1, 'S2.30': 1 }, bitti = { 'S1.20': 1 };
    const kokpit = coz([W], [sip('S1'), sip('S2')], { kol, kolDisi, bitti });
    const sunucu = coz([W], [sip('S1'), sip('S2')], { kolDisi, bitti, ekOncul: [['S2.20', 'S1.10'], ['S1.30', 'S2.20']] });
    assert.equal(yer(sunucu, 'S1.30').S, yer(kokpit, 'S1.30').S);
    assert.ok(yer(sunucu, 'S1.30').S >= yer(sunucu, 'S2.b20').C - 1e-9);
  });

  test('montaj: alt emrin son beklemesini üst adımın iki payı da bekler', () => {
    const A = { id: 'A', rota: [adim('10', ['T1'], { bekleme: 10 })] };
    const B = { id: 'B', rota: [adim('10', ['T2', 'T4'])] };
    const p = coz([A, B], [sip('C1', 'A'), sip('P1', 'B')], { montaj: { C1: { ust: 'P1', adim: '10', birim: 1, derin: 1 } }, elleBol: { 'P1.10': [{ adet: 1, m: 'T2' }, { adet: 1, m: 'T4' }] } });
    const b = yer(p, 'C1.b10').C;
    assert.ok(yer(p, 'P1.10').S >= b - 1e-9 && yer(p, 'P1.10~2').S >= b - 1e-9, `paylar ${yer(p, 'P1.10').S} ${yer(p, 'P1.10~2').S}, bekleme ${b}`);
  });
});

describe('4375: kolda biten adımın kalan beklemesi girdiye gelir', () => {
  test('yalnız kolun kendi aralığında biten adım; kök ve kol aynı sırada çakışmaz', () => {
    // S2, S1'in kolu: rotanın 2. ve 3. adımını işler (n 1, m 4), 2.si bitmiştir. S2'nin 1. adımı aralık dışıdır, kalanı alınmaz. S1'in de 2. adımı bitmiştir.
    const D = { urunler: [U], siparisler: [sip('S1'), sip('S2')] };
    const emirler = {
      orders: [{ id: 'S1', status: 'serbest' }, { id: 'S2', status: 'serbest', parentId: 'S1', kol: { n: 1, m: 4 } }],
      opStatus: { 'S1|root|1': 'tamam', 'S1|root|2': 'tamam', 'S2|root|1': 'tamam', 'S2|root|2': 'tamam' },
      opBekleme: { 'S1|root|2': 9, 'S2|root|1': 7, 'S2|root|2': 4 },
    };
    const y = motor().tmiBitenler(emirler, D);
    assert.deepEqual({ ...y.bekleKalan }, { 'S1.20': 9, 'S2.20': 4 });
  });

  test('düğümde yalnız biten adımın kalanı alınır', () => {
    const D = { urunler: [U], siparisler: [{ ...sip('S3-Y1'), dugum: '0.1', dugumBiten: ['10'], dugumBekleKalan: { 10: 5, 20: 3 } }] };
    const y = motor().tmiBitenler({ orders: [], opStatus: {} }, D);
    assert.deepEqual({ ...y.bekleKalan }, { 'S3-Y1.10': 5 });
  });
});
