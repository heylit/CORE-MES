import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { OnaylarCevabi } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import type { KatalogKartiKaydetCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { tamGovde } from './test-kart.ts';
import { onayKarari } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
const TUR = 'malzemeler.degisiklik-talebi-bekliyor';

type Nesne = Record<string, unknown>;
interface Oturum { id: number; cerez: string }
interface Kart { kimlik: string; surum: number; stokKodu: string; icerik: Nesne; rev: Nesne[] }

// 4628 a: aktif karttaki değişiklik talebi onaycıların görevidir ve Onaylar'da bekler; uygulanınca, reddedilince ya da geri çekilince
// kapanır. Olaylar varsayılan (kapalı) bırakılır: görev sınıfı kapalı olayda da Gelenler'e ve Onaylar'a yazılır.
describe('Değişiklik talebi Onaylar görevi (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let onayci: Oturum;
  let onayci2: Oturum;
  let yazar: Oturum;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const istek = (o: Oturum, url: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: o.cerez }, payload: tamGovde(url, govde) as object });
  const rolId = async (kod: string): Promise<number> => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
  async function girisYap(kullaniciAdi: string, rolKodu: string, aktor?: number): Promise<Oturum> {
    const yoneticiRolu = await rolId('yonetici');
    const hedefRol = await rolId(rolKodu);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (hedefRol !== yoneticiRolu && aktor !== undefined) {
        await rolAta(db, aktor, yeni, hedefRol);
        await rolAl(db, aktor, yeni, yoneticiRolu);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  }

  before(async () => {
    ortam = await testVeritabaniKur('malzemetalepgorevi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    onayci = await girisYap('t-onayci', 'yonetici');
    onayci2 = await girisYap('t-onayci-iki', 'yonetici');
    yazar = await girisYap('t-yazar', 'satin_alma', onayci.id);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const icerikKur = (kimlik: string): Nesne => ({
    id: kimlik, tur: 'hammadde', fam: 'metal', opts: { koruma: ['Koruyucu folyo'] },
    com: { kod: 'HM-TLP-00001', ad: `Talep kart ${kimlik}`, birim: 'adet', not: 'ilk not' },
  });
  async function kaydet(o: Oturum, k: Kart, durum: string, kayit: Nesne): Promise<void> {
    const c = await istek(o, `/malzeme-katalogu-kartlari/${k.kimlik}/kaydet`, {
      kayit: { ...kayit, onay: { durum } },
      ozet: { stok_kodu: k.stokKodu, tur: 'hammadde', onay_durumu: durum, benzersiz_anahtar: `hammadde|metal|${k.kimlik}`, mukerrer_gerekcesi: null },
      surum: k.surum,
    });
    assert.equal(c.statusCode, 200, c.body);
    const r = c.json() as KatalogKartiKaydetCevabi;
    k.surum = r.surum;
    k.stokKodu = r.stok_kodu;
  }
  const kayitOku = async (k: Kart): Promise<Nesne> => (await vt().tek<{ kayit: Nesne }>('SELECT kayit FROM malzeme_katalog_karti WHERE kimlik = $1', [k.kimlik]))!.kayit;

  async function aktifKart(): Promise<Kart> {
    const kimlik = `tlp${++sayac}`;
    const k: Kart = { kimlik, surum: 0, stokKodu: 'HM-TLP-00001', icerik: icerikKur(kimlik), rev: [] };
    const ilk = await istek(yazar, `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, {
      kayit: { ...k.icerik, onay: { durum: 'onayda' } },
      ozet: { stok_kodu: k.stokKodu, tur: 'hammadde', onay_durumu: 'onayda', benzersiz_anahtar: `hammadde|metal|${kimlik}`, mukerrer_gerekcesi: null },
      surum: null,
    });
    assert.equal(ilk.statusCode, 200, ilk.body);
    k.surum = (ilk.json() as KatalogKartiKaydetCevabi).surum;
    k.stokKodu = (ilk.json() as KatalogKartiKaydetCevabi).stok_kodu;
    await kaydet(onayci2, k, 'aktif', await kayitOku(k));
    k.icerik = { ...icerikKur(kimlik), com: { ...(icerikKur(kimlik)['com'] as Nesne), kod: k.stokKodu } };
    return k;
  }
  // Ekranın `talepOlustur` gövdesi: kart olduğu gibi + `talep`, geçmişe tek kayıt.
  function talepGovdesi(k: Kart, yeni: Nesne, t: number): Nesne {
    k.rev = [...k.rev, { t, by: 1, ch: [{ f: 'Değişiklik talebi', a: '—', b: '1 alan' }] }];
    return { ...k.icerik, rev: k.rev, talep: { id: `t${t}`, durum: 'beklemede', yeni, farklar: [], by: 1, byAd: 'x', t } };
  }
  const talepsiz = (k: Kart, yeni: Nesne | null): Nesne => {
    k.rev = [...k.rev, { t: 9, by: 2, ch: [] }];
    return { ...(yeni ?? k.icerik), id: k.kimlik, rev: k.rev };
  };

  async function onaylar(o: Oturum, durum: 'bekleyen' | 'gecmis'): Promise<OnaylarCevabi> {
    const c = await app.inject({ method: 'GET', url: `/api/bildirimler/onaylar?durum=${durum}`, headers: { cookie: o.cerez } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as OnaylarCevabi;
  }
  const adi = async (id: number) => (await vt().tek<{ ad: string }>('SELECT ad FROM kisi WHERE id = $1', [id]))!.ad;
  const talepGorevleri = async (o: Oturum, durum: 'bekleyen' | 'gecmis', k: Kart) =>
    (await onaylar(o, durum)).kayitlar.filter((s) => s.tur === TUR && s.yol === `/malzemeler?kart=${encodeURIComponent(k.kimlik)}`);

  test('talep açılınca onaycıların Onaylar listesine düşer; talebi açan almaz', async () => {
    const k = await aktifKart();
    await kaydet(yazar, k, 'aktif', talepGovdesi(k, { ...k.icerik, fam: 'plastik' }, 7));
    const bekleyen = await talepGorevleri(onayci, 'bekleyen', k);
    assert.deepEqual(bekleyen.map((s) => [s.baslik, s.metin, s.modul]), [
      [`Değişiklik talebi onay bekliyor: ${k.stokKodu}`, `${k.stokKodu} · Talep kart ${k.kimlik}`, 'malzemeler'],
    ]);
    assert.equal((await talepGorevleri(onayci2, 'bekleyen', k)).length, 1);
    assert.deepEqual(await talepGorevleri(yazar, 'bekleyen', k), []);
  });

  test('talep uygulanınca görev bütün onaycılarda kapanır ve geçmişe geçer', async () => {
    const k = await aktifKart();
    const yeni = { ...k.icerik, fam: 'plastik' };
    await kaydet(yazar, k, 'aktif', talepGovdesi(k, yeni, 7));
    await kaydet(onayci, k, 'aktif', talepsiz(k, yeni));
    assert.deepEqual([(await talepGorevleri(onayci, 'bekleyen', k)).length, (await talepGorevleri(onayci2, 'bekleyen', k)).length], [0, 0]);
    const gecmis = await talepGorevleri(onayci2, 'gecmis', k);
    assert.deepEqual(gecmis.map((s) => [s.sonuc, s.kararVerenAdi]), [['onaylandi', await adi(onayci.id)]], 'kararı veren öteki onaycı da olsa adı görünür (4455)');
  });

  test('talep reddedilince ya da geri çekilince görev kapanır', async () => {
    const k = await aktifKart();
    await kaydet(yazar, k, 'aktif', talepGovdesi(k, { ...k.icerik, fam: 'plastik' }, 7));
    await kaydet(onayci, k, 'aktif', talepsiz(k, null));
    assert.deepEqual(await talepGorevleri(onayci2, 'bekleyen', k), []);
    assert.deepEqual(await onayKarari(vt(), TUR, `${k.kimlik}:talep`), ['reddedildi', onayci.id, null]);
    await kaydet(yazar, k, 'aktif', talepGovdesi(k, { ...k.icerik, fam: 'kompozit' }, 8));
    assert.equal((await talepGorevleri(onayci2, 'bekleyen', k)).length, 1);
    await kaydet(yazar, k, 'aktif', talepsiz(k, null));
    assert.deepEqual(await talepGorevleri(onayci2, 'bekleyen', k), []);
    assert.deepEqual(await onayKarari(vt(), TUR, `${k.kimlik}:talep`), ['geri-cekildi', yazar.id, null]);
  });

  test('talep değişince tek açık görev kalır; değişmeden yeniden kaydetmek yeni görev açmaz', async () => {
    const k = await aktifKart();
    await kaydet(yazar, k, 'aktif', talepGovdesi(k, { ...k.icerik, fam: 'plastik' }, 7));
    const ilk = await kayitOku(k);
    await kaydet(yazar, k, 'aktif', { ...ilk, rev: k.rev });
    assert.equal((await talepGorevleri(onayci, 'bekleyen', k)).length, 1);
    await kaydet(yazar, k, 'aktif', talepGovdesi(k, { ...k.icerik, fam: 'kompozit' }, 8));
    assert.equal((await talepGorevleri(onayci, 'bekleyen', k)).length, 1);
    assert.deepEqual((await talepGorevleri(onayci, 'gecmis', k)).map((s) => [s.sonuc, s.kararVerenAdi]), [[null, null]], 'yerine yenisi açılan talebe karar verilmedi');
  });

  test('kart silinince açık talep görevi ve açık kart onayı görevi Onaylar\'dan kalkar', async () => {
    const k = await aktifKart();
    await kaydet(yazar, k, 'aktif', talepGovdesi(k, { ...k.icerik, fam: 'plastik' }, 7));
    const kimlik = `tlp${++sayac}`;
    const onayda: Kart = { kimlik, surum: 0, stokKodu: 'HM-TLP-00001', icerik: icerikKur(kimlik), rev: [] };
    const ilk = await istek(yazar, `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, {
      kayit: { ...onayda.icerik, onay: { durum: 'onayda' } },
      ozet: { stok_kodu: onayda.stokKodu, tur: 'hammadde', onay_durumu: 'onayda', benzersiz_anahtar: `hammadde|metal|${kimlik}`, mukerrer_gerekcesi: null },
      surum: null,
    });
    assert.equal(ilk.statusCode, 200, ilk.body);
    const kartOnayi = async () => (await onaylar(onayci2, 'bekleyen')).kayitlar
      .filter((s) => s.tur === 'malzemeler.kart-onay-bekliyor' && s.yol === `/malzemeler?kart=${encodeURIComponent(kimlik)}`).length;
    assert.deepEqual([(await talepGorevleri(onayci2, 'bekleyen', k)).length, await kartOnayi()], [1, 1]);
    for (const silinen of [k.kimlik, kimlik]) {
      const c = await istek(onayci, `/malzeme-katalogu-kartlari/${silinen}/iptal`, {});
      assert.equal(c.statusCode, 200, c.body);
    }
    assert.deepEqual([(await talepGorevleri(onayci2, 'bekleyen', k)).length, await kartOnayi()], [0, 0]);
    assert.deepEqual([await onayKarari(vt(), TUR, `${k.kimlik}:talep`), await onayKarari(vt(), 'malzemeler.kart-onay-bekliyor', kimlik)], [['geri-cekildi', onayci.id, null], ['geri-cekildi', onayci.id, null]]);
  });
});
