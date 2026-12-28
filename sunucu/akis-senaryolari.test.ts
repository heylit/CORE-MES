import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from './cekirdek/test-vt.ts';
import type { TestVeritabani } from './cekirdek/test-vt.ts';
import { uygulamaKur } from './cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '../paylasilan/istek-kimligi.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from './moduller/kisiler/disari.ts';
import { emirBaslat, emirBitir, emirSayim, uretimEmriAc } from './moduller/uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from './moduller/uretim-emirleri/disari.ts';
import { uygulamaSecenekleri } from './uygulama-secenekleri.ts';
import { testAcilisKontrolModeli } from './moduller/uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from './test-ortak.ts';
import { FIRMALAR_ONAYLI_BASLAR } from './moduller/satin-alma/test-ortak.ts';

// 4298: bu dosya geçiş öncesi (eski kontrol modelli) emrin davranışını sınar; yeni emir 'rota' açılır.
testAcilisKontrolModeli('eski');

// Uçtan uca iş akışları (4230): A üretim (A1 karttan bitişe, A2 eksik sayım ve ret izi, A3 yetkisiz başlatma), C tedarik (C1 talepten
// stoğa, C2 fason gidiş/dönüş ve farkı, C3 sarf ve üretimden giriş). Gerçek kablolama (ret kancası dahil), göçün verdiği rollerle;
// her rol ayrı kişidir, veriler ORN- örnektir. Saat sabitlenmez ve okunmaz: doğrulananlar durum, adet ve stok miktarıdır.
// Her senaryo kendi emrini açar; ortak olan yalnız before'daki ana veridir (firma, kart, istasyon, rota, başlangıç stoğu).
// CI seçimi (araclar/ci-plan.ts): bu modüllerden birine dokunan çekme isteğinde koşar; ana dalda ve günlük koşuda her zaman.
// akis-modulleri: arkon, istasyonlar, kalite-merkezi, malzemeler, musteri-tedarikci, rota, satin-alma, sevkiyat, stok, uretim-emirleri
const PAROLA = 'dogru-parola-1';
const HM_BASLANGIC = 100;

interface Cevap<T> { durum: number; govde: T }
interface Hata { kod?: string; mesaj?: string }
interface Liste<T> { satirlar: T[] }
interface Kart { kimlik: string; no: number }
interface IsEmri { id: number; sira: number; opNo: number; durum: string; saglamAdet: number | null }
interface AdimliEmir { emir: { emirNo: string; durum: string; surum: number; isEmirleri: IsEmri[] } }
interface Parti { id: number; tedarikciPartiNo: string | null; eldeki: string; uretimEmriId: number | null }
interface Bakiye { konumId: number; miktar: string; kaliteDurumu?: string }
interface MalzemeAyrintisi { satir: { toplam: string }; bakiyeler: Bakiye[] }
interface Yansima { sonuc: string; neden: string | null; kayit: { cid: string } }
interface EkleCevabi { eklenen: number; reddedilen: { cid: string; ileti: string }[] }

describe('akış senaryoları (4230): üretim ve tedarik uçtan uca, gerçek PostgreSQL', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez = new Map<string, string>();
  const kisiId = new Map<string, number>();
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };
  const sahip = (): TestVeritabani['sahip'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.sahip; };

  async function istek<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerez.get(kim) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const oku = <T = Hata>(kim: string, yol: string) => istek<T>(kim, 'GET', yol);
  const yaz = <T = Hata>(kim: string, yol: string, govde: unknown) => istek<T>(kim, 'POST', yol, govde);
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const yasak = (c: Cevap<unknown>): void => {
    assert.equal(c.durum, 403, JSON.stringify(c.govde));
    assert.equal((c.govde as Hata).kod, 'YETKI_YOK');
  };
  const malzeme = async (id: number): Promise<MalzemeAyrintisi> => tamam(await oku<MalzemeAyrintisi>('depo', `/stok/malzemeler/${id}`));
  const toplam = async (id: number): Promise<number> => Number((await malzeme(id)).satir.toplam);
  const kullanici = async (ad: string) => {
    const k = await vt().tx((db) => kullaniciYukle(db, kisiId.get(ad) ?? 0));
    if (!k) throw new Error(`kullanıcı yok: ${ad}`);
    return k;
  };

  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yr = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yr) throw new Error(`rol yok: ${rolKodu}`);
    const id = await vt().tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, k, rol.id);
      await rolAl(db, yoneticiId, k, yr.id);
      return k;
    });
    kisiId.set(kullaniciAdi, id);
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, `giriş ${kullaniciAdi}`);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  const S = { bugun: '', ileri: '', tedarikci: 0, hm: 0, mm: 0, rev: 0, ist: [] as { id: number; kod: string }[], mak: [] as number[], hmKonum: 0, hmParti: 0, hurdaKodu: '' };

  before(async () => {
    ortam = await testVeritabaniKur('akissenaryo');
    await ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR);
    // 4271/4273: alışmanın yedi satırı varsayılan Uyarır; bu dosya engellerin durdurduğunu sınar.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme ayar sahibi') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-' || a, '"durdur"'::jsonb, id
        FROM k, unnest(ARRAY['kapsam-disi', 'yetkinlik', 'makine-yetkinligi', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti']) a`);
    app = await uygulamaKur(uygulamaSecenekleri(ortam.vt, ortam.ayar));
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    for (const [ad, rol] of [['planlama', 'planlama_proje'], ['mudur', 'mudur'], ['kalite', 'kalite'], ['depo', 'depo'], ['satinalma', 'satin_alma'],
      ['sevkiyat', 'sevkiyat'], ['operator', 'operator'], ['operator2', 'operator']] as const) await rolluKisi(ad, rol);
    const g = await vt().tek<{ bugun: string; ileri: string }>('SELECT current_date::text AS bugun, (current_date + 30)::text AS ileri');
    if (!g) throw new Error('tarih okunamadı');
    S.bugun = g.bugun;
    S.ileri = g.ileri;

    S.tedarikci = tamam(await yaz<{ firma: { id: number } }>('satinalma', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Tedarikci Ltd', tur: 'tedarikci' })).firma.id;

    const kartAc = async (kimlik: string, tur: 'hammadde' | 'mamul', kod: string, ad: string, ops?: unknown[]): Promise<number> => {
      const govde = (durum: string, surum: number | null) => ({
        kayit: {
          id: kimlik, tur, fam: 'metal', com: { kod, ad, birim: 'adet' }, ...(ops ? { ops } : {}), onay: { durum },
          ...(tur === 'hammadde' ? { grade: 'S235', form: 'cubuk', dims: { d: 50, l: 6000 } } : { g: { ad } }),
        },
        ozet: { stok_kodu: kod, tur, onay_durumu: durum, benzersiz_anahtar: `${tur}|orn|${kimlik}`, mukerrer_gerekcesi: null }, surum,
      });
      const yol = `/malzeme-katalogu-kartlari/${kimlik}/kaydet`;
      const a = tamam(await yaz<{ surum: number }>('planlama', yol, govde('taslak', null)));
      const b = tamam(await yaz<{ surum: number }>('planlama', yol, govde('onayda', a.surum)));
      tamam(await yaz('kalite', yol, govde('aktif', b.surum)));
      const satir = tamam(await oku<Liste<Kart>>('planlama', '/malzeme-katalogu-kartlari?sayfaBoyu=500')).satirlar.find((x) => x.kimlik === kimlik);
      assert.ok(satir, `${kimlik} listede yok`);
      return satir.no;
    };
    S.hm = await kartAc('orn-hm', 'hammadde', 'HM-ORN-00001', 'ORN celik cubuk');
    S.mm = await kartAc('orn-mm', 'mamul', 'MM-ORN-00001', 'ORN flans', [{ no: 10, kod: 'TRN', ad: 'Torna (CNC)' }, { no: 20, kod: 'FRZ', ad: 'Freze (CNC)' }]);

    const im = tamam(await yaz<{ id: number }>('mudur', '/is-merkezleri', { kod: 'ORN-IM', ad: 'ORN merkez', aciklama: null }));
    for (const [i, kod] of ['ORN-TRN', 'ORN-FRZ'].entries()) {
      const ist = tamam(await yaz<{ id: number; kod: string }>('mudur', '/istasyonlar', { kod, ad: `ORN istasyon ${i + 1}`, isMerkeziId: im.id, tip: 'talasli', uretimAlani: true }));
      S.ist.push({ id: ist.id, kod: ist.kod });
      S.mak.push(tamam(await yaz<{ id: number }>('mudur', '/makineler', { kod: `${kod}-M1`, ad: `ORN tezgah ${i + 1}`, istasyonId: ist.id })).id);
    }
    // Göç bazı hurda nedenlerini pasife alır; terminal yalnız aktif nedeni kabul eder.
    S.hurdaKodu = (await vt().tek<{ kod: string }>('SELECT kod FROM hurda_nedeni WHERE aktif ORDER BY sira, id LIMIT 1'))?.kod ?? '';
    assert.ok(S.hurdaKodu, 'aktif hurda nedeni');
    // Yalnız "operator" iki istasyonda yetkindir; "operator2" aynı roldedir ama yetkinliği yoktur (A3).
    tamam(await yaz('mudur', `/kisi-yetkinlikleri/${kisiId.get('operator')}/belirle`, { istasyonIdleri: S.ist.map((x) => x.id) }));

    const sec = tamam(await oku<{ operasyonTipleri: { id: number; kod: string }[] }>('planlama', '/rota/secenekler'));
    const tip = (kod: string): number | undefined => sec.operasyonTipleri.find((t) => t.kod === kod)?.id;
    S.rev = tamam(await yaz<{ id: number }>('planlama', `/rota/urunler/${S.mm}/taslak-ac`, { kaynak: { tur: 'kart' } })).id;
    const r = tamam(await oku<{ revizyon: { surum: number } }>('planlama', `/rota/revizyonlar/${S.rev}`));
    const adim = (opNo: number, kod: string, ad: string, makine: number, giren: boolean) => ({
      opNo, operasyonTipiId: tip(kod), ad, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 3,
      bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true, ilkParca: 'her_kurulum',
      adaylar: [], bilesenler: giren ? [{ malzemeId: S.hm, miktar: 1, fireYuzde: 0 }] : [], yanUrunler: [],
    });
    const k = tamam(await yaz<{ surum: number }>('planlama', `/rota/revizyonlar/${S.rev}/kaydet`, {
      surum: r.revizyon.surum, aciklama: 'ORN rota', adimlar: [adim(10, 'TRN', 'Tornalama', S.mak[0] ?? 0, true), adim(20, 'FRZ', 'Frezeleme', S.mak[1] ?? 0, false)],
    }));
    const gonder = tamam(await yaz<{ surum: number }>('planlama', `/rota/revizyonlar/${S.rev}/onaya-gonder`, { surum: k.surum }));
    assert.equal(tamam(await yaz<{ durum: string }>('mudur', `/rota/revizyonlar/${S.rev}/onayla`, { surum: gonder.surum, yururlugeAl: true })).durum, 'yururlukte');

    // Üretim senaryolarının hammaddesi başlangıç stoğundan gelir (C1 satın almayı ayrıca ölçer).
    const konumKodu = 'ORN-ZEMIN';
    await sahip().sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, $1, 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL'", [konumKodu]);
    tamam(await yaz('depo', '/stok/baslangic-stogu', {
      dosyaOzeti: createHash('sha256').update(randomUUID()).digest('hex'), dosyaAdi: 'ORN-sayim.xlsx',
      satirlar: [{ sira: 2, malzemeKodu: 'HM-ORN-00001', konumKodu, miktar: String(HM_BASLANGIC) }], duzeltmeler: [],
    }));
    const hm = await malzeme(S.hm);
    assert.equal(Number(hm.satir.toplam), HM_BASLANGIC);
    S.hmKonum = hm.bakiyeler.find((b) => Number(b.miktar) > 0)?.konumId ?? 0;
    S.hmParti = tamam(await oku<Liste<Parti>>('depo', `/stok/partiler?malzemeId=${S.hm}`)).satirlar[0]?.id ?? 0;
    assert.ok(S.hmKonum > 0 && S.hmParti > 0, 'başlangıç stoğu konumu ve partisi');
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => {
    await app?.close();
    await ortam?.kaldir();
  });

  // Rotadan stok emri açar (projesiz tür), depo hammaddeyi emre elle sarf eder (sayım ikinci kez düşmez), refakat kartını açar ve
  // paketler yayınlanır.
  async function emirHazirla(adet: number): Promise<{ emir: number; ie: number[]; kart: number }> {
    const e = tamam(await yaz<{ uretimEmriId: number; isEmriIdleri: number[] }>('planlama', `/rota/revizyonlar/${S.rev}/emre-kopyala`,
      { adet, teslim: S.ileri, emirTuru: 'stok', projeId: null, stoktanRezerve: false }));
    const em = tamam(await oku<AdimliEmir>('planlama', `/adimli-emirler/${e.uretimEmriId}`)).emir;
    assert.equal(em.durum, 'planli');
    const ie = [...em.isEmirleri].sort((x, y) => x.sira - y.sira).map((x) => x.id);
    assert.equal(ie.length, 2);
    tamam(await yaz('depo', '/stok/cikis', { malzemeId: S.hm, konumId: S.hmKonum, partiId: S.hmParti, miktar: String(adet), cikisNedeni: 'uretime_sarf', uretimEmriId: e.uretimEmriId, aciklama: null }));
    const kart = tamam(await yaz<{ refakat: { id: number } }>('depo', '/stok/refakat-partileri/ac', { uretimEmriId: e.uretimEmriId, partiId: S.hmParti })).refakat.id;
    const hz = tamam(await oku<{ belgeler: { kimlik: string; govde: Record<string, unknown> }[] }>('planlama', '/arkon/belgeler/pkgs'));
    for (const b of hz.belgeler.filter((x) => ie.some((id) => x.kimlik === `tmi-ie-${id}`))) {
      tamam(await yaz('planlama', `/arkon/belgeler/pkgs/${b.kimlik}/yaz`, { taban: null, govde: { ...b.govde, status: 'published', steps: [{ id: 's1' }] }, kaynak: 'y1' }));
    }
    return { emir: e.uretimEmriId, ie, kart };
  }
  // Hammadde kartı giriş kalite kontrolü ister; karantina alanı Depo haritasından gelir, burada doğrudan açılır (akis-sagligi gibi).
  const karantinaKonumu = async (): Promise<void> => {
    await sahip().sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-ORN', 'karantina' FROM stok_depo d WHERE d.kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = 'KRN-ORN')");
  };
  const terminal = (kim: string, tur: 'events' | 'counts', satir: Record<string, unknown>) =>
    yaz<EkleCevabi>(kim, `/arkon/kayitlar/${tur}/ekle`, { satirlar: [satir], kaynak: 'y1' });
  const sorunlular = async (): Promise<Yansima[]> => tamam(await oku<Liste<Yansima>>('mudur', '/arkon/tmi-yansimalari?sayfaBoyu=100&gizlenenler=true')).satirlar;
  const mamulPartileri = async (emir: number): Promise<number[]> =>
    tamam(await oku<Liste<Parti>>('depo', `/stok/partiler?malzemeId=${S.mm}`)).satirlar.filter((p) => p.uretimEmriId === emir).map((p) => Number(p.eldeki));

  // Terminalde bir adım: başlat, sağlam (ve varsa hurda) say, ilk parçayı kalite onaylar, bitir. Her kayıt kabul edilmelidir.
  async function adimYurut(on: string, emir: number, ie: number, makine: string | undefined, kart: number, saglam: number, hurda = 0, olcu?: { opNo: number; balonlar: readonly number[] }): Promise<void> {
    const pkgId = `tmi-ie-${ie}`;
    const satirlar: ['events' | 'counts', Record<string, unknown>][] = [
      ['events', { cid: `${on}-bas`, pkgId, state: 'running', machine: makine, refakatPartisiId: kart }],
      ['counts', { cid: `${on}-say`, pkgId, kind: 'good', delta: saglam, machine: makine }],
    ];
    if (hurda > 0) satirlar.push(['counts', { cid: `${on}-hurda`, pkgId, kind: 'scrap', delta: hurda, reason: S.hurdaKodu, machine: makine }]);
    for (const [tur, s] of satirlar) assert.deepEqual(tamam(await terminal('operator', tur, s)).reddedilen, [], String(s['cid']));
    if (olcu === undefined) tamam(await yaz('kalite', `/kalite-merkezi/ilk-parca/${emir}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: ie }));
    else {
      // Ana yol (4901): ölçüler numuneye girilir, onay gerekçe istemez; son ölçü girilmeden aynı onay geçmez.
      const { numune } = tamam(await yaz<{ numune: { id: number } }>('kalite', '/kalite-merkezi/studyo/numuneler/iste', { uretimEmriId: emir, opNo: olcu.opNo, balonlar: olcu.balonlar, neden: 'İlk parça' }));
      for (const balonId of olcu.balonlar) {
        assert.equal((await yaz('kalite', `/kalite-merkezi/ilk-parca/${emir}/karar`, { karar: 'onay', isEmriId: ie })).durum, 400);
        tamam(await yaz('kalite', '/kalite-merkezi/studyo/olcumler/yaz', { uretimEmriId: emir, numuneId: numune.id, olcumler: [{ balonId, deger: '10.01' }] }));
      }
      tamam(await yaz('kalite', `/kalite-merkezi/ilk-parca/${emir}/karar`, { karar: 'onay', isEmriId: ie }));
    }
    assert.deepEqual(tamam(await terminal('operator', 'events', { cid: `${on}-bit`, pkgId, state: 'done', machine: makine })).reddedilen, [], `${on}-bit`);
    const yansima = (await sorunlular()).filter((y) => y.kayit.cid.startsWith(`${on}-`));
    assert.deepEqual(yansima.map((y) => [y.kayit.cid, y.neden]), [], 'terminal kaydı yazılamadı');
  }

  // Mamulün iki balonlu resmi ve iki opta kapılı ilk parça planı; değerler uydurmadır.
  async function ilkParcaPlani(): Promise<number[]> {
    const yonetici = kisiId.get('mudur');
    const ozet = createHash('sha256').update(randomUUID()).digest('hex');
    await sahip().sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, yonetici]);
    const belge = await sahip().tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [yonetici]);
    const resim = await sahip().tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'ORN resim', $4, $4) RETURNING id",
      [S.mm, belge?.id, ozet, yonetici]);
    for (const op of [10, 20]) {
      await sahip().sorgu(
        `INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id)
         VALUES ($1, $2, '[{"kimlik":"i","ne":"ilk","kapi":true,"kim":["kalite"],"balonlar":"hepsi"}]'::jsonb, $3)`, [S.mm, op, yonetici]);
    }
    return (await sahip().sorgu<{ id: number }>(
      "INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) SELECT $1, n, 'Ø10', '9.95', '10.05', $2 FROM generate_series(1, 2) n RETURNING id",
      [resim?.id, yonetici])).map((b) => b.id);
  }

  test('A1 malzeme kartı > rota > üretim emri > iş emri > terminalde başlat/say, ilk parça ölçülür, bitir: emir biter, kayıt emre yazılır, miktar tutar', async () => {
    const ADET = 10;
    const hmOnce = await toplam(S.hm);
    const mmOnce = await toplam(S.mm);
    const balonlar = await ilkParcaPlani();
    const { emir, ie, kart } = await emirHazirla(ADET);
    for (const [i, id] of ie.entries()) await adimYurut(`a1-${i}`, emir, id, S.ist[i]?.kod, kart, ADET, 0, { opNo: (i + 1) * 10, balonlar });
    assert.deepEqual(await sahip().sorgu('SELECT olcu_durumu AS durum, gerekce FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = $1', [emir]), ie.map(() => ({ durum: 'tam', gerekce: null })));

    const em = tamam(await oku<AdimliEmir>('mudur', `/adimli-emirler/${emir}`)).emir;
    assert.equal(em.durum, 'bitti');
    assert.deepEqual([...em.isEmirleri].sort((x, y) => x.sira - y.sira).map((x) => [x.opNo, x.durum, x.saglamAdet]), [[10, 'tamam', ADET], [20, 'tamam', ADET]]);
    assert.deepEqual(await mamulPartileri(emir), [ADET], 'mamul partisi emre bağlı ve adedi tutar');
    assert.deepEqual([await toplam(S.hm), await toplam(S.mm)], [hmOnce - ADET, mmOnce + ADET], 'hammadde bir kez düşer, mamul adedi kadar artar');
  });

  // 4298 Test 19: yeni kontrol modelinde açılan fasonsuz emir eski modeldekiyle aynı yürür (stok ve emir kaydı aynı).
  test('A1-R aynı akış yeni kontrol modelinde (rota) açılan fasonsuz emirde: emir biter, miktar aynı tutar', async () => {
    const ADET = 10;
    const hmOnce = await toplam(S.hm);
    const mmOnce = await toplam(S.mm);
    testAcilisKontrolModeli('rota');
    const { emir, ie, kart } = await emirHazirla(ADET).finally(() => testAcilisKontrolModeli('eski'));
    assert.equal((await sahip().tek<{ m: string }>('SELECT kontrol_modeli AS m FROM uretim_emri WHERE id = $1', [emir]))?.m, 'rota');
    for (const [i, id] of ie.entries()) await adimYurut(`a1r-${i}`, emir, id, S.ist[i]?.kod, kart, ADET);
    const em = tamam(await oku<AdimliEmir>('mudur', `/adimli-emirler/${emir}`)).emir;
    assert.equal(em.durum, 'bitti');
    assert.deepEqual([...em.isEmirleri].sort((x, y) => x.sira - y.sira).map((x) => [x.opNo, x.durum, x.saglamAdet]), [[10, 'tamam', ADET], [20, 'tamam', ADET]]);
    assert.deepEqual(await mamulPartileri(emir), [ADET], 'mamul partisi emre bağlı ve adedi tutar');
    assert.deepEqual([await toplam(S.hm), await toplam(S.mm)], [hmOnce - ADET, mmOnce + ADET], 'hammadde bir kez düşer, mamul adedi kadar artar');
  });

  test('A2 eksik sayım ve ret izi: 10 adetlik emrin son adımı 8 sağlam + 2 hurdayla biter; reddedilen komut emre ret kaydı bırakır, stoğa iz bırakmaz', async () => {
    const ADET = 10;
    const SAGLAM = 8;
    const [hmOnce, mmOnce] = [await toplam(S.hm), await toplam(S.mm)];
    const { emir, ie, kart } = await emirHazirla(ADET);
    await adimYurut('a2-0', emir, ie[0] ?? 0, S.ist[0]?.kod, kart, ADET);

    // Açık emri kapatma iş kuralıyla reddedilir (4218): komut geri alınır, ret satırı emre bağlı yazılır, stok değişmez.
    const mmAra = await toplam(S.mm);
    const surum = tamam(await oku<AdimliEmir>('mudur', `/adimli-emirler/${emir}`)).emir.surum;
    const ret = await yaz('mudur', `/adimli-emirler/${emir}/kapat`, { surum });
    assert.ok([409, 422].includes(ret.durum), JSON.stringify(ret.govde));
    const izler = await vt().sorgu<{ kod: string; kisi_id: number; yol: string }>('SELECT kod, kisi_id, yol FROM uretim_emirleri_ret_kaydi WHERE emir_id = $1', [emir]);
    assert.deepEqual(izler.map((x) => [x.kod, x.kisi_id, x.yol]), [[ret.govde.kod, kisiId.get('mudur'), '/adimli-emirler/:id/kapat']]);
    assert.equal(await toplam(S.mm), mmAra, 'ret stoğa yazmaz');

    // 4231 (2522 a): elle sarf edilen emirde hurda da sağlam gibi elle verilenden mahsup edilir; 8 sağlam + 2 hurda = sarf edilen 10.
    const pkg2 = `tmi-ie-${ie[1]}`;
    for (const [tur, satir] of [['events', { cid: 'a2-1-bas', pkgId: pkg2, state: 'running', machine: S.ist[1]?.kod, refakatPartisiId: kart }],
      ['counts', { cid: 'a2-1-say', pkgId: pkg2, kind: 'good', delta: SAGLAM, machine: S.ist[1]?.kod }]] as const) {
      assert.deepEqual(tamam(await terminal('operator', tur, satir)).reddedilen, [], satir.cid);
    }
    const hurdaReddi = tamam(await terminal('operator', 'counts', { cid: 'a2-1-hurda', pkgId: pkg2, kind: 'scrap', delta: ADET - SAGLAM, reason: S.hurdaKodu, machine: S.ist[1]?.kod })).reddedilen;
    assert.deepEqual(hurdaReddi.map((x) => x.ileti), [], 'hurda kabul edilir');
    tamam(await yaz('kalite', `/kalite-merkezi/ilk-parca/${emir}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: ie[1] }));
    assert.deepEqual(tamam(await terminal('operator', 'events', { cid: 'a2-1-bit', pkgId: pkg2, state: 'done', machine: S.ist[1]?.kod })).reddedilen, [], 'a2-1-bit');
    const em = tamam(await oku<AdimliEmir>('mudur', `/adimli-emirler/${emir}`)).emir;
    assert.equal(em.durum, 'bitti');
    assert.deepEqual([...em.isEmirleri].sort((x, y) => x.sira - y.sira).map((x) => [x.opNo, x.durum, x.saglamAdet]), [[10, 'tamam', ADET], [20, 'tamam', SAGLAM]]);
    const hurda = await vt().tek<{ n: string }>("SELECT COALESCE(sum(adet), 0)::text AS n FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda'", [emir]);
    assert.equal(Number(hurda?.n), ADET - SAGLAM, 'hurda emre yazılır');
    assert.deepEqual(await mamulPartileri(emir), [SAGLAM], 'stoğa yalnız sağlam girer');
    assert.deepEqual([await toplam(S.hm), await toplam(S.mm)], [hmOnce - ADET, mmOnce + SAGLAM], 'hammadde sarf kadar düşer, mamul sağlam kadar artar');
  });

  test('A3 yetkisiz kullanıcı başlatamaz: yetkinliği olmayan operatörün başlatması sunucuda reddedilir, terminal yetkisi olmayan rol (satın alma) 403 alır; emir başlamaz', async () => {
    const { emir, ie, kart } = await emirHazirla(5);
    const pkgId = `tmi-ie-${ie[0]}`;
    tamam(await terminal('operator2', 'events', { cid: 'a3-yetkinliksiz', pkgId, state: 'running', machine: S.ist[0]?.kod, refakatPartisiId: kart }));
    const y = (await sorunlular()).find((x) => x.kayit.cid === 'a3-yetkinliksiz');
    assert.equal(y?.sonuc, 'reddedildi');
    assert.match(y?.neden ?? '', /yetkinlik kaydınız yok/);
    yasak(await terminal('satinalma', 'events', { cid: 'a3-satinalma', pkgId, state: 'running', machine: S.ist[0]?.kod, refakatPartisiId: kart }));
    yasak(await yaz('satinalma', `/adimli-emirler/${emir}/is-emirleri/${ie[0]}/ayar`, {}));
    const em = tamam(await oku<AdimliEmir>('mudur', `/adimli-emirler/${emir}`)).emir;
    assert.equal(em.durum, 'planli');
    assert.deepEqual(em.isEmirleri.map((x) => x.durum), ['bekliyor', 'bekliyor']);
    const kayit = await vt().tek<{ n: string }>('SELECT count(*)::text AS n FROM uretim_kaydi WHERE emir_id = $1', [emir]);
    assert.equal(Number(kayit?.n), 0, 'reddedilen başlatma üretim kaydı açmaz');
  });

  test('C1 talep > onay > sipariş > mal kabul > stok artar: dört göz onay, giriş kalite kabulünden sonra stok tedarikçi partisiyle artar', async () => {
    const MIKTAR = 40;
    const acilis = tamam(await oku<{ ayarlar: { agirliklar: unknown; surum: number } }>('satinalma', '/satin-alma-acilis'));
    tamam(await yaz('satinalma', '/satin-alma-ayarlari/kaydet', {
      sirket: '', agirliklar: acilis.ayarlar.agirliklar, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10',
      kurlar: [{ paraBirimi: 'TRY', aylikFaizYuzdesi: '0' }], kategoriler: [], birimler: [], onayLimitleri: [], surum: acilis.ayarlar.surum,
    }));
    tamam(await yaz('satinalma', '/satin-alma-tedarikcileri/kaydet', { firmaId: S.tedarikci, durum: 'onayli', puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
    const kat = tamam(await yaz<{ id: string }>('satinalma', '/satin-alma-katalogu/kaydet', { id: randomUUID(), malzemeNo: S.hm, ozellik: '', notlar: '', takmaAdlari: [], surum: null }));

    type Talep = Record<string, unknown> & { id: string; durum: string; onaylar: unknown[]; karar: Record<string, unknown> | null };
    const kalemId = randomUUID();
    const t = tamam(await yaz<Talep>('planlama', '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'ORN hammadde talebi', kategori: 'Üretim', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: S.ileri, notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [{ id: kalemId, katalogId: kat.id, ad: 'ORN celik cubuk', ozellik: '', miktar: String(MIKTAR), birim: 'adet', kategori: '' }],
      teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
      uretimEmriId: null,
    }));
    const govde = (x: Talep): Record<string, unknown> => { const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = x; return g; };
    const teklif = {
      id: randomUUID(), firmaId: S.tedarikci, tedarikciAdi: 'ORN Tedarikci Ltd', teklifTarihi: S.bugun, gecerlilik: null, paraBirimi: 'TRY', kur: null,
      iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null,
      teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId, birimFiyat: '40' }],
    };
    const kaydet = (kim: string, x: Record<string, unknown>) => yaz<Talep>(kim, `/satin-alma-talepleri/${t.id}/kaydet`, x);
    const deg = tamam(await kaydet('satinalma', { ...govde(t), durum: 'degerlendirme', teklifler: [teklif] }));
    const karar = { mod: 'tek', teklifId: teklif.id, bolunme: [], gerekce: '', kararVerenKisiId: kisiId.get('satinalma'), kararTarihi: S.bugun, ogrenilenler: '', sabitKurlar: [], siparisler: [] };
    const ond = tamam(await kaydet('satinalma', { ...govde(deg), durum: 'onayda', teklifler: [teklif], karar }));
    assert.equal(ond.durum, 'onayda');
    const onayKaydi = { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' };
    yasak(await kaydet('satinalma', { ...govde(ond), onaylar: [onayKaydi] }));
    const on = tamam(await kaydet('mudur', { ...govde(ond), onaylar: [{ ...onayKaydi, id: randomUUID() }] }));
    const sv = tamam(await kaydet('satinalma', { ...govde(on), durum: 'siparis_verildi',
      karar: { ...on.karar, siparisler: [{ teklifId: teklif.id, siparisNo: 'ORN-SA-1', siparisTarihi: S.bugun, beklenenTeslim: S.ileri }] } }));
    assert.equal(sv.durum, 'siparis_verildi');
    const saSatir = tamam(await oku<{ siparisler: { satirIdleri: number[] }[] }>('satinalma', `/satin-alma-talepleri/${t.id}/siparis-takibi`)).siparisler[0]?.satirIdleri[0];
    assert.ok(saSatir);

    const once = await toplam(S.hm);
    await karantinaKonumu();
    const mk = tamam(await yaz<{ belge: { no: string } }>('depo', '/stok/mal-kabul', {
      tur: 'satin_alma', irsaliyeNo: 'IRS-ORN-1',
      satirlar: [{ malzemeId: S.hm, miktar: String(MIKTAR), siparisSatirId: saSatir, parti: { tedarikciPartiNo: 'TP-ORN-1', dokumNo: 'DK-ORN-1', sertifikaNo: null } }],
    }));
    type Giris = { malKabulSatirId: number; malKabulNo: string; durum: string };
    const gkk = tamam(await oku<{ kayitlar: Giris[] }>('kalite', '/kalite-merkezi/giris/bekleyenler')).kayitlar.find((x) => x.malKabulNo === mk.belge.no);
    assert.equal(gkk?.durum, 'gkk_bekliyor');
    tamam(await yaz('kalite', `/kalite-merkezi/giris/${gkk.malKabulSatirId}/gkk`, { kabul: String(MIKTAR), hatali: '0' }));
    assert.equal(await toplam(S.hm), once + MIKTAR, 'stok kabul edilen miktar kadar artar');
    const parti = tamam(await oku<Liste<Parti>>('depo', `/stok/partiler?malzemeId=${S.hm}`)).satirlar.filter((p) => p.tedarikciPartiNo === 'TP-ORN-1');
    assert.deepEqual(parti.map((p) => Number(p.eldeki)), [MIKTAR]);
    const talep = tamam(await oku<{ talepler: { id: string; durum: string }[] }>('satinalma', '/satin-alma-acilis')).talepler.find((x) => x.id === t.id);
    assert.equal(talep?.durum, 'teslim_alindi');
  });

  test('C2 fason gidiş/dönüş: gidiş istasyondan çıkar, firmaya geçer; eksik dönüş karantinaya girer, fark fason listesinde görünür', async () => {
    const GIDEN = 6;
    const DONEN = 5;
    const operator = await kullanici('operator');
    const firma = tamam(await yaz<{ firma: { id: number } }>('satinalma', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Fason Kaplama', tur: 'tedarikci', fason: true })).firma;
    tamam(await yaz('sevkiyat', '/sevkiyat/noktalar/ekle', { ad: 'ORN fason noktasi', tur: 'fason', enlem: 40.1, boylam: 29.1, adres: null, durakSuresiDakika: 0, firmaId: firma.id }));
    const sec = tamam(await oku<{ operasyonTipleri: { id: number; kod: string }[] }>('planlama', '/rota/secenekler'));
    const tip = sec.operasyonTipleri.find((t) => t.kod === 'TRN')?.id ?? 0;
    const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak']): IsEmriGirdisi => ({
      bilesenler: [], sira, opNo: sira * 10, ad: `ORN adim ${sira}`, operasyonTipiId: tip, kaynak,
      ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1',
      terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const planlama = await kullanici('planlama');
    const { uretimEmriId: emir, isEmriIdleri } = await vt().tx((db) => uretimEmriAc(db, planlama, {
      malzemeNo: S.mm, adet: GIDEN, teslim: null, kaynakRotaRevizyonId: S.rev, emirTuru: 'stok', projeId: null,
      isEmirleri: [adim(1, { tur: 'makine', id: S.mak[0] ?? 0 }), adim(2, { tur: 'fason', id: firma.id }), adim(3, { tur: 'makine', id: S.mak[1] ?? 0 })],
    }));
    const [ie1, ieFason] = isEmriIdleri as [number, number, number];
    await vt().tx((db) => emirBaslat(db, operator, emir, undefined, undefined, ie1));
    await vt().tx((db) => emirSayim(db, operator, emir, { tur: 'saglam', adet: GIDEN }, { isEmriId: ie1 }));
    tamam(await yaz('kalite', `/kalite-merkezi/ilk-parca/${emir}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: ie1 }));
    await vt().tx((db) => emirBitir(db, operator, emir, undefined, undefined, ie1));
    const istKonum = (await vt().tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'istasyon' AND istasyon_id = $1", [S.ist[0]?.id]))?.id;
    assert.ok(istKonum, 'istasyon konumu');
    tamam(await yaz('depo', '/stok/uretim-girisi', { uretimEmriId: emir, malzemeId: S.mm, miktar: String(GIDEN), konumId: istKonum }));
    const bakiye = async (kosul: string, deger: string | number): Promise<number> => Number((await vt().tek<{ m: string }>(
      `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
        WHERE ${kosul} = $1 AND p.uretim_emri_id = $2`, [deger, emir]))!.m);
    assert.equal(await bakiye('k.id', istKonum), GIDEN);

    // Gidiş: stok istasyondan çıkar, firmanın Yolda konumuna, sevkiyat teslim edince firmaya geçer; toplam değişmez (parça hâlâ bizim).
    const mmOnce = await toplam(S.mm);
    yasak(await yaz('operator', `/adimli-emirler/${emir}/is-emirleri/${ieFason}/fason-gidis`, { adet: GIDEN }));
    tamam(await yaz('depo', `/adimli-emirler/${emir}/is-emirleri/${ieFason}/fason-gidis`, { adet: GIDEN }));
    assert.deepEqual([await bakiye('k.id', istKonum), await bakiye('k.kod', `YLD-${firma.id}`)], [0, GIDEN]);
    const isId = (await vt().tek<{ id: number }>("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1", [emir]))?.id;
    assert.ok(isId, 'gönderim teslimat işi açar');
    tamam(await yaz('sevkiyat', `/sevkiyat/isler/${isId}/durum`, { durum: 'tamamlandi', tarih: S.bugun, not: null }));
    assert.deepEqual([await bakiye('k.kod', `YLD-${firma.id}`), await bakiye('k.kod', `FSN-${firma.id}`)], [0, GIDEN]);

    // Dönüş: hizmet siparişi satırıyla eksik mal kabul; dönen karantinaya girer, eksik firmada kalır.
    await sahip().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HZ-ORN-', 1) ON CONFLICT (onek) DO NOTHING");
    const hizmet = (await sahip().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ('orn-fason-h', 'hizmet', 'HZ-ORN-', 1, 'aktif', $1, $2, $2, 'alinan') RETURNING no`,
      [JSON.stringify({ id: 'orn-fason-h', com: { ad: 'ORN kaplama' } }), yoneticiId]))!.no;
    const [t, kl, tk, kat] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sahip().sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, 7, 'ORN fason talebi', $2, $2, 'siparis_verildi')", [t, yoneticiId]);
    await sahip().sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [kat, hizmet]);
    await sahip().sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'ORN kaplama', $3)", [t, kl, kat]);
    await sahip().sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, para_birimi, teklif_tarihi) VALUES ($1, $2, $3, 'TRY', current_date)", [t, tk, S.tedarikci]);
    await sahip().sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sahip().sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const sipSatir = (await sahip().tek<{ id: number }>(
      "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, $4, 'adet') RETURNING id", [t, tk, kl, GIDEN]))!.id;
    await karantinaKonumu();
    tamam(await yaz('depo', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: S.mm, miktar: String(DONEN), siparisSatirId: sipSatir, fasonIsi: { isEmriId: ieFason } }] }));
    assert.deepEqual([await bakiye('k.kod', `FSN-${firma.id}`), await bakiye('k.kod', 'KRN-ORN')], [GIDEN - DONEN, DONEN], 'dönen karantinada, eksik firmada');
    assert.equal(await toplam(S.mm), mmOnce, 'gidiş ve dönüş stok toplamını değiştirmez');

    const fason = tamam(await oku<{ isler: { isEmriId: number; gonderilen: number; donen: number; hurda: number }[] }>('depo', `/stok/fason-isleri?isEmriId=${ieFason}`))
      .isler.find((x) => x.isEmriId === ieFason);
    assert.deepEqual([fason?.gonderilen, fason?.donen, fason?.hurda], [GIDEN, DONEN, 0], 'fark fason listesinde: gönderilen 6, dönen 5');
  });

  test('C3 üretime sarf stoğu düşer, son adımın sayımı üretimden giriş olarak artırır; ikisi de emre bağlı hareket yazar', async () => {
    const SARF = 7;
    const GIRIS = 4;
    const planlama = await kullanici('planlama');
    const sec = tamam(await oku<{ operasyonTipleri: { id: number; kod: string }[] }>('planlama', '/rota/secenekler'));
    const tip = sec.operasyonTipleri.find((t) => t.kod === 'TRN')?.id ?? 0;
    const operator = await kullanici('operator');
    const { uretimEmriId: emir, isEmriIdleri: [ie] } = await vt().tx((db) => uretimEmriAc(db, planlama, {
      malzemeNo: S.mm, adet: GIRIS, teslim: null, kaynakRotaRevizyonId: S.rev, emirTuru: 'stok', projeId: null,
      isEmirleri: [{ bilesenler: [], sira: 1, opNo: 10, ad: 'ORN tek adim', operasyonTipiId: tip, kaynak: { tur: 'makine', id: S.mak[0] ?? 0 },
        ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [] }],
    }));
    const [hmOnce, mmOnce] = [await toplam(S.hm), await toplam(S.mm)];
    tamam(await yaz('depo', '/stok/cikis', { malzemeId: S.hm, konumId: S.hmKonum, partiId: S.hmParti, miktar: String(SARF), cikisNedeni: 'uretime_sarf', uretimEmriId: emir, aciklama: null }));
    assert.equal(await toplam(S.hm), hmOnce - SARF);
    // Son adımın sağlam sayımı mamulü emre bağlı partiyle stoğa girer (üretimden giriş).
    await vt().tx((db) => emirBaslat(db, operator, emir, undefined, undefined, ie));
    await vt().tx((db) => emirSayim(db, operator, emir, { tur: 'saglam', adet: GIRIS }, { isEmriId: ie }));
    tamam(await yaz('kalite', `/kalite-merkezi/ilk-parca/${emir}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: ie }));
    await vt().tx((db) => emirBitir(db, operator, emir, undefined, undefined, ie));
    assert.equal(await toplam(S.mm), mmOnce + GIRIS);
    const h = tamam(await oku<Liste<{ tur: string; malzemeId: number; miktar: string; girisKaynagi: string | null }>>('depo', `/stok/hareketler?uretimEmriId=${emir}`)).satirlar;
    assert.deepEqual(h.filter((x) => x.tur !== 'transfer').map((x) => [x.tur, x.malzemeId, Number(x.miktar), x.girisKaynagi]).sort(),
      [['cikis', S.hm, SARF, null], ['giris', S.mm, GIRIS, 'uretim']].sort());
  });

});
