import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBaslat, emirBitir, emirSayim, fasonDonusuKaydet, fasonGonderimleri, kararliSayimiSonuclandir, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hazirlikCozucusuKaydet, operasyonaOzguCozuculeriKaldir } from './hazirlik.ts';
import type { HazirlikCozucusu } from './hazirlik.ts';
import { fasonGidis, fasonTamamla, siradakiFason } from './is-emri-servis.ts';
import { FASON_GIDIS_ASIMI, FASON_ONCUL_SURUYOR, FASON_SIRASI_DEGIL, fasonGonderilecekVar } from './kurallar.ts';

// 1345: sıradaki adım fasondayken sonraki tezgâh adımı başlatılınca emir istasyonsuz başlamaya çalışıyordu (ham 500).
// 1346: dallı emirde fason dalı, paralel dal bitmeden gidişe açılmıyordu; kural öncüllere değil sıraya bakıyordu.
describe('uretim-emirleri fason ve dallı rota (1345, 1346; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let yonetici: Kullanici;
  let operator: Kullanici;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let firma = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  const emirSatiri = (id: number) => o().sahip.tek<{ durum: string; istasyon_id: number | null }>('SELECT durum, istasyon_id FROM uretim_emri WHERE id = $1', [id]);
  const adimDurumu = async (id: number) => (await o().sahip.sorgu<{ op: number; durum: string }>(
    'SELECT op_no AS op, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id])).map((a) => [a.op, a.durum]);

  async function tezgah(): Promise<{ ist: number; makine: number }> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`FDM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`FDI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`FDMK${sayac}`, 'Tezgah', ist]))!.id;
    return { ist, makine };
  }

  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak'], ek: Partial<IsEmriGirdisi> = {}): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak,
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], ...ek,
  });
  const fason = (sira: number, ek: Partial<IsEmriGirdisi> = {}): IsEmriGirdisi =>
    adim(sira, { tur: 'fason', id: firma }, { ayarSuresiDk: null, birimSureDk: null, terminGun: 2, ...ek });
  const bekle = (opNo: number) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null });
  const ac = async (isEmirleri: IsEmriGirdisi[]): Promise<{ id: number; ie: number[] }> => {
    const r = await tx((db) => uretimEmriAc(db, yonetici, { malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri, projeId }));
    return { id: r.uretimEmriId, ie: r.isEmriIdleri };
  };
  const bitir = (id: number, ie: number, adet = 10) => tx((db) => emirBitir(db, operator, id, adet, undefined, ie));
  const fasonuKapat = async (id: number, ie: number, gonderilen: number) => {
    await tx((db) => fasonDonusuKaydet(db, yoneticiId, id, ie, gonderilen, 0));
    await tx((db) => fasonTamamla(db, yonetici, id, ie));
  };

  // Sabit eski rota revizyonunda; rota hazırlık uyarısı (UE-B13) bu dosyanın ölçtüğü sıra uyarısını örtmesin.
  let rotaCozucusu: HazirlikCozucusu | null = null;
  // 3948: operasyona özgü maddeler bu dosyanın ölçtüğü uyarıya karışmaz (kendi testi hazirlik-onerisi.test.ts).
  let ozguGeri: (() => void) | undefined;
  before(async () => {
    ozguGeri = operasyonaOzguCozuculeriKaldir();
    rotaCozucusu = hazirlikCozucusuKaydet('rota', null);
    ortam = await testVeritabaniKur('uretim_fason_dal');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const operatorRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'");
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!operatorRolu || !yoneticiRolu) throw new Error('rol yok');
    operator = (await ortam.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme Operatör', kullaniciAdi: 'operator', parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, operatorRolu.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    }))!;
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.FDAL', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('FD-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    // 3809: GKK tipi aktifken fasonun arkasına istasyonsuz otomatik GKK adımı girer; bu dosya fason ve sıra kurallarına bakar, GKK
    // adımı fason-gkk.test.ts ve fason-kontrol-akis.test.ts'de sınanır.
    await ortam.sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET aktif = false WHERE kod = 'GKK'");
    firma = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('FD-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('fd-dnm-1', 'mamul', 'FD-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'fd-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => { hazirlikCozucusuKaydet('rota', rotaCozucusu); ozguGeri?.(); await ortam?.kaldir(); });

  test('1345 tek hat: OP20 fasondayken OP30 adımı verilerek başlar, 500 değil; emir OP30 istasyonunda başlar', async () => {
    const a = await tezgah();
    const b = await tezgah();
    const { id, ie: [ie1, ie2, ie3] } = await ac([adim(1, { tur: 'makine', id: a.makine }), fason(2), adim(3, { tur: 'makine', id: b.makine })]) as
      { id: number; ie: [number, number, number] };
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie1));
    await bitir(id, ie1);
    assert.deepEqual(await emirSatiri(id), { durum: 'planli', istasyon_id: null }, 'sıradaki adım fason: emrin istasyonu boş');

    const r = await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie3));
    assert.equal(r.uyari, 'OP 20 bitmeden OP 30 başlatıldı.', 'bugünkü sıra dışı uyarısı aynen gelir');
    assert.deepEqual(await emirSatiri(id), { durum: 'basladi', istasyon_id: b.ist });
    assert.deepEqual(await adimDurumu(id), [[10, 'tamam'], [20, 'bekliyor'], [30, 'calisiyor']]);
    await assert.rejects(bitir(id, ie3), /OP 20 bitmeden OP 30 bitirilemez/, 'fason dönmeden bitiş reddi değişmez');
    assert.ok(ie2 > 0);
  });

  test('1345 + 1346 dallı: fason dalı paralel dal çalışırken gider; birleştirme fason dönmeden başlar; emir biter', async () => {
    const a = await tezgah();
    const b = await tezgah();
    const c = await tezgah();
    // OP10 ana hat; OP20 A dalı tezgâh; OP30 B dalı fason; OP40 iki dalı birleştirir.
    const { id, ie: [ie1, ie2, ie3, ie4] } = await ac([
      adim(1, { tur: 'makine', id: a.makine }, { onculler: [] }),
      adim(2, { tur: 'makine', id: b.makine }, { dal: 'A', onculler: [bekle(10)] }),
      fason(3, { dal: 'B', onculler: [bekle(10)] }),
      adim(4, { tur: 'makine', id: c.makine }, { onculler: [bekle(20), bekle(30)] }),
    ]) as { id: number; ie: [number, number, number, number] };

    // 4657: öncül başlamadan gidiş kapalı; Okut adımı ve nedeni gösterir.
    assert.equal((await tx((db) => siradakiFason(db, id)))?.engel, 'OP 30 fason; önceki adım (OP 10) henüz başlamadı.', 'OP10 başlamadan fason gidişi kapalı');
    await assert.rejects(tx((db) => fasonGidis(db, yonetici, id, ie3, 4)), (h: unknown) => h instanceof UygulamaHatasi && h.message === FASON_SIRASI_DEGIL);
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie1));
    await bitir(id, ie1);
    assert.equal((await tx((db) => siradakiFason(db, id)))?.isEmriId, ie3, 'öncülü OP10 bitti: fason sırada');

    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie2));
    await tx((db) => fasonGidis(db, yonetici, id, ie3, 4));
    assert.equal((await tx((db) => siradakiFason(db, id)))?.isEmriId, ie3, 'A dalı çalışırken de fason sırada');
    await tx((db) => fasonGidis(db, yonetici, id, ie3, 6));
    await bitir(id, ie2);
    assert.deepEqual(await emirSatiri(id), { durum: 'planli', istasyon_id: null });

    const r = await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie4));
    assert.equal(r.uyari, 'OP 30 bitmeden OP 40 başlatıldı.');
    assert.deepEqual(await emirSatiri(id), { durum: 'basladi', istasyon_id: c.ist });
    await assert.rejects(bitir(id, ie4), /OP 30 bitmeden OP 40 bitirilemez/);

    await fasonuKapat(id, ie3, 10);
    assert.deepEqual(await emirSatiri(id), { durum: 'basladi', istasyon_id: c.ist }, 'fasonun tamamlanması çalışan emrin istasyonunu ezmez');
    await bitir(id, ie4);
    assert.deepEqual(await adimDurumu(id), [[10, 'tamam'], [20, 'tamam'], [30, 'tamam'], [40, 'tamam']]);
    assert.equal((await emirSatiri(id))?.durum, 'bitti');
  });

  // 4657 (kullanıcı kararı 21.12, 1346'yı yalnız gidiş için değiştirir): öncül sürerken gidiş açık, sınır sayılmış sağlam; sağlam 0 iken
  // gönderilebilir aşımı (FASON_GIDIS_ASIMI) ve Okut'ta neden. Eski iddia "önceki adım bitmeden 409 SIRASI_DEGIL" bu karara göre değişti.
  test('1346 + 4657 tek hat: öncül listesiz emirde önceki adım sürerken sağlam 0 ise gidiş reddedilir, nedeni Okut yazar', async () => {
    const a = await tezgah();
    const b = await tezgah();
    const { id, ie: [ie1, ie2, ie3] } = await ac([adim(1, { tur: 'makine', id: a.makine }), adim(2, { tur: 'makine', id: b.makine }), fason(3)]) as
      { id: number; ie: [number, number, number] };
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie1));
    await bitir(id, ie1);
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie2));
    const okut = await tx((db) => siradakiFason(db, id));
    assert.equal(okut?.isEmriId, ie3);
    assert.equal(okut?.gonderilebilir, 0);
    assert.equal(okut?.engel, 'OP 30 fason; önceki adımda (OP 20) sayılmış sağlam parça yok.');
    await assert.rejects(tx((db) => fasonGidis(db, yonetici, id, ie3, 4)), (h: unknown) => h instanceof UygulamaHatasi && h.message === FASON_GIDIS_ASIMI);
    await bitir(id, ie2);
    assert.equal((await tx((db) => siradakiFason(db, id)))?.engel, null);
    await tx((db) => fasonGidis(db, yonetici, id, ie3, 10));
  });
  // 4657 (kullanıcı kararı 21.12): OP10 sürerken sayılmış sağlam kadar parça fasona gider; adım öncül bitmeden ve gönderilebilir kalmışken
  // kapanmaz; öncülün sağlamı fasona gidenin altına inmez (terminal eksi sayımı). Kabul 1, 2, 4, 5, 6; Test T1, T2, T3 (Okut ve sevkiyat
  // okuması), T5, T6, T7 (terminal yolu), T8.
  const hata = (mesaj: string) => (h: unknown) => h instanceof UygulamaHatasi && h.message === mesaj;
  test('4657 kısmi gidiş: 5 sağlamla 5 gider, 6. reddedilir; öncül bitince kalan 5; erken tamamlama ve sağlam düşürme reddedilir', async () => {
    const a = await tezgah();
    const b = await tezgah();
    const { id, ie: [ie1, ie2] } = await ac([adim(1, { tur: 'makine', id: a.makine }), fason(2), adim(3, { tur: 'makine', id: b.makine })]) as
      { id: number; ie: [number, number, number] };
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie1));
    assert.equal((await tx((db) => siradakiFason(db, id)))?.engel, 'OP 20 fason; önceki adımda (OP 10) sayılmış sağlam parça yok.', 'kabul 6: sağlam 0');
    await assert.rejects(tx((db) => fasonGidis(db, yonetici, id, ie2, 1)), hata(FASON_GIDIS_ASIMI), 'kabul 6: sağlam 0 iken gidiş yok');
    await tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet: 5 }, { isEmriId: ie1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    const okut = await tx((db) => siradakiFason(db, id));
    assert.deepEqual([okut?.isEmriId, okut?.gonderilebilir, okut?.gonderilen, okut?.engel], [ie2, 5, 0, null], 'Okut: OP10 sürerken 5 gönderilebilir');
    assert.deepEqual((await tx((db) => fasonGonderimleri(db, [{ isEmriId: ie2, uretimEmriId: id, adet: 10 }]))).get(ie2),
      { siradaki: true, gonderilebilir: 5, gonderilen: 0, donen: 0, hurda: 0 }, 'sevkiyat adayı ve depo çıkışı aynı okumadan');
    await tx((db) => fasonGidis(db, yonetici, id, ie2, 5));
    await assert.rejects(tx((db) => fasonGidis(db, yonetici, id, ie2, 1)), hata(FASON_GIDIS_ASIMI), 'kabul 1: 6. parça reddedilir');
    assert.equal((await tx((db) => siradakiFason(db, id)))?.engel, 'OP 20 fason; gönderilecek yeni sağlam parça yok (5 gitti).');
    // Kabul 5 (terminal yolu): 5 gittikten sonra OP10 sağlamı 4'e düşmez; işlem bütün olarak geri alınır.
    await assert.rejects(tx((db) => emirSayim(db, yonetici, id, { tur: 'saglam', adet: -1 }, { isEmriId: ie1 })),
      hata('OP 20 fasonuna 5 parça gitti; önceki adımın sağlamı 5 adedin altına inemez.'));
    await tx((db) => fasonDonusuKaydet(db, yoneticiId, id, ie2, 5, 0));
    await assert.rejects(tx((db) => fasonTamamla(db, yonetici, id, ie2)), hata(FASON_ONCUL_SURUYOR), 'öncül sürüyor: gönderilenin hepsi dönse de kapanmaz');
    await bitir(id, ie1, 10);
    await assert.rejects(tx((db) => fasonTamamla(db, yonetici, id, ie2)), hata(fasonGonderilecekVar(5)), 'kabul 4: 5/10 dönmüş, adım kapanmaz');
    await tx((db) => fasonGidis(db, yonetici, id, ie2, 5));
    await assert.rejects(tx((db) => fasonGidis(db, yonetici, id, ie2, 1)), hata(FASON_GIDIS_ASIMI), 'kabul 2: toplam 10');
    await fasonuKapat(id, ie2, 5);
    assert.deepEqual(await adimDurumu(id), [[10, 'tamam'], [20, 'tamam'], [30, 'bekliyor']]);
  });
  // 4657 Risk k2: gidiş ve öncül sağlamını düşüren sayım aynı emir kilidinde sıralanır; ikisi aynı anda gelse de gönderilen sağlamı geçmez.
  test('4657 eşzamanlı: 5 sağlamda 5 gidiş ve -1 sayım birlikte gelir; ikisinden yalnız biri yazılır', async () => {
    const a = await tezgah();
    const { id, ie: [ie1, ie2] } = await ac([adim(1, { tur: 'makine', id: a.makine }), fason(2)]) as { id: number; ie: [number, number] };
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie1));
    await tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet: 5 }, { isEmriId: ie1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    const sonuc = await Promise.allSettled([
      tx((db) => fasonGidis(db, yonetici, id, ie2, 5)),
      tx((db) => emirSayim(db, yonetici, id, { tur: 'saglam', adet: -1 }, { isEmriId: ie1 })),
    ]);
    assert.equal(sonuc.filter((x) => x.status === 'fulfilled').length, 1, JSON.stringify(sonuc.map((x) => x.status)));
    const okut = await tx((db) => siradakiFason(db, id));
    assert.ok((okut?.gonderilen ?? 0) <= (okut?.gonderilebilir ?? 0), `gönderilen ${String(okut?.gonderilen)} sağlamı ${String(okut?.gonderilebilir)} geçmez`);
  });

  // 5193: liste okuması önceki adımların sayımını bütün işler için bir kez okur. Sayım yalnız önceki adım CORE'da hiç başlamamışken sonucu
  // değiştirir (SmartES'ten devralınan iş, 4679); burada o hâl doğrudan kurulur.
  test('5193 toplu fason okuması: başlamamış önceki adımın sağlamı sırayı açar; karar bekleyen, hurda, net sıfır ve öteki emrin sayımı açmaz', async () => {
    const { ist, makine } = await tezgah();
    const m = (sira: number, ek: Partial<IsEmriGirdisi> = {}) => adim(sira, { tur: 'makine', id: makine }, ek);
    const neden = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('FD-5193', 'ORN neden', 993) RETURNING id"))!.id;
    const say = (db: Db, emir: number, ie: number, tur: string, adet: number) => db.sorgu(
      'INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id, hurda_nedeni_id) VALUES ($1, $2, $3, $4, $5, $6, now(), $7, $8)',
      [emir, yoneticiId, ist, tur, adet, adet < 0, ie, tur === 'hurda' ? neden : null]);
    const dalli = () => ac([m(1, { dal: 'A', onculler: [] }), m(2, { dal: 'B', onculler: [] }), fason(3, { onculler: [bekle(10), bekle(20)] })]);
    const hat = () => ac([m(1), fason(2)]);
    const isler = {
      sagla: await hat(), sayimsiz: await hat(), bekleyen: await hat(), hurda: await hat(), netSifir: await hat(),
      tekDal: await dalli(), ikiDal: await dalli(), fasonArkasi: await ac([m(1), fason(2), fason(3)]),
    };
    const oku = async (db: Db) => {
      const l = Object.entries(isler).map(([ad, e]) => ({ ad, isEmriId: e.ie.at(-1)!, uretimEmriId: e.id, adet: 10 }));
      const g = await fasonGonderimleri(db, l);
      return Object.fromEntries(l.map((x) => [x.ad, [g.get(x.isEmriId)?.siradaki, g.get(x.isEmriId)?.gonderilebilir]]));
    };
    await tx(async (db) => {
      assert.deepEqual(new Set(Object.values(await oku(db)).map((x) => JSON.stringify(x))), new Set(['[false,0]']), 'sayımdan önce hepsi kapalı');
      await say(db, isler.sagla.id, isler.sagla.ie[0]!, 'saglam', 4);
      await say(db, isler.bekleyen.id, isler.bekleyen.ie[0]!, 'karar_bekliyor', 3);
      await say(db, isler.hurda.id, isler.hurda.ie[0]!, 'hurda', 2);
      for (const adet of [4, -4]) await say(db, isler.netSifir.id, isler.netSifir.ie[0]!, 'saglam', adet);
      await say(db, isler.tekDal.id, isler.tekDal.ie[0]!, 'saglam', 5);
      for (const [n, adet] of [5, 3].entries()) await say(db, isler.ikiDal.id, isler.ikiDal.ie[n]!, 'saglam', adet);
      await say(db, isler.fasonArkasi.id, isler.fasonArkasi.ie[0]!, 'saglam', 6);
      assert.deepEqual(await oku(db), {
        sagla: [true, 4], sayimsiz: [false, 0], bekleyen: [false, 0], hurda: [false, 0], netSifir: [false, 0], tekDal: [false, 0], ikiDal: [true, 3], fasonArkasi: [false, 0],
      }, 'aynı işlemdeki ikinci okuma yeni sayımı görür');
    });
  });
});
