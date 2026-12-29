import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { cikarmaEkle, cikarmaIsaretleri, cikarmaKaldir, cikarmaOku } from '#paylasilan/plan-cikarilan.ts';
import { degerlendirmeSonucu, type DegerlendirmeIstegi, type TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import type { GeriYama, KomutKisisi } from './atolye-komutlari-kurallar.ts';
import { cikmaKarari } from './cikarma-kurallar.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { planGirdisi, sahaBindir, tasimaTakvimi } from './plan-girdisi.ts';
import { motorKodu } from './plan-motoru.ts';
import { planaAlmaHesabi } from './plana-al.ts';
import { catismalar, dizImzasi, imza, komutAdi, komutUygula, oynat, type TaslakHesaplari } from './taslak-kurallar.ts';
import { tasimaHesabi } from './tasima.ts';

// 5388 (kullanıcı kararı a): Kokpit'te plandan çıkarılan emir, planlamacı geri koyana kadar dışarıda kalır. Komutlar taslak kuralından geçer,
// plan gerçek motorla dizilir. Canlıya alma plandan-cikar-canli.test.ts'tedir. Şimdi pazartesi 19.10 08:00 (tesis), vardiya 08:00-20:00,
// hafta içi, hazırlık süresi 0. Veriler uydurmadır.

type Nesne = Record<string, unknown>;
type Is = { job: string; m: string; S: number; C: number };
type Kol = { n: number; m: number };
interface Emir { rota: string; adet?: number; parentId?: string; kol?: Kol; besler?: { ust: string; op: number }; status?: string }
type Emirler = Record<string, Emir>;
interface Saha { opStatus?: Record<string, string>; opYer?: Nesne; calisma?: Nesne; w?: Nesne }

// Rota "istasyon:dakika"; F fason (2 gün), sonundaki b adım birden çok tezgâha bölünebilir demektir.
const urunOf = (rota: string): string => `u${rota.replace(/[^0-9a-zA-Z]/g, '_')}`;
const adimlar = (rota: string) => rota.split(' ').map((x, i) => {
  const ortak = { id: `${urunOf(rota)}-o${String(i)}`, seq: (i + 1) * 10, opNo: (i + 1) * 10, opId: '13', setup: 0, alts: [], altTimes: {}, ins: [] as { itemId: string; qty: number }[] };
  if (x === 'F') return { ...ortak, stationId: null, fasonId: 'F1', terminGun: 2, cycle: 0 };
  const [st, dk] = x.split(':');
  return { ...ortak, stationId: st, cycle: parseFloat(dk!), split: dk!.endsWith('b') ? 'bol' : 'tek' };
});
const MAKINELER = [['10', '100', 'T1'], ['11', '110', 'A1'], ['11', '111', 'A2'], ['20', '200', 'F1']] as const;
const kayit = (e: Emirler) => ({
  version: 7, savedAt: 9,
  items: [...new Set(Object.values(e).map((x) => x.rota))].map((r) => ({ id: urunOf(r), code: `MM-${urunOf(r)}`, name: `Ornek ${urunOf(r)}`, type: 'mamul' })),
  opdefs: [{ id: '13', name: 'Isleme' }], fasonFirms: [{ id: 'F1', name: 'Deneme Kaplama' }],
  machines: MAKINELER.map(([st, id, code]) => ({ id, code, name: code, stationId: st, plan: { id, ad: code, grup: st, ucret: 750, verim: 1, vardiyalar: ['3'], opOran: 0 } })),
  routes: Object.fromEntries([...new Set(Object.values(e).map((x) => x.rota))].map((r) => [urunOf(r), { base: null, steps: adimlar(r) }])),
  orders: [],
});
const kaynak = (e: Emirler, s: Saha) => ({
  durum: {
    ...kayit(e),
    routeRevs: Object.values(e).map((x, i) => ({ id: String(i + 1), itemId: urunOf(x.rota), status: 'yururlukte' })),
    wcs: [{ id: '1', code: 'IM-1', name: 'Talasli', week: null, aktif: true }],
    stations: [...new Set(MAKINELER.map(([st]) => st))].map((id) => ({ id, code: `I${id}`, name: `I${id}`, wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true })),
    machines: MAKINELER.map(([st, id, code]) => ({ id, code, name: code, stationId: st, status: 'aktif', aktif: true })),
    people: [],
    cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '20:00', breaks: [] }], holidays: [] },
    emirler: {
      orders: Object.entries(e).map(([id, x], i) => ({
        id, no: `ORN-${id}`, itemId: urunOf(x.rota), qty: x.adet ?? 1, start: '2026-10-19', due: `2026-10-${String(20 + i)}`, priority: 2, note: '', status: x.status ?? 'serbest',
        parentId: x.parentId ?? null, kol: x.kol ?? null, ...(x.besler ? { besleme: { ust: x.besler.ust, ustDugum: '0', ustOpNo: x.besler.op, birim: 1 } } : {}),
      })),
      opStatus: s.opStatus ?? {}, opProg: {}, opYer: s.opYer ?? {},
    },
  },
  ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null },
});
const BUGUN = '2026-10-19', AN = Date.parse('2026-10-19T05:00:00Z');
const KISI: KomutKisisi = { kim: 'ORN-Planlamaci', sayfa: 'Kokpit', t: AN, kilitYetkisi: true };
const YETKISIZ: KomutKisisi = { ...KISI, kilitYetkisi: false };
const HESAP: TaslakHesaplari = { tasima: tasimaHesabi, planaAlma: planaAlmaHesabi, takvim: tasimaTakvimi, saha: sahaBindir };

// Çalışmayı kaynakla birleştirir; okuma eki (cikarmaEki) sayfanın ve sunucunun gördüğü gibi yerindedir.
function tazele(c: Nesne, e: Emirler, s: Saha = {}): Nesne {
  let S = c;
  for (let i = 0; i < 5; i++) {
    const g = planGirdisi({ calisma: S, kayit: kayit(e), kaynak: kaynak(e, s), bugun: BUGUN });
    assert.ok(g);
    const ayni = g.S['dataVer'] === S['dataVer'];
    S = g.S;
    if (ayni) return S;
  }
  return assert.fail('birleşme kararlı değil');
}
async function hesapla(c: Nesne, e: Emirler, istek: DegerlendirmeIstegi, s: Saha = {}): Promise<Nesne> {
  const r = await degerlendirmeYap({ calisma: c, kayit: kayit(e), kaynak: kaynak(e, s), bugun: BUGUN, istek }, AN);
  assert.ok(r && !('hata' in r), JSON.stringify(r));
  const y = degerlendirmeSonucu.parse(r.sonuc);
  return y.tur === 'plan-uygula' || y.tur === 'plan-kur' ? y.plan as Nesne : assert.fail(y.tur);
}
const kaydet = (c: Nesne, plan: Nesne): Nesne => ({ ...c, bekleyen: [], plan: { ...plan, dataVer: c['dataVer'] } });
async function kur(e: Emirler, s: Saha = {}): Promise<Nesne> {
  const bos: Nesne = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: BUGUN }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 0, sure: 1, ...s.w },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null, ...s.calisma,
  };
  const c = tazele(bos, e, s);
  return kaydet(c, await hesapla(c, e, { tur: 'plan-kur' }, s));
}
// Motorun iç işlevleri, sayfadaki gibi tek kapsamda.
function motorIci<T>(ne: string): T {
  const b = vm.createContext({});
  b['self'] = b;
  vm.runInContext(motorKodu(), b);
  return vm.runInContext(ne, b) as T;
}
// Kokpit'in yaptığı: komut yazılır, değişen emirler dizilir.
function komut(c: Nesne, k: TaslakKomutu, kisi: KomutKisisi = KISI): { c: Nesne; uyari?: string } {
  const r = komutUygula(c, k, kisi, HESAP);
  assert.ok(!('hata' in r), JSON.stringify(r));
  return { c: r.deger as Nesne, ...('uyari' in r && r.uyari !== undefined ? { uyari: r.uyari } : {}) };
}
async function diz(c: Nesne, e: Emirler, s: Saha = {}, isler?: string[]): Promise<Nesne> {
  const t = tazele(c, e, s), l = isler ?? [...new Set((t['bekleyen'] as { isler: string[] }[]).flatMap((x) => x.isler))];
  return l.length === 0 ? t : kaydet(t, await hesapla(t, e, { tur: 'plan-uygula', isler: l.includes('*') ? ['*'] : l }, s));
}
const yap = async (c: Nesne, e: Emirler, k: TaslakKomutu, s: Saha = {}): Promise<Nesne> => diz(komut(c, k).c, e, s);
const cikar = (...emirler: string[]): TaslakKomutu => ({ tur: 'plandan-cikar', emirler });

const opsOf = (c: Nesne): Record<string, Is> => (c['plan'] as { ops: Record<string, Is> }).ops;
const isleri = (c: Nesne, ...emirler: string[]): string[] => Object.keys(opsOf(c)).filter((id) => emirler.includes(id.slice(0, id.lastIndexOf('.')))).sort();
const yuvarla = (x: number): number => Math.round(x * 100) / 100;
const saatler = (c: Nesne): string[] => Object.entries(opsOf(c)).map(([id, r]) => `${id} ${r.m} ${String(yuvarla(r.S))}-${String(yuvarla(r.C))}`).sort();
const nedeni = (c: Nesne, id: string): Nesne | undefined => (c['plan'] as { failNeden?: Record<string, Nesne> }).failNeden?.[id];
const isaretler = (c: Nesne) => cikarmaIsaretleri(c);
const UC: Emirler = { A: { rota: '10:120 20:60' }, B: { rota: '10:120 20:60' }, C: { rota: '10:120' } };

describe('5388: plandan çıkarılan emir dışarıda kalır (motor ve taslak kuralı)', () => {
  test('K1, K2: emrin bütün adımları plandan kalkar, boşalan yere sonraki işler gelir; kilitli iş kaymaz', async () => {
    const c = await kur(UC);
    assert.deepEqual(saatler(c).filter((x) => x.includes(' 100 ')), ['A.10 100 8-10', 'B.10 100 10-12', 'C.10 100 12-14']);
    const y = await yap(c, UC, cikar('A'));
    assert.deepEqual(isleri(y, 'A'), []);
    assert.deepEqual([nedeni(y, 'A.10'), nedeni(y, 'A.20')], [{ kod: 'cikarildi' }, { kod: 'cikarildi' }]);
    assert.deepEqual(isaretler(y), { A: 'disarida' });
    const bastan = await diz(y, UC, {}, ['*']);
    assert.deepEqual(saatler(bastan).filter((x) => x.includes(' 100 ')), ['B.10 100 8-10', 'C.10 100 10-12']);
    const kilitli = { ...c, locks: { 'C.10': { m: '100', S: 12 } } };
    assert.deepEqual(saatler(await diz(komut(kilitli, cikar('A')).c, UC, {}, ['*'])).filter((x) => x.includes(' 100 ')), ['B.10 100 8-10', 'C.10 100 12-14']);
  });

  test('K8: hiçbir dizme çıkarılanı geri getirmez: başka emir, bütün plan, sıfırdan kurma, veri yenilemesi, yön ve plan sırası', async () => {
    const y = await yap(await kur(UC), UC, cikar('A'));
    const yollar: [string, Nesne][] = [
      ['başka emir', await diz(y, UC, {}, ['B'])], ['kendisi istenmeden bütün plan', await diz(y, UC, {}, ['*'])],
      ['sıfırdan', kaydet(y, await hesapla(y, UC, { tur: 'plan-kur' }))],
      ['bütün planı baştan kurma komutu', await yap(y, UC, { tur: 'yeniden-planla', isler: ['*'], kilitKaldir: true })],
      ['yön', await yap(y, UC, { tur: 'yon', emirId: 'A', yon: 'geri' })],
      ['plan sırası', await yap(y, UC, { tur: 'sira', sira: ['A', 'C', 'B'], isler: ['A', 'B', 'C'] })],
      ['başka emri taşıma', await yap(y, UC, { tur: 'tasi', isId: 'C.10', tezgah: '100', baslangic: 32 })],
    ];
    const cogalan = { ...UC, Y: { rota: '10:60' } };
    yollar.push(['yeni emir', await diz(y, cogalan, {}, ['Y'])]);
    for (const [ad, s] of yollar) { assert.deepEqual(isleri(s, 'A'), [], ad); assert.deepEqual(isaretler(s), { A: 'disarida' }, ad); }
    assert.deepEqual(isleri(yollar.at(-1)![1], 'Y'), ['Y.10']);
  });

  test('K3: başlamış adım yeri ve saatiyle kalır, ötekiler çıkar; bölünmüş adımın payı başlamışsa bütün adım kalır', async () => {
    const saha: Saha = { calisma: { gercek: { 'A.10': { S: 8, m: '100' } } } };
    const c = await kur(UC, saha), y = await yap(c, UC, cikar('A'), saha);
    assert.deepEqual(isleri(y, 'A'), ['A.10']);
    assert.deepEqual([opsOf(y)['A.10']!.S, opsOf(y)['A.10']!.m], [opsOf(c)['A.10']!.S, '100']);
    assert.deepEqual(nedeni(y, 'A.20'), { kod: 'cikarildi' });
    const okuma = cikarmaOku({ ...y, gercek: { 'B.10~2': { S: 8 } }, w: { cikarilan: { B: 'disarida' } } });
    assert.deepEqual([okuma.cikan('B.10'), okuma.cikan('B.10~1'), okuma.cikan('B.20')], [false, false, true]);
  });

  test('K4: gönderilmiş fason ve dönüş günü yerinde kalır, sonrası çıkar; gönderilmemiş fason çıkar', async () => {
    const e: Emirler = { A: { rota: '10:120 F 20:60' }, B: { rota: '10:120' } };
    const gitti: Saha = { opStatus: { 'A|root|1': 'tamam' }, opYer: { 'A|root|2': { fasonId: 'F1', terminGun: 2, gidis: '2026-10-19T07:00:00+03:00' } } };
    const c = await kur(e, gitti), y = await yap(c, e, cikar('A'), gitti);
    assert.deepEqual(isleri(y, 'A'), ['A.20']);
    assert.deepEqual([opsOf(y)['A.20']!.S, opsOf(y)['A.20']!.C], [opsOf(c)['A.20']!.S, opsOf(c)['A.20']!.C]);
    assert.deepEqual(isleri(await yap(await kur(e), e, cikar('A')), 'A'), []);
  });

  test('K5: kilitli emir yetkiliyle çıkar, kilidi kalkar, Geri al ikisini getirir; yetkisizde yalnız o kalır, hepsi kilitliyse komut reddedilir', async () => {
    const kilit = { 'A.10': { m: '100', S: 8 } }, c: Nesne = { ...await kur(UC), locks: kilit };
    const r = komut(c, cikar('A')).c;
    assert.deepEqual([r['locks'], isaretler(r)], [{}, { A: 'disarida' }]);
    // Satırın geri yaması önceki kaydı birebir verir.
    const g = structuredClone(r);
    for (const y of ((r['bekleyen'] as { geri: GeriYama[] }[]).at(-1)!).geri) {
      const h = y.yol.reduce<Nesne>((o, a) => o[a] as Nesne, g);
      if ('once' in y) h[y.id!] = y.once; else delete h[y.id!];
    }
    assert.deepEqual([g['locks'], g['w']], [c['locks'], c['w']]);

    const iki = komut(c, cikar('A', 'B'), YETKISIZ);
    assert.deepEqual([isaretler(iki.c), iki.c['locks']], [{ B: 'disarida' }, kilit]);
    assert.match(iki.uyari!, /plan kilitleme yetkisi ister; planda kaldı: ORN-A\./);
    const hepsi = komutUygula(c, cikar('A'), YETKISIZ, HESAP);
    assert.ok('hata' in hepsi && hepsi.hata.tur === 'yetki' && hepsi.hata.ileti.includes('ORN-A'), JSON.stringify(hepsi));
    // Sonradan kilitlenen emir taslağın satırını bozmaz: yalnız o düşer, adı söylenir.
    const o = oynat(c, [{ komut: cikar('A') }, { komut: cikar('B') }], YETKISIZ, HESAP);
    assert.deepEqual([o.hatalar, isaretler(o.deger as Nesne)], [[null, null], { B: 'disarida' }]);
    assert.match(o.uyarilar[0]!, /ORN-A/);
    assert.equal(o.uyarilar[1], null);
    // Yetkisizin Geri al'ı satırını düşürür; başkasının kilidi yerindedir.
    assert.deepEqual((oynat(c, [], YETKISIZ, HESAP).deger as Nesne)['locks'], kilit);
  });

  test('K6: elle bölmenin adetleri çıkınca durur, geri konunca aynıdır; motorun böldüğü adım da bütün paylarıyla çıkar', async () => {
    const e: Emirler = { A: { rota: '11:10', adet: 10 }, B: { rota: '10:120' } };
    const paylar = [{ adet: 7, tezgah: '110' }, { adet: 3, tezgah: '111' }];
    const bolunmus = await yap(await kur(e), e, { tur: 'elle-bol', isId: 'A.10', paylar });
    const once = saatler(bolunmus).filter((x) => x.startsWith('A'));
    assert.equal(once.length, 2);
    const y = await yap(bolunmus, e, cikar('A'));
    assert.deepEqual([isleri(y, 'A'), y['elleBol']], [[], bolunmus['elleBol']]);
    const geri = await yap(y, e, { tur: 'yeniden-planla', isler: ['A'], kilitKaldir: true });
    assert.deepEqual([saatler(geri).filter((x) => x.startsWith('A')), isaretler(geri)], [once, {}]);

    const m: Emirler = { A: { rota: '11:60b', adet: 20 } }, c = await kur(m);
    assert.ok(isleri(c, 'A').length > 1, 'motor böldü');
    assert.deepEqual(isleri(await yap(c, m, cikar('A')), 'A'), []);
  });

  describe('K7: alt emirler', () => {
    // B, A'nın 20. adımını besler; T, B'nin 20. adımını.
    const e: Emirler = { A: { rota: '10:120 20:60 10:30' }, B: { rota: '10:60 20:30', besler: { ust: 'A', op: 20 } }, T: { rota: '10:45 20:15', besler: { ust: 'B', op: 20 } }, Z: { rota: '10:120' } };
    test('ana emir altları ve altın altıyla çıkar, geri konunca döner; elle çıkarılmış alt dışarıda kalır', async () => {
      const c = await kur(e), y = await yap(c, e, cikar('A'));
      assert.deepEqual([isleri(y, 'A', 'B', 'T'), isaretler(y)], [[], { A: 'disarida' }]);
      const geri = await yap(y, e, { tur: 'yeniden-planla', isler: ['A'] });
      assert.deepEqual([isleri(geri, 'A', 'B', 'T'), isaretler(geri)], [isleri(c, 'A', 'B', 'T'), {}]);

      const once = await yap(c, e, cikar('T')), ikisi = await yap(once, e, cikar('A'));
      assert.deepEqual(isaretler(ikisi), { A: 'disarida', T: 'disarida' });
      const don = await yap(ikisi, e, { tur: 'yeniden-planla', isler: ['A'] });
      assert.deepEqual([isaretler(don), isleri(don, 'T')], [{ T: 'disarida' }, []]);
      assert.deepEqual(isleri(don, 'B'), ['B.10'], 'B\'nin T\'yi bekleyen adımı yersizdir');
    });
    test('yalnız alt emir çıkınca ana emrin onu bekleyen adımı ve sonrası yersiz kalır, nedeni alt emri gösterir', async () => {
      const y = await yap(await kur(e), e, cikar('B'));
      assert.deepEqual([isleri(y, 'A'), isleri(y, 'B', 'T')], [['A.10'], []]);
      assert.match(JSON.stringify(nedeni(y, 'A.20')), /B\./);
      // Alt emri çıkarmak yalnız kendi emrini değil bekleyeni de dizdirir.
      assert.deepEqual([...(komut(await kur(e), cikar('B')).c['bekleyen'] as { isler: string[] }[]).at(-1)!.isler].sort(), ['A', 'B', 'T']);
    });
    test('altın başlamış adımı kalır; aileden birinde kilit varsa yetkisizde hiçbiri çıkmaz', async () => {
      const saha: Saha = { calisma: { gercek: { 'B.10': { S: 8, m: '100' } } } };
      assert.deepEqual(isleri(await yap(await kur(e, saha), e, cikar('A'), saha), 'A', 'B', 'T'), ['B.10']);
      const c = await kur(e);
      for (const id of ['A.10', 'T.10']) {
        const k = { ...c, locks: { [id]: { m: '100', S: opsOf(c)[id]!.S } } };
        for (const sec of [['A'], ['A', 'B', 'T']]) {
          const r = komut(k, cikar(...sec, 'Z'), YETKISIZ);
          assert.deepEqual([isaretler(r.c), r.c['locks']], [{ Z: 'disarida' }, k['locks']], `${id} ${sec.join()}`);
          assert.match(r.uyari!, /ORN-A/);
        }
      }
    });
    test('çıkarılmış ananın altı tek başına geri konabilir; ana emir geri gelince işaret kalmaz', async () => {
      const y = await yap(await yap(await kur(e), e, cikar('A')), e, { tur: 'yeniden-planla', isler: ['B'] });
      assert.deepEqual([isaretler(y), isleri(y, 'A'), isleri(y, 'B', 'T')], [{ A: 'disarida', B: 'iceride' }, [], ['B.10', 'B.20', 'T.10', 'T.20']]);
      assert.deepEqual(isaretler(komut(y, { tur: 'yeniden-planla', isler: ['A'] }).c), {});
      assert.deepEqual(isaretler(komut(y, cikar('A')).c), { A: 'disarida', B: 'iceride' }, 'zaten dışarıdaki emir yeniden çıkmaz');
    });
  });

  test('K9: emri plana koyan her komut işareti aynı satırda kaldırır, emir bütün yerleşir', async () => {
    const e: Emirler = { A: { rota: '11:10 20:10', adet: 10 }, B: { rota: '10:120' } };
    const once = await kur(e), y = await yap(once, e, cikar('A'));
    const bolunmus = await yap(await yap(once, e, { tur: 'elle-bol', isId: 'A.10', paylar: [{ adet: 5, tezgah: '110' }, { adet: 5, tezgah: '111' }] }), e, cikar('A'));
    const yollar: [string, Nesne, TaslakKomutu][] = [
      ['tasi', komut(once, cikar('A')).c, { tur: 'tasi', isId: 'A.10', tezgah: '111', baslangic: 10 }],
      ['plana-al', y, { tur: 'plana-al', emirId: 'A', tezgah: '110', baslangic: 9 }],
      ['yeniden-planla', y, { tur: 'yeniden-planla', isler: ['A'] }],
      ['istasyon-sira', komut(once, cikar('A')).c, { tur: 'istasyon-sira', tezgah: '110', isId: 'A.10', sira: ['A.10'] }],
      ['elle-bol', y, { tur: 'elle-bol', isId: 'A.10', paylar: [{ adet: 4, tezgah: '110' }, { adet: 6, tezgah: '111' }] }],
      ['elle-bol-sil', bolunmus, { tur: 'elle-bol-sil', isId: 'A.10' }],
    ];
    for (const [ad, c, k] of yollar) {
      const r = komut(c, k).c;
      assert.deepEqual(isaretler(r), {}, ad);
      assert.ok(((r['bekleyen'] as { geri: GeriYama[] }[]).at(-1)!).geri.some((x) => x.id === 'cikarilan' && JSON.stringify(x.once) === '{"A":"disarida"}'), `${ad}: Geri al işareti getirir`);
      const s = await diz(r, e);
      assert.deepEqual([...new Set(isleri(s, 'A').map((x) => x.split('~')[0]))], ['A.10', 'A.20'], ad);
    }
    // Başka emrin adımı istasyon sırasına konunca ya da taşınınca çıkarılan dokunulmadan kalır.
    assert.deepEqual(isaretler(komut(y, { tur: 'istasyon-sira', tezgah: '100', isId: 'B.10', sira: ['B.10'] }).c), { A: 'disarida' });
  });

  test('K10: komut silinince görünüm önceki plandır; yeniden oynatılınca yeniden çıkar', async () => {
    const c = await kur(UC), l = [{ komut: cikar('A') }];
    const son = oynat(c, l, KISI, HESAP).deger as Nesne;
    assert.deepEqual([oynat(c, [], KISI, HESAP).deger, isaretler(son)], [c, { A: 'disarida' }]);
    assert.notEqual(dizImzasi(son, c), dizImzasi(c, c), 'çıkarmadan önce hesaplanan plan bayattır');
    assert.deepEqual([komutAdi(cikar('A'), c), komutAdi(cikar('A', 'B'), c)], ['ORN-A plandan çıkarıldı', '2 emir plandan çıkarıldı']);
  });

  test('K15: çıkarma emir düzeyinde çatışır; başkasının çıkardığı emri taşıma ve bütün planı kurma sorulur, başka emir sorulmaz', async () => {
    const c = await kur(UC), taban = imza(c), digeri = imza(komut(c, cikar('A')).c);
    const sor = (k: TaslakKomutu) => catismalar(taban, digeri, [{ komut: k, ne: 'x' }]).map((x) => x.anahtar);
    assert.deepEqual(sor(cikar('A')), ['emir:A']);
    assert.deepEqual(sor({ tur: 'tasi', isId: 'A.10', tezgah: '100', baslangic: 20 }), ['emir:A']);
    assert.deepEqual(sor({ tur: 'yeniden-planla', isler: ['*'] }), ['*']);
    assert.deepEqual(sor(cikar('B')), []);
    // Alandan önce açılmış taslağın imzasında çıkarma yoktur; boş sayılır.
    const { cikarilan: _, ...eski } = taban;
    assert.deepEqual([catismalar(eski, taban, [{ komut: cikar('A'), ne: 'x' }]), catismalar(eski, digeri, [{ komut: cikar('A'), ne: 'x' }]).length], [[], 1]);
  });

  test('K16: bütün emirler çıkarılınca plan boştur, dizme hata vermez; hepsi geri konabilir', async () => {
    const c = await kur(UC), y = await yap(c, UC, cikar('A', 'B', 'C'));
    assert.deepEqual(saatler(y), []);
    assert.deepEqual(saatler(await yap(y, UC, { tur: 'yeniden-planla', isler: ['*'] })), [], 'bütün planı baştan kurmak getirmez');
    assert.deepEqual(saatler(await yap(y, UC, { tur: 'yeniden-planla', isler: ['A', 'B', 'C'] })), saatler(c));
  });

  describe('K17, K22: emir listesi değişince işaret', () => {
    test('biten ve iptal edilen emrin işareti düşer; yeniden açılan emir işaretsiz başlar ve yerleşir', async () => {
      const y = await yap(await kur(UC), UC, cikar('A', 'B'));
      const kapandi: Emirler = { ...UC, A: { ...UC['A']!, status: 'tamam' }, B: { ...UC['B']!, status: 'iptal' } };
      const k = await diz(y, kapandi, {}, ['*']);
      assert.deepEqual(isaretler(k), {});
      assert.deepEqual(isleri(await diz(k, UC, {}, ['*']), 'A', 'B'), ['A.10', 'A.20', 'B.10', 'B.20']);
    });
    test('ayrılan parti ve tamir kolu dışarıda başlar, tek başına geri konur; ana emir bitince dışarıdaki parti dışarıda kalır', async () => {
      const y = await yap(await kur(UC), UC, cikar('A'));
      const bolundu: Emirler = { ...UC, P: { rota: UC['A']!.rota, parentId: 'A' }, K: { rota: UC['A']!.rota, parentId: 'A', kol: { n: 1, m: 3 } } };
      const s = await diz(y, bolundu);
      assert.deepEqual([isleri(s, 'A', 'P', 'K'), isaretler(s)], [[], { A: 'disarida' }]);
      assert.deepEqual([cikarmaOku(s).disarida('P'), cikarmaOku(s).disarida('K')], [true, true]);
      const p = await yap(s, bolundu, { tur: 'yeniden-planla', isler: ['P'] });
      assert.deepEqual([isleri(p, 'A', 'P'), isaretler(p)], [['P.10', 'P.20'], { A: 'disarida', P: 'iceride' }]);
      const bitti = await diz(s, { ...bolundu, A: { ...bolundu['A']!, status: 'tamam' } }, {}, ['*']);
      assert.deepEqual([isleri(bitti, 'P'), isaretler(bitti)['P']], [[], 'disarida']);
    });
    test('elle sırada adı geçen çıkarılmış emir sırayı bozmaz', async () => {
      const c = await yap(await kur(UC), UC, { tur: 'sira', sira: ['C', 'A', 'B'], isler: ['A', 'B', 'C'] });
      const y = await diz(komut(c, cikar('A')).c, UC, {}, ['*']);
      assert.deepEqual(saatler(y).filter((x) => x.includes(' 100 ')), ['B.10 100 10-12', 'C.10 100 8-10']);
    });
  });

  test('çıkarılan emrin malzemesi ayrılmaz: kıt malzeme planda kalan emre geçer', async () => {
    const c = await kur(UC);
    const D = structuredClone(c['D']) as { malzemeler: Nesne[]; siparisler: Nesne[] };
    D.malzemeler = [{ kod: 'HM-1', ad: 'Ornek cubuk', stok: 1, birim: 'adet', tedarikGun: 60 }];
    for (const s of D.siparisler) if (s['id'] === 'A' || s['id'] === 'B') s['malzeme'] = [{ kod: 'HM-1', miktar: 1, adim: '10' }];
    const m = motorIci<{ compile: (st: unknown) => { mat: { res: Record<string, { det: { need: number }[] }> } }; stTamKur: (S: unknown) => unknown }>('({ compile, stTamKur })');
    const ayrilan = (w: Nesne) => { const r = m.compile(m.stTamKur({ ...c, D, w })).mat.res; return ['A', 'B'].map((id) => (r[id]?.det ?? []).reduce((t, x) => t + x.need, 0)); };
    assert.deepEqual(ayrilan(c['w'] as Nesne), [1, 1]);
    assert.deepEqual(ayrilan({ ...c['w'] as Nesne, cikarilan: { A: 'disarida' } }), [0, 1]);
  });

  test('motorun okuduğu kural ile sayfanın ve komutların okuduğu aynıdır', () => {
    const motor = motorIci<(S: unknown) => (id: string) => boolean>('cikarmaOku');
    let t = 7; const r = (n: number) => { t = (t * 48271) % 2147483647; return t % n; };
    const ID = ['A', 'B', 'C', 'D', 'E', 'A-Y1', 'A-Y1-Y1', 'B/2', 'C/1'];
    let disarida = 0;
    for (let i = 0; i < 400; i++) {
      const siparisler = ID.map((id, n) => ({ id, ...(n > 0 && n < 5 && r(2) === 0 ? { ust: ID[r(n)] } : id.startsWith('A-Y') && r(2) === 0 ? { ust: id.slice(0, id.lastIndexOf('-Y')) } : {}) }));
      const ust = Object.fromEntries(ID.slice(1, 5).flatMap((id, n) => (r(4) === 0 ? [[id, r(3) === 0 ? 'KAPALI' : ID[r(n + 1)]!]] : [])));
      const cikarilan = Object.fromEntries([...ID, 'KAPALI'].flatMap((id) => (r(4) === 0 ? [[id, r(3) === 0 ? 'iceride' : 'disarida']] : [])));
      const S = { D: { siparisler }, w: { cikarilan }, cikarmaEki: { ust } }, ts = cikarmaOku(S), js = motor(S);
      for (const id of ID) { assert.equal(js(id), ts.disarida(id), `${id} ${JSON.stringify(S)}`); if (js(id)) disarida++; }
      // Ekleme ve kaldırma birbirinin tersidir: çıkarılan dışarıda, geri konan içeridedir.
      const sec = [ID[r(ID.length)]!, ID[r(ID.length)]!], ekli = { ...S, w: { cikarilan: cikarmaEkle(S, sec) } };
      for (const id of sec) assert.ok(cikarmaOku(ekli).disarida(id));
      const geri = { ...ekli, w: { cikarilan: cikarmaKaldir(ekli, sec) } };
      for (const id of sec) assert.equal(cikarmaOku(geri).disarida(id), false);
    }
    assert.ok(disarida > 200);
  });

  test('canlıdan silinecekler: başlamış iş ve yetkisizde kilitli aile kalır, ötekiler silinir', () => {
    const is = (isEmriId: number, aile: string, basladi = false, sabit = false) => ({ isEmriId, aile, basladi, sabit });
    const l = [is(1, 'A', true), is(2, 'A'), is(3, 'B', false, true), is(4, 'B'), is(5, 'C')];
    const say = (yetki: boolean) => { const k = cikmaKarari(l, yetki); return [k.silinecek.map((x) => x.isEmriId), k.kalan.map((x) => [x.is.isEmriId, x.neden])]; };
    assert.deepEqual(say(true), [[2, 3, 4, 5], [[1, 'basladi']]]);
    assert.deepEqual(say(false), [[2, 5], [[1, 'basladi'], [3, 'kilitli'], [4, 'kilitli']]]);
    // Başlamış iş kilitli sayılmaz: yerinde zaten kalır, ailesini tutmaz.
    assert.deepEqual(cikmaKarari([is(1, 'A', true, true), is(2, 'A')], false).silinecek.map((x) => x.isEmriId), [2]);
  });
});
