import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { motorKodu } from './plan-motoru.ts';

// 3282 1c: teslimden geriye planlama. Veriler uydurmadır: tek atölye, iki tezgâh, gündüz vardiyası (08-16), 2026-01-05 pazartesi.
type Kayit = Record<string, unknown>;
interface Plan { ops: Record<string, Kayit & { S: number; C: number; job: string }>; fail?: string[] }
interface Degerlendirme { warn: { t: string; j?: string; txt: string }[] }
interface Ic {
  W0: Kayit;
  stHazirla: (st: unknown) => Kayit;
  schedule: (st: unknown, kip: string, taban: unknown) => Plan;
  evaluate: (plan: Plan, st: unknown, ref: unknown, hizli?: boolean) => Degerlendirme;
  stKur: (S: unknown) => { w: Kayit; D: { siparisler: Kayit[] } };
}
function motor(): Ic {
  const b = vm.createContext({}); b['self'] = b;
  vm.runInContext(motorKodu(), b);
  return vm.runInContext('({ W0, stHazirla, schedule, evaluate, stKur })', b) as Ic;
}
const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
const HAFTA_ICI = Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []]));
const adim = (k: string, tezgah: string) => ({ k, ad: 'OP ' + k, tezgahlar: [{ id: tezgah, cevrim: 60, ayar: 0 }] });
function durum(m: Ic, siparisler: Kayit[], w: Kayit = {}, ek: Kayit = {}, ekD: Kayit = {}) {
  return m.stHazirla({
    D: {
      meta: { baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00' }], calismaGunleri: HAFTA_ICI,
      tezgahlar: [{ id: 'T1', grup: 'G' }, { id: 'T2', grup: 'G' }, { id: 'T3', grup: 'G' }],
      personel: [{ id: 'P1', vardiya: 'V1', gruplar: ['G'], ayar: true }, { id: 'P2', vardiya: 'V1', gruplar: ['G'] }],
      malzemeler: [], urunler: [{ id: 'U', rota: [adim('10', 'T1'), adim('20', 'T2')] }, { id: 'U1', rota: [adim('10', 'T1')] }], siparisler, ...ekD,
    },
    now: 8, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {},
    ...ek, w: { ...m.W0, tampon: false, ...w },
  });
}
function coz(m: Ic, st: Kayit) { const p = m.schedule(st, 'yeni', null); return { p, e: m.evaluate(p, st, null, false) }; }
const ilk = (p: Plan, job: string) => Math.min(...Object.values(p.ops).filter((o) => o.job === job).map((o) => o.S));
const son = (p: Plan, job: string) => Math.max(...Object.values(p.ops).filter((o) => o.job === job).map((o) => o.C));
// Saat, 2026-01-05 00:00'dan; 16.01 cuma 16:00 = 11 gün * 24 + 16.
const CUMA_16 = 11 * 24 + 16, CUMA_08 = 11 * 24 + 8;
const S1 = { id: 'S1', urun: 'U', adet: 2, termin: '2026-01-16 16:00' };

describe('3282 1c: geriye planlama', () => {
  test('ileri (varsayılan): emir şimdi başlar', () => {
    const m = motor();
    const { p } = coz(m, durum(m, [S1]));
    assert.ok(ilk(p, 'S1') < 24, 'pazartesi başlar');
  });

  test('planın yönü geri: emir termin günü, termine yetişecek kadar geç başlar; uyarı yok', () => {
    const m = motor();
    const { p, e } = coz(m, durum(m, [S1], { yon: 'geri' }));
    assert.ok(ilk(p, 'S1') >= CUMA_08, `başlama ${ilk(p, 'S1')}`);
    assert.ok(son(p, 'S1') <= CUMA_16 + 1e-6, `bitiş ${son(p, 'S1')}`);
    assert.equal(e.warn.filter((x) => x.t === 'geri').length, 0);
  });

  test('geri tamponu (gün) en geç başlamayı termin öncesine çeker; hafta sonu atlanır', () => {
    const m = motor();
    const { p } = coz(m, durum(m, [S1], { yon: 'geri', geriTampon: 1 }));
    // Termin - 1 gün = perşembe 16:00; iş perşembe başlar, cuma başlamaz.
    assert.ok(ilk(p, 'S1') >= 10 * 24 + 8 && son(p, 'S1') <= 10 * 24 + 16 + 1e-6, `başlama ${ilk(p, 'S1')} bitiş ${son(p, 'S1')}`);
  });

  test('emrin yönü planınkini ezer', () => {
    const m = motor();
    const { p } = coz(m, durum(m, [{ ...S1, yon: 'ileri' }, { ...S1, id: 'S2', yon: 'geri' }], { yon: 'geri' }));
    assert.ok(ilk(p, 'S1') < 24);
    assert.ok(ilk(p, 'S2') >= CUMA_08);
    const { p: p2 } = coz(m, durum(m, [{ ...S1, yon: 'geri' }]));
    assert.ok(ilk(p2, 'S1') >= CUMA_08, 'plan ileriyken emir geri');
  });

  test('geriye sığmayan emir ileri planlanır ve uyarı verir; terminsiz emir yönden etkilenmez', () => {
    const m = motor();
    const { p, e } = coz(m, durum(m, [{ ...S1, adet: 600 }, { id: 'S3', urun: 'U', adet: 2, termin: null }], { yon: 'geri' }));
    assert.ok(ilk(p, 'S1') < 24);
    const u = e.warn.filter((x) => x.t === 'geri');
    assert.equal(u.length, 1);
    assert.equal(u[0]?.j, 'S1');
    assert.match(u[0]?.txt ?? '', /geriye sığmadı/);
    const { p: p2 } = coz(m, durum(m, [{ id: 'S3', urun: 'U', adet: 2, termin: null }], { yon: 'geri' }));
    assert.ok(ilk(p2, 'S3') < 24, 'terminsiz emir şimdi başlar');
  });
});

// En geç başlamanın kendisi tam eşitlikle ölçülür: dallanan rota, gece ve hafta sonu, fason, geçmişte kalan en geç başlama, serbest
// bırakma ve tampon sınırı. cevrim dakikadır: adet 2, cevrim 60 = 2 saat.
describe('3282 1c: en geç başlamanın hesabı', () => {
  const sure = (k: string, tezgahlar: [string, number][], bag?: [string, string][]) => ({ k, ad: 'OP ' + k, tezgahlar: tezgahlar.map(([id, cevrim]) => ({ id, cevrim, ayar: 0 })), ...(bag ? { bag } : {}) });
  test('dallanan rota: kritik yol en uzun koldur (toplam değil), adım süresi en kısa adaydır', () => {
    const m = motor();
    // A 2 sa (T1); B 6 sa (T2) ya da 12 sa (T3); C ikisini bekler, 2 sa. Kritik yol 6 + 2 = 8 sa: cuma 08:00.
    const urunler = [{ id: 'D', rota: [sure('A', [['T1', 60]]), sure('B', [['T2', 180], ['T3', 360]]), sure('C', [['T1', 60]], [['A', 'b'], ['B', 'b']])] }];
    const { p } = coz(m, durum(m, [{ ...S1, urun: 'D' }], { yon: 'geri' }, {}, { urunler }));
    assert.equal(ilk(p, 'S1'), CUMA_08);
    assert.equal(son(p, 'S1'), CUMA_16);
  });

  test('geri sayım gece ve hafta sonunu atlar', () => {
    const m = motor();
    // 12 sa iş, termin pazartesi 12.01 12:00: pazartesi 08-12 (4 sa) + cuma 08-16 (8 sa) = cuma 09.01 08:00.
    const { p } = coz(m, durum(m, [{ id: 'S1', urun: 'U1', adet: 12, termin: '2026-01-12 12:00' }], { yon: 'geri' }));
    assert.equal(ilk(p, 'S1'), 4 * 24 + 8);
    assert.equal(son(p, 'S1'), 7 * 24 + 12);
  });

  test('fason süresi takvim saatiyle düşülür', () => {
    const m = motor();
    // 2 sa tezgâh + 2 gün fason; termin cuma 16:00 - 48 sa = çarşamba 16:00, tezgâh işi çarşamba 14:00'te başlar. 4381 a: süre adımındır
    // (adımın termin günü); firmanın kaydındaki süre okunmaz.
    const urunler = [{ id: 'F1', rota: [sure('10', [['T1', 60]]), { k: '20', ad: 'Kaplama', fason: 'F', fasonGun: 2, bag: [['10', 'b']] }] }];
    const fasoncular = [{ id: 'F', ad: 'Fason', sureGun: 5, cikisGunleri: GUN, cikisSaat: 16 }];
    const { p } = coz(m, durum(m, [{ ...S1, urun: 'F1' }], { yon: 'geri' }, {}, { urunler, fasoncular }));
    assert.equal(p.ops['S1.10']?.S, 9 * 24 + 14);
  });

  test('en geç başlama takvimde ama şimdiden önceyse emir şimdi başlar ve uyarı tarihi söyler', () => {
    const m = motor();
    // Şimdi çarşamba 08:00; 24 sa iş, termin perşembe 16:00: en geç başlama salı 08:00.
    const { p, e } = coz(m, durum(m, [{ id: 'S1', urun: 'U1', adet: 24, termin: '2026-01-08 16:00' }], { yon: 'geri' }, { now: 2 * 24 + 8 }));
    assert.equal(ilk(p, 'S1'), 2 * 24 + 8);
    const u = e.warn.filter((x) => x.t === 'geri');
    assert.equal(u.length, 1);
    assert.doesNotMatch(u[0]?.txt ?? '', /takvimden önce/);
  });

  test('serbest bırakma en geç başlamadan sonraysa o geçerlidir', () => {
    const m = motor();
    // 2 sa iş: en geç başlama cuma 14:00; serbest cuma 15:00.
    const { p } = coz(m, durum(m, [{ id: 'S1', urun: 'U1', adet: 2, termin: '2026-01-16 16:00', serbest: '2026-01-16 15:00' }], { yon: 'geri' }));
    assert.equal(ilk(p, 'S1'), 11 * 24 + 15);
    const { p: p2 } = coz(m, durum(m, [{ id: 'S1', urun: 'U1', adet: 2, termin: '2026-01-16 16:00', serbest: '2026-01-12 08:00' }], { yon: 'geri' }));
    assert.equal(ilk(p2, 'S1'), 11 * 24 + 14);
  });

  test('geri tamponu en çok 30 gündür', () => {
    const m = motor();
    const sip = [{ id: 'S1', urun: 'U1', adet: 2, termin: '2026-03-02 16:00' }];
    const otuz = ilk(coz(m, durum(m, sip, { yon: 'geri', geriTampon: 30 })).p, 'S1');
    assert.equal(ilk(coz(m, durum(m, sip, { yon: 'geri', geriTampon: 45 })).p, 'S1'), otuz);
    // 2 Mart - 30 gün = 31 Ocak cumartesi; iş cuma 30 Ocak 14:00'te başlar.
    assert.equal(otuz, 25 * 24 + 14);
  });
});

// 4374 a: en geç başlama adım adım geriye kurulur: tezgâh adımı çalışma saatinde, tezgâhsız adım (bekleme, fason) takvim saatiyle, her biri
// kendi ardılının en geç başlamasından. Bekleme ya da fason ortadaysa sondaymış gibi düşülmez (RAPOR B1: son adım pazartesiye kayıyordu).
describe('4374: en geç başlama adım adım geriye', () => {
  const sure = (k: string, tezgah: string, cevrim: number, ek: Kayit = {}) => ({ k, ad: 'OP ' + k, tezgahlar: [{ id: tezgah, cevrim, ayar: 0 }], ...ek });
  const fason = (k: string, gun: number, ek: Kayit = {}) => ({ k, ad: 'Fason ' + k, fason: '~belirsiz', fasonGun: gun, tezgahlar: [], ...ek });
  const yer = (p: Plan, id: string) => p.ops[id]!;
  // Cuma 16.01 23:59; son adım cuma 14:00-16:00'ya sığar.
  const TERMIN = '2026-01-16 23:59', TERMIN_SA = 11 * 24 + 23 + 59 / 60;
  const uc = (orta: Kayit) => [sure('10', 'T1', 60, orta['bekleme'] != null ? { bekleme: orta['bekleme'] } : {}), ...(orta['fason'] != null ? [fason('15', orta['fason'] as number, { bag: [['10', 'b']] })] : []),
    sure('20', 'T2', 60, { bag: [[orta['fason'] != null ? '15' : '10', 'b']] })];
  const coz1 = (m: Ic, rota: Kayit[], termin = TERMIN) => coz(m, durum(m, [{ id: 'S1', urun: 'R', adet: 2, termin }], { yon: 'geri' }, {}, { urunler: [{ id: 'R', rota }] })).p;

  test('ortadaki 60 saat bekleme: ilk adım salı 14:00, son adım cuma, termine yetişir', () => {
    const p = coz1(motor(), uc({ bekleme: 60 }));
    assert.equal(ilk(p, 'S1'), 8 * 24 + 14);
    assert.equal(yer(p, 'S1.20').S, 11 * 24 + 8);
    assert.ok(son(p, 'S1') <= TERMIN_SA, `bitiş ${son(p, 'S1')}`);
  });

  test('ortadaki firmasız fason 2,5 gün: aynı', () => {
    const p = coz1(motor(), uc({ fason: 2.5 }));
    assert.equal(ilk(p, 'S1'), 8 * 24 + 14);
    assert.ok(son(p, 'S1') <= TERMIN_SA, `bitiş ${son(p, 'S1')}`);
  });

  test('ortadaki 20 saat bekleme: gereksiz erken başlamaz (perşembe 14:00, son adım cuma 12:00-14:00)', () => {
    const p = coz1(motor(), uc({ bekleme: 20 }));
    assert.equal(ilk(p, 'S1'), 10 * 24 + 14);
    assert.equal(son(p, 'S1'), 11 * 24 + 14);
  });

  test('baştaki fason hafta sonunu takvim saatiyle sayar: tezgâh adımı pazartesi 10:00, fason cumartesi 10:00', () => {
    // Termin pazartesi 19.01 12:00; tezgâh adımı 2 sa: pazartesi 10:00. Fason 2 gün takvimle: cumartesi 10:00 (eskisi cuma 14:00).
    const p = coz1(motor(), [fason('05', 2), sure('10', 'T1', 60, { bag: [['05', 'b']] })], '2026-01-19 12:00');
    assert.equal(ilk(p, 'S1'), 12 * 24 + 10);
    assert.equal(yer(p, 'S1.10').S, 14 * 24 + 10);
    assert.equal(son(p, 'S1'), 14 * 24 + 12);
  });

  test('dallanan rota: beklemeli kısa kol uzun tezgâh kolundan önce başlatır; kritik kol tam hesapla seçilir', () => {
    // A 2 sa -> 60 sa bekleme -> C; B 10 sa (T2) -> C; C 2 sa. C cuma 14:00; A kolu salı 14:00, B kolu perşembe 12:00: emir salı 14:00.
    const rota = [sure('A', 'T1', 60, { bekleme: 60 }), sure('B', 'T2', 300), sure('C', 'T1', 60, { bag: [['A', 'b'], ['B', 'b']] })];
    const p = coz1(motor(), rota);
    assert.equal(ilk(p, 'S1'), 8 * 24 + 14);
    assert.equal(yer(p, 'S1.A').S, 8 * 24 + 14);
    assert.ok(son(p, 'S1') <= TERMIN_SA, `bitiş ${son(p, 'S1')}`);
  });

  test('bölünmüş adım: her pay kendi süresiyle geriye sayılır, bekleme bütün paylardan sonra', () => {
    // OP10 2 adet iki tezgâha elle bölünür (pay 1 sa); bekleme 60 sa; OP20 cuma 14:00. Bekleme çarşamba 02:00, paylar salı 15:00.
    const m = motor();
    const rota = [{ ...sure('10', 'T1', 60, { bekleme: 60 }), tezgahlar: [{ id: 'T1', cevrim: 60, ayar: 0 }, { id: 'T3', cevrim: 60, ayar: 0 }] }, sure('20', 'T2', 60, { bag: [['10', 'b']] })];
    const st = durum(m, [{ id: 'S1', urun: 'R', adet: 2, termin: TERMIN }], { yon: 'geri' }, { elleBol: { 'S1.10': [{ adet: 1, m: 'T1' }, { adet: 1, m: 'T3' }] } }, { urunler: [{ id: 'R', rota }] });
    const { p } = coz(m, st);
    assert.deepEqual([yer(p, 'S1.10').S, yer(p, 'S1.10~2').S], [8 * 24 + 15, 8 * 24 + 15]);
    assert.ok(yer(p, 'S1.b10').S >= Math.max(yer(p, 'S1.10').C, yer(p, 'S1.10~2').C) - 1e-9);
    assert.ok(son(p, 'S1') <= TERMIN_SA, `bitiş ${son(p, 'S1')}`);
  });

  test('döngülü (ters sıralı) bağ hesabı kilitlemez: en geç başlama sayı ya da boş, plan döner', () => {
    const m = motor();
    const rota = [sure('10', 'T1', 60, { bag: [['20', 'b']] }), sure('20', 'T2', 60, { bag: [['10', 'b']] })];
    const p = coz1(m, rota) as Plan & { cx?: { jobs: Record<string, { enGec: number | null }> } };
    const enGec = p.cx?.jobs['S1']?.enGec;
    assert.ok(enGec === null || (typeof enGec === 'number' && Number.isFinite(enGec)), String(enGec));
  });
});

describe('3282 1c: başlamış ya da kilitli emir', () => {
  test('ilk adımı başlamış emrin kalan adımı geri yönde de bekletilmez', () => {
    const m = motor();
    const { p } = coz(m, durum(m, [S1], { yon: 'geri' }, { now: 9, gercek: { 'S1.10': { m: 'T1', S: 8 } } }));
    const a20 = Object.values(p.ops).find((o) => o.job === 'S1' && String(o['id']).endsWith('.20'));
    assert.ok(a20 && a20.S < 24, `ikinci adım ${String(a20?.S)}`);
  });
  // 4363: plan geriye planlanmayan emri söyler (kullanıcı kartı 10.12); 3282 1c'de uyarı yoktu.
  test('kilitli adımı olan emir geri yönde ileri dizilir; plan nedenini söyler', () => {
    const m = motor();
    const { p, e } = coz(m, durum(m, [S1], { yon: 'geri' }, { locks: { 'S1.10': { m: 'T1', S: 10 } } }));
    assert.ok(son(p, 'S1') < 24, `bitiş ${son(p, 'S1')}`);
    assert.deepEqual([...e.warn.filter((x) => x.t === 'geri').map((x) => x.txt)], ['S1: başlamış ya da kilitli adımı olduğu için geriye planlanmadı']);
  });

  test('4363: dondurma bölgesinin geçici kilidi emri durdurur ve söylenir; dizmenin yerinde kilidi sessizdir', () => {
    const m = motor();
    const gecici = coz(m, durum(m, [S1], { yon: 'geri' }, { locks: { 'S1.10': { m: 'T1', S: 10, gecici: 1 } } }));
    assert.deepEqual([...gecici.e.warn.filter((x) => x.t === 'geri').map((x) => x.txt)], ['S1: dondurulmuş bölgede adımı olduğu için geriye planlanmadı']);
    const yerinde = coz(m, durum(m, [S1], { yon: 'geri' }, { locks: { 'S1.10': { m: 'T1', S: 10, gecici: 1, yerinde: 1 } } }));
    assert.equal(yerinde.e.warn.filter((x) => x.t === 'geri').length, 0);
    assert.ok(son(yerinde.p, 'S1') < 24);
  });
});

describe('3282 1c: çalışmadan motor girdisine yön', () => {
  const calisma = (w: Kayit, param: Kayit = {}) => ({
    w: { famK: 0.3, mat: 'uyari', dondurma: 4, ...w }, param: { tampon: false, tamponZ: 0, acilPay: 0, ...param },
    down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [],
    D: { meta: { baslangic: '2026-01-05' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [],
      ayarlar: {}, siparisler: [{ id: 'S1', urun: 'U', adet: 1 }, { id: 'S2', urun: 'U', adet: 1 }, { id: 'S3', urun: 'U', adet: 1 }] },
  });
  test('yön ve tampon yoksa ileri, 0', () => {
    const st = motor().stKur(calisma({}));
    assert.equal(st.w['yon'], 'ileri');
    assert.equal(st.w['geriTampon'], 0);
    assert.deepEqual([...st.D.siparisler].map((s) => s['yon']), [undefined, undefined, undefined]);
  });
  test('planın yönü, geri tamponu ve emir yönü taşınır; tanımsız değer yok sayılır', () => {
    const st = motor().stKur(calisma({ yon: 'geri', yonEmir: { S1: 'ileri', S2: 'geri', S3: 'yana' } }, { geriTamponGun: 2 }));
    assert.equal(st.w['yon'], 'geri');
    assert.equal(st.w['geriTampon'], 2);
    assert.deepEqual([...st.D.siparisler].map((s) => s['yon']), ['ileri', 'geri', undefined]);
  });
});
