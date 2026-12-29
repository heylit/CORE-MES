import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { sabitlemeCozUygula } from './kilit-sahibi-kurallar.ts';
import { AN, isler, KISI, kokpit, SIMDI, tasi as opTasi, type Calisma, type Kokpit } from './kokpit-taslagi-ortak.test.ts';
import { rastgele } from './rastgele-atolye-ortak.test.ts';
import { catismalar, digerDegisiklikleri, imza, komutAdi, komutUygula, oynat, uygulaKarari, type TaslakHesaplari } from './taslak-kurallar.ts';
import type { TasimaSatiri } from './tasima-kurallar.ts';

// 5518 (D4 ayrıntı 3-6): kişinin kendi sabitlemesi sıraya bırakınca ya da "Sabitlemeyi çöz" ile kalkar, itilmiş kardeşleri birlikte; canlı
// plandaki sabitleme korunur. Birinci bölüm kuralı elle kurulmuş itmelerle, ikinci bölüm gerçek motorla dener. Veriler uydurmadır.
type N = Record<string, unknown>;
type Kilit = Record<string, { m: string; S: number }>;
const A = 'R1.10', B = 'R1.20', C = 'R1.30';
const adim = (k: string, tez: string[], bag: string[] = []): N => ({ k, tezgahlar: tez.map((id) => ({ id, cevrim: 60, ayar: 0 })), bag: bag.map((x) => [x, 'b']) });
const is = (job: string, m: string, S: number): N => ({ job, m, S, C: S + 2 });
function calisma(ek: N = {}, opEk: Record<string, N> = {}): N {
  const ops: Record<string, N> = { 'S1.10': is('S1', 'T1', 40), 'S2.10': is('S2', 'T1', 43), [A]: is('R1', 'T1', 46), [B]: is('R1', 'F1', 49), [C]: is('R1', 'T1', 52) };
  for (const [id, x] of Object.entries(opEk)) ops[id] = { ...ops[id], ...x };
  return {
    dataVer: 3, kapali: [], locks: {}, gercek: {}, down: [], ekMesai: [], param: {}, plan: { dataVer: 3, ops, fail: [] },
    D: {
      meta: { baslangic: '2026-10-19' }, tezgahlar: ['T1', 'T2', 'F1'].map((id) => ({ id, ad: id })),
      urunler: [{ id: 'U', rota: [adim('10', ['T1', 'T2'])] }, { id: 'R', rota: [adim('10', ['T1', 'T2']), adim('20', ['F1'], ['10']), adim('30', ['T1'], ['20'])] }],
      siparisler: [{ id: 'S1', urun: 'U', adet: 1 }, { id: 'S2', urun: 'U', adet: 1 }, { id: 'R1', urun: 'R', adet: 1 }],
    },
    ...ek, w: { dondurma: 0, mat: 'uyari', ...(ek.w as object | undefined) },
  };
}
const T: Record<string, string> = { [A]: 'T1', [B]: 'F1', [C]: 'T1', 'S1.10': 'T1' };
// Satır, taşımaysa ittiği işlerle: itme hesabı motor yerine buradan gelir (başlangıç saati satırı tanıtır).
type Satir = { komut: TaslakKomutu; itilen?: string[] };
const tasi = (isId: string, S: number, ...itilen: string[]): Satir => ({ komut: { tur: 'tasi', isId, tezgah: T[isId]!, baslangic: S }, itilen });
const sirala = (isId: string, sira = [isId, 'S1.10'], tezgah = T[isId]!): Satir => ({ komut: { tur: 'istasyon-sira', tezgah, isId, sira: tezgah === 'F1' ? [isId] : sira } });
const coz = (isId: string, ortak = false): Satir => ({ komut: { tur: 'sabitleme-coz', isId, ...(ortak ? { ortak: true as const } : {}) } });
const hesap = (l: readonly Satir[], sabit?: Kilit): TaslakHesaplari => ({
  tasima: (_d: unknown, _s: number, g: { isId: string; tezgah: string; baslangic: number }) => {
    const s = l.find((x) => x.komut.tur === 'tasi' && x.komut.isId === g.isId && x.komut.baslangic === g.baslangic);
    const y = (id: string, S: number, tur: TasimaSatiri['tur']): TasimaSatiri => ({ isId: id, tezgah: T[id]!, S, C: S + 2, eskiTezgah: T[id]!, eskiS: 0, tur });
    return { gecerli: true, ileti: null, isler: [y(g.isId, g.baslangic, 'tasinan'), ...(s?.itilen ?? []).map((id, i) => y(id, sabit?.[id]?.S ?? g.baslangic + 3 * (i + 1), 'itilen'))] };
  },
} as unknown as TaslakHesaplari);
const kos = (c: N, l: readonly Satir[], kisi = KISI) => oynat(c, l.map(({ komut }) => ({ komut })), kisi, hesap(l));
const kilitler = (c: N, l: readonly Satir[]): string[] => { const o = kos(c, l); assert.deepEqual(o.hatalar.filter((h) => h !== null), []); return Object.keys((o.deger as N).locks as N).sort(); };
// Satırı yazmadan önceki denetim (taslak.ts): önceki satırların kilit sahipliğiyle.
const yaz = (c: N, l: readonly Satir[], s: Satir, kisi = KISI) => { const o = kos(c, l); return komutUygula(o.deger, s.komut, kisi, hesap(l), undefined, false, undefined, o.kilitler); };
const hata = (r: ReturnType<typeof komutUygula>): string => ('hata' in r ? r.hata.ileti : assert.fail('ret bekleniyordu'));
const sira = (o: { deger: unknown }): unknown => ((o.deger as N).w as N).istSira;
const sonBekleyen = (o: { deger: unknown }): { ne: string; isler: string[]; geri: { yol: string[]; id: string; once?: unknown }[] } => ((o.deger as N).bekleyen as never[]).at(-1)!;

describe('5518: sıraya bırakınca kişinin kendi sabitlemesi kalkar', () => {
  const durumlar: [string, Satir[], string, string[]][] = [
    ['taşınan iş: itilenler birlikte', [tasi(A, 60, B, C)], A, []],
    ['itilen iş: onu iten satırın ötekileri birlikte, seçilen durur', [tasi(A, 60, B, C)], B, [A]],
    ['iki taşıma, ikincisi itmedi: ilkinin ittiği yetim kalmaz', [tasi(A, 60, B), tasi(A, 70)], A, []],
    ['iki taşıma, ikisi başka işi itti', [tasi(A, 60, B), tasi(A, 70, C)], A, []],
    ['sonradan ayrıca taşınan kardeş durur', [tasi(A, 60, B, C), tasi(B, 80)], A, [B]],
    ['sonradan kendi saatine sabitlenen kardeş durur', [tasi(A, 60, B, C), tasi(B, 63)], A, [B]],
    ['önce seçilen, sonra itilen kardeş durur', [tasi(B, 80), tasi(A, 60, B, C)], A, [B]],
    ['başka işin ittiği kardeş durur', [tasi(A, 60), tasi(B, 70, C)], A, [B, C]],
    ['başka emrin sabitlemesi durur', [tasi('S1.10', 60), tasi(A, 60, B)], A, ['S1.10']],
  ];
  for (const [ad, l, isId, kalan] of durumlar) {
    test(ad, () => {
      const o = kos(calisma(), [...l, sirala(isId)]);
      assert.deepEqual(kilitler(calisma(), [...l, sirala(isId)]), kalan);
      assert.ok(JSON.stringify(sira(o)).includes(isId), 'sıraya girdi');
      // "Sabitlemeyi çöz" aynı kuralla çözer, sıraya koymaz.
      assert.deepEqual(kilitler(calisma(), [...l, coz(isId)]), kalan);
      assert.equal(sira(kos(calisma(), [...l, coz(isId)])), undefined);
      // Son satır geri alınınca önceki kilitler eksiksizdir; ortak plana yazılmış satır da eski değerleri taşır.
      const once = (kos(calisma(), l).deger as N).locks as N, sonra = structuredClone((o.deger as N).locks) as N;
      for (const g of sonBekleyen(o).geri) if (g.yol[0] === 'locks') sonra[g.id] = g.once;
      assert.deepEqual(sonra, once);
      assert.deepEqual(sonBekleyen(kos(calisma(), [...l, coz(isId)])).isler, [isId.split('.')[0]]);
    });
  }

  test('iş zaten istenen yerdeyse de sabitleme kalkar; sabitlemesi yoksa hiçbir şey yazılmaz', () => {
    const l = [tasi('S1.10', 40)];
    assert.deepEqual(kilitler(calisma(), [...l, sirala('S1.10', ['S1.10'])]), []);
    const r = yaz(calisma(), l, sirala('S1.10', ['S1.10'])); assert.ok(!('hata' in r) && r.degisti);
    const bos = yaz(calisma(), [], sirala('S1.10', ['S1.10'])); assert.ok(!('hata' in bos) && !bos.degisti);
  });

  test('başka nedenle reddedilen sıra sabitlemeyi kaldırmaz', () => {
    const c = calisma({ w: { dondurma: 100 } }), r = yaz(c, [tasi(A, 60, B)], sirala(A));
    assert.match(hata(r), /dondurulmuş bölgede/);
    assert.deepEqual(kilitler(c, [tasi(A, 60, B)]), [A, B]);
    assert.match(hata(yaz(calisma(), [tasi(C, 60)], sirala(C, [C]))), /sıra rotayı geçemez/);
    assert.match(hata(yaz(calisma(), [tasi(A, 60)], sirala(A, [A], 'F1'))), /uygun değil/);
  });

  test('sıradan sonra iş sahada başlar ya da biter: sıra yazılmaz, sahipsiz kilit de kalmaz', () => {
    for (const ek of [{ act: 1 }, { bitti: 1 }]) {
      // Taşıma işi başlamadan yazılmıştır: hesabı sürdüren satır, sıradan önceki hâli verir.
      const once = kos(calisma(), [tasi(A, 60, B, C)]), d = structuredClone(once.deger) as N;
      Object.assign(((d.plan as N).ops as Record<string, N>)[A]!, ek);
      const r = komutUygula(d, sirala(A).komut, KISI, hesap([]), undefined, true, undefined, once.kilitler);
      assert.ok(!('hata' in r));
      assert.deepEqual([r.deger.locks, (r.deger.w as N).istSira], [{}, undefined]);
    }
  });
});

describe('5518: canlı plandaki sabitleme korunur', () => {
  const ortakta = (id: string, S: number): N => calisma({ locks: { [id]: { m: T[id]!, S } } });
  test('sıraya konmaz: ne doğrudan, ne önce boş saate taşınarak; yetki fark etmez', () => {
    for (const kisi of [KISI, { ...KISI, kilitYetkisi: false }]) {
      assert.equal(hata(yaz(ortakta(A, 46), [], sirala(A), kisi)), 'İş canlı planda sabitlenmiş.');
      assert.equal(hata(yaz(ortakta(A, 46), [tasi(A, 60, B)], sirala(A), kisi)), 'İş canlı planda sabitlenmiş.');
      assert.equal(hata(yaz(ortakta(A, 46), [tasi(A, 60, B)], coz(A), kisi)), 'İş canlı planda sabitlenmiş.');
    }
    // Kilit sahipliği verilmeyen çağrı da kilidi korur.
    const o = kos(calisma(), [tasi(A, 60)]);
    assert.equal(hata(komutUygula(o.deger, sirala(A).komut, KISI, hesap([]))), 'İş canlı planda sabitlenmiş.');
  });

  test('canlıdaki geçici kilit sabitleme sayılmaz', () => {
    const c = calisma({ locks: { [A]: { m: 'T1', S: 46, gecici: 1 } } });
    assert.ok(!('hata' in yaz(c, [], sirala(A))));
    assert.deepEqual(kilitler(c, [tasi(A, 60, B), sirala(A)]), []);
  });

  test('canlıda sabit olan kardeş itilmişse oradaki yerine döner; satır onu geri alabilir', () => {
    const c = ortakta(B, 49), o = kos(c, [tasi(A, 60, B, C), sirala(A)]);
    assert.deepEqual((o.deger as N).locks, { [B]: { m: 'F1', S: 49 } });
    assert.deepEqual(sonBekleyen(o).geri.find((g) => g.id === B)?.once, { m: 'F1', S: 63 });
  });

  test('sıradan sonra başkası sabitledi: çakışma sorulur; "benim" seçilirse uyarı yazar, kilit ve sıra değişmez', () => {
    const l = [sirala(A), coz(A)], c = ortakta(A, 46), taban = imza(calisma()), sat = [{ komut: l[0]!.komut, ne: 'sıra', t: AN }];
    const k = uygulaKarari(c, taban, sat, {}, KISI, hesap([]));
    assert.equal(k.durum, 'secim');
    const benim = uygulaKarari(c, taban, sat, { 'emir:R1': 'benim' }, KISI, hesap([]));
    assert.ok(benim.durum === 'yaz');
    assert.deepEqual(benim.uyarilar, ['Bu arada sabitlendi; sıra değişikliği uygulanmadı.']);
    assert.equal(benim.deger, c, 'yazılacak bir şey yok');
    assert.deepEqual(kos(c, [l[1]!]).uyarilar, ['Bu arada canlı planda sabitlendi; sabitleme çözülmedi.']);
  });

  test('sabitleme-coz ortak: yetki ister, yalnız o işin kilidini kaldırır; sonra yazılan kilit kişinindir', () => {
    const c = calisma({ locks: { [A]: { m: 'T1', S: 46 }, [B]: { m: 'F1', S: 49 } } });
    const r = yaz(c, [], coz(A, true), { ...KISI, kilitYetkisi: false });
    assert.ok('hata' in r && r.hata.tur === 'yetki');
    assert.deepEqual(kilitler(c, [coz(A, true)]), [B]);
    assert.deepEqual(kilitler(c, [coz(A, true), tasi(A, 60, C), sirala(A)]), [B]);
    assert.deepEqual(sonBekleyen(kos(c, [coz(A, true)])).geri, [{ yol: ['locks'], id: A, once: { m: 'T1', S: 46 } }]);
    // "Kilitli işleri de diz" de yetkiyle kaldırır.
    assert.deepEqual(kilitler(c, [{ komut: { tur: 'yeniden-planla', isler: ['R1'], kilitKaldir: true } }, tasi(A, 60, B), sirala(A)]), []);
  });

  test('sabit olmayan iş çözülmez: yazarken ret, oynatmada sessiz', () => {
    assert.match(hata(yaz(calisma(), [], coz(A))), /^İş sabit değil/);
    assert.deepEqual([kos(calisma(), [coz(A)]).hatalar, kos(calisma(), [coz(A)]).uyarilar], [[null], [null]]);
    assert.ok('hata' in sabitlemeCozUygula(null, { isId: A }, KISI, undefined));
  });

  test('çözme satırı adıyla görünür ve aynı emre dokunan değişiklikle çakışır', () => {
    assert.equal(komutAdi(coz(A).komut), 'R1.10 sabitlemesi çözüldü');
    const taban = imza(calisma()), simdi = imza(calisma({}, { [C]: { S: 90 } }));
    assert.equal(digerDegisiklikleri(taban, simdi).bos, false);
    assert.deepEqual(catismalar(taban, simdi, [{ komut: coz(A).komut, ne: 'x' }]).map((x) => x.anahtar), ['emir:R1']);
  });
});

describe('5518: gerçek motorla', () => {
  const kilit = (c: Calisma): string => JSON.stringify(Object.entries(c.locks).sort());
  const komsu = (v: Calisma, x: { id: string; job: string; m: string }): TaslakKomutu | null => {
    const h = isler(v).filter((y) => y.m === x.m && y.job !== x.job && !y.id.includes('~')).sort((p, q) => p.S - q.S)[0];
    return h === undefined ? null : { tur: 'istasyon-sira', tezgah: x.m, isId: x.id, sira: [x.id, h.id] };
  };
  const yazildi = (k: Kokpit, x: TaslakKomutu): boolean => typeof k.yaz(x) === 'object' && k.satirlar().at(-1)?.komut === x;

  test('taşı (bir ya da iki kez), sıraya koy: kişinin itilmiş kilidi kalmaz, Geri al kilitleri döndürür, dizince iş makinesindedir', async () => {
    let say = 0, iten = 0, iki = 0;
    for (let tohum = 7100; tohum < 7114; tohum++) {
      const k = await kokpit(tohum, { akisli: tohum % 2 === 0, bagimsiz: tohum % 3 === 0 }), r = rastgele(tohum), l = isler(k.gorunum()).filter((x) => !x.id.includes('~'));
      for (let i = 0; i < 3; i++) {
        const x = l[Math.floor(r() * l.length)]!, ilk = k.satirlar().length;
        if (!yazildi(k, opTasi(x, Math.max(SIMDI + 1, x.S + Math.floor(r() * 30) - 10)))) continue;
        if (r() < 0.5 && yazildi(k, opTasi(x, x.S + 31))) iki++;
        const v = k.gorunum(), onceki = kilit(v), kardes = Object.keys(v.locks).some((id) => id !== x.id && v.locks[id] !== undefined);
        const s = komsu(v, x); if (s === null || !yazildi(k, s)) { while (k.satirlar().length > ilk) k.sonuAl(); continue; }
        say++; if (kardes) iten++;
        assert.deepEqual(Object.keys(k.gorunum().locks), [], `tohum ${String(tohum)}: ${JSON.stringify(k.satirlar().map((y) => y.komut))}`);
        k.sonuAl(); assert.equal(kilit(k.gorunum()), onceki, 'Geri al');
        k.yaz(s); await k.diz();
        assert.deepEqual(k.hatalar(), []);
        assert.equal(k.gorunum().plan.ops[x.id]?.m, x.m);
        const u = k.uygula(); assert.ok(u.durum === 'yaz'); assert.deepEqual((u.deger as Calisma).locks, {}, 'canlıya kilit gitmez');
        while (k.satirlar().length > 0) k.sonuAl();
      }
    }
    assert.ok(say >= 15 && iten >= 5 && iki >= 4, JSON.stringify({ say, iten, iki }));
  });

  test('plana alınan emrin kilitleri kişinin seçimidir: biri sıraya konunca ötekiler durur', async () => {
    let say = 0;
    for (let tohum = 7300; tohum < 7312; tohum++) {
      const k = await kokpit(tohum), l = isler(k.gorunum()), x = l.find((y) => l.filter((z) => z.job === y.job).length > 1 && !y.id.includes('~')); if (x === undefined) continue;
      if (!yazildi(k, { tur: 'plandan-cikar', emirler: [x.job] })) continue;
      await k.diz();
      if (!yazildi(k, { tur: 'plana-al', emirId: x.job, tezgah: x.m, baslangic: x.S, adimlar: l.filter((z) => z.job === x.job && z.id !== x.id).map((z) => ({ isId: z.id, tezgah: z.m, baslangic: z.S + 48 })) } as TaslakKomutu)) continue;
      await k.diz();
      const v = k.gorunum(), kilitli = Object.keys(v.locks).filter((id) => v.plan.ops[id] !== undefined && !id.includes('~')); if (kilitli.length < 2) continue;
      const s = komsu(v, v.plan.ops[kilitli[0]!]!); if (s === null || !yazildi(k, s)) continue;
      say++; assert.deepEqual(Object.keys(k.gorunum().locks).sort(), kilitli.slice(1).sort());
    }
    assert.ok(say >= 2, String(say));
  });

  test('sabitle, sonra çöz: hiçbir işin saati değişmez', async () => {
    let say = 0;
    for (let tohum = 7200; tohum < 7212; tohum++) {
      const k = await kokpit(tohum), once = k.gorunum(), x = isler(once).filter((y) => !y.id.includes('~'))[tohum % 5]!;
      if (!yazildi(k, opTasi(x, x.S))) continue;
      assert.deepEqual(k.gorunum().locks[x.id], { m: x.m, S: x.S }, 'tam saatiyle');
      assert.ok(yazildi(k, { tur: 'sabitleme-coz', isId: x.id })); say++;
      assert.deepEqual([k.gorunum().locks, k.gorunum().plan.ops], [{}, once.plan.ops]);
      await k.diz();
      for (const [id, o] of Object.entries(k.gorunum().plan.ops)) assert.ok(Math.abs(o.S - once.plan.ops[id]!.S) < 0.01 && o.m === once.plan.ops[id]!.m, `tohum ${String(tohum)}: ${id} ${String(once.plan.ops[id]!.S)} → ${String(o.S)}`);
    }
    assert.ok(say >= 8, String(say));
  });
});
