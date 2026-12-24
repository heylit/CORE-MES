import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaGonderCevabi, DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { kablola } from '../../kablolama.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import { planCozumKaynagi } from './planlama-servis.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';
import { okumaBellegiyle, planlanacakIsler } from './servis.ts';
import { planSurumu } from './sorgular.ts';

// 4864: taslak yazan planlamacılar birbirini beklemez; canlıya alma süren taslak yazmalarını bekler. Yarışlar zamana bırakılmaz: kilidi test tutar,
// istekler beklemeye geçince bırakır. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): taslak yazma ile canlıya almanın kilidi (4864)', () => {
  before(() => { kablola(); });
  const { c, vt, tamam, istek, yeniAdim, isEmirleriAc, planOku, durum } = planTestOrtami();

  // Bu işlemin kilidini (doğrudan ya da sırayla) bekleyen istek sayısı.
  const bekleyen = async (db: Db): Promise<number> => {
    await db.sorgu('SELECT pg_stat_clear_snapshot()');
    return (await db.tek<{ n: number }>(`WITH RECURSIVE b(pid) AS (SELECT pg_backend_pid() UNION SELECT a.pid FROM pg_stat_activity a JOIN b ON b.pid = ANY(pg_blocking_pids(a.pid)))
      SELECT count(*)::int - 1 AS n FROM b`))!.n;
  };
  const beklemeyeGecsin = async (db: Db, n: number, bitti: () => boolean): Promise<void> => {
    const son = Date.now() + 20_000;
    while (await bekleyen(db) < n) {
      assert.equal(bitti(), false, 'istek kilidi beklemeden bitti');
      assert.ok(Date.now() < son, `${String(n)} istek plan kilidinde beklemeye geçmedi`);
      await new Promise((t) => { setTimeout(t, 20); });
    }
  };
  const kuyrukYaz = async (isEmriId: number) => {
    const canli = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
    const y = canli.yerlesmemis.find((x) => x.isEmriId === isEmriId);
    assert.ok(y?.emirNo, 'iş plansız listede');
    return { surum: canli.surum, yaz: () => istek(c.planlama, 'POST', '/plan/kuyruklari-yaz', {
      kuyruklar: [{ kaynak: { tur: 'makine', id: durum().makineA }, baslangic: ileriAn(2, 9).toISOString(), isler: [{ emirNo: y.emirNo, opNo: y.opNo, dondurulmus: false }] }],
      planSurumu: canli.surum,
    }) };
  };

  test('başka bir taslak yazması sürerken kuyruk yazma beklemez; canlıya alma onun bitmesini bekler', async () => {
    const [i1] = await isEmirleriAc([yeniAdim()]);
    const { yaz } = await kuyrukYaz(i1!);
    const taslak = await vt().tx(async (db) => {
      await planSurumu(db, 'ortak');
      const r = await Promise.race([yaz(), new Promise<null>((t) => { setTimeout(t, 20_000, null).unref(); })]);
      assert.ok(r !== null, 'kuyruk yazma öteki taslak yazmasını bekledi');
      assert.equal(r.statusCode, 200, r.body);
      return r.json<{ taslak: number }>().taslak;
    });
    const p = await planOku(taslak);
    assert.ok(p.yerlesimler.some((y) => y.isEmriId === i1), 'iş taslakta yerleşti');
    const g = await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${String(taslak)}/onaya-gonder`, { surum: p.taslak!.surum });
    let bitti = false;
    let alma: ReturnType<typeof istek> | undefined;
    await vt().tx(async (db) => {
      await planSurumu(db, 'ortak');
      alma = istek(c.planlama, 'POST', `/plan/senaryolar/${String(taslak)}/canliya-al`, { surum: g.senaryolar.find((x) => x.id === taslak)!.surum, cakismalariKabul: false });
      void alma.then(() => { bitti = true; });
      await beklemeyeGecsin(db, 1, () => bitti);
    });
    const r = await alma!;
    assert.equal(r.statusCode, 200, r.body);
  });

  test('canlıya alma beklerken gelen taslak yazma onun önüne geçmez: canlıya alma geçer, eski sürümle yazan 409 alır', async () => {
    const [i1] = await isEmirleriAc([yeniAdim()]);
    const [i2] = await isEmirleriAc([yeniAdim()]);
    const ilk = await (await kuyrukYaz(i1!)).yaz();
    assert.equal(ilk.statusCode, 200, ilk.body);
    const taslak = ilk.json<{ taslak: number }>().taslak;
    const g = await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${String(taslak)}/onaya-gonder`, { surum: (await planOku(taslak)).taslak!.surum });
    const { yaz } = await kuyrukYaz(i2!);
    const sira: string[] = [];
    let alma: ReturnType<typeof istek> | undefined, yazma: ReturnType<typeof istek> | undefined;
    await vt().tx(async (db) => {
      await planSurumu(db, 'ortak');
      alma = istek(c.planlama, 'POST', `/plan/senaryolar/${String(taslak)}/canliya-al`, { surum: g.senaryolar.find((x) => x.id === taslak)!.surum, cakismalariKabul: false });
      void alma.then(() => { sira.push('canliya-al'); });
      await beklemeyeGecsin(db, 1, () => sira.length > 0);
      yazma = yaz();
      void yazma.then(() => { sira.push('taslak'); });
      await beklemeyeGecsin(db, 2, () => sira.length > 0);
    });
    const [a, y] = [await alma!, await yazma!];
    assert.deepEqual([a.statusCode, y.statusCode], [200, 409], `${a.body.slice(0, 300)}\n${y.body.slice(0, 300)}`);
  });

  test('okunan canlı sürümle aynı anda verilen iki tek komutlu yayın kilitlenmez: biri geçer, öteki eski sürüm yanıtı alır', async () => {
    await isEmirleriAc([yeniAdim(), yeniAdim()], 10);
    type Calisma = Record<string, unknown> & { dataVer: number };
    const oku = () => tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi');
    const kaydet = async (deger: Calisma, beklenenSurum: number | null) =>
      (await tamam<{ kayit: { surum: number } }>(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger, beklenenSurum })).kayit.surum;
    const ilk = await oku();
    const surum = await kaydet(ilk.calisma as unknown as Calisma, ilk.surum);
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum, istek: { tur: 'plan-kur' } });
    let plan: unknown;
    for (let i = 0; plan === undefined && i < 600; i += 1) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      if (d.durum === 'bitti') plan = (d.cevap.sonuc as unknown as { plan: unknown }).plan;
      else await new Promise((t) => { setTimeout(t, 100); });
    }
    const son = await oku();
    const calisma = son.calisma as unknown as Calisma;
    const dataVer = calisma.dataVer + 1;
    const calismaSurumu = await kaydet({ ...calisma, dataVer, plan: { ...(plan as object), dataVer, kaynak: 'sifir' } }, son.surum);
    const canliSurum = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).surum;

    const yayinla = () => istek(c.planlama, 'POST', '/plan/planlama-calismasi/canliya-al', { ad: 'Yarış', calismaSurumu, planSurumu: canliSurum, dortSaatGerekcesi: 'Deneme gerekçesi: yarış' });
    let bitti = false;
    let yayinlar: Promise<Awaited<ReturnType<typeof istek>>[]> | undefined;
    await vt().tx(async (db) => {
      await planSurumu(db, 'ortak');
      yayinlar = Promise.all([yayinla(), yayinla()]);
      void yayinlar.then(() => { bitti = true; });
      await beklemeyeGecsin(db, 2, () => bitti);
      // Taslağı yazıp sonra bekleseydi ortak kilidi elinde tutar, iki yayın birbirini beklerdi (kilitlenme; işlem baştan koşar).
      // Kopyadan kurulan test veritabanlarında tablo kimlikleri aynıdır; yalnız bu veritabanının kilitleri sayılır.
      const yazan = await db.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_locks WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database()) AND relation = 'plan_senaryosu'::regclass AND mode = 'RowExclusiveLock'");
      assert.equal(yazan!.n, 0, 'yayın, taslağı yazmadan önce canlıya alma kilidini bekler');
      // Onaya gönderen de çalışma kaydını önce kilitler; yayın sırayı ters alsaydı ikisi birbirini beklerdi.
      const bos = await db.sorgu('SELECT 1 FROM plan_planlama_kaydi WHERE anahtar = $1 FOR UPDATE SKIP LOCKED', [PLANLAMA_ANAHTARI]);
      assert.equal(bos.length, 0, 'yayın, canlıya alma kilidini beklerken çalışma kaydını tutar');
    });
    const r = await yayinlar!;
    assert.deepEqual(r.map((x) => x.statusCode).sort(), [200, 409], r.map((x) => x.body.slice(0, 300)).join('\n'));
    assert.equal(r.find((x) => x.statusCode === 200)!.json<CalismaGonderCevabi>().senaryolar.canliSurum, canliSurum + 1);
  });

  test('sunucu motorunun girdisi yazma işleminde de okuma isteğindeki kadar sorguyla okunur; okuma bitince bellek kapanır', async () => {
    await isEmirleriAc([yeniAdim()]);
    const sayan = (db: Db, sayac: { n: number }): Db => ({
      sorgu: (sql, p) => { sayac.n += 1; return db.sorgu(sql, p); },
      tek: (sql, p) => { sayac.n += 1; return db.tek(sql, p); },
    });
    const an = Date.now();
    const okuma = { n: 0 }, yazma = { n: 0 };
    const beklenen = await vt().okumaTx((db) => { const d = sayan(db, okuma); return okumaBellegiyle(d, () => planCozumKaynagi(d, an)); });
    await vt().tx(async (db) => {
      const d = sayan(db, yazma);
      assert.deepEqual(await planCozumKaynagi(d, an), beklenen, 'girdi aynı');
      assert.equal(yazma.n, okuma.n - 1, 'okuma isteğindeki tek fazla sorgu işlem türünü sorar');
      const ilk = await planlanacakIsler(d, { taslakDahil: true });
      assert.notEqual(await planlanacakIsler(d, { taslakDahil: true }), ilk, 'girdi okunduktan sonra her çağrı yeniden okur');
    });
  });
});
