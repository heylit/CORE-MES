import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, MalzemeSecenekleriCevabi, Talebim, Talep, TalepGovdesi } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { ILETILER } from './kurallar.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { onayKarari } from '../../test-ortak.ts';
import { KALITE_KATEGORISI_HERKESE, PLANLAMA_ONAYI_ISTENMEZ } from './test-ortak.ts';

// 4420 E1 (4416 a): tek adımlı talep onayı. Vekalet aralığı gerçek güne bağlı olmasın diye geniş yazılır (2020-2099).
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satin-alma talep onayı 4420 E1 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c: Record<string, string> = {};
  const kisi: Record<string, number> = {};
  let KATALOG = '';
  let MALZEME = 0;

  const vt = () => ortam!.vt;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez },
    });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  const hata = (r: Cevap, kod: number, ileti?: string) => {
    assert.equal(r.statusCode, kod, r.body);
    if (ileti !== undefined) assert.match(r.body, new RegExp(ileti.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    c[kullaniciAdi] = await giris(kullaniciAdi);
  }
  const ayar = async (deger: boolean) => tamam(await istek(c.yonetici!, 'POST', '/ayarlar/satin-alma.talep-onayi/degistir', { deger }));
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, talepOnaylari: _t, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const ac = async (acan: string, talepEden: string | null = null): Promise<Talep> => {
    const g = {
      id: randomUUID(), baslik: 'ORN talep onayı', birim: null, kategori: 'Kalite', talepEdenKisiId: talepEden === null ? null : kisi[talepEden], oncelik: 'normal',
      ihtiyacTarihi: null, notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
      kalemler: [{ id: randomUUID(), katalogId: KATALOG, ad: 'ORN-MIL-20', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
      teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [],
    } as unknown as TalepGovdesi;
    return tamam<Talep>(await istek(c[acan]!, 'POST', '/satin-alma-talepleri/ac', g));
  };
  const karar = (kim: string, t: Talep, sonuc: 'onay' | 'ret', notlar = '') =>
    istek(c[kim]!, 'POST', `/satin-alma-talepleri/${t.id}/talep-onayi`, { sonuc, notlar, surum: t.surum });
  // Onaysız talebin içeriği yalnız bu uçla değişir (5124); dönen talep yeni sürümüyledir.
  const duzelt = async (t: Talep): Promise<Talep> => {
    tamam(await istek(c.talep!, 'POST', `/satin-alma-talepleri/${t.id}/talebimi-duzenle`, {
      ihtiyacTarihi: null, aciklama: 'ORN düzeltildi', kalemler: t.kalemler.map((x) => ({ id: x.id, malzemeNo: MALZEME, miktar: '2', aciklama: '' })), surum: t.surum,
    }));
    return { ...t, surum: (await vt().tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [t.id]))!.surum };
  };
  const gonder = (kim: string, t: Talep) => istek(c[kim]!, 'POST', `/satin-alma-talepleri/${t.id}/onaya-gonder`, { surum: t.surum });
  const kayitlar = (talepId: string) =>
    vt().sorgu<{ tur: string; kisi_id: number; vekalet_id: number | null }>('SELECT tur, kisi_id, vekalet_id FROM satin_alma_talep_onayi WHERE talep_id = $1 ORDER BY id', [talepId]);

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_talep_onayi');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(PLANLAMA_ONAYI_ISTENMEZ);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4577: dört göz varsayılanı kapalı; dosyanın çoğu kuralın açık hâlini sınar, kapalı hâl kendi testinde açıkça kapatılır.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.dort-goz', 'true', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    await rolluKisi('satinalma', 'satin_alma');
    await rolluKisi('mudur', 'mudur');
    await rolluKisi('mudur2', 'mudur');
    await rolluKisi('mudur3', 'mudur');
    await rolluKisi('talep', 'kalite');
    await rolluKisi('vekil', 'planlama_proje');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-to-1/kaydet', {
      kayit: { id: 'sa-to-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-STO-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|sa-to-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    const malzeme = MALZEME = tamam<MalzemeSecenekleriCevabi>(await istek(c.satinalma!, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-STO-00001')).malzemeler.find((m) => m.kod === 'HM-STO-00001')!.no;
    KATALOG = tamam<{ id: string }>(await istek(c.satinalma!, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: malzeme, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
    await vt().sorgu(
      `INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id)
       VALUES ($1, $2, 'satin-alma.onayla', '2020-01-01', '2099-12-31', $1)`, [kisi.mudur, kisi.vekil]);
  });
  after(async () => { await ortam?.kaldir(); });

  // Bu sınama ilk sırada kalır: sonraki sınamalar ayarı kaydeder.
  test('4542 a: ayar hiç kaydedilmemişken talep onaya düşer (varsayılan açık); kaydedilmiş değer korunur', async () => {
    assert.equal((await vt().sorgu("SELECT 1 FROM ayar WHERE anahtar = 'satin-alma.talep-onayi'")).length, 0);
    const t = await ac('talep');
    assert.equal(t.durum, 'talep_onayda');
    assert.deepEqual(t.talepOnaylari?.map((o) => o.tur), ['gonder']);
    await ayar(false);
    assert.equal((await ac('talep')).durum, 'taslak');
  });

  test('ayar kapalı: talep bugünkü gibi satın almaya düşer, onay kaydı yok', async () => {
    await ayar(false);
    const t = await ac('talep');
    assert.equal(t.durum, 'taslak');
    assert.equal(t.talepOnaylari, undefined);
    assert.equal((await kayitlar(t.id)).length, 0);
  });

  test('ayar açık: talep onaya düşer; teklif, teklif isteği ve içerik değişikliği onaydan önce durur', async () => {
    await ayar(true);
    const t = await ac('talep');
    assert.equal(t.durum, 'talep_onayda');
    assert.deepEqual(t.talepOnaylari?.map((o) => [o.tur, o.kisiId]), [['gonder', kisi.talep]]);
    hata(await kaydet(c.satinalma!, { ...govde(t), durum: 'teklif_isteniyor' }), 422, ILETILER.gecisYok);
    const istekli = { ...govde(t), teklifIstekleri: [{ firmaId: 1, gonderim: '2026-12-01', sonTarih: null }] };
    hata(await kaydet(c.satinalma!, istekli), 422, ILETILER.talepOnayinda);
    hata(await kaydet(c.talep!, { ...govde(t), baslik: 'ORN değişti' }), 422, ILETILER.talepOnayiDuzenleme);
    // Açılışta teklif isteği taşıyan gövde onaysız satın alma adımıdır.
    const g = { ...govde(t), id: randomUUID(), teklifIstekleri: istekli.teklifIstekleri, durum: 'teklif_isteniyor' };
    hata(await istek(c.satinalma!, 'POST', '/satin-alma-talepleri/ac', g), 422, ILETILER.talepOnayinda);
  });

  test('onay: açan ve talep eden (ayrı kişiler) onaylayamaz, onay yetkisi olmayan 403; üçüncü kişi onaylar, talep satın almaya geçer', async () => {
    await ayar(true);
    const t = await ac('mudur', 'mudur2');
    hata(await karar('mudur', t, 'onay'), 403, ILETILER.talepOnayiDortGoz);
    hata(await karar('mudur2', t, 'onay'), 403, ILETILER.talepOnayiDortGoz);
    hata(await karar('talep', t, 'onay'), 403);
    const o = tamam<Talep>(await karar('mudur3', t, 'onay'));
    assert.equal(o.durum, 'taslak');
    assert.deepEqual(o.talepOnaylari?.map((x) => x.tur), ['gonder', 'onay']);
    assert.ok(o.hareketler.some((h) => h.metin === 'Talep onaylandı'));
    hata(await karar('mudur3', o, 'onay'), 422, ILETILER.talepOnayiSirasi);
    hata(await karar('mudur3', o, 'ret', 'yine'), 422, ILETILER.talepOnayiSirasi);
    assert.equal((await kayitlar(t.id)).length, 2);
  });

  test('ret: not zorunlu, durum değişmez; sahibi düzeltip yeniden gönderir, başkası gönderemez; ret sonrası onay reddi', async () => {
    await ayar(true);
    const t = await ac('talep');
    hata(await karar('mudur', t, 'ret', '  '), 400, ILETILER.retNotu);
    const r = tamam<Talep>(await karar('mudur', t, 'ret', 'Miktar fazla'));
    assert.equal(r.durum, 'talep_onayda');
    assert.deepEqual(r.talepOnaylari?.map((x) => [x.tur, x.notlar]), [['gonder', ''], ['ret', 'Miktar fazla']]);
    hata(await karar('mudur', r, 'onay'), 422, ILETILER.talepOnayiSirasi);
    const d = await duzelt(r);
    hata(await gonder('mudur', d), 403, ILETILER.onayaGonderSahip);
    const g = tamam<Talep>(await gonder('talep', d));
    assert.deepEqual(g.talepOnaylari?.map((x) => x.tur), ['gonder', 'ret', 'gonder']);
    hata(await gonder('talep', g), 422, ILETILER.onayaGonderRetsiz);
    hata(await kaydet(c.talep!, { ...govde(g), baslik: 'ORN tekrar' }), 422, ILETILER.talepOnayiDuzenleme);
    assert.equal(tamam<Talep>(await karar('mudur', g, 'onay')).durum, 'taslak');
  });

  test('4665 (T4, T5, T9, T10): onay bekleyen talep süre dolunca İşleme alınmadı ve N; ret sahibinde, yeniden gönderim sayımı sıfırlar; kaydı yoksa durum zamanı; hatırlatma onaycılara', async () => {
    await ayar(true);
    const sahip = ortam!.sahip;
    // Onay defteri yalnız eklemelidir (tetikleyici); geçmiş günü kurmak için sınama içinde kapatılır.
    const geriAl = async (talepId: string, gun: number) => {
      await sahip.sorgu('ALTER TABLE satin_alma_talep_onayi DISABLE TRIGGER satin_alma_talep_onayi_yalniz_ekleme');
      try { await sahip.sorgu(`UPDATE satin_alma_talep_onayi SET zaman = zaman - make_interval(days => $2) WHERE talep_id = $1`, [talepId, gun]); }
      finally { await sahip.sorgu('ALTER TABLE satin_alma_talep_onayi ENABLE TRIGGER satin_alma_talep_onayi_yalniz_ekleme'); }
    };
    const inceleme = async (id: string) => tamam<{ talepler: Talebim[] }>(await istek(c.mudur!, 'GET', '/satin-alma-taleplerim?kapsam=hepsi&sinir=500')).talepler.find((x) => x.id === id)?.inceleme ?? null;
    const t = await ac('talep');
    assert.equal(await inceleme(t.id), null, 'bugün gönderildi: Talep onayı bekliyor');
    await geriAl(t.id, 20);
    const gun = (await sahip.tek<{ g: string }>("SELECT to_char(zaman AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS g FROM satin_alma_talep_onayi WHERE talep_id = $1 ORDER BY id DESC LIMIT 1", [t.id]))!.g;
    const i = await inceleme(t.id);
    assert.deepEqual([i?.durum, i?.baslangic, i?.sure], ['isleme_alinmadi', gun, 2]);
    assert.ok((i?.bekleyenGun ?? 0) >= 10, JSON.stringify(i));
    await sahip.sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ('satin-alma.hatirlatma-taslak-bekliyor', true) ON CONFLICT (tur) DO UPDATE SET acik = true");
    // Hatırlatma: onaycılara (talep sahibine değil) tek olay; ikinci tur yeni olay açmaz.
    await vt().tx((db) => servis.hatirlatmalariYenile(db));
    await vt().tx((db) => servis.hatirlatmalariYenile(db));
    const alan = await sahip.sorgu<{ k: string; baslik: string; yol: string }>(
      `SELECT k.kullanici_adi AS k, b.baslik, b.yol FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id WHERE b.tur = 'satin-alma.hatirlatma-taslak-bekliyor' AND b.tekil_anahtar LIKE $1 ORDER BY 1`, [`satin-alma.hatirlatma-taslak-bekliyor:${t.id}:%`]);
    assert.ok(alan.some((x) => x.k === 'mudur') && !alan.some((x) => x.k === 'talep' || x.k === 'satinalma'), JSON.stringify(alan));
    // Etkin vekaleti olan, kendi onay yetkisi olmayan kişi de alır (madde 6; Test 3).
    assert.equal((await sahip.sorgu("SELECT 1 FROM kisi k JOIN kisi_rolu kr ON kr.kisi_id = k.id JOIN rol_islemi ri ON ri.rol_id = kr.rol_id WHERE k.kullanici_adi = 'vekil' AND ri.islem = 'satin-alma.onayla'")).length, 0);
    assert.ok(alan.some((x) => x.k === 'vekil'), JSON.stringify(alan));
    assert.equal(new Set(alan.map((x) => x.k)).size, alan.length, 'kişi başına tek olay');
    assert.match(alan[0]!.baslik, /iş günüdür 2. onay bekliyor$/);
    assert.equal(alan[0]!.yol, `/satin-alma/talepler?talep=${t.id}&donus=onaylar`);
    // Okunsa da yinelenmez (2432).
    await sahip.sorgu("UPDATE bildirim_kaydi SET okundu = now() WHERE tur = 'satin-alma.hatirlatma-taslak-bekliyor'");
    await vt().tx((db) => servis.hatirlatmalariYenile(db));
    const hatirlatmaKaydi = () => sahip.sorgu<{ acik: boolean }>(
      "SELECT kapandi IS NULL AS acik FROM satin_alma_hatirlatma WHERE talep_id = $1 AND tur = 'satin-alma.hatirlatma-taslak-bekliyor'", [t.id]);
    assert.deepEqual(await hatirlatmaKaydi(), [{ acik: true }]);
    const bildirimler = () => sahip.sorgu<{ yapildi: boolean }>(
      'SELECT yapildi IS NOT NULL AS yapildi FROM bildirim_kaydi WHERE tekil_anahtar LIKE $1', [`satin-alma.hatirlatma-taslak-bekliyor:${t.id}:%`]);
    assert.equal((await bildirimler()).length, alan.length);
    // Ret: sahibinde, onay bekliyor sayılmaz; hatırlatma kaydı ve bildirimi kapanır; yeniden gönderim sayımı bugünden başlatır.
    const r = tamam<Talep>(await karar('mudur', t, 'ret', 'ORN eksik'));
    assert.equal(await inceleme(t.id), null);
    await vt().tx((db) => servis.hatirlatmalariYenile(db));
    assert.deepEqual(await hatirlatmaKaydi(), [{ acik: false }]);
    assert.ok((await bildirimler()).every((b) => b.yapildi));
    const d = await duzelt(r);
    tamam<Talep>(await gonder('talep', d));
    assert.equal(await inceleme(t.id), null, 'yeniden gönderildi, süre yeniden başladı');
    // Onay kaydı olmayan (onay özelliğinden önce) onaydaki talep durum zamanından sayılır.
    const eski = await ac('talep');
    await sahip.sorgu('ALTER TABLE satin_alma_talep_onayi DISABLE TRIGGER satin_alma_talep_onayi_yalniz_ekleme');
    try { await sahip.sorgu('DELETE FROM satin_alma_talep_onayi WHERE talep_id = $1', [eski.id]); }
    finally { await sahip.sorgu('ALTER TABLE satin_alma_talep_onayi ENABLE TRIGGER satin_alma_talep_onayi_yalniz_ekleme'); }
    await sahip.sorgu("UPDATE satin_alma_talep SET durum_zamani = durum_zamani - interval '20 days' WHERE id = $1", [eski.id]);
    assert.equal((await inceleme(eski.id))?.durum, 'isleme_alinmadi');
  });

  test('4918: onaycı başkasının talebini Talepler cevabındaki sürümle onaylar ve reddeder; vekil de; yapacağı işlem olmayana sürüm gelmez', async () => {
    await ayar(true);
    const satir = async (kim: string, id: string): Promise<Talebim> =>
      tamam<{ talepler: Talebim[] }>(await istek(c[kim]!, 'GET', '/satin-alma-taleplerim?sinir=500&kapsam=hepsi')).talepler.find((x) => x.id === id)!;
    const ekrandan = async (kim: string, id: string, sonuc: 'onay' | 'ret') => {
      const { surum } = await satir(kim, id);
      return istek(c[kim]!, 'POST', `/satin-alma-talepleri/${id}/talep-onayi`, { sonuc, notlar: sonuc === 'ret' ? 'ORN gerekçe' : '', surum });
    };
    for (const kim of ['mudur', 'yonetici', 'vekil']) {
      const onaylanan = await ac('talep');
      assert.equal((await satir(kim, onaylanan.id)).benim, false);
      assert.equal(tamam<Talep>(await ekrandan(kim, onaylanan.id, 'onay')).durum, 'taslak', kim);
      // 5124: onayı kendi rolüyle kaldırabilen kişiye sürüm gelir; vekil kaldıramaz.
      assert.equal((await satir(kim, onaylanan.id)).surum !== undefined, kim !== 'vekil', kim);
      const reddedilen = await ac('talep');
      assert.equal(tamam<Talep>(await ekrandan(kim, reddedilen.id, 'ret')).talepOnaylari?.at(-1)?.tur, 'ret', kim);
      // 5124: reddedilen talebi sahibi ve satın alma yazan (yönetici) düzeltir.
      assert.equal((await satir(kim, reddedilen.id)).surum !== undefined, kim === 'yonetici', kim);
    }
    const t = await ac('talep');
    assert.equal((await satir('satinalma', t.id)).surum, undefined);
    assert.equal((await satir('mudur', t.id)).surum, t.surum);
    assert.equal((await satir('mudur', t.id)).talepOnayiReddi, undefined);
  });

  test('sürüm: eski sürümle karar 409; ikinci karar yazılmaz', async () => {
    await ayar(true);
    const t = await ac('talep');
    tamam<Talep>(await karar('mudur', t, 'onay'));
    hata(await karar('mudur2', t, 'ret', 'geç'), 409);
    assert.deepEqual((await kayitlar(t.id)).map((x) => x.tur), ['gonder', 'onay']);
  });

  test('vekalet: vekil verenin adına onaylar (kayıtta vekalet, hareket ve çıktıda vekaleten); vekil ya da veren açan/talep edense red', async () => {
    await ayar(true);
    const t = await ac('talep');
    const o = tamam<Talep>(await karar('vekil', t, 'onay'));
    const son = (await kayitlar(t.id)).at(-1)!;
    assert.equal(son.kisi_id, kisi.vekil);
    assert.notEqual(son.vekalet_id, null);
    assert.equal(o.talepOnaylari?.at(-1)?.vekaletenAdi, 'Deneme mudur');
    assert.ok(o.hareketler.some((h) => h.metin === 'Talep onaylandı (vekaleten Deneme mudur adına)'));
    const kendi = await ac('vekil');
    hata(await karar('vekil', kendi, 'onay'), 403);
    const verenin = await ac('mudur');
    hata(await karar('vekil', verenin, 'onay'), 403);
    const talepEden = await ac('talep', 'mudur');
    hata(await karar('vekil', talepEden, 'onay'), 403);
    assert.equal((await kayitlar(talepEden.id)).length, 1);
  });

  const dortGoz = async (deger: boolean) => tamam(await istek(c.yonetici!, 'POST', '/ayarlar/satin-alma.dort-goz/degistir', { deger }));
  const isaretler = (talepId: string) =>
    vt().sorgu<{ tur: string; dort_gozsuz: boolean }>('SELECT tur, dort_gozsuz FROM satin_alma_talep_onayi WHERE talep_id = $1 ORDER BY id', [talepId]);

  test('4577: dört göz kapalıyken açan ve talep eden kendi talebini onaylar (dört gözsüz); başkasının onayı işaretsiz; açılınca bugünkü ret', async () => {
    await ayar(true);
    await dortGoz(false);
    try {
      const t = await ac('mudur', 'mudur2');
      const o = tamam<Talep>(await karar('mudur', t, 'onay'));
      assert.equal(o.durum, 'taslak');
      assert.deepEqual(o.talepOnaylari?.map((x) => [x.tur, x.dortGozsuz]), [['gonder', false], ['onay', true]]);
      const t2 = await ac('mudur', 'mudur2');
      tamam<Talep>(await karar('mudur2', t2, 'onay'));
      assert.deepEqual((await isaretler(t2.id)).map((x) => x.dort_gozsuz), [false, true]);
      const t3 = await ac('talep');
      tamam<Talep>(await karar('mudur3', t3, 'onay'));
      assert.deepEqual((await isaretler(t3.id)).map((x) => x.dort_gozsuz), [false, false]);
      // Ret ayardan bağımsız serbesttir ve işaretsizdir.
      const t4 = await ac('mudur');
      tamam<Talep>(await karar('mudur', t4, 'ret', 'ORN geri'));
      assert.deepEqual((await isaretler(t4.id)).map((x) => [x.tur, x.dort_gozsuz]), [['gonder', false], ['ret', false]]);
      await dortGoz(true);
      const t5 = await ac('mudur');
      hata(await karar('mudur', t5, 'onay'), 403, ILETILER.talepOnayiDortGoz);
      const o5 = tamam<Talep>(await karar('mudur3', t5, 'onay'));
      assert.equal(o5.talepOnaylari?.at(-1)?.dortGozsuz, false);
    } finally {
      await dortGoz(true);
    }
  });

  test('4577: Talepler listesi ipucu: kendiOnaylayamaz açan ve talep edende ayar açıkken true, kapalıyken false; başkasında hep false', async () => {
    await ayar(true);
    const t = await ac('mudur', 'mudur2');
    // Alan yalnız kişinin kendi satırında gelir; yoksa ipucu yok sayılır.
    const satir = async (kim: string) => ({ kendiOnaylayamaz:
      tamam<{ talepler: Talebim[] }>(await istek(c[kim]!, 'GET', '/satin-alma-taleplerim?sinir=500&kapsam=hepsi')).talepler.find((x) => x.id === t.id)!.kendiOnaylayamaz === true });
    try {
      await dortGoz(true);
      assert.deepEqual([(await satir('mudur')).kendiOnaylayamaz, (await satir('mudur2')).kendiOnaylayamaz, (await satir('mudur3')).kendiOnaylayamaz], [true, true, false]);
      await dortGoz(false);
      assert.deepEqual([(await satir('mudur')).kendiOnaylayamaz, (await satir('mudur2')).kendiOnaylayamaz, (await satir('mudur3')).kendiOnaylayamaz], [false, false, false]);
    } finally {
      await dortGoz(true);
    }
  });

  test('4577: vekaletli talep onayı da ayara bağlı: kapalıyken veren ya da vekil talep edenlerdense onaylar (dört gözsüz); açıkken ret', async () => {
    await ayar(true);
    await dortGoz(false);
    try {
      const verenin = await ac('mudur');
      const o = tamam<Talep>(await karar('vekil', verenin, 'onay'));
      assert.equal(o.talepOnaylari?.at(-1)?.vekaletenAdi, 'Deneme mudur');
      assert.equal(o.talepOnaylari?.at(-1)?.dortGozsuz, true);
      const kendi = await ac('vekil');
      assert.equal(tamam<Talep>(await karar('vekil', kendi, 'onay')).talepOnaylari?.at(-1)?.dortGozsuz, true);
      const baska = await ac('talep');
      assert.equal(tamam<Talep>(await karar('vekil', baska, 'onay')).talepOnaylari?.at(-1)?.dortGozsuz, false);
      await dortGoz(true);
      hata(await karar('vekil', await ac('mudur'), 'onay'), 403);
    } finally {
      await dortGoz(true);
    }
  });

  test('4577: göç: var olan kayıtlar dört gözsüz değil; işaret yalnız onay kaydında', async () => {
    const t = await (async () => { await ayar(true); return ac('talep'); })();
    assert.deepEqual((await isaretler(t.id)).map((x) => x.dort_gozsuz), [false]);
    await assert.rejects(vt().sorgu("INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id, dort_gozsuz) VALUES ($1, 'gonder', $2, true)", [t.id, kisi.talep]),
      /satin_alma_talep_onayi_dort_gozsuz_onayda/);
  });

  test('ayar kapatılınca bekleyen talep kendiliğinden geçmez, karar yine verilir; yeni talep bugünkü gibi', async () => {
    await ayar(true);
    const t = await ac('talep');
    await ayar(false);
    const okunan = (await vt().tek<{ durum: string }>('SELECT durum FROM satin_alma_talep WHERE id = $1', [t.id]))!;
    assert.equal(okunan.durum, 'talep_onayda');
    assert.equal(tamam<Talep>(await karar('mudur', t, 'onay')).durum, 'taslak');
    assert.equal((await ac('talep')).durum, 'taslak');
  });

  test('silme ve iptal: onaydaki talep silinmez, iptal edilir; onay kaydı olan taslak da silinmez', async () => {
    await ayar(true);
    const t = await ac('talep');
    hata(await istek(c.talep!, 'POST', `/satin-alma-talepleri/${t.id}/sil`, { surum: t.surum }), 422, ILETILER.yalnizTaslakSilinir);
    const iptal = tamam<Talep>(await kaydet(c.satinalma!, { ...govde(t), durum: 'iptal', iptalNedeni: 'ORN gerek kalmadı' }));
    assert.equal(iptal.durum, 'iptal');
    const u = await ac('talep');
    const o = tamam<Talep>(await karar('mudur', u, 'onay'));
    hata(await istek(c.talep!, 'POST', `/satin-alma-talepleri/${u.id}/sil`, { surum: o.surum }), 409, ILETILER.talepOnayiOlanSilinmez);
  });

  test('göç: talep_onayda kabul, bilinmeyen durum reddi; onay defteri değişmez, silinmez; ret notu ve vekaletli gönderim kısıtı', async () => {
    const t = (await vt().tek<{ id: string }>("SELECT id FROM satin_alma_talep WHERE durum = 'talep_onayda' LIMIT 1"))
      ?? { id: (await (async () => { await ayar(true); return ac('talep'); })()).id };
    await assert.rejects(vt().sorgu("UPDATE satin_alma_talep SET durum = 'bilinmeyen' WHERE id = $1", [t.id]), /satin_alma_talep_durum/);
    await assert.rejects(vt().sorgu("UPDATE satin_alma_talep_onayi SET notlar = 'x' WHERE talep_id = $1", [t.id]));
    await assert.rejects(vt().sorgu('DELETE FROM satin_alma_talep_onayi WHERE talep_id = $1', [t.id]));
    await assert.rejects(vt().sorgu("INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id) VALUES ($1, 'ret', $2)", [t.id, kisi.mudur]), /satin_alma_talep_onayi_ret_notu/);
    const v = (await vt().tek<{ id: number }>('SELECT id FROM kisi_vekaleti LIMIT 1'))!;
    await assert.rejects(vt().sorgu("INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id, vekalet_id) VALUES ($1, 'gonder', $2, $3)", [t.id, kisi.vekil, v.id]),
      /satin_alma_talep_onayi_vekalet_karar/);
  });
  test('açılış yolları: hızlı açma ve güncelleme talebi de onaya düşer; onaydaki talep birleştirilemez; iptalden geri alınan talep onaya döner', async () => {
    await ayar(true);
    const h = tamam<Talebim>(await istek(c.talep!, 'POST', '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), kalemler: [{ malzemeNo: MALZEME, miktar: '3' }] }));
    assert.equal(h.durum, 'talep_onayda');
    assert.deepEqual((await kayitlar(h.id)).map((x) => x.tur), ['gonder']);

    const kok = await ac('talep');
    tamam<Talep>(await karar('mudur', kok, 'onay'));
    await ortam!.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'teklif_isteniyor' WHERE id = $1", [kok.id]);
    const surum = (await vt().tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [kok.id]))!.surum;
    const gun = tamam<Talebim>(await istek(c.talep!, 'POST', `/satin-alma-talepleri/${kok.id}/guncelleme-ac`, {
      id: randomUUID(), surum, ihtiyacTarihi: null, aciklama: 'ORN güncelleme', kalemler: [{ id: kok.kalemler[0]!.id, miktar: '12' }],
    }));
    assert.equal(gun.durum, 'talep_onayda');

    const a = await ac('talep');
    const b = await ac('talep');
    const bir = await istek(c.satinalma!, 'POST', '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri: [a.id, b.id] });
    hata(bir, 422, ILETILER.birlestirmeTalepOnayinda(a.no));

    const iptal = tamam<Talep>(await kaydet(c.satinalma!, { ...govde(a), durum: 'iptal', iptalNedeni: 'ORN deneme' }));
    const geri = tamam<Talep>(await istek(c.satinalma!, 'POST', `/satin-alma-talepleri/${a.id}/iptali-geri-al`, { gerekce: 'ORN geri', surum: iptal.surum }));
    assert.equal(geri.durum, 'talep_onayda');
    const gs = (await vt().tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [a.id]))!.surum;
    assert.equal(tamam<Talep>(await karar('mudur', { ...geri, id: a.id, surum: gs }, 'onay')).durum, 'taslak');
  });
  test('idari talepten açılış: ayar açıkken çevrilen talep onaya düşer ve açanın gönderim kaydını taşır; kapalıyken taslak', async () => {
    const idari = async (no: string) => (await ortam!.sahip.tx((db) => db.tek<{ id: number }>(
      "INSERT INTO idari_isler_talep (no, kategori, yer, aciklama, acan_kisi_id) VALUES ($1, 'bina', 'ORN yer', 'ORN açıklama', $2) RETURNING id", [no, kisi.talep])))!.id;
    const kim = { id: kisi.satinalma!, ad: 'Deneme satinalma', islemler: ['satin-alma.talep-ac'] } as Parameters<typeof servis.idariTaleptenTalepAc>[1];
    const cevir = async (no: string) => {
      const g = { idariTalepId: await idari(no), idariTalepNo: no, baslik: 'ORN raf', notlar: '', talepEdenKisiId: kisi.talep! };
      return vt().tx((db) => servis.idariTaleptenTalepAc(db, kim, g));
    };
    await ayar(true);
    const acik = await cevir('IT-ORN-1');
    assert.equal((await vt().tek<{ durum: string }>('SELECT durum FROM satin_alma_talep WHERE id = $1', [acik.id]))!.durum, 'talep_onayda');
    assert.deepEqual((await kayitlar(acik.id)).map((x) => [x.tur, x.kisi_id]), [['gonder', kisi.satinalma]]);
    await ayar(false);
    const kapali = await cevir('IT-ORN-2');
    assert.equal((await vt().tek<{ durum: string }>('SELECT durum FROM satin_alma_talep WHERE id = $1', [kapali.id]))!.durum, 'taslak');
    assert.equal((await kayitlar(kapali.id)).length, 0);
  });

  test('açık talep sayıları: onaydaki talep menüde, panoda, plan ön talebinin açık miktarında, termin takibinde ve talep sahiplerinde açıktır', async () => {
    await rolluKisi('talep2', 'kalite');
    const oku = () => vt().okumaTx(async (db) => ({
      menu: (await sorgu.menuSayilari(db)).acik,
      pano: await sorgu.panoSayilari(db),
      miktar: (await sorgu.acikTalepMiktarlari(db, [MALZEME])).find((x) => x.birim === 'adet')?.miktar ?? '0',
      termin: await sorgu.terminKalemleriOku(db),
      sahipler: await sorgu.ihtiyacTalepSahipleri(db, [MALZEME]),
    }));
    await ayar(true);
    const once = await oku();
    const t = await ac('talep2');
    assert.equal(t.durum, 'talep_onayda');
    await ortam!.sahip.sorgu("UPDATE satin_alma_talep SET ihtiyac_tarihi = '2020-01-02' WHERE id = $1", [t.id]);
    const sonra = await oku();
    assert.equal(sonra.menu, once.menu + 1);
    const menu = tamam<Record<string, number | null>>(await istek(c.satinalma!, 'GET', '/satin-alma-menu-sayaclari'));
    assert.equal(menu.talepler, sonra.menu);
    assert.equal(sonra.pano.acikTalep, once.pano.acikTalep + 1);
    assert.equal(sonra.pano.ihtiyaciGecen, once.pano.ihtiyaciGecen + 1);
    assert.notEqual(sonra.pano.ihtiyaciGecenEnEskiGun, null);
    assert.equal(Number(sonra.miktar) - Number(once.miktar), 10);
    assert.ok(sonra.termin.some((x) => x.kaynak === 'talep' && x.talepId === t.id && x.talepDurumu === 'talep_onayda'));
    assert.ok(sonra.sahipler.some((x) => x.malzemeNo === MALZEME && x.kisiId === kisi.talep2));
    assert.ok(!once.sahipler.some((x) => x.kisiId === kisi.talep2));
  });
  test('4420 E2: statü çıktıda; bekleyen görev onaycılara ve vekile gider, açana gitmez; ret sahibine notla, Taleplerim düzenlenir, yeniden gönderim görevi açar, onay kapatır', async () => {
    const TURLER = ['satin-alma.talep-onay-bekliyor', 'satin-alma.talep-reddedildi', 'satin-alma.talep-onaylandi'];
    for (const tur of TURLER) {
      await ortam!.sahip.sorgu('INSERT INTO bildirim_olay_acik (tur, acik) VALUES ($1, true) ON CONFLICT (tur) DO UPDATE SET acik = true', [tur]);
    }
    const acikGorev = async (id: string) => new Set((await ortam!.sahip.sorgu<{ kisi_id: number }>(
      'SELECT kisi_id FROM bildirim_kaydi WHERE tekil_anahtar = $1 AND okundu IS NULL', [`satin-alma.talep-onay-bekliyor:${id}:talep-onayi`])).map((r) => r.kisi_id));
    const sahibine = async (tur: string, id: string) => ortam!.sahip.sorgu<{ kisi_id: number; metin: string | null }>(
      "SELECT kisi_id, metin FROM bildirim_kaydi WHERE tur = $1 AND tekil_anahtar LIKE $2 ORDER BY id", [tur, `${tur}:${id}:talep-onayi:%`]);
    const onaySayaci = async () => tamam<Record<string, number | null>>(await istek(c.mudur2!, 'GET', '/satin-alma-menu-sayaclari')).onaylar;
    const talebim = async (id: string) =>
      tamam<{ talepler: Talebim[] }>(await istek(c.talep!, 'GET', '/satin-alma-taleplerim?sinir=500')).talepler.find((x) => x.id === id)!;

    await ayar(true);
    const once = await onaySayaci();
    const h = tamam<Talebim>(await istek(c.talep!, 'POST', '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), kalemler: [{ malzemeNo: MALZEME, miktar: '3' }] }));
    assert.equal(h.statu, 'onay_bekliyor');
    assert.equal(await onaySayaci(), once! + 1);
    const gorev = await acikGorev(h.id);
    for (const kim of ['mudur', 'mudur2', 'mudur3', 'vekil']) assert.ok(gorev.has(kisi[kim]!), kim);
    assert.ok(!gorev.has(kisi.talep!));
    // Onaylar sayfasının açılış verisi (Bekleyenler ve Tüm onaylar buradan türer; ekran E3) onaycıya ve yalnız vekaletle gelen vekile talebi taşır.
    for (const kim of ['mudur2', 'vekil']) {
      const a = tamam<AcilisCevabi>(await istek(c[kim]!, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === h.id);
      assert.deepEqual([a?.durum, a?.statu, a?.talepOnaylari?.map((x) => x.tur)], ['talep_onayda', 'onay_bekliyor', ['gonder']], kim);
    }

    const t = (await vt().tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [h.id]))!;
    const r = tamam<Talep>(await karar('mudur', { id: h.id, surum: t.surum } as Talep, 'ret', 'ORN miktar fazla'));
    assert.equal(r.statu, 'onay_bekliyor');
    assert.equal((await acikGorev(h.id)).size, 0);
    assert.deepEqual(await onayKarari(vt(), 'satin-alma.talep-onay-bekliyor', `${h.id}:talep-onayi`), ['reddedildi', kisi.mudur, null]);
    assert.equal(await onaySayaci(), once);
    assert.deepEqual((await sahibine('satin-alma.talep-reddedildi', h.id)).map((x) => [x.kisi_id, x.metin?.includes('ORN miktar fazla')]), [[kisi.talep, true]]);
    const bende = await talebim(h.id);
    assert.deepEqual([bende.statu, bende.talepOnayiReddi, bende.duzenlenebilir], ['onay_bekliyor', 'ORN miktar fazla', true]);

    const duz = tamam<Talebim>(await istek(c.talep!, 'POST', `/satin-alma-talepleri/${h.id}/talebimi-duzenle`, {
      ihtiyacTarihi: null, aciklama: 'ORN düzeltildi', kalemler: [{ id: bende.kalemler[0]!.id, malzemeNo: MALZEME, miktar: '2', aciklama: '' }], surum: bende.surum,
    }));
    assert.equal(duz.durum, 'talep_onayda');
    const d = (await vt().tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [h.id]))!;
    tamam<Talep>(await gonder('talep', { id: h.id, surum: d.surum } as Talep));
    assert.ok((await acikGorev(h.id)).has(kisi.mudur2!));
    assert.equal(await onaySayaci(), once! + 1);
    assert.equal((await talebim(h.id)).talepOnayiReddi, null);

    const g = (await vt().tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [h.id]))!;
    const o = tamam<Talep>(await karar('mudur3', { id: h.id, surum: g.surum } as Talep, 'onay'));
    assert.equal(o.statu, 'satin_almada');
    assert.equal((await acikGorev(h.id)).size, 0);
    assert.deepEqual(await onayKarari(vt(), 'satin-alma.talep-onay-bekliyor', `${h.id}:talep-onayi`), ['onaylandi', kisi.mudur3, null]);
    assert.deepEqual((await sahibine('satin-alma.talep-onaylandi', h.id)).map((x) => x.kisi_id), [kisi.talep]);
    assert.equal((await talebim(h.id)).statu, 'satin_almada');
  });

  test('4420 E2: onaydaki talep iptal edilince bekleyen görev kapanır', async () => {
    await ortam!.sahip.sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ('satin-alma.talep-onay-bekliyor', true) ON CONFLICT (tur) DO UPDATE SET acik = true");
    await ayar(true);
    const t = await ac('talep');
    const anahtar = `satin-alma.talep-onay-bekliyor:${t.id}:talep-onayi`;
    const acik = async () => (await ortam!.sahip.sorgu('SELECT 1 FROM bildirim_kaydi WHERE tekil_anahtar = $1 AND okundu IS NULL', [anahtar])).length;
    assert.ok(await acik() > 0);
    tamam<Talep>(await kaydet(c.satinalma!, { ...govde(t), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
    assert.equal(await acik(), 0);
    assert.deepEqual(await onayKarari(vt(), 'satin-alma.talep-onay-bekliyor', `${t.id}:talep-onayi`), ['geri-cekildi', kisi.satinalma, null]);
  });
});
