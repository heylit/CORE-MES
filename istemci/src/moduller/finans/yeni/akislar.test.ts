import { describe, expect, it } from 'vitest';
import {
  akisKomutu, bosDegerler, cekDurumKomutu, duzenliOdendiKomutu, firmaEtiketleri, MOTOR_KATEGORILERI, OLAY_GRUPLARI, OLAY_KATEGORILERI, OLAYLAR,
  planOzeti, takiptekiCekler, type AkisDegerleri, type CekDurumu, type Komut, type KomutSonucu, type OlayTuru,
} from './akislar.ts';
import { KAT_KOD } from './donustur.ts';
import type { Islem } from './motor.ts';
import { belge, ornekHamVeri } from './ornek-ham-veri.ts';
import { finansiKur } from './veri.ts';

const BUGUN = '2026-10-15';
const { V, motor } = finansiKur(ornekHamVeri(), BUGUN);
// Firma 1 yalnız müşteri, firma 2 yalnız tedarikçi; firma 3 ikisidir ve açık EUR faturası vardır.
const musteri = firmaEtiketleri(V, 'gelir').find((e) => e.includes('M1'))!;
const tedarikci = firmaEtiketleri(V, 'gider').find((e) => e.startsWith('Deneme Tedarik'))!;
const deger = (tur: OlayTuru, ek: Partial<AkisDegerleri>): AkisDegerleri => ({ ...bosDegerler(tur, BUGUN), ...ek });

const komutlar = (s: KomutSonucu): Komut[] => {
  if ('hata' in s) throw new Error(`Komut kurulamadı: ${s.hata}`);
  return s.komutlar;
};

// Her olay sunucudaki tek bir yazma ucuna gider (sunucu/moduller/finans/uclar.ts); gövdenin belirleyici alanları beklenendir.
// Tekrar korumalı uçlar sunucudaki `tekrarKorumali` işaretiyle aynıdır. İstemci sözleşme şemasını değer olarak ithal edemez (zod).
const DURUMLAR: readonly [string, OlayTuru, Partial<AkisDegerleri>, string, Record<string, unknown>, boolean][] = [
  ['satış faturası', 'satis', { party: musteri, amount: '1000' }, 'POST /finans/belgeler/ekle', { yon: 'gelir', tur: 'fatura', firmaId: 1, tutar: 1000, kdvOrani: 20, paraBirimi: 'TRY', kur: 1 }, true],
  ['fatura no ve not ayrı alan (1824 a)', 'satis', { party: musteri, amount: '1000', fno: ' SF-001 ', desc: 'Ekim teslimi' }, 'POST /finans/belgeler/ekle', { belgeNo: 'SF-001', aciklama: 'Ekim teslimi' }, true],
  ['fatura no boşsa belge no yok', 'alis', { party: tedarikci, amount: '500', desc: 'Kira notu' }, 'POST /finans/belgeler/ekle', { belgeNo: null, aciklama: 'Kira notu' }, true],
  ['peşin satış', 'satis', { party: musteri, amount: '1000', method: 'pesin', hesap: '1' }, 'POST /finans/belgeler/ekle', { yon: 'gelir', pesin: { yontem: 'banka', hesapId: 1, tarih: BUGUN } }, true],
  ['alış faturası', 'alis', { party: tedarikci, amount: '500', cat: 'Kira' }, 'POST /finans/belgeler/ekle', { yon: 'gider', tur: 'fatura', kategori: 'kira', firmaId: 2, tutar: 500 }, true],
  ['banka tahsilatı', 'tahsilat', { party: musteri, amount: '100', hesap: '1' }, 'POST /finans/odemeler/ekle', { yon: 'gelir', firmaId: 1, yontem: 'banka', hesapId: 1, tutar: 100 }, true],
  ['banka ödemesi', 'odeme', { party: tedarikci, amount: '100', hesap: '1' }, 'POST /finans/odemeler/ekle', { yon: 'gider', firmaId: 2, yontem: 'banka', hesapId: 1, tutar: 100 }, true],
  ['çek alındı', 'cekal', { party: musteri, amount: '500' }, 'POST /finans/cekler/ekle', { yon: 'alinan', tur: 'cek', firmaId: 1, tutar: 500 }, true],
  ['çek verildi', 'cekver', { party: tedarikci, amount: '500' }, 'POST /finans/cekler/ekle', { yon: 'verilen', tur: 'cek', firmaId: 2, tutar: 500 }, true],
  ['düzenli ödeme', 'sabit', { hesap: '1', amount: '5000' }, 'POST /finans/belgeler/ekle', { yon: 'gider', tur: 'faturasiz', firmaId: null, tutar: 5000, kdvOrani: 0 }, true],
  ['banka bakiyesi', 'banka', { hesap: '1', gercek: '150100', aciklama: ' Ay sonu sayımı ' }, 'POST /finans/hesaplar/:id/esitle', { tarih: BUGUN, gercekBakiye: 150100, neden: 'Ay sonu sayımı' }, true],
  ['hesaplar arası aktarım', 'virman', { kaynak: '1', hedef: '2', amount: '100' }, 'POST /finans/virmanlar/ekle', { kaynakHesapId: 1, hedefHesapId: 2, tutar: 100 }, true],
  ['mahsup', 'mahsup', { satis: '3', alis: '2', satisTutari: '10' }, 'POST /finans/mahsuplar/ekle', { firmaId: 3, satisBelgeId: 3, alisBelgeId: 2, satisTutari: 10 }, true],
  ['avans düşme', 'avans', { odeme: '4', belge: '2', amount: '100' }, 'POST /finans/odemeler/:id/dagit', { dagitimlar: [{ belgeId: 2, belgeTutari: 100 }] }, true],
  ['satış iadesi', 'iadesat', { asil: '1', amount: '100' }, 'POST /finans/belgeler/ekle', { yon: 'gider', tur: 'iade', kategori: 'satis_iadesi', iadeBelgeId: 1, tutar: 100 }, true],
  ['iade fatura no', 'iadesat', { asil: '1', amount: '100', fno: 'IF-7' }, 'POST /finans/belgeler/ekle', { belgeNo: 'IF-7', aciklama: null }, true],
  ['alış iadesi', 'iadealis', { asil: '2', amount: '100' }, 'POST /finans/belgeler/ekle', { yon: 'gelir', tur: 'iade', kategori: 'alis_iadesi', iadeBelgeId: 2, tutar: 100 }, true],
];

describe('akisKomutu: olay -> uç', () => {
  it.each(DURUMLAR)('%s', (_, tur, ek, uc, govde, tekrar) => {
    const [k, ...geri] = komutlar(akisKomutu(tur, deger(tur, ek), V, motor));
    expect(geri).toHaveLength(0);
    expect(k!.uc).toBe(uc);
    expect(k!.tekrar).toBe(tekrar);
    expect(k!.govde).toMatchObject(govde);
  });

  it('form olayları tabloda eksiksizdir (çekin durumu kendi düğmeleriyle gider)', () => {
    const formOlaylari = OLAY_GRUPLARI.flatMap((g) => g.olaylar.map((o) => o.tur)).filter((t) => t !== 'cekdurum');
    expect(new Set(DURUMLAR.map((d) => d[1]))).toEqual(new Set(formOlaylari));
    expect(akisKomutu('cekdurum', deger('cekdurum', {}), V, motor)).toEqual({ hata: 'Bu olay form ile kaydedilmez.' });
  });

  it('senet seçilince çek ucuna senet türüyle gider', () => {
    const [k] = komutlar(akisKomutu('cekal', deger('cekal', { party: musteri, amount: '500', method: 'senet' }), V, motor));
    expect(k!.uc).toBe('POST /finans/cekler/ekle');
    expect((k!.govde as { tur: string }).tur).toBe('senet');
  });

  it('kredi taksiti anapara ve faiz için iki belge açar', () => {
    const k = komutlar(akisKomutu('sabit', deger('sabit', { hesap: '1', cat: 'kredi', principal: '1000', interest: '100' }), V, motor));
    expect(k.map((x) => (x.govde as { kategori: string }).kategori)).toEqual(['kredi_anapara', 'faiz']);
    for (const x of k) expect(x.uc).toBe('POST /finans/belgeler/ekle');
  });

  it('eksik girişte uca gitmez, nedenini söyler', () => {
    expect(akisKomutu('satis', deger('satis', { party: musteri }), V, motor)).toEqual({ hata: 'Tutar girin.' });
    expect(akisKomutu('odeme', deger('odeme', { party: tedarikci, amount: '100' }), V, motor)).toEqual({ hata: 'Hesap seçin.' });
    expect('hata' in akisKomutu('satis', deger('satis', { party: 'Olmayan firma', amount: '1' }), V, motor)).toBe(true);
    // Firma 3'ün açık EUR faturası var: TL tahsilat ona düşerken çapraz kur ister.
    const ikisi = firmaEtiketleri(V, 'gelir').find((e) => e !== musteri)!;
    expect(akisKomutu('tahsilat', deger('tahsilat', { party: ikisi, amount: '100', hesap: '1' }), V, motor)).toEqual({ hata: 'EUR belge için çapraz kur girin.' });
  });

  describe('dövizli faturayı başka birimle kapatma (5710, 5711)', () => {
    const acik = (id: number, paraBirimi: string, toplam: string, ek: object = {}) => belge({ id, firmaId: 3, paraBirimi, toplam, kalan: toplam, vade: `2026-10-${String(id)}`, ...ek });
    const kur = (belgeler: ReturnType<typeof belge>[]) => { const f = finansiKur({ ...ornekHamVeri(), belgeler, odemeler: [], dagitimlar: [], mahsuplar: [] }, BUGUN); return { ...f, firma: f.V.etiket.get(3)! }; };
    const gonder = (belgeler: ReturnType<typeof belge>[], ek: Partial<AkisDegerleri>, tur: OlayTuru = 'tahsilat') => { const f = kur(belgeler); return akisKomutu(tur, deger(tur, { party: f.firma, hesap: '1', ...ek }), f.V, f.motor); };
    const govde = (s: KomutSonucu) => komutlar(s)[0]!.govde as { tutar: number; dagitimlar: object[] };
    const TEK_KUR = expect.stringMatching(/EUR ve USD faturaları tek kurla kapatılamaz/) as string;

    it('EUR ve USD aynı kayıtta durur: seçilince, seçilmeden, tutar yazılınca, ödemede', () => {
      const ikisi = [acik(11, 'EUR', '100.00'), acik(12, 'USD', '100.00')];
      expect(gonder(ikisi, { secili: ['b11', 'b12'], capraz: '50' })).toEqual({ hata: TEK_KUR });
      expect(gonder(ikisi, { secili: ['b11', 'b12'], capraz: '50', amount: '9300' })).toEqual({ hata: TEK_KUR });
      expect(gonder(ikisi, { capraz: '50', amount: '9300' })).toEqual({ hata: TEK_KUR });
      const gider = ikisi.map((b) => ({ ...b, yon: 'gider' as const }));
      expect(gonder(gider, { secili: ['b11', 'b12'], capraz: '50' }, 'odeme')).toEqual({ hata: TEK_KUR });
    });

    it('tutar ikinci para birimine ulaşmıyorsa ya da fatura kendi birimindeyse geçer', () => {
      expect(govde(gonder([acik(11, 'EUR', '100.00'), acik(12, 'USD', '100.00')], { capraz: '50', amount: '5000' })).dagitimlar).toEqual([{ belgeId: 11, belgeTutari: 100, caprazKur: 50 }]);
      expect(govde(gonder([acik(11, 'TRY', '40.00'), acik(12, 'USD', '10.00')], { capraz: '43', amount: '470' })).dagitimlar).toEqual([{ belgeId: 11, belgeTutari: 40 }, { belgeId: 12, belgeTutari: 10, caprazKur: 43 }]);
    });

    it('tam ödenen dövizli fatura bütünüyle kapanır, kuruşu avansa gitmez', () => {
      const tek = [acik(11, 'EUR', '300.91')];
      expect(govde(gonder(tek, { secili: ['b11'], capraz: '42.1237' }))).toMatchObject({ tutar: 12675.44, dagitimlar: [{ belgeId: 11, belgeTutari: 300.91, caprazKur: 42.1237 }] });
      expect(govde(gonder(tek, { capraz: '42.1237', amount: '12675.44' })).dagitimlar).toEqual([{ belgeId: 11, belgeTutari: 300.91, caprazKur: 42.1237 }]);
      // Bir kuruş eksik ödenirse fatura kapanmaz.
      expect(govde(gonder(tek, { capraz: '42.1237', amount: '12675.43' })).dagitimlar).toEqual([{ belgeId: 11, belgeTutari: 300.9, caprazKur: 42.1237 }]);
    });

    it('karşılık sunucunun kuruş hesabıyla aynıdır; birden çok fatura seçilince sonuncusu bir kuruş eksik kalmaz', () => {
      // 288,26 x 28,25 = 8143,345: sunucu 8143,35 yazar, kayan nokta 8143,34 verir ve sunucu dağıtımı ödemeden büyük bulurdu.
      expect(govde(gonder([acik(11, 'EUR', '288.26')], { secili: ['b11'], capraz: '28.25' })).tutar).toBe(8143.35);
      const iki = govde(gonder([acik(11, 'EUR', '0.10'), acik(12, 'EUR', '0.10')], { secili: ['b11', 'b12'], capraz: '42.16' }));
      expect(iki).toMatchObject({ tutar: 8.44, dagitimlar: [{ belgeTutari: 0.1 }, { belgeTutari: 0.1 }] });
    });

    it('kısmi ödemeden artan kuruşlar öteki para birimindeki faturaya ulaşmış sayılmaz', () => {
      const eurUsd = [acik(11, 'EUR', '1000.00'), acik(12, 'USD', '500.00')];
      expect(govde(gonder(eurUsd, { capraz: '42.1237', amount: '10000' })).dagitimlar).toEqual([{ belgeId: 11, belgeTutari: 237.39, caprazKur: 42.1237 }]);
      expect(govde(gonder([acik(11, 'EUR', '100.00'), acik(12, 'USD', '500.00')], { capraz: '50', amount: '5000.30' })).dagitimlar).toEqual([{ belgeId: 11, belgeTutari: 100, caprazKur: 50 }]);
      // Artan, karşılık düşülerek bulunur: 10.000 - 9.999,75.
      expect(govde(gonder([acik(11, 'EUR', '1000.00'), acik(12, 'TRY', '40.00')], { capraz: '42.1237', amount: '10000' })).dagitimlar).toEqual([{ belgeId: 11, belgeTutari: 237.39, caprazKur: 42.1237 }, { belgeId: 12, belgeTutari: 0.25 }]);
    });

    it('karşılığı bir kuruş etmeyen kalan gönderilmez, öteki fatura kapanır', () => {
      const s = gonder([acik(11, 'TRY', '0.20'), acik(12, 'TRY', '500.00')], { method: 'cek', pb: 'USD', pbKur: '43', capraz: '0.0232', amount: '10' }, 'cekal');
      expect(govde(s).dagitimlar).toEqual([{ belgeId: 12, belgeTutari: 431.03, caprazKur: 0.0232 }]);
    });

    it('seçilen dövizli faturanın kuru boşsa TL faturayla birlikte sessizce atlanmaz', () => {
      expect(gonder([acik(11, 'TRY', '40.00'), acik(12, 'USD', '10.00')], { secili: ['b11', 'b12'] })).toEqual({ hata: 'USD belge için çapraz kur girin.' });
    });
  });

  it('formdaki kategoriler motorun ve sunucunun kategorileridir', () => {
    for (const [ad] of [...OLAY_KATEGORILERI.satis, ...OLAY_KATEGORILERI.alis, ...OLAY_KATEGORILERI.sabit.filter(([k]) => k !== 'kredi')]) {
      expect(MOTOR_KATEGORILERI).toContain(ad);
      expect(KAT_KOD[ad]).toBeTruthy();
    }
  });

  it('her olayın başlığı ve simgesi vardır', () => {
    for (const o of Object.values(OLAYLAR)) expect(o.baslik && o.simge).toBeTruthy();
  });
});

describe('çekin durumu ve düzenli ödeme', () => {
  const portfoy = takiptekiCekler(V).find((c) => c.id === 1)!;
  it('tahsile verme yalnız sürümü gönderir', () => {
    const [k] = komutlar(cekDurumKomutu(V, motor, portfoy, 'tahsilde'));
    expect(k).toMatchObject({ uc: 'POST /finans/cekler/:id/tahsile-ver', parametre: { id: 1 }, tekrar: false, govde: { surum: 1 } });
  });
  const CEK: readonly [CekDurumu, string, Record<string, unknown>, boolean, { hesap?: string; party?: string }][] = [
    ['tahsil', 'POST /finans/cekler/:id/tahsil', { surum: 1, hesapId: 1, tarih: BUGUN }, false, { hesap: '1' }],
    ['odendi', 'POST /finans/cekler/:id/odendi', { surum: 1, hesapId: 1, tarih: BUGUN }, false, { hesap: '1' }],
    ['karsiliksiz', 'POST /finans/cekler/:id/karsiliksiz', { surum: 1, tarih: BUGUN }, false, {}],
    ['ciro', 'POST /finans/cekler/:id/ciro', { surum: 1, firmaId: 2, tarih: BUGUN }, true, { party: tedarikci }],
  ];
  it.each(CEK)('%s', (durum, uc, govde, tekrar, ek) => {
    const [k] = komutlar(cekDurumKomutu(V, motor, portfoy, durum, ek));
    expect(k!.uc).toBe(uc);
    expect(k!.parametre).toEqual({ id: 1 });
    expect(k!.tekrar).toBe(tekrar);
    expect(k!.govde).toMatchObject(govde);
  });

  it('düzenli ödeme "Ödendi" kendi ucuna gider', () => {
    const [k] = komutlar(duzenliOdendiKomutu(V, motor, 1));
    expect(k!.uc).toBe('POST /finans/duzenli-odemeler/:id/odendi');
    expect(k!.govde).toMatchObject({ tarih: BUGUN, hesapId: 1, yontem: 'banka' });
    const dz = V.duzenliById.get(1)!;
    const kdvli = duzenliOdendiKomutu({ ...V, duzenliById: new Map([[1, { ...dz, tutar: '120.00', kdvOrani: '20.00' }]]) }, motor, 1);
    expect(komutlar(kdvli)[0]!.odenen).toEqual({ ad: dz.ad, firma: null, hesap: V.hesapById.get(1)!.ad, tutar: 120, paraBirimi: 'TRY', kdvli: true });
  });
});

// 3898: özet cümlesinde yalnız olan parçalar virgülle; tam kapanan yokken ":," kalmaz.
describe('tahsilat özeti', () => {
  const t: Islem = { id: 'b1', type: 'gelir', cat: 'Satış', party: 'ORN', date: '2026-11-29', due: '2026-12-29', amount: 10000, kdv: 20, status: 'acik' };
  it('yalnız kısmen kapanan', () => {
    expect(planOzeti(6000, { full: [], part: [{ t, paid: 6000 }], left: 0 })).toMatch(/^Toplam ₺?6\.000[^:]*: 1 fatura kısmen kapanacak \(kalan ₺?6\.000[^)]*\)\.$/);
  });
  it('tam, kısmi ve avans virgülle; hiçbiri yoksa yalnız toplam', () => {
    expect(planOzeti(20000, { full: [t], part: [], left: 8000 })).toMatch(/: 1 fatura tamamen kapanacak, ₺?8\.000 hiçbir faturayla eşleşmedi, avans olarak kaydedilecek\.$/);
    expect(planOzeti(0.2, { full: [], part: [], left: 0.2 })).not.toContain(':');
  });
});
