import assert from 'node:assert/strict';
import { after, before, describe, mock, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { durumKur, verileriHazirla } from '#paylasilan/finans-motor/donustur.ts';
import { finansMotoru, type FinansMotoru } from '#paylasilan/finans-motor/motor.ts';
import { belgeEkleGovdesi, cekEkleGovdesi, duzenliOdemeGovdesi, duzenliOdendiGovdesi, odemeEkleGovdesi } from '#paylasilan/sozlesme/finans.ts';
import { kisiNoKullaniciAdindan } from '../kisiler/disari.ts';
import { ornekFirmaNo } from '../musteri-tedarikci/disari.ts';
import { gunEkle } from './kurallar.ts';
import * as servis from './servis.ts';

// 4936, 4937: örnek veriye elle toplanan bir ay eklenir; bütçe ve nakit planı sunucunun verdiği veriden kurulur. Tutarlar uydurmadır.
// Sunucunun saati sabitlenir; "bugün" motora da verilir, geç ödeme testinde motor ileri bir güne alınır.
describe('bütçe satışı ve nakit planı, sunucu verisinden (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };
  const BUGUN = '2026-12-15', once = (n: number): string => gunEkle(BUGUN, -n);
  const tx = <T>(f: (db: Db, k: Kullanici) => Promise<T>): Promise<T> => vt().tx(async (db) => {
    const id = await kisiNoKullaniciAdindan(db, 'ornek.muhasebe');
    if (id === null) throw new Error('kişi yok');
    return f(db, { id, ad: 'ornek.muhasebe', islemler: [] });
  });
  const motorKur = (bugun = BUGUN): Promise<FinansMotoru> => tx(async (db) => {
    const m = finansMotoru(bugun);
    durumKur(verileriHazirla(await servis.skorGirdisi(db, bugun), bugun), m);
    return m;
  });
  const kimlik = async (sql: string): Promise<number> => (await vt().tek<{ id: number }>(sql))!.id;
  const buAyinSatisi = (m: FinansMotoru): number => m.monthly(1)[0]!.satis;

  before(async () => {
    // Saat, veritabanından sonra sabitlenir: şema adı kurulduğu günü taşır, eski tarihlisini yandaki koşu artık sanıp siler.
    ortam = await testVeritabaniKur('finansbutce');
    mock.timers.enable({ apis: ['Date'], now: new Date(`${BUGUN}T09:00:00Z`) });
    const tanimlar = (await modulOrnekVerileriniKesfet()).filter((t) => ['kisiler', 'musteri-tedarikci', 'finans'].includes(t.modul));
    await ornekVeriYukle(ortam.vt, tanimlar, { ortam: 'test', bildir: () => undefined, parolaUret: () => 'ornek-parola-123' });
  });
  after(async () => { mock.timers.reset(); await ortam?.kaldir(); });

  test('avans, açılış ve alış iadesi satış değildir; satış iadesi satıştan, alış iadesi mal alımından düşer; gecikmiş çek bu haftadadır', async () => {
    const onceki = await motorKur(), satis0 = buAyinSatisi(onceki), alim0 = onceki.monthly(1)[0]!.kalem['Mal / hammadde alımı'] ?? 0;
    const cikis0 = onceki.forecast().weeks[0]!.outflow;
    const banka = await kimlik("SELECT id FROM finans_hesap WHERE ad = 'ORNEK Banka TL'");
    await tx(async (db, k) => {
      const mus = (await ornekFirmaNo(db, 'musteriA'))!, ted = (await ornekFirmaNo(db, 'tedarikciA'))!;
      const belge = (g: object) => servis.belgeEkle(db, k, belgeEkleGovdesi.parse({ belgeTarihi: BUGUN, vade: gunEkle(BUGUN, 30), kdvOrani: 20, ...g }));
      const s = await belge({ yon: 'gelir', kategori: 'urun_satisi', firmaId: mus, tutar: 50000 });
      const a = await belge({ yon: 'gider', kategori: 'mal_alimi', firmaId: ted, tutar: 30000 });
      await belge({ yon: 'gider', tur: 'iade', kategori: 'satis_iadesi', iadeBelgeId: s.id, firmaId: mus, tutar: 5000 });
      await belge({ yon: 'gelir', tur: 'iade', kategori: 'alis_iadesi', iadeBelgeId: a.id, firmaId: ted, tutar: 4000 });
      await belge({ yon: 'gelir', tur: 'acilis', kategori: 'urun_satisi', firmaId: mus, tutar: 20000, kdvOrani: 0 });
      await servis.odemeEkle(db, k, odemeEkleGovdesi.parse({ yon: 'gelir', firmaId: mus, tarih: BUGUN, yontem: 'banka', hesapId: banka, tutar: 60000, dagitimlar: [] }));
      await servis.cekEkle(db, k, cekEkleGovdesi.parse({ yon: 'verilen', tur: 'cek', firmaId: ted, banka: 'Ornek Bank', seriNo: 'ORN-C-0009', duzenlemeTarihi: once(40), vade: once(10), tutar: 200000, dagitimlar: [] }));
    });
    const m = await motorKur(), ay = m.monthly(1)[0]!;
    assert.equal(ay.satis - satis0, 45000);
    assert.equal(ay.kalem['Mal / hammadde alımı']! - alim0, 26000);
    const ilk = m.forecast().weeks[0]!;
    assert.deepEqual(ilk.items.filter((x) => x.label.startsWith('Verilen çek')).map((x) => [x.date, x.amt, x.vade]), [[BUGUN, -200000, once(10)]]);
    assert.ok(ilk.outflow - cikis0 >= 200000);
  });

  test('geç ödenen dönem kendi gününe yazılır; sonraki dönem planda kalır ve o da ödenebilir, üçüncüsü reddedilir', async () => {
    const hesapId = await kimlik("SELECT id FROM finans_hesap WHERE ad = 'ORNEK Banka TL'");
    // Ödeme günü dündür: bugün gecikmiştir. Tanım eskidir (kayıt zamanı testte geriye alınır).
    const dun = once(1), gun = Number(dun.slice(8));
    const d = await tx(async (db, k) => await servis.duzenliEkle(db, k, duzenliOdemeGovdesi.parse({ ad: 'ORNEK Prim', kategori: 'sgk_stopaj', hesapId, tutar: 1000, ayinGunu: gun })) as { id: number });
    const r = (m: FinansMotoru) => m.durum.recurring.find((x) => x._duzenliId === d.id)!;
    let m = await motorKur();
    assert.equal(m.duzenliGecikmesi(r(m)), null, 'bugün tanımlanan ödemenin dünü gecikmiş değildir');
    await vt().sorgu("UPDATE finans_duzenli_odeme SET olusturma = $2 WHERE id = $1", [d.id, `${once(80)}T09:00:00Z`]);
    m = await motorKur();
    assert.equal(m.duzenliGecikmesi(r(m)), dun);

    const ode = (tarih: string, donemGunu?: string) => tx((db, k) => servis.duzenliOdendi(db, k, d.id, duzenliOdendiGovdesi.parse({ tarih, ...(donemGunu === undefined ? {} : { donemGunu }), hesapId, yontem: 'banka' }), () => {}));
    await assert.rejects(ode(once(17), dun), /en çok 15 gün önce/);
    const b = await ode(BUGUN, dun);
    assert.deepEqual([b.belgeTarihi, b.vade, b.durum], [dun, dun, 'kapandi']);
    const para = await vt().tek<{ tarih: string }>("SELECT to_char(o.tarih, 'YYYY-MM-DD') AS tarih FROM finans_odeme o JOIN finans_odeme_dagilimi g ON g.odeme_id = o.id WHERE g.belge_id = $1", [b.id]);
    assert.equal(para?.tarih, BUGUN);
    m = await motorKur();
    assert.equal(m.duzenliGecikmesi(r(m)), null);
    const planda = m.forecast().weeks.flatMap((w) => w.items).filter((x) => x.label === 'ORNEK Prim').map((x) => x.date);
    assert.deepEqual(planda.slice(0, 2), [sonraki(dun, 1), sonraki(dun, 2)]);

    await assert.rejects(ode(BUGUN, dun), /o ay için zaten ödendi/);
    await ode(BUGUN, onceki(dun));
    const belgeler = await vt().sorgu<{ t: string }>("SELECT to_char(belge_tarihi, 'YYYY-MM-DD') AS t FROM finans_belge WHERE duzenli_odeme_id = $1 ORDER BY 1", [d.id]);
    assert.deepEqual(belgeler.map((x) => x.t), [onceki(dun), dun]);
  });

  test('sonraki ayın 1\'indeki ödeme bu ay ödenir: o aya yazılır, para bugün çıkar, plandan bir kez düşer', async () => {
    const hesapId = await kimlik("SELECT id FROM finans_hesap WHERE ad = 'ORNEK Banka TL'"), BU_AY = '2026-12-01', GELECEK = '2027-01-01', ERKEN = '2026-12-30';
    const d = await tx(async (db, k) => await servis.duzenliEkle(db, k, duzenliOdemeGovdesi.parse({ ad: 'ORNEK Aidat', kategori: 'sgk_stopaj', hesapId, tutar: 1000, ayinGunu: 1 })) as { id: number });
    await vt().sorgu("UPDATE finans_duzenli_odeme SET olusturma = '2026-11-20T09:00:00Z' WHERE id = $1", [d.id]);
    const ode = (tarih: string, donemGunu?: string) => tx((db, k) => servis.duzenliOdendi(db, k, d.id, duzenliOdendiGovdesi.parse({ tarih, ...(donemGunu === undefined ? {} : { donemGunu }), hesapId, yontem: 'banka' }), () => {}));
    await ode(BUGUN, BU_AY);
    mock.timers.setTime(Date.parse(`${ERKEN}T09:00:00Z`));
    const once0 = (await motorKur(ERKEN)).cashToday();
    await assert.rejects(ode(ERKEN), /o ay için zaten ödendi/);
    const b = await ode(ERKEN, GELECEK);
    assert.deepEqual([b.belgeTarihi, b.durum], [GELECEK, 'kapandi']);
    assert.equal((await motorKur(ERKEN)).cashToday(), once0 - 1000);
    for (const gun of [ERKEN, '2027-01-04']) {
      const m = await motorKur(gun);
      assert.equal(m.duzenliGecikmesi(m.durum.recurring.find((x) => x._duzenliId === d.id)!), null);
      assert.equal(m.forecast().weeks.flatMap((w) => w.items).filter((x) => x.label === 'ORNEK Aidat')[0]?.date, '2027-02-01');
    }
    mock.timers.setTime(Date.parse(`${BUGUN}T09:00:00Z`));
  });

  // Aynı günün k ay sonrası (ay kısaysa son günü).
  const sonraki = (t: string, k: number): string => {
    const y = Number(t.slice(0, 4)), a = Number(t.slice(5, 7)) - 1 + k, sonGun = new Date(Date.UTC(y, a + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, a, Math.min(Number(t.slice(8)), sonGun))).toISOString().slice(0, 10);
  };
  const onceki = (t: string): string => sonraki(t, -1);
});
