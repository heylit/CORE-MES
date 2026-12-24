import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AcilisCevabi, SiparisFasonu, SiparisTakibiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { IsSatiri, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, uretimGirisi } from './servis.ts';
import { testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4298: bu dosya geçiş öncesi (eski kontrol modelli) emrin davranışını sınar; yeni emir 'rota' açılır.
testAcilisKontrolModeli('eski');
export const PAROLA = 'dogru-parola-1';
export interface Cevap<T = unknown> { durum: number; govde: T }

// Aynı kurulumla koşan test dosyalarının ortağı (kendi testi yoktur). describe içinde çağrılır; kancaları kaydeder.
export function fasonIkiAdimOrtami() {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  let tipId = 0;
  let urunNo = 0;
  let sayac = 0;
  const sonSayi = (): number => sayac;
  const yeniSayi = (): number => { sayac += 1; return sayac; };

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
  const tedarikciKur = async (g: { fason: boolean; tur?: string; aktif?: boolean; ad?: string }) => {
    sayac += 1;
    return (await o().sahip.tek<{ id: number }>(
      'INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason, aktif) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [g.ad ?? `Deneme Tedarik ${sayac}`, g.tur ?? 'tedarikci', yoneticiId, g.fason, g.aktif ?? true]))!.id;
  };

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
  const emirOp = async (emirId: number, opNo = 20) => (await istek<UretimEmriIsleriCevabi>('depo', 'GET', '/stok/uretim-emri-isleri')).govde.satirlar.find((s) => s.emirId === emirId)!.operasyonlar.find((x) => x.opNo === opNo)!;
  const ozet = (l: readonly IsSatiri[]) => l.map((s) => [s.durum, s.miktar, s.eylemler.map((e) => e.anahtar)]);
  const birakFirma = (anahtar: string) => istek<{ kalemIdleri: number[]; mesaj?: string }>('depo', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima: 'firma' });
  const cikisYap = (kalemId: number, adet?: number) => istek<{ mesaj?: string }>('depo', 'POST', `/stok/depo-sevk/${String(kalemId)}/cikis`, adet === undefined ? undefined : { adet });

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
  const toplamlar = (f: SiparisFasonu) => ({ giden: f.giden, donen: f.donen, hurda: f.hurda, depoda: f.depoda, firmada: f.firmada, donmeyen: f.donmeyen });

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

  // Kurulumda dolan değerler: test dosyası before içinde okur.
  const degerler = () => ({ app, yoneticiId, denemeProjeId, urunNo });
  return {
    cerezler, kullanicilar, sonSayi, yeniSayi, o, revizyon, istek, kisiEkle, makineKur, fasonFirmaKur, adim, kullanici, ilkParcaOnay, terminal, fason, fasonluEmir,
    bakiye, tedarikciKur, hizmetSiparisi, fasonKabulu, karantina, surenEmir, emirOp, ozet, birakFirma, cikisYap, siparisFasonu, acilisFasonlari, adimaSiparis, toplamlar,
    donenliEmir, degerler,
  };
}
