import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { taslakKomutu, type TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { motorKodu } from './plan-motoru.ts';
import { catismalar, digerDegisiklikleri, imza, komutAdi, komutAnahtarlari, secimeGore, siraFarki, siraUygula } from './taslak-kurallar.ts';

// 4211 (karar 1 A, 2 a): elle plan sırası. Taslak komutu w.sira'yı yazar; motor sıradaki emri kuraldan önce dağıtır. Veriler uydurmadır.
const k = { kim: 'ORN-Planlamaci', sayfa: 'Kokpit', t: 1, kilitYetkisi: true };
const calisma = (ek: Record<string, unknown> = {}) => ({
  dataVer: 3, kapali: [], locks: {}, w: { dondurma: 4, mat: 'uyari' }, param: { tampon: false },
  plan: { dataVer: 3, ops: { 'S1.10': { m: 'T1', S: 8, job: 'S1' }, 'S2.10': { m: 'T1', S: 16, job: 'S2' } } },
  D: { siparisler: [{ id: 'S1' }, { id: 'S2' }, { id: 'S3' }] },
  ...ek,
});
type Yazilan = { w: { sira?: string[] }; bekleyen: { ne: string; isler: string[]; geri: { yol: string[]; id?: string; once?: unknown }[] }[] };
const sira = (l: string[], isler: string[]): TaslakKomutu => ({ tur: 'sira', sira: l, isler });

describe('4211: sıra komutu', () => {
  test('sıra yazılır; dizme yalnız istenen emirleri yeniden dizer; geri yaması alanı kaldırır', () => {
    const r = siraUygula(calisma(), ['S2', 'S1'], ['S1', 'S2'], k);
    assert.ok(!('hata' in r) && r.degisti);
    const d = r.deger as Yazilan;
    assert.deepEqual(d.w.sira, ['S2', 'S1']);
    assert.deepEqual(d.bekleyen.at(-1)!.isler, ['S1', 'S2']);
    assert.deepEqual(d.bekleyen.at(-1)!.geri, [{ yol: ['w'], id: 'sira' }]);
  });

  test('eski sıra geri yamasında durur; boş liste elle sırayı kaldırır', () => {
    const r = siraUygula(calisma({ w: { sira: ['S1'] } }), [], ['S1'], k);
    assert.ok(!('hata' in r) && r.degisti);
    const d = r.deger as Yazilan;
    assert.equal('sira' in d.w, false);
    assert.deepEqual(d.bekleyen.at(-1)!.geri, [{ yol: ['w'], id: 'sira', once: ['S1'] }]);
    assert.equal(d.bekleyen.at(-1)!.ne, 'Plan sırası değişti');
  });

  test('çalışmada olmayan emir sıradan düşer, komut yine uygulanır (biten emir sırayı bozmaz)', () => {
    const r = siraUygula(calisma(), ['S9', 'S2'], ['S2', 'S9'], k);
    assert.ok(!('hata' in r) && r.degisti);
    const d = r.deger as Yazilan;
    assert.deepEqual(d.w.sira, ['S2']);
    assert.deepEqual(d.bekleyen.at(-1)!.isler, ['S2']);
  });

  test('sıra değişmediyse ya da dizilecek emir kalmadıysa değişiklik yazılmaz; plan yokken uygulanamaz', () => {
    const ayni = siraUygula(calisma({ w: { sira: ['S2'] } }), ['S2'], ['S2'], k);
    assert.ok(!('hata' in ayni) && !ayni.degisti);
    const yok = siraUygula(calisma(), ['S9'], ['S9'], k);
    assert.ok(!('hata' in yok) && !yok.degisti);
    const planYok = siraUygula(calisma({ plan: null }), ['S1'], ['S1'], k);
    assert.ok('hata' in planYok && planYok.hata.tur === 'cakisma');
  });

  test('sözleşme: aynı emir iki kez verilemez, dizilecek liste boş olamaz', () => {
    assert.equal(taslakKomutu.safeParse(sira(['S1', 'S1'], ['S1'])).success, false);
    assert.equal(taslakKomutu.safeParse(sira(['S1'], [])).success, false);
    assert.equal(taslakKomutu.safeParse(sira([], ['S1'])).success, true);
  });

  test('ad: kişinin okuyacağı satır', () => {
    assert.equal(komutAdi(sira(['S2', 'S1'], ['S1', 'S2'])), '2 emir elle sırada; 2 emir yeniden dizilecek');
    assert.equal(komutAdi(sira([], ['S1'])), 'Elle sıra kaldırıldı');
  });
});

describe('4211: sıra çatışması', () => {
  test('yeri değişen emirler sayılır', () => {
    assert.deepEqual(siraFarki(['A', 'B', 'C'], ['B', 'A', 'C']), ['A', 'B']);
    assert.deepEqual(siraFarki(['A'], ['A', 'B']), ['B']);
    assert.deepEqual(siraFarki([], []), []);
  });

  test('komutun anahtarları bütün sıra ve tabandaki sıraya göre yeri değişen emirlerdir', () => {
    const taban = imza(calisma({ w: { sira: ['S1', 'S2'] } }));
    assert.deepEqual(komutAnahtarlari(sira(['S2', 'S1'], ['S1', 'S2']), taban), ['sira', 'emir:S1', 'emir:S2']);
    assert.deepEqual(komutAnahtarlari(sira(['S1', 'S2', 'S3'], ['S3']), taban), ['sira', 'emir:S3']);
  });

  // Risk 4211-1: sıra tek kayıttır, komut bütün listeyi yazar. Ayrık iki değişiklik de çatışır; yoksa başkasınınki sessizce ezilirdi.
  test('başkasının ayrık sıra değişikliği de sıra komutuyla çatışır; onunki seçilirse komut düşer, benimki seçilirse kalır', () => {
    const w = (l: string[]) => calisma({ w: { dondurma: 4, mat: 'uyari', sira: l } });
    const taban = imza(w(['A', 'B', 'C', 'D'])), simdi = imza(w(['B', 'A', 'C', 'D', 'E']));
    const d = digerDegisiklikleri(taban, simdi);
    assert.equal(d.sira, true);
    assert.deepEqual([...d.emir], []);
    const l = [{ komut: sira(['A', 'B', 'D', 'C'], ['C', 'D']), ne: 'sıra' }];
    assert.deepEqual(catismalar(taban, simdi, l).map((c) => [c.anahtar, c.ad]), [['sira', 'Plan sırası']]);
    assert.equal(secimeGore(taban, simdi, l, {}), null);
    assert.deepEqual(secimeGore(taban, simdi, l, { sira: 'onun' }), []);
    assert.deepEqual(secimeGore(taban, simdi, l, { sira: 'benim' })?.map((x) => x.ne), ['sıra']);
  });

  test('başkası sırayı değiştirmediyse sıra komutu çatışmaz; başkasının sırası başka emir komutuyla çatışmaz', () => {
    const taban = imza(calisma({ w: { dondurma: 4, mat: 'uyari', sira: ['S1'] } }));
    assert.deepEqual(catismalar(taban, taban, [{ komut: sira(['S2', 'S1'], ['S1', 'S2']), ne: 'sıra' }]), []);
    const simdi = imza(calisma({ w: { dondurma: 4, mat: 'uyari', sira: ['S2', 'S1'] } }));
    assert.deepEqual(catismalar(taban, simdi, [{ komut: { tur: 'yon', emirId: 'S2', yon: 'geri' }, ne: 'yön' }]), []);
  });

  test('sıra alanından önce açılmış taslağın imzası boş sayılır', () => {
    const { sira: _, ...eski } = imza(calisma());
    const d = digerDegisiklikleri(eski, imza(calisma()));
    assert.equal(d.sira, false);
    assert.equal(d.bos, true);
  });
});

// Motor: tek tezgâh, iki emir; kural (termin) S1'i önce alır. Elle sıra S2'yi öne geçirir.
type Kayit = Record<string, unknown>;
interface Plan { ops: Record<string, Kayit & { S: number; C: number; job: string }> }
interface Ic {
  W0: Kayit;
  stHazirla: (st: unknown) => Kayit;
  schedule: (st: unknown, kip: string, taban: unknown) => Plan;
  stKur: (S: unknown) => { sira?: Record<string, number> };
}
function motor(): Ic {
  const b = vm.createContext({}); b['self'] = b;
  vm.runInContext(motorKodu(), b);
  return vm.runInContext('({ W0, stHazirla, schedule, stKur })', b) as Ic;
}
const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
const HAFTA_ICI = Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []]));
const icAdim = (k: string, bag?: string) => ({ k, ad: `OP ${k}`, tezgahlar: [{ id: 'T1', cevrim: 60, ayar: 0 }], ...(bag ? { bag: [[bag, 'b']] } : {}) });
function durum(m: Ic, siparisler: Kayit[], ek: Kayit = {}, w: Kayit = {}, ekD: Kayit = {}) {
  return m.stHazirla({
    D: {
      meta: { baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00' }], calismaGunleri: HAFTA_ICI,
      tezgahlar: [{ id: 'T1', grup: 'G' }], personel: [{ id: 'P1', vardiya: 'V1', gruplar: ['G'], ayar: true }],
      malzemeler: [], urunler: [{ id: 'U', rota: [icAdim('10')] }], siparisler, ...ekD,
    },
    now: 8, down: [], ekMesai: [], eksik: [], locks: {}, pref: {}, boost: {}, gercek: {}, sapma: {}, saGecik: {}, ogren: {},
    ...ek, w: { ...m.W0, tampon: false, ...w },
  });
}
const son = (p: Plan, job: string) => Math.max(...Object.values(p.ops).filter((o) => o.job === job).map((o) => o.C));
const ilk = (p: Plan, job: string) => Math.min(...Object.values(p.ops).filter((o) => o.job === job).map((o) => o.S));
const EMIRLER = [
  { id: 'S1', urun: 'U', adet: 3, termin: '2026-01-07 16:00', oncelik: 1 },
  { id: 'S2', urun: 'U', adet: 3, termin: '2026-01-16 16:00', oncelik: 4 },
  { id: 'S3', urun: 'U', adet: 3, termin: '2026-01-09 16:00' },
];

describe('4211: motor elle sırayı kesin uygular', () => {
  test('sırasız: kural yakın termini ve yüksek önceliği önce alır', () => {
    const m = motor();
    const p = m.schedule(durum(m, EMIRLER), 'yeni', null);
    assert.ok(ilk(p, 'S1') < ilk(p, 'S3') && ilk(p, 'S3') < ilk(p, 'S2'), JSON.stringify([ilk(p, 'S1'), ilk(p, 'S2'), ilk(p, 'S3')]));
  });

  test('sıradaki emir termin ve öncelikten önce gelir; sırasızlar kuralla arkadan', () => {
    const m = motor();
    const p = m.schedule(durum(m, EMIRLER, { sira: { S2: 0 } }), 'yeni', null);
    assert.ok(ilk(p, 'S2') < ilk(p, 'S1') && ilk(p, 'S1') < ilk(p, 'S3'), JSON.stringify([ilk(p, 'S1'), ilk(p, 'S2'), ilk(p, 'S3')]));
  });

  test('sıradakiler kendi aralarında listedeki sırayla; öncelik kuralı da geçemez', () => {
    const m = motor();
    for (const rule of ['edd', 'oncelik']) {
      const p = m.schedule(durum(m, EMIRLER, { sira: { S3: 0, S2: 1 } }, { rule }), 'yeni', null);
      assert.ok(ilk(p, 'S3') < ilk(p, 'S2') && ilk(p, 'S2') < ilk(p, 'S1'), `${rule} ${JSON.stringify([ilk(p, 'S1'), ilk(p, 'S2'), ilk(p, 'S3')])}`);
    }
  });

  test('çalışmadan motor girdisine: w.sira yer haritası olur; tekrar ve geçersiz satır yok sayılır', () => {
    const st = motor().stKur({
      w: { famK: 0.3, mat: 'uyari', dondurma: 4, sira: ['S2', 7, 'S1', 'S2'] }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
      down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [],
      D: { meta: { baslangic: '2026-01-05' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], ayarlar: {}, siparisler: [{ id: 'S1', urun: 'U', adet: 1 }] },
    });
    assert.deepEqual({ ...st.sira }, { S2: 0, S1: 2 });
  });

  // Risk 4211-2: emir kimliği nesne prototipinin bir adı olsa da yeri yalnız elle sıradan gelir; sırasız iş yine dağıtılır.
  test('prototip adlı emir kimliği: sırasızken de dağıtılır; elle sıraya kendi adıyla girer', () => {
    const m = motor();
    const adli: Kayit[] = EMIRLER.map((e, i) => ({ ...e, id: ['constructor', 'toString', e.id][i] }));
    const p = m.schedule(durum(m, adli, { sira: {} }), 'yeni', null);
    for (const job of ['constructor', 'toString', 'S3']) assert.ok(Number.isFinite(ilk(p, job)), job);
    const st = m.stKur({
      w: { famK: 0.3, mat: 'uyari', dondurma: 4, sira: ['__proto__', 'toString'] }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
      down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [],
      D: { meta: { baslangic: '2026-01-05' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], ayarlar: {}, siparisler: [] },
    });
    assert.deepEqual(Object.entries(st.sira ?? {}), [['__proto__', 0], ['toString', 1]]);
  });

  // 4194 ile kesişim: rotadaki fason (2 gün) ardından kaynağında muayene payı (3 gün) sıra ve geri yönde de sayılır. Muayene payı sunucu
  // motorunda (emirler.js fasonBeklemeleriniEkle) ardıl adımın önüne "hemen" çıkan bekleme adımı olarak girer; rota burada o biçimde
  // kurulur. Ölçü iki iç adım arasıdır; şimdiki saate bağlı değildir.
  test('geri yönlü ve sırada öne alınan emirde fason + muayene beklemesi düşülmez', () => {
    const m = motor();
    const D: Kayit = {
      urunler: [{ id: 'U', rota: [icAdim('10')] }, { id: 'UF', rota: [icAdim('10'), { k: '20', ad: 'Kaplama', fason: 'F', fasonGun: 2, bag: [['10', 'b']] },
        { k: 'f30', ad: 'fason', bag: [['20', 'b']], aile: '', fason: 'M', tezgahlar: [] }, icAdim('30', 'f30')] }],
      fasoncular: [{ id: 'F', ad: 'Fason', sureGun: 2, cikisGunleri: GUN, cikisSaat: 16 }, { id: 'M', ad: 'fason', hemen: true, sureGun: 3, kapasite: null, cikisGunleri: GUN }],
      siparisler: [{ id: 'S1', urun: 'UF', adet: 2, termin: '2026-01-30 16:00' }, { id: 'S2', urun: 'U', adet: 8, termin: '2026-01-06 16:00' }],
    };
    for (const yon of ['ileri', 'geri']) {
      const p = m.schedule(durum(m, D['siparisler'] as Kayit[], { sira: { S1: 0 } }, { yon }, { urunler: D['urunler'], fasoncular: D['fasoncular'] }), 'yeni', null);
      const a10 = p.ops['S1.10'], a30 = p.ops['S1.30'];
      assert.ok(a10 && a30, `${yon}: iki iç adım yerleşir`);
      assert.ok(a30.S - a10.C >= 5 * 24 - 1e-6, `${yon}: ardıl ${String(a30.S - a10.C)} sa sonra (fason 2 + muayene 3 gün)`);
      assert.ok(son(p, 'S1') <= 25 * 24 + 16 + 1e-6, `${yon}: termine yetişir`);
    }
  });
});
