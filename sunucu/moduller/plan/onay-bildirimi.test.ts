import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import { onayKarari } from '../../test-ortak.ts';

// 4445 D2: plan taslağının onay bildirimi. Bekliyor canlıya alabilenlere görevdir (gönderen hariç), karar, onaydan çekme ve kardeşin
// canlıya alınmasıyla herkeste kapanır; sonuç gönderene gider. Geri gönderme nedeni bildirime ve e-postaya girmez. Veriler uydurmadır.
const BEKLIYOR = 'plan.taslak-onay-bekliyor';
const NEDEN = 'ORN gizli neden 4445';

describe('plan (gerçek PostgreSQL): taslak onay bildirimi (4445)', () => {
  const { c, vt, ortamAl, istek, tamam, isEmirleriAc, yeniAdim } = planTestOrtami();
  const kim = async (kullaniciAdi: string): Promise<number> =>
    (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM kisi WHERE kullanici_adi = $1', [kullaniciAdi])))!.id;
  const ac = async (cerez: string, ad: string) =>
    (await tamam<SenaryolarCevabi>(cerez, 'POST', '/plan/senaryolar', { ad })).senaryolar.find((x) => x.ad === ad && x.durum === 'acik')!;
  const gecis = async (cerez: string, id: number, komut: string, govde: Record<string, unknown> = {}) => {
    const x = (await tamam<SenaryolarCevabi>(c.mudur, 'GET', '/plan/senaryolar')).senaryolar.find((s) => s.id === id)!;
    return (await tamam<SenaryolarCevabi>(cerez, 'POST', `/plan/senaryolar/${id}/${komut}`, { surum: x.surum, ...govde })).senaryolar;
  };
  type Satir = { kisiId: number; tur: string; baslik: string; metin: string | null; yapildi: boolean; tekil: string | null };
  const bildirimler = (tur: string, id: number) => vt().tx((db) => db.sorgu<Satir>(
    `SELECT kisi_id AS "kisiId", tur, baslik, metin, yapildi IS NOT NULL AS yapildi, tekil_anahtar AS tekil FROM bildirim_kaydi
      WHERE NOT kendi_gonderdi AND tur = $1 AND (tekil_anahtar = $1 || ':' || $2 OR tekil_anahtar LIKE $1 || ':' || $2 || ':%') ORDER BY kisi_id, id`, [tur, String(id)]));
  const kuyruk = (tur: string) => ortamAl().sahip.sorgu<{ kisiId: number; kayitNo: string | null; baslik: string }>(
    'SELECT kisi_id AS "kisiId", kayit_no AS "kayitNo", baslik FROM bildirim_eposta_kuyrugu WHERE tur = $1 ORDER BY id', [tur]);
  const olay = (acik: boolean) => ortamAl().sahip.sorgu(
    `INSERT INTO bildirim_olay_acik (tur, acik) SELECT unnest($1::text[]), $2 ON CONFLICT (tur) DO UPDATE SET acik = EXCLUDED.acik`,
    [[BEKLIYOR, 'plan.taslak-onaylandi', 'plan.taslak-geri-gonderildi'], acik]);
  let k: Record<'planlama' | 'planlama2' | 'mudur' | 'kalite' | 'yonetici' | 'cam', number>;

  before(async () => {
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: '127.0.0.1:2525', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok',
    });
    await ortamAl().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', to_jsonb('kurum-ici'::text), (SELECT min(id) FROM kisi)) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger");
    k = { planlama: await kim('planlama'), planlama2: await kim('planlama2'), mudur: await kim('mudur'), kalite: await kim('kalite'), yonetici: await kim('yonetici'), cam: await kim('cam') };
    await isEmirleriAc([yeniAdim()]);
    await olay(true);
  });

  test('T6, T8, T7: gönderilen taslak canlıya alabilenlere görev ve e-posta; geri gönderme nedeni girmez; yeniden gönderilip canlıya alınınca tek sonuç', async () => {
    const t = await ac(c.planlama, 'ORN Taslak 1');
    await gecis(c.planlama, t.id, 'onaya-gonder');
    const bekleyen = await bildirimler(BEKLIYOR, t.id);
    const alanlar = new Set(bekleyen.map((b) => b.kisiId));
    for (const x of [k.planlama2, k.mudur, k.kalite, k.yonetici]) assert.ok(alanlar.has(x), `alıcı yok: ${String(x)}`);
    assert.equal(alanlar.has(k.planlama), false, 'gönderen kendi taslağı için görev almaz');
    assert.equal(alanlar.has(k.cam), false, 'canlıya alamayan almaz');
    assert.ok(bekleyen.every((b) => b.baslik === 'Onay bekleyen plan taslağı' && !b.yapildi));
    const e = await kuyruk(BEKLIYOR);
    assert.ok(e.length >= 4 && e.every((x) => x.kayitNo === null && !x.baslik.includes('ORN')), 'e-posta kuyruğu: taslak adı kayıt no olmaz');

    // T11: canlıya alamayan geri gönderemez; bildirim değişmez.
    const red = await istek(c.cam, 'POST', `/plan/senaryolar/${t.id}/geri-gonder`, { surum: 0, neden: NEDEN });
    assert.equal(red.statusCode, 403);
    assert.equal((await bildirimler('plan.taslak-geri-gonderildi', t.id)).length, 0);

    await gecis(c.mudur, t.id, 'geri-gonder', { neden: NEDEN });
    assert.ok((await bildirimler(BEKLIYOR, t.id)).every((b) => b.yapildi), 'karar verilince bekliyor herkeste kapanır');
    assert.deepEqual(await onayKarari(ortamAl().sahip, BEKLIYOR, t.id), ['reddedildi', k.mudur, null]);
    const geri = await bildirimler('plan.taslak-geri-gonderildi', t.id);
    assert.deepEqual(geri.map((b) => b.kisiId), [k.planlama]);
    assert.ok(geri.every((b) => !(b.metin ?? '').includes(NEDEN) && !b.baslik.includes(NEDEN)));
    assert.ok((await kuyruk('plan.taslak-geri-gonderildi')).every((x) => !(x.kayitNo ?? '').includes('gizli') && !x.baslik.includes(NEDEN)));

    await gecis(c.planlama, t.id, 'onaya-gonder');
    const acikGorev = (await bildirimler(BEKLIYOR, t.id)).filter((b) => !b.yapildi);
    assert.ok(acikGorev.length >= 4, 'ikinci gönderimde görev yeniden açılır');
    await gecis(c.mudur, t.id, 'canliya-al', { cakismalariKabul: true });
    assert.ok((await bildirimler(BEKLIYOR, t.id)).every((b) => b.yapildi));
    assert.deepEqual(await onayKarari(ortamAl().sahip, BEKLIYOR, t.id), ['onaylandi', k.mudur, null]);
    const onay = await bildirimler('plan.taslak-onaylandi', t.id);
    assert.deepEqual(onay.map((b) => b.kisiId), [k.planlama], 'tek onaylandı, yalnız gönderene; canlıya alan almaz');
  });

  test('T9, T15: onaydan çekme ve kardeşin canlıya alınması görevi kapatır, sonuç yazmaz', async () => {
    const a = await ac(c.planlama, 'ORN Taslak A');
    await gecis(c.planlama, a.id, 'onaya-gonder');
    await gecis(c.planlama, a.id, 'onaydan-cek');
    assert.ok((await bildirimler(BEKLIYOR, a.id)).every((b) => b.yapildi));
    assert.deepEqual(await onayKarari(ortamAl().sahip, BEKLIYOR, a.id), ['geri-cekildi', k.planlama, null]);
    assert.equal((await bildirimler('plan.taslak-onaylandi', a.id)).length + (await bildirimler('plan.taslak-geri-gonderildi', a.id)).length, 0);

    await gecis(c.planlama, a.id, 'onaya-gonder');
    const b = await ac(c.planlama2, 'ORN Taslak B');
    await gecis(c.planlama2, b.id, 'onaya-gonder');
    await gecis(c.mudur, b.id, 'canliya-al', { cakismalariKabul: true });
    const satir = await vt().tx((db) => db.tek<{ durum: string }>('SELECT durum FROM plan_senaryosu WHERE id = $1', [a.id]));
    assert.equal(satir?.durum, 'vazgecildi');
    assert.ok((await bildirimler(BEKLIYOR, a.id)).every((x) => x.yapildi), 'kardeş kapanınca görevi de kapanır');
    assert.deepEqual(await onayKarari(ortamAl().sahip, BEKLIYOR, a.id), ['geri-cekildi', k.mudur, null]);
    assert.equal((await bildirimler('plan.taslak-onaylandi', a.id)).length, 0);
  });

  test('T8: aynı taslak iki kez geri gönderilirse okunmamış ilk sonuç ikinciyi yutmaz; gönderene iki ayrı satır', async () => {
    const t = await ac(c.planlama, 'ORN Taslak T');
    await gecis(c.planlama, t.id, 'onaya-gonder');
    await gecis(c.mudur, t.id, 'geri-gonder', { neden: NEDEN });
    await gecis(c.planlama, t.id, 'onaya-gonder');
    await gecis(c.mudur, t.id, 'geri-gonder', { neden: NEDEN });
    const geri = await bildirimler('plan.taslak-geri-gonderildi', t.id);
    assert.deepEqual(geri.map((b) => b.kisiId), [k.planlama, k.planlama]);
    assert.equal(new Set(geri.map((b) => b.tekil)).size, 2, 'her gönderim turu kendi anahtarıyla');
  });

  test('T10: dört göz kapalıyken kendi taslağını gönderip canlıya alan kendine sonuç almaz', async () => {
    const t = await ac(c.mudur, 'ORN Taslak M');
    await gecis(c.mudur, t.id, 'onaya-gonder');
    await gecis(c.mudur, t.id, 'canliya-al', { cakismalariKabul: true });
    assert.equal((await bildirimler('plan.taslak-onaylandi', t.id)).length, 0);
    assert.ok((await bildirimler(BEKLIYOR, t.id)).every((x) => x.yapildi));
  });

  test('T12, T13: olay kapalıyken görev Gelenler\'e yazılır, sonuç yalnız gönderene düşer (5046), e-posta yok; posta sunucusu yoksa e-posta kuyruğu yok', async () => {
    await olay(false);
    await ortamAl().sahip.sorgu('DELETE FROM bildirim_eposta_kuyrugu');
    const t = await ac(c.planlama, 'ORN Taslak K');
    await gecis(c.planlama, t.id, 'onaya-gonder');
    assert.ok((await bildirimler(BEKLIYOR, t.id)).length >= 4);
    await gecis(c.mudur, t.id, 'geri-gonder', { neden: NEDEN });
    assert.deepEqual((await bildirimler('plan.taslak-geri-gonderildi', t.id)).map((b) => b.kisiId), [k.planlama]);
    assert.deepEqual([(await kuyruk(BEKLIYOR)).length, (await kuyruk('plan.taslak-geri-gonderildi')).length], [0, 0]);

    await olay(true);
    delete process.env['TMIV2_POSTA_SUNUCUSU'];
    try {
      await gecis(c.planlama, t.id, 'onaya-gonder');
      assert.ok((await bildirimler(BEKLIYOR, t.id)).some((x) => !x.yapildi));
      assert.equal((await kuyruk(BEKLIYOR)).length, 0);
    } finally {
      process.env['TMIV2_POSTA_SUNUCUSU'] = '127.0.0.1:2525';
    }
  });
});
