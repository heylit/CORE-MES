import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitCakismasiAyrintisi } from '#paylasilan/sozlesme/plan.ts';
import { planAni } from './planlama-kurallar.ts';
import { ortam, calisanPayItmesi } from './bolunmus-oncul-ortak.test.ts';

// 3793, 3818: sahada süren iş, kişi tezgâhı ve kilitli adım. Kurulum bolunmus-oncul-ortak içindedir.

describe('plan (gerçek PostgreSQL): çalışan bölünmüş işin payı motor sonrası öncüle göre itilir (3818)', () => {
  const o = ortam();
  test('2. pay canlıdaki OP20\'nin hemen arkasındaysa ilk bakışta itilmez; motor OP20\'yi bir dilim geç koyunca itilir ve "itildi" listesine girer', async () => {
    // 2. pay uzun (25 adet): satırın sonu itilen payın sonudur, zarfın sonu da denetlenir.
    await calisanPayItmesi(o, 'BOF', [5, 25], (plan, k, e2Pay) => plan.ops[k.k20]!.C - 0.25 - plan.ops[e2Pay]!.S);
  });
});

describe('plan (gerçek PostgreSQL): sahada süren iş durdurulanlarda olsa da yerinde; kişi tezgâhındaki ardıl öncülüyle kayar (3793 ek)', () => {
  const { calismaOku, yenidenPlanla, kurKisi, onizle, taslakYaz, baslat, yeri, farkDk } = ortam();
  test('t1\'de sahada süren A OP10 durdurulmuş ve kalanı ileriye kilitlenmiş; B OP10 aynı t1\'de, B OP30 kişi tezgâhında: Kokpit ile yazım 15 dk içinde aynı, ihlal yok', async () => {
    const k = await kurKisi('SSK');
    await baslat(k.a10, k.istT, k.t1);
    // Planlamacı A OP10'u Kokpit'te durdurup kalanını iki gün sonraya taşımış (w.durdurulan ve kilit); operatör sahada durdurmamış.
    const { calisma: c0 } = await calismaOku();
    const ops0 = c0.plan!.ops;
    const { surum, plan } = await yenidenPlanla({
      w: { ...(c0['w'] as Record<string, unknown>), durdurulan: { [k.kA]: 1 } },
      locks: { ...(c0['locks'] as Record<string, unknown>), [k.kA]: { m: String(k.t1), S: ops0[k.kA]!.S + 48 } },
    });
    const { calisma } = await calismaOku();
    const an = (S: number) => planAni(calisma.D.meta.baslangic, S);
    assert.ok(Math.abs(plan.ops[k.kA]!.S - ops0[k.kA]!.S) < 24, 'Kokpit sahada süren işi yerinde tutar');
    const oz = await onizle(surum);
    assert.deepEqual(oz.ihlaller, []);
    const t = await taslakYaz(surum);
    for (const [isEmri, kk] of [[k.b10, k.kB10], [k.b20, k.kB20], [k.b30, k.kB30]] as const) {
      const y = yeri(t, isEmri), o = plan.ops[kk]!;
      assert.ok(farkDk(y.baslangic, an(o.S)) < 15, `${kk}: yazım ${String(y.baslangic)} / Kokpit ${an(o.S)}`);
    }
  });
});

// 3793 2a: Kokpit'in çalışması eski (B'nin adımları saatlerce önce); sunucu motoru B OP10'u sahada süren A'nın arkasına koyar, B OP20 onunla
// kayar. Kişi tezgâhındaki B OP30 motorsuz yazılır: öncülün sunucudaki bitişinden önceye yazılmaz, arkasına itilir.
function kisiItmeSenaryosu(kod: string, bol: boolean) {
  const { DK, calismaOku, planiKaydet, yenidenPlanla, bolVeUygula, kurKisi, onizle, taslakYaz, baslat, kaydir, yeri } = ortam();
  test(`kişi tezgâhındaki ${bol ? 'bölünmüş' : 'tek parça'} ardıl, öncülü sunucuda kayınca öncülün arkasına itilir ve "itildi" döner`, async () => {
    const k = await kurKisi(kod);
    await baslat(k.a10, k.istT, k.t1);
    const bolme = bol ? { [k.kB30]: [{ adet: 15, m: `kisi-${String(k.operatorId)}` }, { adet: 15, m: `kisi-${String(k.ikinci)}` }] } : {};
    const { plan } = bol ? await bolVeUygula(bolme) : await yenidenPlanla();
    const b30 = Object.keys(plan.ops).filter((x) => x === k.kB30 || x.startsWith(`${k.kB30}~`));
    assert.equal(b30.length, bol ? 2 : 1, JSON.stringify(b30));
    // Kokpit'te B OP10-20 20 saat, B OP30 22 saat önce (kişinin önceki vardiyası): kuyruk turu B OP20'yi sahada süren A'yı bilmeden erken sayar,
    // B OP30 onun arkasında görünür; motor B OP10'u A'nın arkasına koyunca B OP30 öncülünden önce kalırdı.
    const surum = await planiKaydet(kaydir(kaydir(plan, [k.kB10, k.kB20], -20), b30, -22), bol ? { elleBol: bolme } : {});
    const oz = await onizle(surum);
    assert.deepEqual(oz.ihlaller, []);
    const itilen = (oz.itilen ?? []).filter((x) => x.opNo === Math.max(...(oz.itilen ?? []).map((y) => y.opNo)));
    assert.equal(itilen.length, b30.length, JSON.stringify(oz.itilen));
    for (const x of itilen) assert.ok(Date.parse(x.yeni) > Date.parse(x.onizleme) && x.k === k.kB30 && (x.parca === null) === !bol, JSON.stringify(x));
    const t = await taslakYaz(surum);
    const bitis20 = new Date(yeri(t, k.b20).bitis).getTime();
    const y30 = yeri(t, k.b30);
    for (const p of y30.parcalar?.length ? y30.parcalar : [y30]) assert.ok(new Date(p.baslangic).getTime() >= bitis20 - DK, `B OP30 B OP20 bitince başlar: ${String(p.baslangic)}`);
    assert.ok((await calismaOku()).surum !== null);
  });
}
describe('plan (gerçek PostgreSQL): kişi tezgâhındaki tek parça ardıl öncülün arkasına itilir (3793 2a)', () => { kisiItmeSenaryosu('SKT', false); });
describe('plan (gerçek PostgreSQL): kişi tezgâhındaki bölünmüş ardılın parçaları öncülün arkasına itilir (3793 2a)', () => { kisiItmeSenaryosu('SKB', true); });

describe('plan (gerçek PostgreSQL): kilitli adım sahada süren işle üst üste; ileti çakışan işi söyler (3793 6)', () => {
  const { calismaOku, planiKaydet, yenidenPlanla, kurKisi, canliyaAl, onizleYaniti, baslat } = ortam();
  test('B OP10 Kokpit\'te sahada süren A OP10\'un saatine kilitli: ileti A\'yı, makineyi, canlıdaki aralığı ve "sahada çalışıyor" nedenini yazar', async () => {
    const k = await kurKisi('SCI');
    await canliyaAl(k.s1);
    await baslat(k.a10, k.istT, k.t1);
    const { plan } = await yenidenPlanla();
    const a = plan.ops[k.kA]!, b10 = plan.ops[k.kB10]!;
    assert.ok(a.C > a.S + 2, 'A uzun sürüyor');
    const S = a.S + 1;
    const { calisma } = await calismaOku();
    const surum = await planiKaydet({ ...plan, ops: { ...plan.ops, [k.kB10]: { ...b10, m: a.m, S, C: S + (b10.C - b10.S) } } },
      { locks: { ...(calisma['locks'] as Record<string, unknown>), [k.kB10]: { m: a.m, S } } });
    const r = await onizleYaniti(surum);
    assert.equal(r.statusCode, 409, r.body);
    const ileti = r.json<{ hata?: string; ileti?: string; mesaj?: string }>();
    const metin = JSON.stringify(ileti);
    for (const parca of ['OP 10 kilitli saatinde', 'RT-SCI-T1', 'ile üst üste', 'OP 10 sahada çalışıyor', 'arasında yerinde kalıyor', 'kilidi kaldırın']) assert.ok(metin.includes(parca), `${parca}: ${metin}`);    // 3805: aynı çakışma ayrıntıda yapılı gelir; alanlar iletideki metinle birebir aynıdır (istemci çareyi buradan kurar).
    const govde = r.json<{ mesaj: string; ayrinti?: { kilitCakismasi?: unknown } }>();
    const x = kilitCakismasiAyrintisi.parse(govde.ayrinti?.kilitCakismasi);
    assert.deepEqual([x.opNo, x.engelOpNo, x.neden], [10, 10, 'sahada çalışıyor']);
    assert.ok(x.kaynak.includes('RT-SCI-T1') && x.emirNo !== x.engelEmirNo, JSON.stringify(x));
    assert.ok(govde.mesaj.startsWith(`${x.emirNo} OP ${String(x.opNo)} kilitli saatinde ${x.kaynak} üzerinde ${x.engelEmirNo} OP ${String(x.engelOpNo)} ile üst üste. `), govde.mesaj);
    assert.ok(govde.mesaj.includes(`OP ${String(x.engelOpNo)} ${x.neden}, canlıda ${x.baslangic} - ${x.bitis} arasında yerinde kalıyor.`), govde.mesaj);
  });
});
