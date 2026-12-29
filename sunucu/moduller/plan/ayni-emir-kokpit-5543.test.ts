import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isler, kokpit, sec, SIMDI, tasi, type Calisma, type Kokpit, type Op } from './kokpit-taslagi-ortak.test.ts';
import { planaAlmaHesabi } from './plana-al.ts';
import { rastgele } from './rastgele-atolye-ortak.test.ts';

// 5543: aynı emrin iki operasyonu aynı tezgâha gelince Kokpit'in bütün yolu (taşıma, dizme, Geri al, Uygula, sahada başlama), gerçek motorla. Veriler uydurmadır.
const E = 1e-6;
const ayniYer = (a: Pick<Op, 'm' | 'S'>, b: Pick<Op, 'm' | 'S'>): boolean => a.m === b.m && Math.abs(a.S - b.S) < 0.02;
// Emrin aynı tezgâhta üst üste duran operasyonları.
function ustUste(c: Calisma, job: string): string[] {
  const l = Object.values(c.plan.ops).filter((x) => !x.fas && x.job === job);
  return l.flatMap((a, i) => l.slice(i + 1).filter((b) => a.m === b.m && a.S < b.C - E && a.C > b.S + E).map((b) => `${a.id}/${b.id}`));
}
// Komut yazıldıysa doğru; reddedilen (metin) ve hiçbir şeyi değiştirmeyen (null) komut yazılmaz.
const yazildi = (k: Kokpit, x: Op, S: number, m = x.m): boolean => { const s = k.yaz(tasi(x, S, m)); return typeof s === 'object' && s !== null; };
const hesabi = (k: Kokpit) => { const h = k.satirlar().findLast((s) => s.komut.tur === 'tasi')!.hesap; assert.ok(h?.tur === 'tasi'); return h; };
const kardesler = (k: Kokpit): (readonly [Op, Op])[] => { const l = isler(k.gorunum()); return l.flatMap((x) => l.filter((y) => y.job === x.job && y.id !== x.id).map((y) => [x, y] as const)); };

describe('Kokpit: aynı emrin iki operasyonu aynı tezgâhta (5543)', () => {
  test('A1-A3, A10: her bağ türünde, öteki operasyonun önüne, içine ve arkasına bırakılan iş dizince de gösterildiği yerdedir; üst üste kalmaz', async () => {
    const say = { tasima: 0, kayan: 0, arkaya: 0 };
    for (const [ad, s] of [['sıradan', {}], ['akışlı', { akisli: true }], ['bağımsız', { bagimsiz: true }]] as const) {
      for (let tohum = 9200; tohum < 9203; tohum++) {
        const k = await kokpit(tohum, s), r = rastgele(tohum), cift = kardesler(k);
        for (let i = 0; i < 5; i++) {
          const [x, y] = sec(cift, r)!, S = y.S + (r() * 1.4 - 0.3) * (y.C - y.S), ne = `${ad} ${String(tohum)}: ${x.id} -> ${y.id} ${S.toFixed(2)}`;
          if (S < SIMDI || !yazildi(k, x, S, y.m)) continue;
          const h = hesabi(k); await k.diz();
          const v = k.gorunum(); assert.deepEqual(k.hatalar(), [], ne); assert.deepEqual(ustUste(v, x.job), [], ne);
          // Arkaya kayan başka siparişin işi kilitlenmez, yerini dizme kurar (5324 a).
          for (const z of h.isler) if (z.tur !== 'kayan') assert.ok(ayniYer(v.plan.ops[z.isId]!, { m: z.tezgah, S: z.S }), `${ne}: ${z.isId} dizince gösterildiği yerde`);
          const kaydi = h.isler.some((z) => z.isId === y.id && z.S > y.S + E); if (kaydi) say.kayan++;
          assert.equal(k.uygula().durum, 'yaz', ne);
          say.tasima++; if ((h.ileti ?? '').includes('dolu yerin arkasındaki boşluğa')) say.arkaya++;
          k.geri(); assert.equal(k.satirlar().length, 0);
        }
      }
    }
    assert.ok(say.tasima > 20 && say.kayan > 3 && say.arkaya > 3, JSON.stringify(say));
  });

  test('Test 6, A4: iki operasyon art arda aynı yere bırakılır: ikincisi elle kilitli olanın arkasına oturur ve ileti onu yazar; Geri al yalnız ikincisini döndürür; arada kardeş sahada başlayınca taşımalar tutar', async () => {
    let denenen = 0; const ist = (z: Op): string => z.m.slice(0, 2);
    for (let tohum = 9300; tohum < 9330 && denenen < 3; tohum++) {
      const k = await kokpit(tohum, { bagimsiz: true });
      const [x, y] = kardesler(k).find(([a, b]) => ist(a) === ist(b) && a.S > SIMDI + 24 && b.S > SIMDI + 24 && !a.id.includes('~') && !b.id.includes('~')) ?? []; if (x === undefined || y === undefined) continue;
      const hedef = isler(k.gorunum()).find((z) => z.job !== x.job && ist(z) === ist(x) && z.S > SIMDI + 24); if (hedef === undefined || !yazildi(k, x, hedef.S, hedef.m)) continue;
      await k.diz(); const bir = k.gorunum(), xs = bir.plan.ops[x.id]!;
      // İlk taşıma ötekini de ittiyse o zaten yerindedir.
      if (bir.locks[y.id] !== undefined) continue;
      assert.ok(yazildi(k, y, xs.S, xs.m));
      assert.match(hesabi(k).ileti!, new RegExp(`OP ${x.id.split('.')[1]!} elle kilitli, yerinde kaldı; OP ${y.id.split('.')[1]!} dolu yerin arkasındaki boşluğa`));
      await k.diz(); const iki = k.gorunum();
      assert.ok(ayniYer(iki.plan.ops[x.id]!, xs)); assert.deepEqual(ustUste(iki, x.job), []); assert.ok(iki.plan.ops[y.id]!.S >= xs.C - E);
      const ys = iki.plan.ops[y.id]!;
      k.geri(); await k.diz(); const g = k.gorunum(); assert.ok(ayniYer(g.plan.ops[x.id]!, xs)); assert.ok(ayniYer(g.plan.ops[y.id]!, bir.plan.ops[y.id]!)); assert.equal(g.locks[y.id], undefined);
      assert.ok(yazildi(k, y, xs.S, xs.m)); await k.diz();
      // İlk taşınan sahada başlar: ikincisi kımıldamaz.
      const o = k.ortak().plan.ops[x.id]!;
      k.sahada(x.id, { m: o.m, S: SIMDI + 0.1, n: 0, A: 8, kalan: 60 });
      const v = k.gorunum(); assert.deepEqual(k.hatalar(), []); assert.ok(ayniYer(v.plan.ops[y.id]!, ys)); assert.equal(v.plan.ops[x.id]!.act, 1); assert.equal(k.uygula().durum, 'yaz');
      denenen++;
    }
    assert.equal(denenen, 3);
  });

  test('5527 B1: taşınan iş başlamışken ya da bitmişken saklanan hesap kullanılamazsa satır hata vermez, hükmünün kalmadığını yazar; öteki taşıma yerinde', async () => {
    let denenen = 0;
    for (let tohum = 9400; tohum < 9420 && denenen < 2; tohum++) {
      const k = await kokpit(tohum), l = isler(k.gorunum()).filter((z) => z.S > SIMDI + 24), x = l[0]!, y = l.find((z) => z.job !== x.job && z.m !== x.m)!;
      if (!yazildi(k, x, x.S + 8)) continue; await k.diz();
      if (!yazildi(k, y, y.S + 8)) continue; await k.diz();
      const ys = k.gorunum().plan.ops[y.id]!, satirlar = k.satirlar(), baska = l.find((z) => z.job !== x.job && z.job !== y.job)!;
      for (const olay of [{ m: x.m, S: SIMDI + 0.1, n: 0, A: 8, kalan: 60 }, 'bitti'] as const) {
        k.satirYaz(satirlar); k.sahada(x.id, olay);
        // Başkasının ilgisiz yazması: ortak plan değişti, saklanan hesaplar kullanılamaz.
        k.ortakYaz({ ...k.ortak(), w: { ...k.ortak().w, yonEmir: { [baska.job]: olay === 'bitti' ? 'geri' : 'ileri' } } });
        assert.ok(k.oku().ayni.every((q) => !q));
        const o = k.oku(); assert.ok(o.hatalar.every((h, i) => h === null || satirlar[i]!.komut.tur === 'diz'), 'veri değiştiyse yalnız yeniden dizmek istenir');
        assert.match(o.uyarilar[0]!, olay === 'bitti' ? /sahada bitti; bu değişikliğin hükmü kalmadı\.$/ : /sahada başladı \(.+\); bu taşımanın hükmü kalmadı\.$/);
        assert.ok(ayniYer(o.deger.locks[y.id]!, ys)); assert.equal((o.deger.w['durdurulan'] as Record<string, unknown> | undefined)?.[x.id], undefined, 'durdurulmuş sayılmaz');
        // Kişi devam edince satır yeni ortak plana göre yeniden yazılmaz: sonraki okumada da hükümsüzdür.
        await k.diz(['*']); assert.deepEqual(k.hatalar(), []); assert.ok(ayniYer(k.gorunum().plan.ops[y.id]!, ys)); assert.match(k.oku().uyarilar[0]!, /hükmü kalmadı\.$/); assert.equal(k.uygula().durum, 'yaz');
      }
      denenen++;
    }
    assert.equal(denenen, 2);
  });

  test('Test 5: plana almada da aynı tezgâha uyan operasyonlar bağımsız ve akışlı bağda üst üste binmez', () => {
    const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
    for (const tur of [null, 'o', 'b'] as const) {
      const rota = ['10', '20', '30'].map((k, i) => ({ k, ad: `OP ${k}`, tezgahlar: [{ id: 'T1', cevrim: 60, ayar: 0 }], transfer: 1, bag: i === 0 || tur === null ? [] : [[String(i * 10), tur]] }));
      const r = planaAlmaHesabi({
        surum: 2, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [], olaylar: [], w: { famK: 0.3, mat: 'uyari', dondurma: 0 }, param: { tampon: false, tamponZ: 0, acilPay: 0 }, plan: { dataVer: 1, ops: {} },
        D: {
          meta: { ad: 'Ornek', baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00' }], calismaGunleri: Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []])), tatiller: [],
          tezgahlar: [{ id: 'T1', grup: 'G' }], personel: [], malzemeler: [], urunler: [{ id: 'U', rota }], siparisler: [{ id: 'S1', urun: 'U', adet: 2, termin: null }],
        },
      }, 8, { emirId: 'S1', tezgah: 'T1', baslangic: 8 });
      assert.deepEqual(r.isler.map((i) => [i.isId, i.S, i.C]), [['S1.10', 8, 10], ['S1.20', 10, 12], ['S1.30', 12, 14]], String(tur));
    }
  });
});
