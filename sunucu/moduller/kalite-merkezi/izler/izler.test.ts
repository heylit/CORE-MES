import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { KmIzSuzgecleriCevabi, KmIzlerCevabi } from '#paylasilan/sozlesme/kalite-merkezi-izler.ts';
import type { KmOnaylaCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { izleriDenetle } from './iz-tam-ortak.test.ts';

const PAROLA = 'dogru-parola-1';
type G = Record<string, unknown>;

// 5364: değişiklik izini sunucu, kayıtla aynı işlemde yazar; liste süzülür, sayfalanır ve kullanıcı kaydının izini yalnız yöneticiye verir.
describe('Kalite kayıtlarının değişiklik izi (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerez: Record<string, string> = {}, kisi: Record<string, number> = {};
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const istek = async (kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object) => {
    const r = await app.inject({ method: yontem, url: `/api/kalite-merkezi${yol}`, headers: { cookie: cerez[kim] ?? '' }, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: r.statusCode, govde: r.json() as unknown };
  };
  const tamam = async <T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<T> => {
    const r = await istek(kim, yontem, yol, govde);
    assert.equal(r.durum, 200, `${yol}: ${JSON.stringify(r.govde)}`);
    return r.govde as T;
  };
  const yaz = async (kim: string, kayit: string, govde: G, surum: number | null = null) => (await tamam<KmOnaylaCevabi>(kim, 'POST', `/kayitlar/${kayit}/yaz`, { govde, surum })).surum;
  const izler = (kim: string, sorgu = '') => tamam<KmIzlerCevabi>(kim, 'GET', `/izler?${sorgu}`);
  const izi = async (kayit: string, kim = 'yon') => {
    const [koleksiyon, kimlik] = kayit.split('/') as [string, string];
    return (await izler(kim, `koleksiyon=${koleksiyon}&kimlik=${kimlik}`)).satirlar.map(({ islem, kisi: k, rol, no, degisen, kayitVar }) => ({ islem, kisi: k, rol, no, degisen, kayitVar }));
  };
  const sayisi = async () => (await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM kalite_merkezi_belge WHERE koleksiyon = 'iz'"))!.n;

  before(async () => {
    ortam = await testVeritabaniKur('km_izler');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    for (const [kim, rol, ek] of [['yon', 'yonetici', []], ['kal', 'kalite', ['oku', 'yaz', 'onayla']], ['mud', 'mudur', ['oku']], ['opr', 'operator', []]] as const) {
      const id = await ortam.vt.tx(async (db) => {
        const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kim}`, kullaniciAdi: `kmiz-${kim}`, parola: PAROLA });
        const rolNo = async (kod: string) => (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
        for (const islem of ek) await db.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [await rolNo(rol), `kalite-merkezi.${islem}`]);
        if (rol !== 'yonetici') {
          await rolAta(db, kisi['yon']!, yeni, await rolNo(rol));
          await rolAl(db, kisi['yon']!, yeni, await rolNo('yonetici'));
        }
        return yeni;
      });
      kisi[kim] = id;
      const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `kmiz-${kim}`, parola: PAROLA } });
      assert.equal(r.statusCode, 200, r.body);
      cerez[kim] = String(r.headers['set-cookie']).split(';')[0] ?? '';
    }
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('oluşturma, değişiklik, kapatma ve silme birer satır açar; değişen alan ekrandaki adıyla, işlem adı sunucudan', async () => {
    const s1 = await yaz('kal', 'ncr/n1', { no: 'NCR-1', durum: 'Açık', guncelleme: 'a' });
    const s2 = await yaz('kal', 'ncr/n1', { no: 'NCR-1', durum: 'Açık', parcaNo: 'ORN-1', guncelleme: 'b' }, s1);
    await tamam('kal', 'POST', '/kayitlar/ncr/n1/onayla', { govde: { no: 'NCR-1', durum: 'Kapalı', mrb: 'Tamir', parcaNo: 'ORN-1' }, surum: s2 });
    const satir = { kisi: 'Deneme kal', rol: 'Kalite mühendisi', no: 'NCR-1' };
    assert.deepEqual(await izi('ncr/n1'), [
      { islem: 'kapatma', ...satir, degisen: [{ alan: 'Durum', eski: 'Açık', yeni: 'Kapalı' }, { alan: 'MRB kararı', eski: '—', yeni: 'Tamir' }], kayitVar: true },
      { islem: 'değişiklik', ...satir, degisen: [{ alan: 'Parça no', eski: '—', yeni: 'ORN-1' }], kayitVar: true },
      { islem: 'oluşturma', ...satir, degisen: [], kayitVar: true },
    ]);
    await tamam('yon', 'POST', '/kayitlar/ncr/n2/sil', { surum: await yaz('kal', 'ncr/n2', { no: 'NCR-2', durum: 'Açık' }) });
    assert.deepEqual(await izi('ncr/n2'), [
      { islem: 'silme', kisi: 'Deneme yon', rol: 'Kalite yöneticisi', no: 'NCR-2', degisen: [{ alan: 'Kayıt', eski: 'NCR-2', yeni: 'silindi' }], kayitVar: false },
      { islem: 'oluşturma', ...satir, no: 'NCR-2', degisen: [], kayitVar: false },
    ]);
  });

  test('form onayı ve onayın geri alınması; ayar, belge, bayrak ve şablon da iz bırakır', async () => {
    const taslak = await yaz('kal', 'frm/f1', { kod: 'KF-02', durum: 'Taslak' });
    const onayli = (await tamam<KmOnaylaCevabi>('kal', 'POST', '/kayitlar/frm/f1/onayla', { govde: { kod: 'KF-02', durum: 'Onaylandı' }, surum: taslak })).surum;
    await tamam('kal', 'POST', '/formlar/f1/onay-geri-al', { surum: onayli });
    assert.deepEqual((await izi('frm/f1')).map((x) => x.islem), ['onayı geri alma', 'onay', 'oluşturma']);
    const ayar = await yaz('yon', 'settings/genel', { firma: 'ORN-A' });
    await yaz('yon', 'settings/genel', { firma: 'ORN-B' }, ayar);
    assert.deepEqual((await izi('settings/genel')).map((x) => [x.islem, x.degisen.map((d) => [d.eski, d.yeni])]), [['değişiklik', [['ORN-A', 'ORN-B']]], ['oluşturma', []]]);
    for (const kol of ['belge', 'bayrak', 'tpl']) {
      const s = await yaz('kal', `${kol}/x1`, { ad: `ORN-${kol}` });
      await tamam('yon', 'POST', `/kayitlar/${kol}/x1/sil`, { surum: s });
      assert.deepEqual((await izi(`${kol}/x1`)).map((x) => x.islem), ['silme', 'oluşturma'], kol);
    }
  });

  test('farksız yazma, reddedilen yazma ve olmayan kaydı silme iz bırakmaz', async () => {
    const s = await yaz('kal', 'capa/c1', { no: 'DOF-1', durum: 'Açık', guncelleme: 'a' });
    const s2 = await yaz('kal', 'capa/c1', { no: 'DOF-1', durum: 'Açık', guncelleme: 'b' }, s), once = await sayisi();
    assert.equal((await istek('kal', 'POST', '/kayitlar/capa/c1/yaz', { govde: { no: 'DOF-1', durum: 'Açık', konu: 'x' }, surum: s })).durum, 409, 'eski sürüm');
    assert.equal((await istek('kal', 'POST', '/kayitlar/capa/c1/onayla', { govde: { no: 'DOF-1', durum: 'Kapalı' }, surum: s2 })).durum, 400, 'kapanış koşulu');
    assert.equal((await istek('mud', 'POST', '/kayitlar/capa/c1/yaz', { govde: { no: 'DOF-1', konu: 'x' }, surum: s2 })).durum, 403);
    await tamam('yon', 'POST', '/kayitlar/capa/olmayan/sil', { surum: null });
    assert.equal(await sayisi(), once);
    assert.deepEqual((await izi('capa/c1')).map((x) => x.islem), ['oluşturma']);
  });

  test('uzun değer 80 karakterdir, dizi sayısıyla yazılır, PIN ve resim gövdesi ize girmez', async () => {
    const s = await yaz('kal', 'insp/i1', { no: 'MUA-1' });
    await yaz('kal', 'insp/i1', { no: 'MUA-1', not: 'u'.repeat(200), chars: [{ ad: 'Çap', foto: 'data:image/png;base64,GIZLI' }], imza: 'data:image/png;base64,GIZLI', pin: 'GIZLI', ek: { ic: 'GIZLI' } }, s);
    const son = (await izi('insp/i1'))[0]!;
    assert.deepEqual(new Map(son.degisen.map((d) => [d.yeni.slice(0, 3), d.yeni.length])), new Map([['uuu', 78], ['1 ö', 5], ['dos', 5], ['***', 3], ['{…}', 3]]));
    const ham = await o().sahip.sorgu<{ g: string }>("SELECT govde::text AS g FROM kalite_merkezi_belge WHERE koleksiyon = 'iz'");
    assert.ok(ham.length > 0 && ham.every((x) => !x.g.includes('GIZLI')));
  });

  test('iz yazılamazsa kayıt da yazılmaz', async () => {
    await o().sahip.sorgu("ALTER TABLE kalite_merkezi_belge ADD CONSTRAINT orn_iz_yok CHECK (koleksiyon <> 'iz') NOT VALID");
    try {
      assert.equal((await istek('kal', 'POST', '/kayitlar/ncr/n_izsiz/yaz', { govde: { no: 'NCR-9' }, surum: null })).durum, 422);
    } finally {
      await o().sahip.sorgu('ALTER TABLE kalite_merkezi_belge DROP CONSTRAINT orn_iz_yok');
    }
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM kalite_merkezi_belge WHERE kimlik = 'n_izsiz'"))!.n, 0);
  });

  test('kullanıcı kaydının izi yalnız yöneticiye: satır, sayı, süzgeç seçeneği, arama ve kaydın kendi izi', async () => {
    await yaz('yon', 'kullanici/u1', { ad: 'ORN-Gizli-Kisi' });
    const secenek = (kim: string) => tamam<KmIzSuzgecleriCevabi>(kim, 'GET', '/izler/suzgecler');
    assert.equal((await izler('yon', 'ara=orn-gizli')).toplam, 1);
    assert.ok((await secenek('yon')).koleksiyonlar.includes('kullanici'));
    const gorunen = (await izler('yon')).toplam! - 1;
    for (const kim of ['kal', 'mud']) {
      assert.equal((await izler(kim)).toplam, gorunen, kim);
      for (const sorgu of ['ara=orn-gizli', 'koleksiyon=kullanici', 'koleksiyon=kullanici&kimlik=u1']) assert.deepEqual((await izler(kim, sorgu)).satirlar, [], `${kim} ${sorgu}`);
      assert.ok(!(await secenek(kim)).koleksiyonlar.includes('kullanici'), kim);
    }
    for (const yol of ['/izler', '/izler/suzgecler']) assert.equal((await istek('opr', 'GET', yol)).durum, 403, yol);
  });

  test('uzun yazıda kesilme yerine düşen emoji kaydı ve izini durdurmaz', async () => {
    const s = await yaz('kal', 'ncr/emo', { no: 'EMO-1', durum: 'Açık' }), tanim = `${'a'.repeat(76)}\u{1F600}${'b'.repeat(10)}`;
    await yaz('kal', 'ncr/emo', { no: 'EMO-1', durum: 'Açık', tanim }, s);
    assert.deepEqual((await izi('ncr/emo'))[0]!.degisen, [{ alan: 'Tanım', eski: '—', yeni: `${'a'.repeat(76)}…` }]);
    await yaz('kal', 'iz/emo', { islem: 'FAI paketi oluşturma', col: 'insp', id: 'emo', no: `${'n'.repeat(79)}\u{1F600}` });
    assert.equal((await izi('insp/emo'))[0]!.no, 'n'.repeat(79));
  });

  test('süzgeç: arama kayıt no, alan adı ve değerde, Türkçe harf duyarsız; anahtar adı bulunmaz; kişi ve kayıt türü; geçersiz istek 400', async () => {
    const s = await yaz('kal', 'sup/s1', { ad: 'ORN-Işık', sehir: 'İzmir' });
    await yaz('kal', 'sup/s1', { ad: 'ORN-Işık', sehir: 'Muğla' }, s);
    const nolar = async (sorgu: string) => (await izler('yon', sorgu)).satirlar.map((x) => `${x.islem} ${x.no}`);
    assert.deepEqual(await nolar(`ara=${encodeURIComponent('ORN-IŞIK')}`), ['değişiklik ORN-Işık', 'oluşturma ORN-Işık']);
    assert.deepEqual(await nolar(`ara=${encodeURIComponent('mugla')}`), ['değişiklik ORN-Işık']);
    for (const anahtar of ['degisen', 'yeni', '%25', '_']) assert.deepEqual(await nolar(`ara=${anahtar}`), [], anahtar);
    const kal = await izler('yon', `kisi=${String(kisi['kal'])}&sayfaBoyu=200`);
    assert.ok(kal.satirlar.length > 0 && kal.satirlar.every((x) => x.kisi === 'Deneme kal'));
    assert.deepEqual((await tamam<KmIzSuzgecleriCevabi>('kal', 'GET', '/izler/suzgecler')).kisiler.map((k) => k.ad), ['Deneme kal', 'Deneme yon']);
    for (const bozuk of ['kimlik=n1', 'baslangic=2026-01-02&bitis=2026-01-01', 'koleksiyon=yok', 'kisi=0']) assert.equal((await istek('yon', 'GET', `/izler?${bozuk}`)).durum, 400, bozuk);
  });

  test('sayfa ve gün sınırı: 6000 satırda son sayfa tam, gün tesis saatiyle, bozuk eski satır listeyi düşürmez', async () => {
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id, degisti)
       SELECT 'iz', 'eski-' || n, jsonb_build_object('islem', 'değişiklik', 'col', 'lot', 'id', 'l' || n, 'no', 'ORN-LOT-' || n, 'kim', 'Eski Kişi', 't', 'x',
                'degisen', jsonb_build_array(jsonb_build_object('alan', 'Karar', 'eski', 'Ret', 'yeni', 'Kabul ' || n))), $1::int, '2025-03-10T12:00:00+03:00'::timestamptz FROM generate_series(1, 6000) n
       UNION ALL SELECT 'iz', 'gece-once', '{"col":"lot","id":"g1","no":"GECE"}', $1::int, '2025-04-01T23:59:59+03:00'
       UNION ALL SELECT 'iz', 'gece-sonra', '{"col":"lot","id":"g2","no":7,"degisen":"bozuk","islem":null}', $1::int, '2025-04-02T00:00:00+03:00'`, [kisi['kal']]);
    const lot = 'koleksiyon=lot&baslangic=2025-03-01&bitis=2025-03-31';
    const son = await izler('kal', `${lot}&sayfa=120`);
    assert.deepEqual([son.toplam, son.satirlar.length, new Set(son.satirlar.map((x) => x.id)).size], [6000, 50, 50]);
    assert.equal((await izler('kal', `${lot}&sayfa=999`)).sayfa, 120);
    const basla = Date.now();
    assert.equal((await izler('kal', `${lot}&ara=kabul%205999`)).toplam, 1);
    assert.ok(Date.now() - basla < 3000, `arama ${String(Date.now() - basla)} ms`);
    const gun = async (g: string) => (await izler('kal', `koleksiyon=lot&baslangic=${g}&bitis=${g}`)).satirlar.map((x) => [x.id, x.no, x.islem, x.degisen]);
    assert.deepEqual(await gun('2025-04-01'), [['gece-once', 'GECE', '', []]]);
    assert.deepEqual(await gun('2025-04-02'), [['gece-sonra', '7', '', []]]);
  });

  test('her kayıt yazmasının izi vardır, izi yazan kaydı yazandır', async () => {
    assert.ok(await izleriDenetle(ortam!, ['lot/g1', 'lot/g2', ...Array.from({ length: 6000 }, (_, n) => `lot/l${String(n + 1)}`)]) > 5);
  });
});
