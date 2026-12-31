import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type SayimHareketi, soyluRedler } from './kirmizi-soyu-kurallar.ts';
import { ILK_PARCA_RETI, KARAR_ICIN_ALINDI, KARARINI_BEKLER, type RedHareketi, type RedPayi, SARTLI_KABUL_EDILDI, UYGUNSUZLUK_SURUYOR } from './red-paylari-kurallar.ts';

// Lotlar numarayla: 1-9 malzeme, 11 ve sonrası ürün. Kimlik ve an hareketin sırasıdır; miktarlar tam adettir.
const [TEZGAH, ISLENMIS] = [7, 3];
class Defter {
  hareketler: RedHareketi[] = [];
  sayimlar: SayimHareketi[] = [];
  #id = 0;
  yaz(h: Partial<RedHareketi> & { miktar: bigint }, kaynak: [parti: number, statu: number | null, kalite: KaliteDurumu] | null, hedef: typeof kaynak): number {
    const uc = (x: typeof kaynak) => (x === null ? null : { partiId: x[0], konumId: TEZGAH, statuId: x[1], kalite: x[2] });
    const id = ++this.#id;
    this.hareketler.push({
      id, islem: `i${String(id)}`, tur: 'transfer', uretimEmriId: null, aciklama: null, uretimGirisi: false, geriCevirme: false, geriAlinanId: null, donenCikisId: null, sahip: null, zaman: BigInt(id),
      ...h, kaynak: uc(kaynak), hedef: uc(hedef),
    });
    return id;
  }
  ayir(ncr: string, parti: number, miktar: bigint, statu: number | null = null, onceki: KaliteDurumu = 'serbest'): void { this.yaz({ miktar, sahip: ncr }, [parti, statu, onceki], [parti, statu, 'red']); }
  reddet(parti: number, miktar: bigint, statu: number | null = null): void { this.yaz({ miktar, aciklama: `${ILK_PARCA_RETI} · emir E` }, [parti, statu, 'karar_bekliyor'], [parti, statu, 'red']); }
  // malzemeler: [lot, malzeme, statü, kırmızı, sağlam]; giren ürün lotuna girer.
  say(islem: string, malzemeler: readonly [number, number, number | null, bigint, bigint][], girenler: readonly { parti: number; miktar: bigint; kalite?: KaliteDurumu; ek?: string }[], { is = 1, op = '20' } = {}): { cikan: number[]; giren: number[] } {
    const aciklama = `Üretim sayımı · emir ${String(is)} · OP ${op}`, ortak = { islem, uretimEmriId: is };
    const kaydet = (id: number, s: Partial<SayimHareketi> & Pick<SayimHareketi, 'malzemeId' | 'partiId' | 'miktar' | 'giren'>, a = aciklama): number => {
      this.sayimlar.push({ id, ...ortak, aciklama: a, cevirme: false, statuId: null, kirmizi: false, ...s });
      return id;
    };
    return {
      cikan: malzemeler.flatMap(([parti, malzemeId, statuId, kirmizi, saglam]) => [[kirmizi, true], [saglam, false]].filter(([m]) => (m as bigint) > 0n).map(([m, k]) =>
        kaydet(this.yaz({ ...ortak, tur: 'cikis', miktar: m as bigint, aciklama }, [parti, statuId, k === true ? 'red' : 'serbest'], null), { malzemeId, partiId: parti, statuId, miktar: m as bigint, giren: false, kirmizi: k as boolean }))),
      giren: girenler.map(({ parti, miktar, kalite = 'red', ek = '' }) =>
        kaydet(this.yaz({ ...ortak, tur: 'giris', miktar, aciklama: aciklama + ek, uretimGirisi: true }, null, [parti, null, kalite]), { malzemeId: 100, partiId: parti, miktar, giren: true, kirmizi: kalite === 'red' }, aciklama + ek)),
    };
  }
  // Ara adım: parça aynı lotta öteki hâle çevrilir.
  cevir(islem: string, parti: number, miktar: bigint, kaynak: KaliteDurumu, yanlar: readonly [number, number, bigint, bigint][], { is = 1, op = '20', ek = '' } = {}): void {
    this.say(islem, yanlar.map(([p, m, k, s]) => [p, m, null, k, s]), [], { is, op });
    const aciklama = `Üretim sayımı · emir ${String(is)} · OP ${op}${ek}`;
    const id = this.yaz({ islem, uretimEmriId: is, miktar, aciklama }, [parti, null, kaynak], [parti, ISLENMIS, 'red']);
    this.sayimlar.push({ id, islem, uretimEmriId: is, aciklama, giren: true, cevirme: true, malzemeId: 50, statuId: ISLENMIS, partiId: parti, kirmizi: true, miktar });
  }
  // Eksi kapanışı: sarf kırmızı lottan yeniden yazılır, ürün olduğu yerde kırmızıya döner. lotsuz: eksisi açık kalan sarf.
  kapat(islem: string, malzemeler: readonly [parti: number, kirmizi: bigint][], lotsuz: bigint, urunler: readonly { parti: number; miktar: bigint; kalite: KaliteDurumu }[]): void {
    const isaret = 'Teslim ORN-TS eksiyi kapattı', sayim = 'Üretim sayımı · emir 1 · OP 20', ortak = { islem, uretimEmriId: 1, cevirme: false, statuId: null };
    for (const [partiId, miktar] of malzemeler) {
      const aciklama = `${sayim} · ${isaret}`;
      this.sayimlar.push({ id: this.yaz({ islem, uretimEmriId: 1, tur: 'cikis', miktar, aciklama }, [partiId, null, 'red'], null), ...ortak, aciklama, malzemeId: 10, partiId, miktar, giren: false, kirmizi: true });
    }
    if (lotsuz > 0n) this.sayimlar.push({ id: this.yaz({ islem, uretimEmriId: 1, tur: 'cikis', miktar: lotsuz }, null, null), ...ortak, aciklama: `${sayim} · ${isaret}`, malzemeId: 10, partiId: null, miktar: lotsuz, giren: false, kirmizi: false });
    for (const { parti, miktar, kalite } of urunler) {
      const aciklama = `${isaret} · ${sayim}`;
      this.sayimlar.push({ id: this.yaz({ islem, uretimEmriId: 1, miktar, aciklama, uretimGirisi: true }, [parti, null, kalite], [parti, null, 'red']), ...ortak, aciklama, malzemeId: 100, partiId: parti, miktar, giren: true, kirmizi: true });
    }
  }
  oku(birakmayan: readonly string[] = [], sayimlar: readonly SayimHareketi[] = this.sayimlar): Map<number, { paylar: RedPayi[]; belirsiz: bigint; gidenler: ReadonlyMap<number, readonly RedPayi[]> }> {
    const partiler = [...new Set(this.hareketler.flatMap((h) => [h.kaynak?.partiId, h.hedef?.partiId]))].filter((p) => p != null);
    const kirmizi = this.hareketler.filter((h) => h.kaynak?.kalite === 'red' || h.hedef?.kalite === 'red');
    return soyluRedler(new Map(partiler.map((p) => {
      const lotun = kirmizi.filter((h) => h.kaynak?.partiId === p || h.hedef?.partiId === p);
      const bakiyeler = [null, ISLENMIS].map((statuId) => ({
        konumId: TEZGAH, statuId, miktar: lotun.reduce((t, h) => t + (h.hedef?.partiId === p && h.hedef.statuId === statuId && h.hedef.kalite === 'red' ? h.miktar : 0n) - (h.kaynak?.partiId === p && h.kaynak.statuId === statuId && h.kaynak.kalite === 'red' ? h.miktar : 0n), 0n),
      }));
      for (const b of bakiyeler) assert.ok(b.miktar >= 0n, `lot ${String(p)} eksiye düştü, örnek yanlış`);
      return [p, { hareketler: lotun, bakiyeler }];
    })), sayimlar, new Set(birakmayan));
  }
  // Lotun payları kısa yazımla: "5 A" uygunsuzluğun, "5 A+C" ikisinin, "2 ret" başka kararın, "1 sayım" sayımda bulunanın.
  ozet(parti: number, birakmayan: readonly string[] = [], sayimlar?: readonly SayimHareketi[]): string[] {
    const { paylar } = this.oku(birakmayan, sayimlar).get(parti)!;
    return paylar.map((p) => `${String(p.miktar)} ${p.tur === 'baska' ? 'ret' : p.tur === 'sayim' ? 'sayım' : (p.turetilen?.map((s) => s.sahip) ?? [`(${p.sahip!})`]).join('+')}`).sort();
  }
}
const deneyle = (f: (d: Defter) => void): Defter => { const d = new Defter(); f(d); return d; };

describe('5398: kırmızı ürünün uygunsuzluğu', () => {
  test('son adımın ürünü malzemesinin uygunsuzluğunu taşır; lotu ve sayıldığı an bellidir', () => {
    const d = deneyle((x) => { x.ayir('A', 1, 20n); x.say('s1', [[1, 10, null, 5n, 0n]], [{ parti: 11, miktar: 5n }]); });
    const [p] = d.oku().get(11)!.paylar;
    assert.deepEqual(p, {
      konumId: TEZGAH, statuId: null, tur: 'uygunsuzluk', sahip: 'A', onceki: 'serbest', uretimEmriId: 1, neden: null, miktar: 5n, turetilen: [{ sahip: 'A', partiId: 1, statuId: null, zaman: 3n }],
    });
    assert.deepEqual(d.ozet(1), ['15 (A)']);
  });

  test('5771: eksi kapanışında ürün kırmızı lotun uygunsuzluğunu taşır; açık kalan sarf payı bölmez', () => {
    assert.deepEqual(deneyle((x) => { x.ayir('A', 1, 3n); x.ayir('B', 2, 1n); x.kapat('k1', [[1, 3n], [2, 1n]], 4n, [{ parti: 11, miktar: 4n, kalite: 'serbest' }]); }).ozet(11), ['1 B', '3 A']);
  });
  test('5771: eksi kapanışında kararını bekleyen ürün önce kararını bekleyen malzemeden sayılır', () => {
    const d = deneyle((x) => {
      x.ayir('A', 1, 1n);
      x.ayir('B', 2, 1n, null, 'karar_bekliyor');
      x.kapat('k1', [[1, 1n], [2, 1n]], 0n, [{ parti: 11, miktar: 1n, kalite: 'karar_bekliyor' }, { parti: 12, miktar: 1n, kalite: 'serbest' }]);
    });
    assert.deepEqual([d.ozet(11), d.ozet(12)], [['1 B'], ['1 A']]);
  });

  test('başka kararla kırmızı malzeme önce gider; ürünün o kadarı uygunsuzluğun değildir', () => {
    const d = deneyle((x) => { x.reddet(1, 2n); x.ayir('A', 1, 3n); x.say('s1', [[1, 10, null, 3n, 0n]], [{ parti: 11, miktar: 3n }]); });
    assert.deepEqual(d.ozet(11), ['1 A', '2 ret']);
    assert.equal(d.oku().get(11)!.paylar.find((p) => p.tur === 'baska')!.neden, 'ilk_parca');
    assert.deepEqual([d.ozet(1), d.oku().get(1)!.belirsiz], [['2 (A)'], 2n]);
  });

  test('giren kırmızı çıkandan çoksa artanı da aynı sebebindir', () => {
    assert.deepEqual(deneyle((x) => { x.ayir('A', 1, 2n); x.say('s1', [[1, 10, null, 2n, 11n]], [{ parti: 11, miktar: 13n }]); }).ozet(11), ['13 A']);
    assert.deepEqual(deneyle((x) => { x.reddet(1, 1n); x.ayir('A', 1, 2n); x.say('s1', [[1, 10, null, 3n, 17n]], [{ parti: 11, miktar: 20n }]); }).ozet(11), ['1 ret', '19 A']);
    assert.deepEqual(deneyle((x) => { x.reddet(1, 1n); x.say('s1', [[1, 10, null, 1n, 17n]], [{ parti: 11, miktar: 18n }]); }).ozet(11), ['18 ret']);
    // Giriş kaliteye göre bölünmüşse yalnız kırmızısı.
    assert.deepEqual(deneyle((x) => { x.ayir('A', 1, 2n); x.say('s1', [[1, 10, null, 2n, 11n]], [{ parti: 11, miktar: 11n, kalite: 'serbest' }, { parti: 11, miktar: 2n }]); }).ozet(11), ['2 A']);
  });

  test('miktar malzemenin birimiyle değil ürünün adediyledir, başka kararın payı yukarı yuvarlanır', () => {
    assert.deepEqual(deneyle((x) => { x.ayir('A', 1, 10n); x.say('s1', [[1, 10, null, 10n, 0n]], [{ parti: 11, miktar: 5n }]); }).ozet(11), ['5 A']);
    assert.deepEqual(deneyle((x) => { x.reddet(1, 3n); x.ayir('A', 1, 7n); x.say('s1', [[1, 10, null, 10n, 0n]], [{ parti: 11, miktar: 5n }]); }).ozet(11), ['2 ret', '3 A']);
    assert.deepEqual(deneyle((x) => { x.reddet(1, 1n); x.ayir('A', 1, 9n); x.say('s1', [[1, 10, null, 10n, 0n]], [{ parti: 11, miktar: 40n }]); }).ozet(11), ['36 A', '4 ret']);
  });

  test('taşınan parça iki uygunsuzluktan adet adet gelir; yan malzemenin uygunsuzluğu hepsinindir', () => {
    const iki = deneyle((x) => { x.ayir('A', 1, 3n, ISLENMIS); x.ayir('C', 2, 2n, ISLENMIS); x.say('s1', [[1, 10, ISLENMIS, 3n, 0n], [2, 10, ISLENMIS, 2n, 0n]], [{ parti: 11, miktar: 5n }]); });
    assert.deepEqual(iki.ozet(11), ['2 C', '3 A']);
    const yan = deneyle((x) => { x.ayir('A', 1, 3n, ISLENMIS); x.ayir('C', 5, 20n); x.say('s1', [[1, 10, ISLENMIS, 3n, 2n], [5, 60, null, 5n, 0n]], [{ parti: 11, miktar: 5n }]); });
    assert.deepEqual(yan.ozet(11), ['5 A+C']);
    const ret = deneyle((x) => { x.ayir('A', 1, 5n, ISLENMIS); x.reddet(5, 1n); x.ayir('C', 5, 4n); x.say('s1', [[1, 10, ISLENMIS, 5n, 0n], [5, 60, null, 5n, 0n]], [{ parti: 11, miktar: 5n }]); });
    assert.deepEqual(ret.ozet(11), ['1 ret', '4 A+C']);
  });

  test('taşınan, hâli olan malzemedir: iki uygunsuzluğu adet adet verir, hâli olmayan yan malzemeninki ikisine de eklenir', () => {
    const d = deneyle((x) => { x.ayir('A', 1, 2n, ISLENMIS); x.ayir('B', 2, 3n, ISLENMIS); x.ayir('C', 5, 5n); x.say('s1', [[1, 10, ISLENMIS, 2n, 0n], [2, 10, ISLENMIS, 3n, 0n], [5, 60, null, 5n, 0n]], [{ parti: 11, miktar: 5n }]); });
    assert.deepEqual(d.ozet(11), ['2 A+C', '3 B+C']);
  });

  test('aynı uygunsuzluk iki malzemeden gelirse sonra sayılanın lotu ve anı geçerlidir, malzemenin sırası ne olursa olsun', () => {
    for (const ters of [false, true]) {
      const d = deneyle((x) => {
        x.ayir('A', 1, 5n); x.ayir('A', 5, 5n); x.say('s1', [[1, 10, null, 5n, 0n]], [{ parti: 11, miktar: 5n }]);
        const malzemeler: [number, number, null, bigint, bigint][] = [[11, 100, null, 5n, 0n], [5, 60, null, 5n, 0n]];
        x.say('s2', ters ? malzemeler.reverse() : malzemeler, [{ parti: 21, miktar: 5n }], { is: 2 });
      });
      assert.deepEqual(d.oku().get(21)!.paylar.map((p) => p.turetilen), [[{ sahip: 'A', partiId: 5, statuId: null, zaman: 7n }]], `ters ${String(ters)}`);
    }
  });

  test('hangisinin taşınan olduğu bilinmiyorsa uygunsuzlukların hepsi parçanın tamamınındır', () => {
    assert.deepEqual(deneyle((x) => { x.ayir('A', 1, 3n); x.ayir('C', 2, 2n); x.say('s1', [[1, 10, null, 3n, 2n], [2, 60, null, 2n, 3n]], [{ parti: 11, miktar: 5n }]); }).ozet(11), ['5 A+C']);
  });

  test('ara adım: sağlam parça yan malzemesi yüzünden kırmızı olur, kendi uygunsuzluğu olan ikisini de taşır', () => {
    assert.deepEqual(deneyle((x) => { x.ayir('C', 5, 20n); x.cevir('s1', 1, 5n, 'serbest', [[5, 60, 5n, 0n]]); }).ozet(1), ['5 C']);
    const d = deneyle((x) => { x.ayir('A', 1, 8n); x.ayir('C', 5, 20n); x.cevir('s1', 1, 5n, 'red', [[5, 60, 5n, 0n]]); });
    assert.deepEqual(d.ozet(1), ['3 (A)', '5 A+C']);
    assert.deepEqual(d.oku().get(1)!.paylar.find((p) => p.turetilen !== undefined)!.turetilen!.map((s) => s.partiId), [null, 5], 'A parçanın kendi uygunsuzluğudur');
  });

  test('ara adımın sayımı azaltılınca parça yan malzemenin uygunsuzluğundan kurtulur', () => {
    const d = deneyle((x) => {
      x.ayir('A', 1, 5n); x.ayir('C', 5, 20n); x.cevir('s1', 1, 5n, 'red', [[5, 60, 5n, 0n]]);
      x.yaz({ miktar: 2n, uretimEmriId: 1, geriCevirme: true }, [1, ISLENMIS, 'red'], [1, null, 'red']);
    });
    assert.deepEqual(d.ozet(1), ['2 A', '3 A+C']);
    const s = deneyle((x) => {
      x.reddet(1, 2n, ISLENMIS); x.ayir('C', 5, 20n); x.cevir('s1', 1, 5n, 'serbest', [[5, 60, 5n, 0n]]);
      x.yaz({ miktar: 4n, uretimEmriId: 1 }, [1, ISLENMIS, 'red'], [1, null, 'serbest']);
    });
    assert.deepEqual(s.ozet(1), ['1 C', '2 ret'], 'reddedilmiş parça yerinde kalır');
  });

  test('lot değişince pay kendisi gider, uygunsuzluk yine parçayı alandır', () => {
    const d = deneyle((x) => { x.reddet(1, 1n); x.ayir('A', 1, 5n); x.yaz({ miktar: 4n }, [1, null, 'red'], [2, null, 'red']); x.yaz({ miktar: 2n }, [2, null, 'red'], [1, null, 'red']); });
    assert.deepEqual([d.ozet(2), d.ozet(1)], [['2 (A)'], ['1 ret', '3 (A)']]);
  });

  test('fasondan parça parça dönen, çıkanın payıdır; başka kararın payı önce döner', () => {
    const d = deneyle((x) => {
      x.reddet(1, 1n); x.ayir('A', 1, 4n);
      const c = x.yaz({ miktar: 5n, tur: 'cikis' }, [1, null, 'red'], null);
      for (const [parti, miktar] of [[11, 2n], [12, 3n]] as const) x.yaz({ miktar, tur: 'giris', donenCikisId: c, uretimEmriId: 1 }, null, [parti, null, 'red']);
    });
    assert.deepEqual([d.ozet(11), d.ozet(12)], [['1 A', '1 ret'], ['3 A']]);
  });

  test('zincir: ürünün ürünü de aynı uygunsuzluğundur, an ilk sayımındır', () => {
    const d = deneyle((x) => { x.ayir('A', 1, 5n); x.say('s1', [[1, 10, null, 5n, 0n]], [{ parti: 11, miktar: 5n }]); x.say('s2', [[11, 100, null, 4n, 0n]], [{ parti: 21, miktar: 2n }], { is: 2 }); });
    assert.deepEqual([d.ozet(21), d.ozet(11)], [['2 A'], ['1 A']]);
    assert.deepEqual(d.oku().get(21)!.paylar[0]!.turetilen!.map((s) => [s.partiId, s.zaman]), [[1, 3n]]);
  });

  test('sayımda bulunan parçadan yapılmış ürün hiçbir uygunsuzluğun değildir', () => {
    const d = deneyle((x) => { x.yaz({ miktar: 3n, tur: 'sayim_fazla' }, null, [1, null, 'red']); x.ayir('A', 1, 5n); x.say('s1', [[1, 10, null, 4n, 0n]], [{ parti: 11, miktar: 4n }]); });
    assert.deepEqual(d.ozet(11), ['1 A', '3 sayım']);
  });

  test('sayım azaltılınca kalan ürün ilk sayımın kaynağını korur; geri alınmış çıkış o an götüreceğini söyler', () => {
    const d = deneyle((x) => {
      x.reddet(1, 1n); x.ayir('A', 1, 9n);
      const s = x.say('s1', [[1, 10, null, 5n, 0n]], [{ parti: 11, miktar: 5n }]);
      let [giren, cikan, kalan] = [s.giren[0]!, s.cikan[0]!, 5n];
      for (const [islem, eksik] of [['g1', 2n], ['g2', 1n]] as const) {
        const eski = kalan; kalan -= eksik;
        const yeni = x.yaz({ islem, miktar: kalan, tur: 'giris', uretimGirisi: true, uretimEmriId: 1 }, null, [11, null, 'red']);
        x.yaz({ islem, miktar: eski, tur: 'geri_alma', uretimEmriId: 1, geriAlinanId: giren }, [11, null, 'red'], null);
        x.yaz({ islem, miktar: eski, tur: 'geri_alma', uretimEmriId: 1, geriAlinanId: cikan }, null, [1, null, 'red']);
        cikan = x.yaz({ islem, miktar: kalan, tur: 'cikis', uretimEmriId: 1 }, [1, null, 'red'], null);
        giren = yeni;
      }
    });
    assert.deepEqual([d.ozet(11), d.ozet(1)], [['1 A', '1 ret'], ['8 (A)']]);
  });

  test('iki kez azaltılan sayım iki kez de kendi ürününü eksiltir, aynı lota girmiş öteki sayımınkini değil', () => {
    const d = deneyle((x) => {
      x.ayir('A', 1, 5n); x.ayir('C', 2, 5n);
      x.say('s2', [[2, 10, null, 5n, 0n]], [{ parti: 11, miktar: 5n }]);
      const s = x.say('s1', [[1, 10, null, 5n, 0n]], [{ parti: 11, miktar: 5n }]);
      let [giren, cikan, kalan] = [s.giren[0]!, s.cikan[0]!, 5n];
      for (const [islem, eksik] of [['g1', 2n], ['g2', 1n]] as const) {
        const eski = kalan; kalan -= eksik;
        const yeni = x.yaz({ islem, miktar: kalan, tur: 'giris', uretimGirisi: true, uretimEmriId: 1 }, null, [11, null, 'red']);
        x.yaz({ islem, miktar: eski, tur: 'geri_alma', uretimEmriId: 1, geriAlinanId: giren }, [11, null, 'red'], null);
        x.yaz({ islem, miktar: eski, tur: 'geri_alma', uretimEmriId: 1, geriAlinanId: cikan }, null, [1, null, 'red']);
        cikan = x.yaz({ islem, miktar: kalan, tur: 'cikis', uretimEmriId: 1 }, [1, null, 'red'], null);
        giren = yeni;
      }
    });
    assert.deepEqual(d.ozet(11), ['2 A', '5 C']);
  });

  test('geri alınmış çıkış lotun gideni değildir: parça geri gelmiştir, sayılan payı eksiltmez', () => {
    const d = new Defter();
    d.ayir('A', 1, 5n);
    const alinan = d.yaz({ miktar: 2n, tur: 'cikis' }, [1, null, 'red'], null);
    d.yaz({ miktar: 2n, tur: 'geri_alma', geriAlinanId: alinan }, null, [1, null, 'red']);
    const cikan = d.yaz({ miktar: 1n, tur: 'cikis' }, [1, null, 'red'], null);
    assert.deepEqual([...d.oku().get(1)!.gidenler].map(([id, l]) => [id, l.map((p) => [p.sahip, p.miktar])]), [[cikan, [['A', 1n]]]]);
    assert.deepEqual(d.ozet(1), ['4 (A)']);
  });

  test('iki uygunsuzluğu olan parçaya karar yazılınca ikisi de kalır', () => {
    const d = deneyle((x) => {
      x.ayir('A', 1, 5n, null, 'serbest'); x.ayir('C', 5, 20n); x.cevir('s1', 1, 5n, 'red', [[5, 60, 5n, 0n]]);
      x.yaz({ islem: 'k', miktar: 5n, sahip: 'A', uretimEmriId: 1, aciklama: `${KARAR_ICIN_ALINDI} · emir 1` }, [1, ISLENMIS, 'red'], [1, ISLENMIS, 'karar_bekliyor']);
      x.yaz({ islem: 'k', miktar: 5n, sahip: 'A', uretimEmriId: 1, aciklama: `Kalite kararı: onay${UYGUNSUZLUK_SURUYOR} · emir 1` }, [1, ISLENMIS, 'serbest'], [1, ISLENMIS, 'red']);
    });
    assert.deepEqual(d.ozet(1), ['5 A+C']);
  });

  test('kararını bekleyen giriş bekler; kararını beklerken sayılmış malzemenin yeri unutulmaz', () => {
    const d = deneyle((x) => { x.ayir('A', 1, 5n, ISLENMIS, 'karar_bekliyor'); x.say('s1', [[1, 10, ISLENMIS, 5n, 0n]], [{ parti: 11, miktar: 3n }, { parti: 11, miktar: 2n, ek: KARARINI_BEKLER }]); });
    assert.deepEqual(d.oku().get(11)!.paylar.map((p) => [p.miktar, p.onceki, p.bekleyenKaynaklar?.map((k) => k.partiId)]), [[3n, 'serbest', [1]], [2n, 'karar_bekliyor', [1]]]);
  });

  test('5574: şartlı kabul edilen giriş, malzemelerinin hangisi kırmızı olursa olsun şartlıdır; ara adımda kararını bekleyen parça bekler', () => {
    const onceki = (asil: KaliteDurumu, yanKirmizi: boolean, ek: string): (string | null | undefined)[] => deneyle((x) => {
      x.ayir('A', 1, 5n, ISLENMIS, asil);
      if (yanKirmizi) x.ayir('B', 2, 5n);
      x.say('s1', [[1, 100, ISLENMIS, 5n, 0n], [2, 10, null, yanKirmizi ? 5n : 0n, yanKirmizi ? 0n : 5n]], [{ parti: 11, miktar: 5n, ek }]);
    }).oku().get(11)!.paylar.map((p) => p.onceki);
    for (const yan of [false, true]) {
      assert.deepEqual(onceki('serbest', yan, SARTLI_KABUL_EDILDI), ['sartli'], String(yan));
      assert.deepEqual(onceki('serbest', yan, `${SARTLI_KABUL_EDILDI} · düzeltildi`), ['serbest'], 'not yalnız sonda okunur');
    }
    // Ara adımda parça kendi satırında kalır: kararını bekleyen bekler, beklemeyen şartlı olur.
    const cevrilen = (asil: KaliteDurumu): (string | null | undefined)[] => deneyle((x) => {
      x.ayir('A', 1, 5n, null, asil); x.ayir('B', 2, 5n);
      x.cevir('s1', 1, 5n, 'red', [[2, 10, 5n, 0n]], { ek: SARTLI_KABUL_EDILDI });
    }).oku().get(1)!.paylar.map((p) => p.onceki);
    assert.deepEqual([cevrilen('serbest'), cevrilen('karar_bekliyor')], [['sartli'], ['karar_bekliyor']]);
  });

  describe('eşleme', () => {
    test('aynı işlemde yazılan iki iş birbirinin malzemesini almaz', () => {
      const d = deneyle((x) => {
        x.ayir('A', 1, 5n); x.reddet(2, 5n);
        x.say('s1', [[1, 10, null, 5n, 0n]], [{ parti: 11, miktar: 5n }], { is: 1 }); x.say('s1', [[2, 10, null, 5n, 0n]], [{ parti: 12, miktar: 5n }], { is: 2 });
      });
      assert.deepEqual([d.ozet(11), d.ozet(12)], [['5 A'], ['5 ret']]);
    });
    test('aynı işin aynı işlemdeki iki adımı da ayrılır', () => {
      const d = deneyle((x) => {
        x.ayir('A', 1, 5n); x.reddet(2, 5n);
        x.say('s1', [[1, 10, null, 5n, 0n]], [{ parti: 11, miktar: 5n }], { op: '1' }); x.say('s1', [[2, 10, null, 5n, 0n]], [{ parti: 12, miktar: 5n }], { op: '10' });
      });
      assert.deepEqual([d.ozet(11), d.ozet(12)], [['5 A'], ['5 ret']]);
    });
    test('girişin açıklamasına eklenen not eşlemeyi bozmaz', () => {
      assert.deepEqual(deneyle((x) => { x.ayir('A', 1, 5n); x.say('s1', [[1, 10, null, 5n, 0n]], [{ parti: 11, miktar: 5n, ek: ' · KE-1 kartına' }]); }).ozet(11), ['5 A']);
    });
    test('kaynağı bulunmayan giriş kırmızı kalır', () => {
      const d = deneyle((x) => { x.ayir('A', 1, 5n); x.say('s1', [[1, 10, null, 5n, 0n]], [{ parti: 11, miktar: 5n }]); });
      assert.deepEqual(d.ozet(11, [], []), ['5 ret']);
      const lotsuz = soyluRedler(new Map([[11, { hareketler: d.hareketler.filter((h) => h.hedef?.partiId === 11), bakiyeler: [{ konumId: TEZGAH, statuId: null, miktar: 5n }] }]]), d.sayimlar);
      assert.equal(lotsuz.get(11)!.paylar[0]!.tur, 'baska', 'kaynak lot okunmadı');
    });
    test('aynı işlemde kendine dönen zincir kırmızı kalır', () => {
      const d = deneyle((x) => {
        x.ayir('A', 1, 5n); x.yaz({ miktar: 5n, tur: 'giris' }, null, [2, null, 'red']);
        x.yaz({ islem: 'd', miktar: 5n }, [1, null, 'red'], [2, null, 'red']); x.yaz({ islem: 'd', miktar: 5n }, [2, null, 'red'], [1, null, 'red']);
      });
      assert.ok([...d.ozet(1), ...d.ozet(2)].some((s) => s.endsWith('ret')));
    });
  });
});
