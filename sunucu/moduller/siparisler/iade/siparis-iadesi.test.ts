import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { SiparisAkisiCevabi, SiparisAsamalariCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { SatisSevkleriCevabi } from '#paylasilan/sozlesme/finans.ts';
import { adetEtkisiSemasi } from '#paylasilan/sozlesme/siparisler.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import type { SiparisIadeKarariGovdesi, SiparisIadeleriCevabi } from '#paylasilan/sozlesme/siparis-iadesi.ts';
import { fazlaSevkAyrintisi, type FazlaSevkSatiri, type TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { malKabulAlaniCiz } from '../../../test-ortak.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../../uretim-emirleri/disari.ts';
import { siparisSatirininAyirmasi, yeniIseSerbest } from '../../stok/disari.ts';
import { siparisSatirlariniKilitle } from '../siparis-adedi.ts';
import { teslimPerformansi } from '../teslim-performansi.ts';

// 5818: sevk, iade, karar ve yerine gönderim gerçek uçlarla. Bağlar kablolamadadır (uygulamaKur kurar). Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Hata { kod?: string; mesaj?: string; alan?: string; ayrinti?: { iadeFazlasi?: number; adetEtkisi?: unknown } }
interface Yanit<T> { durum: number; govde: T & Hata }
type Karsilama = 'uret' | 'stok' | 'satin-al';

describe('siparişler: iadenin yerine gönderim (5818, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  let yonetici: Kullanici;
  let firmaId = 0, projeId = 0, tipId = 0, sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, kim = 'yonetici'): Promise<Yanit<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(kim) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as T & Hata };
  }
  const tamam = <T>(r: Yanit<T>): T => { assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  const ret = (r: Yanit<unknown>): [number, string | undefined] => [r.durum, r.govde.mesaj];

  const kart = async (tur: 'mamul' | 'ticari_mal' = 'ticari_mal', birim = 'adet'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5, false) RETURNING no`, [`ornsi-${sayac}`, tur, sayac, JSON.stringify({ id: `ornsi-${sayac}`, com: { ad: 'Deneme ürün', birim } }), yonetici.id]))!.no;
  };
  const rafaKoy = async (malzemeNo: number, miktar: string): Promise<void> => { tamam(await istek('POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: malzemeNo, miktar }] })); };

  interface Siparis { id: number; no: string; kalemler: { satirId: number; malzemeNo: number; takvim: number[] }[] }
  const siparisAc = async (kalemler: readonly { malzemeNo: number; miktar: string; karsilama?: Karsilama; takvim?: string[] }[]): Promise<Siparis> => {
    sayac += 1;
    const no = `ORN-SI-${String(sayac).padStart(4, '0')}`;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ($1, 'onayli', $2, current_date, current_date + 3, 20, $3, $3, now()) RETURNING id`, [no, firmaId, yonetici.id]);
    const l: Siparis['kalemler'] = [];
    for (const [i, k] of kalemler.entries()) {
      const satirId = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, $2, $3, $4, 5, $5) RETURNING id', [id, i + 1, k.malzemeNo, k.miktar, k.karsilama ?? 'stok']);
      const takvim: number[] = [];
      for (const [j, adet] of (k.takvim ?? []).entries()) takvim.push(await tek("INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, current_date + 3 + $2::int) RETURNING id", [satirId, j + 1, adet]));
      l.push({ satirId, malzemeNo: k.malzemeNo, takvim });
    }
    return { id, no, kalemler: l };
  };
  const stokluSiparis = async (miktar: string, eldeki: string, ek: { birim?: string; takvim?: string[]; karsilama?: Karsilama } = {}): Promise<Siparis> => {
    const malzemeNo = await kart('ticari_mal', ek.birim);
    await rafaKoy(malzemeNo, eldeki);
    return siparisAc([{ malzemeNo, miktar, ...(ek.takvim === undefined ? {} : { takvim: ek.takvim }), ...(ek.karsilama === undefined ? {} : { karsilama: ek.karsilama }) }]);
  };
  // Firmanın alacağı yük depodan çıkınca teslim edilmiş sayılır. Adet kalandan ayrı olabilsin diye kalem doğrudan yazılır.
  const kalemYaz = (s: Siparis, adet: string, x: { kalem?: number; takvim?: number } = {}): Promise<number> => {
    const k = s.kalemler[x.kalem ?? 0]!;
    return tek(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, malzeme_no, adet, satis_siparis_satiri_id, satis_takvim_id, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
       VALUES ('siparis', 'gidis', $1, $2, $3, $4, $5, now(), 'firma', $6, 'tum-isler', now()) RETURNING id`, [firmaId, k.malzemeNo, adet, k.satirId, x.takvim === undefined ? null : k.takvim[x.takvim], yonetici.id]);
  };
  const cikis = (kalemId: number, g?: object) => istek<{ hareketIdler: number[] }>('POST', `/stok/depo-sevk/${kalemId}/cikis`, g);
  const gonder = async (s: Siparis, adet: string, x: { kalem?: number; takvim?: number } = {}): Promise<{ kalemId: number; sevk: number }> => {
    const kalemId = await kalemYaz(s, adet, x);
    return { kalemId, sevk: tamam(await cikis(kalemId)).hareketIdler[0]! };
  };
  const sorulan = (r: Yanit<unknown>): FazlaSevkSatiri[] => {
    assert.deepEqual([r.durum, r.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(r.govde));
    return fazlaSevkAyrintisi.parse(r.govde.ayrinti).fazlaSevk;
  };
  const birak = async (anahtar: string): Promise<number> => tamam(await istek<{ kalemIdleri: number[] }>('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima: 'firma' })).kalemIdleri[0]!;
  const gun = (ek: number): string => tesisGunu(Date.now() + ek * 86_400_000); // saat-serbest: liste sunucunun gerçek gününe göre okunur; ölçülen değer gün değildir
  // Siparişten doğrudan gidecek, işe girmemiş satırlar: aday ve bırakılmış kalem.
  const adaylar = async (s: Siparis): Promise<[string, number][]> => {
    const l = tamam(await istek<{ satirlar: TumIsSatiri[] }>('GET', `/sevkiyat/tum-isler?baslangic=${gun(-7)}&bitis=${gun(60)}`)).satirlar;
    return l.filter((x) => x.siparisNo === s.no && x.kaynak === 'siparis' && x.is === null && x.depo?.zaman == null).map((x) => [x.kalemId === null ? 'aday' : 'kalem', Number(x.adet)]);
  };

  const iadeAl = async (s: Siparis, satirlar: readonly { sevk: number; miktar: string; kalem?: number }[], neden = 'hatali') => {
    const r = tamam(await istek<{ belge: { id: number; no: string } }>('POST', '/stok/mal-kabul', {
      tur: 'iade', irsaliyeNo: 'ORN-IRS-1', musteriFirmaId: firmaId, satirlar: satirlar.map((x) => ({ malzemeId: s.kalemler[x.kalem ?? 0]!.malzemeNo, miktar: x.miktar, iade: { neden, sevkHareketId: x.sevk } })),
    }));
    return { belge: r.belge.id, satirlar: (await o().sahip.sorgu<{ id: number }>('SELECT id FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1 ORDER BY sira', [r.belge.id])).map((x) => x.id) };
  };
  const iadeler = async (s: Siparis, kim?: string) => tamam(await istek<SiparisIadeleriCevabi>('GET', `/siparisler/${s.id}/iadeler`, undefined, kim));
  const iadesi = async (s: Siparis, satir: number) => (await iadeler(s)).kalemler.flatMap((k) => k.iadeler).find((x) => x.malKabulSatiriId === satir);
  const kararGonder = async (s: Siparis, satir: number, gonderilecek: string, gonderilmeyecek: string, ek: Partial<SiparisIadeKarariGovdesi> = {}, kim?: string) => istek<SiparisIadeleriCevabi>('POST', `/siparisler/${s.id}/iade-karari`, {
    malKabulSatiriId: satir, gonderilecek, gonderilmeyecek, neden: Number(gonderilmeyecek) > 0 ? 'musteri_istemiyor' : null, aciklama: null, sonKararId: (await iadesi(s, satir))?.kararlar[0]?.id ?? null, ...ek,
  }, kim);
  const karar = async (...x: Parameters<typeof kararGonder>) => tamam(await kararGonder(...x));

  const akis = async (s: Siparis) => tamam(await istek<SiparisAkisiCevabi>('GET', `/akis/siparisler/${s.id}`));
  // [teslim edilen, kalan, karar bekleyen, yerine bekleyen, aşama]; kalan siparişin iade ucundan okunur.
  const hal = async (s: Siparis, i = 0): Promise<[number, number, number, number, string]> => {
    const [a, x] = [await akis(s), (await iadeler(s)).kalemler.find((k) => k.satirId === s.kalemler[i]!.satirId)];
    const k = a.kalemler.find((y) => y.id === s.kalemler[i]!.satirId)!;
    if (x !== undefined && x.iadeler.some((y) => !y.eski)) assert.equal(k.miktar + (k.iade?.ek ?? 0) - x.giden, x.kalan - x.fazla, 'akış ile sipariş aynı kalanı okur');
    return [k.sevkEdilen, x?.kalan ?? k.miktar - k.sevkEdilen, k.iade?.bekleyen ?? 0, k.iade?.yerineBekleyen ?? 0, a.asama];
  };
  // 12'lik sipariş: 7 gitti, 2 döndü.
  const yediGittiIkiDondu = async (ek: Parameters<typeof stokluSiparis>[2] = {}, miktar = '2') => {
    const s = await stokluSiparis('12', '40', ek);
    const ilk = await gonder(s, '7');
    const i = await iadeAl(s, [{ sevk: ilk.sevk, miktar }]);
    return { s, ilk, belge: i.belge, satir: i.satirlar[0]! };
  };
  const gkkHatali = (satir: number, adet: string) => istek('POST', `/kalite-merkezi/giris/${satir}/gkk`, { kabul: '0', hatali: adet });
  const geriGonder = async (satir: number, miktar: string) => {
    tamam(await istek('POST', `/kalite-merkezi/giris/${satir}/iade-karari`, { satirlar: [{ karar: 'geri_gonder', miktar, not: 'ORN gerekçe', irsaliyeNo: 'ORN-IRS-GERI' }], ciddiyet: 'Majör' }));
  };
  const isler = (s: Siparis) => o().sahip.sorgu<{ kapali: boolean; metin: string; kisi: number }>(
    "SELECT karar_sonucu IS NOT NULL AS kapali, metin, kisi_id AS kisi FROM bildirim_kaydi WHERE tekil_anahtar = $1 ORDER BY id", [`siparisler.iade-karari-bekliyor:${String(s.id)}`]);

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_iade');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const rolId = (kod: string) => tek('SELECT id FROM rol WHERE kod = $1', [kod]);
    await ortam.vt.tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: 'Deneme Depocu', kullaniciAdi: 'depocu', parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, await rolId('depo'));
      await rolAl(db, yoneticiId, kisi, await rolId('yonetici'));
    });
    for (const kullaniciAdi of ['yonetici', 'depocu']) {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(g.statusCode, 200, g.body);
      cerezler.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Müşteri Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]);
    projeId = await tek("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.SI', 'Deneme proje', $1) RETURNING id", [yoneticiId]);
    tipId = await tek("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('SI-T', 'Deneme tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    await malKabulAlaniCiz(ortam.vt);
    await tek("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('K1, T4: kararsız iade siparişi tamam yaptırmaz; kapanış eksiği yazar ve listenin aşaması aynıdır', async () => {
    const { s } = await yediGittiIkiDondu();
    assert.deepEqual(await hal(s), [7, 5, 2, 0, 'kismi-sevk']);
    await gonder(s, '5');
    assert.deepEqual(await hal(s), [12, 0, 2, 0, 'kismi-sevk'], 'adet doldu ama iade kararı bekliyor');
    assert.ok((await akis(s)).kapanisEksikleri.includes('Kalem 1: 2 adet iade için karar verilmedi.'), JSON.stringify((await akis(s)).kapanisEksikleri));
    const [liste] = tamam(await istek<SiparisAsamalariCevabi>('GET', `/akis/siparis-asamalari?idler=${s.id}`)).asamalar;
    assert.deepEqual([liste?.asama, liste?.kalemler?.[0]?.iade?.bekleyen], ['kismi-sevk', 2]);
    const f = sorulan(await cikis(await kalemYaz(s, '2')));
    assert.deepEqual(f.map((x) => [x.fazla, x.iadeYerine, x.bekleyenIade]), [[2, undefined, 2]], 'kararsız iadede fazla sorusu bugünkü gibi çıkar ve iadeyi söyler');
  });

  test('K2, K16c, T1a, T2: "gönderilecek" kalanı büyütür, sevk adayı açılır ve fazla sorusu çıkmadan tamamlanır', async () => {
    const { s, satir } = await yediGittiIkiDondu();
    assert.deepEqual(await adaylar(s), [['aday', 5]]);
    await karar(s, satir, '2', '0');
    assert.deepEqual(await hal(s), [7, 7, 0, 2, 'kismi-sevk']);
    assert.deepEqual(await adaylar(s), [['aday', 7]]);
    assert.deepEqual((await akis(s)).kapanisEksikleri.filter((x) => x.startsWith('Kalem')), ['Kalem 1: teslim edilen 7 / 14 (sipariş 12, iade için 2).', 'Kalem 1: 2 adet iadenin yenisi gönderilmedi.']);
    tamam(await cikis(await birak(`siparis:${s.kalemler[0]!.satirId}`)));
    assert.deepEqual(await hal(s), [14, 0, 0, 0, 'sevk-tamam']);
    assert.deepEqual((await akis(s)).kapanisEksikleri.filter((x) => x.startsWith('Kalem')), []);
    assert.deepEqual(await adaylar(s), []);
    const faturada = tamam(await istek<SatisSevkleriCevabi>('GET', `/finans/satis-sevkleri?siparisId=${s.id}`)).sevkler;
    assert.deepEqual(faturada.map((x) => [Number(x.adet), x.iadeYerine]), [[7, undefined], [7, 2]], 'faturada yerine giden adet yazar');
    const f = sorulan(await cikis(await kalemYaz(s, '1')));
    assert.deepEqual(f.map((x) => [x.siparis, x.iadeYerine, x.fazla]), [[12, 2, 1]]);

    // Tamamı gitmiş "Stoktan" kalem: karar verilmeden kalanı yoktur, verilince 2 adet için açılır.
    const t = await stokluSiparis('5', '20');
    const g = await gonder(t, '5');
    const i = await iadeAl(t, [{ sevk: g.sevk, miktar: '2' }]);
    assert.deepEqual(await adaylar(t), []);
    await karar(t, i.satirlar[0]!, '2', '0');
    tamam(await cikis(await birak(`siparis:${t.kalemler[0]!.satirId}`)));
    assert.deepEqual(await hal(t), [7, 0, 0, 0, 'sevk-tamam']);
  });

  test('K3, K4, K8: gönderilmeyecek adet kalanı büyütmez, bölünen karar yalnız gönderilecek kısmı ekler, fazla gönderilmişti sipariş dışıdır', async () => {
    const a = await yediGittiIkiDondu();
    await karar(a.s, a.satir, '0', '2');
    assert.deepEqual(await hal(a.s), [7, 5, 0, 0, 'kismi-sevk']);
    await gonder(a.s, '5');
    assert.deepEqual(await hal(a.s), [12, 0, 0, 0, 'sevk-tamam']);
    const b = await yediGittiIkiDondu();
    await karar(b.s, b.satir, '1', '1');
    assert.deepEqual(await hal(b.s), [7, 6, 0, 1, 'kismi-sevk']);
    const c = await stokluSiparis('12', '40');
    const k = await kalemYaz(c, '13');
    const g = tamam(await cikis(k, { fazlaOnayi: sorulan(await cikis(k)).map((f) => ({ satirId: f.satirId, takvimId: f.takvimId, fazla: f.fazla })) }));
    const i = await iadeAl(c, [{ sevk: g.hareketIdler[0]!, miktar: '2' }], 'yanlis_fazla');
    await karar(c, i.satirlar[0]!, '1', '1', { neden: 'fazla_gonderilmisti' });
    assert.deepEqual(await hal(c), [13, 1, 0, 1, 'kismi-sevk']);
  });

  test('K5, K5a, K5c, K5d, K5e, T6: müşteriye geri gönderilen iade kararı düşürür; iş bir kez açılır ve kendiliğinden kapanır', async () => {
    const a = await yediGittiIkiDondu();
    assert.deepEqual((await isler(a.s)).map((x) => [x.kapali, x.kisi, x.metin]), [[false, yonetici.id, 'Kalem 1: 2 adet iade geldi. Yenisi gönderilecek mi?']]);
    tamam(await gkkHatali(a.satir, '2'));
    await geriGonder(a.satir, '1');
    assert.deepEqual([await hal(a.s), (await isler(a.s)).map((x) => x.kapali)], [[7, 5, 1, 0, 'kismi-sevk'], [false]]);
    assert.deepEqual(ret(await kararGonder(a.s, a.satir, '2', '0')), [400, 'Toplam, dönen 1 adet iadeyi aşamaz.']);
    await geriGonder(a.satir, '1');
    assert.deepEqual([await hal(a.s), (await isler(a.s)).map((x) => x.kapali)], [[7, 5, 0, 0, 'kismi-sevk'], [true]]);
    assert.equal((await kararGonder(a.s, a.satir, '1', '0')).durum, 400);

    const b = await yediGittiIkiDondu();
    await karar(b.s, b.satir, '2', '0');
    assert.deepEqual((await isler(b.s)).map((x) => x.kapali), [true], 'karar verilince iş kapanır');
    tamam(await gkkHatali(b.satir, '2'));
    await o().sahip.sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ('siparisler.iade-yerine-gonderim-dustu', true) ON CONFLICT (tur) DO UPDATE SET acik = true");
    const acan = await tek("SELECT id FROM kisi WHERE kullanici_adi = 'depocu'");
    await o().sahip.sorgu('UPDATE siparisler_siparis SET olusturan_id = $2 WHERE id = $1', [b.s.id, acan]);
    await geriGonder(b.satir, '1');
    assert.deepEqual(await o().sahip.sorgu("SELECT kisi_id AS kisi, metin FROM bildirim_kaydi WHERE tur = 'siparisler.iade-yerine-gonderim-dustu'"),
      [{ kisi: acan, metin: 'Kalem 1: 1 adet için yenisi artık beklenmiyor.' }], 'kararı düşen siparişi açan haber alır');
    assert.deepEqual(await hal(b.s), [7, 6, 0, 1, 'kismi-sevk']);
    await gonder(b.s, '6');
    await geriGonder(b.satir, '1');
    assert.deepEqual([await hal(b.s), (await iadeler(b.s)).kalemler[0]!.fazla], [[13, 0, 0, 0, 'sevk-tamam'], 1], 'yenisi gittikten sonra geri gönderilen fazla görünür');

    const c = await yediGittiIkiDondu();
    await karar(c.s, c.satir, '0', '2');
    tamam(await gkkHatali(c.satir, '2'));
    await geriGonder(c.satir, '1');
    assert.deepEqual(await hal(c.s), [7, 5, 0, 0, 'kismi-sevk']);
  });

  test('K9, K27: iade belgesi düzeltilince karar yeni satırlara taşınır ve yeni adede iner; belge iptal edilince iade kalkar', async () => {
    const { s, ilk, belge, satir } = await yediGittiIkiDondu();
    await karar(s, satir, '2', '0');
    const duzelt = (id: number, miktarlar: readonly string[]) => istek<{ belge: { id: number } }>('POST', `/stok/mal-kabuller/${id}/duzelt`, {
      satirlar: miktarlar.map((miktar) => ({ malzemeId: s.kalemler[0]!.malzemeNo, miktar, iade: { neden: 'hatali', sevkHareketId: ilk.sevk } })),
    });
    const d = tamam(await duzelt(belge, ['1']));
    assert.deepEqual(await hal(s), [7, 6, 0, 1, 'kismi-sevk']);
    const e = tamam(await duzelt(d.belge.id, ['1', '1']));
    assert.deepEqual(await hal(s), [7, 6, 1, 1, 'kismi-sevk'], 'sığan karar bir satırda, öteki satır karar bekler');
    assert.deepEqual((await isler(s)).map((x) => x.kapali), [true, false]);
    tamam(await duzelt(e.belge.id, []));
    assert.deepEqual([await hal(s), (await iadeler(s)).kalemler, (await isler(s)).map((x) => x.kapali)], [[7, 5, 0, 0, 'kismi-sevk'], [], [true, true]]);
  });

  test('K10, K9: karar artınca ve belge düzeltilince önceden giden yerine sayılmaya devam eder', async () => {
    const { s, ilk, belge, satir } = await yediGittiIkiDondu();
    await karar(s, satir, '1', '1');
    await gonder(s, '1');
    assert.deepEqual(await hal(s), [8, 5, 0, 0, 'kismi-sevk']);
    await karar(s, satir, '2', '0');
    assert.deepEqual(await hal(s), [8, 6, 0, 1, 'kismi-sevk'], 'giden 1 ilk karardan beri iadenin yerinedir');
    tamam(await istek('POST', `/stok/mal-kabuller/${belge}/duzelt`, { satirlar: [{ malzemeId: s.kalemler[0]!.malzemeNo, miktar: '2', iade: { neden: 'hatali', sevkHareketId: ilk.sevk } }] }));
    assert.deepEqual(await hal(s), [8, 6, 0, 1, 'kismi-sevk'], 'düzeltme başlangıcı sıfırlamaz');
  });

  test('T1a: depo ayırması ve yeni işe serbest stok yerine gidecek adedi görür, gidince bırakır', async () => {
    const { s, satir } = await yediGittiIkiDondu();
    const ayrilan = async () => (await o().vt.tx((db) => siparisSatirininAyirmasi(db, s.kalemler[0]!.satirId))).acik;
    await karar(s, satir, '2', '0');
    assert.equal(await ayrilan(), 7);
    await karar(s, satir, '1', '1');
    assert.equal(await ayrilan(), 6);

    // Üretilen kalem: 12 istendi, 7 üretilip gitti, 2 döndü. Kalan 5 üretilmedi, raftan beklenmez.
    const m = await kart('mamul');
    const u = await siparisAc([{ malzemeNo: m, miktar: '12', karsilama: 'uret' }]);
    const emirId = await bitenEmir(u, 7);
    await rafaKoy(m, '10');
    const sevk = tamam(await cikis(await birak(`urun:${emirId}`))).hareketIdler[0]!;
    const i = await iadeAl(u, [{ sevk, miktar: '2' }]);
    const bekleyen = async () => (await o().vt.tx((db) => yeniIseSerbest(db, [m], {}))).get(m)!.bekleyen;
    assert.equal(await bekleyen(), 0);
    await karar(u, i.satirlar[0]!, '2', '0');
    assert.equal(await bekleyen(), 2);
    tamam(await cikis(await birak(`siparis:${u.kalemler[0]!.satirId}`)));
    assert.deepEqual([await hal(u), await bekleyen()], [[9, 5, 0, 0, 'kismi-sevk'], 0], 'yenisi gidince raftan beklenmez');
  });

  test('K24: siparişin adedi gitse de yenisi gitmeyen iade varken hurdalı biten emir "Bekleyen işler"de kalır', async () => {
    const m = await kart('mamul');
    const s = await siparisAc([{ malzemeNo: m, miktar: '10', karsilama: 'uret' }]);
    const emirId = await bitenEmir(s, 10, 2);
    const eksikte = async () => tamam(await istek<{ isler: { tur: string; adet: number; emir: { id: number } }[] }>('GET', '/adimli-emirler/bekleyen-isler')).isler.filter((x) => x.emir.id === emirId).map((x) => [x.tur, x.adet]);
    assert.deepEqual(await eksikte(), [['telafi', 2]]);
    await rafaKoy(m, '4');
    const sevk = tamam(await cikis(await birak(`urun:${emirId}`))).hareketIdler[0]!;
    assert.deepEqual(await eksikte(), [], 'sipariş dolunca iş kalkar');
    const i = await iadeAl(s, [{ sevk, miktar: '2' }]);
    assert.deepEqual(await eksikte(), []);
    await karar(s, i.satirlar[0]!, '2', '0');
    assert.deepEqual(await eksikte(), [['telafi', 2]]);
    tamam(await cikis(await birak(`siparis:${s.kalemler[0]!.satirId}`)));
    assert.deepEqual(await eksikte(), []);
  });

  test('K10, K10a, K20a: karar değişir, yalnız fazla doğuran değişiklik sorulur; görülmeden değişen karar 409', async () => {
    const { s, satir } = await yediGittiIkiDondu();
    await karar(s, satir, '2', '0');
    await gonder(s, '7');
    const r = await kararGonder(s, satir, '0', '2');
    assert.deepEqual([r.durum, r.govde.kod, r.govde.ayrinti, r.govde.mesaj], [409, 'ONAY_GEREKLI', { iadeFazlasi: 2 }, 'Bu kararla 2 adet fazla görünecek: siparişten çok gönderilmiş olacak.']);
    assert.equal((await iadesi(s, satir))!.kararlar.length, 1, 'onaysız karar yazılmaz');
    await karar(s, satir, '0', '2', { gorulenFazla: 2 });
    assert.deepEqual([(await iadeler(s)).kalemler[0]!.fazla, (await iadesi(s, satir))!.kararlar.map((k) => k.gonderilecek)], [2, [0, 2]]);
    assert.equal((await kararGonder(s, satir, '2', '0', { sonKararId: null })).durum, 409);

    const t = await yediGittiIkiDondu();
    await karar(t.s, t.satir, '2', '0');
    await gonder(t.s, '5');
    assert.deepEqual(await hal(t.s), [12, 2, 0, 0, 'kismi-sevk'], 'karardan sonra giden önce iadenin yerinedir, sipariş kalanı 2');
    await karar(t.s, t.satir, '0', '2');
    assert.deepEqual(await hal(t.s), [12, 0, 0, 0, 'sevk-tamam'], 'fazla doğurmayan değişiklik sormaz');
  });

  test('K12, K12a, K17, K22: sevk geri alınınca kalan artar; adet alt sınırı ve teslim performansı yerine gideni saymaz', async () => {
    const { s, ilk, satir } = await yediGittiIkiDondu();
    await karar(s, satir, '2', '0');
    const son = await gonder(s, '7');
    assert.equal((await istek('POST', `/stok/depo-sevk/${ilk.kalemId}/geri-al`)).durum, 409, 'iadesi olan sevk geri alınmaz');
    tamam(await istek('POST', `/stok/depo-sevk/${son.kalemId}/geri-al`));
    assert.deepEqual((await hal(s)).slice(1, 4), [7, 0, 2]);
    tamam(await cikis(son.kalemId));
    const adetYaz = async (miktar: string) => {
      const x = tamam(await istek<SiparisAyrintisi>('GET', `/siparisler/${s.id}`));
      const govde = {
        firmaId: x.firmaId, musteriSiparisNo: x.musteriSiparisNo, siparisTarihi: x.siparisTarihi, termin: x.termin, paraBirimi: x.paraBirimi, kdvOrani: x.kdvOrani, odemeKosulu: x.odemeKosulu, aciklama: x.aciklama,
        cezaOraniGun: x.cezaOraniGun, cezaTavaniOrani: x.cezaTavaniOrani, odemeVadesiGun: x.odemeVadesiGun, surum: x.surum, gerekce: 'ORN müşteri değiştirdi',
        satirlar: x.satirlar.map((k) => ({ id: k.id, malzemeNo: k.malzemeNo, miktar, birimFiyat: k.birimFiyat, termin: null, aciklama: k.aciklama, karsilama: k.karsilama, siparisBirimiId: null, partiler: [] })),
      };
      const r = await istek('POST', `/siparisler/${s.id}/yeni-surum`, govde);
      return r.govde.kod !== 'ONAY_GEREKLI' ? r : istek('POST', `/siparisler/${s.id}/yeni-surum`, { ...govde, adetOnayi: adetEtkisiSemasi.parse(r.govde.ayrinti?.adetEtkisi).ozet });
    };
    assert.equal((await adetYaz('11')).durum, 409, 'siparişin kendi giden adedinin (12) altına inilmez');
    tamam(await adetYaz('13'));
    assert.deepEqual((await hal(s)).slice(0, 2), [14, 1]);
    const p = await teslimPerformansi(o().sahip, { baslangic: gun(-1), bitis: gun(10), firmaId });
    assert.deepEqual(p.satirlar.filter((x) => x.belgeId === s.id).map((x) => Number(x.teslimEdilen)), [12], 'yerine giden teslim performansına girmez');
  });

  test('K14, K15, K28, K19: iki kalemin iadesi kendi kalemine, takvimli kalemde geldiği teslim satırına gider; ondalıklı birim doğru', async () => {
    const [m1, m2] = [await kart(), await kart('ticari_mal', 'kg')];
    await rafaKoy(m1, '20');
    await rafaKoy(m2, '20');
    const s = await siparisAc([{ malzemeNo: m1, miktar: '9', takvim: ['4', '5'] }, { malzemeNo: m2, miktar: '2.5' }]);
    const a = await gonder(s, '4', { takvim: 0 });
    const b = await gonder(s, '2.5', { kalem: 1 });
    const i = await iadeAl(s, [{ sevk: a.sevk, miktar: '1' }, { sevk: b.sevk, miktar: '1.25', kalem: 1 }]);
    assert.deepEqual((await isler(s)).map((x) => x.metin), ['Kalem 1: 1 adet iade geldi; Kalem 2: 1,25 kg iade geldi. Yenisi gönderilecek mi?']);
    assert.equal((await iadesi(s, i.satirlar[0]!))!.teslimSira, 1);
    assert.equal((await kararGonder(s, i.satirlar[0]!, '0.5', '0')).durum, 400, 'adetle sayılan üründe kesir yok');
    await karar(s, i.satirlar[0]!, '1', '0');
    await karar(s, i.satirlar[1]!, '0.75', '0.5');
    assert.deepEqual((await adaylar(s)).map((x) => x[1]).sort(), [0.75, 1, 5]);
    // İkinci teslim satırı dolmadan birincinin yenisi gider: iki satırın sınırı ayrıdır.
    tamam(await cikis(await kalemYaz(s, '1', { takvim: 0 })));
    assert.equal(sorulan(await cikis(await kalemYaz(s, '6', { takvim: 1 })))[0]!.fazla, 1);
    assert.deepEqual(await hal(s, 1), [2.5, 0.75, 0, 0.75, 'kismi-sevk']);
  });

  test('K13, K16, K21, T5: sevki bilinmeyen iade siparişte görünmez; kapalı siparişte yenisi gönderilmez; yetkisiz karar veremez', async () => {
    const s = await stokluSiparis('5', '20');
    const g = await gonder(s, '5');
    tamam(await istek('POST', '/stok/mal-kabul', { tur: 'iade', irsaliyeNo: 'ORN-IRS-2', musteriFirmaId: firmaId, satirlar: [{ malzemeId: s.kalemler[0]!.malzemeNo, miktar: '1', iade: { neden: 'hatali', sevkHareketId: null, aciklama: 'ORN etiketsiz' } }] }));
    assert.deepEqual([(await iadeler(s)).kalemler, await isler(s)], [[], []]);
    await o().sahip.sorgu("UPDATE siparisler_siparis SET durum = 'kapandi' WHERE id = $1", [s.id]);
    const i = await iadeAl(s, [{ sevk: g.sevk, miktar: '1' }]);
    assert.equal((await iadeler(s)).gonderilebilir, false);
    assert.equal((await isler(s)).length, 1);
    assert.deepEqual(ret(await kararGonder(s, i.satirlar[0]!, '1', '0')), [400, 'Sipariş kapalı; yenisi için yeni sipariş açın.']);
    assert.equal((await kararGonder(s, i.satirlar[0]!, '0', '1', { neden: 'ayri_siparis' }, 'depocu')).durum, 403);
    await karar(s, i.satirlar[0]!, '0', '1', { neden: 'ayri_siparis' });
    assert.deepEqual([(await akis(s)).asama, (await isler(s)).map((x) => x.kapali), await adaylar(s)], ['kapandi', [true], []]);
    const baska = await yediGittiIkiDondu();
    assert.equal((await kararGonder(s, baska.satir, '1', '0')).durum, 404, 'başka siparişin iadesi');
  });

  test('K23a: göçten önce alınmış iade durumu, kalanı ve işi değiştirmez; karar verilince sayılır', async () => {
    const { s, satir } = await yediGittiIkiDondu();
    const esik = (sql: string) => o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE siparisler_iade_esigi DISABLE TRIGGER USER');
      await db.sorgu(`UPDATE siparisler_iade_esigi SET an = ${sql}`);
      await db.sorgu('ALTER TABLE siparisler_iade_esigi ENABLE TRIGGER USER');
    });
    await esik('now()');
    try {
      assert.equal((await iadesi(s, satir))!.eski, true);
      assert.deepEqual([(await akis(s)).kalemler[0]!.iade?.bekleyen ?? 0, await adaylar(s)], [0, [['aday', 5]]]);
      await gonder(s, '5');
      assert.equal((await akis(s)).asama, 'sevk-tamam');
      await karar(s, satir, '2', '0');
      assert.deepEqual(await hal(s), [12, 2, 0, 2, 'kismi-sevk']);
    } finally {
      await esik("'2020-01-01'");
    }
  });

  // Başlamış, `adet` kadarı sayılıp bitmiş, sipariş kalemine bağlı emir.
  const bitenEmir = async (s: Siparis, adet: number, hurda = 0): Promise<number> => {
    sayac += 1;
    const malzemeNo = s.kalemler[0]!.malzemeNo;
    const im = await tek('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`SIM${sayac}`, 'Deneme Merkezi']);
    const ist = await tek('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`SII${sayac}`, `Deneme İstasyonu ${sayac}`, im]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = await tek('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SIK${sayac}`, 'Tezgah', ist]);
    const revizyon = await tek("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id", [malzemeNo, yonetici.id]);
    const { uretimEmriId: id } = await o().vt.tx((db) => uretimEmriAc(db, yonetici, {
      projeId, malzemeNo, adet: adet + hurda, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: [{
        bilesenler: [], sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [id, s.kalemler[0]!.satirId]);
    await o().vt.tx((db) => emirBaslat(db, yonetici, id));
    await o().vt.tx((db) => emirSayim(db, yonetici, id, sayimGovdesi.parse({ tur: 'saglam', adet })));
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yonetici.id, id, 'onay'));
    if (hurda > 0) {
      const hurdaNedeniId = await tek("SELECT id FROM hurda_nedeni WHERE aktif ORDER BY id LIMIT 1");
      await o().vt.tx((db) => emirSayim(db, yonetici, id, { tur: 'hurda', adet: hurda, hurdaNedeniId }));
    }
    await o().vt.tx((db) => emirBitir(db, yonetici, id));
    return id;
  };

  test('K16b, K16d, K16e, K24, T1b: üretilen kalemin iadesi emrin sayacına yazılmadan doğrudan siparişten gider; emrin kalanı ayrı durur', async () => {
    const m = await kart('mamul');
    const s = await siparisAc([{ malzemeNo: m, miktar: '12', karsilama: 'uret' }]);
    const emirId = await bitenEmir(s, 12);
    await rafaKoy(m, '5');
    const ilk = await birak(`urun:${emirId}`);
    const sevk = tamam(await cikis(ilk, { adet: 7 })).hareketIdler[0]!;
    const i = await iadeAl(s, [{ sevk, miktar: '2' }]);
    assert.deepEqual([await hal(s), await adaylar(s)], [[7, 5, 2, 0, 'kismi-sevk'], []]);
    await karar(s, i.satirlar[0]!, '2', '0');
    assert.deepEqual([await hal(s), await adaylar(s)], [[7, 7, 0, 2, 'kismi-sevk'], [['aday', 2]]]);
    // Emrin kalan 5'i önce gider: 2'si iadenin yerine sayılır ama siparişin 2 adedi hâlâ gidecektir.
    const kalan = await tek("SELECT id FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 AND depo_zamani IS NULL AND kaldirildi IS NULL", [emirId]);
    tamam(await cikis(await birak(`kalem:${kalan}`)));
    assert.deepEqual([await hal(s), await adaylar(s)], [[12, 2, 0, 0, 'kismi-sevk'], [['aday', 2]]]);
    // Bırakılmış aday siparişin başka değişikliğinde durur; karar azalınca kalkar ve yeni adediyle yeniden aday olur.
    const kalem = await birak(`siparis:${s.kalemler[0]!.satirId}`);
    assert.deepEqual(await adaylar(s), [['kalem', 2]]);
    await karar(s, i.satirlar[0]!, '2', '0');
    assert.deepEqual(await adaylar(s), [['kalem', 2]]);
    await karar(s, i.satirlar[0]!, '1', '1');
    assert.deepEqual(await adaylar(s), [['aday', 1]]);
    assert.notEqual((await cikis(kalem)).durum, 200, 'kaldırılmış kalem çıkmaz');
    await karar(s, i.satirlar[0]!, '2', '0');
    tamam(await cikis(await birak(`siparis:${s.kalemler[0]!.satirId}`)));
    assert.deepEqual([await hal(s), await adaylar(s)], [[14, 0, 0, 0, 'sevk-tamam'], []]);
    const emrin = await o().sahip.tek<{ n: number }>("SELECT COALESCE(sum(adet), 0)::float8 AS n FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 AND depo_zamani IS NOT NULL", [emirId]);
    assert.equal(emrin!.n, 12, 'yerine giden emrin ürününe yazılmaz');
    // K9: yenisi gittikten sonra iade belgesi iptal edilir; giden unutulmaz, 2 fazla görünür.
    tamam(await istek('POST', `/stok/mal-kabuller/${i.belge}/duzelt`, { satirlar: [] }));
    assert.deepEqual((await akis(s)).kalemler.map((k) => [k.sevkEdilen, k.iade]), [[14, undefined]]);
  });

  test('K20, T1c: aynı anda iki karardan yalnız biri yazılır; karar, iade düzeltmesi, sevk ve geri alma birbirini kilitlemez', async () => {
    const { s, ilk, satir, belge } = await yediGittiIkiDondu();
    const govde = (g: string, n: string) => ({ malKabulSatiriId: satir, gonderilecek: g, gonderilmeyecek: n, neden: n === '0' ? null : 'musteri_istemiyor', aciklama: null, sonKararId: null });
    const iki = await Promise.all([istek('POST', `/siparisler/${s.id}/iade-karari`, govde('2', '0')), istek('POST', `/siparisler/${s.id}/iade-karari`, govde('0', '2'))]);
    assert.deepEqual(iki.map((r) => r.durum).sort(), [200, 409]);
    const son = await gonder(s, '3');
    const k = await kalemYaz(s, '2');
    const l = await Promise.all([
      kararGonder(s, satir, '1', '1'), cikis(k), istek('POST', `/stok/depo-sevk/${son.kalemId}/geri-al`),
      istek('POST', `/stok/mal-kabuller/${belge}/duzelt`, { satirlar: [{ malzemeId: s.kalemler[0]!.malzemeNo, miktar: '1', iade: { neden: 'hatali', sevkHareketId: ilk.sevk } }] }),
    ]);
    assert.deepEqual(l.slice(1).map((r) => r.durum), [200, 200, 200], JSON.stringify(l.map((r) => r.govde)));
    assert.ok([200, 404].includes(l[0]!.durum), JSON.stringify(l[0]!.govde));
    const x = (await iadeler(s)).kalemler[0]!;
    assert.deepEqual([x.donen, x.giden, x.bekleyen + x.gonderilecek + x.iadeler.reduce((t, y) => t + y.gonderilmeyecek, 0)], [1, 9, 1], 'toplam aşılmaz, karar kaybolmaz');
    // Karar satış satırında bekler: kilit başkasındayken yazılmaz.
    let bitti = false;
    let bekleyen: Promise<unknown> | undefined;
    await o().vt.tx(async (db) => {
      await siparisSatirlariniKilitle(db, yonetici, s.id, [s.kalemler[0]!.satirId]);
      bekleyen = kararGonder(s, x.iadeler[0]!.malKabulSatiriId, '1', '0').then((r) => { bitti = true; return r; });
      await new Promise((c) => { setTimeout(c, 300); });
      assert.equal(bitti, false);
    });
    await bekleyen;
    // İade düzeltmesi de satış satırından başlar: beklerken sevk çıkışını tutmaz, depo çıkışıyla kilitlenmez.
    const son2 = (await iadeler(s)).kalemler[0]!.iadeler[0]!;
    let duzeltme: ReturnType<typeof istek> | undefined;
    await o().vt.tx(async (db) => {
      await siparisSatirlariniKilitle(db, yonetici, s.id, [s.kalemler[0]!.satirId]);
      duzeltme = istek('POST', `/stok/mal-kabuller/${son2.malKabulId}/duzelt`, { satirlar: [{ malzemeId: s.kalemler[0]!.malzemeNo, miktar: '2', iade: { neden: 'hatali', sevkHareketId: ilk.sevk } }] });
      await new Promise((c) => { setTimeout(c, 500); });
      await db.sorgu('SELECT 1 FROM stok_hareketi WHERE id = $1 FOR UPDATE NOWAIT', [ilk.sevk]);
    });
    tamam(await duzeltme!);
  });
});
