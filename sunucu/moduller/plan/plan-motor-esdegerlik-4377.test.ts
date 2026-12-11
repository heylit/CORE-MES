import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { MOTOR_AYARI_VARSAYILAN } from '#paylasilan/sozlesme/plan.ts';
import { devirPartisi } from '#paylasilan/devir-kurali.ts';
import { TESIS_SAAT_DILIMI } from '#paylasilan/zaman.ts';
import { calismayaMotorAyari } from './motor-ayari-kurallar.ts';
import { icAdimlar, isSuresi, numuneOrani, numuneliAdet, parcaSuresi } from './kurallar.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { motorKodu } from './plan-motoru.ts';

// 4377: sunucunun TS planı (kurallar.ts süre kuralları, servis.ts devirleriKur ve icAdimlar'ın kurduğu süreler) ile plan motoru (Kokpit,
// motor/engine.js compile) aynı rotadan aynı süreleri çıkarmalı. İki taraf aynı kuralı ayrı yazar (motor vm içinde düz betik, ithal
// edemez); bu test tohumlu rastgele rotalarla ikisini karşılaştırır. Veriler uydurmadır; tohum sabittir, saat okunmaz.
function tohumlu(tohum: number): () => number {
  let s = tohum >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
type Adim = {
  seq: number; tur: 'ic' | 'belirsiz' | 'adli' | 'dis';
  setup: number; cycle: number; cevrimdeParca: number | null; beklemeDk: number | null; dep: 'bagimli' | 'ortulu'; depQty: number | null;
  terminGun: number | null; numune: { n: number; N: number } | null;
};
type Ornek = { adet: number; fasonGun: number; adimlar: Adim[] };

function ornekUret(r: () => number): Ornek {
  const tam = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const sec = <T,>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
  const adet = sec([1, 2, 3, tam(4, 60), tam(61, 500)]);
  const n = tam(2, 5);
  const adimlar: Adim[] = [];
  for (let i = 0; i < n; i++) {
    const tur = i === 0 || r() < 0.7 ? 'ic' : sec(['belirsiz', 'adli', 'dis'] as const);
    const dep = i === 0 ? 'bagimli' : sec(['bagimli', 'ortulu'] as const);
    adimlar.push({
      seq: (i + 1) * 10, tur,
      setup: sec([0, tam(1, 90)]), cycle: sec([0.5, tam(1, 45), Math.round(r() * 600) / 100 + 0.01]),
      cevrimdeParca: tur === 'ic' ? sec([null, null, 1, tam(2, 12), 100]) : null,
      beklemeDk: sec([null, null, 0, tam(30, 2880)]),
      // Rota kısıtı (rota_adimi_devir_tutarli): akışlı bağın devir adedi zorunlu ve pozitif, bekleyende yok.
      dep, depQty: dep === 'ortulu' ? sec([1, tam(2, 40), tam(41, 600)]) : null,
      terminGun: tur === 'ic' ? null : sec([null, tam(1, 20)]),
      numune: tur === 'ic' && r() < 0.25 ? (() => { const N = Math.max(adet, 2); return { n: tam(1, N), N }; })() : null,
    });
  }
  return { adet, fasonGun: sec([7, 7, 3, 12]), adimlar };
}

const makine = (id: string, istasyon: string) => ({ id, code: `T${id}`, name: `Tezgah ${id}`, stationId: istasyon, status: 'aktif', aktif: true });
const istasyon = (id: string) => ({ id, code: `S${id}`, name: `Istasyon ${id}`, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true });
function rotaAdimi(a: Adim) {
  const ortak = { id: `50-o${String(a.seq)}`, seq: a.seq, opNo: a.seq, opId: '13', alts: [], altTimes: {}, ins: [], split: 'tek', minLot: 0,
    dep: a.dep, ...(a.depQty === null ? {} : { depQty: a.depQty }), ...(a.beklemeDk === null ? {} : { beklemeDk: a.beklemeDk }) };
  if (a.tur === 'ic') return { ...ortak, stationId: '10', setup: a.setup, cycle: a.cycle, ...(a.cevrimdeParca === null ? {} : { cevrimdeParca: a.cevrimdeParca }) };
  if (a.tur === 'dis') return { ...ortak, stationId: null, setup: 0, cycle: 0, kontrolDisi: true, terminGun: a.terminGun };
  if (a.tur === 'adli') return { ...ortak, stationId: null, setup: 0, cycle: 0, fason: true, fasonId: '900', terminGun: a.terminGun };
  return { ...ortak, stationId: null, setup: 0, cycle: 0, fason: true, terminGun: a.terminGun };
}
function motorGirdisi(o: Ornek) {
  const ROTA = {
    items: [{ id: '50', code: 'MM-1', name: 'Ornek govde', type: 'mamul', unit: 'ad', stock: 0 }],
    routes: { 50: { base: null, steps: o.adimlar.map(rotaAdimi) } },
    routeRevs: [{ id: '7', itemId: '50', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }],
  };
  const kayit = {
    version: 7, savedAt: 9, items: ROTA.items, opdefs: [{ id: '13', name: 'Islem' }], machines: [], routes: ROTA.routes,
    orders: [{ id: 'O1', no: 'E-1', itemId: '50', qty: o.adet, start: '2026-10-19', due: '2026-12-20', priority: 1, status: 'serbest' }],
  };
  const numuneAdetleri = Object.fromEntries(o.adimlar.filter((a) => a.numune).map((a) => [`E-1|${String(a.seq)}`, a.numune]));
  const kaynak = {
    durum: {
      ...ROTA, wcs: [{ id: '1', code: 'IM-1', name: 'Atolye', week: null, aktif: true }], stations: [istasyon('10')], machines: [makine('100', '10')],
      fasonFirms: [{ id: '900', name: 'ORN-Fason' }], people: [], calisanAdimlar: [],
      cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
    },
    ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null, insanliIstasyonlar: [], ekipUyeleri: {}, numuneAdetleri },
  };
  const calisma = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, kisitSurum: 2, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 4, rule: 'edd' },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: ['personel'], olaylar: [], plan: null,
  };
  const g = planGirdisi({ calisma: calismayaMotorAyari(calisma, { ...MOTOR_AYARI_VARSAYILAN, fasonGun: o.fasonGun }), kayit, kaynak, bugun: '2026-10-19' });
  assert.ok(g);
  return g.st;
}

type Aday = { m: string; run: number; tbRun: number; cyc: number; su: number; fas?: number; gun?: number };
type Islem = { id: string; adet: number; bekleme?: number; c: Aday[]; pr: [string, string][] };
type Hat = { sureGun: number };
type MotorBaglami = {
  compile: (st: unknown) => { ops: Islem[] }; stHazirla: (st: unknown) => unknown; ilkRun: (o: Islem, c: Aday, cx: unknown) => number;
  fasonBelirsizi: (w: unknown) => Hat; disKontrolHatti: (w: unknown) => Hat;
};
function motor(): MotorBaglami {
  const b = vm.createContext({ GIRDI_SAAT_DILIMI: TESIS_SAAT_DILIMI }); b['self'] = b;
  vm.runInContext(motorKodu(), b);
  return vm.runInContext('({ compile, stHazirla, ilkRun, fasonBelirsizi, disKontrolHatti })', b) as MotorBaglami;
}

// Sunucunun gözüyle süreler (dakika): isKur sureDk, devirleriKur devirDk / devirSonDk, icAdimlar fasonBekleGun. Rota doğrusaldır: her iç
// adımın öncülü bir önceki iç adımdır (arada fason varsa motor öncülü fason, sunucu fason beklemesi).
// Bilinen fark F1 (4377 bulgusu, karar bekliyor): motor firmalı fasonun süresini firma başına tutar: rotalardaki termin gününün en büyüğü, hiç
// yoksa motorun sabit 7 günü (motor/girdi.js tmiFasoncular, engine.js FASON_VARSAYILAN_GUN). Sunucu adım başına sayar: adımın termin günü,
// yoksa motor ayarının fason günü (icAdimlar). Kural birleşince firmaKurali kalkar.
const firmaKurali = (o: Ornek): Ornek => {
  const enBuyuk = Math.max(0, ...o.adimlar.filter((a) => a.tur === 'adli' && (a.terminGun ?? 0) > 0).map((a) => a.terminGun!));
  return { ...o, adimlar: o.adimlar.map((a) => (a.tur === 'adli' ? { ...a, terminGun: enBuyuk > 0 ? enBuyuk : 7 } : a)) };
};
function sunucuSureleri(o: Ornek) {
  const sureli = (a: Adim) => ({ ayarSuresiDk: String(a.setup), birimSureDk: String(a.cycle), cevrimdeParca: a.cevrimdeParca ?? undefined, numuneOrani: a.numune ? numuneOrani(a.numune.n, a.numune.N) : undefined });
  const icler = icAdimlar(o.adimlar.map((a) => ({ ...a, sira: a.seq,
    fason: a.tur === 'belirsiz' || a.tur === 'adli' ? { terminGun: a.terminGun } : null, kontrolDisi: a.tur === 'dis' ? { terminGun: a.terminGun } : null })), o.fasonGun);
  const sira = (a: Adim) => o.adimlar.findIndex((x) => x.seq === a.seq);
  return icler.map(({ a, fasonBekleGun }, n) => {
    const s = sureli(a);
    const onceki = n > 0 ? icler[n - 1]!.a : null;
    // Öncül bir önceki iç adım ve arada fason yoksa bağ rotadaki türüdür.
    const dogrudan = onceki !== null && sira(a) - sira(onceki) === 1;
    // Sunucu takvim beklemesi olan işte devri saymaz: öncülün bitişi + bekleme (servis.ts onculSiniri); motor da ardılı beklemeye bağlar.
    const akisli = dogrudan && a.dep === 'ortulu' && fasonBekleGun === 0;
    return {
      a, sureDk: isSuresi(a.setup, a.cycle, numuneliAdet(o.adet, s.numuneOrani), a.cevrimdeParca),
      devirDk: akisli ? parcaSuresi(sureli(onceki), devirPartisi(a.depQty, o.adet)) : null,
      devirSonDk: akisli ? parcaSuresi(s, devirPartisi(a.depQty, o.adet), false) : null,
      bekleGun: fasonBekleGun, akisli, onceki,
    };
  });
}

const yakin = (x: number, y: number) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x), Math.abs(y));

// Bir örneği iki taraftan hesaplar; farkları ve karşılaştırma sayılarını döner. Motorun takvim beklemesi adıma giden zincirdeki tezgâhsız
// işlemlerin günüdür (fason, dış kontrol, 4366 beklemesi): işlemin kendi günü, yoksa hattının süresi (engine.js compile FS ile aynı okuma).
function karsilastir(o: Ornek) {
  const m = motor();
  const st = m.stHazirla(motorGirdisi(o)) as { D: { fasoncular?: { id: string; sureGun: number }[] }; w: unknown };
  const cx = m.compile(st);
  const op = (id: string) => cx.ops.find((x) => x.id === id);
  const hatGunu = (h: string) => (h === '~belirsiz' ? m.fasonBelirsizi(st.w).sureGun : h === '~dis-kontrol' ? m.disKontrolHatti(st.w).sureGun
    : (st.D.fasoncular ?? []).find((f) => f.id === h)?.sureGun ?? 0);
  const farklar: string[] = [];
  const sayac = { sure: 0, devir: 0, bekleme: 0, firma: 0 };
  const fark = (ne: string, ts: number | null, mo: number | null) => {
    if (ts === null || mo === null ? ts !== mo : !yakin(ts, mo)) farklar.push(`${ne}: sunucu ${String(ts)}, motor ${String(mo)}`);
  };
  const firmaGunu = new Map(sunucuSureleri(firmaKurali(o)).map((x) => [x.a.seq, x.bekleGun]));
  const motorGunu = new Map<number, number>();
  for (const s of sunucuSureleri(o)) {
    const id = `O1.${String(s.a.seq)}`, mo = op(id);
    if (!mo) { farklar.push(`${id} motorda yok`); continue; }
    const c = mo.c[0]!;
    sayac.sure++;
    // Motorda akışlı bağ yalnız tezgâhlı öncülde devir demektir; fason ya da bekleme işlemine akışlı bağ onun bitişini bekler (engine.js schedule).
    const ilkBag = mo.pr[0], bagli = ilkBag ? op(ilkBag[0]) : undefined;
    fark(`${id} bağ türü (1 akışlı)`, s.akisli ? 1 : 0, ilkBag?.[1] === 'o' && bagli && !bagli.c[0]?.fas ? 1 : 0);
    fark(`${id} süre`, s.sureDk, (c.su + c.run) * 60);
    if (s.akisli) {
      sayac.devir++;
      const oc = op(`O1.${String(s.onceki!.seq)}`)!;
      fark(`${id} ilk devir`, s.devirDk, (oc.c[0]!.su + m.ilkRun(oc, oc.c[0]!, cx)) * 60);
      fark(`${id} son devir`, s.devirSonDk, c.tbRun * 60);
    }
    let gun = 0;
    for (let p = mo.pr[0], x = p && op(p[0]); x && x.c[0]?.fas; p = x.pr[0], x = p && op(p[0])) gun += Number(x.c[0].gun) || hatGunu(x.c[0].m.slice(1));
    motorGunu.set(s.a.seq, gun);
    if (s.bekleGun > 0) sayac.bekleme++;
    if (!yakin(s.bekleGun, gun) && yakin(firmaGunu.get(s.a.seq)!, gun)) sayac.firma++;
    else fark(`${id} takvim beklemesi (gün)`, s.bekleGun, gun);
  }
  return { farklar, sayac, motorGunu, sunucuGunu: new Map(sunucuSureleri(o).map((x) => [x.a.seq, x.bekleGun])) };
}

const ORNEK_SAYISI = 300;

describe('plan: sunucu TS planı ile motor aynı rotadan aynı süreyi çıkarır (4377)', () => {
  test(`${String(ORNEK_SAYISI)} tohumlu rastgele rota: süre, devir partileri, bağ türü ve takvim beklemesi aynı`, () => {
    const r = tohumlu(4377);
    const farklar: string[] = [];
    const toplam = { sure: 0, devir: 0, bekleme: 0, firma: 0 };
    for (let k = 0; k < ORNEK_SAYISI; k++) {
      const o = ornekUret(r);
      const s = karsilastir(o);
      for (const f of s.farklar) farklar.push(`#${String(k)} ${f} | ${JSON.stringify(o)}`);
      for (const a of Object.keys(toplam) as (keyof typeof toplam)[]) toplam[a] += s.sayac[a];
    }
    assert.deepEqual(farklar.slice(0, 10), [], `${String(farklar.length)} fark`);
    // Üreteç bozulup karşılaştırmalar boşalırsa test yeşil kalmasın: her dal yeterince sınansın.
    assert.ok(toplam.sure > 500 && toplam.devir > 100 && toplam.bekleme > 100, JSON.stringify(toplam));
  });

  test('bilinen fark F1: firmalı fasonun süresi motorda firma başına, sunucuda adım başına (karar bekliyor)', () => {
    const ic = (seq: number): Adim => ({ seq, tur: 'ic', setup: 10, cycle: 2, cevrimdeParca: null, beklemeDk: null, dep: 'bagimli', depQty: null, terminGun: null, numune: null });
    const adli = (seq: number, terminGun: number | null): Adim => ({ ...ic(seq), tur: 'adli', terminGun });
    // Aynı firmanın iki adımı: birinin termin günü yok, öbürününki 15. Sunucu ilkine motor ayarının fason gününü (7), motor firmanın 15 gününü verir.
    const a = karsilastir({ adet: 10, fasonGun: 7, adimlar: [ic(10), adli(20, null), ic(30), adli(40, 15), ic(50)] });
    assert.deepEqual([a.sunucuGunu.get(30), a.motorGunu.get(30)], [7, 15]);
    assert.deepEqual([a.sunucuGunu.get(50), a.motorGunu.get(50)], [15, 15]);
    // Termin günü hiç yoksa sunucu motor ayarının fason gününü (3), motor sabit 7 günü kullanır.
    const b = karsilastir({ adet: 10, fasonGun: 3, adimlar: [ic(10), adli(20, null), ic(30)] });
    assert.deepEqual([b.sunucuGunu.get(30), b.motorGunu.get(30)], [3, 7]);
    assert.deepEqual([a.farklar, b.farklar], [[], []]);
  });
});
