import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';
import { bilinenAcik, type BilinenAcik } from './bilinen-aciklar.ts';
import { BOZMALAR, bozulmus } from './bozmalar.ts';
import { diziCoz, kayitliDiziler } from './diziler.ts';
import type { Durum } from './durum.ts';
import { DEPO_ISLEMLERI } from './depo-islemleri.ts';
import { ISLEMLER, kardesiBekleyenEksi, sayilmadanBiten, adimIstegi } from './islemler.ts';
import { beklenenFark, yeriDegisen } from './karsilik.ts';
import { kopyaVtAc } from './kopya.ts';
import { sunucuHatasiMi } from './kosucu.ts';
import { durumOzeti, ozetFarki } from './ozet.ts';
import type { KIPLER} from './sinir-degerler.ts';
import { disarida, govdeKur } from './sinir-degerler.ts';
import { ALIS_ISLEMLERI } from './alis-islemleri.ts';
import { alisDizisiIslemleri } from './alis-dunyasi.ts';
import { LOT_ISLEMLERI, lotuSec } from './lot-islemleri.ts';
import { dunyaIslemleri, dunyaListesi } from './dunyalar.ts';
import { acilisAdimi, lotDizisiIslemleri, lotTohumununIslemleri, lotUreticisi, ortadaAcilirMi } from './lot-dizisi.ts';
import { FINANS_ISLEMLERI, oncekiAy } from './finans-islemleri.ts';
import { finansDizisiIslemleri } from './finans-dunyasi.ts';
import { PLAN_ISLEMLERI } from './plan-islemleri.ts';
import { planDizisiIslemleri } from './plan-dunyasi.ts';
import { sevkDizisiIslemleri } from './sevk-dunyasi.ts';
import { SEVK_ISLEMLERI } from './sevk-islemleri.ts';
import { denemeler, sinavTohumlari } from './sinav.ts';
import { sunucuOrtami } from './sunucu.ts';
import { yazmaUclari } from './uc-listesi.ts';
import { tohumunIslemleri, ureticiAc } from './uretici.ts';

const KOK = fileURLToPath(new URL('../../../', import.meta.url));
const ORTAM = { TMIV2_ORTAM: 'test', TMIV2_PG_HOST: '127.0.0.1', TMIV2_PG_DATABASE: 'tmiv2_robot' };

const is = (id: number, opNo: number, ek: Partial<Durum['emirler'][number]['isler'][number]> = {}): Durum['emirler'][number]['isler'][number] =>
  ({ id, opNo, sira: opNo / 10, durum: 'bekliyor', surum: 1, istasyonId: opNo, makineKod: 'M1', istasyonKod: `IST-${String(opNo)}`, fasonFirmaId: null, saglam: 0, islenen: 0, giden: 0, tur: 'rota', yayinda: true, kabul: 0, hataliRolu: null, ...ek });
const durum = (): Durum => ({
  emirler: [
    { id: 1, no: 'E1', adet: 10, durum: 'basladi', surum: 1, ustId: null, birlestigiId: null, isler: [is(11, 10, { durum: 'calisiyor', saglam: 4, islenen: 6 }), is(12, 20)] },
    { id: 2, no: 'E2', adet: 8, durum: 'planli', surum: 1, ustId: null, birlestigiId: null, isler: [is(21, 10), is(22, 20)] },
  ],
  bakiyeler: [{ malzemeId: 1, tur: 'hammadde', konumId: 5, konumTur: 'istasyon', istasyonId: 10, partiId: 7, statuId: 100, kalite: 'serbest', miktar: 10, yolda: 0, sahipler: [{ emirId: 1, miktar: 10 }], borclular: [] }],
  konumlar: [{ id: 5, tur: 'istasyon', istasyonId: 10 }, { id: 6, tur: 'istasyon', istasyonId: 20 }],
  yoldakiler: [], teslimAlinanlar: [], hatalilar: [], hareketler: [], sayimlar: [], sayimFarklari: [], rezerveler: [], statuler: [{ id: 100, opNo: 10 }], kartlar: [], bekleyenler: [], sevkler: [],
  fasonGidisleri: [], fasonKontrolleri: [], satisSatirlari: [], alisSatirlari: [], alisOnerileri: [], gelenMallar: [], planIsleri: [], plansizIsler: [], tezgahlar: [], taslaklar: [], istekler: [], araba: [], finans: null, noktaId: null, fasoncular: [3], hammaddeNo: 1, mamulNo: 2,
});
function diziUret(tohum: number, n: number): string {
  const u = ureticiAc(tohum);
  let sira = 0;
  return JSON.stringify(Array.from({ length: n }, () => u.sonraki({ d: durum(), kimlik: (ad) => `bnz-${ad}-${String(sira += 1)}`, bugun: '2026-12-23' })));
}

describe('Zorlama üreticisi', () => {
  test('aynı tohum aynı kayıtta aynı adımı ve aynı gövdeyi üretir, başka tohum başkasını (T5)', () => {
    assert.equal(diziUret(7, 40), diziUret(7, 40));
    assert.notEqual(diziUret(7, 40), diziUret(8, 40));
  });

  test('üç tohumdan birinde hiçbir işlem kural susturmaz, birinde elle stok işlemi yoktur', () => {
    assert.ok(tohumunIslemleri(3).some((i) => i.elle === true));
    assert.ok(tohumunIslemleri(4).every((i) => i.elle !== true) && tohumunIslemleri(4).some((i) => i.susturur !== undefined));
    assert.ok(tohumunIslemleri(5).every((i) => i.susturur === undefined));
  });

  test('sağlam sayım, işlenenden kalanı aşmaz', () => {
    const say = ISLEMLER.find((i) => i.ad === 'say-saglam');
    const d = durum();
    const govde = say?.istek({ d, kimlik: (x) => x, bugun: '2026-12-23' }, [0, 0, 0, 0])?.govde as { satirlar: { delta: number }[] };
    assert.equal(govde.satirlar[0]?.delta, 4, '10 adetten 6 işlendi (4 sağlam, 2 hurda ya da hatalı)');
  });

  test('birleşen kolun çıkardığı parça sonraki adımda birleştiği emrin sayacağı adede girer', () => {
    const say = ISLEMLER.find((i) => i.ad === 'say-saglam');
    const d = durum();
    d.emirler = [
      { id: 1, no: 'E1', adet: 10, durum: 'basladi', surum: 1, ustId: null, birlestigiId: null, isler: [is(12, 20, { durum: 'tamam', saglam: 5, islenen: 5 }), is(13, 30, { durum: 'calisiyor' })] },
      { id: 3, no: 'E1/1', adet: 5, durum: 'iptal', surum: 1, ustId: 1, birlestigiId: 1, isler: [is(32, 20, { durum: 'tamam', saglam: 5, islenen: 5 })] },
    ];
    const govde = say?.istek({ d, kimlik: (x) => x, bugun: '2026-12-23' }, [0, 0, 0, 0])?.govde as { satirlar: { delta: number }[] };
    assert.equal(govde.satirlar[0]?.delta, 10);
  });

  test('birleşen kolun aynı adımda işlediği parça yeniden sayılmaz', () => {
    const say = ISLEMLER.find((i) => i.ad === 'say-saglam');
    const d = durum();
    d.emirler = [
      { id: 1, no: 'E1', adet: 10, durum: 'basladi', surum: 1, ustId: null, birlestigiId: null, isler: [is(11, 10, { durum: 'calisiyor' })] },
      { id: 3, no: 'E1/1', adet: 4, durum: 'iptal', surum: 1, ustId: 1, birlestigiId: 1, isler: [is(31, 10, { durum: 'tamam', saglam: 4, islenen: 4 })] },
    ];
    const govde = say?.istek({ d, kimlik: (x) => x, bugun: '2026-12-23' }, [0, 0, 0, 0])?.govde as { satirlar: { delta: number }[] };
    assert.equal(govde.satirlar[0]?.delta, 6);
  });

  test('önceki adımı kendisi yapan kolun saydığı, üst işin sayacağından düşmez; o adımı üst işten alan kolunki düşer', () => {
    const say = ISLEMLER.find((i) => i.ad === 'say-saglam');
    const ustunSayacagi = (kolIsleri: ReturnType<typeof is>[]): number | undefined => {
      const d = durum();
      d.emirler = [
        { id: 1, no: 'E1', adet: 5, durum: 'basladi', surum: 1, ustId: null, birlestigiId: null, isler: [is(12, 20, { durum: 'tamam', saglam: 5, islenen: 5 }), is(13, 30, { durum: 'calisiyor' })] },
        { id: 3, no: 'E1/1', adet: 3, durum: 'bitti', surum: 1, ustId: 1, birlestigiId: null, isler: kolIsleri },
      ];
      return (say?.istek({ d, kimlik: (x) => x, bugun: '2026-12-31' }, [0, 0, 0, 0])?.govde as { satirlar: { delta: number }[] }).satirlar[0]?.delta;
    };
    const biten = { durum: 'tamam', saglam: 3, islenen: 3 };
    assert.equal(ustunSayacagi([is(32, 20, biten), is(33, 30, biten)]), 5);
    assert.equal(ustunSayacagi([is(33, 30, biten)]), 2);
  });

  test('payından çok sayan kolun eksisi, üst iş operasyonu bitirene kadar açıklanır; toplam çıkanı aşarsa açıklanmaz (5785)', () => {
    const eksi = (ust: Partial<ReturnType<typeof is>>, kolSaydigi: number): boolean => {
      const d = durum();
      d.emirler = [
        { id: 1, no: 'E1', adet: 9, durum: 'basladi', surum: 1, ustId: null, birlestigiId: null, isler: [is(11, 10, { durum: 'tamam', saglam: 10, islenen: 10 }), is(12, 20, ust)] },
        { id: 3, no: 'E1/1', adet: 1, durum: 'basladi', surum: 1, ustId: 1, birlestigiId: null, isler: [is(32, 20, { durum: 'calisiyor', saglam: kolSaydigi, islenen: kolSaydigi })] },
      ];
      return kardesiBekleyenEksi(d, 3, 100);
    };
    assert.deepEqual([eksi({}, 2), eksi({}, 1), eksi({ durum: 'tamam', saglam: 8, islenen: 8 }, 2), eksi({ durum: 'calisiyor', saglam: 9, islenen: 9 }, 2)], [true, false, false, false]);
  });

  test('biten emirde sayılmayan parça emir başına, operasyonların en çoğuyla söylenir; süren emirde söylenmez', () => {
    const d = durum();
    const e = { id: 1, no: 'E1', adet: 10, durum: 'bitti', surum: 1, ustId: null, birlestigiId: null, isler: [is(11, 10, { durum: 'tamam', saglam: 10, islenen: 10 }), is(12, 20, { durum: 'tamam', saglam: 7, islenen: 7 })] };
    d.emirler = [e];
    assert.deepEqual([...sayilmadanBiten(d)], [['E1', 3]]);
    d.emirler = [{ ...e, durum: 'basladi' }];
    assert.deepEqual([...sayilmadanBiten(d)], []);
  });

  test('ağırlığı 0 olan işlem rastgele dizide çekilmez', () => {
    const sifir = ISLEMLER.filter((i) => i.agirlik === 0).map((i) => i.ad);
    assert.ok(sifir.length > 0);
    for (let t = 0; t < 30; t += 1) assert.equal(sifir.some((ad) => diziUret(t, 40).includes(`"${ad}"`)), false);
  });

  test('hatalı parçanın kontrol adımı sonraki adımın öncülü değildir; kabul edilen parça çıkandan sayılır, tekrar adımı öncül kalır', () => {
    const say = ISLEMLER.find((i) => i.ad === 'say-saglam');
    const delta = (...isler: Durum['emirler'][number]['isler']): number | undefined => {
      const d = durum();
      d.emirler = [{ id: 1, no: 'E1', adet: 10, durum: 'basladi', surum: 1, ustId: null, birlestigiId: null, isler: [...isler, is(13, 20, { sira: 9, durum: 'calisiyor' })] }];
      return (say?.istek({ d, kimlik: (x) => x, bugun: '2026-12-23' }, [0, 0, 0, 0])?.govde as { satirlar: { delta: number }[] }).satirlar[0]?.delta;
    };
    const kontrol = is(12, 11, { sira: 2, tur: 'ek', durum: 'tamam', saglam: 1, islenen: 1, hataliRolu: 'karar' });
    assert.equal(delta(is(11, 10, { durum: 'tamam', saglam: 6, islenen: 10, kabul: 3 }), kontrol), 9);
    assert.equal(delta(is(11, 10, { durum: 'tamam', saglam: 0, islenen: 10 }), kontrol, is(14, 10, { sira: 3, durum: 'tamam', saglam: 7, islenen: 7, hataliRolu: 'tekrar' })), 7);
  });

  test('işlemlerin ve gövdelerin ucu bugünkü yazma uçları arasındadır', async () => {
    const uclar = new Set((await yazmaUclari(KOK)).map((u) => `${u.yontem} ${u.yol}`));
    assert.ok(uclar.size > 1000, `yalnız ${String(uclar.size)} uç bulundu`);
    assert.deepEqual([...ISLEMLER, ...SEVK_ISLEMLERI, ...ALIS_ISLEMLERI, ...PLAN_ISLEMLERI, ...FINANS_ISLEMLERI, ...DEPO_ISLEMLERI, ...LOT_ISLEMLERI].map((i) => i.uc).filter((u) => !uclar.has(u)), []);
  });
});

describe('Zorlamanın sınırları', () => {
  test('canlı, boş ortam ve asıl veritabanında bağlanmadan durur (T6)', async () => {
    for (const env of [{ ...ORTAM, TMIV2_ORTAM: 'canli' }, { ...ORTAM, TMIV2_ORTAM: '' }, { ...ORTAM, TMIV2_ORTAM: undefined }]) await assert.rejects(kopyaVtAc(env), /canlı olmayan ortamda/);
    await assert.rejects(kopyaVtAc({ ...ORTAM, TMIV2_PG_DATABASE: 'tmiv2' }), /kendi veritabanında/);
    await assert.rejects(kopyaVtAc({ ...ORTAM, TMIV2_PG_HOST: '10.0.0.5' }), /bu makinedeki/);
    await assert.rejects(kopyaVtAc(ORTAM), /TMIV2_ROBOT_VT_KURUCU_PAROLASI yok/);
  });

  test('sınanan sunucu kurucu ve göç parolasını görmez', () => {
    const o = sunucuOrtami({ ...ORTAM, TMIV2_PG_USER: 'u', TMIV2_PG_GOC_PASSWORD: 'g', TMIV2_ROBOT_VT_KURUCU_PAROLASI: 'k' });
    assert.equal(o['TMIV2_PG_USER'], 'u');
    assert.equal(Object.values(o).some((x) => x === 'g' || x === 'k'), false);
  });

  test('süreci, oturumu ve dış sistemi yöneten uçlar sınır denemesinin dışındadır', () => {
    for (const y of ['/sunucu-sureci/yeniden-baslat', '/yedekler/al', '/oturum/cikis', '/kisiler/:id/parola', '/logo/giden/yeniden-gonder', '/smartes/gecis/degistir']) assert.notEqual(disarida(y), null, y);
    for (const y of ['/stok/tasima', '/kisi-yetkinlikleri/kaydet', '/uretim-emirleri/:id/hatali']) assert.equal(disarida(y), null, y);
  });
});

describe('Sınır değerler', () => {
  const sema = { type: 'object', required: ['adet', 'ad'], properties: { adet: { type: 'integer', minimum: 1, maximum: 50 }, ad: { type: 'string', minLength: 1, maxLength: 5 }, not: { anyOf: [{ type: 'string' }, { type: 'null' }] }, satirlar: { type: 'array', items: { type: 'object', required: ['n'], properties: { n: { type: 'integer', minimum: 0 } } } } } };
  const g = (kip: (typeof KIPLER)[number]) => govdeKur(sema, { kip, kimlikler: {}, sira: 0 }) as Record<string, unknown>;
  test('en az, en çok ve bir eksiği', () => {
    assert.equal(g('en-az')['adet'], 1);
    assert.equal(g('en-cok')['adet'], 50);
    assert.equal(g('sinir-disi')['adet'], 0);
    assert.equal(String(g('en-cok')['ad']).length, 5);
    assert.equal(String(g('sinir-disi')['ad']).length, 6);
  });
  test('boş kip yalnız zorunlu alanları gönderir', () => { assert.deepEqual(Object.keys(g('bos')).sort(), ['ad', 'adet']); });
  test('bilinen kimlik alanı kayıttan doldurulur', () => {
    assert.deepEqual(govdeKur({ type: 'object', required: ['uretimEmriId'], properties: { uretimEmriId: { type: 'integer' } } }, { kip: 'bos', kimlikler: { uretimemriid: [42] }, sira: 3 }), { uretimEmriId: 42 });
  });
});

describe('Sevk dizileri', () => {
  const sevkte = (): Durum => ({
    ...durum(),
    satisSatirlari: [{ siparisId: 1, satirId: 1, durum: 'onayli', surum: 3, miktar: 10 }, { siparisId: 2, satirId: 2, durum: 'iptal', surum: 1, miktar: 10 }],
    bekleyenler: [
      { id: 1, emirId: 1, isId: null, serbest: true, depoda: false, adet: 4, satisSatiriId: 1 }, { id: 2, emirId: 2, isId: null, serbest: true, depoda: false, adet: 4, satisSatiriId: 2 },
      { id: 3, emirId: 1, isId: 30, serbest: true, depoda: false, adet: 6, satisSatiriId: 1 }, { id: 4, emirId: 1, isId: 40, serbest: true, depoda: false, adet: 6, satisSatiriId: 1 },
    ],
    sevkler: [{ id: 30, durum: 'havuzda', tetikli: true }, { id: 40, durum: 'havuzda', tetikli: false }], noktaId: 1,
  });
  const yollar = (ad: string, d: Durum): Set<string | undefined> => {
    const i = sevkDizisiIslemleri().find((x) => x.ad === ad);
    return new Set([0, 1, 2, 3].map((n) => i?.istek({ d, kimlik: (x) => x, bugun: '2026-12-23' }, [n, 0, 1, 1])?.yol));
  };
  test('sırası gelen kayıt seçilir: onaylı siparişin kalemi işe çevrilir, yola çıkarılan kalem depodan çıkar', () => {
    assert.deepEqual([...yollar('sevk-isi-ac', sevkte())], ['/api/sevkiyat/bekleyenler/1/ise-cevir']);
    assert.deepEqual([...yollar('depo-cikisi', sevkte())], ['/api/stok/depo-sevk/3/cikis']);
  });
  test('yazılmış adım yinelenirken dizinin seçtiği kayda düşer', () => {
    const b = { d: sevkte(), kimlik: (x: string) => x, bugun: '2026-12-23' };
    for (const tohum of [1, 2, 3, 4, 5]) {
      const u = ureticiAc(tohum, sevkDizisiIslemleri());
      for (let i = 0; i < 40; i += 1) {
        const x = u.sonraki(b);
        assert.ok(x);
        const y = adimIstegi(b, x.adim, sevkDizisiIslemleri());
        assert.deepEqual([y?.yol, y?.govde], [x.istek.yol, x.istek.govde], x.adim.islem);
      }
    }
    assert.throws(() => adimIstegi(b, { islem: 'plana-al', secim: [0, 0, 0, 0] }, ISLEMLER), /listesinde yok/);
  });
  test('üretim, sevk, alış, plan ve finans listelerinde aynı ad iki kez geçmez', () => {
    const adlar = [...ISLEMLER, ...SEVK_ISLEMLERI, ...ALIS_ISLEMLERI, ...PLAN_ISLEMLERI, ...FINANS_ISLEMLERI, ...DEPO_ISLEMLERI, ...LOT_ISLEMLERI].map((i) => i.ad);
    assert.equal(new Set(adlar).size, adlar.length);
  });
  test('onay isteyen sevk, kişinin gördüğü fazlayı onaylar; her dört kişiden biri vazgeçer', () => {
    const plana = SEVK_ISLEMLERI.find((x) => x.ad === 'plana-al');
    const istek = (s: number) => plana?.istek({ d: sevkte(), kimlik: (x) => x, bugun: '2026-12-23' }, [0, s, 0, 0]);
    assert.deepEqual(istek(0)?.onay?.({ fazlaSevk: [{ satirId: 1, takvimId: null, fazla: '2', ad: 'x' }] }), { fazlaOnayi: [{ satirId: 1, takvimId: null, fazla: '2' }] });
    assert.equal(istek(3)?.onay, undefined);
  });
});

describe('Alış dizileri', () => {
  const gelen = (id: number, siparisSatirId: number | null, gkk: 'bekliyor' | 'karar' | null) => ({ id, belgeId: 7, siparisSatirId, tedarikciPartiNo: `tp-${String(id)}`, miktar: 25, gkk });
  const alista = (): Durum => ({
    ...durum(), hammaddeNo: 1,
    alisSatirlari: [{ id: 5, talepId: 't', teklifId: 'f', kalemId: 'k', surum: 2, miktar: 50, gelen: 25, birimFiyat: '3', vadeGun: 30 }],
    gelenMallar: [gelen(1, 5, 'bekliyor'), gelen(2, 5, 'karar'), gelen(3, null, 'karar')],
  });
  const istek = (ad: string, s: number[]) => ALIS_ISLEMLERI.find((x) => x.ad === ad)?.istek({ d: alista(), kimlik: (x) => x, bugun: '2026-12-23' }, s);
  test('bu dizilerde hiçbir denetçi kuralı susmaz', () => {
    assert.ok(alisDizisiIslemleri().every((i) => i.susturur === undefined));
  });
  test('kontrol bekleyen ve karar bekleyen mal ayrı işlemdedir; siparişsiz malın reddinde yenisi sorulmaz', () => {
    assert.equal(istek('giris-kontrolu', [2, 0, 1, 0])?.yol, '/api/kalite-merkezi/giris/1/gkk');
    assert.deepEqual([0, 1].map((n) => istek('giris-karari', [n, 0, 0, 0])).map((x) => [x?.yol, (x?.govde as Record<string, unknown>)['yenisiBeklenir']]),
      [['/api/kalite-merkezi/giris/2/karar', true], ['/api/kalite-merkezi/giris/3/karar', undefined]]);
  });
  test('düzeltme belgenin bütün satırlarını taşır, yalnız seçilenin miktarı değişir', () => {
    const g = istek('kabulu-duzelt', [1, 1, 0, 0])?.govde as { satirlar: { miktar: string }[] };
    assert.deepEqual(g.satirlar.map((x) => x.miktar), ['25', '12.5', '25']);
  });
});

describe('Plan dizileri', () => {
  const is = (isEmriId: number, makineId: number, saat: number) => ({ isEmriId, emirNo: `E${String(isEmriId)}`, opNo: 10, istasyonId: 4, makineId, kilitli: false, baslangic: new Date(Date.now() + saat * 3_600_000).toISOString() }); // saat-serbest: işlem de başlangıcı şu ana göre süzer, beklenti aynı ana görelidir
  const planda = (): Durum => ({ ...durum(), planIsleri: [is(1, 7, -1), is(2, 7, 5), is(3, 8, 6)], tezgahlar: [{ id: 7, istasyonId: 4 }, { id: 8, istasyonId: 4 }, { id: 9, istasyonId: 5 }], taslaklar: [{ id: 21, surum: 3, durum: 'acik' }] });
  const istek = (ad: string, s: number[]) => PLAN_ISLEMLERI.find((x) => x.ad === ad)?.istek({ d: planda(), kimlik: (x) => x, bugun: '2026-12-23' }, s);
  const govde = (ad: string, s: number[]) => istek(ad, s)?.govde as Record<string, unknown>;
  test('bu dizilerde hiçbir denetçi kuralı susmaz', () => {
    assert.ok(planDizisiIslemleri().every((i) => i.susturur === undefined));
  });
  test('taşınan iş yalnız kendi istasyonunun tezgâhına gider; tek sayılı seçimde oradaki işin tam üstüne konur', () => {
    assert.equal(istek('plan-tasi', [2, 0, 1, 1])?.yol, '/api/plan/is-emirleri/3/tasi');
    const g = govde('plan-tasi', [2, 2, 1, 1]);
    assert.deepEqual([g['kaynak'], g['taslak']], [{ tur: 'makine', id: 7 }, { id: 21, surum: 3 }]);
    assert.ok(Math.abs(Date.parse(String(g['baslangic'])) - Date.now() - 5 * 3_600_000) < 60_000, 'geçmişteki 1. iş değil, 2. iş');
    assert.equal(govde('plan-tasi', [2, 2, 1, 0])['taslak'], null);
  });
  test('kuyruk yazılırken tezgâhtaki işler birlikte gider, dörtte birinde anılmaz', () => {
    const isler = (n: number) => (govde('plan-kuyruk-yaz', [2, 0, n, 1])['kuyruklar'] as { isler: { emirNo: string }[] }[])[0]?.isler.map((x) => x.emirNo);
    assert.deepEqual([isler(0), isler(4), isler(20)], [['E3'], ['E3', 'E1', 'E2'], ['E1', 'E2', 'E3']]);
  });
});

describe('Finans dizileri', () => {
  const parada = (): Durum => ({ ...durum(), finans: {
    firmaId: 5, kilitliAylar: [], hesaplar: [{ id: 1, tur: 'kasa', bakiye: 5000 }, { id: 2, tur: 'banka', bakiye: 60_000 }],
    belgeler: [{ id: 11, surum: 1, yon: 'gelir', tarih: '2026-12-23', kalan: 1200, durum: 'acik' }, { id: 12, surum: 1, yon: 'gider', tarih: '2026-12-23', kalan: 0, durum: 'kapandi' }, { id: 13, surum: 1, yon: 'gider', tarih: '2026-11-11', kalan: 300.01, durum: 'acik' }],
    odemeler: [], dagitimlar: [{ id: 71 }], mahsuplar: [], virmanlar: [], onaylar: [{ id: 91, surum: 1, durum: 'bekliyor' }],
    cekler: [{ id: 81, surum: 2, yon: 'verilen', durum: 'bekliyor', tutar: 100 }, { id: 82, surum: 3, yon: 'alinan', durum: 'portfoy', tutar: 200 }],
  } });
  const istek = (ad: string, s: number[], d = parada()) => FINANS_ISLEMLERI.find((x) => x.ad === ad)?.istek({ d, kimlik: (x) => x, bugun: '2026-12-23' }, s) ?? null;
  test('bu dizilerde hiçbir denetçi kuralı susmaz; para fabrikası dışında işlem çıkmaz', () => {
    assert.ok(finansDizisiIslemleri().every((i) => i.susturur === undefined));
    assert.ok(FINANS_ISLEMLERI.every((i) => i.istek({ d: durum(), kimlik: (x) => x, bugun: '2026-12-23' }, [1, 1, 1, 1]) === null));
  });
  test('ödeme kapanmamış belgeye, yönüne uygun yazılır; geçen ay yıl başında da doğrudur', () => {
    const g = istek('odeme-yaz', [3, 1, 0, 0])?.govde as Record<string, unknown>;
    assert.deepEqual([g['yon'], g['yontem'], g['tutar'], g['tarih'], g['dagitimlar']], ['gider', 'banka', 300.01, '2026-11-20', [{ belgeId: 13, belgeTutari: 300.01 }]]);
    assert.equal(oncekiAy('2027-01-31'), '2026-12');
  });
  test('çek komutu durumu uyan çeke gider, onda birinde uymayana da; onayı müdür verir', () => {
    assert.equal(istek('cek-ciro', [0, 0, 1, 1])?.yol, '/api/finans/cekler/82/ciro');
    assert.equal(istek('cek-ciro', [0, 0, 1, 10])?.yol, '/api/finans/cekler/81/ciro');
    assert.equal(istek('onay-ver', [0, 0, 0, 0])?.hesap, 'ornek.mudur');
    assert.equal(istek('onayi-uygula', [0, 0, 0, 0]), null);
  });
});

describe('Denetçinin sınavı', () => {
  test('35 bozmanın yeri bugünkü kodda durur ve metni değiştirir', () => {
    assert.equal(BOZMALAR.length, 35);
    assert.equal(new Set(BOZMALAR.map((b) => b.no)).size, 35);
    const eskimis = BOZMALAR.filter((b) => {
      const dosya = `${KOK}${b.dosya}`;
      const asil = existsSync(dosya) ? readFileSync(dosya, 'utf8') : '';
      const yeni = bozulmus(asil, b);
      return yeni === null || yeni === asil;
    });
    assert.deepEqual(eskimis.map((b) => `${b.no} ${b.dosya}`), []);
  });
  test('bozma için kurulmuş dizi, o bozmanın kuralını arar ve tohumlardan önce denenir', () => {
    const kurulmus = kayitliDiziler().filter((d) => d.sinar !== null);
    assert.ok(kurulmus.length > 0);
    for (const d of kurulmus) {
      const b = BOZMALAR.find((x) => x.no === d.sinar);
      assert.ok(b, `${d.ad}: ${String(d.sinar)} listede yok`);
      assert.equal(b.kural, d.kural, d.ad);
      assert.ok(d.dizi.every((a) => ISLEMLER.find((i) => i.ad === a.islem)?.susturur?.includes(d.kural) !== true), `${d.ad}: dizi kendi kuralını susturuyor`);
      assert.equal(denemeler(b)[0]?.dizi?.sinar, b.no, d.ad);
    }
  });
  test('bozma, beklenen kuralın susmadığı tohumlarda aranır', () => {
    for (const kural of new Set(BOZMALAR.map((b) => b.kural))) for (const t of sinavTohumlari(kural)) {
      if (kural === 'K16') { assert.ok(tohumunIslemleri(t).some((i) => i.ad === 'hareketi-geri-al')); continue; }
      assert.ok(tohumunIslemleri(t).every((i) => i.susturur?.includes(kural) !== true), `${kural} tohum ${String(t)}`);
    }
  });
});

describe('Üretim lotu akışı açık yürüyen diziler (5506)', () => {
  const depoda = (): Durum => {
    const d = durum();
    d.bakiyeler = [...d.bakiyeler, { malzemeId: 1, tur: 'hammadde', konumId: 9, konumTur: 'kabul', istasyonId: null, partiId: 8, statuId: null, kalite: 'serbest', miktar: 75, yolda: 0, sahipler: [], borclular: [] }];
    return d;
  };
  const uret = (tohum: number, n: number): string[] => {
    const u = lotUreticisi(tohum);
    const d = depoda();
    return Array.from({ length: n }, () => u.sonraki({ d, kimlik: (x) => x, bugun: '2026-12-29' })?.adim.islem ?? 'yok');
  };
  const TOHUMLAR = Array.from({ length: 24 }, (_, i) => i + 1);
  test('ayar dizinin bir adımıdır: çoğunda ilk adım, dörtte birinde işler sürerken; her dizide bir kez', () => {
    for (const t of TOHUMLAR) {
      const l = uret(t, 40);
      assert.equal(l.indexOf('lot-akisini-ac'), acilisAdimi(t), `tohum ${String(t)}`);
      assert.equal(l.filter((x) => x === 'lot-akisini-ac').length, 1);
    }
    assert.equal(TOHUMLAR.filter(ortadaAcilirMi).length, TOHUMLAR.length / 4);
    assert.ok(TOHUMLAR.filter(ortadaAcilirMi).every((t) => acilisAdimi(t) >= 4));
  });
  test('depodan verilen malzeme emre bağlıdır: emir akışa bununla girer, miktar parça başı kilogramla yazılır', () => {
    const ver = LOT_ISLEMLERI.find((x) => x.ad === 'depodan-ver');
    const g = (d: Durum, ...s: number[]): Record<string, unknown> | undefined => ver?.istek({ d, kimlik: (x) => x, bugun: '2026-12-29' }, s)?.govde as Record<string, unknown> | undefined;
    const tam = g(depoda(), 0, 0);
    assert.deepEqual([tam?.['uretimEmriId'], tam?.['miktar'], tam?.['kaynak'], tam?.['hedef'], tam?.['statuId']], [1, '25', { konumId: 9 }, { istasyonId: 10 }, null]);
    assert.equal(g(depoda(), 1, 1)?.['miktar'], '12.5', '8 adetin onda altısı 5 adet');
    assert.equal(g(durum(), 0, 0), undefined, 'depoda yoksa işlem yapılamaz');
  });
  test('bilinen açık (5384, 5479) lotlu dizide çekilmez, üretim dizisinde açık kalır; bütün çekilenler yinelenebilir', () => {
    assert.equal(lotDizisiIslemleri().some((x) => x.ad === 'hurda-erken'), false);
    // Ayar açık fabrikadaki kesinti ve iki yol da çekmez; kayıtlı dizi (5479) işlemi bulmayı sürdürür.
    for (const t of TOHUMLAR) assert.equal(dunyaIslemleri('acik', t).some((x) => x.ad === 'hurda-erken'), false);
    assert.ok(TOHUMLAR.some((t) => dunyaIslemleri('uretim', t).some((x) => x.ad === 'hurda-erken')));
    assert.ok(dunyaListesi('acik').some((x) => x.ad === 'hurda-erken'));
    assert.ok(TOHUMLAR.some((t) => tohumunIslemleri(t).some((x) => x.ad === 'hurda-erken')));
    const adlar = new Set(lotDizisiIslemleri().map((x) => x.ad));
    for (const t of TOHUMLAR) assert.deepEqual(lotTohumununIslemleri(t).map((x) => x.ad).filter((ad) => !adlar.has(ad)), []);
  });
  test('lotlu iş kendi adımıyla yürür: başlar, sayılır, biter; makinedeki iş duraklatılır; lotsuz işe dokunmaz', () => {
    const yurut = LOT_ISLEMLERI.find((x) => x.ad === 'lotla-yurut');
    const satir = (d: Durum, ...s: number[]): unknown[] | null => {
      const g = yurut?.istek({ d, kimlik: (x) => x, bugun: '2026-12-29' }, s)?.govde as { satirlar: Record<string, unknown>[] } | undefined;
      const x = g?.satirlar[0];
      return x === undefined ? null : [x['pkgId'], x['state'] ?? x['delta'], ...(x['refakatPartisiId'] === undefined ? [] : [x['refakatPartisiId']])];
    };
    const kart = (emirId: number, lotlu: boolean): Durum => ({ ...durum(), kartlar: [{ id: 50 + emirId, surum: 1, emirId, lotlu }] });
    assert.equal(satir(kart(1, false), 0, 1, 0), null, 'eski akıştaki kart lotlu sayılmaz');
    assert.deepEqual(satir(kart(1, true), 0, 3, 0), ['tmi-ie-11', 3]);
    assert.deepEqual(satir(kart(2, true), 0, 1, 0), ['tmi-ie-21', 'running', 52]);
    assert.deepEqual(satir(kart(2, true), 0, 2, 0), ['tmi-ie-11', 'paused'], 'makinede E1 çalışıyor');
    const biten = kart(1, true);
    biten.emirler[0]!.isler = [is(11, 10, { durum: 'calisiyor', saglam: 10, islenen: 10 }), is(12, 20)];
    assert.deepEqual(satir(biten, 0, 1, 0), ['tmi-ie-11', 'done']);
  });
  test('bölünen kol: önce üst işin bekleten operasyonu, sonra makine, yayın, sayım; duraklatılmış iş yeniden duraklatılmaz', () => {
    const yurut = LOT_ISLEMLERI.find((x) => x.ad === 'kolu-yurut');
    const kolla = (ust: ReturnType<typeof is>[], kol: ReturnType<typeof is>[], e2: ReturnType<typeof is>[] = [is(21, 10), is(22, 20)]): Durum => {
      const d = durum();
      d.emirler = [{ ...d.emirler[0]!, adet: 6, isler: ust }, { ...d.emirler[1]!, isler: e2 }, { ...d.emirler[1]!, id: 3, no: 'E1/1', adet: 4, ustId: 1, isler: kol }];
      return { ...d, tezgahlar: [{ id: 9, istasyonId: 20 }] as Durum['tezgahlar'] };
    };
    const satir = (d: Durum, ...s: number[]): unknown => {
      const g = yurut?.istek({ d, kimlik: (x) => x, bugun: '2026-12-31' }, s);
      const x = (g?.govde as { satirlar?: Record<string, unknown>[] } | undefined)?.satirlar?.[0];
      return g == null ? null : x === undefined ? g.yol : [x['pkgId'], x['state'] ?? x['delta']];
    };
    const op10 = is(11, 10, { durum: 'tamam', saglam: 10, islenen: 10 });
    assert.deepEqual(satir(kolla([is(11, 10), is(12, 20)], [is(31, 20)]), 0, 0, 0), ['tmi-ie-11', 'running'], 'üst işin OP 10 bitmedi');
    assert.equal(satir(kolla([op10, is(12, 20)], [is(31, 20, { makineKod: null, yayinda: false })]), 0, 0, 0), '/api/adimli-emirler/3/adim-kaynagi');
    assert.equal(satir(kolla([op10, is(12, 20)], [is(31, 20, { yayinda: false })]), 0, 0, 0), '/api/arkon/belgeler/pkgs/tmi-ie-31/yaz');
    const sayilan = [is(31, 20, { durum: 'calisiyor' })];
    assert.deepEqual(satir(kolla([op10, is(12, 20)], sayilan), 0, 0, 0), ['tmi-ie-31', 4]);
    const tutan = (durakli: boolean): Durum => kolla([op10, is(12, 20)], [is(31, 20)], [is(21, 10), is(22, 20, { durum: 'calisiyor', durakli })]);
    assert.deepEqual([satir(tutan(false), 0, 0, 0), satir(tutan(true), 0, 0, 0)], [['tmi-ie-22', 'paused'], ['tmi-ie-31', 'running']]);
    assert.equal(satir(kolla([op10, is(12, 20)], [is(31, 20, { kaliteBekler: true })]), 0, 0, 0), null);
  });
  test('veritabanının geri çevirdiği kayıt olağan ret sayılmaz', () => {
    assert.ok(sunucuHatasiMi({ sonuc: 'ret', ileti: 'Girilen değerler kabul edilmedi. Bilgileri kontrol edip yeniden deneyin.' }));
    assert.equal(sunucuHatasiMi({ sonuc: 'ret', ileti: 'Bu iş yayınlanmamış.' }), false);
  });
  test('terminal "Hangi lotla?" derse aynı kayıt listedeki bir lotla yeniden gider; başka ret ve listede olmayan lot dokunulmaz', async () => {
    const istemci = { kapat: () => undefined, istek: () => Promise.resolve({ durum: 200, govde: { lotlar: [{ id: 5, lotNo: 'UL-1' }, { id: 6, lotNo: 'UL-2' }, { id: 7, lotNo: 'UL-3' }] } }) };
    const x = { hesap: 'ornek.operator1' as const, yontem: 'POST' as const, yol: '/api/arkon/kayitlar/events/ekle', govde: { kaynak: 'y1', satirlar: [{ cid: 'bnz-olay-3', state: 'running' }] } };
    const soru = 'Hangi lotla? İstasyonda bu işin aynı malzemesinden birden çok lot var (UL-1, UL-3); malzeme kartını okutun ya da listeden seçin.';
    assert.deepEqual(await lotuSec(istemci, x, soru), { kaynak: 'y1', satirlar: [{ cid: 'bnz-olay-3-lot', state: 'running', refakatPartisiId: 7 }] });
    assert.equal(await lotuSec(istemci, x, 'Bu iş yayınlanmamış.'), null);
    assert.equal(await lotuSec(istemci, x, soru.replace('UL-1, UL-3', 'UL-8')), null);
  });
});

describe('Kalıcı diziler ve karşılaştırma', () => {
  test('klasördeki her dizi okunur', () => { assert.ok(kayitliDiziler().length > 0); });
  test('bozuk dizi dosyası adıyla reddedilir', () => {
    assert.throws(() => diziCoz('{"tohum":1,"kural":"K1","yer":"x","dizi":[]}', 'bos'), /bos: kural, yer, tohum ve dizi gerekir/);
    assert.throws(() => diziCoz('{"tohum":1,"kural":"K1","yer":"x","dizi":[{"islem":"yok","secim":[0]}]}', 'yanlis'), /Bilinmeyen işlem: yok/);
  });
  test('özet lot ve kimliğe bakmaz, adet farkını yeriyle söyler', () => {
    const a = durum(), b = durum();
    b.bakiyeler = b.bakiyeler.map((x) => ({ ...x, partiId: 99 }));
    assert.deepEqual(ozetFarki(durumOzeti(a), durumOzeti(b)), []);
    b.bakiyeler = b.bakiyeler.map((x) => ({ ...x, miktar: 7.5 }));
    assert.deepEqual(ozetFarki(durumOzeti(a), durumOzeti(b)), [{ yer: 'stok 1, konum 5, OP 10, serbest', beklenen: '10', gelen: '7.5' }]);
  });
  test('hatalı kaydı geri alınınca kalan boş iptal kol fark sayılmaz; sayılmış ya da açık kol sayılır', () => {
    const fark = (yer: string, gelen: string) => ({ yer, beklenen: 'yok', gelen });
    const iptal = { 'emir 3 kolu 1': '1 adet, iptal' };
    assert.equal(beklenenFark('hatali-ayir-iptal', fark('emir 3 kolu 1', '1 adet, iptal'), iptal), true);
    assert.equal(beklenenFark('hatali-ayir-iptal', fark('emir 3 kolu 1, OP 5', 'bekliyor, sağlam 0, firmada 0'), iptal), true);
    assert.equal(beklenenFark('hatali-ayir-iptal', fark('emir 3 kolu 1, OP 5', 'tamam, sağlam 1, firmada 0'), iptal), false);
    assert.equal(beklenenFark('hatali-ayir-iptal', fark('emir 3 kolu 1', '1 adet, planli'), { 'emir 3 kolu 1': '1 adet, planli' }), false);
    assert.equal(beklenenFark('hatali-ayir-iptal', { yer: 'emir 3', beklenen: '8 adet, basladi', gelen: '7 adet, basladi' }, iptal), false);
    assert.equal(beklenenFark('say-geri-say', fark('emir 3 kolu 1', '1 adet, iptal'), iptal), false);
  });
  test('geri sayılan parçanın yalnız istasyonu değişebilir; toplamı, hâli ya da kalitesi değişirse fark kalır', () => {
    const f = (konum: number, beklenen: string, gelen: string, hal = 'OP 10, serbest') => ({ yer: `stok 54, konum ${String(konum)}, ${hal}`, beklenen, gelen });
    assert.equal(yeriDegisen('say-geri-say', [f(128, '7.5', '5'), f(129, 'yok', '2.5')]).size, 2);
    assert.equal(yeriDegisen('say-geri-say', [f(128, '7.5', '5'), f(129, 'yok', '5')]).size, 0, 'parça çoğaldı');
    assert.equal(yeriDegisen('say-geri-say', [f(128, '7.5', '5'), f(129, 'yok', '2.5', 'OP 20, serbest')]).size, 0, 'hâli değişti');
    assert.equal(yeriDegisen('say-geri-say', [f(128, '7.5', '5'), f(129, 'yok', '2.5', 'OP 10, red')]).size, 0, 'kalitesi değişti');
    assert.equal(yeriDegisen('say-geri-say', [f(128, '7.5', '5', 'hammadde, serbest'), f(129, 'yok', '2.5', 'hammadde, serbest')]).size, 0, 'hammadde yerine döner');
    assert.equal(yeriDegisen('say-geri-say', [f(128, 'yok', '-2.5'), f(129, 'yok', '2.5')]).size, 0, 'bir istasyonda eksi, ötekinde fazla kaldı');
    assert.equal(yeriDegisen('tek-tek-say', [f(128, '7.5', '5'), f(129, 'yok', '2.5')]).size, 0);
  });
  test('bilinen hata yalnız kendi kuralında, yerinde ve işlemiyle tanınır', () => {
    const bitir = ['bitir', 'say-saglam'];
    const liste: BilinenAcik[] = [
      { kart: 1, kural: 'K1', yer: /^HM-BNZ-\d+, IST-\d+, serbest$/, islemler: [['bitir']], ne: 'örnek' },
      { kart: 2, kural: 'K11', yer: /^emir \d+$/, beklenen: 'hammaddenin lotu yazılı', islemler: [['bitir']], ne: 'örnek' },
    ];
    const bak = (i: Parameters<typeof bilinenAcik>[0], islemler = bitir, diziKarti?: string): number | null => bilinenAcik(i, islemler, diziKarti, liste)?.kart ?? null;
    assert.equal(bak({ kural: 'K11', yer: 'emir 3', beklenen: 'hammaddenin lotu yazılı' }), 2);
    assert.equal(bak({ kural: 'K1', yer: 'HM-BNZ-00001, IST-6, serbest' }), 1);
    assert.equal(bak({ kural: 'K1', yer: 'HM-BNZ-00001, IST-6, statü OP 10, serbest' }), null, 'yarı mamul eksisi başka hatadır');
    assert.equal(bak({ kural: 'K11', yer: 'emir 3', beklenen: 'her operasyonda sağlam sayım' }), null, 'aranan başka');
    assert.equal(bak({ kural: 'K5', yer: 'emir 3', beklenen: 'hammaddenin lotu yazılı' }), null, 'kural başka');
    assert.equal(bak({ kural: 'K11', yer: 'emir 3, OP 10', beklenen: 'hammaddenin lotu yazılı' }), null, 'yer başka');
    assert.equal(bak({ kural: 'K11', yer: 'emir 3', beklenen: 'hammaddenin lotu yazılı' }, ['say-saglam']), null, 'iş bitirilmedi');
    assert.equal(bak({ kural: 'K1', yer: 'HM-BNZ-00001, IST-6, serbest' }, bitir, '2'), null, 'kayıtlı dizi başka kartın');
    const yalniz: BilinenAcik[] = [{ kart: 3, kural: 'K1', yer: /./, islemler: [['bitir']], yalnizDizi: true, ne: 'örnek' }];
    assert.equal(bilinenAcik({ kural: 'K1', yer: 'x' }, bitir, undefined, yalniz), null, 'rastgele dizide düştü kalır');
    assert.equal(bilinenAcik({ kural: 'K1', yer: 'x' }, bitir, '3', yalniz)?.kart, 3);
    for (const d of kayitliDiziler()) {
      const b = bilinenAcik(d, d.dizi.map((a) => a.islem), d.kart);
      assert.ok(b === null || String(b.kart) === d.kart, `${d.ad}: kapanmış ${String(d.kart)} başka kartın arkasında kalır`);
    }
    for (const kart of ['4940', '5252', '5279']) {
      const donen = kayitliDiziler().filter((d) => d.kart === kart);
      assert.ok(donen.length > 0, kart);
      for (const d of donen) assert.equal(bilinenAcik(d, d.dizi.map((a) => a.islem), d.kart), null, `${d.ad}: kapanmış hata dönerse düştü yazılır`);
    }
  });
});
