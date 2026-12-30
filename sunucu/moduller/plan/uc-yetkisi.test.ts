// Uç envanteri ile yetki denemesi (kart 2273, 2325): her plan ucu kimliksiz 401, tablodaki işlemle geçer, başka her işlemle 403.
// Pilot yönetici hesabıyla koşarken yetki farkı görünmez; bu tablo "yapamayan yapamıyor mu"yu ölçer. Uç ya da işlemi değişirse kırmızıya döner.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { rolluGiris, uclarinYetkisiniDene } from '#cekirdek/test-yetki.ts';
import type { BeklenenYetkiler } from '#cekirdek/test-yetki.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTASYON_YAZMA_ISLEMLERI } from '#paylasilan/islemler.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { PLAN_ISLEMLERI } from '#paylasilan/islemler/plan.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { KAYNAK_OKUMA } from '../recete-rota/disari.ts';
import { KAYNAK_OKUMA_ISLEMLERI } from './planlama-servis.ts';
import { uclar } from './uclar.ts';

const PLAN_OKUR = { biri: ['plan.oku', 'plan.yaz'] } as const;
const PLAN_BEDELI_OKUR = { biri: ['finans.maliyet-oku', 'plan.bedel-ayari'] } as const;
const PLAN_AYARI_OKUR = { biri: ['plan.yaz', 'finans.maliyet-oku', 'plan.bedel-ayari'] } as const;
const KAYNAK_OKUR = { biri: ['sayfa.recete-rota', 'recete-rota.oku', 'recete-rota.yaz'] } as const;
// 4109 B: planlanamayan emirler Veri sağlığı sayfasındadır; planlamayı okuyan da görür.
const PLANLANABILIRLIK_OKUR = { biri: [...KAYNAK_OKUR.biri, 'plan.planlama-oku'] } as const;
const KAYIT_YAZAR = { biri: ['recete-rota.yaz', 'plan.yaz'] } as const;
// Motor yerleşimi ve uyarıları bugün bir sayfa işlemiyle (sayfa.recete-rota) açılır; plan okuma işlemi (plan.oku) bu iki uca girmez.
// Bugünkü davranış olarak belgelenir; sayfa işleminden veri işlemine geçiş canlı sonrası ayrı kartla yapılır (2320, Güvenlik). O kart
// yetkiyi değiştirince bu iki satır da değişir.
const MOTOR_GORUNUMU_OKUR = { biri: ['sayfa.recete-rota', 'plan.yaz'] } as const;

const BEKLENEN: BeklenenYetkiler = {
  'GET /plan': PLAN_OKUR,
  'GET /plan/motor-yerlesimi': MOTOR_GORUNUMU_OKUR,
  'GET /plan/motor-uyarilari': MOTOR_GORUNUMU_OKUR,
  'GET /plan/canli-yerlesim': PLAN_OKUR,
  'GET /plan/canliya-alma-gecmisi': PLAN_OKUR,
  'GET /plan/senaryolar/:id/canliya-al-onizlemesi': { biri: ['plan.yaz', 'plan.canliya-al'] },
  'GET /plan/veri-sagligi': { biri: ['plan.oku', 'plan.yaz', 'plan.planlama-oku'] } as const,
  'GET /plan/takim-omurleri': { biri: ['sayfa.istasyonlar', ...ISTASYON_YAZMA_ISLEMLERI] } as const,
  'GET /plan/plan-sagligi': 'plan.planlama-oku',
  'GET /plan/analiz': 'plan.planlama-oku',
  'GET /plan/urun-kapasitesi': 'plan.planlama-oku',
  // Uç kapısı plan.yaz; işleyici siparişleri ve üretim emirlerini görme yetkisini de arar. İki aşamalı: aşağıdaki ayrı testte.
  'POST /plan/urun-kapasitesi/plan-adedi': 'plan.yaz',
  // Ölçü ekranı sağlık ayrıntısı gibi okunur (4625; Risk plan bakışı 3: yeni işlem yok).
  'GET /plan/olcu/zamaninda': 'saglik.ayrinti-oku',
  'GET /plan/mrp-ihtiyaci': 'plan.planlama-oku',
  'GET /plan/uretim-emirleri/:id/mrp': 'plan.planlama-oku',
  'GET /plan/grup-saat-maliyetleri': 'finans.maliyet-oku',
  'GET /plan/mesai-maliyeti': 'finans.maliyet-oku',
  'GET /plan/mesai-saat-degerleri': 'finans.maliyet-oku',
  'GET /plan/mesai-grup-sirasi': 'plan.planlama-oku',
  'GET /plan/surum': 'oturum',
  'GET /plan/menu-sayaclari': 'oturum',
  'POST /plan/yerlestir': 'plan.yaz',
  'POST /plan/is-emirleri/:id/tasi': 'plan.yaz',
  'POST /plan/is-emirleri/:id/kaldir': 'plan.yaz',
  'POST /plan/kilitli-adimlari-kaydir': 'plan.kilitle',
  'POST /plan/planlama-calismasi/gonderme-onizlemesi': 'plan.yaz',
  'POST /plan/is-emirleri/:id/kilitle': 'plan.kilitle',
  'POST /plan/is-emirleri/:id/kilidi-ac': 'plan.kilitle',
  'POST /plan/is-emirleri/:id/dondurmayi-kaldir': 'plan.kilitle',
  'POST /plan/kuyruk/sirala': 'plan.yaz',
  'POST /plan/kuyruk/plan-sirasina-don': 'plan.yaz',
  'GET /plan/onizle': { biri: ['rota.emre-kopyala', 'plan.yaz'] } as const,
  'POST /plan/dondur': 'plan.kilitle',
  'POST /plan/dondurmayi-kaldir': 'plan.kilitle',
  'POST /plan/elle-siralari-sil': 'plan.yaz',
  'POST /plan/ayar': 'plan.yaz',
  'GET /plan/bedel-ayari': PLAN_AYARI_OKUR,
  'POST /plan/bedel-ayari': 'plan.bedel-ayari',
  'GET /plan/motor-ayarlari': { biri: ['plan.oku', 'plan.yaz', 'plan.planlama-oku', 'plan.motor-ayari'] } as const,
  'POST /plan/motor-ayarlari': 'plan.motor-ayari',
  'GET /plan/sistem-ayarlari': 'plan.planlama-oku',
  'POST /plan/sistem-ayarlari/:anahtar/degistir': { biri: ['plan.sistem-ayari', 'ayarlar.yaz'] } as const,
  'POST /plan/senaryolar/:id/motor-ayari-guncelle': 'plan.yaz',
  'POST /plan/senaryolar/:id/motor-kurali': 'plan.yaz',
  'GET /plan/siparisler/:id/carpan': PLAN_BEDELI_OKUR,
  'POST /plan/kuyruklari-yaz': 'plan.yaz',
  'GET /plan/senaryolar': PLAN_OKUR,
  'POST /plan/senaryolar': 'plan.studyo',
  'POST /plan/senaryolar/:id/cogalt': 'plan.studyo',
  'POST /plan/senaryolar/:id/bilgi': 'plan.studyo',
  'POST /plan/senaryolar/:id/degisiklikler/:degisiklikId/kaldir': 'plan.studyo',
  'POST /plan/senaryolar/:id/degisiklikleri-at': 'plan.studyo',
  'POST /plan/senaryolar/:id/canliyi-al': 'plan.studyo',
  'POST /plan/senaryolar/:id/hizli': 'plan.studyo',
  'POST /plan/senaryolar/:id/onaya-gonder': 'plan.studyo',
  'POST /plan/senaryolar/:id/onaydan-cek': 'plan.studyo',
  'POST /plan/senaryolar/:id/geri-gonder': 'plan.canliya-al',
  'POST /plan/senaryolar/:id/canliya-al': 'plan.canliya-al',
  'GET /plan/musteri-secenekleri': 'plan.canliya-al',
  'POST /plan/senaryolar/:id/ek-mesai': 'plan.yaz',
  'POST /plan/senaryolar/:id/vazgec': 'plan.studyo',
  'GET /plan/planlama-kaynagi': KAYNAK_OKUR,
  'GET /plan/planlanabilirlik': PLANLANABILIRLIK_OKUR,
  'GET /plan/adim-nedenleri': PLANLANABILIRLIK_OKUR,
  'GET /plan/planlanabilirlik/rotalar': PLANLANABILIRLIK_OKUR,
  'GET /plan/planlama-kapasitesi': KAYNAK_OKUR,
  'GET /plan/satin-alma-eki': KAYNAK_OKUR,
  'GET /plan/malzeme-kalani': { biri: [...KAYNAK_OKUR.biri, 'satin-alma.oku', 'satin-alma.yaz', 'plan.planlama-oku'] } as const,
  'GET /plan/planlama-kayitlari': KAYNAK_OKUR,
  // Uç iki işlemden birini ister; çalışma anahtarına plan.yaz, ötekilere recete-rota.yaz gerektiğini servis ayırır
  // (planlama-kaydi-yetki.test.ts).
  'POST /plan/planlama-kayitlari/yaz': KAYIT_YAZAR,
  'POST /plan/planlama-kayitlari/sil': KAYIT_YAZAR,
  'GET /plan/degisiklik-defteri': 'plan.planlama-oku',
  'GET /plan/planlama-calismasi': 'plan.planlama-oku',
  'POST /plan/planlama-calismasi/olustur': 'plan.yaz',
  // 2316: çalışmayı şu an kimin düzenlediği; yalnız okur, planlama sayfasını gören okur.
  'GET /plan/planlama-calismasi/duzenleyen': 'plan.planlama-oku',
  'GET /plan/planlama-calismasi/satin-alma': { biri: ['satin-alma.oku', 'satin-alma.yaz', 'plan.planlama-oku'] } as const,
  // Uç kapısı plan.planlama-oku; işleyici canlı planı okuma yetkisini (GET /plan'ınki) ayrıca arar (506 a). İki aşamalı olduğundan
  // envanter denemesinin dışında, aşağıdaki ayrı testte denenir.
  'GET /plan/planlama-calismasi/canli-farki': 'plan.planlama-oku',
  // 4236 K4: canli-farki gibi iki aşamalı.
  'GET /plan/planlama-calismasi/dunku-plan': 'plan.planlama-oku',
  'GET /plan/projeler/:projeId/plan-gerceklesen': { biri: ['sayfa.projeler', 'projeler.oku'] } as const,
  'GET /plan/planlama-calismasi/taban-ve-canli': PLAN_OKUR,
  'POST /plan/planlama-calismasi/taslak-yaz': 'plan.yaz',
  // 3308-5 a: tek komut; plan stüdyosu (ve onay kuralları) işleyicide, taslak-yaz ve onay adımlarının kendisinde aranır.
  'POST /plan/planlama-calismasi/onaya-gonder': 'plan.yaz',
  'POST /plan/planlama-calismasi/canliya-al': 'plan.canliya-al',
  // Uç recete-rota.yaz ister; taslağı okuma yetkisi (plan okuma) işleyicide ayrıca aranır.
  'POST /plan/planlama-calismasi/taslaktan-yaz': 'recete-rota.yaz',
  'POST /plan/planlama-calismasi/geri-al': 'recete-rota.yaz',
  'POST /plan/planlama-calismasi/is-tasi': 'plan.yaz',
  'POST /plan/planlama-calismasi/isleri-kaydir': 'plan.yaz',
  'GET /plan/planlama-calismasi/is-tasi-onizlemesi': 'plan.yaz',
  'POST /plan/planlama-calismasi/plana-al': 'plan.yaz',
  'GET /plan/planlama-calismasi/plana-al-onizlemesi': 'plan.yaz',
  'POST /plan/planlama-calismasi/olay-ekle': 'plan.yaz',
  'POST /plan/planlama-calismasi/ek-mesai-ekle': 'plan.yaz',
  // 3282 1d: kişinin taslağı; satır yalnız çağıranın kimliğiyle okunur ve yazılır.
  'GET /plan/taslagim': 'plan.yaz',
  'POST /plan/taslagim/komut': 'plan.yaz',
  'POST /plan/taslagim/geri-al': 'plan.yaz',
  'POST /plan/taslagim/vazgec': 'plan.yaz',
  'POST /plan/taslagim/uygula': 'plan.yaz',
  'POST /plan/taslagim/secim': 'plan.yaz',
  'POST /plan/taslagim/degerlendirme': 'plan.yaz',
  'POST /plan/taslagim/diz': 'plan.yaz',
  // Değerlendirme ve yıllık çözüm kayıt yazmaz; planlama sayfasını gören başlatır.
  'POST /plan/planlama-degerlendirmesi': 'plan.planlama-oku',
  'GET /plan/planlama-degerlendirmesi/:is': 'plan.planlama-oku',
  'POST /plan/yillik-plan/coz': 'plan.planlama-oku',
  'GET /plan/yillik-plan/coz/:is': 'plan.planlama-oku',
};

const CANLI_FARKI = '/plan/planlama-calismasi/canli-farki';
const DUNKU_PLAN = '/plan/planlama-calismasi/dunku-plan';
const PLAN_ADEDI = '/plan/urun-kapasitesi/plan-adedi';
const IKI_ASAMALI: readonly string[] = [CANLI_FARKI, DUNKU_PLAN, PLAN_ADEDI];
const BEKLENEN_TEK_ASAMALI: BeklenenYetkiler = Object.fromEntries(Object.entries(BEKLENEN).filter(([ad]) => !IKI_ASAMALI.some((y) => ad.endsWith(` ${y}`))));

describe('plan uç yetkileri (gerçek giriş, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;

  before(async () => {
    ortam = await testVeritabaniKur('plan_yetki');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
  });

  after(async () => {
    await app.close();
    await ortam.kaldir();
  });

  test('her uç tablodaki işlemi ister; kimliksiz 401, başka işlem 403, doğru işlem geçer', async () => {
    const sapmalar = await uclarinYetkisiniDene({
      uygulama: app, uclar: uclar.filter((u) => !IKI_ASAMALI.includes(u.yol)), beklenen: BEKLENEN_TEK_ASAMALI, islemler: PLAN_ISLEMLERI,
      cerezAl: rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur }),
    });
    assert.deepEqual(sapmalar, []);
  });

  // 3725: planlama çalışmasının cevabındaki kaynak dilimi bu işlemlerle verilir; ayrı kaynak ucunun kapısıyla aynı kalmalı.
  test('planlama açılışının kaynak dilimi kaynak uçlarının işlemleriyle verilir', () => {
    assert.deepEqual([...KAYNAK_OKUMA_ISLEMLERI], [...KAYNAK_OKUR.biri]);
    assert.deepEqual(BEKLENEN['GET /plan/planlama-kaynagi'], KAYNAK_OKUR);
  });

  test('canlı farkı: kapı plan.planlama-oku, işleyici plan okumayı da ister', async () => {
    assert.equal(uclar.filter((u) => u.yol === CANLI_FARKI).length, 1);
    const cerezAl = rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur });
    const durum = async (islemler: readonly string[] | null): Promise<number> => (await app.inject({
      method: 'GET', url: `/api${CANLI_FARKI}`, headers: islemler === null ? {} : { cookie: await cerezAl(islemler) },
    })).statusCode;
    assert.equal(await durum(null), 401);
    for (const islem of PLAN_ISLEMLERI) assert.equal(await durum([islem]), 403, islem);
    assert.notEqual(await durum(['plan.planlama-oku', 'plan.oku']), 403);
    assert.notEqual(await durum(['plan.planlama-oku', 'plan.yaz']), 403);
    assert.equal(await durum(['plan.oku', 'plan.yaz', 'plan.kilitle', 'plan.studyo']), 403);
  });

  test('dünkü plan (4236 K4): kapı plan.planlama-oku, işleyici plan okumayı da ister', async () => {
    assert.equal(uclar.filter((u) => u.yol === DUNKU_PLAN).length, 1);
    const cerezAl = rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur });
    const url = `/api${DUNKU_PLAN}?an=${encodeURIComponent('2026-12-05T17:00:00+03:00')}`;
    const durum = async (islemler: readonly string[] | null): Promise<number> => (await app.inject({
      method: 'GET', url, headers: islemler === null ? {} : { cookie: await cerezAl(islemler) },
    })).statusCode;
    assert.equal(await durum(null), 401);
    for (const islem of PLAN_ISLEMLERI) assert.equal(await durum([islem]), 403, islem);
    assert.equal(await durum(['plan.planlama-oku', 'plan.oku']), 200);
    assert.equal(await durum(['plan.planlama-oku', 'plan.yaz']), 200);
    assert.equal(await durum(['plan.oku', 'plan.yaz', 'plan.kilitle', 'plan.studyo']), 403);
  });

  test('ürün plan adedi (5548 D2): kapı plan.yaz, işleyici sipariş ve emir okumayı da ister', async () => {
    assert.equal(uclar.filter((u) => u.yol === PLAN_ADEDI).length, 1);
    const cerezAl = rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur });
    const durum = async (islemler: readonly string[] | null): Promise<number> => (await app.inject({
      method: 'POST', url: `/api${PLAN_ADEDI}`, payload: { malzemeNo: 999_999, surum: null, aylar: [{ ay: '2090-01', adet: 1, gelen: 0 }] },
      headers: { [ISTEK_KIMLIGI_BASLIGI]: randomUUID(), ...(islemler === null ? {} : { cookie: await cerezAl(islemler) }) },
    })).statusCode;
    assert.equal(await durum(null), 401);
    for (const islem of PLAN_ISLEMLERI) assert.equal(await durum([islem]), 403, islem);
    // plan.yaz emirleri okumaya zaten yeter (KAYNAK_OKUMA.emir); eksik kalan sipariş okumasıdır.
    assert.ok((KAYNAK_OKUMA.emir as readonly string[]).includes('plan.yaz') || (KAYNAK_OKUMA.emir as readonly string[]).includes('siparisler.oku'));
    assert.equal(await durum(['siparisler.oku', ...KAYNAK_OKUMA.emir.filter((x) => x !== 'plan.yaz')]), 403);
    assert.equal(await durum(['plan.yaz', 'siparisler.oku']), 400, 'yetki geçti, uzak ay reddedildi');
  });
});
