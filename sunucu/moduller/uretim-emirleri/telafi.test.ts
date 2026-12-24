import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { ELLE_SECILEN_TURLER, EMIR_TURLERI, EMIR_TURU_ADLARI, ROTA_ACILABILEN_TURLER } from '#paylasilan/sozlesme/emir-turleri.ts';
import { emirTuruGovdesi, partiBolGovdesi, partilereDagitGovdesi, rotasizEmirGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { partiGovdesi } from '#paylasilan/sozlesme/siparisler.ts';
import { rotaEkleGovdesi, rotaTurleriGovdesi } from '#paylasilan/sozlesme/rota.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { partiTuruIhlali, TELAFI_ARSIV, TELAFI_IPTAL, TELAFI_PARTIDE, TELAFI_ROTASIZ, TELAFI_SMARTES, telafiEngeli, telafiFazlasi, telafiOnceligi, telafiOnerisi, TUR_TELAFI, turDegisimIhlali } from './kurallar.ts';

// 4322 a (D0): "Telafi" emir türü ve kaynak bağı. Telafi yalnız kendi açılış ucundan doğar (D1); elle seçilen hiçbir listede yoktur.
// Veriler uydurmadır (ORN- kodlu).

describe('4322 telafi türü (saf)', () => {
  test('telafi emir türlerinde ve adıyla var; elle seçilen türlerde ve rota açılabilen türlerde yok (Risk x1)', () => {
    assert.ok(EMIR_TURLERI.includes('telafi'));
    assert.equal(EMIR_TURU_ADLARI.telafi, 'Telafi');
    assert.equal((ELLE_SECILEN_TURLER as readonly string[]).includes('telafi'), false);
    assert.equal((ROTA_ACILABILEN_TURLER as readonly string[]).includes('telafi'), false);
    assert.deepEqual([...ELLE_SECILEN_TURLER], EMIR_TURLERI.filter((t) => t !== 'telafi'));
  });

  test('elle tür seçen gövdeler telafiyi reddeder: tür değiştirme, bölme, dağıtma, rotasız açılış, kalem partisi, rota türü (Risk x2, x5)', () => {
    assert.equal(emirTuruGovdesi.safeParse({ emirTuru: 'telafi', surum: 1 }).success, false);
    assert.equal(emirTuruGovdesi.safeParse({ emirTuru: 'fai', surum: 1 }).success, true);
    assert.equal(partiBolGovdesi.safeParse({ adimSira: 1, adet: 2, surum: 1, emirTuru: 'telafi' }).success, false);
    assert.equal(partilereDagitGovdesi.safeParse({ surum: 1, partiler: [{ adet: 1, emirTuru: 'telafi' }, { adet: 1 }] }).success, false);
    assert.equal(rotasizEmirGovdesi.safeParse({ malzemeNo: 1, adet: 1, teslim: null, emirTuru: 'telafi' }).success, false);
    assert.equal(partiGovdesi.safeParse({ emirTuru: 'telafi', adet: '1' }).success, false);
    assert.equal(rotaEkleGovdesi.safeParse({ emirTuru: 'telafi' }).success, false);
    assert.equal(rotaTurleriGovdesi.safeParse({ emirTurleri: ['telafi'], surum: 1 }).success, false);
  });

  test('tür değişimi telafiye ve telafiden reddedilir (Risk x5)', () => {
    const alt = { durum: 'planli' as const, arsiv: false, ustEmirId: 1, projeId: 5 };
    assert.equal(turDegisimIhlali(alt, 'telafi'), TUR_TELAFI);
    assert.equal(turDegisimIhlali({ ...alt, emirTuru: 'telafi' }, 'seri'), TUR_TELAFI);
    assert.equal(turDegisimIhlali({ ...alt, emirTuru: 'seri' }, 'fai'), null);
  });

  test('telafinin partisi ve kolu telafi kalır; türsüz parti ana emrin türünü alır (Risk n3)', () => {
    assert.equal(partiTuruIhlali('telafi', 'seri'), TUR_TELAFI);
    assert.equal(partiTuruIhlali('seri', 'telafi'), TUR_TELAFI);
    assert.equal(partiTuruIhlali('telafi', undefined), null);
    assert.equal(partiTuruIhlali('telafi', 'telafi'), null);
    assert.equal(partiTuruIhlali('seri', 'fai'), null);
  });
});

describe('4322 telafi açılışı (saf, D1)', () => {
  test('UE-TF-1: önerilen = hurda + red - fazla - önceki telafiler, eksiye inmez', () => {
    assert.equal(telafiOnerisi({ hurda: 3, red: 2, fazla: 0, onceki: 0 }), 5);
    assert.equal(telafiOnerisi({ hurda: 3, red: 2, fazla: 0, onceki: 5 }), 0);
    assert.equal(telafiOnerisi({ hurda: 3, red: 2, fazla: 1, onceki: 2 }), 2);
    assert.equal(telafiOnerisi({ hurda: 1, red: 0, fazla: 0, onceki: 4 }), 0);
  });
  test('4923: fazla üretilen yalnız biten emirde bilinir; hurdadan çok olmaz, eksik biten emirde 0', () => {
    const x = { hurda: 2, red: 1, hedef: 10 };
    assert.equal(telafiFazlasi({ ...x, bitti: false, saglam: 10 }), 0);
    assert.equal(telafiFazlasi({ ...x, bitti: true, saglam: 10 }), 3);
    assert.equal(telafiFazlasi({ ...x, bitti: true, saglam: 9 }), 2);
    assert.equal(telafiFazlasi({ ...x, bitti: true, saglam: 7 }), 0);
    assert.equal(telafiFazlasi({ ...x, bitti: true, saglam: 4 }), 0);
    assert.equal(telafiFazlasi({ ...x, bitti: true, saglam: 14 }), 3);
  });
  test('UE-TF-4: iptal, arşiv, SmartES ve rotasız kaynağa telafi açılmaz; dağıtılmış ana emir yalnız kendi eksiği varken açar; öncelik bir üst, 1 kalır', () => {
    const e = { durum: 'planli', arsiv: false, kaynakRotaRevizyonId: 7, smartesYonetiyor: false, ustKayit: false };
    assert.equal(telafiEngeli(e, 0), null);
    assert.equal(telafiEngeli({ ...e, durum: 'iptal' }, 1), TELAFI_IPTAL);
    assert.equal(telafiEngeli({ ...e, arsiv: true }, 1), TELAFI_ARSIV);
    assert.equal(telafiEngeli({ ...e, smartesYonetiyor: true }, 1), TELAFI_SMARTES);
    assert.equal(telafiEngeli({ ...e, kaynakRotaRevizyonId: null }, 1), TELAFI_ROTASIZ);
    assert.equal(telafiEngeli({ ...e, ustKayit: true }, 0), TELAFI_PARTIDE);
    assert.equal(telafiEngeli({ ...e, ustKayit: true }, 1), null);
    assert.deepEqual([4, 3, 2, 1].map(telafiOnceligi), [3, 2, 1, 1]);
  });
});

describe('4322 telafi göçü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi = 0;
  let malzeme = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const emir = async (g: { tur?: string; kaynak?: number | null } = {}): Promise<number> => (await o().sahip.tek<{ id: number }>(
    `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, emir_turu, telafi_kaynak_emir_id)
     VALUES ($1, 'P', 'Deneme', 5, $2, $3, $4, $5) RETURNING id`,
    [`ORN-TF-${randomUUID().slice(0, 8)}`, kisi, malzeme, g.tur ?? 'seri', g.kaynak ?? null]))!.id;

  before(async () => {
    ortam = await testVeritabaniKur('uretim_telafi_goc');
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orntf-1', 'mamul', 'ORN-', 1, 'aktif', '{"id":"orntf-1","com":{"ad":"Deneme"}}', $1, $1) RETURNING no`, [kisi]))!.no;
  });
  after(async () => { await ortam?.kaldir(); });

  test('telafi türü kaynakla kabul edilir; var olan türler ve kaynaksız emir değişmez', async () => {
    const kaynak = await emir();
    const t = await emir({ tur: 'telafi', kaynak });
    const satir = await o().sahip.tek<{ tur: string; kaynak: number | null }>('SELECT emir_turu AS tur, telafi_kaynak_emir_id AS kaynak FROM uretim_emri WHERE id = $1', [t]);
    assert.deepEqual(satir, { tur: 'telafi', kaynak });
    assert.equal((await o().sahip.tek<{ kaynak: number | null }>('SELECT telafi_kaynak_emir_id AS kaynak FROM uretim_emri WHERE id = $1', [kaynak]))?.kaynak, null);
  });

  test('kaynaksız telafi, olmayan kaynak emir ve listede olmayan tür reddedilir (kısıt adlarıyla)', async () => {
    await assert.rejects(emir({ tur: 'telafi' }), /uretim_emri_telafi_kaynakli/);
    await assert.rejects(emir({ tur: 'telafi', kaynak: 2147483000 }), /uretim_emri_telafi_kaynak/);
    await assert.rejects(emir({ tur: 'baska' }), /uretim_emri_emir_turu/);
  });

  test('telafi kalem partisi, rota türü ve tür değişimi kısıtlarına girmez (Risk x1, x2)', async () => {
    const kisitlar = await o().sahip.sorgu<{ ad: string; tanim: string }>(
      `SELECT conname AS ad, pg_get_constraintdef(oid) AS tanim FROM pg_constraint
        WHERE contype = 'c' AND conrelid IN ('siparisler_siparis_satiri_parti'::regclass, 'rota_tanimi_turu'::regclass, 'uretim_emirleri_tur_degisimi'::regclass)
        ORDER BY conname`);
    const turKisitlari = kisitlar.filter((k) => k.tanim.includes("'fason'"));
    assert.equal(turKisitlari.length, 4, JSON.stringify(kisitlar));
    for (const k of turKisitlari) assert.equal(k.tanim.includes('telafi'), false, k.ad);
  });
});
