import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Teslim } from '#paylasilan/sozlesme/stok.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { baskasininTeslimi } from './kurallar.ts';
import { gelenTeslimSayisi, malKabulYap, okutCoz, teslimAl, teslimGonder, teslimIptal, teslimKutusu, teslimReddet } from './servis.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 5350: istasyona giden teslim yalnız alacak kişinin "Teslim al" işidir. Satır cevaptan düşmez, `baskasinin` ile işaretlenir; sayaç işaretliyi
// saymaz. Alabilecek kimse yoksa kapsamdaki herkese çıkar. Veriler uydurmadır.
describe('baskasininTeslimi (saf)', () => {
  const kume = (...x: number[]) => new Set(x);
  for (const [ad, t, kendi, alicili, beklenen] of [
    ['kendi istasyonum', { hedefIstasyonId: 1, adima: false }, kume(1), kume(1), false],
    ['başka istasyon, alıcısı var', { hedefIstasyonId: 2, adima: false }, kume(1), kume(2), true],
    ['başka istasyon, alıcısı yok', { hedefIstasyonId: 2, adima: false }, kume(1), kume(), false],
    ['adıma yazılmış', { hedefIstasyonId: 2, adima: true }, kume(1), kume(2), false],
    ['istasyon olmayan hedef', { hedefIstasyonId: null, adima: false }, kume(1), kume(2), false],
    ['hiçbir yere atanmamış kişi', { hedefIstasyonId: 2, adima: false }, kume(), kume(2), true],
  ] as const) test(ad, () => { assert.equal(baskasininTeslimi(t, kendi, alicili), beklenen); });
});

describe('Teslim al kime çıkar (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yonetici: Kullanici;
  let malzeme = 0;
  let sira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).'); return ortam; };
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);
  const ekle = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;

  interface Yer { id: number; merkez: number }
  const merkez = (): Promise<number> => { sira += 1; return ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`TAK-IM${String(sira)}`, 'Deneme Merkezi']); };
  const istasyon = async (im: number): Promise<Yer> => {
    sira += 1;
    return { id: await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`TAK-I${String(sira)}`, `Deneme istasyon ${String(sira)}`, im]), merkez: im };
  };
  // kapsam verilmezse kişinin iş merkezi kısıtı yoktur (sınırsız).
  const kisi = async (g: { rol?: string; kapsam?: number[] } = {}): Promise<number> => {
    sira += 1;
    const id = await tx((db) => yoneticiOlustur(db, { ad: `Deneme kişi ${String(sira)}`, kullaniciAdi: `tak-${String(sira)}`, parola: 'dogru-parola-1' }));
    if (g.rol !== 'yonetici') await o().sahip.sorgu('INSERT INTO kisi_rolu (kisi_id, rol_id) SELECT $1, id FROM rol WHERE kod = $2', [id, g.rol ?? 'tak_operator']);
    if (g.rol !== 'yonetici') await o().sahip.sorgu("DELETE FROM kisi_rolu WHERE kisi_id = $1 AND rol_id = (SELECT id FROM rol WHERE kod = 'yonetici')", [id]);
    for (const im of g.kapsam ?? []) await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [id, im]);
    return id;
  };
  // gun: bugünden uzaklık; bitmiş ya da henüz başlamamış atama tarihle kurulur, saate bakılmaz.
  // Atama yüzdesi boş satırla biter.
  const ata = (yer: Yer, kisiId: number, gun = -10, yuzde: number | null = 10) => o().sahip.sorgu(
    'INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date + $3::int, $4)', [yer.id, kisiId, gun, yuzde]);
  const makineyeAta = async (yer: Yer, kisiId: number): Promise<void> => {
    sira += 1;
    const m = await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`TAK-M${String(sira)}`, yer.id]);
    await o().sahip.sorgu('INSERT INTO makine_kisi (makine_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date - 10, 10)', [m, kisiId]);
  };
  const kullanici = async (id: number): Promise<Kullanici> => (await tx((db) => kullaniciYukle(db, id)))!;
  const kabul = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const stokla = async (yer: Yer): Promise<void> => {
    const g = await tx(async (db) => teslimGonder(db, yonetici, { malzemeId: malzeme, miktar: '100', statuId: null, kaynak: { konumId: await kabul() }, hedef: { istasyonId: yer.id }, not: null, kaynakKimligi: randomUUID(), kartOnayi: true }));
    await tx((db) => teslimAl(db, yonetici, g.teslim.id, { surum: g.teslim.surum, alinan: '100' }));
  };
  const gonder = async (kim: number, kaynak: Yer | null, hedef: Yer): Promise<Teslim> => {
    const k = await kullanici(kim);
    return (await tx(async (db) => teslimGonder(db, k, {
      malzemeId: malzeme, miktar: '1', statuId: null, kaynak: kaynak === null ? { konumId: await kabul() } : { istasyonId: kaynak.id }, hedef: { istasyonId: hedef.id }, not: null, kaynakKimligi: randomUUID(), kartOnayi: true,
    }))).teslim;
  };
  // Teslimin aynı durum ve zamanda n kopyası (liste sınırı için).
  const cogalt = (t: Teslim, n: number) => o().sahip.sorgu(
    `INSERT INTO stok_teslim OVERRIDING SYSTEM VALUE
     SELECT (jsonb_populate_record(t, jsonb_build_object('id', nextval(pg_get_serial_sequence('stok_teslim', 'id')), 'no', t.no || '-' || n, 'kaynak_kimligi', gen_random_uuid()))).*
       FROM stok_teslim t, generate_series(1, $2::int) n WHERE t.id = $1`, [t.id, n]);
  // Kişinin "Teslim al" işleri (işaretsiz) ve başkasının işleri (işaretli); sayaç her okumada işaretsiz sayısına eşittir.
  const bak = async (kim: number): Promise<{ benim: number[]; baskasinin: number[]; gonderdigim: number[] }> => {
    const k = await kullanici(kim);
    const kutu = await tx((db) => teslimKutusu(db, k));
    const benim = kutu.gelenler.filter((t) => t.baskasinin !== true).map((t) => t.id);
    assert.equal(await tx((db) => gelenTeslimSayisi(db, k)), benim.length, 'sayaç işaretsiz gelen sayısıdır');
    return { benim, baskasinin: kutu.gelenler.filter((t) => t.baskasinin === true).map((t) => t.id), gonderdigim: kutu.gonderdiklerim.filter((t) => t.durum === 'yolda').map((t) => t.id) };
  };
  const gorur = async (kim: number, t: Teslim): Promise<'benim' | 'baskasinin' | 'yok'> => {
    const b = await bak(kim);
    return b.benim.includes(t.id) ? 'benim' : b.baskasinin.includes(t.id) ? 'baskasinin' : 'yok';
  };
  // Aynı iş merkezinde torna, freze, taşlama; her birine atanmış birer operatör. Torna frezeye gönderir.
  const sahne = async (g: { sinirsiz?: true; frezeci?: false } = {}) => {
    const im = await merkez();
    const [torna, freze, taslama] = [await istasyon(im), await istasyon(im), await istasyon(im)];
    const yeni = () => kisi(g.sinirsiz ? {} : { kapsam: [im] });
    const [tornaci, frezeci, taslamaci] = [await yeni(), await yeni(), await yeni()];
    await ata(torna, tornaci); await ata(taslama, taslamaci);
    if (g.frezeci !== false) await ata(freze, frezeci);
    await stokla(torna);
    return { im, torna, freze, taslama, tornaci, frezeci, taslamaci };
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_teslim_kime');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    const id = await tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    yonetici = await kullanici(id);
    for (const [kod, islemler] of [['tak_operator', ['stok.istek']], ['tak_depo', ['stok.istek', 'stok.transfer']], ['tak_istemez', ['stok.toplama']]] as const) {
      const rol = await ekle('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
      for (const i of islemler) await ortam.sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    }
    await malKabulAlaniCiz(ortam.vt);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TAK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('tak-dnm-1', 'hammadde', 'TAK-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'tak-dnm-1', com: { ad: 'Deneme malzeme', birim: 'kg' } }), id]))!.no;
    await tx((db) => malKabulYap(db, yonetici, { tur: 'diger', irsaliyeNo: null, satirlar: [{ malzemeId: malzeme, miktar: '100000' }] }, () => undefined));
  });
  after(async () => { await ortam?.kaldir(); });

  for (const sinirsiz of [false, true]) {
    test(`K1, K3, K10: alan operatörde çıkar; gönderende ve aynı merkezdeki üçüncü kişide çıkmaz (${sinirsiz ? 'iş merkezi kısıtı girilmemiş' : 'kısıtlı'} operatör)`, async () => {
      const s = await sahne(sinirsiz ? { sinirsiz: true } : {});
      const t = await gonder(s.tornaci, s.torna, s.freze);
      assert.deepEqual([await gorur(s.frezeci, t), await gorur(s.tornaci, t), await gorur(s.taslamaci, t)], ['benim', 'baskasinin', 'baskasinin']);
      assert.deepEqual([(await bak(s.tornaci)).gonderdigim, (await bak(s.frezeci)).gonderdigim], [[t.id], []]);
    });
  }

  test('K2, E8: gönderen hedefe de atanmışsa ona da çıkar; hedefin tek alabileceği gönderense yalnız ona çıkar', async () => {
    const s = await sahne();
    await ata(s.freze, s.tornaci);
    const t = await gonder(s.tornaci, s.torna, s.freze);
    assert.deepEqual([await gorur(s.tornaci, t), await gorur(s.frezeci, t)], ['benim', 'benim']);
    const tek = await sahne({ frezeci: false });
    await ata(tek.freze, tek.tornaci);
    const t2 = await gonder(tek.tornaci, tek.torna, tek.freze);
    assert.deepEqual([await gorur(tek.tornaci, t2), (await bak(tek.tornaci)).gonderdigim, await gorur(tek.taslamaci, t2)], ['benim', [t2.id], 'baskasinin']);
  });

  // K4: alabilecek atanmış kimse yoksa teslim sahipsiz kalmaz, bugünkü gibi kapsamdaki herkese (gönderen dahil) çıkar.
  const bosluklar: Record<string, (s: Awaited<ReturnType<typeof sahne>>) => Promise<unknown>> = {
    'atanan yok': () => Promise.resolve(),
    'atanan pasif': async (s) => { await ata(s.freze, s.frezeci); await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [s.frezeci]); },
    'atananın stok.istek işlemi yok': async (s) => ata(s.freze, await kisi({ rol: 'tak_istemez', kapsam: [s.im] })),
    'atananın kapsamı hedefi tutmuyor': async (s) => ata(s.freze, await kisi({ kapsam: [await merkez()] })),
    'ataması bugün bitti': async (s) => { await ata(s.freze, s.frezeci); await ata(s.freze, s.frezeci, 0, null); },
    'ataması yarın başlıyor': (s) => ata(s.freze, s.frezeci, 1),
    'tek atanan bugün izinli': async (s) => {
      await ata(s.freze, s.frezeci);
      await izinVer(s.frezeci);
    },
  };
  const izinVer = async (kisiId: number): Promise<void> => {
    sira += 1;
    const no = (await o().sahip.tek<{ no: number }>('INSERT INTO ik_personel (kimlik, kisi_id, ad, soyad, is_merkezi_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ($1, $2, $1, $1, $4, $3, $3) RETURNING no', [`emp_tak${String(sira)}`, kisiId, yonetici.id, await merkez()]))!.no;
    await o().sahip.sorgu(`INSERT INTO ik_izin (kimlik, personel_no, tur, baslangic, bitis, gun, durum, olusturan_kisi_id, guncelleyen_kisi_id)
      VALUES ($1, $2, 'Yıllık izin', current_date - 1, current_date + 1, 3, 'Onaylandı', $3, $3)`, [`leave_tak${String(sira)}`, no, yonetici.id]);
  };
  for (const [ad, hazirla] of Object.entries(bosluklar)) {
    test(`K4: ${ad}: teslim kapsamdaki herkese çıkar`, async () => {
      const s = await sahne({ frezeci: false });
      await hazirla(s);
      const t = await gonder(s.tornaci, s.torna, s.freze);
      assert.deepEqual([await gorur(s.tornaci, t), await gorur(s.taslamaci, t)], ['benim', 'benim']);
      await ata(s.freze, await kisi({ kapsam: [s.im] }));
      assert.deepEqual([await gorur(s.tornaci, t), await gorur(s.taslamaci, t)], ['baskasinin', 'baskasinin'], 'alabilecek biri atanınca (K17) onun işi olur');
    });
  }

  test('K5, E2: hedefte yalnız makineye atanmış kişi varsa teslim onundur, başkasına çıkmaz', async () => {
    const s = await sahne({ frezeci: false });
    await makineyeAta(s.freze, s.frezeci);
    const t = await gonder(s.tornaci, s.torna, s.freze);
    assert.deepEqual([await gorur(s.frezeci, t), await gorur(s.tornaci, t)], ['benim', 'baskasinin']);
  });

  test('K6: hedefte açık işi olan, atanmamış kişide çıkar; başka istasyonda daha yeni açık işi olsa da', async () => {
    const s = await sahne();
    const t = await gonder(s.tornaci, s.torna, s.freze);
    const katil = async (yer: Yer, once: number) => o().sahip.sorgu(
      "INSERT INTO uretim_emirleri_katilim (emir_id, kisi_id, istasyon_id, giris) VALUES ($1, $2, $3, now() - $4 * interval '1 minute')",
      [await ekle("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-TAK', 'Deneme', 5, $1, $2) RETURNING id", [yer.id, yonetici.id]), s.taslamaci, yer.id, once]);
    await katil(s.freze, 10);
    assert.equal(await gorur(s.taslamaci, t), 'benim');
    await katil(s.taslama, 5);
    assert.equal(await gorur(s.taslamaci, t), 'benim');
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_katilim WHERE kisi_id = $1', [s.taslamaci]);
    assert.equal(await gorur(s.taslamaci, t), 'baskasinin');
  });

  test('K6: işe katılmadan hedefte yalnız makine kullanımı açık olan kişide de çıkar', async () => {
    const s = await sahne();
    const t = await gonder(s.tornaci, s.torna, s.freze);
    sira += 1;
    const makine = await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`TAK-M${String(sira)}`, s.freze.id]);
    const emir = await ekle("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-TAK', 'Deneme', 5, $1, $2) RETURNING id", [s.freze.id, yonetici.id]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, istasyon_id, makine_id, kisi_id, baslama) VALUES ($1, $2, $3, $4, now() - interval '5 minutes')", [emir, s.freze.id, makine, s.taslamaci]);
    assert.equal(await gorur(s.taslamaci, t), 'benim');
  });

  test('K4: atananın kısıtı hedefi tutmasa da geçerli yetkinliği tutuyorsa teslim onundur; yetkinliği bitince kapsamdakilere çıkar', async () => {
    const s = await sahne({ frezeci: false });
    const atanan = await kisi({ kapsam: [await merkez()] });
    await ata(s.freze, atanan);
    const t = await gonder(s.tornaci, s.torna, s.freze);
    assert.equal(await gorur(s.taslamaci, t), 'benim');
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [atanan, s.freze.id]);
    assert.deepEqual([await gorur(atanan, t), await gorur(s.taslamaci, t)], ['benim', 'baskasinin']);
    await o().sahip.sorgu('UPDATE istasyonlar_yetkinlik SET gecerlilik_bitis = current_date - 1 WHERE kisi_id = $1', [atanan]);
    assert.equal(await gorur(s.taslamaci, t), 'benim');
  });

  test('K4: atanan yönetici başka iş merkeziyle kısıtlı yazılmış olsa da alabilir; teslim onundur', async () => {
    const s = await sahne({ frezeci: false });
    await ata(s.freze, await kisi({ rol: 'yonetici', kapsam: [await merkez()] }));
    const t = await gonder(s.tornaci, s.torna, s.freze);
    assert.equal(await gorur(s.taslamaci, t), 'baskasinin');
  });

  test('K7, E3: adıma yazılmış teslim bende de atananda da çıkar; atanan yoksa kapsamdakiler görür', async () => {
    const adina = (t: Teslim, kim: number) => o().sahip.sorgu('UPDATE stok_teslim SET alici_kisi_id = $2 WHERE id = $1', [t.id, kim]);
    const s = await sahne();
    const t = await gonder(s.tornaci, s.torna, s.freze);
    await adina(t, s.taslamaci);
    assert.deepEqual([await gorur(s.taslamaci, t), await gorur(s.frezeci, t), await gorur(s.tornaci, t)], ['benim', 'benim', 'baskasinin']);
    const bos = await sahne({ frezeci: false });
    const t2 = await gonder(bos.tornaci, bos.torna, bos.freze);
    await adina(t2, bos.taslamaci);
    assert.deepEqual([await gorur(bos.taslamaci, t2), await gorur(bos.tornaci, t2)], ['benim', 'benim']);
  });

  test('K8, K9: stok.transfer taşıyan ve hiçbir yere atanmamış sınırsız kişi bugünkü gibi hepsini kendi işi görür', async () => {
    const s = await sahne();
    const depocu = await kisi({ rol: 'tak_depo' });
    await ata(s.taslama, depocu);
    const serbest = await kisi();
    const [t, kendi] = [await gonder(s.tornaci, s.torna, s.freze), await gonder(depocu, null, s.freze)];
    for (const kim of [depocu, serbest, yonetici.id]) {
      const b = await bak(kim);
      // Deponun istasyona gönderdiği kendi gelenlerinde durmaz (4748 D2).
      assert.deepEqual([b.benim.includes(t.id), b.benim.includes(kendi.id), b.baskasinin], [true, kim !== depocu, []]);
    }
  });

  test('K14, K16: iki teslimden yalnız benimki; alınınca, reddedilince ve geri çekilince gönderenin bekleyeni kalkar; ikinci geri çekme reddedilir', async () => {
    const s = await sahne();
    const [f1, f2, f3, tas] = [await gonder(s.tornaci, s.torna, s.freze), await gonder(s.tornaci, s.torna, s.freze), await gonder(s.tornaci, s.torna, s.freze), await gonder(s.tornaci, s.torna, s.taslama)];
    assert.deepEqual([(await bak(s.taslamaci)).benim, (await bak(s.frezeci)).benim], [[tas.id], [f1.id, f2.id, f3.id]]);
    const [frezeci, tornaci] = [await kullanici(s.frezeci), await kullanici(s.tornaci)];
    await tx((db) => teslimAl(db, frezeci, f1.id, { surum: f1.surum, alinan: '1' }));
    await assert.rejects(tx((db) => teslimIptal(db, tornaci, f1.id, { surum: f1.surum })), 'alınmış teslim geri çekilmez');
    await tx((db) => teslimReddet(db, frezeci, f2.id, { surum: f2.surum, neden: 'Yanlış malzeme' }));
    await tx((db) => teslimIptal(db, tornaci, f3.id, { surum: f3.surum }));
    await assert.rejects(tx((db) => teslimIptal(db, tornaci, f3.id, { surum: f3.surum })));
    assert.deepEqual([(await bak(s.tornaci)).gonderdigim, (await bak(s.frezeci)).benim], [[tas.id], []]);
    const stok = await o().sahip.tek<{ m: string }>('SELECT sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.istasyon_id = $1', [s.freze.id]);
    assert.equal(Number(stok!.m), 1, 'stok bir kez geçer');
  });

  test('K11, E10: listede görmeyen kişi etiketi okutunca yine alır; okutma cevabı işaretten etkilenmez', async () => {
    const s = await sahne();
    const t = await gonder(s.tornaci, s.torna, s.freze);
    assert.equal(await gorur(s.taslamaci, t), 'baskasinin');
    const k = await kullanici(s.taslamaci);
    const okunan = await tx((db) => okutCoz(db, k, t.no));
    assert.deepEqual(okunan.tur === 'teslim' ? [okunan.eylem, okunan.teslim.id] : okunan, ['teslim-al', t.id]);
    assert.equal((await tx((db) => teslimAl(db, k, t.id, { surum: t.surum, alinan: '1' }))).teslim.durum, 'teslim');
  });

  test('E1: atama, kapsam, yetki ve kişinin işine göre her sahnede alabilecek biri varken teslim en az bir alabilene çıkar', async () => {
    for (const kapsam of ['kapsamda', 'sinirsiz', 'disinda'] as const) {
      for (const atama of ['istasyon', 'makine', 'yok'] as const) {
        for (const rol of ['tak_operator', 'tak_istemez'] as const) {
          const s = await sahne({ frezeci: false });
          const kim = await kisi({ rol, ...(kapsam === 'sinirsiz' ? {} : { kapsam: [kapsam === 'kapsamda' ? s.im : await merkez()] }) });
          if (atama === 'istasyon') await ata(s.freze, kim); else if (atama === 'makine') await makineyeAta(s.freze, kim);
          const t = await gonder(s.tornaci, s.torna, s.freze);
          const alabilen = rol === 'tak_operator' && kapsam !== 'disinda';
          const goren = [...(alabilen && await gorur(kim, t) === 'benim' ? [kim] : []), ...(await gorur(s.taslamaci, t) === 'benim' ? [s.taslamaci] : [])];
          assert.deepEqual(goren, !alabilen ? [s.taslamaci] : atama === 'yok' ? [kim, s.taslamaci] : [kim], `${kapsam} ${atama} ${rol}`);
        }
      }
    }
  });

  test('K18: teslim, istasyon, hedefe atanan kişi ve okuyanın makine ataması artınca kutu ve sayacın sorgu sayısı değişmez', async () => {
    const say = async (kim: number, f: (db: Db, k: Kullanici) => Promise<unknown>): Promise<number> => {
      const k = await kullanici(kim);
      return tx(async (db) => {
        let n = 0;
        const sayan: Db = { sorgu: (sql, p) => { n += 1; return db.sorgu(sql, p); }, tek: (sql, p) => { n += 1; return db.tek(sql, p); } };
        await f(sayan, k);
        return n;
      });
    };
    const s = await sahne();
    const okuyan = s.taslamaci;
    await makineyeAta(s.taslama, okuyan);
    await gonder(s.tornaci, s.torna, s.freze);
    const olc = async () => [await say(okuyan, teslimKutusu), await say(okuyan, gelenTeslimSayisi)];
    const once = await olc();
    for (let i = 0; i < 4; i += 1) {
      const yer = await istasyon(s.im);
      // İlk aday alamaz; kapsamı ayrı ayrı okunsaydı sorgu her istasyonda artardı.
      for (const kapsam of [await merkez(), s.im]) { const kim = await kisi({ kapsam: [kapsam] }); await ata(yer, kim); await ata(s.freze, kim); }
      await makineyeAta(s.taslama, okuyan);
      await gonder(s.tornaci, s.torna, yer);
    }
    assert.equal((await bak(okuyan)).baskasinin.length, 5);
    assert.deepEqual(await olc(), once);
  });

  test('E6: başka istasyonlara 100 eski teslim varken yeni gelenim ve adıma yazılan listede kalır', async () => {
    const s = await sahne();
    const [eski, benim, adima] = [await gonder(s.tornaci, s.torna, s.freze), await gonder(s.tornaci, s.torna, s.taslama), await gonder(s.tornaci, s.torna, s.freze)];
    await cogalt(eski, 100);
    await o().sahip.sorgu('UPDATE stok_teslim SET alici_kisi_id = $2 WHERE id = $1', [adima.id, s.taslamaci]);
    const b = await bak(s.taslamaci);
    assert.deepEqual([b.benim, b.baskasinin.length], [[benim.id, adima.id], 98]);
    await o().sahip.sorgu("DELETE FROM stok_teslim WHERE no LIKE $1 || '-%'", [eski.no]);
  });

  test('E4: gönderenin yoldaki teslimi, sonradan gönderip alınan 51 teslim yüzünden listeden düşmez; sıra yeniden eskiyedir', async () => {
    const s = await sahne();
    const ilk = await gonder(s.tornaci, s.torna, s.freze);
    const biten = await gonder(s.tornaci, s.torna, s.freze);
    const frezeci = await kullanici(s.frezeci);
    await tx((db) => teslimAl(db, frezeci, biten.id, { surum: biten.surum, alinan: '1' }));
    await cogalt(biten, 50);
    const k = await kullanici(s.tornaci);
    const l = (await tx((db) => teslimKutusu(db, k))).gonderdiklerim;
    assert.deepEqual([l.length, l.filter((t) => t.durum === 'yolda').map((t) => t.id)], [50, [ilk.id]]);
    assert.deepEqual(l.map((t) => t.gonderim), l.map((t) => t.gonderim).sort().reverse());
  });
});
