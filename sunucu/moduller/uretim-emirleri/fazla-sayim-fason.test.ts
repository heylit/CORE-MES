import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBaslat, emirBitir, emirSayim, fasonDonusuKaydet, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hazirlikCozucusuKaydet, operasyonaOzguCozuculeriKaldir } from './hazirlik.ts';
import type { HazirlikCozucusu } from './hazirlik.ts';
import { fasonGidis, fasonTamamla } from './is-emri-servis.ts';

// 4514 b (Test bakışı 5): "Stoğa girişi sınırlar" ayarında fasondan sonraki iç adıma giren, fasonun serbest dönen sağlamıdır (dönüşte
// yalnız adet ve hasar). Fason adımında sayım satırı yoktur; giren sayımdan okunsaydı arkasındaki adımın bütün sağlamı stoğa girmemiş
// sayılırdı. GKK'ya dönen fasonda (karantina) giren GKK kabulüdür; karar yokken 0 (647 a uyarısıyla aynı).
describe('4514 fazla sayım: fason öncül (gerçek PostgreSQL)', () => {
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
  const yansiyan = async (ie: number): Promise<number | null> =>
    (await o().sahip.tek<{ y: number | null }>('SELECT stoga_yansiyan AS y FROM uretim_emirleri_is_emri WHERE id = $1', [ie]))!.y;

  async function tezgah(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`FSF${sayac}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`FSI${sayac}`, `ORN istasyon ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`FSM${sayac}`, 'ORN tezgah', ist]))!.id;
  }
  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak'], ek: Partial<IsEmriGirdisi> = {}): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak,
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], ...ek,
  });
  const fason = (sira: number, donusKontrolu: 'gkk' | 'adet_hasar'): IsEmriGirdisi =>
    adim(sira, { tur: 'fason', id: firma }, { ayarSuresiDk: null, birimSureDk: null, terminGun: 2, donusKontrolu });
  async function hazirla(donusKontrolu: 'gkk' | 'adet_hasar' = 'adet_hasar'): Promise<{ id: number; ie: [number, number, number] }> {
    const [a, b] = [await tezgah(), await tezgah()];
    const r = await tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, projeId,
      isEmirleri: [adim(1, { tur: 'makine', id: a }), fason(2, donusKontrolu), adim(3, { tur: 'makine', id: b })],
    }));
    const id = r.uretimEmriId;
    const ie = r.isEmriIdleri as [number, number, number];
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie[0]));
    await tx((db) => emirBitir(db, operator, id, 10, undefined, ie[0]));
    await tx((db) => fasonGidis(db, yonetici, id, ie[1], 10));
    return { id, ie };
  }

  let rotaCozucusu: HazirlikCozucusu | null = null;
  let ozguGeri: (() => void) | undefined;
  before(async () => {
    ozguGeri = operasyonaOzguCozuculeriKaldir();
    rotaCozucusu = hazirlikCozucusuKaydet('rota', null);
    ortam = await testVeritabaniKur('uretim_fazla_sayim_fason');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const operatorRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'");
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!operatorRolu || !yoneticiRolu) throw new Error('rol yok');
    operator = (await ortam.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'ORN Operator', kullaniciAdi: 'operator', parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, operatorRolu.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    }))!;
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.FSF', 'ORN proje', $1) RETURNING id", [yoneticiId]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('FSF-T', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    // GKK adımı (fason arkasında istasyonsuz) bu dosyanın konusu değil; fason doğrudan iç adıma döner.
    await ortam.sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET aktif = false WHERE kod = 'GKK'");
    firma = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('FSF-ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('fsf-orn-1', 'mamul', 'FSF-ORN-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'fsf-orn-1', com: { ad: 'ORN mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    await ortam.sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.fazla-sayim-stogu', '\"sinirla\"'::jsonb, $1)", [yoneticiId]);
  });
  after(async () => { hazirlikCozucusuKaydet('rota', rotaCozucusu); ozguGeri?.(); await ortam?.kaldir(); });

  test('fason dönüp bitince arkasındaki adımın sağlamı stoğa tam girer; fazlası dönen sağlamla sınırlanır', async () => {
    const { id, ie } = await hazirla();
    await tx((db) => fasonDonusuKaydet(db, yoneticiId, id, ie[1], 9, 1));
    await tx((db) => fasonTamamla(db, yonetici, id, ie[1]));
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie[2]));
    const s = await tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet: 9 }, { isEmriId: ie[2] }));
    assert.equal(s.uyari, null, 'dönen 9 sağlamın 9 sayımı stoğa tam girer');
    assert.equal(await yansiyan(ie[2]), 9);
    const f = await tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet: 2 }, { isEmriId: ie[2] }));
    assert.match(f.uyari ?? '', /OP 30: 2 adet stoğa girmedi/);
    assert.equal(await yansiyan(ie[2]), 9);
  });

  test('fason kısmen dönmüşken (bitmeden) arkasındaki adıma giren dönen sağlamdır', async () => {
    const { id, ie } = await hazirla();
    await tx((db) => fasonDonusuKaydet(db, yoneticiId, id, ie[1], 6, 0));
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie[2]));
    const s = await tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet: 8 }, { isEmriId: ie[2] }));
    assert.equal(await yansiyan(ie[2]), 6, 'dönen 6; sayım 8');
    assert.match(s.uyari ?? '', /OP 30: 2 adet stoğa girmedi/);
    // Kalan dönüş ve fason bitişi: ardıl uzlaşır, girmeyen 2 adet sayımsız stoğa girer.
    await tx((db) => fasonDonusuKaydet(db, yoneticiId, id, ie[1], 4, 0));
    await tx((db) => fasonTamamla(db, yonetici, id, ie[1]));
    assert.equal(await yansiyan(ie[2]), 8, 'fason bitişinde ardıl uzlaştı');
  });

  test('GKK kararı beklenen fasonun arkasındaki adıma giren GKK kabulüdür; karar yokken sağlam stoğa girmez', async () => {
    const { id, ie } = await hazirla('gkk');
    await tx((db) => fasonDonusuKaydet(db, yoneticiId, id, ie[1], 10, 0));
    await tx((db) => emirBaslat(db, operator, id, undefined, undefined, ie[2]));
    const s = await tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet: 3 }, { isEmriId: ie[2] }));
    assert.equal(await yansiyan(ie[2]), 0);
    assert.match(s.uyari ?? '', /önceki adımdan gelen 0/);
    assert.match(s.uyari ?? '', /OP 30: 3 adet stoğa girmedi/);
  });
});
