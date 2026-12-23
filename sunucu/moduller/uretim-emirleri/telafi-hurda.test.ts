import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBaslat, emirBitir, emirSayim, isEmriKaynagiYaz, kararliSayimiSonuclandir, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hataliKarariVer, hataliKaydet } from './hatali-parca.ts';
import { fasonDonusuKaydet, fasonGidis, partileriBirlestir, partilereDagit, partiyiBol } from './is-emri-servis.ts';
import { TELAFI_PARTIDE } from './kurallar.ts';
import { bitisiGeriAl } from './servis.ts';
import { telafiDurumu } from './telafi.ts';

// 4923: telafi hesabı gerçek komutlarla. Hurda nereden girilirse girilsin (terminal, kalite kararı, ilk parça reddi, fason dönüşü) bir kez
// sayılır; dağıtım ve birleşmede aynı parça iki kaynağa düşmez. Veriler uydurmadır.
describe('4923 telafi hurda hesabı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yonetici: Kullanici;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let firma = 0;
  let makine = 0;
  let nedenId = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  async function istasyon(tip: string): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`THM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`THI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id, tip]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`THMK${sayac}`, 'Tezgah', ist]))!.id;
  }
  const adim = (sira: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine },
    ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = async (adet: number, isEmirleri: IsEmriGirdisi[]): Promise<{ id: number; adimlar: number[] }> => {
    const r = await tx((db) => uretimEmriAc(db, yonetici, { malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri, projeId }));
    return { id: r.uretimEmriId, adimlar: r.isEmriIdleri };
  };
  const say = (id: number, tur: 'saglam' | 'hurda', adet: number) => tx((db) => emirSayim(db, yonetici, id, { tur, adet, ...(tur === 'hurda' ? { hurdaNedeniId: nedenId } : {}) }));
  // Terminaldeki adım: ilk parça onaylanır, kalan sağlam ve hurda sayılır, adım biter.
  async function adimiBitir(id: number, saglam: number, hurda = 0): Promise<void> {
    await tx((db) => emirBaslat(db, yonetici, id));
    await say(id, 'saglam', 1);
    await tx((db) => kararliSayimiSonuclandir(db, yonetici.id, id, 'onay'));
    if (saglam > 1) await say(id, 'saglam', saglam - 1);
    if (hurda > 0) await say(id, 'hurda', hurda);
    await tx((db) => emirBitir(db, yonetici, id));
  }
  async function hatali(id: number, adet: number, karar: 'hurda' | 'red' | 'rework' | 'kabul' | null): Promise<{ kayitId: number; hedef: number }> {
    const h = await tx((db) => hataliKaydet(db, yonetici.id, id, { hurdaNedeniKodu: 'TH-TK', adet, aciklama: null }));
    if (karar !== null) await tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar, not: 'Deneme gerekçesi', ncrKimlik: null }));
    return { kayitId: h.kayitId, hedef: h.hedefEmir.id };
  }
  const hesap = async (id: number) => {
    const d = await tx((db) => telafiDurumu(db, id));
    return { kaynak: d.kaynak.id, hurda: d.hurda, red: d.red, fazla: d.fazla, onceki: d.onceki, onerilen: d.onerilen, engel: d.engel };
  };
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const durumu = async (id: number) => o().sahip.tek<{ durum: string; saglam: number | null }>('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [id]);
  // Telafi emri satırı: açılış ucu telafi-acilis.test.ts'te sınanır, burada yalnız kaynağı ve adedi gerekir.
  const telafiYaz = async (kaynak: number, adet: number): Promise<void> => {
    sayac += 1;
    await o().sahip.sorgu(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, emir_turu, telafi_kaynak_emir_id) VALUES ($1, 'P', 'Deneme', $2, $3, $4, 'telafi', $5)`,
      [`ORN-TH-${sayac}`, adet, yonetici.id, urunNo, kaynak]);
  };

  before(async () => {
    ortam = await testVeritabaniKur('uretim_telafi_hurda');
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, id)))!;
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.TH', 'Deneme proje', $1) RETURNING id", [id]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TH-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    firma = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fasoncu', 'tedarikci', $1, true) RETURNING id", [id]))!.id;
    nedenId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('TH-TK', 'Deneme takım kırılması', 900) RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ornth-1', 'mamul', 'ORN-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'ornth-1', com: { ad: 'Deneme mamul' } }), id]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, id]))!.id;
    await istasyon('kalite');
  });
  beforeEach(async () => { makine = await istasyon('talasli'); });
  after(async () => { await ortam?.kaldir(); });

  test('sayımla girilen hurda sayılır, düzeltmesi düşer; 10 adetlik emir 9 sağlam ve 1 hurdayla bitince önerilen 1', async () => {
    const e = await ac(10, [adim(1), adim(2)]);
    await adimiBitir(e.id, 9, 1);
    assert.deepEqual(await hesap(e.id), { kaynak: e.id, hurda: 1, red: 0, fazla: 0, onceki: 0, onerilen: 1, engel: null }, 'süren emirde');
    await tx((db) => emirBaslat(db, yonetici, e.id));
    await say(e.id, 'hurda', 2);
    await say(e.id, 'hurda', -2);
    assert.equal((await hesap(e.id)).onerilen, 1, 'düzeltilen hurda sayılmaz');
    await say(e.id, 'saglam', 1);
    await tx((db) => kararliSayimiSonuclandir(db, yonetici.id, e.id, 'onay'));
    await say(e.id, 'saglam', 8);
    await tx((db) => emirBitir(db, yonetici, e.id));
    assert.deepEqual(await durumu(e.id), { durum: 'bitti', saglam: 9 });
    assert.deepEqual(await hesap(e.id), { kaynak: e.id, hurda: 1, red: 0, fazla: 0, onceki: 0, onerilen: 1, engel: null }, 'biten emirde');
  });

  test('hurdanın yerine fazla üretilen biten emirde düşülür; hurdasız eksik biten emirde önerilen 0', async () => {
    const dolu = await ac(10, [adim(1)]);
    await adimiBitir(dolu.id, 10, 1);
    assert.deepEqual(await durumu(dolu.id), { durum: 'bitti', saglam: 10 });
    assert.deepEqual(await hesap(dolu.id), { kaynak: dolu.id, hurda: 1, red: 0, fazla: 1, onceki: 0, onerilen: 0, engel: null });
    const eksik = await ac(10, [adim(1)]);
    await adimiBitir(eksik.id, 9);
    assert.deepEqual(await hesap(eksik.id), { kaynak: eksik.id, hurda: 0, red: 0, fazla: 0, onceki: 0, onerilen: 0, engel: null });
  });

  test('kalite kararının hurdası ve reddi bir kez sayılır, terminal hurdasıyla toplanır; bekleyen, kabul ve yeniden işleme sayılmaz', async () => {
    const e = await ac(20, [adim(1), adim(2), adim(3)]);
    await adimiBitir(e.id, 20);
    await tx((db) => emirBaslat(db, yonetici, e.id));
    await say(e.id, 'saglam', 1);
    await tx((db) => kararliSayimiSonuclandir(db, yonetici.id, e.id, 'onay'));
    await hatali(e.id, 2, null);
    assert.deepEqual([(await hesap(e.id)).hurda, (await hesap(e.id)).onerilen], [0, 0], 'karar bekleyen');
    const kol = await hatali(e.id, 1, 'hurda');
    assert.notEqual(kol.hedef, e.id, 'kalite kolu açıldı');
    assert.equal((await hesap(e.id)).hurda, 1, 'kalite hurdası sayımda ve karar kaydında, bir kez');
    await hatali(e.id, 2, 'red');
    await hatali(e.id, 1, 'kabul');
    await hatali(e.id, 1, 'rework');
    await say(e.id, 'hurda', 3);
    assert.deepEqual(await hesap(e.id), { kaynak: e.id, hurda: 4, red: 2, fazla: 0, onceki: 0, onerilen: 6, engel: null });
    assert.deepEqual(await hesap(kol.hedef), await hesap(e.id), 'kolun kaynağı kök');
  });

  test('ilk parça reddi sayılır', async () => {
    const e = await ac(10, [adim(1)]);
    await tx((db) => emirBaslat(db, yonetici, e.id));
    await say(e.id, 'saglam', 1);
    await tx((db) => kararliSayimiSonuclandir(db, yonetici.id, e.id, 'ret'));
    assert.deepEqual([(await hesap(e.id)).red, (await hesap(e.id)).onerilen], [1, 1]);
  });

  test('fason dönüşünün hurdası dönüş defterinden sayılır', async () => {
    const fason: IsEmriGirdisi = { ...adim(2), ad: 'Fason', kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3 };
    const e = await ac(10, [adim(1), fason, adim(3)]);
    await adimiBitir(e.id, 10);
    await tx((db) => fasonGidis(db, yonetici, e.id, e.adimlar[1]!, 10));
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, e.id, e.adimlar[1]!, 8, 2));
    assert.deepEqual([(await hesap(e.id)).hurda, (await hesap(e.id)).onerilen], [2, 2], 'dönüş hurdası sayım satırı yazmaz, defterinden sayılır');
    const uretim = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda'", [e.id]);
    assert.equal(uretim!.n, 0);
    // Fasoncudan fasoncuya geçerken ayrılan hurda kendi defterindedir; dönüş hurdasına eklenir.
    await o().sahip.sorgu(
      'INSERT INTO uretim_emirleri_fason_aktarimi (is_emri_id, hedef_firma_id, saglam_adet, hurda_adet, kisi_id) VALUES ($1, $2, 7, 1, $3)', [e.adimlar[1], firma, yonetici.id]);
    assert.equal((await hesap(e.id)).hurda, 3);
  });

  test('dağıtılmış ana emir yalnız kendi hurdasının kaynağıdır, partinin hurdası partidedir; ana emrin eksiği yoksa neden yazılıdır', async () => {
    const e = await ac(10, [adim(1), adim(2)]);
    await adimiBitir(e.id, 9, 1);
    const d = await tx(async (db) => partilereDagit(db, yonetici, e.id, { surum: await surum(e.id), partiler: [{ adet: 4 }, { adet: 5 }] }));
    const [p1, p2] = d.altEmirIdleri as [number, number];
    await adimiBitir(p1, 2, 2);
    assert.deepEqual([(await hesap(e.id)).hurda, (await hesap(e.id)).onerilen, (await hesap(e.id)).engel], [1, 1, null], 'OP 10 hurdası ana emirdedir');
    assert.deepEqual([(await hesap(p1)).kaynak, (await hesap(p1)).onerilen], [p1, 2]);
    assert.equal((await hesap(p2)).onerilen, 0);
    await telafiYaz(e.id, 1);
    assert.deepEqual([(await hesap(e.id)).onerilen, (await hesap(e.id)).engel], [0, TELAFI_PARTIDE]);
    assert.equal((await hesap(p1)).onerilen, 2, 'ana emrin telafisi partininkini kapatmaz');
  });

  test('partileri bitip kapanan ana emirde partilerin sağlamı ana emrin hurdasını karşılamış sayılmaz', async () => {
    const e = await ac(10, [adim(1), adim(2)]);
    await adimiBitir(e.id, 9, 1);
    const d = await tx(async (db) => partilereDagit(db, yonetici, e.id, { surum: await surum(e.id), partiler: [{ adet: 4 }, { adet: 5 }] }));
    for (const [p, adet] of [[d.altEmirIdleri[0]!, 4], [d.altEmirIdleri[1]!, 5]] as const) await adimiBitir(p, adet);
    // Ana kaydın sağlamı partilerinin toplamıdır; kendi adedi değildir.
    await o().sahip.sorgu('UPDATE uretim_emri SET saglam_adet = 9 WHERE id = $1', [e.id]);
    assert.equal((await durumu(e.id))!.durum, 'bitti');
    assert.deepEqual([(await hesap(e.id)).hurda, (await hesap(e.id)).fazla, (await hesap(e.id)).onerilen], [1, 0, 1]);
  });

  test('telafisi açılmış parti ana emre ya da kardeşine birleşince hurdası ve telafisi birlikte geçer; ikinci kez önerilmez', async () => {
    for (const hedefAna of [true, false]) {
      const e = await ac(10, [adim(1), adim(2), adim(3)]);
      const d = await tx(async (db) => partilereDagit(db, yonetici, e.id, { surum: await surum(e.id), partiler: [{ adet: 4 }, { adet: 6 }] }));
      const [p1, p2] = d.altEmirIdleri as [number, number];
      if (!hedefAna) { await adimiBitir(p1, 3, 1); await adimiBitir(p2, 6); await telafiYaz(p1, 1); }
      else await telafiYaz(p1, 1);
      const hedef = hedefAna ? e.id : p2;
      await tx(async (db) => partileriBirlestir(db, yonetici, hedef, { kaynakEmirId: p1, surum: await surum(hedef), kaynakSurum: await surum(p1) }));
      const h = await hesap(p1);
      assert.deepEqual([h.kaynak, h.hurda, h.onceki, h.onerilen], [hedef, hedefAna ? 0 : 1, 1, 0], hedefAna ? 'ana emre' : 'kardeşe');
      assert.deepEqual(await hesap(hedef), h);
      if (hedefAna) {
        await adimiBitir(e.id, 5, 1);
        assert.deepEqual([(await hesap(e.id)).hurda, (await hesap(e.id)).onerilen], [1, 0], 'partinin telafisi ana emirde çıkan hurdayı da karşılar');
      }
    }
  });

  // Kolun ilk adımı kaynaksız açılır: tezgah atanır ve başlatılır.
  async function koluBaslat(kol: number): Promise<void> {
    const ilk = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira LIMIT 1", [kol]))!.id;
    const kolMakinesi = await istasyon('talasli');
    await tx((db) => isEmriKaynagiYaz(db, yonetici, ilk, { tur: 'makine', id: kolMakinesi }));
    await tx((db) => emirBaslat(db, yonetici, kol));
  }

  test('kolun hurdası köke sayılır; birleşmeden iptal edilen kolun adedinden vazgeçilmiştir, hurdası sayılmaz', async () => {
    const e = await ac(10, [adim(1), adim(2), adim(3)]);
    await adimiBitir(e.id, 10);
    const { altEmirId: kol } = await tx(async (db) => partiyiBol(db, yonetici, e.id, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum: await surum(e.id) }));
    await koluBaslat(kol);
    await say(kol, 'hurda', 1);
    assert.deepEqual([(await hesap(kol)).kaynak, (await hesap(e.id)).hurda, (await hesap(e.id)).onerilen], [e.id, 1, 1]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = '2026-12-01T08:00:00Z' WHERE id = $1", [kol]);
    assert.deepEqual([(await hesap(e.id)).hurda, (await hesap(e.id)).onerilen], [0, 0]);
  });

  test('katılan kolun durumu iptaldir ama hurdası sayılır, adedi hedefe ikinci kez girmez', async () => {
    const e = await ac(10, [adim(1), adim(2), adim(3)]);
    await adimiBitir(e.id, 10);
    const { altEmirId: kol } = await tx(async (db) => partiyiBol(db, yonetici, e.id, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum: await surum(e.id) }));
    await koluBaslat(kol);
    await say(kol, 'saglam', 1);
    await tx((db) => kararliSayimiSonuclandir(db, yonetici.id, kol, 'onay'));
    await say(kol, 'saglam', 2);
    await say(kol, 'hurda', 1);
    await tx((db) => emirBitir(db, yonetici, kol));
    assert.equal((await durumu(kol))!.durum, 'iptal', 'kol ana emre katıldı');
    assert.deepEqual([(await hesap(e.id)).hurda, (await hesap(e.id)).onerilen], [1, 1]);
    await adimiBitir(e.id, 6);
    await adimiBitir(e.id, 9);
    assert.deepEqual(await durumu(e.id), { durum: 'bitti', saglam: 9 });
    assert.deepEqual([(await hesap(e.id)).fazla, (await hesap(e.id)).onerilen], [0, 1]);
    // Adet 10, sağlam 10 olsaydı hurda karşılanmış olurdu; kolun 4 adedi ikinci kez girseydi hedef 14 görünür, fazla bulunmazdı.
    await o().sahip.sorgu('UPDATE uretim_emri SET saglam_adet = 10 WHERE id = $1', [e.id]);
    assert.deepEqual([(await hesap(e.id)).fazla, (await hesap(e.id)).onerilen], [1, 0]);
  });

  test('ana emir bitse de ayrı biten kolu açıkken fazla üretim bilinmez, hurdanın hepsi önerilir', async () => {
    const e = await ac(10, [adim(1), adim(2), adim(3)]);
    await adimiBitir(e.id, 10, 3);
    const { altEmirId: kol } = await tx(async (db) => partiyiBol(db, yonetici, e.id, { adimSira: 2, adet: 1, birlesmeOpNo: 30, surum: await surum(e.id) }));
    // Birleşmesiz kol (eski kayıt ya da birleşme planı kaldırılmış): ana emir onu beklemeden biter.
    await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = NULL WHERE id = $1', [kol]);
    await adimiBitir(e.id, 9);
    await adimiBitir(e.id, 9);
    assert.deepEqual([(await durumu(e.id))!.durum, (await durumu(kol))!.durum], ['bitti', 'planli']);
    assert.deepEqual([(await hesap(e.id)).hurda, (await hesap(e.id)).fazla, (await hesap(e.id)).onerilen], [3, 0, 3]);
  });

  test('yeniden işleme kolunda hurda olan parça sayılır; iki operasyonun hurdası toplanır', async () => {
    const e = await ac(10, [adim(1), adim(2)]);
    await adimiBitir(e.id, 9, 1);
    await tx((db) => emirBaslat(db, yonetici, e.id));
    await say(e.id, 'saglam', 1);
    await tx((db) => kararliSayimiSonuclandir(db, yonetici.id, e.id, 'onay'));
    const { hedef: kol } = await hatali(e.id, 1, 'rework');
    assert.equal((await hesap(e.id)).onerilen, 1);
    await koluBaslat(kol);
    await say(kol, 'hurda', 1);
    assert.deepEqual([(await hesap(e.id)).hurda, (await hesap(e.id)).onerilen], [2, 2]);
  });

  test('biten emrin bitişi geri alınınca fazla üretim düşülmez olur, öneri geri gelir', async () => {
    const e = await ac(10, [adim(1)]);
    await adimiBitir(e.id, 9, 2);
    assert.deepEqual([(await hesap(e.id)).fazla, (await hesap(e.id)).onerilen], [1, 1]);
    await tx((db) => bitisiGeriAl(db, yonetici.id, e.id, e.adimlar[0]!));
    assert.deepEqual([(await hesap(e.id)).fazla, (await hesap(e.id)).onerilen], [0, 2]);
  });

  test('karar beklerken eksik biten emirde öneri yoktur; karar sonradan hurda olunca gelir', async () => {
    const e = await ac(10, [adim(1), adim(2)]);
    await adimiBitir(e.id, 10);
    await tx((db) => emirBaslat(db, yonetici, e.id));
    await say(e.id, 'saglam', 1);
    await tx((db) => kararliSayimiSonuclandir(db, yonetici.id, e.id, 'onay'));
    await say(e.id, 'saglam', 8);
    const { kayitId } = await hatali(e.id, 1, null);
    await tx((db) => emirBitir(db, yonetici, e.id));
    assert.equal((await hesap(e.id)).onerilen, 0);
    await tx((db) => hataliKarariVer(db, yonetici, kayitId, { karar: 'hurda', not: 'Deneme gerekçesi', ncrKimlik: null }));
    assert.deepEqual([(await hesap(e.id)).hurda, (await hesap(e.id)).fazla, (await hesap(e.id)).onerilen], [1, 0, 1]);
  });

  test('telafi iptal edilince karşıladığı adet yeniden önerilir', async () => {
    const e = await ac(10, [adim(1), adim(2)]);
    await adimiBitir(e.id, 8, 2);
    await telafiYaz(e.id, 2);
    assert.equal((await hesap(e.id)).onerilen, 0);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = '2026-12-01T08:00:00Z' WHERE telafi_kaynak_emir_id = $1", [e.id]);
    assert.equal((await hesap(e.id)).onerilen, 2);
  });
});
