import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, mock, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from './cekirdek/test-vt.ts';
import type { TestVeritabani } from './cekirdek/test-vt.ts';
import { uygulamaKur } from './cekirdek/uygulama.ts';
import { isiBirKezCalistir, modulIsleriniKesfet } from './cekirdek/zamanlayici.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '../paylasilan/istek-kimligi.ts';
import { denetimYaz } from './moduller/denetim/disari.ts';
import { tekrarDeposu } from './moduller/istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from './moduller/kisiler/disari.ts';
import { kimlikCozucu } from './moduller/oturum/disari.ts';
import { PLANLAMA_ANAHTARI } from './moduller/plan/disari.ts';
import { uretimSayimiYansit } from './moduller/stok/disari.ts';
import { emirBaslat, emirBitir, emirSayim, uretimEmriAc } from './moduller/uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from './moduller/uretim-emirleri/disari.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { testAcilisKontrolModeli } from './moduller/uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from './test-ortak.ts';
import { FIRMALAR_ONAYLI_BASLAR } from './moduller/satin-alma/test-ortak.ts';

// 4298: bu dosya geçiş öncesi (eski kontrol modelli) emrin davranışını sınar; yeni emir 'rota' açılır.
testAcilisKontrolModeli('eski');

// Modüller arası akış sağlığı (2026-10-19 bağımsız denetimi, bölüm 2): firma -> kart -> rota -> sipariş -> proje -> emir -> satın alma ve
// stok -> plan -> Arkon -> kalite -> sevkiyat -> finans -> iz, göçün verdiği gerçek rollerle. Her rol ayrı kişidir; veriler uydurmadır.
// Bilinen kusurlar atlanmaz: bugünkü değerle sabitlenir; düzelince test kırılır ve satır doğru değerle olağan assert'e çevrilir.
const PAROLA = 'dogru-parola-1';
const MAMUL_ADET = 10;
const HAMMADDE_KABUL = 50;

interface Cevap<T> { durum: number; govde: T }
interface Hata { kod?: string; mesaj?: string }
interface Liste<T> { satirlar: T[] }
interface Kart { kimlik: string; no: number; kayit: { onay: { durum: string } } }
interface IsEmri { id: number; sira: number; opNo: number; durum: string; ad: string; saglamAdet: number | null; kaynak: { tur: string } | null }
interface AdimliEmir { emir: { emirNo: string; durum: string; projeId: number | null; siparisSatiriId: number | null; isEmirleri: IsEmri[] } }
interface Parti { id: number; lotNo: string; tedarikciPartiNo: string | null; eldeki: string; uretimEmriId: number | null }
interface Hareket {
  tur: string; malzemeId: number; miktar: string; partiEtiketi: string | null; girisKaynagi: string | null; kaynakKonumKod: string | null; hedefKonumKod: string | null;
  kaynakKaliteDurumu?: string | null; hedefKaliteDurumu?: string | null;
}
interface Bakiye { konumId: number; konumKod: string; miktar: string; kaliteDurumu?: string }
interface MalzemeAyrintisi { satir: { toplam: string }; bakiyeler: Bakiye[] }
interface ProjeMaliyet {
  fiyatGorunur: boolean; gelir: number | string | null; gerceklesen: number | string | null; katkiPayi: number | string | null;
  kalemler: { kalem: string; plan: number | null; gerceklesen: number | null }[];
}
interface PlanCevabi {
  surum: number; taslak: { surum: number } | null; gostergeler: { maliyetTl: number | null };
  ekMesai: { satirlar: { makineId: number; gun: string; vardiyaId: number; saat: number }[]; toplamSaat: number } | null;
  emirler: { uretimEmriId: number }[]; yerlesimler: { uretimEmriId: number }[];
  yerlesmemis: { uretimEmriId: number; emirNo: string; opNo: number; kaynak: { tur: string; id: number } | null }[];
}
interface Yansima { sonuc: string; neden: string | null; kayit: { cid: string } }

describe('akış sağlığı: modüller arası uçtan uca senaryo, gerçek rollerle (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez = new Map<string, string>();
  const kisiId = new Map<string, number>();
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };

  async function istek<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerez.get(kim) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const oku = <T = Hata>(kim: string, yol: string) => istek<T>(kim, 'GET', yol);
  const yaz = <T = Hata>(kim: string, yol: string, govde: unknown) => istek<T>(kim, 'POST', yol, govde);
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const yasak = (c: Cevap<unknown>, mesaj?: RegExp): void => {
    assert.equal(c.durum, 403, JSON.stringify(c.govde));
    assert.equal((c.govde as Hata).kod, 'YETKI_YOK');
    if (mesaj) assert.match((c.govde as Hata).mesaj ?? '', mesaj);
  };
  const malzeme = async (id: number): Promise<MalzemeAyrintisi> => tamam(await oku<MalzemeAyrintisi>('depo', `/stok/malzemeler/${id}`));
  const toplam = async (id: number): Promise<number> => Number((await malzeme(id)).satir.toplam);

  // Göçün açtığı rol; yönetici rolü alınır, kişi yalnız o rolün işlemlerini taşır.
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yr = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yr) throw new Error(`rol yok: ${rolKodu}`);
    const id = await vt().tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, k, rol.id);
      await rolAl(db, yoneticiId, k, yr.id);
      return k;
    });
    kisiId.set(kullaniciAdi, id);
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, `giriş ${kullaniciAdi}`);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  // Adımlar arasında taşınan kimlikler.
  const S = {
    bugun: '', ileri: '', musteri: 0, tedarikci: 0, hm: 0, mm: 0, rev: 0, sip: 0, sipSatir: 0, proje: 0, emir: 0, emirNo: '',
    ie: [] as number[], ist: [] as { id: number; kod: string }[], mak: [] as number[], talep: '', saSatir: 0, hmParti: 0, mmParti: 0, mmKonum: 0, sevkIs: 0, satisFatura: 0,
  };

  before(async () => {
    ortam = await testVeritabaniKur('akissagligi');
    await ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR);
    // 4271/4273: alışmanın yedi satırı varsayılan Uyarır; bu dosya engellerin durdurduğunu sınar.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme ayar sahibi') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-' || a, '"durdur"'::jsonb, id
        FROM k, unnest(ARRAY['kapsam-disi', 'yetkinlik', 'makine-yetkinligi', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti']) a`);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    for (const [ad, rol] of [['planlama', 'planlama_proje'], ['mudur', 'mudur'], ['kalite', 'kalite'], ['depo', 'depo'], ['satinalma', 'satin_alma'],
      ['muhasebe', 'muhasebe_finans'], ['sevkiyat', 'sevkiyat'], ['operator', 'operator']] as const) await rolluKisi(ad, rol);
    const g = await vt().tek<{ bugun: string; ileri: string }>("SELECT current_date::text AS bugun, (current_date + 30)::text AS ileri");
    if (!g) throw new Error('tarih okunamadı');
    S.bugun = g.bugun;
    S.ileri = g.ileri;
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => {
    await app?.close();
    await ortam?.kaldir();
  });

  test('1 firma: planlama, muhasebe ve satın alma açar; müdür, depo, sevkiyat ve operatör açamaz', async () => {
    for (const kim of ['planlama', 'muhasebe', 'satinalma']) {
      const c = tamam(await yaz<{ firma: { id: number } }>(kim, '/musteri-tedarikci/firmalar/ekle', { ad: `Deneme Firma ${kim}`, tur: 'musteri' }));
      assert.ok(c.firma.id > 0);
    }
    for (const kim of ['mudur', 'depo', 'sevkiyat', 'operator']) yasak(await yaz(kim, '/musteri-tedarikci/firmalar/ekle', { ad: `Deneme Firma ${kim}`, tur: 'musteri' }));
    const m = tamam(await yaz<{ firma: { id: number; tur: string } }>('planlama', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Musteri AS', tur: 'musteri' }));
    assert.equal(m.firma.tur, 'musteri');
    S.musteri = m.firma.id;
    const t = tamam(await yaz<{ firma: { id: number; tur: string } }>('satinalma', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Tedarikci Ltd', tur: 'tedarikci' }));
    assert.equal(t.firma.tur, 'tedarikci');
    S.tedarikci = t.firma.id;
  });

  test('2 malzeme kartı: planlama yazar ve onaya gönderir, kendi onayı 403, kalite onaylar', async () => {
    const kartAc = async (kimlik: string, tur: 'hammadde' | 'mamul', kod: string, ad: string, ops?: unknown[]): Promise<number> => {
      const govde = (durum: string, surum: number | null) => ({
        // Malzeme sihirbazının zorunlu alanları (malzemeler B11): hammaddede aile, kalite ve ölçü; mamulde ad.
        kayit: {
          id: kimlik, tur, fam: 'metal', com: { kod, ad, birim: 'adet' }, ...(ops ? { ops } : {}), onay: { durum },
          ...(tur === 'hammadde' ? { grade: 'S235', form: 'cubuk', dims: { d: 50, l: 6000 } } : { g: { ad } }),
        },
        ozet: { stok_kodu: kod, tur, onay_durumu: durum, benzersiz_anahtar: `${tur}|deneme|${kimlik}`, mukerrer_gerekcesi: null }, surum,
      });
      const yol = `/malzeme-katalogu-kartlari/${kimlik}/kaydet`;
      const a = tamam(await yaz<{ stok_kodu: string; surum: number }>('planlama', yol, govde('taslak', null)));
      assert.equal(a.stok_kodu, kod);
      const b = tamam(await yaz<{ surum: number }>('planlama', yol, govde('onayda', a.surum)));
      assert.ok(b.surum > a.surum);
      yasak(await yaz('planlama', yol, govde('aktif', b.surum)), /onay yetkisi/);
      const c = tamam(await yaz<{ surum: number }>('kalite', yol, govde('aktif', b.surum)));
      assert.ok(c.surum > b.surum);
      const satir = tamam(await oku<Liste<Kart>>('planlama', '/malzeme-katalogu-kartlari?sayfaBoyu=500')).satirlar.find((x) => x.kimlik === kimlik);
      assert.ok(satir, `${kimlik} listede yok`);
      assert.equal(satir.kayit.onay.durum, 'aktif');
      return satir.no;
    };
    S.hm = await kartAc('deneme-hm', 'hammadde', 'HM-E2E-00001', 'Deneme celik cubuk');
    S.mm = await kartAc('deneme-mm', 'mamul', 'MM-E2E-00001', 'Deneme flans', [{ no: 10, kod: 'TRN', ad: 'Torna (CNC)' }, { no: 20, kod: 'FRZ', ad: 'Freze (CNC)' }]);
    assert.notEqual(S.hm, S.mm);
  });

  test('3 istasyon ve rota: istasyonu müdür açar; karttan iki adımlı rota, planlamanın onayı 403, müdür onaylayıp yürürlüğe alır', async () => {
    yasak(await yaz('planlama', '/is-merkezleri', { kod: 'E2E-IMX', ad: 'Deneme merkez x', aciklama: null }));
    const im = tamam(await yaz<{ id: number }>('mudur', '/is-merkezleri', { kod: 'E2E-IM', ad: 'Deneme merkez', aciklama: null }));
    for (const [i, kod] of ['E2E-TRN', 'E2E-FRZ'].entries()) {
      const ist = tamam(await yaz<{ id: number; kod: string }>('mudur', '/istasyonlar', { kod, ad: `Deneme istasyon ${i + 1}`, isMerkeziId: im.id, tip: 'talasli', uretimAlani: true }));
      assert.equal(ist.kod, kod);
      S.ist.push({ id: ist.id, kod: ist.kod });
      const mk = tamam(await yaz<{ id: number }>('mudur', '/makineler', { kod: `${kod}-M1`, ad: `Deneme tezgah ${i + 1}`, istasyonId: ist.id }));
      S.mak.push(mk.id);
    }
    // ADR 0018: plan sunucu motoruyla dizilir. Motor vardiyası tanımsız tezgâha yer vermez ve planlama sayfasının çalışma kaydı olmadan
    // çözmez: müdür merkezin haftasını kurar, planlamacı sayfayı bir kez kaydeder.
    const v = tamam(await yaz<{ vardiyalar: { id: number; ad: string }[] }>('mudur', '/vardiyalar', { ad: 'E2E gunduz', baslangic: '08:00', bitis: '18:00', molalar: [], aktif: true }))
      .vardiyalar.find((x) => x.ad === 'E2E gunduz')!;
    for (let gun = 1; gun <= 7; gun++) tamam(await yaz('mudur', '/vardiya-matrisi/degistir', { isMerkeziId: im.id, gun, vardiyaId: v.id, acik: true }));
    tamam(await yaz('planlama', '/plan/planlama-kayitlari/yaz', {
      anahtar: PLANLAMA_ANAHTARI, bicim: 'json', beklenenSurum: null,
      deger: {
        surum: 2, rrSavedAt: null, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [], olaylar: [], plan: null,
        w: { famK: 0.3, mat: 'uyari', dondurma: 0 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
        D: { meta: { ad: 'Deneme', baslangic: S.bugun }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [],
          personel: [], siparisler: [], ayarlar: {} },
      },
    }));

    const sec = tamam(await oku<{ operasyonTipleri: { id: number; kod: string }[] }>('planlama', '/rota/secenekler'));
    const tip = (kod: string): number | undefined => sec.operasyonTipleri.find((t) => t.kod === kod)?.id;
    const ac = tamam(await yaz<{ id: number; durum: string }>('planlama', `/rota/urunler/${S.mm}/taslak-ac`, { kaynak: { tur: 'kart' } }));
    assert.equal(ac.durum, 'taslak');
    S.rev = ac.id;
    const a = tamam(await oku<{ revizyon: { surum: number }; adimlar: { opNo: number; operasyonTipi: { kod: string } | null }[] }>('planlama', `/rota/revizyonlar/${S.rev}`));
    assert.deepEqual(a.adimlar.map((x) => [x.opNo, x.operasyonTipi?.kod]), [[10, 'TRN'], [20, 'FRZ']]);
    const adim = (opNo: number, kod: string, ad: string, makine: number, giren: boolean) => ({
      opNo, operasyonTipiId: tip(kod), ad, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 3,
      bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true, ilkParca: 'her_kurulum',
      adaylar: [], bilesenler: giren ? [{ malzemeId: S.hm, miktar: 1, fireYuzde: 0 }] : [], yanUrunler: [],
    });
    const k = tamam(await yaz<{ durum: string; surum: number }>('planlama', `/rota/revizyonlar/${S.rev}/kaydet`, {
      surum: a.revizyon.surum, aciklama: 'Deneme rota',
      adimlar: [adim(10, 'TRN', 'Tornalama', S.mak[0] ?? 0, true), adim(20, 'FRZ', 'Frezeleme', S.mak[1] ?? 0, false)],
    }));
    // 2098 H1: rota talimatı aşamalı adımlarla yazılır; emir açılırken iş emrinin kontrol listesine aşamasıyla geçer (test 6, 6b).
    const t = tamam(await yaz<{ surumler: { adimlar: { asama: string }[] }[] }>('planlama', `/rota/urunler/${S.mm}/talimat-adimli-yaz`, {
      opNo: 10, okunanSurum: null, adimlar: [
        { baslik: 'Malzemeyi tezgaha getir', metin: null, kontrol: { tur: 'onay' }, zorunlu: true, medya: [], asama: 'on_hazirlik' },
        { baslik: 'Sifir noktasini al', metin: null, kontrol: { tur: 'olcum', ad: 'Sapma', alt: 0, ust: 0.02, birim: 'mm' }, zorunlu: true, medya: [], asama: 'hazirlik' },
        { baslik: 'Capagi al', metin: null, kontrol: { tur: 'yok' }, zorunlu: false, medya: [], asama: 'uretim' },
      ],
    }));
    assert.deepEqual(t.surumler[0]?.adimlar.map((x) => x.asama), ['on_hazirlik', 'hazirlik', 'uretim']);
    const g = tamam(await yaz<{ durum: string; surum: number }>('planlama', `/rota/revizyonlar/${S.rev}/onaya-gonder`, { surum: k.surum }));
    assert.equal(g.durum, 'onay_bekliyor');
    yasak(await yaz('planlama', `/rota/revizyonlar/${S.rev}/onayla`, { surum: g.surum, yururlugeAl: true }));
    const o = tamam(await yaz<{ durum: string }>('mudur', `/rota/revizyonlar/${S.rev}/onayla`, { surum: g.surum, yururlugeAl: true }));
    assert.equal(o.durum, 'yururlukte');
  });

  test('4 sipariş: planlama fiyat giremez (403), fiyatsız onay 409, planlama onaylayamaz, müdür fiyatı girip onaylar; fiyat planlamadan gizli', async () => {
    const govde = (fiyat: string | null) => ({
      firmaId: S.musteri, musteriSiparisNo: 'MS-DENEME-1', siparisTarihi: S.bugun, termin: S.ileri, kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: S.mm, miktar: String(MAMUL_ADET), birimFiyat: fiyat, termin: null, aciklama: null }],
    });
    yasak(await yaz('planlama', '/siparisler/ekle', govde('250')), /Fiyatı yalnız/);
    const s = tamam(await yaz<{ id: number; durum: string; surum: number }>('planlama', '/siparisler/ekle', govde(null)));
    assert.equal(s.durum, 'taslak');
    S.sip = s.id;
    const o1 = await yaz('mudur', `/siparisler/${S.sip}/onayla`, { surum: s.surum });
    assert.equal(o1.durum, 409, JSON.stringify(o1.govde));
    assert.equal(o1.govde.kod, 'CAKISMA');
    yasak(await yaz('planlama', `/siparisler/${S.sip}/onayla`, { surum: s.surum }));
    const cur = tamam(await oku<{ surum: number }>('mudur', `/siparisler/${S.sip}`));
    const gu = tamam(await yaz<{ surum: number; araToplam: string; genelToplam: string }>('mudur', `/siparisler/${S.sip}/guncelle`, { ...govde('250'), surum: cur.surum }));
    assert.deepEqual([Number(gu.araToplam), Number(gu.genelToplam)], [2500, 3000]);
    const o2 = tamam(await yaz<{ durum: string }>('mudur', `/siparisler/${S.sip}/onayla`, { surum: gu.surum }));
    assert.equal(o2.durum, 'onayli');
    const d = tamam(await oku<{ durum: string; araToplam: string | null; satirlar: { id: number }[] }>('mudur', `/siparisler/${S.sip}`));
    assert.equal(d.durum, 'onayli');
    assert.equal(Number(d.araToplam), 2500);
    const satir = d.satirlar[0];
    assert.ok(satir);
    S.sipSatir = satir.id;
    const pl = tamam(await oku<{ araToplam: string | null }>('planlama', `/siparisler/${S.sip}`));
    assert.equal(pl.araToplam, null);
  });

  test('5 proje: siparişten açılır, firma ve sipariş siparişten gelir', async () => {
    type Proje = { id: number; durum: string; firmaId: number | null; siparisId: number | null };
    const p = tamam(await yaz<Proje>('planlama', `/projeler/siparisten/${S.sip}/ac`, { kod: 'E2E.P1', ad: 'Deneme proje', baslangic: S.bugun, bitis: S.ileri, aciklama: null }));
    S.proje = p.id;
    assert.deepEqual([p.durum, p.firmaId, p.siparisId], ['aktif', S.musteri, S.sip]);
    const r = tamam(await oku<Proje>('planlama', `/projeler/${S.proje}`));
    assert.deepEqual([r.firmaId, r.siparisId], [S.musteri, S.sip]);
  });

  test('6 emir: rotadan proje ve sipariş satırına bağlı emir, iki iş emri', async () => {
    const sec = tamam(await oku<{ projeZorunlu: boolean; projeler: { id: number; satirlar: { id: number }[] }[] }>('planlama', `/adimli-emirler/acilis-secenekleri?malzemeNo=${S.mm}`));
    assert.ok(sec.projeler.find((p) => p.id === S.proje)?.satirlar.some((x) => x.id === S.sipSatir), 'proje ve sipariş satırı açılış seçeneklerinde yok');
    const e = tamam(await yaz<{ uretimEmriId: number; isEmriIdleri: number[] }>('planlama', `/rota/revizyonlar/${S.rev}/emre-kopyala`,
      { adet: MAMUL_ADET, teslim: S.ileri, projeId: S.proje, siparisSatiriId: S.sipSatir, stoktanRezerve: false }));
    assert.equal(e.isEmriIdleri.length, 2);
    S.emir = e.uretimEmriId;
    const em = tamam(await oku<AdimliEmir>('planlama', `/adimli-emirler/${S.emir}`)).emir;
    assert.equal(em.durum, 'planli');
    assert.deepEqual([em.projeId, em.siparisSatiriId], [S.proje, S.sipSatir]);
    assert.match(em.emirNo, /^E2E\.P1-MM-E2E-00001-/);
    const ie = [...em.isEmirleri].sort((x, y) => x.sira - y.sira);
    assert.deepEqual(ie.map((x) => [x.opNo, x.durum, x.kaynak?.tur]), [[10, 'bekliyor', 'makine'], [20, 'bekliyor', 'makine']]);
    S.ie = ie.map((x) => x.id);
    S.emirNo = em.emirNo;
    const u = tamam(await oku<{ adimlar: { ad: string; asama: string }[] }>('planlama', `/uretim-emirleri/${S.emir}`));
    assert.deepEqual(u.adimlar.map((x) => [x.ad, x.asama]), [['Malzemeyi tezgaha getir', 'on_hazirlik'], ['Sifir noktasini al', 'hazirlik'], ['Capagi al', 'uretim']]);
  });

  test('6b hazırlık (2098 H1): operatör planlı emirde ön hazırlığı işaretler ve not düşer; üretim hazırlığı ayarsız, üretim adımı başlamadan işaretlenmez', async () => {
    type Adim = { id: number; asama: string; tamam: boolean; buNot: { metin: string } | null };
    const adimlar = tamam(await oku<{ adimlar: Adim[] }>('operator', `/uretim-emirleri/${S.emir}`)).adimlar;
    const [on, hz, ur] = adimlar.map((a) => a.id);
    const isaretle = (id: number | undefined) => yaz<{ adimlar: Adim[] } & Hata>('operator', `/uretim-emirleri/${S.emir}/adimlar/${id}/tamamla`, { tamam: true });
    const c = tamam(await isaretle(on));
    assert.deepEqual(c.adimlar.map((a) => [a.asama, a.tamam]), [['on_hazirlik', true], ['hazirlik', false], ['uretim', false]]);
    const h = await isaretle(hz);
    assert.equal(h.durum, 409, JSON.stringify(h.govde));
    assert.match(h.govde.mesaj ?? '', /ayar başlayınca/);
    assert.match((await isaretle(ur)).govde.mesaj ?? '', /başlamış emirde/);
    const n = tamam(await yaz<{ adimlar: Adim[] }>('operator', `/uretim-emirleri/${S.emir}/adimlar/${on}/not`, { metin: 'Deneme notu' }));
    assert.equal(n.adimlar[0]?.buNot?.metin, 'Deneme notu');
    assert.equal(tamam(await oku<AdimliEmir>('planlama', `/adimli-emirler/${S.emir}`)).emir.durum, 'planli', 'ön hazırlık emri başlatmaz');
  });

  test('7 satın alma ve stok: dört göz onay, mal kabulde lot ve tedarikçi partisi, emre sarf', async () => {
    const acilis = tamam(await oku<{ ayarlar: { agirliklar: unknown; surum: number } }>('satinalma', '/satin-alma-acilis'));
    tamam(await yaz('satinalma', '/satin-alma-ayarlari/kaydet', {
      sirket: '', agirliklar: acilis.ayarlar.agirliklar, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10',
      kurlar: [{ paraBirimi: 'TRY', aylikFaizYuzdesi: '0' }], kategoriler: [], birimler: [], onayLimitleri: [], surum: acilis.ayarlar.surum,
    }));
    const td = tamam(await yaz<{ firmaId: number }>('satinalma', '/satin-alma-tedarikcileri/kaydet',
      { firmaId: S.tedarikci, durum: 'onayli', puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
    assert.equal(td.firmaId, S.tedarikci);
    const kat = tamam(await yaz<{ id: string; kod: string }>('satinalma', '/satin-alma-katalogu/kaydet',
      { id: randomUUID(), malzemeNo: S.hm, ozellik: '', notlar: '', takmaAdlari: [], surum: null }));
    assert.equal(kat.kod, 'HM-E2E-00001');

    type Talep = Record<string, unknown> & { id: string; durum: string; uretimEmriId: number | null; onaylar: unknown[]; karar: Record<string, unknown> | null };
    const kalemId = randomUUID();
    const t = tamam(await yaz<Talep>('planlama', '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'Deneme hammadde talebi', kategori: 'Üretim', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: S.ileri, notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [{ id: kalemId, katalogId: kat.id, ad: 'Deneme celik cubuk', ozellik: '', miktar: String(HAMMADDE_KABUL), birim: 'adet', kategori: '' }],
      teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
      uretimEmriId: S.emir,
    }));
    assert.deepEqual([t.durum, t.uretimEmriId], ['taslak', S.emir]);
    S.talep = t.id;
    // Okuma alanları kayıt gövdesine geri gönderilmez.
    const govde = (x: Talep): Record<string, unknown> => { const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = x; return g; };
    const teklif = {
      id: randomUUID(), firmaId: S.tedarikci, tedarikciAdi: 'Deneme Tedarikci Ltd', teklifTarihi: S.bugun, gecerlilik: null, paraBirimi: 'TRY', kur: null,
      iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null,
      teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId, birimFiyat: '40' }],
    };
    const kaydet = (kim: string, x: Record<string, unknown>) => yaz<Talep>(kim, `/satin-alma-talepleri/${S.talep}/kaydet`, x);
    const deg = tamam(await kaydet('satinalma', { ...govde(t), durum: 'degerlendirme', teklifler: [teklif] }));
    assert.equal(deg.durum, 'degerlendirme');
    const karar = { mod: 'tek', teklifId: teklif.id, bolunme: [], gerekce: '', kararVerenKisiId: kisiId.get('satinalma'), kararTarihi: S.bugun, ogrenilenler: '', sabitKurlar: [], siparisler: [] };
    const ond = tamam(await kaydet('satinalma', { ...govde(deg), durum: 'onayda', teklifler: [teklif], karar }));
    assert.equal(ond.durum, 'onayda');
    const onayKaydi = { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' };
    yasak(await kaydet('satinalma', { ...govde(ond), onaylar: [onayKaydi] }));
    const on = tamam(await kaydet('mudur', { ...govde(ond), onaylar: [{ ...onayKaydi, id: randomUUID() }] }));
    assert.equal(on.onaylar.length, 1);
    const sv = tamam(await kaydet('satinalma', { ...govde(on), durum: 'siparis_verildi',
      karar: { ...on.karar, siparisler: [{ teklifId: teklif.id, siparisNo: 'E2E-SA-1', siparisTarihi: S.bugun, beklenenTeslim: S.ileri }] } }));
    assert.equal(sv.durum, 'siparis_verildi');
    const tk = tamam(await oku<{ siparisler: { satirIdleri: number[] }[] }>('satinalma', `/satin-alma-talepleri/${S.talep}/siparis-takibi`));
    const saSatir = tk.siparisler[0]?.satirIdleri[0];
    assert.ok(saSatir);
    S.saSatir = saSatir;
    const acik = tamam(await oku<{ satirlar: { id: number; malzemeId: number; miktar: string }[] }>('depo', '/stok/acik-siparis-satirlari'));
    assert.deepEqual(acik.satirlar.filter((x) => x.id === S.saSatir).map((x) => [x.malzemeId, Number(x.miktar)]), [[S.hm, HAMMADDE_KABUL]]);

    // 1246: hammadde kartı giriş kalite kontrolü ister (1247 d varsayılanı); lot karantinaya karar bekliyor girer, GKK kabulüyle çıkar.
    // Karantina alanı Depo haritasından gelir; harita bu akışın konusu değil, konum doğrudan açılır (fason testleri gibi).
    await vt().sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-E2E', 'karantina' FROM stok_depo WHERE kod = 'ANA'");
    const mk = tamam(await yaz<{ belge: { no: string }; hareketIdler: number[] }>('depo', '/stok/mal-kabul', {
      tur: 'satin_alma', irsaliyeNo: 'IRS-E2E-1',
      satirlar: [{ malzemeId: S.hm, miktar: String(HAMMADDE_KABUL), siparisSatirId: S.saSatir, parti: { tedarikciPartiNo: 'TP-DENEME-1', dokumNo: 'DK-1', sertifikaNo: null } }],
    }));
    assert.equal(mk.hareketIdler.length, 1);
    type Giris = { malKabulSatirId: number; malKabulNo: string; durum: string; miktar: string; tedarikciAdi: string | null };
    const gkk = tamam(await oku<{ kayitlar: Giris[] }>('kalite', '/kalite-merkezi/giris/bekleyenler')).kayitlar.filter((x) => x.malKabulNo === mk.belge.no);
    assert.deepEqual(gkk.map((x) => [x.durum, Number(x.miktar), x.tedarikciAdi]), [['gkk_bekliyor', HAMMADDE_KABUL, 'Deneme Tedarikci Ltd']]);
    yasak(await yaz('depo', `/kalite-merkezi/giris/${gkk[0]!.malKabulSatirId}/gkk`, { kabul: String(HAMMADDE_KABUL), hatali: '0' }));
    const gk = tamam(await yaz<{ kayit: Giris }>('kalite', `/kalite-merkezi/giris/${gkk[0]!.malKabulSatirId}/gkk`, { kabul: String(HAMMADDE_KABUL), hatali: '0' }));
    assert.equal(gk.kayit.durum, 'kapandi');
    const partiler = tamam(await oku<Liste<Parti>>('depo', `/stok/partiler?malzemeId=${S.hm}`)).satirlar;
    assert.deepEqual(partiler.map((p) => [p.tedarikciPartiNo, Number(p.eldeki), p.uretimEmriId]), [['TP-DENEME-1', HAMMADDE_KABUL, null]]);
    S.hmParti = partiler[0]?.id ?? 0;
    const talep = tamam(await oku<{ talepler: { id: string; durum: string; karar: { siparisler: { teslimDurumu?: string }[] } | null }[] }>('satinalma', '/satin-alma-acilis'))
      .talepler.find((x) => x.id === S.talep);
    assert.deepEqual([talep?.durum, talep?.karar?.siparisler[0]?.teslimDurumu], ['teslim_alindi', 'tamam']);

    const hm = await malzeme(S.hm);
    assert.equal(Number(hm.satir.toplam), HAMMADDE_KABUL);
    const konum = hm.bakiyeler.find((b) => Number(b.miktar) > 0);
    assert.ok(konum);
    tamam(await yaz('depo', '/stok/cikis', { malzemeId: S.hm, konumId: konum.konumId, partiId: S.hmParti, miktar: '10', cikisNedeni: 'uretime_sarf', uretimEmriId: S.emir, aciklama: null }));
    const h = tamam(await oku<Liste<Hareket>>('depo', `/stok/hareketler?uretimEmriId=${S.emir}`)).satirlar;
    assert.deepEqual(h.map((x) => [x.tur, x.malzemeId, Number(x.miktar)]), [['cikis', S.hm, 10]]);
    assert.match(h[0]?.partiEtiketi ?? '', /TP-DENEME-1/);
  });

  test('8 plan: öner, oku, canlıya al; plan maliyet göstergesi rol başına', async () => {
    // Plan "şimdi"den yerleştirir; saat sabitlenir (plan.test.ts kalıbı): bugünden sonraki ilk hafta içi günün 10:00'u (tesis saati, +03:00).
    // Gün veritabanının bugününden türetilir; sipariş ve emir tarihleri de oradan geldiği için teslim her koşuda 30 gün ileridedir.
    const gun = new Date(`${S.bugun}T00:00:00Z`);
    do gun.setUTCDate(gun.getUTCDate() + 1); while (gun.getUTCDay() === 0 || gun.getUTCDay() === 6);
    mock.timers.enable({ apis: ['Date'], now: Date.parse(`${gun.toISOString().slice(0, 10)}T10:00:00+03:00`) });
    try { await planAdimi(); } finally { mock.timers.reset(); }
  });

  // Planlama sayfasının "Planı kur"u: yerleşmemiş adımlar makine kuyruklarına yazılır, saatleri sunucu motoru verir (ADR 0018).
  async function sunucudaPlanKur(): Promise<{ taslak: { id: number; surum: number }; plan: PlanCevabi }> {
    const canli = tamam(await oku<PlanCevabi>('planlama', '/plan'));
    const kuyruk = new Map<number, { emirNo: string; opNo: number; dondurulmus: boolean }[]>();
    for (const y of canli.yerlesmemis) if (y.kaynak?.tur === 'makine') kuyruk.set(y.kaynak.id, [...(kuyruk.get(y.kaynak.id) ?? []), { emirNo: y.emirNo, opNo: y.opNo, dondurulmus: false }]);
    const baslangic = new Date(Date.now() + 3_600_000).toISOString();
    const k = tamam(await yaz<{ taslak: number }>('planlama', '/plan/kuyruklari-yaz', {
      kuyruklar: [...kuyruk].map(([id, isler]) => ({ kaynak: { tur: 'makine', id }, baslangic, isler })), planSurumu: canli.surum,
    }));
    const plan = tamam(await oku<PlanCevabi>('planlama', `/plan?taslak=${k.taslak}`));
    return { taslak: { id: k.taslak, surum: plan.taslak!.surum }, plan };
  }

  async function planAdimi(): Promise<void> {
    const o = await sunucudaPlanKur();
    assert.deepEqual(o.plan.yerlesmemis, []);
    assert.equal(o.plan.yerlesimler.filter((x) => x.uretimEmriId === S.emir).length, 2);
    const pl = tamam(await oku<PlanCevabi>('planlama', `/plan?taslak=${o.taslak.id}`));
    assert.ok(pl.emirler.some((x) => x.uretimEmriId === S.emir));
    assert.equal(pl.yerlesimler.filter((x) => x.uretimEmriId === S.emir).length, 2);
    const pm = tamam(await oku<PlanCevabi>('mudur', `/plan?taslak=${o.taslak.id}`));
    assert.ok(pm.emirler.some((x) => x.uretimEmriId === S.emir));
    // Maliyet göstergesi planın gecikme bedelidir: fiyat yetkisi olmayan planlamacıda gizli (null), müdürde emir zamanında bittiği için 0.
    assert.deepEqual({ planlama: pl.gostergeler.maliyetTl, mudur: pm.gostergeler.maliyetTl }, { planlama: null, mudur: 0 });
    tamam(await oku('planlama', '/plan'));
    // 3401-1 a: sipariş çarpanı maliyet ya da bedel ayarı ister; planlamacı okuyamaz.
    yasak(await oku('planlama', `/plan/siparisler/${S.sip}/carpan`));
    const car = tamam(await oku<{ siparisId: number }>('mudur', `/plan/siparisler/${S.sip}/carpan`));
    assert.equal(car.siparisId, S.sip);
    tamam(await oku('mudur', '/plan/bedel-ayari'));
    // 3882 (B, eski 2336): ek mesai taslakta yazılır; operatör yazamaz; canlıya alınınca canlının ek vardiyası olur.
    // Takvim okuması yalnız yöneticide (takvim UYUM-BORCU, bağlamada kapanır); rol bağlanınca buraya takvim adımı eklenir.
    const vardiya = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('Deneme ek vardiya', '22:00', '06:00') RETURNING id"))!.id;
    const ekGun = tesisGunu(Date.now() + 2 * 86_400_000);
    const satirlar = [{ makineId: S.mak[0] ?? 0, gun: ekGun, vardiyaId: vardiya }];
    const ekYol = `/plan/senaryolar/${o.taslak.id}/ek-mesai`;
    yasak(await yaz('operator', ekYol, { surum: pl.taslak?.surum ?? o.taslak.surum, satirlar }));
    const ek = tamam(await yaz<PlanCevabi>('planlama', ekYol, { surum: pl.taslak?.surum ?? o.taslak.surum, satirlar }));
    assert.deepEqual([ek.ekMesai?.satirlar.map((x) => [x.makineId, x.gun, x.vardiyaId, x.saat]), ek.ekMesai?.toplamSaat], [[[S.mak[0], ekGun, vardiya, 8]], 8]);
    // Canlıya yalnız onaydaki taslak alınır; dört göz varsayılan kapalı, gönderen kendisi onaylar.
    const gonderilen = tamam(await yaz<{ senaryolar: { id: number; durum: string; surum: number }[] }>('planlama', `/plan/senaryolar/${o.taslak.id}/onaya-gonder`,
      { surum: ek.taslak?.surum ?? o.taslak.surum })).senaryolar.find((x) => x.id === o.taslak.id)!;
    assert.equal(gonderilen.durum, 'onayda');
    const ca = tamam(await yaz<{ canli: { emirSayisi: number; isEmriSayisi: number; yerlesen: number } }>('planlama', `/plan/senaryolar/${o.taslak.id}/canliya-al`,
      { surum: gonderilen.surum, cakismalariKabul: true }));
    assert.deepEqual([ca.canli.emirSayisi, ca.canli.isEmriSayisi, ca.canli.yerlesen], [1, 2, 2]);
    assert.deepEqual(tamam(await oku<PlanCevabi>('planlama', '/plan')).ekMesai?.satirlar.map((x) => [x.makineId, x.gun, x.vardiyaId]), [[S.mak[0], ekGun, vardiya]], 'canlının ek vardiyası');
  }

  test('9 Arkon: operatör iki adımı yürütür, emir biter, mamul partisi emre bağlı girer', async () => {
    // Saat sabitlenmez: Arkon kilit bekleme bütçesini Date.now() ile sayar, donmuş saatte bekleme bitmez. Doğrulananlar saatten
    // bağımsızdır (ret nedeni, yazılan kayıtlar, emir ve adım durumları, adetler, hareketler); vardiya ya da saat dilimi aranmaz.
    const ekle = (tur: string, satir: Record<string, unknown>) =>
      yaz<{ eklenen: number; reddedilen: { cid: string; ileti: string }[] }>('operator', `/arkon/kayitlar/${tur}/ekle`, { satirlar: [satir], kaynak: 'y1' });
    // Üretim Hazırlık paketleri yayınlar (2189-1 a: yayınlanmamış iş başlatılmaz); terminal yalnız yayınlanmışı gösterir.
    const hz = tamam(await oku<{ belgeler: { kimlik: string; govde: Record<string, unknown> }[] }>('planlama', '/arkon/belgeler/pkgs'));
    for (const b of hz.belgeler) {
      tamam(await yaz('planlama', `/arkon/belgeler/pkgs/${b.kimlik}/yaz`, { taban: null, govde: { ...b.govde, status: 'published', steps: [{ id: 's1' }] }, kaynak: 'y1' }));
    }
    const pk = tamam(await oku<{ belgeler: { kimlik: string; govde: { status?: string } }[] }>('operator', '/arkon/belgeler/pkgs'));
    assert.deepEqual(pk.belgeler.map((b) => b.kimlik).sort(), S.ie.map((id) => `tmi-ie-${id}`).sort());
    assert.deepEqual(pk.belgeler.map((b) => b.govde.status), S.ie.map(() => 'published'));
    // 3337-2 a: iş refakat kartı okutularak başlar; depo emrin kartını emre çıkan lotla açar, terminal başlatma kaydında kartı taşır.
    const kart = tamam(await yaz<{ refakat: { id: number } }>('depo', '/stok/refakat-partileri/ac', { uretimEmriId: S.emir, partiId: S.hmParti })).refakat.id;
    // Göçten gelen operatör rolü yetkinlik kaydı olmadan iş başlatamaz; kurulum adımı olarak müdür istasyon yetkinliğini verir.
    tamam(await ekle('events', { cid: 'deneme-0', pkgId: `tmi-ie-${S.ie[0]}`, state: 'running', machine: S.ist[0]?.kod, refakatPartisiId: kart }));
    // Yansıma listesi yalnız yazılamayanları (reddedilen, eşlenemeyen, bekleyen, hatalı) gösterir; gizlenen türler dahil okunur.
    const sorunlular = async (): Promise<Yansima[]> => tamam(await oku<Liste<Yansima>>('mudur', '/arkon/tmi-yansimalari?sayfaBoyu=100&gizlenenler=true')).satirlar;
    const ret = (await sorunlular()).find((y) => y.kayit.cid === 'deneme-0');
    assert.equal(ret?.sonuc, 'reddedildi');
    assert.match(ret?.neden ?? '', /yetkinlik kaydınız yok/);
    tamam(await yaz('mudur', `/kisi-yetkinlikleri/${kisiId.get('operator')}/belirle`, { istasyonIdleri: S.ist.map((x) => x.id) }));
    let n = 0;
    for (const [i, ie] of S.ie.entries()) {
      const machine = S.ist[i]?.kod;
      const satirlar: [string, Record<string, unknown>][] = [
        ['events', { cid: `deneme-${(n += 1)}`, pkgId: `tmi-ie-${ie}`, state: 'running', machine, refakatPartisiId: kart }],
        ['counts', { cid: `deneme-${(n += 1)}`, pkgId: `tmi-ie-${ie}`, kind: 'good', delta: MAMUL_ADET, machine }],
      ];
      for (const [tur, s] of satirlar) {
        const c = tamam(await ekle(tur, s));
        assert.deepEqual(c.reddedilen, [], `${tur} ${String(s['cid'])}`);
      }
      // İlk parça onayına kadar sağlam kararda bekler ve sonraki adıma geçmez (327 a); onayı kalite verir. Karar adım başınadır (744 a):
      // talaşlı her adımın ilk parçası kendi onayını ister, onay adım bitmeden gelir.
      tamam(await yaz('kalite', `/kalite-merkezi/ilk-parca/${S.emir}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: ie }));
      const bitti = `deneme-${(n += 1)}`;
      assert.deepEqual(tamam(await ekle('events', { cid: bitti, pkgId: `tmi-ie-${ie}`, state: 'done', machine })).reddedilen, [], bitti);
    }
    assert.deepEqual((await sorunlular()).map((y) => y.kayit.cid), ['deneme-0']);

    const em = tamam(await oku<AdimliEmir>('mudur', `/adimli-emirler/${S.emir}`)).emir;
    assert.equal(em.durum, 'bitti');
    assert.deepEqual([...em.isEmirleri].sort((x, y) => x.sira - y.sira).map((x) => [x.opNo, x.durum, x.saglamAdet]), [[10, 'tamam', MAMUL_ADET], [20, 'tamam', MAMUL_ADET]]);
    const u = tamam(await oku<{ emir: { durum: string } }>('mudur', `/uretim-emirleri/${S.emir}`));
    assert.equal(u.emir.durum, 'bitti');
    const partiler = tamam(await oku<Liste<Parti>>('depo', `/stok/partiler?malzemeId=${S.mm}`)).satirlar;
    assert.deepEqual(partiler.map((p) => [Number(p.eldeki), p.uretimEmriId]), [[MAMUL_ADET, S.emir]]);
    S.mmParti = partiler[0]?.id ?? 0;
    const mm = await malzeme(S.mm);
    const dolu = mm.bakiyeler.filter((b) => Number(b.miktar) !== 0);
    assert.deepEqual(dolu.map((b) => Number(b.miktar)), [MAMUL_ADET]);
    S.mmKonum = dolu[0]?.konumId ?? 0;
    const h = tamam(await oku<Liste<Hareket>>('depo', `/stok/hareketler?uretimEmriId=${S.emir}`)).satirlar;
    // 744 a: son adımın sağlamı kendi ilk parça onayını bekleyerek girer; onay aynı konumda karar bekleyeni serbeste çevirir.
    assert.deepEqual(h.filter((x) => x.malzemeId === S.mm).map((x) => [x.tur, Number(x.miktar), x.girisKaynagi, x.kaynakKaliteDurumu ?? null, x.hedefKaliteDurumu ?? null]),
      [['transfer', MAMUL_ADET, null, 'karar_bekliyor', 'serbest'], ['giris', MAMUL_ADET, 'uretim', null, 'karar_bekliyor']]);
    // Elle sarf edilen hammaddeyi sayım bir kez daha düşmez (bulgu 1).
    assert.deepEqual(h.filter((x) => x.malzemeId === S.hm && x.tur === 'cikis').map((x) => Number(x.miktar)), [10]);
  });

  test('10 kalite: karar bekleyen parça sevke çıkamaz; ilk parça onaylı mamul serbest girer', async () => {
    const oz = tamam(await oku<{ acikUygunsuzluk: number }>('kalite', '/kalite-merkezi/ozet'));
    assert.equal(oz.acikUygunsuzluk, 0);
    tamam(await oku('kalite', '/kalite-merkezi/degisiklikler'));
    // Bulgu 12 kapandı (327 a): ilk parça kararı istenir; 9'da onaylandığı için bütün mamul serbest.
    const kaliteler = (await malzeme(S.mm)).bakiyeler.filter((b) => Number(b.miktar) !== 0).map((b) => b.kaliteDurumu);
    assert.deepEqual(kaliteler, ['serbest']);
    const c = await yaz('depo', '/stok/cikis', { malzemeId: S.mm, konumId: S.mmKonum, miktar: '1', cikisNedeni: 'sevk', kaliteDurumu: 'karar_bekliyor', aciklama: null });
    assert.equal(c.durum, 422, JSON.stringify(c.govde));
    assert.equal(c.govde.kod, 'GECERSIZ');
    assert.match(c.govde.mesaj ?? '', /Karar bekleyen/);
  });

  test('11 sevkiyat: bekleyen işe çevrilir, Sevk et ile depoya düşer; depo son çıkışı mamulü stoktan düşer, teslim ikinci kez düşmez (bulgu 3, 962 a)', async () => {
    // 960: biten emrin ürün kalemi Tüm işlerden serbest bırakılınca bekleme listesine düşer.
    tamam(await yaz('sevkiyat', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(S.emir)}`], tasima: 'biz' }));
    const bek = tamam(await oku<{ bekleyenler: { id: number; uretimEmriId: number | null; firmaId: number | null; adet: string }[] }>('sevkiyat', '/sevkiyat/bekleyenler'))
      .bekleyenler.find((x) => x.uretimEmriId === S.emir);
    assert.ok(bek, 'emir için bekleyen yok');
    assert.equal(Number(bek.adet), MAMUL_ADET);
    // Kayda müşteri sevk anında yazılır (261 a); o ana kadar liste emrin siparişindeki müşteriyi gösterir.
    assert.equal(bek.firmaId, S.musteri);
    const n = tamam(await yaz<{ nokta: { id: number; firmaId: number | null } }>('sevkiyat', '/sevkiyat/noktalar/ekle',
      { ad: 'Deneme Musteri AS', tur: 'musteri', enlem: 40.9, boylam: 29.2, adres: null, durakSuresiDakika: 15, firmaId: S.musteri }));
    assert.equal(n.nokta.firmaId, S.musteri);
    const once = await toplam(S.mm);
    assert.equal(once, MAMUL_ADET);
    const is = tamam(await yaz<{ is: { id: number; birakisNoktasiId: number | null } }>('sevkiyat', `/sevkiyat/bekleyenler/${bek.id}/ise-cevir`, {
      tarih: S.bugun, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: n.nokta.id, agirlikKilogram: 12, paletSayisi: 1, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: 'IRS-SEVK-1', aciklama: null, sabitAracId: null,
    }));
    assert.equal(is.is.birakisNoktasiId, n.nokta.id);
    S.sevkIs = is.is.id;
    // 962 a: plan ve teslim stoğu oynatmaz; Sevk et kalemi depoya düşürür, depo son çıkışı sevk çıkışını yazar.
    tamam(await yaz('sevkiyat', `/sevkiyat/isler/${is.is.id}/tetikle`, undefined));
    assert.equal(await toplam(S.mm), MAMUL_ADET);
    tamam(await yaz('depo', `/stok/depo-sevk/${bek.id}/cikis`, undefined));
    assert.equal(await toplam(S.mm), 0);
    tamam(await yaz('sevkiyat', `/sevkiyat/isler/${is.is.id}/durum`, { durum: 'tamamlandi', tarih: S.bugun, not: null }));
    assert.equal(await toplam(S.mm), 0);
    const h = tamam(await oku<Liste<Hareket>>('depo', `/stok/hareketler?uretimEmriId=${S.emir}`)).satirlar.filter((x) => x.malzemeId === S.mm);
    // Transfer ilk parça onayının kalite çevirmesidir (744 a, 9'da); Yolda adımı yoktur, çıkış parçanın durduğu yerden.
    assert.deepEqual(h.map((x) => [x.tur, Number(x.miktar)]).sort(), [['cikis', MAMUL_ADET], ['giris', MAMUL_ADET], ['transfer', MAMUL_ADET]]);
    assert.equal(h.find((x) => x.tur === 'cikis')?.kaynakKonumKod, h.find((x) => x.tur === 'transfer')?.hedefKonumKod);
  });

  test('12 finans ve proje maliyeti: fatura, maliyet rol başına, dondurma (bulgu 11)', async () => {
    const f = tamam(await yaz<{ belge: Record<string, unknown> & { id: number; toplam: string } }>('muhasebe', '/finans/belgeler/ekle', {
      yon: 'gelir', kategori: 'urun_satisi', firmaId: S.musteri, belgeNo: 'SF-E2E-1', aciklama: 'Deneme satis', belgeTarihi: S.bugun, vade: S.ileri,
      tutar: 2500, kdvOrani: 20, siparisId: S.sip, sevkiyatIsiId: S.sevkIs,
    }));
    assert.equal(Number(f.belge.toplam), 3000);
    S.satisFatura = f.belge.id;
    // 260 a: fatura siparişe ve sevkiyat işine bağlı kalır.
    assert.deepEqual([f.belge.siparisId, f.belge.sevkiyatIsiId], [S.sip, S.sevkIs]);

    const muh = tamam(await oku<ProjeMaliyet>('muhasebe', `/proje-maliyet/${S.proje}`));
    // Muhasebe faturayı siparişle karşılaştırmak için fiyatı görür (195 a); katkı payı müdürde olduğu gibi henüz yok.
    assert.deepEqual([muh.fiyatGorunur, Number(muh.gelir), muh.katkiPayi], [true, 2500, null]);
    const mud = tamam(await oku<ProjeMaliyet>('mudur', `/proje-maliyet/${S.proje}`));
    assert.equal(mud.fiyatGorunur, true);
    assert.equal(Number(mud.gelir), 2500);
    // 2613 2/2 (PM-51): emre sarf edilen hammadde emre bağlı siparişin fiyatıyla: 10 x 40 (siparişin tamamı 50 değil). Kartın liste kg
    // fiyatı yok; plan son teslim alınan siparişin birim fiyatıyla (4897): 10 x 40.
    assert.deepEqual(mud.kalemler.filter((k) => k.gerceklesen !== null).map((k) => [k.kalem, k.gerceklesen]), [['malzeme', 400], ['fason', 0]]);
    assert.equal(mud.kalemler.find((k) => k.kalem === 'malzeme')?.plan, 400);
    // Kalemler eksikken katkı payı hesaplanmaz (veri yoksa null).
    assert.equal(mud.katkiPayi, null);
    yasak(await oku('planlama', `/proje-maliyet/${S.proje}`));
    // Dondurma ucu yok (kart 236 a): biten iş emirlerini zamanlanmış sunucu işi deftere yazar; tur burada bir kez koşturulur.
    const defter = (await modulIsleriniKesfet()).find((i) => i.ad === 'proje-maliyet-defteri');
    assert.ok(defter, 'proje-maliyet-defteri işi yok');
    assert.equal(await isiBirKezCalistir(vt(), defter), 'tamam');
    const sonra = tamam(await oku<ProjeMaliyet>('mudur', `/proje-maliyet/${S.proje}`));
    assert.equal(Number(sonra.gelir), 2500);
    assert.deepEqual(sonra.kalemler, mud.kalemler);
  });

  // 3882 (D): satış faturasının tahsilatı, tedarikçi faturasının ödemesi ve raporlar; muhasebe yazar, müdür okur, diğer roller göremez.
  test('12b tahsilat, ödeme, rapor: muhasebe faturayı tahsil eder ve tedarikçiye öder; belge kapanır, banka ve şirket özeti tutar', async () => {
    interface Belge { id: number; durum: string; kalan: string }
    interface Ozet { alacakTl: string; borcTl: string }
    const belge = async (id: number) => {
      const b = tamam(await oku<Liste<Belge>>('muhasebe', '/finans/belgeler')).satirlar.find((x) => x.id === id);
      return [b?.durum, b?.kalan];
    };
    const ozet = async () => { const o = tamam(await oku<Ozet>('mudur', '/finans/ozet')); return [Number(o.alacakTl), Number(o.borcTl)]; };
    yasak(await yaz('planlama', '/finans/hesaplar/ekle', { ad: 'Deneme banka X', tur: 'banka', paraBirimi: 'TRY', acilisBakiyesi: 0, acilisTarihi: S.bugun }));
    const hesap = tamam(await yaz<{ hesap: { id: number } }>('muhasebe', '/finans/hesaplar/ekle', { ad: 'Deneme banka', tur: 'banka', paraBirimi: 'TRY', acilisBakiyesi: 0, acilisTarihi: S.bugun })).hesap.id;
    const alis = tamam(await yaz<{ belge: Belge & { toplam: string } }>('muhasebe', '/finans/belgeler/ekle', {
      yon: 'gider', kategori: 'mal_alimi', firmaId: S.tedarikci, belgeNo: 'AF-E2E-1', aciklama: 'Deneme alis', belgeTarihi: S.bugun, vade: S.ileri, tutar: 400, kdvOrani: 20,
    })).belge;
    assert.equal(Number(alis.toplam), 480);
    assert.deepEqual(await belge(S.satisFatura), ['acik', '3000.00']);
    const [alacak = 0, borc = 0] = await ozet();

    const odeme = (kim: string, yon: 'gelir' | 'gider', firmaId: number, tutar: number, belgeId: number) => yaz<{ odeme: { kalan: string } }>(kim, '/finans/odemeler/ekle', {
      yon, firmaId, tarih: S.bugun, yontem: 'banka', hesapId: hesap, tutar, dagitimlar: [{ belgeId, belgeTutari: tutar }],
    });
    yasak(await odeme('mudur', 'gelir', S.musteri, 3000, S.satisFatura));
    yasak(await odeme('satinalma', 'gider', S.tedarikci, 480, alis.id));
    assert.equal(Number(tamam(await odeme('muhasebe', 'gelir', S.musteri, 3000, S.satisFatura)).odeme.kalan), 0);
    assert.equal(Number(tamam(await odeme('muhasebe', 'gider', S.tedarikci, 480, alis.id)).odeme.kalan), 0);
    assert.deepEqual([await belge(S.satisFatura), await belge(alis.id)], [['kapandi', '0.00'], ['kapandi', '0.00']]);

    // Raporlar: banka bakiyesi ve şirket özeti (Alacağım, Borcum) aynı rakamla müdürde; depo özeti göremez.
    const banka = tamam(await oku<Liste<{ id: number; bakiye: string }>>('mudur', '/finans/hesaplar')).satirlar.find((x) => x.id === hesap);
    assert.equal(banka?.bakiye, '2520.00');
    assert.deepEqual(await ozet(), [alacak - 3000, borc - 480]);
    yasak(await oku('depo', '/finans/ozet'));
  });

  test('13 izlenebilirlik: mamul lotu emre, emir hammadde lotuna iner; ileri iz sevke ve müşteriye çıkar (bulgu 40)', async () => {
    type Iz = { parti: Parti; yapildigi: { partiId: number | null; miktar: string | null }[] | null; emirCiktilari: { partiId: number }[]; emirler: number[]; hareketler: Hareket[]; sevkler: { emirId: number; isId: number; firmaId: number | null }[] };
    const mamul = tamam(await oku<Iz>('depo', `/stok/partiler/${S.mmParti}/iz`));
    assert.deepEqual(mamul.emirler, [S.emir]);
    assert.deepEqual(mamul.hareketler.map((x) => [x.tur, Number(x.miktar), x.girisKaynagi]), [['giris', MAMUL_ADET, 'uretim'], ['transfer', MAMUL_ADET, null], ['cikis', MAMUL_ADET, null]]);
    assert.deepEqual(Object.keys(mamul).sort(), ['ciktilar', 'emirCiktilari', 'emirCiktilariKesildi', 'emirNolari', 'emirler', 'hareketler', 'iadeler', 'iadeninLotu', 'kartlar', 'parti', 'sevkCikislari', 'sevkler', 'yapildigi']);
    assert.deepEqual(mamul.sevkler.map((x) => [x.emirId, x.isId, x.firmaId]), [[S.emir, S.sevkIs, S.musteri]]);
    const ham = tamam(await oku<Iz>('depo', `/stok/partiler/${S.hmParti}/iz`));
    assert.equal(ham.parti.tedarikciPartiNo, 'TP-DENEME-1');
    // 4927: müşterinin parçasından hammadde lotuna ve oradan aynı parçaya; iki yön birbirini tutar.
    assert.deepEqual(mamul.yapildigi?.map((x) => [x.partiId, Number(x.miktar)]), [[S.hmParti, 10]]);
    assert.deepEqual(ham.emirCiktilari.map((x) => x.partiId), [S.mmParti]);
    assert.deepEqual(ham.emirler, [S.emir]);
    // 1246: karantinaya giriş, GKK kabulünde kabul alanına taşıma ve serbest kaliteye çevirme, sonra emre sarf.
    assert.deepEqual(ham.hareketler.map((x) => [x.tur, Number(x.miktar)]),
      [['giris', HAMMADDE_KABUL], ['transfer', HAMMADDE_KABUL], ['transfer', HAMMADDE_KABUL], ['cikis', 10]]);
    // Reçete 1/adet, 10 parça: elle sarf tek düşümdür, sayım ikinci kez düşmez (bulgu 1).
    assert.equal(await toplam(S.hm), HAMMADDE_KABUL - MAMUL_ADET);
    const ak = tamam(await oku<{ emir: { id: number; durum: string } }>('mudur', `/akis/emirler/${S.emir}`));
    assert.deepEqual([ak.emir.id, ak.emir.durum], [S.emir, 'bitti']);
    // Bulgu 40 kapandı (2106 a): sevkiyat araması emir ve lot numarasıyla emrin sevk işinin noktasını verir; lot stoktan kablolamayla çözülür.
    type SevkArama = { sonuclar: { ad: string; kategori: string; tur: string; baglam: string | null }[] };
    const sv = tamam(await oku<SevkArama>('sevkiyat', `/sevkiyat/arama?metin=${encodeURIComponent(S.emirNo)}`));
    assert.deepEqual(sv.sonuclar.map((x) => [x.ad, x.kategori, x.tur]), [['Deneme Musteri AS', 'Emir', 'nokta']]);
    assert.ok(sv.sonuclar[0]?.baglam?.includes(S.emirNo));
    const lot = tamam(await oku<SevkArama>('sevkiyat', `/sevkiyat/arama?metin=${encodeURIComponent(mamul.parti.lotNo)}`));
    assert.deepEqual(lot.sonuclar.map((x) => [x.ad, x.kategori, x.tur]), [['Deneme Musteri AS', 'Lot', 'nokta']]);
  });

  test('14 geciken sipariş: plan bedeli sipariş termininden işler, emrin teslimi ertelese de; müşteri sınıfı bedele girmez (815)', async () => {
    // Akışın parasal ucu (değerlendirme süreç 2): sipariş satırı bağı yoksa plan bedeli hiç çalışmaz. Emir teslimi 30 gün ileride, sipariş
    // termini bugün; plan yarından başladığı için emir siparişe göre gecikir ve bedel yalnız siparişten gelebilir (284 a).
    const f = tamam(await yaz<{ firma: { id: number; surum: number } }>('planlama', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Gec Musteri AS', tur: 'musteri' }));
    const govde = (fiyat: string | null) => ({
      firmaId: f.firma.id, musteriSiparisNo: 'MS-DENEME-2', siparisTarihi: S.bugun, termin: S.bugun, kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: S.mm, miktar: String(MAMUL_ADET), birimFiyat: fiyat, termin: null, aciklama: null }],
    });
    const s = tamam(await yaz<{ id: number; surum: number }>('planlama', '/siparisler/ekle', govde(null)));
    const gu = tamam(await yaz<{ surum: number }>('mudur', `/siparisler/${s.id}/guncelle`, { ...govde('250'), surum: s.surum }));
    tamam(await yaz('mudur', `/siparisler/${s.id}/onayla`, { surum: gu.surum }));
    const satir = tamam(await oku<{ satirlar: { id: number }[] }>('mudur', `/siparisler/${s.id}`)).satirlar[0];
    assert.ok(satir);
    const p = tamam(await yaz<{ id: number }>('planlama', `/projeler/siparisten/${s.id}/ac`, { kod: 'E2E.P2', ad: 'Deneme gec proje', baslangic: S.bugun, bitis: S.ileri, aciklama: null }));
    const e = tamam(await yaz<{ uretimEmriId: number }>('planlama', `/rota/revizyonlar/${S.rev}/emre-kopyala`,
      { adet: MAMUL_ADET, teslim: S.ileri, projeId: p.id, siparisSatiriId: satir.id, stoktanRezerve: false }));

    const gun = new Date(`${S.bugun}T00:00:00Z`);
    do gun.setUTCDate(gun.getUTCDate() + 1); while (gun.getUTCDay() === 0 || gun.getUTCDay() === 6);
    mock.timers.enable({ apis: ['Date'], now: Date.parse(`${gun.toISOString().slice(0, 10)}T10:00:00+03:00`) });
    try {
      const o = await sunucudaPlanKur();
      // Birinci emir bitti; planda yalnız bu emrin iki işi var.
      assert.deepEqual([...new Set(o.plan.yerlesimler.map((x) => x.uretimEmriId))], [e.uretimEmriId]);
      const maliyet = async (): Promise<number | null> => tamam(await oku<PlanCevabi>('mudur', `/plan?taslak=${o.taslak.id}`)).gostergeler.maliyetTl;
      const sinifsiz = await maliyet();
      assert.ok(sinifsiz !== null && sinifsiz > 0, `geciken siparişin plan bedeli ${String(sinifsiz)}`);
      // 815 (699/3 a): plana yalnız emrin önceliği girer; müşteri sınıfı A olunca bedel değişmez.
      tamam(await yaz('planlama', `/musteri-tedarikci/firmalar/${f.firma.id}/guncelle`,
        { ad: 'Deneme Gec Musteri AS', tur: 'musteri', musteriSinifi: 'A', surum: f.firma.surum }));
      assert.equal(await maliyet(), sinifsiz, 'müşteri sınıfı plan bedeline girmez');
    } finally { mock.timers.reset(); }
  });

  test('15 sipariş iptali (2103 a): bağlı açık emir varken 409 ve sipariş onaylı kalır; emir iptal edilince sipariş iptal edilir', async () => {
    const f = tamam(await yaz<{ firma: { id: number } }>('planlama', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Iptal Musteri AS', tur: 'musteri' }));
    const govde = (fiyat: string | null) => ({
      firmaId: f.firma.id, musteriSiparisNo: 'MS-DENEME-3', siparisTarihi: S.bugun, termin: S.ileri, kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: S.mm, miktar: String(MAMUL_ADET), birimFiyat: fiyat, termin: null, aciklama: null }],
    });
    const s = tamam(await yaz<{ id: number; surum: number }>('planlama', '/siparisler/ekle', govde(null)));
    const gu = tamam(await yaz<{ surum: number }>('mudur', `/siparisler/${s.id}/guncelle`, { ...govde('250'), surum: s.surum }));
    tamam(await yaz('mudur', `/siparisler/${s.id}/onayla`, { surum: gu.surum }));
    const sip = tamam(await oku<{ surum: number; satirlar: { id: number }[] }>('mudur', `/siparisler/${s.id}`));
    const p = tamam(await yaz<{ id: number }>('planlama', `/projeler/siparisten/${s.id}/ac`, { kod: 'E2E.P3', ad: 'Deneme iptal proje', baslangic: S.bugun, bitis: S.ileri, aciklama: null }));
    const e = tamam(await yaz<{ uretimEmriId: number }>('planlama', `/rota/revizyonlar/${S.rev}/emre-kopyala`,
      { adet: MAMUL_ADET, teslim: S.ileri, projeId: p.id, siparisSatiriId: sip.satirlar[0]?.id, stoktanRezerve: false }));
    const em = tamam(await oku<{ emir: { emirNo: string; durum: string; surum: number } }>('planlama', `/adimli-emirler/${e.uretimEmriId}`)).emir;

    const red = await yaz('mudur', `/siparisler/${s.id}/iptal`, { surum: sip.surum, neden: 'müşteri vazgeçti' });
    assert.equal(red.durum, 409, JSON.stringify(red.govde));
    assert.match(red.govde.mesaj ?? '', /açık üretim emri var/);
    assert.ok(red.govde.mesaj?.includes(em.emirNo), red.govde.mesaj);
    assert.equal(tamam(await oku<{ durum: string }>('mudur', `/siparisler/${s.id}`)).durum, 'onayli');

    tamam(await yaz('planlama', `/adimli-emirler/${e.uretimEmriId}/iptal`, { surum: em.surum }));
    const iptal = tamam(await yaz<{ durum: string }>('mudur', `/siparisler/${s.id}/iptal`, { surum: sip.surum, neden: 'müşteri vazgeçti' }));
    assert.equal(iptal.durum, 'iptal');
  });

  test('16 sipariş iptali (2103-2 b): siparişten açılan projenin satıra bağlı olmayan açık emri de iptali durdurur', async () => {
    const f = tamam(await yaz<{ firma: { id: number } }>('planlama', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Proje Iptal AS', tur: 'musteri' }));
    const govde = (fiyat: string | null) => ({
      firmaId: f.firma.id, musteriSiparisNo: 'MS-DENEME-4', siparisTarihi: S.bugun, termin: S.ileri, kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: S.mm, miktar: String(MAMUL_ADET), birimFiyat: fiyat, termin: null, aciklama: null }],
    });
    const s = tamam(await yaz<{ id: number; surum: number }>('planlama', '/siparisler/ekle', govde(null)));
    const gu = tamam(await yaz<{ surum: number }>('mudur', `/siparisler/${s.id}/guncelle`, { ...govde('250'), surum: s.surum }));
    tamam(await yaz('mudur', `/siparisler/${s.id}/onayla`, { surum: gu.surum }));
    const sip = tamam(await oku<{ surum: number }>('mudur', `/siparisler/${s.id}`));
    const p = tamam(await yaz<{ id: number }>('planlama', `/projeler/siparisten/${s.id}/ac`, { kod: 'E2E.P4', ad: 'Deneme proje emri', baslangic: S.bugun, bitis: S.ileri, aciklama: null }));
    const e = tamam(await yaz<{ uretimEmriId: number }>('planlama', `/rota/revizyonlar/${S.rev}/emre-kopyala`,
      { adet: MAMUL_ADET, teslim: S.ileri, projeId: p.id, siparisSatiriId: null, stoktanRezerve: false }));
    // Projede siparişte olmayan bir parçanın emri: satır bağı yalnız test için kaldırılır, emir projede kalır.
    await vt().sorgu('UPDATE uretim_emri SET siparis_satiri_id = NULL WHERE id = $1', [e.uretimEmriId]);
    const em = tamam(await oku<AdimliEmir & { emir: { surum: number } }>('planlama', `/adimli-emirler/${e.uretimEmriId}`)).emir;
    assert.deepEqual([em.projeId, em.siparisSatiriId], [p.id, null]);

    const red = await yaz('mudur', `/siparisler/${s.id}/iptal`, { surum: sip.surum, neden: 'müşteri vazgeçti' });
    assert.equal(red.durum, 409, JSON.stringify(red.govde));
    assert.ok(red.govde.mesaj?.includes(em.emirNo), red.govde.mesaj);

    tamam(await yaz('planlama', `/adimli-emirler/${e.uretimEmriId}/iptal`, { surum: em.surum }));
    assert.equal(tamam(await yaz<{ durum: string }>('mudur', `/siparisler/${s.id}/iptal`, { surum: sip.surum, neden: 'müşteri vazgeçti' })).durum, 'iptal');
  });

  // 3868 (C Tedarik kabulü B1): fason gidiş-dönüş zinciri tek senaryoda, gerçek rollerle. Ana zincirin sayıları (plan, maliyet, iz)
  // değişmesin diye en sonda koşar ve kendi emrini açar. Fason adımlı emir rotadan değil doğrudan açılır (rotanın fason adımı
  // recete-rota/fason-siparis-3330 testinde); terminal komutlarının HTTP ucu yok (238 H3), operatör onları uretim-emirleri/disari.ts ile verir.
  // Hizmet siparişi satırı fikstürdür (satın almanın talep, teklif, onay ve sipariş yolu adım 7'de sınanır).
  test('7b fason: emir fason adımına gelir, depo gönderir, sevkiyat teslim eder, dönüş karantinaya girer, GKK serbest bırakır, son adım biter, mamul emre girer', async () => {
    const ADET = 6;
    const sahip = (): TestVeritabani['sahip'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.sahip; };
    const kullanici = async (ad: string) => {
      const k = await vt().tx((db) => kullaniciYukle(db, kisiId.get(ad) ?? 0));
      if (!k) throw new Error(`kullanıcı yok: ${ad}`);
      return k;
    };
    const operator = await kullanici('operator');

    // Fason firması ve noktası: firmayı satın alma açar, noktayı sevkiyat tanımlar; operatör firma açamaz.
    yasak(await yaz('operator', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Fason X', tur: 'tedarikci', fason: true }));
    const firma = tamam(await yaz<{ firma: { id: number; fason: boolean } }>('satinalma', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Fason Kaplama', tur: 'tedarikci', fason: true })).firma;
    assert.equal(firma.fason, true);
    tamam(await yaz('sevkiyat', '/sevkiyat/noktalar/ekle', { ad: 'Deneme fason noktasi', tur: 'fason', enlem: 40.1, boylam: 29.1, adres: null, durakSuresiDakika: 0, firmaId: firma.id }));

    const sec = tamam(await oku<{ operasyonTipleri: { id: number; kod: string }[] }>('planlama', '/rota/secenekler'));
    const tip = sec.operasyonTipleri.find((t) => t.kod === 'TRN')?.id ?? 0;
    const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak']): IsEmriGirdisi => ({
      bilesenler: [], sira, opNo: sira * 10, ad: `Deneme adim ${sira}`, operasyonTipiId: tip, kaynak,
      ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1',
      terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const planlama = await kullanici('planlama');
    const { uretimEmriId: emir, isEmriIdleri } = await vt().tx((db) => uretimEmriAc(db, planlama, {
      projeId: S.proje, malzemeNo: S.mm, adet: ADET, teslim: null, kaynakRotaRevizyonId: S.rev,
      isEmirleri: [adim(1, { tur: 'makine', id: S.mak[0] ?? 0 }), adim(2, { tur: 'fason', id: firma.id }), adim(3, { tur: 'makine', id: S.mak[1] ?? 0 })],
    }));
    const [ie1, ieFason, ie3] = isEmriIdleri as [number, number, number];

    // 1. adım: operatör yürütür, ilk parçayı kalite onaylar; girdisiz ara adımın sayımı stok yazmaz, parçayı depo istasyona girer.
    await vt().tx((db) => emirBaslat(db, operator, emir, undefined, undefined, ie1));
    await vt().tx((db) => emirSayim(db, operator, emir, { tur: 'saglam', adet: ADET }, { isEmriId: ie1 }));
    tamam(await yaz('kalite', `/kalite-merkezi/ilk-parca/${emir}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: ie1 }));
    await vt().tx((db) => emirBitir(db, operator, emir, undefined, undefined, ie1));
    const istKonum = (await vt().tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'istasyon' AND istasyon_id = $1", [S.ist[0]?.id]))?.id;
    assert.ok(istKonum, 'istasyon konumu');
    tamam(await yaz('depo', '/stok/uretim-girisi', { uretimEmriId: emir, malzemeId: S.mm, miktar: String(ADET), konumId: istKonum }));
    const bakiye = async (kosul: string, deger: string | number): Promise<number> => Number((await vt().tek<{ m: string }>(
      `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
        WHERE ${kosul} = $1 AND p.uretim_emri_id = $2`, [deger, emir]))!.m);
    assert.equal(await bakiye('k.id', istKonum), ADET);

    // Gidiş: operatör gönderemez; depo gönderir, parça firmanın Yolda konumuna geçer; sevkiyat teslim edince firmaya.
    const gidis = `/adimli-emirler/${emir}/is-emirleri/${ieFason}/fason-gidis`;
    yasak(await yaz('operator', gidis, { adet: ADET }));
    tamam(await yaz('depo', gidis, { adet: ADET }));
    assert.deepEqual([await bakiye('k.id', istKonum), await bakiye('k.kod', `YLD-${firma.id}`)], [0, ADET]);
    const isId = (await vt().tek<{ id: number }>("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1", [emir]))?.id;
    assert.ok(isId, 'gönderim teslimat işi açar');
    tamam(await yaz('sevkiyat', `/sevkiyat/isler/${isId}/durum`, { durum: 'tamamlandi', tarih: S.bugun, not: null }));
    assert.deepEqual([await bakiye('k.kod', `YLD-${firma.id}`), await bakiye('k.kod', `FSN-${firma.id}`)], [0, ADET]);

    // Dönüş: hizmet siparişi satırıyla mal kabul; dönen karantinaya karar bekliyor girer (1205), kabul konumuna girmez.
    await sahip().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HZ-E2E-', 1) ON CONFLICT (onek) DO NOTHING");
    const hizmet = (await sahip().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ('deneme-fason-h', 'hizmet', 'HZ-E2E-', 1, 'aktif', $1, $2, $2, 'alinan') RETURNING no`,
      [JSON.stringify({ id: 'deneme-fason-h', com: { ad: 'Deneme kaplama' } }), yoneticiId]))!.no;
    const [t, kl, tk, kat] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sahip().sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, 1, 'Deneme fason talebi', $2, $2, 'siparis_verildi')", [t, yoneticiId]);
    await sahip().sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [kat, hizmet]);
    await sahip().sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kaplama', $3)", [t, kl, kat]);
    await sahip().sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, para_birimi, teklif_tarihi) VALUES ($1, $2, $3, 'TRY', current_date)", [t, tk, S.tedarikci]);
    await sahip().sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sahip().sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const sipSatir = (await sahip().tek<{ id: number }>(
      "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, $4, 'adet') RETURNING id", [t, tk, kl, ADET]))!.id;
    const krn = (await vt().tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KRN-E2E'"))!.id;
    tamam(await yaz('depo', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: S.mm, miktar: String(ADET), siparisSatirId: sipSatir, fasonIsi: { isEmriId: ieFason } }] }));
    assert.deepEqual([await bakiye('k.kod', `FSN-${firma.id}`), await bakiye('k.id', krn)], [0, ADET]);
    const kalite = await vt().tek<{ m: string }>(
      "SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.konum_id = $1 AND p.uretim_emri_id = $2 AND b.kalite_durumu = 'karar_bekliyor'", [krn, emir]);
    assert.equal(Number(kalite?.m), ADET, 'dönen karar bekliyor');

    // Fasonu depo tamamlar (bütün parça döndü); GKK adımı Kalite Merkezi kararını bekler. Depo karar veremez; kalite serbest
    // bırakınca otomatik GKK adımı kendiliğinden kapanır (3809).
    tamam(await yaz('depo', `/adimli-emirler/${emir}/is-emirleri/${ieFason}/fason-tamamla`, {}));
    const gkk = `/kalite-merkezi/giris/fason/${ieFason}/karar`;
    yasak(await yaz('depo', gkk, { serbest: ADET }));
    // 3888 a: GKK kararı beklerken son adım sayılmaz (yeni giriş yazılırsa karar sonrası parça iki kez sayılır).
    const sonIst = (await vt().tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [S.mak[1]]))!.id;
    await assert.rejects(vt().tx((db) => uretimSayimiYansit(db, { uretimEmriId: emir, isEmriId: ie3, istasyonId: sonIst, kisiId: operator.id, fark: '1' })),
      /GKK kararı bekliyor; karar verilince son adımı sayın/);
    assert.deepEqual([await bakiye('k.id', krn), await bakiye('k.tur', 'istasyon')], [ADET, 0], 'reddedilen sayım iz bırakmaz');
    const karar = tamam(await yaz<{ bekleyenAdet: number; adimKapandi: boolean }>('kalite', gkk, { serbest: ADET }));
    assert.deepEqual([karar.bekleyenAdet, karar.adimKapandi], [0, true]);

    // 3871-2: adımsız sayım (iş emri yok) kabuldeki dönen parçayı almaz; yalnız son adımın sayımı alır. Artı ve eksi sayım izi bırakmaz.
    const sonIstasyon = (await vt().tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [S.mak[1]]))!.id;
    const adimsiz = (fark: string) => vt().tx((db) => uretimSayimiYansit(db, { uretimEmriId: emir, isEmriId: null, istasyonId: sonIstasyon, kisiId: operator.id, fark }));
    await adimsiz('1');
    assert.deepEqual([await bakiye('k.tur', 'kabul'), await bakiye('k.tur', 'istasyon')], [ADET, 1], 'adımsız sayım kabule dokunmaz');
    await adimsiz('-1');
    assert.deepEqual([await bakiye('k.tur', 'kabul'), await bakiye('k.tur', 'istasyon')], [ADET, 0]);

    // 3888 a (sınır): kabuldeki fason dışı parça (emrin partisinde, GKK'dan gelmeyen şartlı ve en eski bakiye) son adımda alınmaz;
    // yalnız GKK'nın bıraktığı dönüş alınır.
    const gkkBakiyesi = (await vt().tek<{ konum: number; parti: number }>(
      "SELECT b.konum_id AS konum, b.parti_id AS parti FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id WHERE k.tur = 'kabul' AND p.uretim_emri_id = $1 AND b.miktar > 0", [emir]))!;
    await sahip().sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'sartli', '1', now() - interval '1 day')", [S.mm, gkkBakiyesi.konum, gkkBakiyesi.parti]);
    const disKalan = async () => Number((await vt().tek<{ m: string }>(
      "SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE parti_id = $1 AND konum_id = $2 AND kalite_durumu = 'sartli'", [gkkBakiyesi.parti, gkkBakiyesi.konum]))!.m);

    // Son adım: operatör yürütür, emir biter; mamul partisi emre bağlı girer.
    await vt().tx((db) => emirBaslat(db, operator, emir, undefined, undefined, ie3));
    await vt().tx((db) => emirSayim(db, operator, emir, { tur: 'saglam', adet: ADET }, { isEmriId: ie3 }));
    assert.deepEqual([await disKalan(), await bakiye('k.tur', 'kabul'), await bakiye('k.tur', 'istasyon')], [1, 1, ADET], 'fason dışı parça kabulde kalır');
    await sahip().sorgu("DELETE FROM stok_bakiye WHERE parti_id = $1 AND konum_id = $2 AND kalite_durumu = 'sartli'", [gkkBakiyesi.parti, gkkBakiyesi.konum]);
    // 3888 a (geri taşı): son adımın geri alınan sayımı dönen parçayı kabule geri taşır; yeniden sayınca yine kabulden alır.
    const sonAdim = (f: string) => vt().tx((db) => uretimSayimiYansit(db, { uretimEmriId: emir, isEmriId: ie3, istasyonId: sonIstasyon, kisiId: operator.id, fark: f }));
    await sonAdim('-2');
    assert.deepEqual([await bakiye('k.tur', 'kabul'), await bakiye('k.tur', 'istasyon')], [2, ADET - 2], 'geri alma parçayı kabule taşır');
    await sonAdim('2');
    assert.deepEqual([await bakiye('k.tur', 'kabul'), await bakiye('k.tur', 'istasyon')], [0, ADET]);
    tamam(await yaz('kalite', `/kalite-merkezi/ilk-parca/${emir}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: ie3 }));
    await vt().tx((db) => emirBitir(db, operator, emir, undefined, undefined, ie3));
    const em = tamam(await oku<AdimliEmir>('mudur', `/adimli-emirler/${emir}`)).emir;
    assert.equal(em.durum, 'bitti');
    const sirali = [...em.isEmirleri].sort((x, y) => x.sira - y.sira);
    assert.deepEqual(sirali.map((x) => [x.durum, x.kaynak?.tur ?? x.ad]), [['tamam', 'makine'], ['tamam', 'fason'], ['tamam', 'GKK (otomatik)'], ['tamam', 'makine']]);
    // Mamul: girdisiz rotada son adım önce kabuldeki dönen parçadan düşer (3871 a); yeni üretim girişi yazılmaz, emrin partisinde
    // fiziksel adet kadar parça kalır ve kabul boşalır.
    const h = tamam(await oku<Liste<Hareket>>('depo', `/stok/hareketler?uretimEmriId=${emir}`)).satirlar.filter((x) => x.malzemeId === S.mm);
    // Üretim girişleri: fasona giden parçanın girişi ve geri alınan adımsız deneme sayımı; son adım yeni giriş yazmaz.
    assert.deepEqual(h.filter((x) => x.tur === 'giris' && x.girisKaynagi === 'uretim').map((x) => Number(x.miktar)).sort(), [1, ADET]);
    const partiler = tamam(await oku<Liste<Parti>>('depo', `/stok/partiler?malzemeId=${S.mm}`)).satirlar.filter((x) => x.uretimEmriId === emir);
    assert.deepEqual(partiler.map((p) => Number(p.eldeki)), [ADET], 'mamul partisi emre bağlı, çift sayım yok');
    assert.deepEqual([await bakiye('k.tur', 'kabul'), await bakiye('k.tur', 'istasyon')], [0, ADET]);
  });
});
