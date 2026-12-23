import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KmGirisBekleyenCevabi, KmGirisKayitlariCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { FazlaAyrintisiCevabi } from '#paylasilan/sozlesme/fazla.ts';
import type { AcilisCevabi, OnTalepleriCevabi, SiparisFasonu, SiparisTakibiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { AcikSiparisSatirlariCevabi, FasonIsleriCevabi, IslerCevabi, IsMalzemeleriCevabi, IsSatiri, KaliteDurumu, MalKabulCevabi, ParcaHazirlaCevabi, SiparisBagiBekleyenlerCevabi, TeslimCevabi, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { DisFirmalarCevabi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import { sayimGovdesi, type AdimliEmirCevabi, type KapanisCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirNolari, dieAc, emirBaslat, emirBitir, emirSayim, fasonGonderimleri, kararliSayimiSonuclandir, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, disFirmalar, fasonEksikGonderimSayisi, uretimGirisi } from './servis.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { FASON_GONDERIMI } from './sorgular.ts';
import { PARCA_ARTIK_YOK, FASON_DONUS_KARANTINA, FASON_ISI_SIPARISTEN_FARKLI, FASON_DONUS_PARCA_GITMEDI, FASON_DONUS_HEPSI_DONDU, FASON_DONUS_YETKI_DISI, SIPARIS_BAGI_BEKLEMIYOR, SIPARIS_BAGI_FIRMA_FARKLI, SIPARIS_BAGI_HIZMET_DEGIL } from './kurallar.ts';
import { testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { FASON_GIDIS_ASIMI, FASON_SIRASI_DEGIL, GIDIS_FIRMASI_DOLU, GIDIS_FIRMASI_ISARET_YETKISI, GIDIS_FIRMASI_ISARETSIZ } from '../uretim-emirleri/disari.ts';
import { alimYansit, fasonGidisDurumlari } from '../sevkiyat/disari.ts';
import { emirlerinMalzemeFisleri, karantinadanBirak, malzemeFisiDegisiklikleri, partiKaliteDurumuYap } from './disari.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';

// 4298: bu dosya geçiş öncesi (eski kontrol modelli) emrin davranışını sınar; yeni emir 'rota' açılır.
testAcilisKontrolModeli('eski');

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// Kart #1310: biten emrin ürünü bekleme listesine düşer; fasona gönderim firmanın noktasına teslimat işi açar, noktası yoksa listede bekler.
// Kart #1310: fasona gönderimde stok iki adımda yürür (Yolda, sonra firma). 1205: dönüş tek adetle karantinaya karar bekliyor girer.
describe('stok fason iki adım (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  let tipId = 0;
  let urunNo = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  // Emrin kaynak rotası gerçek bir revizyon olmalı; iptal durumunda açılır ki testin kendi rotasıyla tekil dizinlere çarpmasın.
  const revizyonlar = new Map<number, Promise<number>>();
  const revizyon = (malzemeNo: number): Promise<number> => {
    let id = revizyonlar.get(malzemeNo);
    if (!id) {
      id = o().sahip.tek<{ id: number }>(
        `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
         SELECT k.no, CASE WHEN k.tur = 'mamul' THEN 'mamul' ELSE 'yarimamul' END, 'ZZ', 'iptal', p.id, p.id, now()
           FROM malzeme_katalog_karti k, (SELECT min(id) AS id FROM kisi) p WHERE k.no = $1 RETURNING id`, [malzemeNo]).then((r) => r!.id);
      revizyonlar.set(malzemeNo, id);
    }
    return id;
  };

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function makineKur(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`SFM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`SFI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]);
    // UE20: iş başlatan test kişileri bu istasyonda yetkindir.
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SFK${sayac}`, 'Tezgah', ist?.id]);
    if (!m) throw new Error('makine kurulamadı');
    return m.id;
  }
  async function fasonFirmaKur(noktali: boolean): Promise<{ firmaId: number; noktaId: number | null }> {
    sayac += 1;
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason ${sayac}`, yoneticiId]))!.id;
    if (!noktali) return { firmaId, noktaId: null };
    const nokta = await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2) RETURNING id", [`Fason Noktası ${sayac}`, firmaId]);
    return { firmaId, noktaId: nokta!.id };
  }

  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak'], bilesenler: IsEmriGirdisi['bilesenler'] = []): IsEmriGirdisi => ({
    bilesenler,
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak,
    ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1',
    terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const kullanici = (ad: string): Kullanici => kullanicilar.get(ad)!;
  // 327 a: ilk parça onaylanana kadar sağlam sayım karar bekler; fasona gidecek adet onaydan sonra sayılır.
  const ilkParcaOnay = (id: number) => o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
  // Terminal komutlarının HTTP ucu yok (238 H3): terminal onları Arkon üzerinden uretim-emirleri/disari.ts ile yapar.
  const terminal = async (id: number, yol: string, govde?: unknown): Promise<Cevap<{ mesaj?: string }>> => {
    const k = kullanicilar.get('operator')!;
    const komut = yol.replace(/^\//, '');
    try {
      await o().vt.tx((db) => {
        if (komut === 'baslat') return emirBaslat(db, k, id);
        if (komut === 'bitir') return emirBitir(db, k, id, (govde as { saglamAdet?: number } | undefined)?.saglamAdet);
        if (komut === 'sayim') return emirSayim(db, k, id, sayimGovdesi.parse(govde));
        throw new Error(`bilinmeyen komut ${yol}`);
      });
      return { durum: 200, govde: {} };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, govde: h.govde() };
      throw h;
    }
  };
  const fason = (id: number, isEmriId: number, yol: string, govde?: unknown) =>
    istek<{ hareketId: number; mesaj?: string }>('depo', 'POST', `/adimli-emirler/${id}/is-emirleri/${isEmriId}/${yol}`, govde);

  before(async () => {
    ortam = await testVeritabaniKur('stok_fason_iki_adim');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.FASON', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['depo', 'depo'], ['kalite', 'kalite'], ['satinalma', 'satin_alma']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('SF-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SF-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sf-dnm-1', 'mamul', 'SF-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sf-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  async function fasonluEmir(firmaId: number) {
    const m1 = await makineKur();
    const m3 = await makineKur();
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
      isEmirleri: [adim(1, { tur: 'makine', id: m1 }), adim(2, { tur: 'fason', id: firmaId }), adim(3, { tur: 'makine', id: m3 })],
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 9 })).durum, 200);
    await ilkParcaOnay(id);
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
    // Girdisiz rotada ara adımın sayımı stok yazmaz; fasona gidecek parça istasyona üretim girişiyle konur.
    const konum = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1]))!.id;
    assert.equal(await bakiye('k.tur', 'istasyon', id), 0, 'ara adım sayımı ürün girmez');
    await o().vt.tx((db) => uretimGirisi(db, yoneticiId, { uretimEmriId: id, malzemeId: urunNo, miktar: '9', konumId: konum }));
    return { id, fasonIsEmriId: isEmriIdleri[1]! };
  }

  // Konum türü ya da koduna göre emrin partisinin bakiyesi (adet).
  const bakiye = async (kosul: string, deger: string | number, emirId: number): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE ${kosul} = $1 AND p.uretim_emri_id = $2`, [deger, emirId]))!.m);
  const durum = (isId: number, d: string, tarih: string) => istek<{ mesaj?: string }>('depo', 'POST', `/sevkiyat/isler/${isId}/durum`, { durum: d, tarih, not: null });

  test('gönderimde parça istasyondan firmanın Yolda konumuna, sevkiyat tesliminde firmaya geçer; geri alınan teslim geri döner; dönüş karantinaya girer', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    assert.equal(await bakiye('k.tur', 'istasyon', e.id), 9, 'üretim girişi istasyonda');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 })).durum, 200);
    assert.equal(await bakiye('k.tur', 'istasyon', e.id), 3);
    assert.equal(await bakiye('k.kod', `YLD-${String(f.firmaId)}`, e.id), 6);
    const yolda = await o().sahip.tek<{ tur: string; firma: number }>('SELECT tur, firma_id AS firma FROM stok_konum WHERE kod = $1', [`YLD-${String(f.firmaId)}`]);
    assert.deepEqual(yolda, { tur: 'yolda', firma: f.firmaId });

    const isId = (await o().sahip.tek<{ id: number }>("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1", [e.id]))!.id;
    const bugun = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
    const teslim = await durum(isId, 'tamamlandi', bugun);
    assert.equal(teslim.durum, 200, JSON.stringify(teslim.govde));
    assert.equal(await bakiye('k.kod', `YLD-${String(f.firmaId)}`, e.id), 0);
    assert.equal(await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), 6);
    assert.equal((await durum(isId, 'havuzda', bugun)).durum, 200);
    assert.equal(await bakiye('k.kod', `YLD-${String(f.firmaId)}`, e.id), 6, 'geri alınan teslim Yolda konumuna döner');
    assert.equal((await durum(isId, 'tamamlandi', bugun)).durum, 200);
    assert.equal(await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), 6);

    // Dönüş mal kabulden: girdisiz rotada emrin ürünü döner; 1205, 1207 c: hurda yazılmaz, dönen karantinaya karar bekliyor girer
    // (kararı GKK verir), dönüş kaydı emre yazılır, kalan firmada durur.
    const sip = await hizmetSiparisi(f.firmaId);
    const krn = await karantina();
    const kabulKonumu = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const eski = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '4', siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId: e.fasonIsEmriId, hurdaAdet: 1 } }] });
    assert.equal(eski.durum, 400, 'mal kabul hurda almaz');
    const kabuleRed = await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId, undefined, kabulKonumu);
    assert.equal(kabuleRed.durum, 400, 'fason dönüşü kabul konumuna girmez');
    assert.equal(kabuleRed.govde.mesaj, FASON_DONUS_KARANTINA);
    // 3990: işe bağlı hizmet sipariş satırına başka işin dönüşü yazılmaz; kendi işiyle yazılır.
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = (SELECT id FROM uretim_emirleri_is_emri WHERE id <> $2 ORDER BY id LIMIT 1) WHERE id = $1', [sip.siparisSatirId, e.fasonIsEmriId]);
    const baskaIs = await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId, undefined, krn);
    assert.deepEqual([baskaIs.durum, baskaIs.govde.mesaj], [400, FASON_ISI_SIPARISTEN_FARKLI]);
    // 3990: bağ yalnız talep kaleminde olsa da açık sipariş satırı işini taşır; denetim de onunla yapılır.
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = NULL WHERE id = $1', [sip.siparisSatirId]);
    await o().sahip.sorgu('UPDATE satin_alma_talep_kalemi k SET is_emri_id = $2 FROM satin_alma_siparis_satiri s WHERE s.id = $1 AND k.talep_id = s.talep_id AND k.id = s.kalem_id', [sip.siparisSatirId, e.fasonIsEmriId]);
    const acik = (await istek<AcikSiparisSatirlariCevabi>('depo', 'GET', '/stok/acik-siparis-satirlari')).govde.satirlar.find((x) => x.id === sip.siparisSatirId);
    assert.equal(acik?.isEmriId, e.fasonIsEmriId, 'kalemdeki bağ satıra düşer');
    const d = await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), await bakiye('k.id', krn, e.id), await bakiye('k.kod', 'KABUL', e.id)], [2, 4, 0]);
    assert.equal(await kaliteli(krn, e.id, 'karar_bekliyor'), 4, 'karantinada karar bekliyor');
    const kayit = (await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?konumId=${String(sip.kutu)}`)).govde.isler.find((x) => x.isEmriId === e.fasonIsEmriId);
    assert.deepEqual([kayit?.donen, kayit?.hurda, kayit?.statulu], [4, 0, false]);
    // 3990: sipariş satırının fason işi kutu beklemeden emriyle okunur; kutu ya da iş verilmezse ya da ikisi birden verilirse 400.
    // Aynı firmada ikinci fason işi: kutu ikisini, iş yalnız kendini verir.
    const e2 = await fasonluEmir(f.firmaId);
    assert.equal((await fason(e2.id, e2.fasonIsEmriId, 'fason-gidis', { adet: 2 })).durum, 200);
    const kutuyla = (await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?konumId=${String(sip.kutu)}`)).govde.isler.map((x) => x.isEmriId);
    assert.deepEqual([kutuyla.includes(e.fasonIsEmriId), kutuyla.includes(e2.fasonIsEmriId)], [true, true]);
    const emirle = (await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?isEmriId=${String(e.fasonIsEmriId)}`)).govde.isler;
    assert.deepEqual(emirle.map((x) => [x.isEmriId, x.donen]), [[e.fasonIsEmriId, 4]]);
    assert.equal((await istek('depo', 'GET', '/stok/fason-isleri')).durum, 400);
    assert.equal((await istek('depo', 'GET', `/stok/fason-isleri?konumId=${String(sip.kutu)}&isEmriId=${String(e.fasonIsEmriId)}`)).durum, 400);
    const fire = await o().sahip.tek<{ m: string | null }>("SELECT sum(miktar)::text AS m FROM stok_hareketi WHERE cikis_nedeni = 'fire' AND uretim_emri_id = $1", [e.id]);
    assert.equal(fire?.m ?? null, null, 'firmadan fire düşülmez');
    // Açık emrin firmadaki parçası eksik sayılmaz.
    const kutu = await istek<{ fasondaEksik: number }>('depo', 'GET', '/stok/is-kutusu');
    assert.equal(kutu.govde.fasondaEksik, 0);
  });

  const disIsler = async (kim: string, firmaId: number) => {
    const c = await istek<DisFirmalarCevabi>(kim, 'GET', '/stok/dis-firmalar');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.firmalar.find((x) => x.firmaId === firmaId)?.isler ?? [];
  };

  test('4707: haritadaki dış iş stok bakiyesini izler (gidecek, yolda, firmada, geri); termin ve gecikme yalnız satın alma okuyana', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    const ozet = async () => (await disIsler('depo', f.firmaId)).map((i) => [i.yer, i.tur, Number(i.miktar), i.uretimEmriId, i.opNo, i.adim, i.birim]);
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e.id]))!.no;
    assert.deepEqual(await ozet(), [['gidecek', 'fason', 9, e.id, 20, 'Adım 2', 'adet']], 'gitmeyen parça firmada sayılmaz');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 })).durum, 200);
    const [yolda, gidecek] = await ozet();
    assert.deepEqual([yolda?.slice(0, 5), gidecek?.slice(0, 5)], [['yolda', 'fason', 6, e.id, 20], ['gidecek', 'fason', 3, e.id, 20]]);
    const isId = (await o().sahip.tek<{ id: number }>("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1 AND is_id IS NOT NULL", [e.id]))!.id;
    const bugun = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
    assert.equal((await durum(isId, 'tamamlandi', bugun)).durum, 200);
    assert.deepEqual((await ozet())[0]?.slice(0, 3), ['firmada', 'fason', 6]);
    assert.equal((await durum(isId, 'havuzda', bugun)).durum, 200);
    assert.deepEqual((await ozet())[0]?.slice(0, 3), ['yolda', 'fason', 6], 'geri alınan teslim yola döner');

    // Gidiş 40 gün önceye çekilir: 5 günlük terminle 35 gün geç. Hareketler değişmez, tetik yalnız bu yazmada kapatılır.
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_fason_hareketi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_emirleri_fason_hareketi SET zaman = zaman - interval '40 days' WHERE is_emri_id = $1", [e.fasonIsEmriId]);
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_fason_hareketi ENABLE TRIGGER USER');
    const depo = (await disIsler('depo', f.firmaId)).find((i) => i.yer === 'yolda');
    assert.deepEqual([depo?.emirNo, depo?.tarih, depo?.gecikme], [emirNo, null, null], 'satin-alma.oku yoksa termin ve gecikme gelmez');
    const termin = (await o().sahip.tek<{ t: string }>("SELECT to_char(current_date - 35, 'YYYY-MM-DD') AS t"))!.t;
    const alimci = (await disIsler('satinalma', f.firmaId)).find((i) => i.yer === 'yolda');
    assert.deepEqual([alimci?.tarih, alimci?.gecikme], [termin, 35]);
  });

  test('4707: aynı tedarikçi partisinde firmadan çıkan emrin payı kapanır, kalan parça içeride olan emrindir', async () => {
    const f = await fasonFirmaKur(false);
    const [a, b] = [await fasonluEmir(f.firmaId), await fasonluEmir(f.firmaId)];
    const id = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
    const konum = await id("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, $1, 'fason', $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`FSN-${String(f.firmaId)}`, f.firmaId]);
    const disari = await id("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, 'depo_zemini' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`DZ-4707-${String(f.firmaId)}`]);
    const parti = await id("INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, acan_kisi_id, lot_no) VALUES ($1, 'ORN-4707', $2, 'ORN-4707') RETURNING id", [urunNo, yoneticiId]);
    const tasi = (kaynak: number, hedef: number, miktar: number, emirId: number) => o().sahip.sorgu(
      `WITH h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, kisi_id, uretim_emri_id, parti_id, parti_secimi, kaynak_kalite_durumu, hedef_kalite_durumu)
         VALUES ('transfer', $1, $2, $3, $4, $5, $6, $7, 'kisi', 'serbest', 'serbest') RETURNING id),
       s AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('transfer', pg_current_xact_id(), $5) RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, s.id FROM h, s`, [urunNo, kaynak, hedef, miktar, yoneticiId, emirId, parti]);
    await tasi(disari, konum, 5, a.id);
    await tasi(konum, disari, 5, a.id);
    await tasi(disari, konum, 4, b.id);
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, 4.5, now())', [urunNo, konum, parti]);
    assert.deepEqual((await disIsler('depo', f.firmaId)).filter((i) => i.yer === 'firmada').map((i) => [i.uretimEmriId, i.miktar]), [[b.id, '4'], [null, '0.5']]);
  });

  test('4707: dış iş okumasının sorgu sayısı fasona gönderilen emir ve firma sayısıyla artmaz', async () => {
    const say = (): Promise<[number, number]> => o().vt.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, {
        get: (h, ad, al) => {
          const d = Reflect.get(h, ad, al) as unknown;
          if (typeof d !== 'function') return d;
          return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        },
      });
      return [(await disFirmalar(sayan, kullanici('depo'))).firmalar.length, n];
    });
    const gonder = async () => {
      const f = await fasonFirmaKur(true);
      const e = await fasonluEmir(f.firmaId);
      assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 })).durum, 200);
    };
    await gonder();
    const [oncekiFirma, oncekiSorgu] = await say();
    for (let i = 0; i < 3; i += 1) await gonder();
    const [firma, sorgu] = await say();
    assert.equal(firma, oncekiFirma + 3);
    assert.equal(sorgu, oncekiSorgu);
  });

  test('noktasız firmaya gönderim de Yolda konumuna geçer; istasyonda parça bulunmasa da gönderim reddedilmez', async () => {
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    // Elle açılmış konum firma konumunun koduyla çakışırsa firma konumu ekli kodla açılır.
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, 'depo_zemini' FROM stok_depo WHERE kod = 'ANA'", [`YLD-${String(f.firmaId)}`]);
    const tam = await istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 6 });
    assert.deepEqual([tam.durum, tam.govde.tasinamayan], [200, 0]);
    assert.equal(await bakiye('k.kod', `YLD-${String(f.firmaId)}-1`, e.id), 6);
    // Sayılandan azı istasyonda: kalan gönderim olan kadarını taşır, eksik Dış operasyonlarda kaydedilir.
    await o().sahip.sorgu(
      `UPDATE stok_bakiye b SET miktar = 1 FROM stok_konum k, stok_parti p
        WHERE k.id = b.konum_id AND p.id = b.parti_id AND k.tur = 'istasyon' AND p.uretim_emri_id = $1`, [e.id]);
    const eksik = await istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 3 });
    assert.deepEqual([eksik.durum, eksik.govde.tasinamayan], [200, 2], '4000: taşınamayan adet gidiş cevabında');
    assert.equal(await bakiye('k.kod', `YLD-${String(f.firmaId)}-1`, e.id), 7, 'olan kadar taşınır');
    assert.equal(await bakiye('k.tur', 'istasyon', e.id), 0);
  });

  // 4000: gönderim istasyonda parça yokken stok taşımadan yazılır (#440); mal kabul dönüşü reddeder ve hangi durum olduğunu söyler.
  // 4657 D4 (Risk k4): istasyonda yetmeyen parça aynı emrin depodaki serbest parçasından alınır; karar bekleyen, başka emrin ve yoldaki teslime
  // ayrılmış parça alınmaz; bulunamayan bugünkü gibi taşınamayan döner. Hareketin kaynağı depo konumudur.
  test('4657 D4: gidiş istasyonda yetmeyeni emrin depodaki serbest parçasından alır; karar bekleyen ve başka emrin parçası kalır', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    const e2 = await fasonluEmir(f.firmaId);
    const zemin = async (kod: string): Promise<number> => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, 'depo_zemini' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [kod]))!.id;
    const a = await zemin(`D4A-${String(e.id)}`);
    const b = await zemin(`D4B-${String(e.id)}`);
    // Emrin 9 parçası: istasyonda 4, A'da 2 karar bekliyor, B'de 3 serbest; ikinci emrin 5 serbest parçası da B'de.
    const parti = async (emirId: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
      `SELECT b.parti_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
        WHERE k.tur = 'istasyon' AND p.uretim_emri_id = $1 AND b.miktar > 0`, [emirId]))!.id;
    const p1 = await parti(e.id);
    const p2 = await parti(e2.id);
    await o().sahip.sorgu("UPDATE stok_bakiye b SET miktar = 4 FROM stok_konum k WHERE k.id = b.konum_id AND k.tur = 'istasyon' AND b.parti_id = $1", [p1]);
    await o().sahip.sorgu("UPDATE stok_bakiye b SET miktar = 4 FROM stok_konum k WHERE k.id = b.konum_id AND k.tur = 'istasyon' AND b.parti_id = $1", [p2]);
    const koy = (konum: number, partiId: number, miktar: number, kalite: string) => o().sahip.sorgu(
      'INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris, statu_id, kalite_durumu) VALUES ($1, $2, $3, $4, now(), NULL, $5)', [urunNo, konum, partiId, miktar, kalite]);
    await koy(a, p1, 2, 'karar_bekliyor');
    await koy(b, p1, 3, 'serbest');
    await koy(b, p2, 5, 'serbest');
    // Test T20: aynı emrin depodaki başka statüdeki parçası ve başka karttaki parçası (emrin partisi) da alınmaz.
    const baskaStatu = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('SF-D4', 'OP 90', 'sf-d4-90', '#2F6FDE', 'HM') RETURNING id"))!.id;
    await o().sahip.sorgu(
      "INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris, statu_id, kalite_durumu) VALUES ($1, $2, $3, 4, now(), $4, 'serbest')", [urunNo, b, p1, baskaStatu]);
    const baskaKart = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sf-dnm-d4', 'yarimamul', 'SF-DNM-', 90, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'sf-dnm-d4', com: { ad: 'Deneme yarı' } }), yoneticiId]))!.no;
    const baskaKartPartisi = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, 'ORN-D4-YM') RETURNING id", [baskaKart, e.id, yoneticiId]))!.id;
    await o().sahip.sorgu(
      "INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris, statu_id, kalite_durumu) VALUES ($1, $2, $3, 4, now(), NULL, 'serbest')", [baskaKart, b, baskaKartPartisi]);
    const g = await istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 });
    assert.deepEqual([g.durum, g.govde.tasinamayan], [200, 2], JSON.stringify(g.govde));
    assert.equal(await bakiye('k.kod', `YLD-${String(f.firmaId)}`, e.id), 7, 'istasyondan 4, depodan 3');
    assert.deepEqual([await bakiye('k.tur', 'istasyon', e.id), await bakiye('k.id', b, e.id), await bakiye('k.id', a, e.id)], [0, 8, 2], 'B\'de yalnız başka statü ve başka kart (4 + 4) kalır; karar bekleyen depoda kalır');
    assert.equal(await bakiye('k.id', b, e2.id), 5, 'başka emrin parçası alınmaz');
    const kalan = async (malzemeId: number, statuId: number | null): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
      'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id IS NOT DISTINCT FROM $3', [b, malzemeId, statuId]))!.m);
    assert.deepEqual([await kalan(urunNo, baskaStatu), await kalan(baskaKart, null)], [4, 4], 'başka statü ve başka kart depoda kalır');
    const h = await o().sahip.tek<{ m: string }>(
      "SELECT sum(miktar)::text AS m FROM stok_hareketi WHERE kaynak_konum_id = $1 AND uretim_emri_id = $2 AND aciklama LIKE $3", [b, e.id, `${FASON_GONDERIMI}%`]);
    assert.equal(Number(h?.m), 3, 'hareketin kaynağı depo konumu');
  });

  test('4685: emrin kendi partisindeki parça depo istasyonunda dururken fasona gider; üretim istasyonundaki parça depodan sayılmaz', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    const parti = (await o().sahip.tek<{ id: number }>(
      `SELECT b.parti_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
        WHERE k.tur = 'istasyon' AND p.uretim_emri_id = $1 AND b.miktar > 0`, [e.id]))!.id;
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE parti_id = $1', [parti]);
    const yer = async (tip: 'depo' | 'talasli', miktar: number): Promise<number> => {
      const makine = await makineKur();
      const ist = (await o().sahip.tek<{ id: number }>('UPDATE istasyon SET tip = $2 WHERE id = (SELECT istasyon_id FROM makine WHERE id = $1) RETURNING id', [makine, tip]))!.id;
      const konum = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [ist]))!.id;
      await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, now())', [urunNo, konum, parti, miktar]);
      return konum;
    };
    const depo = await yer('depo', 6);
    const baska = await yer('talasli', 3);
    const g = await istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 8 });
    assert.deepEqual([g.durum, g.govde.tasinamayan], [200, 2], JSON.stringify(g.govde));
    assert.deepEqual([await bakiye('k.id', depo, e.id), await bakiye('k.id', baska, e.id), await bakiye('k.kod', `YLD-${String(f.firmaId)}`, e.id)], [0, 3, 6]);
  });

  test('parça taşımadan yazılan gönderimin dönüşü nedeniyle reddedilir; hepsi dönmüş işte ayrı ileti', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    await o().sahip.sorgu(
      `DELETE FROM stok_bakiye b USING stok_konum k, stok_parti p
        WHERE k.id = b.konum_id AND p.id = b.parti_id AND k.tur = 'istasyon' AND p.uretim_emri_id = $1`, [e.id]);
    const bos = await istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 3 });
    assert.deepEqual([bos.durum, bos.govde.tasinamayan], [200, 3], 'gönderim reddedilmez; taşınamayan adet döner');
    // Test hat 3 ORTA-1: önceki adımın istasyonunun stok konumu hiç açılmamışsa da taşınamayan adet döner.
    await o().sahip.sorgu("UPDATE stok_konum k SET istasyon_id = NULL, tur = 'depo_zemini' FROM stok_hareketi h WHERE h.hedef_konum_id = k.id AND k.tur = 'istasyon' AND h.uretim_emri_id = $1", [e.id]);
    const konumsuz = await istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 1 });
    assert.deepEqual([konumsuz.durum, konumsuz.govde.tasinamayan], [200, 1]);
    assert.equal(await bakiye('k.kod', `YLD-${String(f.firmaId)}`, e.id), 0, 'stok taşınmadı');
    const sip = await hizmetSiparisi(f.firmaId);
    const krn = await karantina();
    const gitmedi = await fasonKabulu(sip.siparisSatirId, urunNo, 3, e.fasonIsEmriId, undefined, krn);
    assert.deepEqual([gitmedi.durum, gitmedi.govde.mesaj], [400, FASON_DONUS_PARCA_GITMEDI]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman) VALUES ($1, 'donus', 4, 0, $2, now())", [e.fasonIsEmriId, yoneticiId]);
    const dondu = await fasonKabulu(sip.siparisSatirId, urunNo, 3, e.fasonIsEmriId, undefined, krn);
    assert.deepEqual([dondu.durum, dondu.govde.mesaj], [400, FASON_DONUS_HEPSI_DONDU]);
  });

  // 4668 D2 (Risk k4, Test T9-T11): Üretim akışında önceki adım başlamadan gidiş 'fason-sira' elle engelidir; parça önceki adımda sayılmadığı
  // için 4560 aşımı da birlikte çıkar: tek onay, iki defter satırı. Alanı taşımayan istek (Okut, Dış operasyonlar) bugünkü gibi durur; Durdur'da
  // onaylı istek de durur. Sonra önceki adım başlar ve sayılır: 4657 bekçisi sağlamın gidenin altına inmesini reddeder.
  test('4668 D2: önceki adım başlamadan Üretim akışından gidiş uyarıyla geçer; öteki yollar ve Durdur bugünkü gibi; defterde iki satır', async () => {
    const f = await fasonFirmaKur(false);
    const m1 = await makineKur();
    const m3 = await makineKur();
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
      isEmirleri: [adim(1, { tur: 'makine', id: m1 }), adim(2, { tur: 'fason', id: f.firmaId }), adim(3, { tur: 'makine', id: m3 })],
    }));
    const fasonIs = isEmriIdleri[1]!;
    const gidis = (govde: object) => istek<{ mesaj?: string; ayrinti?: { elleEngelleri?: { kod: string; metin: string }[] } }>(
      'depo', 'POST', `/adimli-emirler/${String(id)}/is-emirleri/${String(fasonIs)}/fason-gidis`, govde);
    const kip = (deger: 'durdur' | 'uyar') => o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.elle-engel-fason-sira', $1, $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(deger), yoneticiId]);
    const giden = async () => Number((await o().sahip.tek<{ n: string }>("SELECT COALESCE(sum(adet), 0)::text AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [fasonIs]))!.n);
    const izler = () => o().sahip.sorgu<{ kural: string; kip: string }>('SELECT kural, kip FROM emir_adimi_kural_gecisi WHERE is_emri_id = $1 ORDER BY id', [fasonIs]);

    const alansiz = await gidis({ adet: 3 });
    assert.deepEqual([alansiz.durum, alansiz.govde.mesaj], [409, FASON_SIRASI_DEGIL], 'Okut ve Dış operasyonlar (alansız) bugünkü gibi durur');
    const sor = await gidis({ adet: 3, engelOnayi: false });
    assert.equal(sor.durum, 409);
    assert.deepEqual(sor.govde.ayrinti?.elleEngelleri?.map((x) => x.kod), ['fason-sira', 'fason-gidis-asimi']);
    assert.deepEqual([await giden(), (await izler()).length], [0, 0], 'onaysız istek hiçbir şey yazmaz');
    await kip('durdur');
    const durdur = await gidis({ adet: 3, engelOnayi: true });
    assert.deepEqual([durdur.durum, durdur.govde.mesaj], [409, FASON_SIRASI_DEGIL], 'Durdur onaylı istekte de durur');
    await kip('uyar');
    const onayli = await gidis({ adet: 3, engelOnayi: true });
    assert.equal(onayli.durum, 200, JSON.stringify(onayli.govde));
    // Önceki adım hiç başlamadığı için istasyonunun stok konumu yoktur: gidiş yazılır, parça stokta taşınamaz (4000, eksik sayılır).
    assert.deepEqual([await giden(), (onayli.govde as { tasinamayan?: number }).tasinamayan], [3, 3], 'gidiş yazılır, taşınamayan cevapta');
    assert.deepEqual(await izler(), [{ kural: 'fason-sira', kip: 'elle' }, { kural: 'fason-gidis-asimi', kip: 'elle' }], 'tek onay, iki defter satırı');
    // 4657 k1 bu yolla: önceki adım başlar, 5 sayılır; sağlam gidenin (3) altına inemez.
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 5 })).durum, 200);
    await ilkParcaOnay(id);
    const dus = await terminal(id, 'sayim', { tur: 'saglam', adet: -3 });
    assert.deepEqual([dus.durum, dus.govde.mesaj], [409, 'OP 20 fasonuna 3 parça gitti; önceki adımın sağlamı 3 adedin altına inemez.']);
  });

  // 4668 D1 ortak kurulum: OP 10 makine, OP 20 firması seçilmemiş fason, OP 30 makine; OP 10 başlar, 5 sağlam onaylı sayılır (gidiş açık).
  async function firmasizEmir(): Promise<{ id: number; fasonIs: number }> {
    const m1 = await makineKur();
    const m3 = await makineKur();
    const firmasiz: IsEmriGirdisi = { ...adim(2, null), fasonFirmasiz: true, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 };
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
      isEmirleri: [adim(1, { tur: 'makine', id: m1 }), firmasiz, adim(3, { tur: 'makine', id: m3 })],
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 5 })).durum, 200);
    await ilkParcaOnay(id);
    return { id, fasonIs: isEmriIdleri[1]! };
  }
  const firmaGidisi = async (ad: string, id: number, fasonIs: number, govde: object, istekKimligi = randomUUID()) => {
    const c = await app.inject({
      method: 'POST', url: `/api/adimli-emirler/${String(id)}/is-emirleri/${String(fasonIs)}/fason-gidis`,
      headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: istekKimligi }, payload: govde,
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as { mesaj?: string; ayrinti?: { elleEngelleri?: { kod: string }[] } } };
  };
  const adimFirmasi = async (isEmriId: number) => (await o().sahip.tek<{ f: number | null; bos: boolean }>(
    'SELECT fason_firma_id AS f, fason_firmasiz AS bos FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!;
  const degisimSayisi = async (isEmriId: number) => Number((await o().sahip.tek<{ n: string }>(
    'SELECT count(*)::text AS n FROM uretim_emirleri_uretim_yeri_degisimi WHERE is_emri_id = $1', [isEmriId]))!.n);
  const gidenToplam = async (isEmriId: number) => Number((await o().sahip.tek<{ n: string }>(
    "SELECT COALESCE(sum(adet), 0)::text AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [isEmriId]))!.n);
  const tedarikciKur = async (g: { fason: boolean; tur?: string; aktif?: boolean; ad?: string }) => {
    sayac += 1;
    return (await o().sahip.tek<{ id: number }>(
      'INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason, aktif) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [g.ad ?? `Deneme Tedarik ${sayac}`, g.tur ?? 'tedarikci', yoneticiId, g.fason, g.aktif ?? true]))!.id;
  };
  const firmaIsaretli = async (firmaId: number) => (await o().sahip.tek<{ fason: boolean }>('SELECT fason FROM musteri_tedarikci_firma WHERE id = $1', [firmaId]))!.fason;

  // 4668 D1 (kabul 1, 2, 3, 7; Risk k1-k3; Test T1-T5, T8): Üretim akışında firması seçilmemiş adıma firma ve gidiş tek işlemde yazılır.
  test('4668 D1: firma ve gidiş tek işlemde; değişim kaydı; ret her ikisini geri alır; aynı istek tek gidiş; dolu firma salt okunur', async () => {
    await kisiEkle('mudur4668', 'uretim_muduru');
    const f = await fasonFirmaKur(false);
    const f2 = await fasonFirmaKur(false);
    const { id, fasonIs } = await firmasizEmir();

    const alansiz = await firmaGidisi('planlama_proje', id, fasonIs, { adet: 3, engelOnayi: false });
    assert.deepEqual([alansiz.durum, alansiz.govde.mesaj], [409, 'Bu adımın firması yok. Firmayı bu satırdan seçin.'], 'firmasız gidiş durur, satırdan seçtirir');
    // T5: firma yazımı üretim yeri değişimidir; uretim-emirleri.duzenle olmayan (depo) firma veremez, hiçbir şey yazılmaz.
    assert.equal((await firmaGidisi('depo', id, fasonIs, { adet: 3, engelOnayi: false, firmaId: f.firmaId })).durum, 403);
    // T2: gidiş reddedilirse (gönderilebilir 5 aşılır, onaysız) firma da yazılmaz.
    const ret = await firmaGidisi('planlama_proje', id, fasonIs, { adet: 6, engelOnayi: false, firmaId: f.firmaId });
    assert.deepEqual([ret.durum, ret.govde.ayrinti?.elleEngelleri?.map((x) => x.kod)], [409, ['fason-gidis-asimi']]);
    assert.deepEqual([await adimFirmasi(fasonIs), await degisimSayisi(fasonIs), await gidenToplam(fasonIs)], [{ f: null, bos: true }, 0, 0], 'reddedilen istek hiçbir şey yazmaz');

    // T1, T8: firma + 3 gidiş tek işlemde; aynı istek kimliği yinelenince tek gidiş, tek değişim kalır.
    const kimlik = randomUUID();
    const ilk = await firmaGidisi('mudur4668', id, fasonIs, { adet: 3, engelOnayi: false, firmaId: f.firmaId }, kimlik);
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.equal((await firmaGidisi('mudur4668', id, fasonIs, { adet: 3, engelOnayi: false, firmaId: f.firmaId }, kimlik)).durum, 200);
    assert.deepEqual([await adimFirmasi(fasonIs), await degisimSayisi(fasonIs), await gidenToplam(fasonIs)], [{ f: f.firmaId, bos: false }, 1, 3]);
    const degisim = await o().sahip.tek<{ eski: number | null; yeni: number | null; eskiBos: boolean }>(
      'SELECT eski_fason_firma_id AS eski, yeni_fason_firma_id AS yeni, eski_fason_firmasiz AS "eskiBos" FROM uretim_emirleri_uretim_yeri_degisimi WHERE is_emri_id = $1', [fasonIs]);
    assert.deepEqual(degisim, { eski: null, yeni: f.firmaId, eskiBos: true }, 'değişim kaydı firmasızdan seçilen firmaya');

    // T3: firması dolu adımda başka firma reddedilir; aynı firma gidişi engellemez.
    const baska = await firmaGidisi('planlama_proje', id, fasonIs, { adet: 1, engelOnayi: false, firmaId: f2.firmaId });
    assert.deepEqual([baska.durum, baska.govde.mesaj], [409, GIDIS_FIRMASI_DOLU]);
    assert.equal((await firmaGidisi('planlama_proje', id, fasonIs, { adet: 1, engelOnayi: false, firmaId: f.firmaId })).durum, 200);
    assert.deepEqual([await degisimSayisi(fasonIs), await gidenToplam(fasonIs)], [1, 4]);
  });

  // Risk k1: aynı adıma iki farklı firma aynı anda seçilirse ikincisi emir kilidinden sonra dolu firmayı görür.
  test('4668 D1: iki farklı firma eşzamanlı seçilirse biri yazılır, öteki 409', async () => {
    const f = await fasonFirmaKur(false);
    const f2 = await fasonFirmaKur(false);
    const { id, fasonIs } = await firmasizEmir();
    const sonuc = await Promise.all([
      firmaGidisi('planlama_proje', id, fasonIs, { adet: 2, engelOnayi: false, firmaId: f.firmaId }),
      firmaGidisi('planlama_proje', id, fasonIs, { adet: 2, engelOnayi: false, firmaId: f2.firmaId }),
    ]);
    assert.deepEqual(sonuc.map((x) => x.durum).sort(), [200, 409]);
    assert.equal(sonuc.find((x) => x.durum === 409)?.govde.mesaj, GIDIS_FIRMASI_DOLU);
    assert.deepEqual([await degisimSayisi(fasonIs), await gidenToplam(fasonIs)], [1, 2]);
  });

  // 4668 D1 (kabul 4; Risk k2-k3; Test T6, T7, T12): işaretsiz etkin tedarikçi aramada gelir; seçilince onayla ve müşteri-tedarikçi yetkisiyle
  // aynı işlemde fason işaretlenir. Yetkisizde, onaysızda, müşteri ya da pasif firmada hiçbir şey yazılmaz.
  test('4668 D1: işaretsiz tedarikçi aramada; onay ve yetkiyle işaretlenip kullanılır; yetkisiz, müşteri ve pasif reddedilir', async () => {
    if (!kullanicilar.has('mudur4668')) await kisiEkle('mudur4668', 'uretim_muduru');
    // Üçü aynı ad kökünü taşır: aramada müşteri ve pasifin gelmemesi süzgeçten olsun, addan değil (Test bakışı).
    const kok = `Deneme Arama ${String(sayac + 1)}`;
    const t = await tedarikciKur({ fason: false, ad: `${kok} T` });
    const musteri = await tedarikciKur({ fason: false, tur: 'musteri', ad: `${kok} M` });
    const pasif = await tedarikciKur({ fason: false, aktif: false, ad: `${kok} P` });
    const { id, fasonIs } = await firmasizEmir();
    const ad = (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [t]))!.ad;

    const liste = async (ara?: string) => (await istek<{ firmalar: { id: number; fason: boolean }[] }>('planlama_proje', 'GET',
      `/adimli-emirler/fason-firmalari${ara === undefined ? '' : `?ara=${encodeURIComponent(ara)}`}`)).govde.firmalar;
    assert.equal((await liste()).some((x) => x.id === t), false, 'aramasız liste yalnız fason işaretli');
    assert.deepEqual((await liste(kok)).filter((x) => [t, musteri, pasif].includes(x.id)), [{ id: t, kod: null, ad, fason: false }], 'aramada işaretsiz etkin tedarikçi; müşteri ve pasif yok');

    const bos = async () => [await adimFirmasi(fasonIs), await degisimSayisi(fasonIs), await gidenToplam(fasonIs), await firmaIsaretli(t)];
    const ilk = [{ f: null, bos: true }, 0, 0, false];
    const onaysiz = await firmaGidisi('planlama_proje', id, fasonIs, { adet: 2, engelOnayi: false, firmaId: t });
    assert.deepEqual([onaysiz.durum, onaysiz.govde.mesaj], [409, GIDIS_FIRMASI_ISARETSIZ]);
    const yetkisiz = await firmaGidisi('mudur4668', id, fasonIs, { adet: 2, engelOnayi: false, firmaId: t, fasonIsaretle: true });
    assert.deepEqual([yetkisiz.durum, yetkisiz.govde.mesaj], [403, GIDIS_FIRMASI_ISARET_YETKISI]);
    assert.notEqual((await firmaGidisi('planlama_proje', id, fasonIs, { adet: 2, engelOnayi: false, firmaId: musteri, fasonIsaretle: true })).durum, 200);
    assert.notEqual((await firmaGidisi('planlama_proje', id, fasonIs, { adet: 2, engelOnayi: false, firmaId: pasif, fasonIsaretle: true })).durum, 200);
    assert.deepEqual(await bos(), ilk, 'reddedilen isteklerin hiçbiri yazmaz');
    assert.deepEqual([await firmaIsaretli(musteri), await firmaIsaretli(pasif)], [false, false]);
    // Gidiş reddedilirse (aşım, onaysız) işaretleme de geri döner.
    assert.equal((await firmaGidisi('planlama_proje', id, fasonIs, { adet: 6, engelOnayi: false, firmaId: t, fasonIsaretle: true })).durum, 409);
    assert.deepEqual(await bos(), ilk);

    const tamam = await firmaGidisi('planlama_proje', id, fasonIs, { adet: 2, engelOnayi: false, firmaId: t, fasonIsaretle: true });
    assert.equal(tamam.durum, 200, JSON.stringify(tamam.govde));
    assert.deepEqual(await bos(), [{ f: t, bos: false }, 1, 2, true]);
    const defter = await o().sahip.sorgu<{ alanlar: Record<string, unknown> }>(
      "SELECT alanlar FROM denetim_degisiklik WHERE tablo = 'musteri_tedarikci_firma' AND anahtar = $1::jsonb AND islem = 'guncelle'", [JSON.stringify({ id: t })]);
    assert.equal(defter.length, 1, 'işaretleme firma defterinde tek satır');
    assert.ok(JSON.stringify(defter[0]!.alanlar).includes('fason'));
    const ek = await o().sahip.tek<{ ek: unknown }>("SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = $1 ORDER BY id DESC LIMIT 1",
      ['/adimli-emirler/:id/is-emirleri/:isEmriId/fason-gidis']);
    assert.ok(JSON.stringify(ek?.ek ?? null).includes(`firma:${String(t)}`), 'işaretleme isteğin denetim ekinde');
  });

  // 4668 (kart 10, KURGU D1 madde 3): emir ekranındaki "nerede yapılsın?" penceresi aynı listeyi kullanır; işaretsiz tedarikçi onayla ve
  // müşteri-tedarikçi yetkisiyle aynı işlemde işaretlenir. Onaysız istek bugünkü gibi reddedilir, yetkisizde hiçbir şey yazılmaz.
  test('4668: üretim yeri penceresinde işaretsiz tedarikçi onayla işaretlenip adımın firması olur', async () => {
    if (!kullanicilar.has('mudur4668')) await kisiEkle('mudur4668', 'uretim_muduru');
    const t = await tedarikciKur({ fason: false });
    const { id, fasonIs } = await firmasizEmir();
    const surum = async () => (await istek<{ emir: { surum: number } }>('planlama_proje', 'GET', `/adimli-emirler/${String(id)}`)).govde.emir.surum;
    const yer = async (ad: string, ek: object) => istek<{ mesaj?: string }>(ad, 'POST', `/adimli-emirler/${String(id)}/uretim-yeri`,
      { opNo: 20, yer: 'fason', firmaId: t, terminGun: null, surum: await surum(), ...ek });
    assert.notEqual((await yer('planlama_proje', {})).durum, 200, 'onaysız işaretsiz firma reddedilir');
    const yetkisiz = await yer('mudur4668', { fasonIsaretle: true });
    assert.deepEqual([yetkisiz.durum, yetkisiz.govde.mesaj], [403, GIDIS_FIRMASI_ISARET_YETKISI]);
    assert.deepEqual([await adimFirmasi(fasonIs), await firmaIsaretli(t), await degisimSayisi(fasonIs)], [{ f: null, bos: true }, false, 0]);
    const tamam = await yer('planlama_proje', { fasonIsaretle: true });
    assert.equal(tamam.durum, 200, JSON.stringify(tamam.govde));
    assert.deepEqual([await adimFirmasi(fasonIs), await firmaIsaretli(t), await degisimSayisi(fasonIs)], [{ f: t, bos: false }, true, 1]);
    const defter = await o().sahip.sorgu<{ alanlar: Record<string, unknown> }>(
      "SELECT alanlar FROM denetim_degisiklik WHERE tablo = 'musteri_tedarikci_firma' AND anahtar = $1::jsonb AND islem = 'guncelle'", [JSON.stringify({ id: t })]);
    assert.equal(defter.length, 1, 'işaretleme firma defterinde tek satır');
    assert.ok(JSON.stringify(defter[0]!.alanlar).includes('fason'));
    const ek = await o().sahip.tek<{ ek: unknown }>("SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = $1 ORDER BY id DESC LIMIT 1",
      ['/adimli-emirler/:id/uretim-yeri']);
    assert.ok(JSON.stringify(ek?.ek ?? null).includes(`firma:${String(t)}`), 'işaretleme isteğin denetim ekinde');
  });

  // 4668 D1 (kabul 5; Test T13-T15): Üretim akışı seçenekleri fason adımın firmasını ve verilmiş siparişin tedarikçisini taşır; kayıtsız
  // tedarikçide firma boş, ad tekliftekidir. Siparişe dokunulmaz.
  test('4668 D1: seçeneklerde fason adımın firması ve siparişin tedarikçisi (kayıtlı ve kayıtsız)', async () => {
    const kayitli = await fasonFirmaKur(false);
    const a = await firmasizEmir();
    const b = await firmasizEmir();
    const siparis = async (isEmriId: number, no: string, firmaId: number | null, tedarikciAdi: string) => {
      sayac += 1;
      const [talep, teklif, kalem] = [randomUUID(), randomUUID(), randomUUID()];
      await o().sahip.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2026, $3, 'Fason talep', $2, $2, 'siparis_verildi')", [talep, yoneticiId, 9000 + sayac]);
      await o().sahip.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, tedarikci_adi, teklif_tarihi, para_birimi) VALUES ($1, $2, $3, $4, '2026-12-01', 'TRY')", [talep, teklif, firmaId, tedarikciAdi]);
      await o().sahip.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-12-01')", [talep, teklif]);
      await o().sahip.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_tarihi) VALUES ($1, $2, $3, current_date)', [talep, teklif, no]);
      await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, is_emri_id) VALUES ($1, $2, 1, 'Fason kalem', 10, $3)", [talep, kalem, isEmriId]);
      await o().sahip.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim, is_emri_id) VALUES ($1, $2, $3, 10, 'adet', $4)", [talep, teklif, kalem, isEmriId]);
    };
    await siparis(a.fasonIs, 'SP-4668-1', null, 'Kayitsiz Deneme');
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [kayitli.firmaId]);
    await siparis(b.fasonIs, 'SP-4668-2', kayitli.firmaId, '');
    const c = await istek<{ emirler: { adimlar: { id: number; fasonFirma: unknown }[] }[] }>('planlama_proje', 'GET', '/adimli-emirler/elle-hareket/secenekler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const bul = (isEmriId: number) => c.govde.emirler.flatMap((e) => e.adimlar).find((x) => x.id === isEmriId)?.fasonFirma;
    assert.deepEqual(bul(a.fasonIs), { id: null, ad: null, siparis: { no: 'SP-4668-1', firmaId: null, tedarikciAdi: 'Kayitsiz Deneme' } });
    assert.deepEqual(bul(b.fasonIs), { id: null, ad: null, siparis: { no: 'SP-4668-2', firmaId: kayitli.firmaId, tedarikciAdi: null } });
    // 4668 D3: firmasız gidiş ve Okut iletisi siparişin kayıtsız tedarikçisini adıyla söyler; Üretim akışı satırdan, öteki yollar adımdan ya da siparişten seçtirir.
    const ad = "SP-4668-1 tedarikçisi 'Kayitsiz Deneme' kayıtlı firma değil.";
    const yol = `/adimli-emirler/${String(a.id)}/is-emirleri/${String(a.fasonIs)}/fason-gidis`;
    assert.equal((await istek<{ mesaj: string }>('depo', 'POST', yol, { adet: 1 })).govde.mesaj, `Bu adımın firması yok. ${ad} Firmayı emrin adımından ya da siparişten seçin.`);
    assert.equal((await istek<{ mesaj: string }>('depo', 'POST', yol, { adet: 1, engelOnayi: false })).govde.mesaj, `Bu adımın firması yok. ${ad} Firmayı bu satırdan seçin.`);
    assert.equal((await istek<{ mesaj: string }>('depo', 'POST', `/adimli-emirler/${String(b.id)}/is-emirleri/${String(b.fasonIs)}/fason-gidis`, { adet: 1 })).govde.mesaj,
      'Bu adımın firması yok. Firmayı emrin adımından ya da siparişten seçin.', 'kayıtlı tedarikçide ad yazılmaz');
    const sira = await istek<{ fason: { engel: string | null } | null }>('depo', 'GET', `/adimli-emirler/${String(a.id)}/siradaki-fason`);
    assert.equal(sira.govde.fason?.engel, `OP 20 fason. Bu adımın firması yok. ${ad} Firmayı emrin adımından ya da siparişten seçin.`);
    // Dış işlem emri de siparişin kayıtsız tedarikçisini adıyla söyler (Test bakışı: sipariş okuması bu yolda da sınanır).
    await assert.rejects(o().vt.tx((db) => dieAc(db, yoneticiId, { kaynak: 'emir', isEmriId: a.fasonIs, aciklama: null }, { acilis: 'elle' })),
      (h: unknown) => h instanceof UygulamaHatasi && h.message === `Bu adımın firması yok. ${ad} Firmayı emrin adımından ya da siparişten seçin.`);
    // İç adımda alan boştur.
    const ic = c.govde.emirler.flatMap((e) => e.adimlar).find((x) => x.id !== a.fasonIs && x.id !== b.fasonIs && x.fasonFirma !== null && (x as { tur?: string }).tur !== 'fason');
    assert.equal(ic, undefined);
  });

  // 4560 D2 (karar 17.12 madde 3, Risk tur 2): Üretim akışının fason satırı gönderilebilir adedi aşabilir. Alanı taşımayan istek (Fasona
  // gönder) bugünkü gibi durur; engelOnayi false 409 elleEngelleri, true yazar: istasyonda olmayan parça onaylı eksiye düşer, firmaya tam adet
  // gider, iz kural geçişi defterindedir. Önceki adımın sonradan giren parçası eksiyi kapatır (net 0), dönüş firmadaki tam adedi bulur.
  test('gönderilebilir aşımı Uyarıyla geç: onaylı eksi, iz, sonraki giriş eksiyi kapatır; Durdur bugünkü gibi', async () => {
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const yol = `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`;
    const gidis = (govde: object) => istek<{ tasinamayan?: number | null; mesaj?: string; ayrinti?: { elleEngelleri?: { kod: string; metin: string }[] } }>('depo', 'POST', yol, govde);
    const kip = (deger: 'durdur' | 'uyar') => o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.elle-engel-fason-gidis-asimi', $1, $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(deger), yoneticiId]);
    const giden = async () => Number((await o().sahip.tek<{ n: string }>("SELECT COALESCE(sum(adet), 0)::text AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [e.fasonIsEmriId]))!.n);
    const izler = () => o().sahip.sorgu<{ kip: string; ayrinti: string }>("SELECT kip, ayrinti FROM emir_adimi_kural_gecisi WHERE kural = 'fason-gidis-asimi' AND is_emri_id = $1", [e.fasonIsEmriId]);

    const eski = await gidis({ adet: 10 });
    assert.deepEqual([eski.durum, eski.govde.mesaj], [409, FASON_GIDIS_ASIMI], 'Fasona gönder penceresi (alansız) aşımda durur');
    const sor = await gidis({ adet: 10, engelOnayi: false });
    assert.equal(sor.durum, 409);
    assert.deepEqual(sor.govde.ayrinti?.elleEngelleri?.map((x) => x.kod), ['fason-gidis-asimi']);
    assert.match(sor.govde.ayrinti!.elleEngelleri![0]!.metin, /sağlamı 9, daha önce giden 0; 1 adet/);
    assert.deepEqual([await giden(), (await izler()).length], [0, 0], 'onaysız istek hiçbir şey yazmaz');
    await kip('durdur');
    const durdur = await gidis({ adet: 10, engelOnayi: true });
    assert.deepEqual([durdur.durum, durdur.govde.mesaj], [409, FASON_GIDIS_ASIMI], 'Durdur onaylı istekte de durur');
    await kip('uyar');

    const onayli = await gidis({ adet: 10, engelOnayi: true });
    assert.deepEqual([onayli.durum, onayli.govde.tasinamayan], [200, 0], JSON.stringify(onayli.govde));
    assert.deepEqual([await bakiye('k.tur', 'istasyon', e.id), await bakiye('k.kod', `YLD-${String(f.firmaId)}`, e.id)], [-1, 10], 'olmayan 1 istasyonda eksi, firmaya 10');
    const eksiler = await o().sahip.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_hareketi WHERE onayli_eksi AND uretim_emri_id = $1', [e.id]);
    assert.deepEqual(eksiler.map((x) => Number(x.m)), [1], 'yalnız aşan kadar onaylı eksi');
    const iz = await izler();
    assert.deepEqual(iz.map((x) => x.kip), ['elle']);
    assert.match(iz[0]!.ayrinti, /1 adet önceki adımda sayılmadan/);
    // Önceki adımın parçası sonradan istasyona girince eksi kapanır.
    const konum = (await o().sahip.tek<{ id: number }>(
      "SELECT b.konum_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id WHERE k.tur = 'istasyon' AND p.uretim_emri_id = $1 LIMIT 1", [e.id]))!.id;
    await o().vt.tx((db) => uretimGirisi(db, yoneticiId, { uretimEmriId: e.id, malzemeId: urunNo, miktar: '1', konumId: konum }));
    assert.equal(await bakiye('k.tur', 'istasyon', e.id), 0, 'net 0: eksi kapandı, çift sayım yok');
    const parcalar = await o().sahip.tek<{ n: string }>(
      "SELECT count(*)::text AS n FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id WHERE k.tur = 'istasyon' AND p.uretim_emri_id = $1 AND b.miktar <> 0", [e.id]);
    assert.equal(parcalar!.n, '0', 'eksi ve giriş aynı partide');
    // Dönüş firmadaki tam adedi bulur.
    const sip = await hizmetSiparisi(f.firmaId);
    const d = await fasonKabulu(sip.siparisSatirId, urunNo, 10, e.fasonIsEmriId);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(await bakiye('k.kod', `YLD-${String(f.firmaId)}`, e.id), 0, 'dönen 10, firmada kalmadı');
  });

  // Borç #440 (kullanıcı kararı 16.10, "Uyarı versin"): eksik giden gönderim reddedilmez, iş kutusu uyarısı sayısını artırır.
  test('eksik gönderim uyarı sayısını artırır, tam gönderim artırmaz; ilk adım fason sayılmaz', async () => {
    const sayi = (): Promise<number> => o().vt.tx((db) => fasonEksikGonderimSayisi(db));
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const bas = await sayi();
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 })).durum, 200);
    assert.equal(await sayi(), bas, 'tam gönderim uyarı vermez');
    await o().sahip.sorgu(
      `UPDATE stok_bakiye b SET miktar = 1 FROM stok_konum k, stok_parti p
        WHERE k.id = b.konum_id AND p.id = b.parti_id AND k.tur = 'istasyon' AND p.uretim_emri_id = $1`, [e.id]);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 3 })).durum, 200, 'eksik gönderim reddedilmez');
    assert.equal(await sayi(), bas + 1, 'eksik giden gönderim uyarı sayısını artırır');
    const kutu = (await istek<Record<string, number | null>>('depo', 'GET', '/stok/is-kutusu')).govde;
    assert.equal(kutu['fasonEksikGonderimi'], bas + 1, 'iş kutusu ucu sayıyı verir');
    // 4670: rozet Bekleyen işler satır sayısıdır; eksik gönderim Depo işlerinde tablonun altındaki uyarı satırıdır, rozete girmez.
    const satir = (await istek<{ satirlar: unknown[] }>('depo', 'GET', '/stok/isler')).govde.satirlar.length;
    assert.equal((await istek<Record<string, number | null>>('depo', 'GET', '/stok/menu-sayaclari')).govde['is-kutusu'], satir, 'rozet Bekleyen işlerle aynı');

    const g = await fasonFirmaKur(false);
    const m2 = await makineKur();
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
      isEmirleri: [adim(1, { tur: 'fason', id: g.firmaId }), adim(2, { tur: 'makine', id: m2 })],
    }));
    assert.equal((await fason(id, isEmriIdleri[0]!, 'fason-gidis', { adet: 4 })).durum, 200);
    assert.equal(await sayi(), bas + 1, 'ilk adım fason gönderimi uyarı vermez');
  });

  test('fason ilk adımsa gönderim reddedilmez ve stok taşınmaz (önceki istasyon yok)', async () => {
    const f = await fasonFirmaKur(false);
    const m2 = await makineKur();
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
      isEmirleri: [adim(1, { tur: 'fason', id: f.firmaId }), adim(2, { tur: 'makine', id: m2 })],
    }));
    const c = await fason(id, isEmriIdleri[0]!, 'fason-gidis', { adet: 4 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const tasima = await o().sahip.tek<{ n: string }>("SELECT count(*)::text AS n FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'transfer'", [id]);
    assert.equal(Number(tasima?.n), 0, 'ilk adımda stok taşınmaz');
  });

  test('kısıt: Yolda konumu firmasız olamaz; firma konumu yalnız fason ve yolda türünde; firma başına her türden tek konum', async () => {
    const f = await fasonFirmaKur(false);
    const depo = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_depo WHERE kod = 'ANA'"))!.id;
    const kisit = (ad: string) => (h: unknown) => (h as { constraint?: string }).constraint === ad;
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) VALUES ($1, 'YLD-X', 'yolda')", [depo]), kisit('stok_konum_firma_turu'));
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) VALUES ($1, 'KBL-X', 'kabul', $2)", [depo, f.firmaId]), kisit('stok_konum_firma_turu'));
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) VALUES ($1, 'FSN-X1', 'fason', $2)", [depo, f.firmaId]);
    await assert.rejects(o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) VALUES ($1, 'FSN-X2', 'fason', $2)", [depo, f.firmaId]), kisit('stok_konum_firma_tek'));
  });

  // Hizmet siparişi satırı (satın almanın tabloları; fikstür) ve firmanın fason kutusu: fasondan dönüş mal kabulle yazılır.
  async function hizmetSiparisi(firmaId: number): Promise<{ siparisSatirId: number; kutu: number }> {
    sayac += 1;
    const sh = o().sahip;
    const hizmet = (await sh.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ($1, 'hizmet', 'SF-DNM-', $2, 'aktif', $3, $4, $4, 'alinan') RETURNING no`,
      [`sf-dnm-h${sayac}`, 100 + sayac, JSON.stringify({ id: `sf-dnm-h${sayac}`, com: { ad: 'Deneme kaplama' } }), yoneticiId]))!.no;
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [t, 95000 + sayac, yoneticiId]);
    await sh.sorgu("INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)", [katalog, hizmet]);
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kalem', $3)", [t, kl, katalog]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const siparisSatirId = (await sh.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [t, tk, kl]))!.id;
    const kutu = (await sh.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'fason' AND firma_id = $1", [firmaId]))?.id ?? (await sh.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, $1, 'fason', $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`FSN-${String(firmaId)}`, firmaId]))!.id;
    return { siparisSatirId, kutu };
  }
  const fasonKabulu = (siparisSatirId: number, malzemeId: number, adet: number, isEmriId: number, sevkKalemiId?: number, konumId?: number) =>
    istek<{ kod?: string; mesaj?: string }>('depo', 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', satirlar: [{
        malzemeId, miktar: String(adet), siparisSatirId, fasonIsi: { isEmriId }, ...(sevkKalemiId === undefined ? {} : { sevkKalemiId }), ...(konumId === undefined ? {} : { konumId }),
      }],
    });
  // Fason dönüşünün karantinası (1205): yoksa açılır; ilk karantina konumu varsayılandır.
  const karantina = async (): Promise<number> => (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'karantina' AND aktif ORDER BY kod, id LIMIT 1"))?.id
    ?? (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-FSN', 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
  const kaliteli = async (konumId: number, emirId: number, kalite: string): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.konum_id = $1 AND p.uretim_emri_id = $2 AND b.kalite_durumu = $3`, [konumId, emirId, kalite]))!.m);

  // 4394 yetki kartı a, madde 12: fason dönüşü Üretim akışından da yazılır. Dar yetki (`stok.fason-donus`: planlama, üretim müdürü) yalnız
  // fason işine bağlı, hizmet sipariş satırlı dönüşü yazar; aynı işe eşzamanlı iki dönüş firmada kalanı bir kez sayar (danışma kilidi).
  test('4394 D4: fason dönüşü yetkisi yalnız fason dönüşünü yazar; eşzamanlı iki dönüş tek sayılır', async () => {
    await kisiEkle('uretimmuduru', 'uretim_muduru');
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const gidis = await istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 });
    assert.deepEqual([gidis.durum, gidis.govde.tasinamayan ?? 0], [200, 0], JSON.stringify(gidis.govde));
    const sip = await hizmetSiparisi(f.firmaId);
    const krn = await karantina();
    const satir = (adet: number, fasonlu = true) => ({
      malzemeId: urunNo, miktar: String(adet), siparisSatirId: sip.siparisSatirId, konumId: krn, ...(fasonlu ? { fasonIsi: { isEmriId: e.fasonIsEmriId } } : {}),
    });
    const kabul = (ad: string, govde: unknown) => istek<{ kod?: string; mesaj?: string }>(ad, 'POST', '/stok/mal-kabul', govde);
    // Yetkisiz ve kapsam dışı: operatör 403; dar yetkiyle fasonsuz satır, satırlardan biri fasonsuz ve taslak silme 403; hiçbiri yazmaz.
    assert.equal((await kabul('operator', { tur: 'satin_alma', satirlar: [satir(1)] })).durum, 403);
    for (const govde of [
      { tur: 'satin_alma', satirlar: [satir(1, false)] },
      { tur: 'satin_alma', satirlar: [satir(1), satir(1, false)] },
      { tur: 'satin_alma', satirlar: [satir(1)], taslakSil: true },
    ]) {
      const r = await kabul('planlama_proje', govde);
      assert.deepEqual([r.durum, r.govde.mesaj], [403, FASON_DONUS_YETKI_DISI], JSON.stringify(govde));
    }
    const donen = async () => (await o().sahip.tek<{ n: number }>(
      "SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [e.fasonIsEmriId]))!.n;
    assert.equal(await donen(), 0, 'reddedilen istek dönüş yazmaz');
    // Dar yetki dönüş satırını görür (fason işleri) ve yazar.
    assert.equal((await istek('uretimmuduru', 'GET', `/stok/fason-isleri?isEmriId=${String(e.fasonIsEmriId)}`)).durum, 200);
    assert.equal((await istek('operator', 'GET', `/stok/fason-isleri?isEmriId=${String(e.fasonIsEmriId)}`)).durum, 403);
    const ilk = await kabul('planlama_proje', { tur: 'satin_alma', satirlar: [satir(2)] });
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.equal(await donen(), 2);
    // Kalan 7: iki kişi aynı anda 7 yazar; biri yazar, öteki firmada kalanı onun ardından okur ve "hepsi döndü" alır.
    const iki = await Promise.all([kabul('planlama_proje', { tur: 'satin_alma', satirlar: [satir(7)] }), kabul('uretimmuduru', { tur: 'satin_alma', satirlar: [satir(7)] })]);
    assert.deepEqual(iki.map((r) => r.durum).sort(), [200, 400], JSON.stringify(iki.map((r) => r.govde)));
    assert.equal(iki.find((r) => r.durum === 400)?.govde.mesaj, FASON_DONUS_HEPSI_DONDU);
    assert.equal(await donen(), 9, 'dönen sayaç gidenden fazla olmaz');
    assert.equal(await bakiye('k.id', krn, e.id), 9, 'karantinaya dokuz adet girer, iki kez değil');
  });

  // 4820: fason dönüşü siparişi aşarsa önce sorulur; onaysız istek emir adımını, karantinayı ve teslimi yazmaz. Karşılaştırılan, firmada
  // kalana indirilen adettir. Siparişsiz dönüş sorulmaz.
  test('4820: siparişi aşan fason dönüşü onay ister, onaylanınca bir kez yazılır; firmada olandan fazla yazılan adet aşım sayılmaz', async () => {
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const gidis = await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 });
    assert.equal(gidis.durum, 200, JSON.stringify(gidis.govde));
    const [sip, tam] = [await hizmetSiparisi(f.firmaId), await hizmetSiparisi(f.firmaId)];
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 3 WHERE id = $1', [sip.siparisSatirId]);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 2 WHERE id = $1', [tam.siparisSatirId]);
    const krn = await karantina();
    const donus = (siparisSatirId: number | null, adet: number, ek: object = {}, fazlaBildirimi?: number) => istek<{ kod?: string; ayrinti?: { kabulAsimi?: { onceki: string; simdiki: string; fazla: string }[] } }>('planlama_proje', 'POST', '/stok/mal-kabul',
      { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: String(adet), konumId: krn, fasonIsi: { isEmriId: e.fasonIsEmriId, ...(fazlaBildirimi === undefined ? {} : { fazlaBildirimi }) }, ...(siparisSatirId === null ? {} : { siparisSatirId }) }], ...ek });
    const donen = async () => (await o().sahip.tek<{ n: number }>(
      "SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [e.fasonIsEmriId]))!.n;
    const teslim = async (id: number) => Number((await o().sahip.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM satin_alma_teslim WHERE siparis_satiri_id = $1', [id]))!.m ?? '0');
    const c = await donus(sip.siparisSatirId, 4);
    assert.deepEqual([c.durum, c.govde.kod, c.govde.ayrinti?.kabulAsimi?.map((x) => [Number(x.onceki), Number(x.simdiki), Number(x.fazla)])], [409, 'ONAY_GEREKLI', [[0, 4, 1]]], JSON.stringify(c.govde));
    assert.deepEqual([await donen(), await bakiye('k.id', krn, e.id), await teslim(sip.siparisSatirId)], [0, 0, 0]);
    const r = await donus(sip.siparisSatirId, 4, { asimOnayi: [{ siparisSatirId: sip.siparisSatirId, fazla: '1', tekrar: false }] });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([await donen(), await bakiye('k.id', krn, e.id), await teslim(sip.siparisSatirId)], [4, 4, 4]);
    assert.equal((await donus(null, 3)).durum, 200, 'siparişsiz dönüş sorulmaz');
    const fazla = await donus(tam.siparisSatirId, 10, {}, 8);
    assert.equal(fazla.durum, 200, JSON.stringify(fazla.govde));
    assert.deepEqual([await donen(), await teslim(tam.siparisSatirId)], [9, 2], 'firmada 2 kalmıştı');
  });
  // 4827 ile birlikte (T16, T17): önce fason fazlası, sonra sipariş aşımı sorulur; aşım girilenle değil işlenen adetle sayılır.
  test('4827 ve 4820: siparişte kalan 7, firmada 9, 11 girilir: iki soru sırayla gelir, iki onayla bir kez yazılır; görülen fazla büyüdüyse yalnız fason yeniden sorulur', async () => {
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const gonder = async (adet: number) => { const c = await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet }); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
    await gonder(9);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    const yaz = (sql: string, ...p: unknown[]) => o().sahip.sorgu(sql, [siparisSatirId, ...p]);
    await yaz('UPDATE satin_alma_siparis_satiri SET miktar = 7 WHERE id = $1');
    const krn = await karantina();
    const donus = async (fazlaBildirimi?: number, asim?: string, ek: object = {}) => {
      const c = await istek<{ ayrinti?: { kabulAsimi?: { simdiki: string; fazla: string }[]; fasonFazlasi?: { firmada: number; fazla: number }[] } }>('planlama_proje', 'POST', '/stok/mal-kabul', {
        tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '11', konumId: krn, siparisSatirId, fasonIsi: { isEmriId: e.fasonIsEmriId, ...(fazlaBildirimi === undefined ? {} : { fazlaBildirimi }) }, ...ek }],
        ...(asim === undefined ? {} : { asimOnayi: [{ siparisSatirId, fazla: asim, tekrar: false }] }),
      });
      return [c.durum, c.govde.ayrinti?.fasonFazlasi?.map((x) => [x.firmada, x.fazla]), c.govde.ayrinti?.kabulAsimi?.map((x) => [Number(x.simdiki), Number(x.fazla)])];
    };
    const yazilan = async () => (await o().sahip.tek<{ donen: number; teslim: string | null; fazla: string | null }>(
      `SELECT (SELECT COALESCE(sum(adet), 0)::int FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus') AS donen,
        (SELECT sum(miktar)::float::text FROM satin_alma_teslim WHERE siparis_satiri_id = $2) AS teslim, (SELECT string_agg(fazla_adet::text, ',' ORDER BY id) FROM uretim_emirleri_fason_fazla_bildirimi WHERE is_emri_id = $1) AS fazla`, [e.fasonIsEmriId, siparisSatirId]))!;
    assert.deepEqual(await donus(), [409, [[9, 2]], undefined]);
    assert.deepEqual(await donus(2), [409, undefined, [[9, 2]]], '9 eksi 7; 11 eksi 7 değil');
    assert.deepEqual(await donus(1, '2'), [409, [[9, 2]], undefined], 'görülen fazla büyüdüyse yalnız fason sorulur');
    assert.deepEqual(await yazilan(), { donen: 0, teslim: null, fazla: null });
    assert.deepEqual(await donus(2, '2'), [200, undefined, undefined]);
    assert.deepEqual(await yazilan(), { donen: 9, teslim: '9', fazla: '2' });
  });
  // Bildirilen parça teslimde yoktur; siparişte ayrı sayılır. Dönüş siparişsizse aynı bildirim fason işinde görünür, bağ kurulunca siparişe geçer.
  test('4827 D2: bildirilen fazla sipariş satırında, siparişsiz dönüşte fason işinde görünür; "Fazla doğru" ikisini de kapatır', async () => {
    await kisiEkle('mudur4827', 'mudur');
    const f = await fasonFirmaKur(false);
    const krn = await karantina();
    const donus = async (isEmriId: number, siparisSatirId?: number) => {
      const c = await istek<{ belge: { id: number } }>('planlama_proje', 'POST', '/stok/mal-kabul', {
        tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '11', konumId: krn, ...(siparisSatirId === undefined ? {} : { siparisSatirId }), fasonIsi: { isEmriId, fazlaBildirimi: 2 } }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.belge.id;
    };
    const gonder = async (e: { id: number; fasonIsEmriId: number }) => assert.equal((await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 })).durum, 200);
    const oku = async (sorgu: string) => (await istek<FazlaAyrintisiCevabi>('planlama_proje', 'GET', `/stok/fazla?${sorgu}`)).govde;
    const isler = async () => (await istek<IslerCevabi>('planlama_proje', 'GET', '/stok/isler')).govde.satirlar.filter((x) => x.tur === 'fazla').map((x) => [x.anahtar, x.miktar, x.birim]);

    const a = await fasonluEmir(f.firmaId);
    await gonder(a);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 9 WHERE id = $1', [siparisSatirId]);
    const belge = await donus(a.fasonIsEmriId, siparisSatirId);
    const s = await oku(`siparisSatirId=${String(siparisSatirId)}`);
    assert.deepEqual([s.ozet?.istenen, s.ozet?.gerceklesen, s.ozet?.fazla, s.ozet?.bildirilen, s.ozet?.durum], ['9', '9', null, 2, 'acik']);
    assert.deepEqual(s.hareketler.map((h) => [h.tur, Number(h.miktar), h.malKabulId]).sort(), [['bildirim', 2, belge], ['teslim', 9, belge]]);
    assert.match(s.hareketler[0]!.engel ?? '', /fason işinden dönen parça var/);
    assert.equal((await oku(`isEmriId=${String(a.fasonIsEmriId)}`)).ozet, null, 'siparişe bağlı bildirim işte ikinci kez sayılmaz');

    const b = await fasonluEmir(f.firmaId);
    await gonder(b);
    await donus(b.fasonIsEmriId);
    const y = await oku(`isEmriId=${String(b.fasonIsEmriId)}`);
    assert.deepEqual([y.ozet?.istenen, y.ozet?.bildirilen, y.ozet?.durum, y.hareketler.length], [null, 2, 'acik', 1]);
    const satirlar = await isler();
    for (const x of [[`fazla:siparis:${String(siparisSatirId)}`, '2', 'adet'], [`fazla:is:${String(b.fasonIsEmriId)}`, '2', 'adet']]) assert.ok(satirlar.some((z) => JSON.stringify(z) === JSON.stringify(x)), JSON.stringify(satirlar));

    const dogru = (hedef: object, g: FazlaAyrintisiCevabi) => istek<FazlaAyrintisiCevabi>('mudur4827', 'POST', '/stok/fazla/dogru', { ...hedef, fazla: g.ozet?.fazla ?? null, bildirimIdler: g.bildirimIdler });
    for (const [hedef, g] of [[{ siparisSatirId }, s], [{ isEmriId: b.fasonIsEmriId }, y]] as const) assert.equal((await dogru(hedef, { ...g, bildirimIdler: [] })).durum, 409, 'görülmeyen bildirim kabul edilmez');
    for (const [hedef, g] of [[{ siparisSatirId }, s], [{ isEmriId: b.fasonIsEmriId }, y]] as const) {
      const c = await dogru(hedef, g);
      assert.deepEqual([c.durum, c.govde.ozet?.durum], [200, 'kabul'], JSON.stringify(c.govde));
      assert.equal((await dogru(hedef, g)).durum, 409);
    }
    const kalan = (await isler()).map((x) => x[0]);
    assert.ok(!kalan.includes(`fazla:siparis:${String(siparisSatirId)}`) && !kalan.includes(`fazla:is:${String(b.fasonIsEmriId)}`));
  });
  const firmadaRedYap = async (emirId: number, firmaId: number, adet: number): Promise<void> => {
    const b = await o().sahip.tek<{ konumId: number; partiId: number; statuId: number | null; kaynak: KaliteDurumu }>(
      `SELECT b.konum_id::int AS "konumId", b.parti_id::int AS "partiId", b.statu_id::int AS "statuId", b.kalite_durumu AS kaynak FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
        WHERE k.firma_id = $1 AND p.uretim_emri_id = $2 AND b.miktar > 0`, [firmaId, emirId]);
    assert.ok(b, 'firmada emrin parçası var');
    await o().vt.tx((db) => kaliteDegistir(db, yoneticiId, { malzemeId: urunNo, ...b, hedef: 'red', miktar: BigInt(adet) * 1000n, uretimEmriId: emirId, aciklama: 'ORN kalite' }));
  };
  // Depocunun sipariş biriminde yazdığı miktar girilen adedindir: 12 parçanın 24 metresinden 9 parça işlenince siparişe 18 metre yazılır.
  test('4827: sipariş biriminde yazılan miktar işlenen adede oranlanır; red dönen parça da teslimdir', async () => {
    for (const red of [0, 2]) {
      const f = await fasonFirmaKur(false);
      const e = await fasonluEmir(f.firmaId);
      assert.equal((await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 })).durum, 200);
      if (red > 0) await firmadaRedYap(e.id, f.firmaId, red);
      const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
      await o().sahip.sorgu("UPDATE satin_alma_siparis_satiri SET miktar = 18, birim = 'm' WHERE id = $1", [siparisSatirId]);
      const c = await istek('planlama_proje', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '12', konumId: await karantina(), siparisSatirId, siparisMiktari: '24', fasonIsi: { isEmriId: e.fasonIsEmriId, fazlaBildirimi: 3 } }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(Number((await o().sahip.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM satin_alma_teslim WHERE siparis_satiri_id = $1', [siparisSatirId]))!.m), 18, `red ${String(red)}`);
    }
  });
  // Dönen kart kg tutulur (adet başına 2,5 kg); karşılaştırılan sayı siparişin birimindedir, stok miktarı değil.
  test('4820: fason dönüşünün aşımı sipariş biriminde sayılır; siparişe bağlanamayan dönüş sorulmaz', async () => {
    const f = await fasonFirmaKur(false);
    try {
      const e = await donenliEmir(f.firmaId, 10, false);
      assert.equal((await fason(e.id, e.op20, 'fason-gidis', { adet: 10 })).durum, 200);
      const siparis = async (miktar: number, birim: string) => {
        const { siparisSatirId: id } = await hizmetSiparisi(f.firmaId);
        await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = $2, birim = $3 WHERE id = $1', [id, miktar, birim]);
        return id;
      };
      const don = async (siparisSatirId: number, adet: number) => {
        const c = await istek<{ ayrinti?: { kabulAsimi?: { birim: string; simdiki: string; fazla: string }[] }; uyarilar?: string[] }>('depo', 'POST', '/stok/mal-kabul', {
          tur: 'satin_alma', satirlar: [{ malzemeId: e.hm, miktar: String(adet), fasonIsi: { isEmriId: e.op20 }, siparisSatirId }],
        });
        return [c.durum, c.govde.ayrinti?.kabulAsimi?.map((x) => [x.birim, Number(x.simdiki), Number(x.fazla)]), c.govde.uyarilar?.length];
      };
      const [adetli, kilolu, metreli] = [await siparis(2, 'adet'), await siparis(5, 'kg'), await siparis(1, 'm')];
      assert.deepEqual(await don(adetli, 3), [409, [['adet', 3, 1]], undefined]);
      assert.deepEqual(await don(adetli, 2), [200, undefined, undefined], '2 adet 5 kg gelir, 2 adetlik siparişi aşmaz');
      assert.deepEqual(await don(kilolu, 3), [409, [['kg', 7.5, 2.5]], undefined]);
      assert.deepEqual(await don(kilolu, 2), [200, undefined, undefined]);
      const yuvarlanan = await siparis(4.99, 'kg');
      assert.deepEqual(await don(yuvarlanan, 2), [200, undefined, undefined], 'karttan çevrimin yuvarlama farkı aşım değildir');
      assert.deepEqual(await don(metreli, 2), [200, undefined, 1], 'karşılığı bilinmeyen dönüş bağsız yazılır');
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  // 4560 D3 (karar tur 2 a): hizmet sipariş satırı yokken fason dönüşü yine yazılır ve "Sipariş bağı bekliyor" kalır; bağ Mal kabul'de sonradan
  // kurulur. Bağlama atomiktir (eşzamanlı ikinci 409), iş/firma/hizmet denetlenir, düzeltilmiş belgenin satırı beklemez; tetikleyici yalnız
  // bu geçişe izin verir.
  test('4560 D3: siparişsiz fason dönüşü bağ bekler, sonradan bir kez bağlanır ve teslim malın geldiği günle yazılır', async () => {
    await kisiEkle('uretimmuduru3', 'uretim_muduru');
    const f = await fasonFirmaKur(false);
    const baska = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const e2 = await fasonluEmir(f.firmaId);
    const gidis = await istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.fasonIsEmriId)}/fason-gidis`, { adet: 9 });
    assert.equal(gidis.durum, 200, JSON.stringify(gidis.govde));
    const krn = await karantina();
    const siparissiz = (adet: number) => ({ tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: String(adet), konumId: krn, fasonIsi: { isEmriId: e.fasonIsEmriId } }] });
    // Fasonsuz satın alma satırı yine sipariş ister.
    const fasonsuz = await istek<{ mesaj?: string }>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '1', konumId: krn }] });
    assert.equal(fasonsuz.durum, 400, JSON.stringify(fasonsuz.govde));
    // Fason dönüşü yalnız satın alma kabulünde: "diğer" türde reddedilir (bekleyen listeye düşüp bağlanamayan satır olmaz).
    assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { ...siparissiz(1), tur: 'diger' })).durum, 400);
    const d1 = await istek('depo', 'POST', '/stok/mal-kabul', siparissiz(4));
    assert.equal(d1.durum, 200, JSON.stringify(d1.govde));
    // Dar yetki (stok.fason-donus) de siparişsiz dönüş yazar.
    const d2 = await istek('uretimmuduru3', 'POST', '/stok/mal-kabul', siparissiz(2));
    assert.equal(d2.durum, 200, JSON.stringify(d2.govde));
    const satirlar = await o().sahip.sorgu<{ id: number; mk: number; siparis: number | null; is: number | null }>(
      'SELECT id, mal_kabul_id AS mk, siparis_satir_id AS siparis, fason_is_emri_id AS "is" FROM stok_mal_kabul_satiri WHERE fason_is_emri_id = $1 ORDER BY id', [e.fasonIsEmriId]);
    assert.deepEqual(satirlar.map((x) => [x.siparis, x.is]), [[null, e.fasonIsEmriId], [null, e.fasonIsEmriId]]);
    const [s1, s2] = satirlar as [typeof satirlar[number], typeof satirlar[number]];
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [e.fasonIsEmriId]))!.n, 2);
    assert.equal(await bakiye('k.id', krn, e.id), 6, 'stok kabulde yazılır');
    const teslim = async (satirId: number) => (await o().sahip.tek<{ n: number; m: string | null }>(
      'SELECT count(*)::int AS n, sum(miktar)::text AS m FROM satin_alma_teslim WHERE mal_kabul_satiri_id = $1', [satirId]))!;
    assert.equal((await teslim(s1.id)).n, 0, 'bağ yokken teslim yok');

    const liste = await istek<SiparisBagiBekleyenlerCevabi>('uretimmuduru3', 'GET', '/stok/fason-siparis-bekleyenler');
    assert.equal(liste.durum, 200, JSON.stringify(liste.govde));
    const bekleyen = liste.govde.satirlar.filter((x) => x.isEmriId === e.fasonIsEmriId);
    assert.deepEqual(bekleyen.map((x) => [x.satirId, x.miktar, x.firmaId, x.opNo > 0, x.emirNo.length > 0]), [[s1.id, '4', f.firmaId, true, true], [s2.id, '2', f.firmaId, true, true]]);

    const bagla = (ad: string, satirId: number, govde: unknown) => istek<{ mesaj?: string; satirId?: number }>(ad, 'POST', `/stok/mal-kabul-satirlari/${String(satirId)}/siparis-bagla`, govde);
    // Fikstür siparişin teklifine firma yazmaz; bağlama firma denetler.
    const firmali = async (firmaId: number) => {
      const x = await hizmetSiparisi(firmaId);
      await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [firmaId]);
      await o().sahip.sorgu('UPDATE satin_alma_teklif t SET firma_id = $1 FROM satin_alma_siparis_satiri s WHERE s.id = $2 AND t.talep_id = s.talep_id AND t.id = s.teklif_id', [firmaId, x.siparisSatirId]);
      return x;
    };
    const sip = await firmali(f.firmaId);
    const baskaSip = await firmali(baska.firmaId);
    assert.equal((await bagla('uretimmuduru3', s1.id, { siparisSatirId: sip.siparisSatirId })).durum, 403, 'bağı yalnız mal kabul yetkisi kurar');
    const firma = await bagla('depo', s1.id, { siparisSatirId: baskaSip.siparisSatirId });
    assert.deepEqual([firma.durum, firma.govde.mesaj], [400, SIPARIS_BAGI_FIRMA_FARKLI]);
    const isSip = await firmali(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $1 WHERE id = $2', [e2.fasonIsEmriId, isSip.siparisSatirId]);
    const baskaIs = await bagla('depo', s1.id, { siparisSatirId: isSip.siparisSatirId });
    assert.deepEqual([baskaIs.durum, baskaIs.govde.mesaj], [400, FASON_ISI_SIPARISTEN_FARKLI]);
    assert.equal((await o().sahip.tek<{ s: number | null }>('SELECT siparis_satir_id AS s FROM stok_mal_kabul_satiri WHERE id = $1', [s1.id]))!.s, null, 'ret bağ yazmaz');

    // Siparişin kalemi stoklanan kartsa (hizmet değil) bağlanmaz; bağ ve teslim yok.
    const stokSip = await firmali(f.firmaId);
    await o().sahip.sorgu(`UPDATE satin_alma_katalog c SET malzeme_no = $1 FROM satin_alma_talep_kalemi k JOIN satin_alma_siparis_satiri s ON s.talep_id = k.talep_id AND s.kalem_id = k.id
      WHERE s.id = $2 AND c.id = k.katalog_id`, [urunNo, stokSip.siparisSatirId]);
    const stoklu = await bagla('depo', s1.id, { siparisSatirId: stokSip.siparisSatirId });
    assert.deepEqual([stoklu.durum, stoklu.govde.mesaj], [400, SIPARIS_BAGI_HIZMET_DEGIL]);
    assert.equal((await teslim(s1.id)).n, 0);
    // İkinci firmanın bekleyen dönüşü: her satırın adayları yalnız kendi firmasından; başka işe bağlı ve stoklu satır gelmez.
    const e3 = await fasonluEmir(baska.firmaId);
    assert.equal((await istek('depo', 'POST', `/adimli-emirler/${String(e3.id)}/is-emirleri/${String(e3.fasonIsEmriId)}/fason-gidis`, { adet: 9 })).durum, 200);
    const d3 = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '1', konumId: krn, fasonIsi: { isEmriId: e3.fasonIsEmriId } }] });
    assert.equal(d3.durum, 200, JSON.stringify(d3.govde));
    const sb = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_mal_kabul_satiri WHERE fason_is_emri_id = $1', [e3.fasonIsEmriId]))!.id;
    const tum = (await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler')).govde.satirlar;
    const adayi = (satirId: number) => (tum.find((x) => x.satirId === satirId)?.adaylar ?? []).map((x) => [x.siparisSatirId, x.isineBagli, x.farkliKart]);
    assert.deepEqual(adayi(s1.id), [[sip.siparisSatirId, false, false]]);
    assert.deepEqual(adayi(sb), [[baskaSip.siparisSatirId, false, false]]);
    // 3712: siparişin işlediği parça dönen karttan farklıysa aday işaretli; onaysız 400, onayla 200.
    const farkliSip = await firmali(baska.firmaId);
    const baskaKart = (await o().sahip.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE no <> $1 ORDER BY no LIMIT 1", [urunNo]))!.no;
    await o().sahip.sorgu(`UPDATE satin_alma_talep_kalemi k SET uygulanan_malzeme_no = $1 FROM satin_alma_siparis_satiri s
      WHERE s.id = $2 AND s.talep_id = k.talep_id AND s.kalem_id = k.id`, [baskaKart, farkliSip.siparisSatirId]);
    const farkliAday = (await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler')).govde.satirlar.find((x) => x.satirId === sb)?.adaylar.find((x) => x.siparisSatirId === farkliSip.siparisSatirId);
    assert.equal(farkliAday?.farkliKart, true);
    const onaysiz = await bagla('depo', sb, { siparisSatirId: farkliSip.siparisSatirId });
    assert.deepEqual([onaysiz.durum, (onaysiz.govde as { alan?: string }).alan], [400, 'farkliKartOnayi']);
    assert.equal((await teslim(sb)).n, 0);
    assert.equal((await bagla('depo', sb, { siparisSatirId: farkliSip.siparisSatirId, farkliKartOnayi: true })).durum, 200);
    assert.equal((await teslim(sb)).n, 1);
    // 4859: istek, başka bağlamanın henüz bitmemiş işine denk gelirse onu bekler ve "beklemiyor" der. Sipariş tablosu da kilitlidir:
    // satırı kilitlemeden okuyan istek orada durur, bağ yazılınca dönüş kaydını bulamaz.
    const d4 = await istek<MalKabulCevabi>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '1', konumId: krn, fasonIsi: { isEmriId: e3.fasonIsEmriId } }] });
    assert.equal(d4.durum, 200, JSON.stringify(d4.govde));
    const sc = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [d4.govde.belge.id]))!.id;
    let geciken: ReturnType<typeof bagla> | undefined;
    await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('UPDATE stok_mal_kabul_satiri SET siparis_satir_id = $1 WHERE id = $2 RETURNING pg_backend_pid() AS pid', [baskaSip.siparisSatirId, sc]))!;
      await db.sorgu('LOCK TABLE satin_alma_siparis_satiri IN ACCESS EXCLUSIVE MODE');
      geciken = bagla('depo', sc, { siparisSatirId: baskaSip.siparisSatirId });
      await kilitteBekleyenler(o().sahip, pid, 1);
    });
    const gec = await geciken!;
    assert.deepEqual([gec.durum, gec.govde.mesaj], [409, SIPARIS_BAGI_BEKLEMIYOR]);
    // 4859 a: mal 20 gün önce geldi, bugün bağlanıyor. Belge değişmez tablodur, eski gün tetikleyicisiz kurulur.
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_mal_kabul DISABLE TRIGGER USER');
      await db.sorgu("UPDATE stok_mal_kabul SET zaman = zaman - interval '20 days' WHERE id = $1", [s1.mk]);
      await db.sorgu('ALTER TABLE stok_mal_kabul ENABLE TRIGGER USER');
    });
    // Eşzamanlı iki bağlama: biri bağlar, öteki 409; teslim bir kez.
    const iki = await Promise.all([bagla('depo', s1.id, { siparisSatirId: sip.siparisSatirId }), bagla('depo', s1.id, { siparisSatirId: sip.siparisSatirId })]);
    assert.deepEqual(iki.map((r) => r.durum).sort(), [200, 409], JSON.stringify(iki.map((r) => r.govde)));
    assert.equal(iki.find((r) => r.durum === 409)?.govde.mesaj, SIPARIS_BAGI_BEKLEMIYOR);
    assert.deepEqual(await teslim(s1.id), { n: 1, m: '4.0000' });
    assert.equal((await o().sahip.tek<{ ayni: boolean }>('SELECT t.zaman = b.zaman AS ayni FROM satin_alma_teslim t, stok_mal_kabul b WHERE t.mal_kabul_satiri_id = $1 AND b.id = $2', [s1.id, s1.mk]))!.ayni,
      true, 'teslim, malın geldiği andadır');
    assert.equal((await bagla('depo', s1.id, { siparisSatirId: sip.siparisSatirId })).durum, 409, 'bağlı satır ikinci kez bağlanmaz');
    const sonra = await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler');
    assert.deepEqual(sonra.govde.satirlar.filter((x) => x.isEmriId === e.fasonIsEmriId).map((x) => x.satirId), [s2.id]);

    // Tetikleyici: bağlı satırın siparişi değişmez; bekleyen satırda başka sütun değişmez.
    const p0001 = (h: unknown) => (h as { code?: string }).code === 'P0001';
    await assert.rejects(o().sahip.sorgu('UPDATE stok_mal_kabul_satiri SET siparis_satir_id = $1 WHERE id = $2', [isSip.siparisSatirId, s1.id]), p0001);
    await assert.rejects(o().sahip.sorgu('UPDATE stok_mal_kabul_satiri SET fason_is_emri_id = $1 WHERE id = $2', [e2.fasonIsEmriId, s2.id]), p0001);
    await assert.rejects(o().sahip.sorgu('UPDATE stok_mal_kabul_satiri SET siparis_satir_id = $1, sayilan_miktar = 3 WHERE id = $2', [sip.siparisSatirId, s2.id]), p0001);

    // Düzeltilmiş belgenin bekleyen satırı listede yok ve bağlanmaz (düzeltme belgesi doğrudan yazılır: API fason dönüşlü belgeyi düzeltmez).
    await o().sahip.sorgu("INSERT INTO stok_mal_kabul (no, tur, duzeltilen_id, kisi_id) VALUES ($1, 'satin_alma', $2, $3)", [`MK-SF4560-${String(s2.mk)}`, s2.mk, yoneticiId]);
    const duz = await bagla('depo', s2.id, { siparisSatirId: sip.siparisSatirId });
    assert.deepEqual([duz.durum, duz.govde.mesaj], [409, SIPARIS_BAGI_BEKLEMIYOR]);
    const son = await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler');
    assert.equal(son.govde.satirlar.some((x) => x.satirId === s2.id), false);
    assert.equal((await teslim(s2.id)).n, 0);
  });

  // 960, 962 a: Tüm işlerden bırakılan fason adımında gidişi depo çıkışı yazar; parça istasyondan firmanın fason konumuna geçer (Yolda'da
  // kalmaz). Dönüş kalemi gidiş çıkınca hazırdır; mal kabul satırı onu dönen adetle kapatır.
  test('960: depo çıkışı fason gidişini yazar, parça firmaya geçer; dönüş mal kabul satırıyla kapanır', async () => {
    const f = await fasonFirmaKur(false);
    const e = await fasonluEmir(f.firmaId);
    const b = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`fason:${String(e.fasonIsEmriId)}`], tasima: 'firma' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const gidis = b.govde.kalemIdleri[0]!;
    const donus = (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE gidis_bekleyen_id = $1', [gidis]))!.id;
    const cikis = await istek('depo', 'POST', `/stok/depo-sevk/${gidis}/cikis`);
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    assert.deepEqual([await bakiye('k.tur', 'istasyon', e.id), await bakiye('k.kod', `YLD-${String(f.firmaId)}`, e.id), await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id)], [0, 0, 9]);
    const kayit = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [e.fasonIsEmriId]);
    assert.equal(kayit?.n, 1, 'gidiş emre bir kez yazılır');

    const sip = await hizmetSiparisi(f.firmaId);
    await karantina();
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId, gidis)).durum, 409, 'gidiş kalemi kabul edilmez');
    const d1 = await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId, donus);
    assert.equal(d1.durum, 200, JSON.stringify(d1.govde));
    const kalem = async () => o().sahip.tek<{ kabul: string | null; bitti: boolean }>('SELECT kabul_adet::text AS kabul, depo_zamani IS NOT NULL AS bitti FROM sevkiyat_bekleyen WHERE id = $1', [donus]);
    assert.deepEqual(await kalem(), { kabul: '4.0000', bitti: false }, 'kısmi kabulde kalem açık');
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 5, e.fasonIsEmriId, donus)).durum, 200);
    assert.deepEqual(await kalem(), { kabul: '9.0000', bitti: true });
    assert.equal(await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), 0);
  });

  // 4699: önceki adım ürettikçe "Fasona gönder" satırı iki listede aynı adetle; kısmi gidişler, gidenin dönüş beklentisi, iki kişi ve geri alma.
  const surenEmir = async (firmaId: number | null, baslamadan?: (e: { id: number; fasonIsEmriId: number }) => Promise<void>) => {
    const m1 = await makineKur();
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
      isEmirleri: [adim(1, { tur: 'makine', id: m1 }), ...[2, 3].map((n) => (firmaId === null
        ? { ...adim(n, null), fasonFirmasiz: true, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 } : adim(n, { tur: 'fason', id: firmaId })))],
    }));
    await baslamadan?.({ id, fasonIsEmriId: isEmriIdleri[1]! });
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    let ilk = true;
    // Ara adımın sayımı girdisiz rotada stok yazmaz; parça istasyona üretim girişiyle konur (fasonluEmir ile aynı).
    const uret = async (adet: number): Promise<void> => {
      assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet })).durum, 200);
      if (ilk) { await ilkParcaOnay(id); ilk = false; }
      const konum = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1]))!.id;
      await o().vt.tx((db) => uretimGirisi(db, yoneticiId, { uretimEmriId: id, malzemeId: urunNo, miktar: String(adet), konumId: konum }));
    };
    return { id, fasonIsEmriId: isEmriIdleri[1]!, sonraki: isEmriIdleri[2]!, uret };
  };
  const depoSatirlari = async (emirId: number) => (await istek<IslerCevabi>('depo', 'GET', '/stok/isler')).govde.satirlar.filter((s) => s.emir?.id === emirId && s.tur === 'fason');
  const emirOp = async (emirId: number, opNo = 20) => (await istek<UretimEmriIsleriCevabi>('depo', 'GET', '/stok/uretim-emri-isleri')).govde.satirlar.find((s) => s.emirId === emirId)!.operasyonlar.find((x) => x.opNo === opNo)!;
  const ozet = (l: readonly IsSatiri[]) => l.map((s) => [s.durum, s.miktar, s.eylemler.map((e) => e.anahtar)]);
  const birakFirma = (anahtar: string) => istek<{ kalemIdleri: number[]; mesaj?: string }>('depo', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima: 'firma' });
  const cikisYap = (kalemId: number, adet?: number) => istek<{ mesaj?: string }>('depo', 'POST', `/stok/depo-sevk/${String(kalemId)}/cikis`, adet === undefined ? undefined : { adet });
  const gidenler = async (isEmriId: number) => (await o().sahip.sorgu<{ adet: number }>("SELECT adet FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' ORDER BY id", [isEmriId])).map((h) => h.adet);
  const beklenenDonus = async (isEmriId: number) => Number((await o().sahip.tek<{ n: string }>(
    "SELECT COALESCE(sum(adet), 0)::text AS n FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason-donus' AND kaldirildi IS NULL", [isEmriId]))!.n);

  test('4699: üretildiği kadar "Fasona gönder" iki listede aynı; 5 git + 5 git, dönüş beklenen ve kabul 10, sonraki adım girişi 10', async () => {
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const firma = (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [f.firmaId]))!.ad;
    assert.deepEqual(await depoSatirlari(e.id), [], 'üretilmemiş, siparişsiz adım iş değildir');
    await e.uret(5);
    const [siparissiz] = await depoSatirlari(e.id);
    assert.deepEqual([siparissiz?.nereye, siparissiz?.aciklama, siparissiz?.miktar, siparissiz?.birak], [firma, 'Sipariş yok', '5', `fason:${String(e.fasonIsEmriId)}`]);
    assert.deepEqual((await emirOp(e.id)).siparisler, []);

    const sip = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [sip.siparisSatirId, e.fasonIsEmriId]);
    await o().sahip.sorgu("UPDATE satin_alma_siparis p SET no = $2 FROM satin_alma_siparis_satiri s WHERE s.id = $1 AND p.talep_id = s.talep_id", [sip.siparisSatirId, `ORN-4699-${String(e.id)}`]);
    await o().sahip.sorgu("UPDATE satin_alma_teklif t SET tedarikci_adi = 'ORN Fasoncu' FROM satin_alma_siparis_satiri s WHERE s.id = $1 AND t.id = s.teklif_id", [sip.siparisSatirId]);
    const l = await depoSatirlari(e.id);
    assert.deepEqual(ozet(l), [['Gidecek', '5', ['fasona-gonder']]], 'gidiş ve dönüş tek satır; parça gitmeden Kabul et yok');
    assert.equal(l[0]!.no, `ORN-4699-${String(e.id)}`);
    const op = await emirOp(e.id);
    assert.deepEqual([op.durumMetni, op.siparisler], ['Gidecek 5', [{ no: `ORN-4699-${String(e.id)}`, firma: 'ORN Fasoncu', miktar: '10', birim: 'adet' }]]);
    assert.deepEqual(op.isler.map((s) => [s.anahtar, s.miktar, s.birak]), l.map((s) => [s.anahtar, s.miktar, s.birak]), 'iki liste aynı satır');

    const b1 = await birakFirma(l[0]!.birak!);
    assert.equal(b1.durum, 200, JSON.stringify(b1.govde));
    assert.deepEqual(ozet(await depoSatirlari(e.id)), [['Gidecek', '5', ['sevk-et']]], 'bırakılınca tek satır, son çıkış');
    assert.equal((await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).durum, 409, 'aynı parça ikinci kez bırakılmaz');
    // Ekranda 5 görünürken 2 parça daha üretilir: çıkış görülen 5'i yazar, kalan 2 sonraki gidiştir.
    await e.uret(2);
    assert.deepEqual(ozet(await depoSatirlari(e.id)), [['Gidecek', '7', ['sevk-et']]]);
    const fazla = await cikisYap(b1.govde.kalemIdleri[0]!, 8);
    assert.deepEqual([fazla.durum, fazla.govde.mesaj], [409, 'Gidecek adet değişti: ekranda 8, şimdi 7. Listeyi yenileyin.']);
    assert.deepEqual(await gidenler(e.fasonIsEmriId), [], 'reddedilen çıkış hiçbir şey yazmaz');
    const c1 = await cikisYap(b1.govde.kalemIdleri[0]!, 5);
    assert.equal(c1.durum, 200, JSON.stringify(c1.govde));
    assert.deepEqual([await gidenler(e.fasonIsEmriId), await beklenenDonus(e.fasonIsEmriId)], [[5], 5]);
    assert.equal(await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), 5);
    assert.deepEqual(ozet(await depoSatirlari(e.id)), [['Gidecek', '2', ['fasona-gonder', 'kabul-et']]], 'kalan gider, firmadaki aynı satırdan kabul edilir');
    assert.equal((await emirOp(e.id)).durumMetni, 'Fasonda 5 · Gidecek 2');

    // K1: kalan 3 de üretilir; ikinci gidiş 5. Adet verilmezse o an gidecek adet yazılır.
    await e.uret(3);
    const bitir = await terminal(e.id, 'bitir', {});
    assert.equal(bitir.durum, 200, JSON.stringify(bitir.govde));
    const b2 = await birakFirma((await depoSatirlari(e.id))[0]!.birak!);
    assert.equal(b2.durum, 200, JSON.stringify(b2.govde));
    assert.equal((await cikisYap(b2.govde.kalemIdleri[0]!)).durum, 200);
    assert.deepEqual([await gidenler(e.fasonIsEmriId), await beklenenDonus(e.fasonIsEmriId)], [[5, 5], 10], 'beklenen dönüş giden toplamı');
    assert.deepEqual(ozet(await depoSatirlari(e.id)).map((x) => x[2]), [['kabul-et']], 'gidecek kalmadı, dönüş satırı');
    await karantina();
    const donusler = await o().sahip.sorgu<{ id: number }>("SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason-donus' ORDER BY id", [e.fasonIsEmriId]);
    for (const d of donusler) {
      const k = await fasonKabulu(sip.siparisSatirId, urunNo, 5, e.fasonIsEmriId, d.id);
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
    }
    const karar = await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.fasonIsEmriId)}/karar`, { serbest: 10 });
    assert.equal(karar.durum, 200, JSON.stringify(karar.govde));
    const tamamla = await fason(e.id, e.fasonIsEmriId, 'fason-tamamla', {});
    assert.equal(tamamla.durum, 200, JSON.stringify(tamamla.govde));
    const giren = await o().vt.okumaTx((db) => fasonGonderimleri(db, [{ isEmriId: e.sonraki, uretimEmriId: e.id, adet: 10 }]));
    assert.equal(giren.get(e.sonraki)?.gonderilebilir, 10, 'sonraki adıma giren');
  });

  test('4746: firmadaki parça, siparişi ve sevkiyat kalemi olmasa da iki listede "Fasondan dönecek" satırıdır; kısmi dönüşte kalanla durur, siparişi açılınca ikinci satır olmaz', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const firma = (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [f.firmaId]))!.ad;
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await depoSatirlari(e.id)).some((s) => s.anahtar.startsWith('fasonda:')), false, 'gitmemiş parça dönmez');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET depo_zamani = now(), depo_kisi_id = $2 WHERE uretim_emri_id = $1 AND kaynak = 'fason'", [e.id, yoneticiId]);
    const satirlar = async () => {
      const l = await depoSatirlari(e.id);
      const al = (x: readonly IsSatiri[]) => x.map((s) => [s.anahtar, s.ozet, s.nereden, s.miktar, s.eylemler.map((y) => y.anahtar)]);
      assert.deepEqual(al((await emirOp(e.id)).isler), al(l), 'iki liste aynı satır');
      return al(l);
    };
    const donecek = (adet: string) => [[`fasonda:${String(e.fasonIsEmriId)}`, 'Fasondan dönecek', firma, adet, ['kabul-et']]];
    assert.deepEqual(await satirlar(), donecek('9'));
    const kabul = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '6', fasonIsi: { isEmriId: e.fasonIsEmriId } }] });
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
    assert.deepEqual(await satirlar(), donecek('3'), 'kısmi dönüş işi kapatmaz');
    const operator = (await istek<IslerCevabi>('operator', 'GET', '/stok/isler')).govde.satirlar?.find((s) => s.anahtar === `fasonda:${String(e.fasonIsEmriId)}`);
    assert.deepEqual(operator?.eylemler ?? [], [], 'kabul yetkisi olmayana düğme gitmez');

    const sip = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [sip.siparisSatirId, e.fasonIsEmriId]);
    assert.deepEqual((await satirlar()).map((s) => s[0]), [`siparis:${String(sip.siparisSatirId)}`]);
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 3, e.fasonIsEmriId)).durum, 200);
    assert.equal((await satirlar()).some((s) => String(s[0]).startsWith('fasonda:')), false);
  });

  test('4708: depo listesindeki fason dönüşü siparişsiz de siparişli de kabul edilir; ekranın okuduğu iş, sipariş ve kalem birbirini tutar', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const gidenEmir = async () => {
      const e = await surenEmir(f.firmaId);
      await e.uret(5);
      const b = await birakFirma(`fason:${String(e.fasonIsEmriId)}`);
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      assert.equal((await cikisYap(b.govde.kalemIdleri[0]!)).durum, 200);
      return e;
    };
    interface Kalem { kalemId: number; is: string; kaynak: string; isEmriId: number | null; adet: string; kabulAdet: string | null; siparisSatirId: number | null }
    const donusKalemleri = async (isEmriId: number) => (await istek<{ satirlar: Kalem[] }>('depo', 'GET', '/stok/depo-sevk')).govde.satirlar
      .filter((k) => k.isEmriId === isEmriId && k.is === 'kabul');
    const acikSiparisler = async (isEmriId: number) => (await istek<AcikSiparisSatirlariCevabi>('depo', 'GET', '/stok/acik-siparis-satirlari')).govde.satirlar.filter((x) => x.isEmriId === isEmriId);
    const kabulEt = (tur: string, satir: object) => istek<{ mesaj?: string }>('depo', 'POST', '/stok/mal-kabul', { tur, irsaliyeNo: '', irsaliyeTarihi: null, satirlar: [satir] });

    const e = await gidenEmir();
    const [kalem, ...baska] = await donusKalemleri(e.fasonIsEmriId);
    assert.deepEqual([baska.length, kalem!.kaynak, Number(kalem!.adet), kalem!.siparisSatirId], [0, 'fason-donus', 5, null]);
    assert.deepEqual(await acikSiparisler(e.fasonIsEmriId), []);
    const is = (await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?isEmriId=${String(e.fasonIsEmriId)}`)).govde.isler.find((x) => x.isEmriId === e.fasonIsEmriId)!;
    assert.equal(is.gonderilen - is.donen, 5);
    const satir = { malzemeId: is.donenKart.malzemeId, miktar: '2', parti: null, ambalaj: null, sevkKalemiId: kalem!.kalemId };
    const issiz = await kabulEt('diger', satir);
    assert.deepEqual([issiz.durum, issiz.govde.mesaj], [400, 'Bu kalem bir fason dönüşüdür; satır aynı fason işine bağlanır.']);
    const ilk = await kabulEt('satin_alma', { ...satir, fasonIsi: { isEmriId: e.fasonIsEmriId } });
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.deepEqual((await donusKalemleri(e.fasonIsEmriId)).map((k) => [Number(k.adet), Number(k.kabulAdet)]), [[5, 2]], 'kısmi kabulde kalem açık kalır');
    const kalan = await kabulEt('satin_alma', { ...satir, miktar: '3', fasonIsi: { isEmriId: e.fasonIsEmriId } });
    assert.equal(kalan.durum, 200, JSON.stringify(kalan.govde));
    assert.deepEqual(await donusKalemleri(e.fasonIsEmriId), []);
    const bekleyen = (await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler')).govde.satirlar.filter((x) => x.isEmriId === e.fasonIsEmriId);
    assert.deepEqual(bekleyen.map((x) => Number(x.miktar)).sort(), [2, 3], 'siparişsiz dönüş sipariş bağı bekler');

    const s = await gidenEmir();
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [siparisSatirId, s.fasonIsEmriId]);
    assert.deepEqual((await acikSiparisler(s.fasonIsEmriId)).map((x) => [x.id, x.malzemeTur]), [[siparisSatirId, 'hizmet']]);
    const [sipKalemi] = await donusKalemleri(s.fasonIsEmriId);
    const siparisli = await kabulEt('satin_alma', { ...satir, miktar: '5', sevkKalemiId: sipKalemi!.kalemId, siparisSatirId, fasonIsi: { isEmriId: s.fasonIsEmriId } });
    assert.equal(siparisli.durum, 200, JSON.stringify(siparisli.govde));
    assert.deepEqual(await donusKalemleri(s.fasonIsEmriId), []);
    assert.equal((await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler')).govde.satirlar.some((x) => x.isEmriId === s.fasonIsEmriId), false);
  });

  test('4708: dönüş siparişin satırından kabul edilince Depo işlerindeki kalemi de düşer; aynı dönüş ikinci kez girmez', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const gidenEmir = async () => {
      const e = await surenEmir(f.firmaId);
      await e.uret(5);
      const b = await birakFirma(`fason:${String(e.fasonIsEmriId)}`);
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      assert.equal((await cikisYap(b.govde.kalemIdleri[0]!)).durum, 200);
      return e;
    };
    interface Kalem { kalemId: number; is: string; isEmriId: number | null; adet: string; kabulAdet: string | null }
    const kalemler = async (isEmriId: number) => (await istek<{ satirlar: Kalem[] }>('depo', 'GET', '/stok/depo-sevk')).govde.satirlar.filter((k) => k.isEmriId === isEmriId && k.is === 'kabul');
    const donen = async (isEmriId: number) => (await o().sahip.tek<{ n: number }>("SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [isEmriId]))!.n;
    await gidenEmir(); // aynı firmada başka emrin parçası: ikinci kabul onu düşmemeli
    const e = await gidenEmir();
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [siparisSatirId, e.fasonIsEmriId]);
    const [kalem] = await kalemler(e.fasonIsEmriId);
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 3, e.fasonIsEmriId)).durum, 200);
    assert.deepEqual((await kalemler(e.fasonIsEmriId)).map((k) => [Number(k.adet), Number(k.kabulAdet)]), [[5, 3]]);
    // Firmada 2 kaldı: 5 yazılıp 3'ü bildirilince 2 girer, kalem listeden düşer. 4827: kalemin kabul adedi girilen değil işlenendir (2).
    const son = await istek<{ belge: { id: number } }>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{
      malzemeId: urunNo, miktar: '5', siparisSatirId, sevkKalemiId: kalem!.kalemId, fasonIsi: { isEmriId: e.fasonIsEmriId, fazlaBildirimi: 3 },
    }] });
    assert.equal(son.durum, 200, JSON.stringify(son.govde));
    assert.deepEqual([await kalemler(e.fasonIsEmriId), await donen(e.fasonIsEmriId)], [[], 5]);
    assert.equal(Number((await o().sahip.tek<{ n: string }>('SELECT kabul_adet AS n FROM sevkiyat_bekleyen WHERE id = $1', [kalem!.kalemId]))!.n), 2);
    const k = await gidenEmir();
    await firmadaRedYap(k.id, f.firmaId, 2);
    const [redli] = await kalemler(k.fasonIsEmriId);
    const redliKabul = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '7', sevkKalemiId: redli!.kalemId, fasonIsi: { isEmriId: k.fasonIsEmriId, fazlaBildirimi: 2 } }] });
    assert.equal(redliKabul.durum, 200, JSON.stringify(redliKabul.govde));
    assert.equal(Number((await o().sahip.tek<{ n: string }>('SELECT kabul_adet AS n FROM sevkiyat_bekleyen WHERE id = $1', [redli!.kalemId]))!.n), 5, 'red dönen 2 parça da geldi: kalem 3 sağlamla açık kalmaz');
    const yine = await Promise.all([fasonKabulu(siparisSatirId, urunNo, 5, e.fasonIsEmriId, kalem!.kalemId), fasonKabulu(siparisSatirId, urunNo, 5, e.fasonIsEmriId)]);
    assert.deepEqual([yine.map((x) => x.durum), await donen(e.fasonIsEmriId)], [[400, 400], 5]);
  });

  // Kalemin üç listedeki hâli: Tüm işlerde aşama ve kabul adedi, Bekleyenlerde var mı, Depo işlerinde kabul adedi (null: yok).
  interface TumSatir { kalemId: number | null; asama: string; depo: { kabulAdet: string | null } | null }
  const ucYer = async (kalemId: number) => {
    const t = (await istek<{ satirlar: TumSatir[] }>('planlama_proje', 'GET', '/sevkiyat/tum-isler?baslangic=2026-01-01&bitis=2099-12-31')).govde.satirlar.find((x) => x.kalemId === kalemId)!;
    const b = (await istek<{ bekleyenler: { id: number }[] }>('planlama_proje', 'GET', '/sevkiyat/bekleyenler')).govde.bekleyenler.some((x) => x.id === kalemId);
    const d = (await istek<{ satirlar: { kalemId: number; kabulAdet: string | null }[] }>('depo', 'GET', '/stok/depo-sevk')).govde.satirlar.find((x) => x.kalemId === kalemId);
    return [t.asama, t.depo?.kabulAdet ?? null, b, d === undefined ? null : Number(d.kabulAdet ?? 0)];
  };

  test('4767: siparişten kabul edilen fason dönüşü Tüm işler, Bekleyenler ve Depo işlerinde beklemez; kısmi kabulde kalan bekler', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    // Dönüş kalemini üç yol açar: gidişin bırakılması, satın almanın teslim yöntemi (firma getirir) ve aynısı bizim aracımızla.
    for (const yol of ['bırakma', 'alım', 'alım, bizim araç'] as const) {
      const e = await surenEmir(f.firmaId);
      await e.uret(5);
      const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
      const { talepId } = (await o().sahip.tek<{ talepId: string }>('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2, miktar = 5 WHERE id = $1 RETURNING talep_id AS "talepId"', [siparisSatirId, e.fasonIsEmriId]))!;
      if (yol === 'bırakma') assert.equal((await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).durum, 200);
      else {
        await o().vt.tx((db) => alimYansit(db, { talepId, talepNo: 'ORN-T-4767', kisiId: yoneticiId, alimlar: [
          { firmaId: f.firmaId, istenenTarih: null, tasima: 'firma', siparisSatiriId: siparisSatirId, uretimEmriId: e.id, isEmriId: e.fasonIsEmriId, malzemeNo: urunNo, adet: '5' }] }));
      }
      const kalemler = await o().sahip.sorgu<{ id: number; yon: string }>('SELECT id, yon FROM sevkiyat_bekleyen WHERE is_emri_id = $1 ORDER BY id', [e.fasonIsEmriId]);
      const [gidis, donus] = ['gidis', 'gelis'].map((y) => kalemler.filter((k) => k.yon === y).map((k) => k.id));
      assert.deepEqual([gidis!.length, donus!.length], [1, 1], yol);
      assert.equal((await cikisYap(gidis![0]!)).durum, 200);
      const biz = yol === 'alım, bizim araç';
      if (biz) await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'biz' WHERE id = $1", [donus![0]!]);
      const bekler = biz ? 'havuzda' : 'depoda';
      const kabulEt = async (adet: number, kalemId?: number) => {
        const c = await fasonKabulu(siparisSatirId, urunNo, adet, e.fasonIsEmriId, kalemId);
        assert.equal(c.durum, 200, `${yol}: ${JSON.stringify(c.govde)}`);
      };
      assert.deepEqual(await ucYer(donus![0]!), [bekler, null, biz, biz ? null : 0], yol);
      await kabulEt(2);
      assert.deepEqual(await ucYer(donus![0]!), [bekler, '2', biz, biz ? null : 2], `${yol}: 3 adet beklenir`);
      // Kalanı kalemden kabul edilse de siparişten gelen 2 ile birlikte tamamdır.
      await kabulEt(3, yol === 'alım' ? donus![0]! : undefined);
      assert.deepEqual(await ucYer(donus![0]!), ['tamamlandi', '5', false, null], yol);
      // Fason adımı tamamlanınca fason dönüşü kalkar, satın almanın alımı kalır: gelmiş mal yeniden beklenmez.
      assert.equal((await terminal(e.id, 'bitir', {})).durum, 200);
      const tamam = await fason(e.id, e.fasonIsEmriId, 'fason-tamamla', {});
      assert.equal(tamam.durum, 200, `${yol}: ${JSON.stringify(tamam.govde)}`);
      const kalkti = (await o().sahip.tek<{ x: boolean }>('SELECT kaldirildi IS NOT NULL AS x FROM sevkiyat_bekleyen WHERE id = $1', [donus![0]!]))!.x;
      assert.equal(kalkti, yol === 'bırakma', yol);
      if (!kalkti) assert.deepEqual(await ucYer(donus![0]!), ['tamamlandi', '5', false, null], `${yol}: adım tamamlandı`);
    }

    // Kalemsiz gidip dönen 5, sonra bırakılan ve gidişi depodan çıkmamış kalemi kapatmaz.
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [siparisSatirId, e.fasonIsEmriId]);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 5 })).durum, 200);
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 5, e.fasonIsEmriId)).durum, 200);
    await e.uret(5);
    const gidis = (await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).govde.kalemIdleri[0]!;
    const donus = (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE gidis_bekleyen_id = $1', [gidis]))!.id;
    assert.deepEqual(await ucYer(donus), ['bekliyor', null, false, null], 'gidişi çıkmadı');
    assert.equal((await cikisYap(gidis)).durum, 200);
    assert.deepEqual(await ucYer(donus), ['depoda', null, false, 0], 'gidişi çıktı, dönüşü beklenir');
  });

  test('4767: firmada hurda yazılan parça dönmüş sayılır, kalem onu beklemez', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2, miktar = 5 WHERE id = $1', [siparisSatirId, e.fasonIsEmriId]);
    assert.equal((await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).durum, 200);
    const kalem = async (yon: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND yon = $2', [e.fasonIsEmriId, yon]))!.id;
    assert.equal((await cikisYap(await kalem('gidis'))).durum, 200);
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 4, e.fasonIsEmriId)).durum, 200);
    assert.deepEqual(await ucYer(await kalem('gelis')), ['depoda', '4', false, 4]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman) VALUES ($1, 'donus', 0, 1, $2, now())", [e.fasonIsEmriId, yoneticiId]);
    assert.deepEqual(await ucYer(await kalem('gelis')), ['tamamlandi', '5', false, null]);
  });

  test('4767: seferi iptal edilen dönüşün kabulü yeniden bekleyen kalemde görünür; kabul edilmiş ama aracı yola çıkmamış iş planda kalır', async () => {
    await karantina();
    const f = await fasonFirmaKur(true);
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2, miktar = 5 WHERE id = $1', [siparisSatirId, e.fasonIsEmriId]);
    assert.equal((await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).durum, 200);
    const kalemler = async (yon: string) => (await o().sahip.sorgu<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND yon = $2 ORDER BY id DESC', [e.fasonIsEmriId, yon])).map((k) => k.id);
    assert.equal((await cikisYap((await kalemler('gidis'))[0]!)).durum, 200);
    const [ilk] = await kalemler('gelis');
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'biz' WHERE id = $1", [ilk]);
    const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date + 7, 'YYYY-MM-DD') AS g"))!.g;
    const iseCevir = async (kalem: number) => {
      const c = await istek<{ is: { id: number } }>('depo', 'POST', `/sevkiyat/bekleyenler/${String(kalem)}/ise-cevir`, {
        tarih, tur: 'alim', alisNoktasiId: f.noktaId, birakisNoktasiId: null, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
        alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.is.id;
    };
    const is = await iseCevir(ilk!);
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 2, e.fasonIsEmriId)).durum, 200);
    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${String(is)}/iptal-et`)).durum, 200);
    const [yeni] = await kalemler('gelis');
    assert.deepEqual(await ucYer(yeni!), ['havuzda', '2', true, null]);
    await iseCevir(yeni!);
    assert.equal((await fasonKabulu(siparisSatirId, urunNo, 3, e.fasonIsEmriId)).durum, 200);
    assert.deepEqual((await ucYer(yeni!)).slice(0, 2), ['havuzda', '5']);
  });

  test('4769: malzeme siparişinin alımı bütün satırları teslim alınınca kapanır; kısmi teslim ne satırdan ne kalemden kapatır, düzeltme yeniden açar', async () => {
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const f = await fasonFirmaKur(false);
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [f.firmaId]);
    // İki satırlı malzeme siparişi: 5 ve 4 adet.
    const malzemeSiparisi = async () => {
      const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
      const s = (await o().sahip.tek<{ talepId: string; katalogId: string }>(`UPDATE satin_alma_siparis_satiri s SET miktar = 5 FROM satin_alma_talep_kalemi k
        WHERE s.id = $1 AND k.talep_id = s.talep_id AND k.id = s.kalem_id RETURNING s.talep_id AS "talepId", k.katalog_id AS "katalogId"`, [siparisSatirId]))!;
      await o().sahip.sorgu('UPDATE satin_alma_katalog SET malzeme_no = $1 WHERE id = $2', [urunNo, s.katalogId]);
      await o().sahip.sorgu('UPDATE satin_alma_teklif SET firma_id = $1 WHERE talep_id = $2', [f.firmaId, s.talepId]);
      const kalemId = randomUUID();
      await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 2, 'Deneme kalem 2', $3)", [s.talepId, kalemId, s.katalogId]);
      const ikinci = (await o().sahip.tek<{ id: number }>(`INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim)
        SELECT talep_id, teklif_id, $2, 4, 'adet' FROM satin_alma_siparis_satiri WHERE id = $1 RETURNING id`, [siparisSatirId, kalemId]))!.id;
      return { talepId: s.talepId, satirlar: [siparisSatirId, ikinci] as const };
    };
    const kabulEt = async (satirlar: { satir: number; adet: number; kalem?: number }[]) => {
      const c = await istek<{ belge: { id: number } }>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: satirlar.map((x) => ({
        malzemeId: urunNo, miktar: String(x.adet), siparisSatirId: x.satir, ...(x.kalem === undefined ? {} : { sevkKalemiId: x.kalem }) })) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.belge.id;
    };
    const iptal = async (belge: number) => assert.equal((await istek('depo', 'POST', `/stok/mal-kabuller/${String(belge)}/duzelt`, { satirlar: [] })).durum, 200);
    const alimAc = async (tasima: 'biz' | 'firma') => {
      const { talepId, satirlar } = await malzemeSiparisi();
      await o().vt.tx((db) => alimYansit(db, { talepId, talepNo: 'ORN-T-4769', kisiId: yoneticiId, alimlar: [{ firmaId: f.firmaId, istenenTarih: null, tasima }] }));
      return { kalem: (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE talep_id = $1', [talepId]))!.id, bir: satirlar[0], iki: satirlar[1] };
    };

    for (const tasima of ['biz', 'firma'] as const) {
      const biz = tasima === 'biz';
      const bekler = [biz ? 'havuzda' : 'depoda', null, biz, biz ? null : 0];
      const { kalem, bir, iki } = await alimAc(tasima);
      await kabulEt([{ satir: bir, adet: 5 }]);
      await kabulEt([{ satir: iki, adet: 3 }]);
      assert.deepEqual(await ucYer(kalem), bekler, `${tasima}: ikinci satırın biri gelmedi`);
      const son = await kabulEt([{ satir: iki, adet: 1 }]);
      assert.deepEqual(await ucYer(kalem), ['tamamlandi', null, false, null], tasima);
      await iptal(son);
      assert.deepEqual(await ucYer(kalem), bekler, `${tasima}: düzeltilen teslim yeniden beklenir`);
    }

    // Aynı sipariş Depo işlerindeki kalemden: ilk kısmi kabul kapatmaz, iki satır tek belgede kabul edilir.
    const { kalem, bir, iki } = await alimAc('firma');
    await kabulEt([{ satir: bir, adet: 2, kalem }]);
    assert.deepEqual(await ucYer(kalem), ['depoda', '2.0000', false, 2]);
    const son = await kabulEt([{ satir: bir, adet: 3, kalem }, { satir: iki, adet: 4, kalem }]);
    const kapali = async () => (await o().sahip.tek<{ x: boolean }>('SELECT depo_zamani IS NOT NULL AS x FROM sevkiyat_bekleyen WHERE id = $1', [kalem]))!.x;
    assert.deepEqual([await kapali(), await ucYer(kalem)], [true, ['tamamlandi', '9.0000', false, null]]);
    await iptal(son);
    assert.deepEqual([await kapali(), await ucYer(kalem)], [false, ['depoda', '2.0000', false, 2]]);

    // Logo'da eksik kapatılan siparişin kalanı gelmez, depo onu beklemez.
    await o().sahip.sorgu("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-LOGO-4769', logo_kapatma_durumu = 'gonderildi' WHERE talep_id = (SELECT talep_id FROM satin_alma_siparis_satiri WHERE id = $1)", [bir]);
    assert.deepEqual(await ucYer(kalem), ['tamamlandi', '2.0000', false, null]);

    // Tüm işlerden bırakılan tek satırlık alım: satırdan gelen iki adet düşer, kalan üçü beklenir.
    const tekSatir = (await malzemeSiparisi()).satirlar[0];
    const satirKalemi = (await birakFirma(`alim:${String(tekSatir)}`)).govde.kalemIdleri[0]!;
    await kabulEt([{ satir: tekSatir, adet: 2 }]);
    assert.deepEqual(await ucYer(satirKalemi), ['depoda', '2', false, 2]);
    // Yalnız alım okununca da (taşıması değişen kalemin cevabı) satırdan gelen adet yazar.
    for (const tasima of ['biz', 'firma']) {
      const c = await istek<{ satir: TumSatir }>('planlama_proje', 'POST', `/sevkiyat/kalemler/${String(satirKalemi)}/tasima`, { tasima });
      assert.deepEqual([c.durum, c.govde.satir?.depo?.kabulAdet], [200, '2'], JSON.stringify(c.govde));
    }
    await kabulEt([{ satir: tekSatir, adet: 3 }]);
    assert.deepEqual(await ucYer(satirKalemi), ['tamamlandi', '5', false, null]);

    // Siparişinin satırı okunamayan (teklifi firmasız) alım, kalanı bilinmediği için ilk kabulde kapanır; açık kalıp takılmaz.
    const firmasiz = await alimAc('firma');
    await o().sahip.sorgu('UPDATE satin_alma_teklif SET firma_id = NULL WHERE talep_id = (SELECT talep_id FROM satin_alma_siparis_satiri WHERE id = $1)', [firmasiz.bir]);
    await kabulEt([{ satir: firmasiz.bir, adet: 2, kalem: firmasiz.kalem }]);
    assert.deepEqual(await ucYer(firmasiz.kalem), ['tamamlandi', '2.0000', false, null]);
  });

  test('4769: fason dönüşünü sipariş değil firmadaki parça kapatır; siparişi Logo\'da kapatılsa da firmadaki parça beklenir', async () => {
    await karantina();
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
    const { talepId } = (await o().sahip.tek<{ talepId: string }>('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2, miktar = 5 WHERE id = $1 RETURNING talep_id AS "talepId"', [siparisSatirId, e.fasonIsEmriId]))!;
    await o().vt.tx((db) => alimYansit(db, { talepId, talepNo: 'ORN-T-4769F', kisiId: yoneticiId, alimlar: [
      { firmaId: f.firmaId, istenenTarih: null, tasima: 'firma', siparisSatiriId: siparisSatirId, uretimEmriId: e.id, isEmriId: e.fasonIsEmriId, malzemeNo: urunNo, adet: '5' }] }));
    const kalem = async (yon: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND yon = $2', [e.fasonIsEmriId, yon]))!.id;
    assert.equal((await cikisYap(await kalem('gidis'))).durum, 200);
    await o().sahip.sorgu("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-LOGO-4769F', logo_kapatma_durumu = 'gonderildi' WHERE talep_id = $1", [talepId]);
    assert.deepEqual(await ucYer(await kalem('gelis')), ['depoda', null, false, 0]);
  });

  test('4699: iki kişi aynı anda gönderir ya da bırakırsa biri 409 alır, parça bir kez gider; geri alınan çıkışın dönüşü kabul edilemez', async () => {
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    // Adımın kilidi dışarıdan tutulur: iki bırakma da kilitte bekler (kilitsiz bırakma burada beklemeden biterdi), sonra yalnız biri açar.
    const birakis = await Promise.all(await o().vt.tx(async (db) => {
      await islemKilidiAl(db, 'sevkiyat-fason-adimi', e.fasonIsEmriId);
      const ikisi = [birakFirma(`fason:${String(e.fasonIsEmriId)}`), birakFirma(`fason:${String(e.fasonIsEmriId)}`)];
      const bekleyen = async () => (await o().vt.tek<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype = 'advisory' AND pg_backend_pid() <> pid AND $1 = ANY(pg_blocking_pids(pid))",
        [(await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid]))!.n;
      const son = Date.now() + 15_000;
      while (Date.now() < son && await bekleyen() < 2) await new Promise((r) => { setTimeout(r, 10); });
      assert.equal(await bekleyen(), 2, 'iki bırakma da adımın kilidinde');
      return ikisi;
    }));
    assert.deepEqual(birakis.map((c) => c.durum).sort(), [200, 409], JSON.stringify(birakis.map((c) => c.govde)));
    const kalem = birakis.find((c) => c.durum === 200)!.govde.kalemIdleri[0]!;
    // Bırakıldıktan sonra bir parça daha üretilir: giden ve beklenen dönüş 6 olur.
    await e.uret(1);
    const cikislar = await Promise.all([cikisYap(kalem, 6), cikisYap(kalem, 6)]);
    assert.deepEqual(cikislar.map((c) => c.durum).sort(), [200, 409], JSON.stringify(cikislar.map((c) => c.govde)));
    assert.deepEqual([await gidenler(e.fasonIsEmriId), await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), await beklenenDonus(e.fasonIsEmriId)], [[6], 6, 6]);

    // K4: çıkış geri alınınca parça yeniden depoda çıkış bekler, dönüşü hazır değildir; dönüşü kabul edilmiş çıkış geri alınmaz.
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const donus = (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE gidis_bekleyen_id = $1', [kalem]))!.id;
    const geri = await istek('depo', 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`);
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.equal((await emirOp(e.id)).durumMetni, 'Gidecek 6');
    assert.deepEqual((await depoSatirlari(e.id)).map((s) => [s.aciklama, s.eylemler.map((x) => x.anahtar), s.adetSabit]), [['Sipariş yok', ['sevk-et'], true]], 'son çıkış bekleyen satır siparişi yazar; gidişi yazılmıştır');
    // Gidiş 4'e düzeltilince beklenen dönüş de 4 olur; düzeltilen iki parça yeniden gidecektir.
    const hareket = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [e.fasonIsEmriId]))!.id;
    const duzelt = await fason(e.id, e.fasonIsEmriId, `fason-gidis/${String(hareket)}/duzelt`, { dogruAdet: 4, gerekce: 'Fazla yazıldı' });
    assert.equal(duzelt.durum, 200, JSON.stringify(duzelt.govde));
    assert.equal(await beklenenDonus(e.fasonIsEmriId), 4);
    const sip = await hizmetSiparisi(f.firmaId);
    await karantina();
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId, donus)).durum, 409, 'gitmemiş parçanın dönüşü kabul edilmez');
    // 4708: yazılmış gidişte başka adet sessizce yok sayılmaz, reddedilir; hiçbir şey yazılmaz.
    const sabit = (await depoSatirlari(e.id)).filter((s) => s.adetSabit === true).map((s) => s.miktar);
    const baska = await cikisYap(kalem, 3);
    assert.deepEqual([sabit, baska.durum, baska.govde.mesaj], [['4'], 409, 'Bu gidiş 4 adet olarak yazılmış; 3 adet çıkamaz. Listeyi yenileyin.']);
    assert.equal(await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), 0);
    assert.equal((await cikisYap(kalem, 4)).durum, 200);
    assert.equal((await gidenler(e.fasonIsEmriId)).filter((x) => x > 0).length, 1, 'yeniden çıkış ikinci gidiş yazmaz');
    assert.equal(await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id), 4);
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId, donus)).durum, 200);
    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`)).durum, 409, 'dönüşü kabul edilmiş çıkış geri alınmaz');
  });

  // 4708: Gönder penceresinde az adet yazılır, kalan listede bekler. Çıkış Logo'ya giden malzeme fişi açmaz: satın alma irsaliyesi dönüşün
  // mal kabulündendir, gidiş de fiş olsaydı aynı parça iki kez yazılırdı.
  test('4708: 9 üretildi, 4 gönderildi: 5 listede kalır, Logo fişi açılmaz; arşive alınan emirde satır düşer ve çıkış 409', async () => {
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    await e.uret(9);
    const fisler = () => o().vt.okumaTx(async (db) => ({ emrin: await emirlerinMalzemeFisleri(db, [e.id]), hepsi: await malzemeFisiDegisiklikleri(db, { zaman: null, id: 0, sinir: 100_000 }) }));
    const once = await fisler();
    const b1 = await birakFirma((await depoSatirlari(e.id))[0]!.birak!);
    assert.equal((await cikisYap(b1.govde.kalemIdleri[0]!, 4)).durum, 200);
    assert.deepEqual([await gidenler(e.fasonIsEmriId), await bakiye('k.kod', `FSN-${String(f.firmaId)}`, e.id)], [[4], 4]);
    assert.deepEqual(ozet(await depoSatirlari(e.id)), [['Gidecek', '5', ['fasona-gonder']]], 'kalan yeniden gönderilebilir');
    assert.deepEqual(await fisler(), once, 'fason çıkışı Logo fişi açmaz, var olanı değiştirmez');

    const b2 = await birakFirma((await depoSatirlari(e.id))[0]!.birak!);
    assert.deepEqual(ozet(await depoSatirlari(e.id)), [['Gidecek', '5', ['sevk-et']]]);
    const { surum } = (await istek<{ surum: number }>('planlama_proje', 'GET', `/adimli-emirler/${String(e.id)}/arsiv-onizleme`)).govde;
    const arsiv = await istek('planlama_proje', 'POST', `/adimli-emirler/${String(e.id)}/arsive-al`, { surum, onay: true });
    assert.equal(arsiv.durum, 200, JSON.stringify(arsiv.govde));
    assert.deepEqual((await depoSatirlari(e.id)).flatMap((s) => s.eylemler.map((x) => x.anahtar)).filter((a) => a !== 'kabul-et'), [], 'arşive alınan emrin gidişi gönderilmez');
    const ret = await cikisYap(b2.govde.kalemIdleri[0]!, 5);
    assert.equal(ret.durum, 409, JSON.stringify(ret.govde));
    assert.deepEqual(await gidenler(e.fasonIsEmriId), [4]);
  });

  // 4699: siparişle açılan gidiş kalemi üretimden önce emir adediyle durur; satır o kalemi gösterir ve onun anahtarıyla bırakılır.
  test('4699: siparişin açtığı gidiş: firma alırsa son çıkış, biz götürürsek araç bekler, bırakılmamışsa kalemin anahtarıyla bırakılır; iki liste aynı', async () => {
    const siparisli = async (tasima: 'biz' | 'firma') => {
      const f = await fasonFirmaKur(false);
      const { siparisSatirId } = await hizmetSiparisi(f.firmaId);
      const no = `ORN-SG-${String(siparisSatirId)}`;
      const { talepId } = (await o().sahip.tek<{ talepId: string }>(
        'UPDATE satin_alma_siparis p SET no = $2 FROM satin_alma_siparis_satiri s WHERE s.id = $1 AND p.talep_id = s.talep_id RETURNING p.talep_id AS "talepId"', [siparisSatirId, no]))!;
      const e = await surenEmir(f.firmaId, async ({ id, fasonIsEmriId }) => {
        await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [siparisSatirId, fasonIsEmriId]);
        await o().vt.tx((db) => alimYansit(db, { talepId, talepNo: 'ORN-T', kisiId: yoneticiId,
          alimlar: [{ firmaId: f.firmaId, istenenTarih: '2099-01-01', tasima, siparisSatiriId: siparisSatirId, isEmriId: fasonIsEmriId, uretimEmriId: id, malzemeNo: null, adet: '10' }] }));
      });
      const kalem = (await o().sahip.tek<{ id: number; adet: string }>("SELECT id, adet::text AS adet FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason'", [e.fasonIsEmriId]))!;
      assert.equal(Number(kalem.adet), 10, 'kalem emir adediyle açılır');
      await e.uret(5);
      return { ...e, no, talepId, kalemId: kalem.id };
    };
    const satirlar = async (emirId: number) => {
      const l = (await depoSatirlari(emirId)).map((s) => [s.no, s.durum, s.miktar, s.birak ?? null, s.eylemler.map((x) => x.anahtar)]);
      assert.deepEqual((await emirOp(emirId)).isler.map((s) => [s.no, s.durum, s.miktar, s.birak ?? null, s.eylemler.map((x) => x.anahtar)]), l, 'iki liste aynı satır');
      return l;
    };
    const firma = await siparisli('firma');
    assert.deepEqual(await satirlar(firma.id), [[firma.no, 'Gidecek', '5', null, ['sevk-et']]]);
    assert.equal((await cikisYap(firma.kalemId, 5)).durum, 200);
    assert.deepEqual(await gidenler(firma.fasonIsEmriId), [5]);

    const biz = await siparisli('biz');
    assert.deepEqual(await satirlar(biz.id), [[biz.no, 'Sevk bekliyor', '5', null, []]]);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET serbest_zamani = NULL, tasima = NULL WHERE id = $1', [biz.kalemId]);
    assert.deepEqual(await satirlar(biz.id), [[biz.no, 'Gidecek', '5', `kalem:${String(biz.kalemId)}`, ['fasona-gonder']]]);
    assert.deepEqual((await birakFirma(`kalem:${String(biz.kalemId)}`)).govde.kalemIdleri, [biz.kalemId], 'var olan kalem bırakılır, ikincisi açılmaz');
    assert.deepEqual(await satirlar(biz.id), [[biz.no, 'Gidecek', '5', null, ['sevk-et']]]);

    // İptal edilen, başka talebe birleşen ya da Logo'da kapanan sipariş satırda sipariş gibi yazılmaz.
    const siparisNolari = async () => (await emirOp(biz.id)).siparisler!.map((x) => x.no);
    assert.deepEqual(await siparisNolari(), [biz.no]);
    for (const [boz, duzelt] of [
      ["UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", "UPDATE satin_alma_talep SET durum = 'siparis_verildi', iptal_nedeni = '' WHERE id = $1"],
      ['UPDATE satin_alma_talep SET birlesen_talep_id = (SELECT id FROM satin_alma_talep WHERE id <> $1 ORDER BY id LIMIT 1) WHERE id = $1', 'UPDATE satin_alma_talep SET birlesen_talep_id = NULL WHERE id = $1'],
      ["UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-1', logo_kapatma_durumu = 'gonderildi' WHERE talep_id = $1", 'UPDATE satin_alma_siparis SET logo_kapatma_durumu = NULL WHERE talep_id = $1'],
    ] as const) {
      await o().sahip.sorgu(boz, [biz.talepId]);
      assert.deepEqual(await siparisNolari(), [], boz);
      await o().sahip.sorgu(duzelt, [biz.talepId]);
    }
    assert.deepEqual(await siparisNolari(), [biz.no]);
  });

  // 4708: siparişin fason sekmesi ve listedeki Giden/Dönen. Firmada kalan, iş listelerinin gösterdiği "fasonda" ile aynı sayıdır.
  const siparisFasonu = async (talepId: string): Promise<SiparisFasonu> => {
    const c = await istek<SiparisTakibiCevabi>('satinalma', 'GET', `/satin-alma-talepleri/${talepId}/siparis-takibi`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const f = c.govde.siparisler[0]!.fason!;
    const [satir] = (await acilisFasonlari()).filter((x) => x.talepId === talepId);
    assert.deepEqual([satir?.giden, satir?.donen, satir?.firmada, satir?.ortak], [f.giden, f.donen, f.firmada, f.adimlar.some((a) => a.siparisSayisi > 1)], 'liste ve sekme aynı sayıyı gösterir');
    return f;
  };
  const acilisFasonlari = async () => (await istek<AcilisCevabi>('satinalma', 'GET', '/satin-alma-acilis')).govde.siparisFasonlari!;
  const adimaSiparis = async (firmaId: number, isEmriId: number): Promise<{ siparisSatirId: number; talepId: string }> => {
    const { siparisSatirId } = await hizmetSiparisi(firmaId);
    const { talepId } = (await o().sahip.tek<{ talepId: string }>(
      'UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1 RETURNING talep_id AS "talepId"', [siparisSatirId, isEmriId]))!;
    return { siparisSatirId, talepId };
  };
  const listedeFasonda = async (isEmriId: number) => (await o().vt.okumaTx(fasonGidisDurumlari)).find((d) => d.isEmriId === isEmriId)?.fasonda;
  const seferler = (f: SiparisFasonu) => f.hareketler.map((h) => [h.yon, h.giden, h.donen, h.depoda, h.firmadaKalan]);
  const toplamlar = (f: SiparisFasonu) => ({ giden: f.giden, donen: f.donen, hurda: f.hurda, depoda: f.depoda, firmada: f.firmada, donmeyen: f.donmeyen });

  test('4708: siparişin gidiş ve dönüşleri sefer sefer; firmada kalan iş listesindekiyle aynı, dönüş mal kabul numarasıyla', async () => {
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const sip = await adimaSiparis(f.firmaId, e.fasonIsEmriId);
    await e.uret(9);
    const bos = await siparisFasonu(sip.talepId);
    assert.deepEqual([toplamlar(bos), bos.hareketler, bos.siparisAdedi], [{ giden: 0, donen: 0, hurda: 0, depoda: 0, firmada: 0, donmeyen: 0 }, [], 10], 'gidiş yokken sıfır kayıtlıdır, satır yok');
    assert.deepEqual(bos.adimlar.map((a) => [a.isEmriId, a.opNo, a.acik, a.siparisSayisi, a.teslimYeri]), [[e.fasonIsEmriId, 20, true, 1, null]]);

    const listedeki = async () => listedeFasonda(e.fasonIsEmriId);
    const git = async (adet: number): Promise<void> => {
      const b = await birakFirma(`fason:${String(e.fasonIsEmriId)}`);
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      const c = await cikisYap(b.govde.kalemIdleri[0]!, adet);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await git(9);
    await karantina();
    const donusKalemi = (await o().sahip.tek<{ id: number }>("SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason-donus'", [e.fasonIsEmriId]))!.id;
    for (const adet of [3, 2]) assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, adet, e.fasonIsEmriId, donusKalemi)).durum, 200);
    const ara = await siparisFasonu(sip.talepId);
    assert.deepEqual(seferler(ara), [['gidis', 9, null, 0, 9], ['donus', null, 3, 0, 6], ['donus', null, 2, 0, 4]]);
    assert.deepEqual([toplamlar(ara), await listedeki()], [{ giden: 9, donen: 5, hurda: 0, depoda: 0, firmada: 4, donmeyen: 0 }, 4]);
    const belgeler = (await o().sahip.sorgu<{ no: string }>(
      'SELECT m.no FROM stok_mal_kabul m JOIN stok_mal_kabul_satiri s ON s.mal_kabul_id = m.id WHERE s.fason_is_emri_id = $1 ORDER BY m.id', [e.fasonIsEmriId])).map((x) => x.no);
    assert.equal(belgeler.length, 2);
    assert.deepEqual(ara.hareketler.map((h) => h.belgeNo).slice(1), belgeler, 'her dönüş kendi mal kabul numarasıyla');

    // Aynı adıma ikinci sipariş: hareket siparişe değil adıma yazılır, iki sipariş de adımın toplamını gösterir ve ortak işaretlenir.
    const ikinci = await adimaSiparis(f.firmaId, e.fasonIsEmriId);
    const [s1, s2] = [await siparisFasonu(sip.talepId), await siparisFasonu(ikinci.talepId)];
    assert.deepEqual([s1.adimlar[0]!.siparisSayisi, s2.adimlar[0]!.siparisSayisi, toplamlar(s2)], [2, 2, toplamlar(s1)]);
    // İptal edilen talebin siparişi ortak sayılmaz.
    await o().sahip.sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", [ikinci.talepId]);
    assert.equal((await siparisFasonu(sip.talepId)).adimlar[0]!.siparisSayisi, 1);
    assert.equal((await acilisFasonlari()).some((x) => x.talepId === ikinci.talepId), false);
  });

  test('4708: Üretim akışından yazılan gidiş depodan çıkana kadar firmada sayılmaz; düzeltilen gidiş eksi satırdır; kapanan adımda firmada kalan yoktur', async () => {
    const f = await fasonFirmaKur(true);
    const e = await surenEmir(f.firmaId);
    const sip = await adimaSiparis(f.firmaId, e.fasonIsEmriId);
    await e.uret(9);
    const g = await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const isId = (await o().sahip.tek<{ id: number }>("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason'", [e.fasonIsEmriId]))!.id;
    assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/isler/${String(isId)}/tetikle`)).durum, 200, 'araç bekleniyor');
    const bekleyen = await siparisFasonu(sip.talepId);
    assert.deepEqual([seferler(bekleyen), toplamlar(bekleyen), await listedeFasonda(e.fasonIsEmriId)],
      [[['gidis', 6, null, 6, 0]], { giden: 6, donen: 0, hurda: 0, depoda: 6, firmada: 0, donmeyen: 0 }, 0]);

    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const duzelt = await fason(e.id, e.fasonIsEmriId, `fason-gidis/${String(g.govde.hareketId)}/duzelt`, { dogruAdet: 4, gerekce: 'Fazla yazıldı' });
    assert.equal(duzelt.durum, 200, JSON.stringify(duzelt.govde));
    const duzelmis = await siparisFasonu(sip.talepId);
    assert.deepEqual([toplamlar(duzelmis), await listedeFasonda(e.fasonIsEmriId)], [{ giden: 4, donen: 0, hurda: 0, depoda: 4, firmada: 0, donmeyen: 0 }, 0]);
    assert.deepEqual(duzelmis.hareketler.map((h) => [h.yon, h.giden, h.gerekce, h.firmadaKalan]), [['gidis', 6, null, 2], ['gidis-duzeltme', -2, 'Fazla yazıldı', 0]]);

    const kalem = (await o().sahip.tek<{ id: number }>("SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaynak = 'fason' AND kaldirildi IS NULL", [e.fasonIsEmriId]))!.id;
    const c = await cikisYap(kalem);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([toplamlar(await siparisFasonu(sip.talepId)).firmada, await listedeFasonda(e.fasonIsEmriId)], [4, 4]);

    // Siparişler listesi açılışta okunur: fason siparişi arttıkça sorgu sayısı artmaz.
    const acilisSorgusu = async (): Promise<number> => {
      const toplam = () => istekBoyutlari().find((b) => b.yontem === 'GET' && b.yol === '/api/satin-alma-acilis')?.toplamSorgu ?? 0;
      await acilisFasonlari();
      const once = toplam();
      await acilisFasonlari();
      return toplam() - once;
    };
    const az = await acilisSorgusu();
    const e2 = await surenEmir(f.firmaId);
    const sip2 = await adimaSiparis(f.firmaId, e2.fasonIsEmriId);
    await e2.uret(5);
    assert.equal((await fason(e2.id, e2.fasonIsEmriId, 'fason-gidis', { adet: 5 })).durum, 200);
    assert.equal((await siparisFasonu(sip2.talepId)).giden, 5);
    assert.deepEqual([await acilisSorgusu(), az > 0], [az, true]);

    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 0 WHERE id = $1", [e.fasonIsEmriId]);
    const kapali = await siparisFasonu(sip.talepId);
    assert.deepEqual([kapali.adimlar[0]!.acik, kapali.firmada, kapali.donmeyen, kapali.giden], [false, 0, 4, 4], 'kapanan adımın dönmeyeni firmada beklenmez, ayrı gösterilir');
  });

  // 4827 D4: gönderilebilenden fazla giden, satın alma siparişinde ve üretim emrinin adımında aynı sayıyla görünür; adımda bildirilen dönüş fazlası da.
  test('4827: gidiş aşımı siparişte ve adımda onaylayanıyla görünür, önceki adım sayılınca kalkar; onayı olmayan aşım açık kalır', async () => {
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const sip = await adimaSiparis(f.firmaId, e.fasonIsEmriId);
    await e.uret(5);
    const adimdaki = async () => (await istek<AdimliEmirCevabi>('depo', 'GET', `/adimli-emirler/${String(e.id)}`)).govde.emir.isEmirleri.find((i) => i.id === e.fasonIsEmriId)!.fason!.gidisFazlasi;
    const ikisi = async () => {
      const [siparis, adim] = [(await siparisFasonu(sip.talepId)).adimlar[0]!.gidisFazlasi, await adimdaki()];
      assert.deepEqual(siparis, adim, 'sipariş ve üretim emri aynı fazlayı gösterir');
      return adim;
    };
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 5 })).durum, 200);
    assert.equal(await ikisi(), undefined, 'gönderilebilen kadar giden fazla değildir');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 2, engelOnayi: true })).durum, 200);
    const g = await ikisi();
    assert.deepEqual([g?.gonderilebilir, g?.giden, g?.fazla, g?.onay?.kisiAd], [5, 7, 2, 'Deneme depo']);
    await e.uret(1);
    assert.equal((await ikisi())?.fazla, 1, 'önceki adım sayıldıkça azalır');
    await o().sahip.sorgu("ALTER TABLE emir_adimi_kural_gecisi DISABLE TRIGGER USER");
    await o().sahip.sorgu("UPDATE emir_adimi_kural_gecisi SET kural = 'fason-sira' WHERE is_emri_id = $1", [e.fasonIsEmriId]);
    await o().sahip.sorgu("ALTER TABLE emir_adimi_kural_gecisi ENABLE TRIGGER USER");
    assert.deepEqual(await ikisi(), { gonderilebilir: 6, giden: 7, fazla: 1, onay: null }, 'onayı olmayan aşım kabul edilmiş görünmez');
    await e.uret(1);
    assert.equal(await ikisi(), undefined, 'önceki adım tam sayılınca kendiliğinden kalkar');
    await o().sahip.sorgu('ALTER TABLE emir_adimi_kural_gecisi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE emir_adimi_kural_gecisi SET kural = 'fason-gidis-asimi', kisi_id = $2 WHERE is_emri_id = $1", [e.fasonIsEmriId, yoneticiId]);
    await o().sahip.sorgu('ALTER TABLE emir_adimi_kural_gecisi ENABLE TRIGGER USER');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 1, engelOnayi: true })).durum, 200);
    const son = await ikisi();
    assert.deepEqual([son?.fazla, son?.onay?.kisiAd], [1, 'Deneme depo'], 'iki onaydan sonuncusu yazar');
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await db.sorgu('UPDATE uretim_emri SET ust_kayit = true WHERE id = $1', [e.id]);
      await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    });
    assert.equal((await siparisFasonu(sip.talepId)).adimlar[0]!.gidisFazlasi, undefined, 'partilere dağıtılmış emrin adedi partilerindedir, ölçülmez');
  });

  test('4827: adımın dönüş fazlası siparişe bağlı ve bağsız bildirimleri birlikte gösterir; adımdan verilen kabul siparişte de geçerlidir', async () => {
    await karantina();
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const f = await fasonFirmaKur(false);
    const e = await surenEmir(f.firmaId);
    const sip = await adimaSiparis(f.firmaId, e.fasonIsEmriId);
    await e.uret(9);
    const ozeti = async () => (await istek<AdimliEmirCevabi>('depo', 'GET', `/adimli-emirler/${String(e.id)}`)).govde.emir.isEmirleri.find((i) => i.id === e.fasonIsEmriId)!.fason!.donusFazlasi;
    const don = async (adet: number, fazlaBildirimi: number, ek: object): Promise<void> => {
      const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: String(adet), fasonIsi: { isEmriId: e.fasonIsEmriId, fazlaBildirimi }, ...ek }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 4 })).durum, 200);
    assert.equal(await ozeti(), undefined);
    await don(5, 1, { siparisSatirId: sip.siparisSatirId });
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 4 })).durum, 200);
    await don(6, 2, {});
    const oku = async (sorgu: string) => (await istek<FazlaAyrintisiCevabi>('depo', 'GET', `/stok/fazla?${sorgu}`)).govde;
    const adim = await oku(`isEmriId=${String(e.fasonIsEmriId)}&adim=evet`);
    assert.deepEqual([(await ozeti())?.bildirilen, (await ozeti())?.durum, adim.ozet?.bildirilen, adim.bildirimIdler.length], [3, 'acik', 3, 2]);
    const sonrakiAdim = (await istek<AdimliEmirCevabi>('depo', 'GET', `/adimli-emirler/${String(e.id)}`)).govde.emir.isEmirleri.find((i) => i.id === e.sonraki)!;
    assert.deepEqual([sonrakiAdim.fason === null, sonrakiAdim.fason?.donusFazlasi], [false, undefined], 'fazla yalnız kendi adımında');
    assert.equal((await oku(`isEmriId=${String(e.fasonIsEmriId)}`)).ozet?.bildirilen, 2, 'depo işinde siparişin bildirimi ikinci kez sayılmaz');
    const c = await istek<FazlaAyrintisiCevabi>('depo', 'POST', '/stok/fazla/dogru', { isEmriId: e.fasonIsEmriId, adim: 'evet', fazla: null, bildirimIdler: adim.bildirimIdler });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.ozet?.bildirilen, c.govde.ozet?.durum], [3, 'kabul'], 'cevap iki bildirimi de taşır');
    assert.deepEqual([(await ozeti())?.bildirilen, (await ozeti())?.durum, (await oku(`siparisSatirId=${String(sip.siparisSatirId)}`)).ozet?.durum], [3, 'kabul', 'kabul']);
  });

  test('4699: firması seçilmemiş fason adımı üretilen adetle görünür, bırakma düğmesi yoktur', async () => {
    const e = await surenEmir(null);
    await e.uret(5);
    const l = await depoSatirlari(e.id);
    assert.deepEqual(l.map((s) => [s.durum, s.miktar, s.nereye, s.birak ?? null, s.eylemler]), [['Firma seçilmedi', '5', null, null, []]]);
    assert.deepEqual((await emirOp(e.id)).isler.map((s) => [s.anahtar, s.durum, s.miktar]), l.map((s) => [s.anahtar, s.durum, s.miktar]));
  });

  // K4: dönüşü kısmen kabul edilmiş, depoda kapanmış ya da işe alınmış gidişin düzeltilmesi o dönüşün adedine dokunmaz.
  test('4699: gidiş düzeltilince kabulü başlamış, kapanmış ya da işe alınmış dönüş kalemi değişmez', async () => {
    const f = await fasonFirmaKur(true);
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    const isId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, alis_noktasi_id, agirlik_kilogram, palet_sayisi) VALUES (current_date, current_date, 'alim', $1, 0, 1) RETURNING id", [f.noktaId]))!.id;
    for (const [ad, sutunlar, deger, beklenen] of [
      ['dokunulmamış', 'kabul_adet = $2', null, 4],
      ['kabulü başlamış', 'kabul_adet = $2', 1, 6],
      ['kapanmış', 'depo_zamani = now(), depo_kisi_id = $2', yoneticiId, 6],
      ['işe alınmış', 'is_id = $2', isId, 6],
    ] as const) {
      const e = await surenEmir(f.firmaId);
      await e.uret(6);
      const kalem = (await birakFirma(`fason:${String(e.fasonIsEmriId)}`)).govde.kalemIdleri[0]!;
      assert.equal((await cikisYap(kalem, 6)).durum, 200);
      assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`)).durum, 200);
      await o().sahip.sorgu(`UPDATE sevkiyat_bekleyen SET ${sutunlar} WHERE gidis_bekleyen_id = $1`, [kalem, deger]);
      const hareket = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [e.fasonIsEmriId]))!.id;
      const duzelt = await fason(e.id, e.fasonIsEmriId, `fason-gidis/${String(hareket)}/duzelt`, { dogruAdet: 4, gerekce: 'Fazla yazıldı' });
      assert.equal(duzelt.durum, 200, JSON.stringify(duzelt.govde));
      assert.equal(await beklenenDonus(e.fasonIsEmriId), beklenen, ad);
    }
  });

  // Kart #1289: girdili emirde fasona giden, önceki adımın statüsündeki HM'dir. Dönüş yalnız mal kabulle girer (karar 15.10 B): dönüş
  // kaydı emre yazılır, parça firmadan karantinaya gelir ve fason adımının statüsüne karar bekliyor çevrilir (1205).
  test('girdili emir: statülü HM firmaya gider, dönüşte fason adımının statüsüyle karantinaya karar bekliyor girer; sonraki adım karantinaya dokunmaz', async () => {
    const f = await fasonFirmaKur(false);
    const hm = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sf-dnm-hm', 'hammadde', 'SF-DNM-', 2, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sf-dnm-hm', com: { ad: 'Deneme çubuk' } }), yoneticiId]))!.no;
    const statu = async (op: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('SF-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `sf-${op}`]))!.id;
    const [s10, s20] = [await statu(10), await statu(20)];
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== urunNo ? null : g.opNo === 10 ? s10 : g.opNo === 20 ? s20 : null));
    adimCiktisiCozucusuKaydet(async () => null);
    try {
      const [m1, m3] = [await makineKur(), await makineKur()];
      const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
        projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
        isEmirleri: [adim(1, { tur: 'makine', id: m1 }, [{ malzemeNo: hm, miktar: '2.5' }]), adim(2, { tur: 'fason', id: f.firmaId }), adim(3, { tur: 'makine', id: m3 })],
      }));
      // 3982: kapanışın fason maddesi tedarikçi partisindeki yarı parçayı da görür (partide emir yok); kayıt elle açılır (stok.test.ts kalıbı).
      await o().sahip.sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1)', [id]);
      const fasonMaddesi = async () => {
        const c = await istek<KapanisCevabi>('kalite', 'GET', `/adimli-emirler/${String(id)}/kapanis`);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        const m = c.govde.maddeler.find((x) => x.madde === 'fason');
        return `${m?.durum ?? '-'} | ${m?.ayrinti ?? '-'}`;
      };
      const konum = async (m: number) => (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m]))?.id;
      const yer = async (kod: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE kod = $1', [kod]))?.id ?? 0;
      const hmBakiye = async (konumId: number | undefined, st: number | null) => Number((await o().sahip.tek<{ m: string }>(
        'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3', [hm, konumId ?? 0, st]))!.m);
      // HM istasyona doğrudan kabul edilir (hazırlık akışı teslim testlerinde).
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id)
        SELECT d.id, 'IST-' || m.istasyon_id, 'istasyon', m.istasyon_id FROM stok_depo d, makine m WHERE d.kod = 'ANA' AND m.id = $1`, [m1]);
      const k1 = await konum(m1);
      const kabul = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '30', konumId: k1 }] });
      assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
      const b1 = await terminal(id, 'baslat');
      assert.equal(b1.durum, 200, JSON.stringify(b1.govde));
      assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
      await ilkParcaOnay(id);
      assert.equal((await terminal(id, 'bitir', {})).durum, 200);
      assert.equal(await hmBakiye(k1, s10), 10, '4 adet x 2,5: OP 10 statüsü');

      assert.equal((await fason(id, isEmriIdleri[1]!, 'fason-gidis', { adet: 4 })).durum, 200);
      const yolda = await yer(`YLD-${String(f.firmaId)}`);
      assert.deepEqual([await hmBakiye(k1, s10), await hmBakiye(yolda, s10)], [0, 10], 'yarı parça statüsüyle Yolda');
      assert.match(await fasonMaddesi(), /^eksik \| firmada: SF-DNM-\d+ 10$/, '3982: tedarikçi partisindeki yarı parça firmada');

      assert.deepEqual((await disIsler('depo', f.firmaId)).filter((i) => i.yer !== 'gidecek').map((i) => [i.yer, i.tur, Number(i.miktar), i.uretimEmriId, i.opNo, i.malzeme]),
        [['yolda', 'fason', 10, id, 20, 'Deneme çubuk']], '4707: tedarikçi partisindeki yarı parçanın emri hareketlerinden bulunur, miktar bakiye kadardır');

      const krn = await karantina();
      const sip = await hizmetSiparisi(f.firmaId);
      const isler = await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?konumId=${String(sip.kutu)}`);
      assert.equal(isler.durum, 200, JSON.stringify(isler.govde));
      assert.deepEqual(isler.govde.isler.map((x) => [x.isEmriId, x.donenKart.malzemeId, x.statulu, x.gonderilen]), [[isEmriIdleri[1], hm, true, 4]], 'fason kutusunda açık iş ve dönecek kart');
      const soru = await fasonKabulu(sip.siparisSatirId, hm, 5, isEmriIdleri[1]!);
      assert.deepEqual([soru.durum, soru.govde.kod], [409, 'ONAY_GEREKLI'], '4827: fazla adet üzerinden önceden sorulur (bir adet 2,5)');
      const fazla = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: hm, miktar: '5', siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId: isEmriIdleri[1]!, fazlaBildirimi: 1 } }] });
      assert.equal(fazla.durum, 200, JSON.stringify(fazla.govde));
      assert.deepEqual([await hmBakiye(yolda, s10), await hmBakiye(krn, s10), await hmBakiye(krn, s20)], [0, 0, 10],
        'firmada 4 adet: 5 girilip 1 bildirilince 4 adet karantinaya gelir ve OP 20 (fason) statüsüne çevrilir');
      const krnKalite = await o().sahip.tek<{ k: string }>('SELECT string_agg(DISTINCT kalite_durumu, \',\') AS k FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0', [hm, krn]);
      assert.equal(krnKalite?.k, 'karar_bekliyor', 'çevrilen parça karar bekliyor');
      assert.match(await fasonMaddesi(), /^eksik \| karantinada GKK kararı bekleyen: SF-DNM-\d+ 10$/, '3982: dönen yarı parça karar bekliyor');
      const kayit = (await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?konumId=${String(sip.kutu)}`)).govde.isler[0];
      assert.deepEqual([kayit?.donen, kayit?.hurda], [4, 0], 'dönüş kaydı emre mal kabulden yazılır');
      const duzelt = await istek<{ mesaj?: string }>('depo', 'POST', `/stok/mal-kabuller/${String((fazla.govde as { belge?: { id: number } }).belge?.id)}/duzelt`, { satirlar: [] });
      assert.notEqual(duzelt.durum, 200, 'fason işinden dönen satırlı belge düzeltilmez');

      const tamam = await fason(id, isEmriIdleri[1]!, 'fason-tamamla', {});
      assert.equal(tamam.durum, 200, JSON.stringify(tamam.govde));
      // 3809: GKK adımı terminalden yürütülmez; Kalite Merkezi adetle parça parça karar verir (adet x 2,5 stok miktarı), adım kendiliğinden kapanır.
      const gkkTerminal = await terminal(id, 'baslat');
      assert.equal(gkkTerminal.durum, 409, JSON.stringify(gkkTerminal.govde));
      const liste = await istek<KmGirisBekleyenCevabi>('kalite', 'GET', '/kalite-merkezi/giris/bekleyenler');
      assert.equal(liste.durum, 200, JSON.stringify(liste.govde));
      assert.deepEqual(liste.govde.fason.filter((x) => x.uretimEmriId === id).map((x) => [x.fasonIsEmriId, x.gelen, x.gelenAdet, x.bekleyenAdet, x.gkkAdimi]), [[isEmriIdleri[1], '10', 4, 4, true]]);
      const karar = (adet: number, sonuc: string) => istek<{ bekleyenAdet: number; adimKapandi: boolean }>('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(isEmriIdleri[1])}/karar`, { [sonuc]: adet });
      const ilk = await karar(3, 'serbest');
      assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
      assert.deepEqual(ilk.govde, { bekleyenAdet: 1, adimKapandi: false });
      assert.match(await fasonMaddesi(), /^eksik \| karantinada GKK kararı bekleyen: SF-DNM-\d+ 2\.5$/);
      assert.equal((await karar(2, 'red')).durum, 400, 'bekleyeni aşan karar verilmez');
      const son = await karar(1, 'red');
      assert.deepEqual(son.govde, { bekleyenAdet: 0, adimKapandi: true });
      assert.equal(await fasonMaddesi(), 'tamam | Firmada ve karar bekleyen parça yok', '3982: karar verilince madde kapanır');
      assert.deepEqual([await hmBakiye(krn, s20), await hmBakiye(await yer('KABUL'), s20)], [2.5, 7.5], 'serbest mal kabul alanına, red karantinada');
      const gkkAdimi = await o().sahip.tek<{ durum: string; s: number }>(
        "SELECT durum, saglam_adet AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ek_aciklama = 'Otomatik GKK'", [id]);
      assert.deepEqual(gkkAdimi, { durum: 'tamam', s: 3 });
      assert.deepEqual((await istek<KmGirisBekleyenCevabi>('kalite', 'GET', '/kalite-merkezi/giris/bekleyenler')).govde.fason.filter((x) => x.uretimEmriId === id), [], 'karar verilen satır listeden düşer');
      const b3 = await terminal(id, 'baslat');
      assert.equal(b3.durum, 200, JSON.stringify(b3.govde));
      // 562 1 b, 3340: mal kabul alanındaki parça teslimsiz düşülmez (istasyona teslim edilir); son adım istasyonunda sayım yazılmaz.
      const red = await terminal(id, 'sayim', { tur: 'saglam', adet: 3 });
      assert.equal(red.durum, 400, JSON.stringify(red.govde));
      assert.match((red.govde as { mesaj?: string }).mesaj ?? '', /bu istasyonda yetmiyor; 7\.5 eksik\./);
      const k3 = await konum(m3);
      assert.deepEqual([await hmBakiye(krn, s20), await hmBakiye(k3, s20)], [2.5, 0], 'son adım karantinaya dokunmaz, istasyonda eksi yazılmaz');
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  // 4560 D2 (Risk tur 2 notu): girdili emirde önceki adım sayılmadan giden yarı parça HM'nin önceki adım statüsünde partisiz eksiye düşer;
  // önceki adımın sonraki sayımı ham HM'yi bir kez çevirir ve eksiyi kapatır (net 0, ikinci düşüm yok); dönüş firmadaki tam adedi alır.
  test('girdili emir: önceki adımda sayılmadan giden yarı parça eksiye düşer, sonraki sayım eksiyi bir kez kapatır', async () => {
    const f = await fasonFirmaKur(false);
    const hm = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sf-dnm-hm-4560', 'hammadde', 'SF-DNM-', 4560, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sf-dnm-hm-4560', com: { ad: 'Deneme çubuk 2' } }), yoneticiId]))!.no;
    const statu = async (op: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('SF-HM2', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `sf4560-${op}`]))!.id;
    const [s10, s20] = [await statu(10), await statu(20)];
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== urunNo ? null : g.opNo === 10 ? s10 : g.opNo === 20 ? s20 : null));
    adimCiktisiCozucusuKaydet(async () => null);
    try {
      const [m1, m3] = [await makineKur(), await makineKur()];
      const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
        projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
        isEmirleri: [adim(1, { tur: 'makine', id: m1 }, [{ malzemeNo: hm, miktar: '2.5' }]), adim(2, { tur: 'fason', id: f.firmaId }), adim(3, { tur: 'makine', id: m3 })],
      }));
      const hmBakiye = async (konumId: number | undefined, st: number | null) => Number((await o().sahip.tek<{ m: string }>(
        'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3', [hm, konumId ?? 0, st]))!.m);
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id)
        SELECT d.id, 'IST-' || m.istasyon_id, 'istasyon', m.istasyon_id FROM stok_depo d, makine m WHERE d.kod = 'ANA' AND m.id = $1
          AND NOT EXISTS (SELECT 1 FROM stok_konum k WHERE k.istasyon_id = m.istasyon_id)`, [m1]);
      const k1 = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1]))!.id;
      assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '30', konumId: k1 }] })).durum, 200);
      assert.equal((await terminal(id, 'baslat')).durum, 200);
      // İlk parça kararlı sayım düzeltilmez; ikinci sayım terminalin sağlam satırıdır (sonradan düzeltilecek olan).
      assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 1 })).durum, 200);
      await ilkParcaOnay(id);
      assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 1 })).durum, 200);
      assert.equal((await terminal(id, 'bitir', {})).durum, 200);
      assert.deepEqual([await hmBakiye(k1, s10), await hmBakiye(k1, null)], [5, 25], '2 adet x 2,5 OP 10 statüsünde');

      const g = await fason(id, isEmriIdleri[1]!, 'fason-gidis', { adet: 4, engelOnayi: true });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      const yolda = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE kod = $1', [`YLD-${String(f.firmaId)}`]))!.id;
      assert.deepEqual([await hmBakiye(k1, s10), await hmBakiye(yolda, s10)], [-5, 10], 'sayılmayan 2 adedin HM\'si istasyonda eksi, firmaya 4 adedin HM\'si');

      // Önceki adımın sayımı sonradan düzeltilir (1 -> 3, toplam 4): yansıma eksik 2 adedin ham HM'sini bir kez çevirir.
      const sayim = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam' AND NOT duzeltme ORDER BY id LIMIT 1", [isEmriIdleri[0]]))!.id;
      await kisiEkle('mudur4560', 'uretim_muduru');
      const duzelt = await istek<{ mesaj?: string }>('mudur4560', 'POST', `/adimli-emirler/${String(id)}/elle-duzeltme`, { sayimId: sayim, adet: 3, hurdaNedeniId: null, neden: 'ORN- sonradan sayıldı' });
      assert.equal(duzelt.durum, 200, JSON.stringify(duzelt.govde));
      assert.deepEqual([await hmBakiye(k1, s10), await hmBakiye(k1, null)], [0, 20], 'sonraki sayım ham HM\'yi bir kez çevirir, eksi kapanır');

      const sip = await hizmetSiparisi(f.firmaId);
      const d = await fasonKabulu(sip.siparisSatirId, hm, 4, isEmriIdleri[1]!);
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
      assert.equal(await hmBakiye(yolda, s10), 0, 'dönüş firmadaki 4 adedin hepsini alır');
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  test('3919: emre eklenen fason adımı statü açmaz; parça önceki adımın statüsüyle döner, ham görünmez; sonraki adım önceki adımın parçasını ister', async () => {
    const f = await fasonFirmaKur(false);
    const hm = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sf-ekf-hm', 'hammadde', 'SF-DNM-', 91, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sf-ekf-hm', com: { ad: 'Deneme çubuk' } }), yoneticiId]))!.no;
    const statu = async (op: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('SF-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `sf-ekf-${op}`]))!.id;
    const s10 = await statu(10);
    // Reçete ve Rota çözücüsü (3919): rotada olmayan adım (emre eklenen fason ve otomatik GKK) önceki rota adımının statüsünü verir.
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== urunNo ? null : g.opNo < 30 ? s10 : null));
    adimCiktisiCozucusuKaydet(async () => null);
    try {
      const [m1, m3] = [await makineKur(), await makineKur()];
      const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
        projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
        isEmirleri: [adim(1, { tur: 'makine', id: m1 }, [{ malzemeNo: hm, miktar: '2.5' }]), adim(2, { tur: 'fason', id: f.firmaId }), adim(3, { tur: 'makine', id: m3 })],
      }));
      const konum = async (m: number) => (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m]))?.id;
      const yer = async (kod: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE kod = $1', [kod]))?.id ?? 0;
      const hmBakiye = async (konumId: number | undefined, st: number | null) => Number((await o().sahip.tek<{ m: string }>(
        'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3', [hm, konumId ?? 0, st]))!.m);
      // HM istasyona doğrudan kabul edilir (hazırlık akışı teslim testlerinde).
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id)
        SELECT d.id, 'IST-' || m.istasyon_id, 'istasyon', m.istasyon_id FROM stok_depo d, makine m WHERE d.kod = 'ANA' AND m.id = $1`, [m1]);
      const k1 = await konum(m1);
      const kabul = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '30', konumId: k1 }] });
      assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
      const b1 = await terminal(id, 'baslat');
      assert.equal(b1.durum, 200, JSON.stringify(b1.govde));
      assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
      await ilkParcaOnay(id);
      assert.equal((await terminal(id, 'bitir', {})).durum, 200);
      assert.equal(await hmBakiye(k1, s10), 10, '4 adet x 2,5: OP 10 statüsü');
      // 3980: fason ön talebinin parçası adımdan dönen kart (önceki adımın parçası), emrin ürünü değil; talepte uygulanan parça bu olur.
      const onTalep = await istek<OnTalepleriCevabi>('planlama_proje', 'GET', '/satin-alma-on-talepleri');
      assert.equal(onTalep.durum, 200, JSON.stringify(onTalep.govde));
      const fasonOnTalebi = onTalep.govde.onTalepler.find((x) => x.kaynak === 'fason' && x.isEmriId === isEmriIdleri[1]);
      assert.equal(fasonOnTalebi?.kaynak === 'fason' ? fasonOnTalebi.parca?.no : undefined, hm, JSON.stringify(fasonOnTalebi));

      assert.equal((await fason(id, isEmriIdleri[1]!, 'fason-gidis', { adet: 4 })).durum, 200);
      const yolda = await yer(`YLD-${String(f.firmaId)}`);
      assert.deepEqual([await hmBakiye(k1, s10), await hmBakiye(yolda, s10)], [0, 10], 'yarı parça statüsüyle Yolda');

      const krn = await karantina();
      const sip = await hizmetSiparisi(f.firmaId);
      const isler = await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?konumId=${String(sip.kutu)}`);
      assert.equal(isler.durum, 200, JSON.stringify(isler.govde));
      assert.deepEqual(isler.govde.isler.map((x) => [x.isEmriId, x.donenKart.malzemeId, x.statulu, x.gonderilen]), [[isEmriIdleri[1], hm, true, 4]], 'fason kutusunda açık iş ve dönecek kart');
      const donus = await fasonKabulu(sip.siparisSatirId, hm, 4, isEmriIdleri[1]!);
      assert.equal(donus.durum, 200, JSON.stringify(donus.govde));
      assert.deepEqual([await hmBakiye(yolda, s10), await hmBakiye(krn, s10), await hmBakiye(krn, null)], [0, 10, 0], 'parça OP 10 statüsüyle karantinaya döner, ham görünmez');
      const sonIleti = (await o().vt.tek<{ n: number }>('SELECT coalesce(max(id), 0)::float8 AS n FROM arkon_ileti'))!.n;
      assert.equal((await fason(id, isEmriIdleri[1]!, 'fason-tamamla', {})).durum, 200);
      const haber = await o().vt.sorgu<{ id: string }>("SELECT govde->>'id' AS id FROM arkon_ileti WHERE id > $1 AND govde->>'store' = 'pkgs'", [sonIleti]);
      assert.ok(haber.some((h) => h.id === `tmi-ie-${String(isEmriIdleri[2])}`), '4732: sonraki adımın açık terminali hedefini yeniler');
      const karar = await istek<{ bekleyenAdet: number; adimKapandi: boolean }>('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(isEmriIdleri[1])}/karar`, { serbest: 4 });
      assert.deepEqual(karar.govde, { bekleyenAdet: 0, adimKapandi: true }, JSON.stringify(karar.govde));
      assert.deepEqual([await hmBakiye(await yer('KABUL'), s10), await hmBakiye(await yer('KABUL'), null)], [10, 0], 'serbest bırakılan parça statüsünü korur');
      assert.equal((await terminal(id, 'baslat')).durum, 200);
      const red = await terminal(id, 'sayim', { tur: 'saglam', adet: 4 });
      assert.equal(red.durum, 400, JSON.stringify(red.govde));
      assert.match((red.govde as { mesaj?: string }).mesaj ?? '', /^Önceki adımın parçası .* bu istasyonda yetmiyor; 10 eksik\./, 'ham malzeme değil önceki adımın parçası istenir');
      // Statülü dönen parça mal kabulden sonraki adımın istasyonuna statüsüyle alınır (depodan istek açılmaz), sonra sayılır.
      const ist3 = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [m3]))!.id;
      // 3941, 3942: mal kabul yeri türüyle gelir; partisiz parça emrin fason dönüşüyle girdiği için bu emrindir. 3953: aynı kabulde aynı
      // statüdeki başka partinin parçası (emrin GKK kararıyla gelmedi) bu emrin sayılmaz.
      const kabulYeri = await yer('KABUL');
      const baskaParti = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, 'LT-3953') RETURNING id", [hm, yoneticiId]))!.id;
      await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 3, now())', [hm, kabulYeri, baskaParti, s10]);
      const liste = await istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(ist3)}`);
      assert.equal(liste.durum, 200, JSON.stringify(liste.govde));
      const hmYerleri = liste.govde.isler.find((x) => x.uretimEmriId === id && x.opNo === 30)?.malzemeler.find((m) => m.malzemeId === hm)?.yerler ?? [];
      assert.deepEqual(hmYerleri.filter((y) => y.konumId === kabulYeri).map((y) => [y.tur, y.buEmrin, y.miktar]).sort(), [['kabul', false, '3'], ['kabul', true, '10']], JSON.stringify(hmYerleri));
      await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE parti_id = $1', [baskaParti]);
      const al = await istek('operator', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', {
        istasyonId: ist3, uretimEmriId: id, opNo: 30, malzemeId: hm, kaynakKonumId: await yer('KABUL'), kaynakKimligi: 'al-3919-1',
      });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
      assert.deepEqual([await hmBakiye(await yer('KABUL'), s10), await hmBakiye(await konum(m3), s10)], [0, 10], 'parça statüsüyle istasyonda');
      const sayim = await terminal(id, 'sayim', { tur: 'saglam', adet: 4 });
      assert.equal(sayim.durum, 200, JSON.stringify(sayim.govde));
      assert.equal(await hmBakiye(await konum(m3), s10), 0, 'son adım önceki adımın parçasını tüketir');
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  // 4746: girdili emir (adet başına 2,5 HM), OP 10 istasyon, OP 20 fason, OP 30 istasyon; OP 10'dan `uretilen` sağlam çıkar. `ayniStatu`: fason
  // adımı parçanın statüsünü değiştirmez (3919).
  async function donenliEmir(firmaId: number, uretilen: number, ayniStatu: boolean) {
    sayac += 1;
    const hm = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'SF-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`sf-ph-${sayac}`, 5000 + sayac, JSON.stringify({ id: `sf-ph-${sayac}`, com: { ad: 'ORN çubuk', birim: 'kg' } }), yoneticiId]))!.no;
    const statu = async (op: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('SF-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `sf-ph-${sayac}-${op}`]))!.id;
    const s10 = await statu(10);
    const s20 = ayniStatu ? s10 : await statu(20);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== urunNo || g.opNo >= 30 ? null : g.opNo < 20 ? s10 : s20));
    adimCiktisiCozucusuKaydet(async () => null);
    const [m1, m3] = [await makineKur(), await makineKur()];
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
      isEmirleri: [adim(1, { tur: 'makine', id: m1 }, [{ malzemeNo: hm, miktar: '2.5' }]), adim(2, { tur: 'fason', id: firmaId }), adim(3, { tur: 'makine', id: m3 })],
    }));
    await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id)
      SELECT d.id, 'IST-' || m.istasyon_id, 'istasyon', m.istasyon_id FROM stok_depo d, makine m WHERE d.kod = 'ANA' AND m.id = ANY($1::int[])`, [[m1, m3]]);
    const istasyon = async (m: number) => (await o().sahip.tek<{ konum: number; id: number; ad: string }>(
      'SELECT k.id AS konum, i.id, i.ad FROM makine m JOIN istasyon i ON i.id = m.istasyon_id JOIN stok_konum k ON k.istasyon_id = i.id WHERE m.id = $1', [m]))!;
    const [i1, i3] = [await istasyon(m1), await istasyon(m3)];
    assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '30', konumId: i1.konum }] })).durum, 200);
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: uretilen })).durum, 200);
    await ilkParcaOnay(id);
    await karantina();
    const bakiyeId = async (konumId: number, statuId = s20) => (await o().sahip.tek<{ id: number }>(
      'SELECT id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar > 0 ORDER BY id DESC LIMIT 1', [hm, konumId, statuId]))?.id ?? 0;
    return { id, op20: isEmriIdleri[1]!, op30: isEmriIdleri[2]!, hm, s10, s20, i1, i3, bakiyeId };
  }
  const gitGel = async (firmaId: number, e: { id: number; op20: number; hm: number }, adet: number) => {
    const g = await fason(e.id, e.op20, 'fason-gidis', { adet });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const d = await fasonKabulu((await hizmetSiparisi(firmaId)).siparisSatirId, e.hm, adet, e.op20);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
  };
  // OP 10'dan çıkan parça istasyondan depodaki odaya konur.
  const odayaKoy = async (e: { id: number; hm: number; s10: number; i1: { konum: number } }, miktar: string) => {
    const goz = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ODA-' || $1::int, 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [e.id]))!.id;
    if (!kullanicilar.has('depo2')) await kisiEkle('depo2', 'depo');
    const d = await istek<TeslimCevabi>('depo2', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.hm, miktar, statuId: e.s10, kaynak: { konumId: e.i1.konum }, hedef: { konumId: goz }, uretimEmriId: e.id, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal((await istek('depo', 'POST', `/stok/teslimler/${String(d.govde.teslim.id)}/teslim-al`, { surum: d.govde.teslim.surum, alinan: miktar })).durum, 200);
    return goz;
  };
  const kaliteKarari = async (isEmriId: number, karar: object) => {
    const k = await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(isEmriId)}/karar`, karar);
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
  };
  // Aynı satır iki listede: Depo işleri ve Üretim emri işlerinde adımın altında.
  const parcaSatirlari = async (emirId: number) => {
    const oz = (l: readonly IsSatiri[]) => l.filter((s) => s.anahtar.startsWith('parca:')).map((s) => [s.durum, s.miktar, s.nereden, s.nereye, s.eylemler.map((x) => x.anahtar)]).sort((x, y) => String(x[0]).localeCompare(String(y[0])));
    const depo = (await istek<IslerCevabi>('depo', 'GET', '/stok/isler')).govde.satirlar.filter((s) => s.emir?.id === emirId);
    const emir = (await istek<UretimEmriIsleriCevabi>('depo', 'GET', '/stok/uretim-emri-isleri')).govde.satirlar.find((s) => s.emirId === emirId)!;
    assert.deepEqual(oz(emir.operasyonlar.flatMap((x) => x.isler)), oz(depo), 'iki liste aynı satırı gösterir');
    return { satirlar: oz(depo), metin: depo.filter((s) => s.anahtar.startsWith('parca:')).map((s) => s.aciklama), op30: emir.operasyonlar.find((x) => x.opNo === 30)!.isler.length, anahtarlar: depo.map((s) => s.anahtar) };
  };
  const hazirla = (emirId: number, bakiyeId: number, adet: string, kaynakKimligi: string = randomUUID(), kim = 'depo') =>
    istek<TeslimCevabi & { mesaj?: string }>(kim, 'POST', '/stok/parca-hazirla', { bakiyeId, emirId, adet, kaynakKimligi });

  test('4828: fason dönüşünün teslimi siparişe sipariş biriminde yazılır; sonradan bağlanan dönüş de', async () => {
    const f = await fasonFirmaKur(false);
    try {
      const e = await donenliEmir(f.firmaId, 10, false); // adet başına 2,5 kg
      assert.equal((await fason(e.id, e.op20, 'fason-gidis', { adet: 10 })).durum, 200);
      const siparis = async (birim: string) => {
        const { siparisSatirId: id } = await hizmetSiparisi(f.firmaId);
        await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [f.firmaId]);
        await o().sahip.sorgu('UPDATE satin_alma_teklif t SET firma_id = $1 FROM satin_alma_siparis_satiri s WHERE s.id = $2 AND t.talep_id = s.talep_id', [f.firmaId, id]);
        await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET birim = $2 WHERE id = $1', [id, birim]);
        return id;
      };
      const yazilan = async (id: number) => (await o().sahip.sorgu<{ m: number; s: number | null }>(
        'SELECT miktar::float8 AS m, stok_miktar::float8 AS s FROM satin_alma_teslim WHERE siparis_satiri_id = $1 ORDER BY id', [id])).map((x) => [x.m, x.s]);
      const acikKalan = async (id: number) => (await istek<AcikSiparisSatirlariCevabi>('depo', 'GET', '/stok/acik-siparis-satirlari')).govde.satirlar.find((x) => x.id === id)?.kalanMiktar;
      const don = async (...satirlar: { adet: number; siparisSatirId?: number; siparisMiktari?: string; fazlaBildirimi?: number }[]) => {
        const c = await istek<MalKabulCevabi>('depo', 'POST', '/stok/mal-kabul', {
          tur: 'satin_alma', satirlar: satirlar.map(({ adet, fazlaBildirimi, ...s }) => ({ malzemeId: e.hm, miktar: String(adet), fasonIsi: { isEmriId: e.op20, ...(fazlaBildirimi === undefined ? {} : { fazlaBildirimi }) }, ...s })),
        });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        const kabuller = await o().sahip.sorgu<{ id: number }>('SELECT id FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1 ORDER BY sira', [c.govde.belge.id]);
        return { satirlar: kabuller.map((x) => x.id), uyarilar: c.govde.uyarilar };
      };
      const bagla = (satirId: number, siparisSatirId: number, ek: object = {}) =>
        istek<{ alan?: string }>('depo', 'POST', `/stok/mal-kabul-satirlari/${String(satirId)}/siparis-bagla`, { siparisSatirId, ...ek });
      const bekliyorMu = async (satirId: number) =>
        (await istek<SiparisBagiBekleyenlerCevabi>('depo', 'GET', '/stok/fason-siparis-bekleyenler')).govde.satirlar.some((x) => x.satirId === satirId);

      const adetli = await siparis('Adet');
      assert.equal((await don({ adet: 2, siparisSatirId: adetli })).uyarilar, undefined);
      const kilolu = await siparis('kg');
      await don({ adet: 1, siparisSatirId: kilolu });
      assert.deepEqual([await yazilan(adetli), await yazilan(kilolu)], [[[2, 5]], [[2.5, null]]], 'adet siparişe adet, kg siparişe kg');

      // Siparişsiz iki satır sonradan bağlanır: her biri kendi dönüş kaydının adediyle; arada adet başına miktar değişse de.
      const [birlik, ikilik] = (await don({ adet: 1 }, { adet: 2 })).satirlar as [number, number];
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET miktar = 5 WHERE malzeme_no = $1', [e.hm]);
      const sonradan = await siparis('adet');
      assert.deepEqual([(await bagla(ikilik, sonradan)).durum, (await bagla(birlik, sonradan)).durum, await yazilan(sonradan)], [200, 200, [[2, 5], [1, 2.5]]]);
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET miktar = 2.5 WHERE malzeme_no = $1', [e.hm]);

      // Karşılığı bilinmeyen birim: parça girer, sipariş bağlanmaz ve nedeni söylenir; bağlarken miktar istenir.
      const alanli = await siparis('m2');
      const { satirlar: [bagsiz], uyarilar } = await don({ adet: 1, siparisSatirId: alanli });
      assert.match(uyarilar?.join() ?? '', /siparişe bağlanmadı\. Sipariş m2, dönen parça kg; kartta dönüşüm yok\. Mal kabul > Sipariş bağı bekliyor'dan bağlayın\.$/);
      assert.deepEqual([await yazilan(alanli), await bekliyorMu(bagsiz!)], [[], true]);
      for (const ek of [{}, { siparisMiktari: '0' }]) assert.deepEqual([(await bagla(bagsiz!, alanli, ek)).durum, await yazilan(alanli)], [400, []]);
      // Dönüş kaydı satırla eşlenemiyorsa (satırı sonradan yazan işlem değişti) adet tahmin edilmez, miktar istenir.
      await o().vt.sorgu("UPDATE stok_mal_kabul_satiri SET logo_durumu = 'fark_var', logo_irsaliye_satir_no = 5, logo_irsaliye_miktari = 9 WHERE id = $1", [bagsiz]);
      const eslesmeyen = await bagla(bagsiz!, sonradan);
      assert.deepEqual([eslesmeyen.durum, eslesmeyen.govde.alan, (await yazilan(sonradan)).length], [400, 'siparisMiktari', 2]);
      assert.equal((await bagla(bagsiz!, alanli, { siparisMiktari: '1.2' })).durum, 200);
      assert.deepEqual([await yazilan(alanli), await bekliyorMu(bagsiz!)], [[[1.2, 2.5]], false]);
      assert.equal((await bagla(bagsiz!, alanli, { siparisMiktari: '1.2' })).durum, 409);
      await don({ adet: 1, siparisSatirId: alanli, siparisMiktari: '0.8' });
      assert.deepEqual((await yazilan(alanli)).at(-1), [0.8, 2.5], 'yazılan sipariş miktarı');

      // Firmada 2 adet kaldı: 5 yazılınca 2 döner, siparişe de 2 yazılır; 3'ü fazla bildirilir (4827).
      await don({ adet: 5, siparisSatirId: adetli, fazlaBildirimi: 3 });
      assert.deepEqual([await yazilan(adetli), await acikKalan(adetli)], [[[2, 5], [2, 5]], '6'], '10 adetlik siparişte 4 adet döndü');
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  test('4825: fasondan dönen red parça NCR kapanınca firmaya değil mal kabul alanına çıkar; eski karantina girişinin yerine de dönmez', async () => {
    const f = await fasonFirmaKur(false);
    const krn = await karantina();
    const e = await surenEmir(f.firmaId);
    await e.uret(5);
    assert.equal((await terminal(e.id, 'bitir', {})).durum, 200);
    const yerler = async () => (await o().sahip.sorgu<{ id: number; tur: string; kalite: string; m: number; parti: number }>(
      `SELECT k.id, k.tur, b.kalite_durumu AS kalite, b.miktar::float8 AS m, b.parti_id AS parti FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.miktar > 0 ORDER BY k.tur, b.kalite_durumu`, [e.id]));
    const dokum = async () => (await yerler()).map((x) => [x.tur, x.kalite, x.m]);
    const [ilk] = await yerler();
    const birak = (hedefKonumId: number | null) => o().vt.tx((db) => karantinadanBirak(db, yoneticiId, { partiId: ilk!.parti, hedefKonumId, aciklama: 'ORN kapanış' }));
    // Parti fasondan önce bir kez karantinaya girip eski yerine dönmüştür: hedefsiz bırakma bugünkü gibi eski yerine döner.
    const t = await istek('depo', 'POST', '/stok/tasima', { malzemeId: urunNo, partiId: ilk!.parti, kaynakKonumId: ilk!.id, hedefKonumId: krn, miktar: '1' });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.deepEqual((await birak(null)).map((x) => x.hedefKonumId), [ilk!.id]);

    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 5 })).durum, 200);
    assert.equal((await fasonKabulu((await hizmetSiparisi(f.firmaId)).siparisSatirId, urunNo, 5, e.fasonIsEmriId)).durum, 200);
    await o().vt.tx((db) => partiKaliteDurumuYap(db, yoneticiId, { partiId: ilk!.parti, hedef: 'red', aciklama: 'ORN karar', enCok: '2' }));
    assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.fasonIsEmriId)}/karar`, { serbest: 3 })).durum, 200);
    assert.deepEqual(await dokum(), [['kabul', 'serbest', 3], ['karantina', 'red', 2]]);
    await birak(null);
    assert.deepEqual(await dokum(), [['kabul', 'red', 2], ['kabul', 'serbest', 3]]);
  });

  test('4746: fasondan kısmen dönen parça iki listede "Malzeme hazırla" işidir; karar bekleyen düğmesizdir; az verilince kalan satırda durur', async () => {
    const f = await fasonFirmaKur(false);
    try {
      const e = await donenliEmir(f.firmaId, 8, false);
      await gitGel(f.firmaId, e, 6);
      const krnAd = (await o().sahip.tek<{ ad: string }>('SELECT COALESCE(ad, kod) AS ad FROM stok_konum WHERE id = $1', [await karantina()]))!.ad;
      assert.deepEqual((await parcaSatirlari(e.id)).satirlar, [['Kararda', '6', krnAd, e.i3.ad, []]], 'kalite kararına kadar düğmesiz görünür');
      await kaliteKarari(e.op20, { serbest: 4 });
      await kaliteKarari(e.op20, { red: 1 });
      const kabul = (await o().sahip.tek<{ id: number; ad: string }>("SELECT id, COALESCE(ad, kod) AS ad FROM stok_konum WHERE kod = 'KABUL'"))!;
      const b = await e.bakiyeId(kabul.id);
      const ilk = await parcaSatirlari(e.id);
      assert.deepEqual([...ilk.satirlar].sort(), [['Hazırlanacak', '4', kabul.ad, e.i3.ad, ['parca-hazirla', 'rafa-yerlestir']], ['Kararda', '1', krnAd, e.i3.ad, []]], 'red parça satır olmaz');
      assert.deepEqual([ilk.op30, ilk.anahtarlar.includes(`rafa:${String(b)}`)], [2, false], 'satır sonraki adımın altında; ayrı "Rafa yerleştir" satırı yok');

      const pencere = (await istek<ParcaHazirlaCevabi>('depo', 'GET', `/stok/parca-hazirla/${String(b)}?emir=${String(e.id)}`)).govde;
      assert.deepEqual([pencere.adet, pencere.opNo, pencere.istasyonAd, pencere.yer, pencere.engel], ['4', 30, e.i3.ad, kabul.ad, null]);
      const kimlik = randomUUID();
      const t = await hazirla(e.id, b, '3', kimlik);
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      const kayit = await o().sahip.tek('SELECT uretim_emri_id AS emir, is_emri_id AS adim, statu_id AS statu, miktar::float8 AS miktar, kaynak_konum_id AS kaynak, hedef_konum_id AS hedef, durum FROM stok_teslim WHERE id = $1', [t.govde.teslim.id]);
      assert.deepEqual(kayit, { emir: e.id, adim: e.op30, statu: e.s20, miktar: 7.5, kaynak: kabul.id, hedef: e.i3.konum, durum: 'yolda' }, '3 adet x 2,5; hedef rotadan');
      const kalan = await parcaSatirlari(e.id);
      assert.deepEqual(kalan.satirlar.filter((s) => s[0] === 'Hazırlanacak').map((s) => s[1]), ['1'], 'kalan iş kapanmaz');
      assert.ok(kalan.metin.some((m) => m.includes('3 adet yolda')), JSON.stringify(kalan.metin));
      const tekrar = await hazirla(e.id, b, '3', kimlik);
      assert.deepEqual([tekrar.durum, tekrar.govde.teslim.id], [200, t.govde.teslim.id], 'aynı gönderim ikinci teslim açmaz');
      assert.equal((await hazirla(e.id, b, '2')).durum, 409, 'kalan 1 adetten fazlası gitmez');
      assert.equal((await hazirla(e.id, b, '1')).durum, 200);
      assert.deepEqual((await parcaSatirlari(e.id)).satirlar.map((s) => s[0]), ['Kararda']);
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  test('4748: fasondan dönüp verilmeden sayılan parçanın eksisi, emir bittikten sonra da teslimle kapanır; çıkışlar hammadde lotuna bağlanır', async () => {
    const f = await fasonFirmaKur(false);
    const ayar = "('uretim-emirleri.uyari-parca-teslim', 'uretim-emirleri.terminal-malzeme-yok')";
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.uyari-parca-teslim', 'true', $1), ('uretim-emirleri.terminal-malzeme-yok', '"gec"', $1)`, [yoneticiId]);
    try {
      const e = await donenliEmir(f.firmaId, 10, false);
      assert.equal((await terminal(e.id, 'bitir', {})).durum, 200);
      await gitGel(f.firmaId, e, 10);
      assert.equal((await fason(e.id, e.op20, 'fason-tamamla', {})).durum, 200);
      await kaliteKarari(e.op20, { serbest: 10 });
      const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
      const ver = async (adet: string, miktar: string): Promise<void> => {
        const h = await hazirla(e.id, await e.bakiyeId(kabul), adet);
        assert.equal(h.durum, 200, JSON.stringify(h.govde));
        const t = await istek('operator', 'POST', `/stok/teslimler/${String(h.govde.teslim.id)}/teslim-al`, { surum: h.govde.teslim.surum, alinan: miktar });
        assert.equal(t.durum, 200, JSON.stringify(t.govde));
      };
      const eldeki = async () => (await o().vt.sorgu<{ k: number; l: boolean; m: number }>(
        'SELECT konum_id AS k, parti_id IS NOT NULL AS l, miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 ORDER BY miktar', [e.hm, e.s20])).map((x) => [x.k, x.l, x.m]);
      await ver('6', '15');
      assert.equal((await terminal(e.id, 'baslat')).durum, 200);
      await o().vt.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, kullanicilar.get('operator')!, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 10 }), { ilkParca: 'gerekmez' })));
      assert.equal((await terminal(e.id, 'bitir', {})).durum, 200);
      assert.deepEqual(await eldeki(), [[e.i3.konum, false, -10], [kabul, true, 10]]);
      const g = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', {
        malzemeId: e.hm, miktar: '10', statuId: e.s20, kaynak: { konumId: kabul }, hedef: { konumId: e.i3.konum }, uretimEmriId: e.id, not: null, kaynakKimligi: randomUUID(),
      });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      const al = await istek('operator', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '10' });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
      assert.deepEqual(await eldeki(), []);
      assert.deepEqual(await o().vt.sorgu(
        `SELECT parti_id IS NOT NULL AS lotlu, sum(miktar)::float AS m FROM stok_hareketi h
          WHERE malzeme_id = $1 AND tur = 'cikis' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1`, [e.hm]), [{ lotlu: true, m: 25 }]);
    } finally {
      await o().sahip.sorgu(`DELETE FROM ayar WHERE anahtar IN ${ayar}`);
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  test('4746 Risk K2: başka emrin parçası, karar bekleyen parça ve sıradaki adımı istasyon olmayan parça hazırlanmaz; stok.istek ayrıca aranır', async () => {
    const f = await fasonFirmaKur(false);
    try {
      const e = await donenliEmir(f.firmaId, 8, false);
      await gitGel(f.firmaId, e, 4);
      await kaliteKarari(e.op20, { serbest: 3 });
      const baska = await fasonluEmir(f.firmaId);
      const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
      const b = await e.bakiyeId(kabul);
      const oncekiTeslim = (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim'))!.n;
      for (const [ad, emirId, bakiyeId] of [['başka emir', baska.id, b], ['karar bekleyen', e.id, await e.bakiyeId(await karantina())], ['istasyondaki, sıradaki adımı fason', e.id, await e.bakiyeId(e.i1.konum, e.s10)]] as const) {
        assert.ok(bakiyeId > 0, ad);
        const r = await hazirla(emirId, bakiyeId, '1');
        assert.deepEqual([r.durum, r.govde.mesaj], [409, PARCA_ARTIK_YOK], ad);
        assert.equal((await istek('depo', 'GET', `/stok/parca-hazirla/${String(bakiyeId)}?emir=${String(emirId)}`)).durum, 409, ad);
      }
      await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.istek' AND rol_id = (SELECT id FROM rol WHERE kod = 'depo')");
      try {
        assert.equal((await hazirla(e.id, b, '1')).durum, 403);
        assert.deepEqual((await parcaSatirlari(e.id)).satirlar.find((s) => s[0] === 'Hazırlanacak')?.[4], ['rafa-yerlestir']);
      } finally {
        await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.istek' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
      }
      assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim'))!.n, oncekiTeslim);
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  test('4746: fason statüyü değiştirmediyse fasona gidecek parça "Malzeme hazırla" olmaz, dönen olur; rafa konan dönen parça da iş kalır', async () => {
    const f = await fasonFirmaKur(false);
    try {
      const e = await donenliEmir(f.firmaId, 8, true);
      await gitGel(f.firmaId, e, 3);
      await kaliteKarari(e.op20, { serbest: 3 });
      const goz = await odayaKoy(e, '12.5'); // kalan 5 adet fasona gitmek üzere depoda
      const kabul = (await o().sahip.tek<{ id: number; ad: string }>("SELECT id, COALESCE(ad, kod) AS ad FROM stok_konum WHERE kod = 'KABUL'"))!;
      assert.deepEqual((await parcaSatirlari(e.id)).satirlar.map((s) => [s[1], s[2]]), [['3', kabul.ad]], 'yalnız dönen 3 adet');
      assert.equal((await hazirla(e.id, await e.bakiyeId(goz), '1')).durum, 409, 'fasona gidecek parça istasyona verilmez');
      const goz2 = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ODB-' || $1::int, 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [e.id]))!.id;
      assert.equal((await istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: await e.bakiyeId(kabul.id), hedefKonumId: goz2, miktar: '7.5' })).durum, 200);
      const rafta = (await parcaSatirlari(e.id)).satirlar;
      assert.deepEqual([rafta.reduce((t, s) => t + Number(s[1]), 0), rafta.every((s) => JSON.stringify(s[4]) === '["parca-hazirla"]')], [3, true], JSON.stringify(rafta));
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  test('4746: şartlı kabul edilen parça da hazırlanır ve şartlı gider; reddedilen ya da iptal edilen teslimde parça yerinde kalır, satır tam adediyle geri gelir', async () => {
    const f = await fasonFirmaKur(false);
    try {
      const e = await donenliEmir(f.firmaId, 8, false);
      await gitGel(f.firmaId, e, 4);
      await kaliteKarari(e.op20, { sartli: 4 });
      await kisiEkle('depo3', 'depo');
      const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
      const b = await e.bakiyeId(kabul);
      const hazirlanacak = async () => (await parcaSatirlari(e.id)).satirlar.map((s) => [s[0], s[1]]);
      assert.deepEqual(await hazirlanacak(), [['Hazırlanacak', '4']]);
      for (const [yol, kim, ek] of [['reddet', 'depo3', { neden: 'ORN yanlış parça' }], ['iptal-et', 'depo', {}]] as const) {
        const t = await hazirla(e.id, b, '4');
        assert.equal(t.durum, 200, JSON.stringify(t.govde));
        assert.deepEqual(await hazirlanacak(), [], 'yoldayken iş değil');
        const geri = await istek(kim, 'POST', `/stok/teslimler/${String(t.govde.teslim.id)}/${yol}`, { surum: t.govde.teslim.surum, ...ek });
        assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
        assert.deepEqual([await hazirlanacak(), await e.bakiyeId(kabul)], [[['Hazırlanacak', '4']], b], yol);
      }
      const t = await hazirla(e.id, b, '3');
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      const al = await istek('depo3', 'POST', `/stok/teslimler/${String(t.govde.teslim.id)}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '7.5' });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
      assert.deepEqual(await o().sahip.sorgu('SELECT konum_id AS konum, kalite_durumu AS kalite, miktar::float8 AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar > 0 ORDER BY miktar', [e.hm, e.s20]),
        [{ konum: kabul, kalite: 'sartli', miktar: 2.5 }, { konum: e.i3.konum, kalite: 'sartli', miktar: 7.5 }]);
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  test('4746: fasona gidişi yazılıp depodan çıkmamış parça alındığı yerle görünür; fasondan dönmüş parçanın "Malzeme hazırla" işini gizlemez', async () => {
    const f = await fasonFirmaKur(false);
    try {
      const e = await donenliEmir(f.firmaId, 8, true);
      await gitGel(f.firmaId, e, 3);
      await kaliteKarari(e.op20, { serbest: 3 });
      const goz = await odayaKoy(e, '12.5');
      const kabul = (await o().sahip.tek<{ id: number; ad: string }>("SELECT id, COALESCE(ad, kod) AS ad FROM stok_konum WHERE kod = 'KABUL'"))!;
      const kalem = (await birakFirma(`fason:${String(e.op20)}`)).govde.kalemIdleri[0]!;
      const sevk = async () => (await istek<IslerCevabi>('depo', 'GET', '/stok/isler')).govde.satirlar.find((s) => s.anahtar === `sevk:${String(kalem)}`);
      assert.equal((await sevk())?.nereden, `ORN-ODA-${String(e.id)} 5`);
      assert.equal((await cikisYap(kalem, 4)).durum, 200);
      await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
      const geri = await istek('depo', 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`);
      assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
      assert.deepEqual([(await sevk())?.miktar, (await sevk())?.nereden], ['4', `ORN-ODA-${String(e.id)}`]);
      assert.deepEqual((await parcaSatirlari(e.id)).satirlar.map((s) => [s[1], s[2]]), [['3', kabul.ad]], 'dönen 3 adet; gidecek kalan 1 adet değil');
      assert.equal((await hazirla(e.id, await e.bakiyeId(goz), '1')).durum, 409, 'fasona gidecek parça istasyona verilmez');
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  test('4746: iki depocu aynı parçaya aynı anda basarsa ikincisi kalan payı görür', async () => {
    const f = await fasonFirmaKur(false);
    try {
      const e = await donenliEmir(f.firmaId, 8, false);
      await gitGel(f.firmaId, e, 4);
      await kaliteKarari(e.op20, { serbest: 4 });
      const b = await e.bakiyeId((await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id);
      const sonuc = await o().vt.tx(async (db) => {
        await islemKilidiAl(db, 'stok.parca-hazirla', e.id);
        const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
        const l = Promise.all([hazirla(e.id, b, '3'), hazirla(e.id, b, '3')]);
        await kilitteBekleyenler(o().sahip, pid, 2);
        return { l };
      });
      assert.deepEqual((await sonuc.l).map((c) => c.durum).sort(), [200, 409]);
      assert.equal((await o().sahip.tek<{ m: number }>("SELECT sum(miktar)::float8 AS m FROM stok_teslim WHERE uretim_emri_id = $1 AND durum = 'yolda'", [e.id]))!.m, 7.5);
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  test('4716: fasondan dönen parça yalnız kendi emrine sunulur ve verilir; aynı malzemeyi bekleyen öteki emir alamaz', async () => {
    const f = await fasonFirmaKur(false);
    const hm = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sf-iki-hm', 'hammadde', 'SF-DNM-', 92, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sf-iki-hm', com: { ad: 'Deneme taslak' } }), yoneticiId]))!.no;
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('SF-HM', 'OP 10', 'sf-iki-10', '#2F6FDE', 'HM') RETURNING id"))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== urunNo ? null : g.opNo < 30 ? s10 : null));
    adimCiktisiCozucusuKaydet(async () => null);
    try {
      const m3 = await makineKur();
      const ist3 = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [m3]))!.id;
      const emirAc = async (adet: number) => {
        const m1 = await makineKur();
        const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
          projeId: denemeProjeId, malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
          isEmirleri: [adim(1, { tur: 'makine', id: m1 }, [{ malzemeNo: hm, miktar: '1' }]), adim(2, { tur: 'fason', id: f.firmaId }), adim(3, { tur: 'makine', id: m3 })],
        }));
        return { id, fasonId: isEmriIdleri[1]!, m1 };
      };
      const a = await emirAc(4);
      const b = await emirAc(10);
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id)
        SELECT d.id, 'IST-' || m.istasyon_id, 'istasyon', m.istasyon_id FROM stok_depo d, makine m WHERE d.kod = 'ANA' AND m.id = $1`, [a.m1]);
      const k1 = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [a.m1]))!.id;
      assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '4', konumId: k1 }] })).durum, 200);
      assert.equal((await terminal(a.id, 'baslat')).durum, 200);
      assert.equal((await terminal(a.id, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
      await ilkParcaOnay(a.id);
      assert.equal((await terminal(a.id, 'bitir', {})).durum, 200);
      assert.equal((await fason(a.id, a.fasonId, 'fason-gidis', { adet: 4 })).durum, 200);
      await karantina();
      const donus = await fasonKabulu((await hizmetSiparisi(f.firmaId)).siparisSatirId, hm, 4, a.fasonId);
      assert.equal(donus.durum, 200, JSON.stringify(donus.govde));
      assert.equal((await fason(a.id, a.fasonId, 'fason-tamamla', {})).durum, 200);
      assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(a.fasonId)}/karar`, { serbest: 4 })).durum, 200);
      const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
      const satir = async (emirId: number) => {
        const m = (await istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(ist3)}`)).govde
          .isler.find((x) => x.uretimEmriId === emirId && x.opNo === 30)?.malzemeler.find((x) => x.malzemeId === hm);
        return [Number(m?.istasyonda), m?.yerler.map((y) => [y.konumId, y.buEmrin, Number(y.miktar)])];
      };
      const al = (emirId: number) => istek<{ mesaj?: string }>('operator', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', {
        istasyonId: ist3, uretimEmriId: emirId, opNo: 30, malzemeId: hm, kaynakKonumId: kabul, kaynakKimligi: randomUUID(),
      });
      const teslimler = async () => (await o().sahip.sorgu<{ e: number; m: string }>('SELECT uretim_emri_id AS e, miktar::text AS m FROM stok_teslim WHERE malzeme_id = $1 ORDER BY id', [hm])).map((x) => [x.e, Number(x.m)]);
      assert.deepEqual([await satir(a.id), await satir(b.id)], [[0, [[kabul, true, 4]]], [0, []]], 'parça yalnız kendi emrinin satırında');
      // Ayrılanı dönen parçadan azsa artık yine dönenin emrinin parçasıdır; öteki emre emirsiz kalan olarak görünür.
      await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 1 WHERE uretim_emri_id = $1 AND statu_id = $2', [a.id, s10]);
      assert.deepEqual([await satir(a.id), await satir(b.id)], [[0, [[kabul, true, 4]]], [0, [[kabul, false, 3]]]]);
      await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 4 WHERE uretim_emri_id = $1 AND statu_id = $2', [a.id, s10]);
      const red = await al(b.id);
      assert.equal(red.durum, 400, JSON.stringify(red.govde));
      assert.deepEqual(await teslimler(), [], 'reddedilen alma teslim yazmaz');
      const kendi = await al(a.id);
      assert.equal(kendi.durum, 200, JSON.stringify(kendi.govde));
      assert.deepEqual(await teslimler(), [[a.id, 4]]);
      assert.deepEqual([await satir(a.id), await satir(b.id)], [[4, []], [0, []]], 'istasyona alınan parça öteki emirde sayılmaz');
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  test('girdili emir: fason adımının çıkanı YM ise dönüşte YM mal kabule girer, giden statülü HM tükenir', async () => {
    const f = await fasonFirmaKur(false);
    const kart = async (sira: number, tur: string) => (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'SF-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`sf-dnm-${sira}`, tur, sira, JSON.stringify({ id: `sf-dnm-${sira}`, com: { ad: `Deneme ${sira}` } }), yoneticiId]))!.no;
    const [hm, ym] = [await kart(3, 'hammadde'), await kart(4, 'yarimamul')];
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('SF-HM2', 'OP 10', 'sf2-10', '#2F6FDE', 'HM') RETURNING id"))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === urunNo && g.opNo === 10 ? s10 : null));
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === urunNo && g.opNo === 20 ? ym : null));
    try {
      const [m1, m3] = [await makineKur(), await makineKur()];
      const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
        projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
        isEmirleri: [adim(1, { tur: 'makine', id: m1 }, [{ malzemeNo: hm, miktar: '2' }]), adim(2, { tur: 'fason', id: f.firmaId }), adim(3, { tur: 'makine', id: m3 })],
      }));
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id)
        SELECT d.id, 'IST-' || m.istasyon_id, 'istasyon', m.istasyon_id FROM stok_depo d, makine m WHERE d.kod = 'ANA' AND m.id = $1`, [m1]);
      const k1 = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1]))!.id;
      const krn = await karantina();
      const miktar = async (malzemeId: number, konumId: number, st: number | null) => Number((await o().sahip.tek<{ m: string }>(
        'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3', [malzemeId, konumId, st]))!.m);
      assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '20', konumId: k1 }] })).durum, 200);
      assert.equal((await terminal(id, 'baslat')).durum, 200);
      assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 5 })).durum, 200);
      await ilkParcaOnay(id);
      assert.equal((await terminal(id, 'bitir', {})).durum, 200);
      assert.equal((await fason(id, isEmriIdleri[1]!, 'fason-gidis', { adet: 5 })).durum, 200);
      const sip = await hizmetSiparisi(f.firmaId);
      assert.equal((await fasonKabulu(sip.siparisSatirId, hm, 5, isEmriIdleri[1]!)).durum, 400, 'rotada çıkan YM: HM kartıyla dönüş reddedilir');
      const d = await fasonKabulu(sip.siparisSatirId, ym, 5, isEmriIdleri[1]!);
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
      assert.deepEqual([await miktar(hm, krn, s10), await miktar(ym, krn, null)], [0, 5], 'giden 10 kg OP 10 HM tükenir, 5 YM karantinaya girer');
      assert.equal(await kaliteli(krn, id, 'karar_bekliyor'), 5, 'YM karar bekliyor');
      const sarf = await o().sahip.tek<{ m: string }>(
        "SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND cikis_nedeni = 'uretime_sarf'", [id, hm]);
      assert.equal(Number(sarf?.m), 10, 'HM emre sarf edilir');
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });
  // 3708: rotadaki kontrol türü dönüş yolunu belirler. Kaynağında muayene + sonraki adım fason değil: dönüş yalnız adet ve hasar kontrolüyle,
  // karantinasız girer; sonraki adım fasonsa dönüş girmez, adım aktarım kaydıyla kapanır (stok hareketi yok).
  async function kontrolluEmir(firmaId: number, kontrolTuru: 'kaynakta' | 'kontrolsuz', ikinciFirmaId?: number) {
    const m1 = await makineKur();
    const m3 = await makineKur();
    const fasonAdim = { ...adim(2, { tur: 'fason', id: firmaId }), kontrolTuru, muayeneSuresiSaat: kontrolTuru === 'kaynakta' ? 1 : null };
    const adimlar = ikinciFirmaId === undefined
      ? [adim(1, { tur: 'makine', id: m1 }), fasonAdim, adim(3, { tur: 'makine', id: m3 })]
      : [adim(1, { tur: 'makine', id: m1 }), fasonAdim, adim(3, { tur: 'fason', id: ikinciFirmaId }), adim(4, { tur: 'makine', id: m3 })];
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo), isEmirleri: adimlar,
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 9 })).durum, 200);
    await ilkParcaOnay(id);
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
    const konum = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1]))!.id;
    await o().vt.tx((db) => uretimGirisi(db, yoneticiId, { uretimEmriId: id, malzemeId: urunNo, miktar: '9', konumId: konum }));
    return { id, fasonIsEmriId: isEmriIdleri[1]!, ikinciIsEmriId: isEmriIdleri[2]! };
  }

  // 3809: kaynağında muayene Kalite Merkezi'nden onaylanır (göç KYM tipini açar; adım istasyonsuz girer).
  async function muayeneOnayla(emirId: number, saglam: number, red: number): Promise<void> {
    const m = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ek_aciklama = 'Otomatik kaynağında muayene'", [emirId]))!.id;
    const r = await istek('kalite', 'POST', `/kalite-merkezi/kaynakta-muayene/${String(m)}/onay`, { saglam, red });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
  }

  test('3708 kaynağında muayene, sonraki adım fason değil: dönüş karantinasız ve serbest girer, hasar firmadan düşer; GKK dışı yolda hasar girilmez', async () => {
    const f = await fasonFirmaKur(true);
    const e = await kontrolluEmir(f.firmaId, 'kaynakta');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 })).durum, 200);
    await muayeneOnayla(e.id, 5, 1);
    const sip = await hizmetSiparisi(f.firmaId);
    const kutuCevap = await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?konumId=${String(sip.kutu)}`);
    assert.equal(kutuCevap.durum, 200, JSON.stringify(kutuCevap.govde));
    const kutuAyrinti = kutuCevap.govde.isler.find((x) => x.isEmriId === e.fasonIsEmriId);
    assert.equal(kutuAyrinti?.donusYolu, 'adet-hasar');
    const kabul = await istek<{ mesaj?: string }>('depo', 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '4', siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId: e.fasonIsEmriId, hasarAdet: 1 } }],
    });
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
    assert.equal(await kaliteli((await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id, e.id, 'serbest'), 4, 'kabul konumuna serbest girer');
    assert.equal(await bakiye('k.tur', 'karantina', e.id), 0, 'karantinaya girmez');
    const hareket = await o().sahip.tek<{ adet: number; hurda: number }>("SELECT adet, hurda_adet AS hurda FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [e.fasonIsEmriId]);
    assert.deepEqual(hareket, { adet: 4, hurda: 1 });
    // 4699: 6 gitti, 4 döndü, 1 firmada hurda: firmada 1 kalır; önceki adımın 9 sağlamından 3'ü gidecektir.
    assert.equal((await emirOp(e.id)).durumMetni, 'Fasonda 1 · Gidecek 3');
  });

  test('3809 kaynağında muayene: gidiş kaliteye görev açar; adetsiz ve gönderileni aşan onay reddedilir; onay görevi kapatır, red dönüşü sınırlar', async () => {
    const f = await fasonFirmaKur(true);
    const e = await kontrolluEmir(f.firmaId, 'kaynakta');
    const taban = (await o().sahip.tek<{ id: string }>('SELECT COALESCE(max(id), 0)::text AS id FROM bildirim_kaydi'))!.id;
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 })).durum, 200);
    const gorev = async () => (await o().sahip.sorgu<{ yapildi: string | null }>(
      "SELECT yapildi::text FROM bildirim_kaydi WHERE tur = 'uretim-emirleri.kaynakta-muayene-bekliyor' AND id > $1 AND kisi_id = $2", [taban, kullanici('kalite').id])).map((g) => g.yapildi);
    assert.deepEqual(await gorev(), [null], 'gidiş kaliteye muayene görevi açar');
    const m = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ek_aciklama = 'Otomatik kaynağında muayene'", [e.id]))!.id;
    const onay = (saglam: number, red: number) => istek<{ mesaj?: string }>('kalite', 'POST', `/kalite-merkezi/kaynakta-muayene/${String(m)}/onay`, { saglam, red });
    assert.equal((await onay(0, 0)).durum, 400, 'adetsiz onay reddedilir');
    const asan = await onay(6, 1);
    assert.deepEqual([asan.durum, asan.govde.mesaj], [400, 'Sağlam ve red toplamı firmaya gönderilen adedi aşıyor.']);
    assert.equal((await istek('depo', 'POST', `/kalite-merkezi/kaynakta-muayene/${String(m)}/onay`, { saglam: 5, red: 1 })).durum, 403);
    await muayeneOnayla(e.id, 5, 1);
    assert.equal((await gorev())[0] !== null, true, 'onay görevi kapatır');
    assert.equal((await onay(5, 1)).durum, 409, 'onay bir kez verilir');
    const sip = await hizmetSiparisi(f.firmaId);
    const fazla = await istek('depo', 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '6', siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId: e.fasonIsEmriId } }],
    });
    assert.notEqual(fazla.durum, 200, 'muayenede red edilen adet sağlam dönemez');
    const tam = await istek('depo', 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '5', siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId: e.fasonIsEmriId, hasarAdet: 1 } }],
    });
    assert.equal(tam.durum, 200, JSON.stringify(tam.govde));
  });

  test('3708 hasar adedi yalnız kaynağında muayeneli dönüşte girilir; GKK yolunda reddedilir', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 })).durum, 200);
    const sip = await hizmetSiparisi(f.firmaId);
    await karantina();
    const r = await istek('depo', 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: '4', siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId: e.fasonIsEmriId, hasarAdet: 1 } }],
    });
    assert.equal(r.durum, 400);
  });

  test('3708 kaynağında muayene, sonraki adım fason: dönüş girmez, aktarım kaydı adımı kapatır, stok hareketi yok', async () => {
    const f1 = await fasonFirmaKur(true);
    const f2 = await fasonFirmaKur(true);
    const e = await kontrolluEmir(f1.firmaId, 'kaynakta', f2.firmaId);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 })).durum, 200);
    const sip = await hizmetSiparisi(f1.firmaId);
    await karantina();
    const kutuCevap = await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?konumId=${String(sip.kutu)}`);
    assert.equal(kutuCevap.durum, 200, JSON.stringify(kutuCevap.govde));
    const kutu = kutuCevap.govde.isler.find((x) => x.isEmriId === e.fasonIsEmriId);
    assert.equal(kutu?.donusYolu, 'aktarim');
    assert.ok(typeof kutu?.sonrakiFirma === 'string' && kutu.sonrakiFirma.length > 0, 'aktarım yolunda sonraki firmanın adı gelir');
    const donus = await fasonKabulu(sip.siparisSatirId, urunNo, 4, e.fasonIsEmriId);
    assert.equal(donus.durum, 409, 'aktarım yolunda mal kabul dönüşü girmez');
    const once = await bakiye('k.tur', 'karantina', e.id);
    const a = await istek<{ aktarimId: number }>('depo', 'POST', '/stok/fason-aktarimi', { isEmriId: e.fasonIsEmriId, saglamAdet: 5, hurdaAdet: 1 });
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    const kayit = await o().sahip.tek<{ saglam: number; hurda: number; hedef: number }>(
      'SELECT saglam_adet AS saglam, hurda_adet AS hurda, hedef_firma_id AS hedef FROM uretim_emirleri_fason_aktarimi WHERE is_emri_id = $1', [e.fasonIsEmriId]);
    assert.deepEqual(kayit, { saglam: 5, hurda: 1, hedef: f2.firmaId });
    assert.equal(await bakiye('k.tur', 'karantina', e.id), once, 'aktarım stok hareketi yazmaz');
    const fazla = await istek('depo', 'POST', '/stok/fason-aktarimi', { isEmriId: e.fasonIsEmriId, saglamAdet: 9, hurdaAdet: 0 });
    assert.equal(fazla.durum, 409, 'gönderilenden fazla aktarılamaz');
  });

  test('3708 aktarım yalnız aktarım yolundaki fasonda yazılır (GKK yolunda reddedilir)', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 6 })).durum, 200);
    const a = await istek('depo', 'POST', '/stok/fason-aktarimi', { isEmriId: e.fasonIsEmriId, saglamAdet: 4, hurdaAdet: 0 });
    assert.equal(a.durum, 409, JSON.stringify(a.govde));
  });

  // Risk 1 ve 2: aktarım satırı yanıt şemasını bozmaz (pozitif kimlik, kaynak 'aktarim') ve parçayı firmalar arasında taşır; ikinci firmanın dönüşü girer.
  test('3708 aktarım parçayı ilk firmadan ikinci firmaya taşır, emir ayrıntısı okunur, ikinci firmanın dönüşü girer; hurda ilk firmadan düşer', async () => {
    const f1 = await fasonFirmaKur(true);
    const f2 = await fasonFirmaKur(true);
    const e = await kontrolluEmir(f1.firmaId, 'kaynakta', f2.firmaId);
    await karantina();
    const firmada = async (firmaId: number): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
      `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
        WHERE k.kod = ANY($1::text[]) AND p.uretim_emri_id = $2`, [[`YLD-${firmaId}`, `FSN-${firmaId}`], e.id]))!.m);
    // 4657: önceki adımın 9 sağlamının hepsi gider; kalan varken fason adımı tamamlanmaz.
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
    assert.equal(await firmada(f1.firmaId), 9);
    const a = await istek('depo', 'POST', '/stok/fason-aktarimi', { isEmriId: e.fasonIsEmriId, saglamAdet: 8, hurdaAdet: 1 });
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    assert.deepEqual([await firmada(f1.firmaId), await firmada(f2.firmaId)], [0, 8], 'sağlam ikinci firmaya geçer, hurda ilk firmadan düşer');
    const ayrinti = await istek<{ emir: { isEmirleri: { id: number; fason: { hareketler: { id: number; kaynak?: string; yon: string }[] } | null }[] } }>('depo', 'GET', `/adimli-emirler/${String(e.id)}`);
    assert.equal(ayrinti.durum, 200, JSON.stringify(ayrinti.govde));
    const h = ayrinti.govde.emir.isEmirleri.find((i) => i.id === e.fasonIsEmriId)?.fason?.hareketler.find((x) => x.kaynak === 'aktarim');
    assert.ok(h !== undefined && h.id > 0 && h.yon === 'donus', 'aktarım satırı pozitif kimlikle gelir');
    // 4708: siparişte aktarım hurdasıyla ayrı satır, sonraki firma teslim yeri olarak görünür.
    const sf = await siparisFasonu((await adimaSiparis(f1.firmaId, e.fasonIsEmriId)).talepId);
    const ikinciFirma = (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [f2.firmaId]))!.ad;
    assert.deepEqual([sf.adimlar[0]!.teslimYeri, sf.adimlar[0]!.kaynaktaMuayene, toplamlar(sf)], [ikinciFirma, true, { giden: 9, donen: 8, hurda: 1, depoda: 0, firmada: 0, donmeyen: 0 }]);
    assert.deepEqual(sf.hareketler.map((x) => [x.yon, x.giden, x.donen, x.hurda, x.belgeNo]), [['gidis', 9, null, null, sf.hareketler[0]!.belgeNo], ['aktarim', null, 8, 1, null]]);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-tamamla')).durum, 200);
    await muayeneOnayla(e.id, 8, 1);
    assert.equal((await fason(e.id, e.ikinciIsEmriId, 'fason-gidis', { adet: 8 })).durum, 200);
    assert.equal(await firmada(f2.firmaId), 8, 'ikinci gidiş stoğu çiftlemez');
    const sip2 = await hizmetSiparisi(f2.firmaId);
    const d = await fasonKabulu(sip2.siparisSatirId, urunNo, 8, e.ikinciIsEmriId);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
  });

  // 3809 kabul: fason dönüşünün GKK'sı Kalite Merkezi'nde adet bazında parça parça verilir; GKK adımı kararla kendiliğinden kapanır.
  test('3809: 9 dönen parçanın 7si serbest (4 + 3), 2si red; adım ve görev kapanır, Yapılan listesinde görünür, yetkisiz karar 403', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
    const sip = await hizmetSiparisi(f.firmaId);
    const krn = await karantina();
    const taban = (await o().sahip.tek<{ id: string }>('SELECT COALESCE(max(id), 0)::text AS id FROM bildirim_kaydi'))!.id;
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 9, e.fasonIsEmriId)).durum, 200);
    const gorev = () => o().sahip.sorgu<{ yapildi: string | null }>(
      "SELECT yapildi::text FROM bildirim_kaydi WHERE tur = 'stok.fason-gkk-bekliyor' AND id > $1 AND kisi_id = $2", [taban, kullanici('kalite').id]);
    assert.deepEqual((await gorev()).map((g) => g.yapildi), [null], 'dönüş kaliteye görev açar');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-tamamla', {})).durum, 200);
    const karar = (adet: number, sonuc: string, kim = 'kalite') =>
      istek<{ bekleyenAdet: number; adimKapandi: boolean }>(kim, 'POST', `/kalite-merkezi/giris/fason/${String(e.fasonIsEmriId)}/karar`, { [sonuc]: adet });
    assert.equal((await karar(1, 'serbest', 'depo')).durum, 403, 'karar kalite-merkezi.onayla ister');
    const asan = await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.fasonIsEmriId)}/karar`, { serbest: 4, red: 6 });
    assert.equal(asan.durum, 400, 'üç sonucun toplamı bekleyeni aşarsa karar bütünüyle reddedilir');
    assert.equal(await kaliteli(krn, e.id, 'karar_bekliyor'), 9, 'reddedilen kararın ilk sonucu da yazılmaz');
    assert.deepEqual((await karar(4, 'serbest')).govde, { bekleyenAdet: 5, adimKapandi: false });
    assert.deepEqual((await karar(3, 'serbest')).govde, { bekleyenAdet: 2, adimKapandi: false });
    assert.deepEqual((await karar(2, 'red')).govde, { bekleyenAdet: 0, adimKapandi: true });
    assert.equal((await karar(1, 'red')).durum, 409, 'bekleyen kalmadı');
    const kabulKonumu = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    assert.deepEqual([await kaliteli(kabulKonumu, e.id, 'serbest'), await kaliteli(krn, e.id, 'red'), await kaliteli(krn, e.id, 'karar_bekliyor')], [7, 2, 0]);
    const adimlar = await o().sahip.sorgu<{ op: number; durum: string; s: number | null }>(
      'SELECT op_no AS op, durum, saglam_adet AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e.id]);
    assert.deepEqual(adimlar.map((a) => [a.op, a.durum, a.s]), [[10, 'tamam', 9], [20, 'tamam', 9], [25, 'tamam', 7], [30, 'bekliyor', null]]);
    assert.deepEqual((await gorev()).map((g) => g.yapildi !== null), [true], 'bütün adet kararlanınca görev kapanır');
    const bugun = (await o().sahip.tek<{ g: string }>('SELECT current_date::text AS g'))!.g;
    const yapilan = await istek<KmGirisKayitlariCevabi>('kalite', 'GET', `/kalite-merkezi/giris/kayitlar?baslangic=${bugun}&bitis=${bugun}`);
    assert.equal(yapilan.durum, 200, JSON.stringify(yapilan.govde));
    assert.deepEqual(yapilan.govde.fason.filter((x) => x.uretimEmriId === e.id).map((x) => [x.opNo, x.sonuc, x.miktar]).sort(),
      [[20, 'red', '2.000'], [20, 'serbest', '3.000'], [20, 'serbest', '4.000']]);
  });

  test('DEP-EP-1, KM-EP-1 (4686): kısmi fason dönüşü e-postası bu dönüşü, gideni ve toplam döneni ayrı yazar; son karar verilince sonuç bir kez gider', async () => {
    const TURLER = ['stok.fason-gkk-bekliyor', 'kalite-merkezi.fason-gkk-yapildi'];
    const POSTA = { TMIV2_POSTA_SUNUCUSU: '127.0.0.1:1', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok' };
    const onceki = { ...process.env };
    Object.assign(process.env, POSTA);
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', '\"kurum-ici\"', $1)", [yoneticiId]);
    await o().sahip.sorgu('INSERT INTO bildirim_olay_acik (tur, acik, degistiren_id) SELECT unnest($1::text[]), true, $2', [TURLER, yoneticiId]);
    await o().sahip.sorgu("INSERT INTO bildirim_eposta_tetikleyici (tur, eposta, zaman, degistiren_kisi_id) SELECT unnest($1::text[]), true, 'hemen', $2", [TURLER, yoneticiId]);
    const mailler = (tur: string, kim: string) => o().sahip.sorgu<{ no: string; baslik: string; ayrinti: Record<string, unknown> & { kalemler: { satirlar: { hucreler: string[] }[] } } }>(
      'SELECT kayit_no AS no, baslik, ayrinti FROM bildirim_eposta_kuyrugu WHERE tur = $1 AND kisi_id = $2 ORDER BY id', [tur, kullanici(kim).id]);
    try {
      const f = await fasonFirmaKur(true);
      const firma = `Deneme Fason ${sayac}`;
      const e = await fasonluEmir(f.firmaId);
      const no = (await emirNolari(o().vt, [e.id])).get(e.id);
      assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
      const sip = await hizmetSiparisi(f.firmaId);
      await karantina();
      assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 6, e.fasonIsEmriId)).durum, 200);
      const bekleyen = (await mailler('stok.fason-gkk-bekliyor', 'kalite'))[0]!;
      assert.deepEqual([bekleyen.no, bekleyen.baslik, bekleyen.ayrinti.firma, bekleyen.ayrinti.bagliKayit], [no, 'Fason döndü, GKK bekliyor', firma, 'OP 20 · Adım 2']);
      assert.deepEqual(bekleyen.ayrinti.kalemler.satirlar.map((x) => x.hucreler), [['6 adet', '9 adet', '6 adet']]);
      assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 3, e.fasonIsEmriId)).durum, 200);
      const karar = async (g: object) => assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.fasonIsEmriId)}/karar`, g)).durum, 200);
      await karar({ serbest: 5 });
      assert.deepEqual(await mailler('kalite-merkezi.fason-gkk-yapildi', 'satinalma'), [], 'bekleyen parça varken sonuç gitmez');
      await karar({ serbest: 1, sartli: 1, red: 2 });
      for (const kim of ['satinalma', 'planlama_proje']) {
        const l = await mailler('kalite-merkezi.fason-gkk-yapildi', kim);
        assert.deepEqual(l.map((x) => [x.no, x.baslik, x.ayrinti.firma, x.ayrinti.sonuc]), [[no, 'Fason dönüşünün GKK\'sı yapıldı', firma, '2 adet ret']]);
        assert.deepEqual(l[0]!.ayrinti.kalemler.satirlar.map((x) => x.hucreler), [['6 adet', '1 adet', '2 adet']]);
      }
      assert.deepEqual(await mailler('kalite-merkezi.fason-gkk-yapildi', 'kalite'), [], 'kararı veren almaz');
    } finally {
      for (const d of Object.keys(POSTA)) { if (onceki[d] === undefined) delete process.env[d]; else process.env[d] = onceki[d]; }
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'bildirim.eposta-kipi'");
      await o().sahip.sorgu('DELETE FROM bildirim_olay_acik WHERE tur = ANY($1::text[])', [TURLER]);
      await o().sahip.sorgu('DELETE FROM bildirim_eposta_tetikleyici WHERE tur = ANY($1::text[])', [TURLER]);
    }
  });

  test('3982: kapanışın fason maddesi firmadaki ve GKK kararı bekleyen parçada eksik, karar verilince tamam', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    // Kapanış kaydı emir bitince açılır; açık emrin madde hesabı aynıdır, kayıt burada elle açılır (stok.test.ts kalıbı).
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1)', [e.id]);
    const madde = async () => {
      const c = await istek<KapanisCevabi>('kalite', 'GET', `/adimli-emirler/${String(e.id)}/kapanis`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const m = c.govde.maddeler.find((x) => x.madde === 'fason');
      return [m?.durum, m?.ayrinti];
    };
    assert.deepEqual(await madde(), ['tamam', 'Firmada ve karar bekleyen parça yok'], 'gönderilmemiş emirde firmada parça yok');
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
    assert.deepEqual(await madde(), ['eksik', 'firmada: SF-DNM-00001 9'], 'Yolda konumu da firmanındır');
    const sip = await hizmetSiparisi(f.firmaId);
    await karantina();
    const kabul = await fasonKabulu(sip.siparisSatirId, urunNo, 6, e.fasonIsEmriId);
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
    assert.deepEqual(await madde(), ['eksik', 'firmada: SF-DNM-00001 3; karantinada GKK kararı bekleyen: SF-DNM-00001 6']);
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 3, e.fasonIsEmriId)).durum, 200);
    const karar = (adet: number, sonuc: string) => istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.fasonIsEmriId)}/karar`, { [sonuc]: adet });
    assert.equal((await karar(8, 'serbest')).durum, 200);
    assert.deepEqual(await madde(), ['eksik', 'karantinada GKK kararı bekleyen: SF-DNM-00001 1']);
    assert.equal((await karar(1, 'red')).durum, 200);
    assert.deepEqual(await madde(), ['tamam', 'Firmada ve karar bekleyen parça yok'], 'kararlı red karantinada kalır ama karar beklemez');
  });

  test('3809 ters sıra: kalite bütün dönüşe önce karar verir, sonra "Fasonu tamamla" GKK adımını kapatır ve emir sonraki adıma geçer', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
    const sip = await hizmetSiparisi(f.firmaId);
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 9, e.fasonIsEmriId)).durum, 200);
    const r = await istek<{ bekleyenAdet: number; adimKapandi: boolean }>('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.fasonIsEmriId)}/karar`, { serbest: 7, red: 2 });
    assert.deepEqual(r.govde, { bekleyenAdet: 0, adimKapandi: false }, 'fason adımı açıkken GKK adımı kapanmaz');
    const adimlar = async () => (await o().sahip.sorgu<{ op: number; durum: string; s: number | null }>(
      'SELECT op_no AS op, durum, saglam_adet AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e.id])).map((a) => [a.op, a.durum, a.s]);
    assert.deepEqual((await adimlar())[2], [25, 'calisiyor', null]);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-tamamla', {})).durum, 200);
    assert.deepEqual(await adimlar(), [[10, 'tamam', 9], [20, 'tamam', 9], [25, 'tamam', 7], [30, 'bekliyor', null]]);
  });

  test('3809 geçiş: arkasında otomatik GKK adımı olmayan eski emirde karar yalnız stoğu değiştirir; parça serbest kalır', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
    const gkk = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ek_aciklama = 'Otomatik GKK'", [e.id]))!.id;
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE id = $1', [gkk]);
    const sip = await hizmetSiparisi(f.firmaId);
    await karantina();
    assert.equal((await fasonKabulu(sip.siparisSatirId, urunNo, 9, e.fasonIsEmriId)).durum, 200);
    const liste = await istek<KmGirisBekleyenCevabi>('kalite', 'GET', '/kalite-merkezi/giris/bekleyenler');
    assert.deepEqual(liste.govde.fason.filter((x) => x.uretimEmriId === e.id).map((x) => [x.bekleyenAdet, x.gkkAdimi]), [[9, false]], 'eski dönüş listeye kendiliğinden düşer');
    const r = await istek<{ bekleyenAdet: number; adimKapandi: boolean }>('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.fasonIsEmriId)}/karar`, { sartli: 9, not: 'ORN- şart' });
    assert.deepEqual(r.govde, { bekleyenAdet: 0, adimKapandi: false });
    const kabulKonumu = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    assert.equal(await kaliteli(kabulKonumu, e.id, 'sartli'), 9);
  });
});
