import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { taslakKomutu, type TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { tasimaDenetimi } from './atolye-komutlari-kurallar.ts';
import { AN, HESAP, isler, kokpit, KISI, sec, SIMDI, tasi, URET, type Calisma, type Kokpit, type Nesne, type Op } from './kokpit-taslagi-ortak.test.ts';
import { rastgele } from './rastgele-atolye-ortak.test.ts';
import { DIZ_BAYAT, dizImzasi, elleBolAdimi, imza, oynat, planiDusur, uygulaKarari, yedeksiz, type TaslakSatiri } from './taslak-kurallar.ts';
import { tasimaHesabi } from './tasima.ts';

// 5519: Kokpit'in yolu, veritabanı olmadan ve gerçek motorla (kokpit-taslagi-ortak.test.ts). Ölçü: görünüm, hiçbir planı düşürmeden oynatılan
// taslağınkiyle bire bir aynıdır.
const SA = 3_600_000;
const yakin = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
const ozet = (c: Calisma): unknown => ({
  kilit: c.locks, yer: c.plan.ops, yerlesmeyen: c.plan.fail, bekleyen: (c.bekleyen ?? []).length, guncel: c.plan.dataVer === c.dataVer, w: c.w, elleBol: c.elleBol ?? null, down: c.down, ekMesai: c.ekMesai,
});
// Dizmeden sonra: hata yok, plan güncel, bekleyen yok ve görünüm planı düşürülmeyen taslağınkiyle aynı.
function esit(k: Kokpit, ne: string): void {
  assert.deepEqual(k.hatalar(), [], ne);
  const v = k.gorunum();
  assert.equal((v.bekleyen ?? []).length, 0, `${ne}: bekleyen`);
  assert.equal(v.plan.dataVer, v.dataVer, `${ne}: plan güncel`);
  assert.deepEqual(ozet(v), ozet(k.adimAdim()), ne);
}
// Önizlemenin hesabı (atolye-komutlari.ts isTasiOnizlemesi): görünümden, komutla aynı denetim.
function onizleme(v: Calisma, k: TaslakKomutu): number | null {
  if (k.tur !== 'tasi') return null;
  const d = tasimaDenetimi(v, k, AN); if ('hata' in d) return null;
  const s = tasimaHesabi(d.deger, d.simdi, k); return s.gecerli ? s.isler.find((y) => y.tur === 'tasinan')?.S ?? null : null;
}
// Taşır ve dizer: önizlemenin saati = yazılan kilit = dizmeden sonra okunan yer.
async function tasiVeDiz(k: Kokpit, komut: TaslakKomutu, ne: string): Promise<boolean> {
  assert.equal(komut.tur, 'tasi');
  if (komut.tur !== 'tasi') return false;
  const oz = onizleme(k.gorunum(), komut), y = k.yaz(komut);
  if (y === null || typeof y === 'string') return false;
  assert.notEqual(oz, null, ne);
  assert.ok(yakin(y.deger.locks[komut.isId]!.S, oz!), `${ne}: önizleme ${String(oz)}, kilit ${String(y.deger.locks[komut.isId]!.S)}`);
  assert.deepEqual(k.gorunum().locks, y.deger.locks, `${ne}: komutun cevabı = okuma`);
  await k.diz();
  const v = k.gorunum();
  assert.ok(yakin(v.plan.ops[komut.isId]!.S, v.locks[komut.isId]!.S), `${ne}: iş kilit saatinde`);
  esit(k, ne);
  return true;
}
// Aynı tezgâhta dolu bir yere taşıma: verilen sıradaki ilk geçerli olan.
async function doluYereTasi(k: Kokpit, r: () => number, ne: string): Promise<boolean> {
  for (let i = 0; i < 12; i++) {
    const l = isler(k.gorunum()), x = l[Math.floor(r() * l.length)]!, ayni = l.filter((y) => y.m === x.m && y.job !== x.job), h = ayni[Math.floor(r() * ayni.length)];
    if (h !== undefined && await tasiVeDiz(k, tasi(x, h.S), ne)) return true;
  }
  return false;
}
// Yeri değişen işin adıyla bayatlık (5527).
const bayat = (z: Op): string => `Plan bu arada değişti: E-${z.job.slice(1)} OP ${z.id.slice(z.job.length + 1)} başka yere geçti; taslağı yeniden dizin.`;

describe('art arda taslak komutları (5519)', () => {
  test('K1, K2: art arda dört taşımada hiçbiri geri dönmez; önizleme, komutun cevabı ve okuma aynı yeri verir; bir ve üç saat sonra da tutar', async () => {
    let say = 0;
    for (let tohum = 5200; tohum < 5208; tohum++) {
      const k = await kokpit(tohum, { akisli: tohum % 2 === 1 }), r = rastgele(tohum + 1);
      for (let i = 0; i < 4; i++) if (await doluYereTasi(k, r, `tohum ${String(tohum)}, taşıma ${String(i + 1)}`)) say++;
      // Taşımanın öne çektiği adımın saati geçtiyse komut yeniden hesaplanır (KURGU N3); o taslak burada ölçülmez.
      const ilkKilit = Math.min(...Object.values(k.gorunum().locks).map((x) => x.S));
      for (const s of [1, 3]) if (ilkKilit >= SIMDI + s) assert.deepEqual(k.oku(AN + s * SA).hatalar.filter((h) => h !== null), [], `tohum ${String(tohum)}, ${String(s)} saat sonra`);
    }
    assert.ok(say >= 28, `yeterli taşıma: ${String(say)}`);
  });

  test('K3: bütün komut türleri, geri al ve ileri al karışık; her dizmeden sonra görünüm adım adım görülenle aynı', async () => {
    const turler = Object.keys(URET) as TaslakKomutu['tur'][];
    assert.deepEqual([...turler].sort(), taslakKomutu.options.map((o) => o.shape.tur.value).sort(), 'sözleşmedeki her komut türü denenir');
    const yazilan = new Map<string, number>(); let geriAl = 0, ileriAl = 0, dizmesiz = 0;
    for (let tohum = 6100; tohum < 6106; tohum++) {
      const k = await kokpit(tohum, { akisli: tohum % 2 === 0, fason: tohum % 3 === 0, suren: tohum % 4 === 0 }), r = rastgele(tohum + 7);
      const cikan: string[] = [];
      for (let i = 0; i < 13; i++) {
        const v = k.gorunum(), x = sec(isler(v), r); if (x === undefined) break;
        const adaylar = turler.filter((t) => URET[t](v, x, rastgele(i), cikan) !== null).sort((p, q) => (yazilan.get(p) ?? 0) - (yazilan.get(q) ?? 0) + r() - 0.5);
        const t = r() < 0.35 ? 'tasi' : adaylar[0]!, komut = URET[t](v, x, r, cikan); if (komut === null) continue;
        const ne = `tohum ${String(tohum)}, ${String(i)}: ${JSON.stringify(komut)}`;
        const y = k.yaz(komut); if (y === null || typeof y === 'string') continue;
        assert.deepEqual(ozet(k.gorunum()), ozet(y.deger), `${ne}: komutun cevabı = okuma`);
        yazilan.set(t, (yazilan.get(t) ?? 0) + 1);
        if (komut.tur === 'plandan-cikar') cikan.unshift(...komut.emirler); else if (komut.tur === 'plana-al') cikan.shift();
        await k.diz(); esit(k, ne);
        if (r() < 0.3) {
          const g = k.geri()!; geriAl++;
          // Yarısında dizme beklenmeden yeni komut yazılır, sonra o da geri alınır.
          if (r() < 0.5) { const z = sec(isler(k.gorunum()), r); if (z !== undefined && typeof k.yaz(tasi(z, z.S + 5)) === 'object') { dizmesiz++; if (r() < 0.5) k.geri(); } }
          await k.diz(); if (k.satirlar().some((s) => s.komut.tur !== 'diz')) esit(k, `${ne}: geri al`);
          const ileri = k.yaz(g); if (ileri !== null && typeof ileri !== 'string') { ileriAl++; await k.diz(); esit(k, `${ne}: ileri al`); }
        }
      }
    }
    const eksik = turler.filter((t) => !yazilan.has(t));
    assert.deepEqual(eksik, [], `her tür en az bir kez yazıldı: ${JSON.stringify([...yazilan])}`);
    assert.ok(geriAl >= 5 && ileriAl >= 5 && dizmesiz >= 2, JSON.stringify({ geriAl, ileriAl, dizmesiz }));
  });

  test('K3a: uzatılan adım sonra taşınıp dizilince hedef bitiş kaymaz', async () => {
    const k = await kokpit(5301), x = isler(k.gorunum())[0]!;
    assert.equal(typeof k.yaz({ tur: 'adim-uzadi', isId: x.id, ekSaat: 4 }), 'object'); await k.diz(); esit(k, 'uzadı');
    const once = (k.gorunum().w['adimEk'] as Nesne)[x.id];
    for (const s of [6, 11]) { assert.ok(await tasiVeDiz(k, tasi(x, k.gorunum().plan.ops[x.id]!.S + s), `taşıma +${String(s)}`)); assert.deepEqual((k.gorunum().w['adimEk'] as Nesne)[x.id], once); }
  });

  test('K3b: elle bölünen adımın ikinci payı ve bölünmüş adım başka tezgâha taşınır', async () => {
    const k = await kokpit(5302), v = k.gorunum();
    const x = isler(v).find((y) => { const b = elleBolAdimi(v, y.id); return typeof b !== 'string' && b.adet >= 4 && b.tezgahlar.length > 1; })!, b = elleBolAdimi(v, x.id);
    assert.ok(typeof b !== 'string');
    assert.equal(typeof k.yaz({ tur: 'elle-bol', isId: x.id, paylar: b.tezgahlar.slice(0, 2).map((t, i) => ({ adet: i === 0 ? 2 : b.adet - 2, tezgah: t })) }), 'object'); await k.diz(); esit(k, 'bölündü');
    const pay2 = k.gorunum().plan.ops[`${x.id}~2`]!;
    assert.ok(await tasiVeDiz(k, tasi(pay2, pay2.S + 8), 'ikinci pay'));
    const pay1 = k.gorunum().plan.ops[x.id]!, baska = b.tezgahlar.find((t) => t !== pay1.m)!;
    assert.ok(await tasiVeDiz(k, tasi(pay1, pay1.S + 20, baska), 'ilk pay başka tezgâha'));
    assert.equal(k.gorunum().elleBol![x.id]![0]!.m, baska);
  });

  test('K3c: süren iş uzayıp dizme kilidi kaydırınca ikinci taşıma tam kayan işe yapılır', async () => {
    let say = 0;
    for (let tohum = 5310; tohum < 5315; tohum++) {
      const k = await kokpit(tohum, { suren: true }), v = k.gorunum(), suren = Object.values(v.plan.ops).filter((x) => x.act === 1);
      const s = suren.find((x) => isler(v).some((y) => y.m === x.m)); if (s === undefined) continue;
      const y = isler(v).filter((z) => z.m === s.m && z.job !== s.job).sort((p, q) => p.S - q.S)[0]; if (y === undefined) continue;
      k.ortakYaz({ ...v, locks: { ...v.locks, [y.id]: { m: y.m, S: y.S } } });
      if (typeof k.yaz({ tur: 'adim-uzadi', isId: s.id, ekSaat: Math.ceil(y.S - s.S) + 12 }) !== 'object') continue;
      await k.diz();
      const kayan = k.gorunum().locks[y.id]!; if (yakin(kayan.S, y.S)) continue;
      esit(k, `tohum ${String(tohum)}: kilit kaydı`);
      if (await tasiVeDiz(k, tasi(k.gorunum().plan.ops[y.id]!, kayan.S + 9), `tohum ${String(tohum)}: kayan iş`) && await doluYereTasi(k, rastgele(tohum), `tohum ${String(tohum)}: sonraki`)) say++;
    }
    assert.ok(say >= 3, `kilidi kaydırılan atölye: ${String(say)}`);
  });

  test('K4, K5a: birinci dizmenin yerleştirdiği adım taşınır ve geri dönmez; dizmeler silinince de yazıldığı yerde kalır; saklanan hesabı yoksa nedeniyle düşer', async () => {
    const k = await kokpit(5330), x = isler(k.gorunum()).find((y) => y.id.endsWith('.10'))!;
    k.yaz({ tur: 'plandan-cikar', emirler: [x.job] }); await k.diz();
    const v = k.gorunum(); k.ortakYaz(v); k.satirYaz([]);
    const t = await kokpit(5330); t.ortakYaz(v);
    assert.equal(v.plan.ops[x.id], undefined);
    const ilk = Object.keys(v.plan.ops).length;
    assert.equal(typeof t.yaz({ tur: 'plana-al', emirId: x.job, tezgah: x.m, baslangic: x.S }), 'object'); await t.diz(); esit(t, 'plana alındı');
    assert.ok(Object.keys(t.gorunum().plan.ops).length > ilk);
    const son = Object.values(t.gorunum().plan.ops).filter((y) => y.job === x.job).sort((p, q) => q.S - p.S)[0]!;
    assert.ok(await tasiVeDiz(t, tasi(son, son.S + 7), 'yeni yerleşen adım'));
    const yer = t.gorunum().locks[son.id]!;
    // Çatışmanın seçimi bütün dizmeleri siler (taslakSecimiYaz).
    t.satirYaz(t.satirlar().filter((s) => s.komut.tur !== 'diz'));
    assert.deepEqual(t.hatalar(), []); assert.deepEqual(t.gorunum().locks[son.id], yer);
    const h = t.oku(AN, t.ortak(), t.satirlar().map(({ hesap: _, ...y }) => y));
    assert.equal(h.hatalar[0], null); assert.match(h.hatalar[1]!, /İş planda bulunamadı|adımını yerleştirin/);
    assert.equal(h.deger.locks[son.id] === undefined || !yakin(h.deger.locks[son.id]!.S, yer.S), true, 'taşıma yazılmaz');
    await t.diz(); assert.deepEqual(t.hatalar(), []); assert.deepEqual(t.gorunum().locks[son.id], yer); assert.ok(yakin(t.gorunum().plan.ops[son.id]!.S, yer.S));
  });

  test('K4a: yalnız dizmeden önce doğan bekleyen düşer; aynı emrin sonraki taşıması ve dizilmeyen emir bekler', async () => {
    const k = await kokpit(5340), [x, y] = isler(k.gorunum()).filter((z, i, l) => l.findIndex((q) => q.job === z.job) === i);
    k.yaz(tasi(x!, x!.S + 9)); await k.diz(); esit(k, 'ilk');
    const x2 = k.gorunum().plan.ops[x!.id]!; assert.equal(typeof k.yaz(tasi(x2, x2.S + 9)), 'object');
    let v = k.gorunum();
    assert.equal(v.bekleyen!.length, 1); assert.notEqual(v.plan.dataVer, v.dataVer);
    // Yalnız öteki emir dizilir: aynı emrin ikinci taşıması bekler, birincininki düşer.
    k.yaz(tasi(y!, y!.S + 9));
    const kapsam = [...new Set(k.gorunum().bekleyen!.at(-1)!.isler)]; assert.ok(!kapsam.includes(x!.job), 'iki taşıma ayrı emirlerde');
    await k.diz(kapsam); v = k.gorunum();
    assert.deepEqual(k.hatalar(), []); assert.equal(v.bekleyen!.length, 1); assert.ok(v.bekleyen![0]!.isler.includes(x!.job)); assert.notEqual(v.plan.dataVer, v.dataVer);
    await k.diz(['*']); esit(k, "'*' ile dizme");
  });

  test('K5, K5b: ortak planda başka iş taşınınca dizme bayat olur, Uygula yazmaz; seçim satır çıkarınca fark kullanılmaz', async () => {
    const k = await kokpit(5350), ilk = k.gorunum(), r = rastgele(3);
    for (let i = 0; i < 2; i++) assert.ok(await doluYereTasi(k, r, `taşıma ${String(i)}`));
    const taban = imza(k.ortak()), kilitli = k.gorunum().locks;
    const z = isler(ilk).find((x) => kilitli[x.id] === undefined)!;
    const degisen: Calisma = { ...ilk, plan: { ...ilk.plan, ops: { ...ilk.plan.ops, [z.id]: { ...z, S: z.S + 1, C: z.C + 1 } } } };
    const o = k.oku(AN, degisen);
    assert.deepEqual(o.hatalar.filter((h) => h !== null), [bayat(z)]); assert.equal(o.dizilmemis, true);
    assert.equal(o.deger.plan.ops[z.id]!.S, z.S + 1, 'görünüm ortak planı gösterir');
    const karar = uygulaKarari(degisen, taban, k.satirlar(), { [`emir:${z.job}`]: 'benim', [`tezgah:${z.m}`]: 'benim' }, KISI, HESAP);
    assert.notEqual(karar.durum, 'yaz');
    const eksik = oynat(ilk, k.satirlar().slice(1), KISI, HESAP);
    assert.equal(eksik.gorulen, null); assert.equal(eksik.hatalar.at(-1), DIZ_BAYAT);
  });

  test('K5c: dizmeden sonra yalnız veri sürümü değişirse taşımalar yerinde kalır, plan güncel sayılmaz', async () => {
    const k = await kokpit(5360), r = rastgele(4);
    for (let i = 0; i < 3; i++) assert.ok(await doluYereTasi(k, r, `taşıma ${String(i)}`));
    const v = k.gorunum(), c = k.ortak(), y = k.oku(AN, { ...c, dataVer: c.dataVer + 1 });
    assert.deepEqual(y.hatalar.filter((h) => h !== null), []);
    assert.deepEqual([y.deger.locks, y.deger.plan.ops], [v.locks, v.plan.ops]); assert.notEqual(y.deger.plan.dataVer, y.deger.dataVer);
  });

  test('K6: ikinci taşıma geri alınınca birincisi yerinde kalır; ileri al ikinciyi aynı yere koyar', async () => {
    const k = await kokpit(5370), r = rastgele(5);
    assert.ok(await doluYereTasi(k, r, 'birinci')); const v1 = k.gorunum();
    assert.ok(await doluYereTasi(k, r, 'ikinci')); const v2 = k.gorunum();
    const g = k.geri()!; await k.diz(); esit(k, 'geri al');
    assert.deepEqual([k.gorunum().locks, k.gorunum().plan.ops], [v1.locks, v1.plan.ops]);
    k.yaz(g); await k.diz(); esit(k, 'ileri al');
    assert.deepEqual([k.gorunum().locks, k.gorunum().plan.ops], [v2.locks, v2.plan.ops]);
  });

  test('K6a, K7: son dizme geri alınıp dizilmeden taşınan iş ekranda duran ortak plandan hesaplanır; fark plan diye yazılmaz', async () => {
    let say = 0;
    for (let tohum = 5382; tohum < 5386; tohum++) {
      const k = await kokpit(tohum), r = rastgele(tohum);
      if (!await doluYereTasi(k, r, 'birinci') || !await doluYereTasi(k, r, 'ikinci')) continue;
      // Yalnız dizme geri alınır; sonra ikinci taşıma da. Yedeği olmayan eski satırda (yedeği olan geri-al-yedek-5518.test.ts'te) plan geri gelmez.
      assert.equal(k.sonuAl()?.tur, 'diz'); k.satirYaz(yedeksiz(k.satirlar()));
      for (const adim of ['dizme alındı', 'taşıma alındı']) {
        const v = k.gorunum();
        assert.deepEqual(v.plan.ops, k.ortak().plan.ops, `${adim}: ekran ortak planı gösterir`);
        const karar = uygulaKarari(k.ortak(), imza(k.ortak()), k.satirlar(), {}, KISI, HESAP);
        assert.equal(karar.durum, 'yaz'); if (karar.durum !== 'yaz') return;
        const y = karar.deger as Calisma; assert.deepEqual(ozet(y), ozet(v)); assert.notEqual(y.plan.dataVer, y.dataVer);
        if (adim === 'dizme alındı') k.geri();
      }
      const v = k.gorunum(), x = isler(v).find((z) => v.locks[z.id] === undefined)!;
      if (await tasiVeDiz(k, tasi(x, x.S + 6), `tohum ${String(tohum)}: dizilmeden taşınan`) && await doluYereTasi(k, r, `tohum ${String(tohum)}: sonraki`)) say++;
    }
    assert.ok(say >= 3, String(say));
  });

  test('dizme bayatken yazılan taşıma, ortak plan eski hâline dönüp dizme geçerli olunca da yazıldığı yerde kalır', async () => {
    const k = await kokpit(5395), r = rastgele(8), ilk = k.ortak();
    assert.ok(await doluYereTasi(k, r, 'birinci'));
    const kilitli = k.gorunum().locks, bos = isler(ilk).filter((x) => kilitli[x.id] === undefined).sort((p, q) => p.S - q.S);
    const z = bos.at(-1)!, degisen: Calisma = { ...ilk, plan: { ...ilk.plan, ops: { ...ilk.plan.ops, [z.id]: { ...z, S: z.S + 1, C: z.C + 1 } } } };
    // Ölçen taşıma aranır: ortak planda ve birinci dizmenin planında başka yere oturan. İşaret olmasaydı dizme geçerli olunca yeri kayardı.
    let yer: Calisma['locks'] | null = null;
    for (const x of bos.filter((y) => y.m !== z.m && y.job !== z.job)) {
      for (const h of isler(ilk).filter((y) => y.m === x.m && y.job !== x.job)) {
        k.ortakYaz(degisen); assert.deepEqual(k.hatalar(), [bayat(z)]);
        const y = k.yaz(tasi(x, h.S)); k.ortakYaz(ilk);
        if (y === null || typeof y === 'string') continue;
        const isaretsiz = oynat(ilk, k.satirlar().map(({ dizilmemis: _, ...q }) => q), KISI, HESAP).deger as Calisma;
        if (!yakin(isaretsiz.locks[x.id]?.S ?? 0, y.deger.locks[x.id]!.S)) { yer = y.deger.locks; break; }
        k.sonuAl();
      }
      if (yer !== null) break;
    }
    assert.ok(yer !== null, 'ölçen taşıma bulundu');
    assert.deepEqual(k.hatalar(), []); assert.deepEqual(k.gorunum().locks, yer);
    await k.diz(); esit(k, 'yeniden dizildi'); assert.deepEqual(k.gorunum().locks, yer);
  });

  test('K8, K10: farksız eski satır bugünkü gibi oynar; sahada çalışmaya başlayan işin taşıması yazılmaz, hükmünün kalmadığı söylenir', async () => {
    const k = await kokpit(5398, { eski: true }), r = rastgele(9);
    for (let i = 0; i < 2; i++) assert.ok(await doluYereTasi(k, r, `taşıma ${String(i)}`));
    const farksiz = k.satirlar().map((s) => { if (s.komut.tur !== 'diz') return s; const { gorulen: _, ...d } = s.komut; return { ...s, komut: d }; });
    const o = oynat(k.ortak(), farksiz, KISI, HESAP);
    assert.equal(o.gorulen, null); assert.ok(o.hatalar.every((h) => h === null || h === DIZ_BAYAT));
    const ilk = k.satirlar()[0]!.komut; assert.ok(ilk.tur === 'tasi');
    const c = k.ortak(), x = c.plan.ops[ilk.isId]!;
    const suruyor = k.oku(AN, { ...c, gercek: { [x.id]: { m: x.m, S: SIMDI - 1, n: 1, A: 1 } }, plan: { ...c.plan, ops: { ...c.plan.ops, [x.id]: { ...x, S: SIMDI - 1, act: 1, pin: 1 } } } });
    assert.equal(suruyor.hatalar[0], null); assert.match(suruyor.uyarilar[0]!, /sahada başladı \(.+\); bu taşımanın hükmü kalmadı\.$/);
    assert.deepEqual(suruyor.deger.locks[x.id], c.locks[x.id], 'kilit yazılmaz');
  });

  test('K14: 500 işlik planda 30 taşıma ve dizmenin satırları taslağın 4 MB sınırının altında, hepsi oynatılır', () => {
    // Boyut ölçüsü: her dizmede bütün işlerin yeri değişir (en kötü hâl); motor koşmaz.
    const ops: Record<string, Op> = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`ORN-${String(i)}.10`, { id: `ORN-${String(i)}.10`, job: `ORN-${String(i)}`, m: `T${String(i % 20)}`, S: 20 + i / 7, C: 21 + i / 7, fas: 0 as const }]));
    const c = { dataVer: 1, D: { meta: { baslangic: '2026-10-19' } }, w: {}, locks: {}, bekleyen: [], plan: { ops, fail: [], dataVer: 1 } };
    let l: TaslakSatiri[] = [];
    for (let i = 0; i < 30; i++) {
      l = [...l, { komut: { tur: 'ayar', ayar: { w: { famK: (i + 1) / 40 }, param: {}, ac: [], kapat: [] }, ayrinti: '' }, ne: 'ayar', t: AN }];
      const o = oynat(c, l, KISI, HESAP);
      const plan = { ops: Object.fromEntries(Object.entries(ops).map(([id, x]) => [id, { ...x, S: x.S + (i + 1) / 3, C: x.C + (i + 1) / 3 }])), fail: [] };
      l = [...planiDusur(c, l, KISI, HESAP), { komut: { tur: 'diz', isler: ['*'], plan, onceki: { imza: dizImzasi(o.deger, c), n: l.length, dataVer: 1 } }, ne: 'Plan yeniden dizildi', t: AN }];
    }
    const bayt = Buffer.byteLength(JSON.stringify(l));
    assert.ok(bayt < 4 * 1024 * 1024, String(bayt));
    assert.deepEqual(oynat(c, l, KISI, HESAP).hatalar.filter((h) => h !== null), []);
  });
});
