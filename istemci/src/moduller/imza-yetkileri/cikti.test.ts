import { describe, expect, it } from 'vitest';
import { imzaYolu, type ImzaGorevlisi } from '#paylasilan/imza-yetkisi-hesap.ts';
import type { ImzaHucresi, ImzaIsi, ImzaRevizyonu } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { matrisPdfi, rolPdfi, yetkiGrupListesi, yolAdimlari, yolPdfi, type ImzaPdfi, type MatrisHucresi } from './cikti.ts';

// İşler ve tutarlar uydurmadır.
const h = (rol: ImzaHucresi['rol'], ek: Partial<ImzaHucresi> = {}): ImzaHucresi => ({
  rol, eylem: 'onaylar', ustSinir: null, vekil: null, vekilSiniri: null, metin: null, altMetin: null, birlikte: false, ...ek,
});
const is = (id: number, ad: string, hucreler: ImzaHucresi[], ek: Partial<ImzaIsi> = {}): ImzaIsi => ({
  id, bolum: 'ORN A', ad, aciklama: null, gorus: null, aramaSozcukleri: null, olcu: 'tl', tur: 'standart', ciftImzaEsigi: null, oncekiIsId: null, hucreler, ...ek,
});
const TUTARLI = is(1, 'ORN tutar', [
  h('birim-sefi', { eylem: 'hazirlar' }), h('birim-muduru', { ustSinir: '3000.00', vekil: 'birim-sefi' }), h('finans-muduru', { eylem: 'gorus' }),
  h('genel-mudur-yardimcisi', { ustSinir: '9000.00', vekil: 'genel-mudur' }), h('yonetim-kurulu'),
], { ciftImzaEsigi: '6000.00', gorus: 'ORN danışman', aciklama: 'ORN açıklama' });
const CIFT_SABIT = is(2, 'ORN banka', [h('finans-muduru', { eylem: 'birinci-imza', vekil: 'muhasebe-muduru' }), h('genel-mudur')], { tur: 'cift-sabit', bolum: 'ORN B' });
const kaynak = (ek: Partial<ImzaRevizyonu> = {}, bekliyor = false) => ({
  r: {
    id: 1, no: 3, belgeNo: 'ORN-BLG-1', belgeAdi: null, belgeSahibi: null, durum: 'yayinda', kurulKararNo: 'ORN-KRR-1', yururluk: '2026-02-01', degisiklikNotu: null, yayimZamani: null,
    surum: 1, kurallar: ['ORN kural'], isler: [TUTARLI, CIFT_SABIT], ...ek,
  } satisfies ImzaRevizyonu,
  bekliyor,
});
const adimlar = (i: ImzaIsi, deger: bigint | null, yok: ImzaGorevlisi[] = []) => yolAdimlari(i, imzaYolu(i, { deger, yerindeDegil: new Set(yok) }));
const matris = (m: ImzaPdfi | null) => { if (m?.tur !== 'matris') throw new Error('matris değil'); return m; };

describe('İmza yetkileri ortak yazısı (4674 T18, T27, T28)', () => {
  it('T27: imza yolunun adımları; hazırlayan imzalayamaz, görüş veren rol ve kişi birlikte yazar, imzalar sıralıdır', () => {
    expect(adimlar(TUTARLI, 600001n)).toEqual([
      { tur: 'hazirlar', baslik: 'Hazırlar', kim: 'Birim Şefi', alt: 'Hazırlayan imzalayamaz.', gorevli: null },
      { tur: 'gorus', baslik: 'Önce görüşü alınır', kim: 'Finans Müdürü, ORN danışman', alt: '', gorevli: null },
      { tur: 'imza', baslik: '1. imza', kim: 'Genel Müdür Yardımcısı', alt: "Limiti 9 bin TL'ye kadar. Yerinde değilse Genel Müdür imzalar.", gorevli: 'genel-mudur-yardimcisi' },
      { tur: 'imza', baslik: '2. imza', kim: 'Finans Müdürü', alt: '6 bin TL üstünde ikinci imza. Yerinde değilse Muhasebe Müdürü imzalar.', gorevli: 'finans-muduru' },
    ]);
    expect(adimlar(is(3, 'ORN sade', [h('genel-mudur')]), 100n).map((a) => [a.tur, a.baslik, a.kim])).toEqual([['hazirlar', 'Hazırlar', 'İşi hazırlayan kişi'], ['imza', 'İmza', 'Genel Müdür']]);
  });

  it('T27: vekilin imzası başlıkta "vekil" der; kurul ve dönmesi beklenen rol "yerinde değil" seçilemez', () => {
    const imzalar = (i: ImzaIsi, deger: bigint | null, yok: ImzaGorevlisi[]) => adimlar(i, deger, yok).filter((a) => a.tur === 'imza').map((a) => [a.baslik, a.kim, a.gorevli]);
    expect(imzalar(TUTARLI, 100000n, ['birim-muduru'])).toEqual([['İmza, vekil', 'Birim Şefi', 'birim-sefi']]);
    expect(imzalar(TUTARLI, 600001n, ['finans-muduru'])).toEqual([['1. imza', 'Genel Müdür Yardımcısı', 'genel-mudur-yardimcisi'], ['2. imza, vekil', 'Muhasebe Müdürü', 'muhasebe-muduru']]);
    expect(imzalar(TUTARLI, 900001n, [])[0]).toEqual(['1. imza', 'Yönetim Kurulu', null]);
    expect(imzalar(is(4, 'ORN bekler', [h('genel-mudur', { vekil: 'yok' })]), 100n, ['genel-mudur'])).toEqual([['İmza', 'Genel Müdür', null]]);
  });

  it('T27: görevin kartı beş grubu da yazar; satırda iş, limit ve açıklama vardır', () => {
    const basliklar = (g: ImzaGorevlisi) => yetkiGrupListesi(kaynak().r.isler, g).map((x) => `${x.baslik}: ${x.satirlar.map((s) => s.is.ad).join(', ')}`);
    expect(basliklar('birim-sefi')).toEqual(['Asıl yokken vekil olarak: ORN tutar', 'Hazırlar, onaylayamaz: ORN tutar']);
    expect(basliklar('finans-muduru')).toEqual(['Onaylar: ORN banka', 'İkinci imzayı atar: ORN tutar', 'Görüş verir: ORN tutar']);
    const kart = rolPdfi(kaynak(), 'birim-muduru');
    expect(kart?.tur === 'rol' ? kart.gruplar : null).toEqual([{ baslik: 'Onaylar', satirlar: [{ is: 'ORN tutar', sinir: "3 bin TL'ye kadar", aciklama: 'Tek imza' }] }]);
  });

  it('T28: künye belge no, revizyon, yürürlük, kurul kararı ve durumu yazar; olmayan alanı uydurmaz', () => {
    const kunye = (ek: Partial<ImzaRevizyonu>, bekliyor: boolean) => matrisPdfi(kaynak(ek, bekliyor))?.kunye;
    expect(kunye({}, false)).toEqual({
      alanlar: [
        { etiket: 'Doküman no', deger: 'ORN-BLG-1' }, { etiket: 'Revizyon', deger: '3' }, { etiket: 'Yürürlük', deger: '01.02.2026' }, { etiket: 'Kurul kararı', deger: 'ORN-KRR-1' }, { etiket: 'Durum', deger: 'Yürürlükte' },
      ],
      yururlukte: true, kurallar: ['ORN kural'],
    });
    expect(kunye({ belgeNo: null, yururluk: null, kurulKararNo: null }, true)).toEqual({
      alanlar: [{ etiket: 'Revizyon', deger: '3' }, { etiket: 'Durum', deger: 'Yürürlükte değil' }], yururlukte: false, kurallar: ['ORN kural'],
    });
    expect([matrisPdfi(kaynak({}, true))?.dosyaAdi, matrisPdfi(kaynak())?.dosyaAdi]).toEqual(['İmza yetkileri rev 3 yürürlükte değil', 'İmza yetkileri rev 3']);
  });

  it('T27: bütün tabloda her hücre tek ya da çift imzayı, vekili ve eşik üstünü yazar; iş kendi bölümündedir', () => {
    const m = matris(matrisPdfi(kaynak()));
    const onay = (ust: string, alt: string[] = [], ek: Partial<MatrisHucresi> = {}): MatrisHucresi => ({ ton: 'onay', ust, alt, esikUstu: null, ...ek });
    expect(m.bolumler).toEqual([
      { ad: 'ORN A', satirlar: [{
        ad: 'ORN tutar', alt: ['ORN açıklama', '6 bin TL üstü çift imza'], gorus: 'ORN danışman',
        hucreler: [
          onay('Hazırlar', [], { ton: 'yazi' }), onay("3 bin TL'ye kadar", ['Vekil: Birim Şefi']), onay('Görüş verir', [], { ton: 'yazi' }),
          onay("6 bin TL'ye kadar", ['Vekil: Genel Müdür'], { esikUstu: "9 bin TL'ye kadar" }), null, onay('9 bin TL üstü', ['+ Finans Müdürü', 'Kurul kararı'], { ton: 'cift' }),
        ],
      }] },
      // Her zaman çift imzalı işte sıra hücrede yazar; "+ Finans Müdürü" yinelenmez.
      { ad: 'ORN B', satirlar: [{
        ad: 'ORN banka', alt: [], gorus: '',
        hucreler: [null, null, onay('1. imza', ['Vekil: Muhasebe Müdürü'], { ton: 'cift' }), null, onay('2. imza, Sınırsız', [], { ton: 'cift' }), null],
      }] },
    ]);
  });

  it('T18: kâğıdın adımları ekranın adımlarıdır; hesabın notları ve sonraki eşik de basılır', () => {
    const yol = imzaYolu(TUTARLI, { deger: 200000n, yerindeDegil: new Set<ImzaGorevlisi>(['birim-muduru', 'birim-sefi']) });
    const m = yolPdfi(kaynak(), TUTARLI, 'ORN alt', yol, 200000n);
    if (m.tur !== 'yol') throw new Error('yol değil');
    expect(m.adimlar).toEqual(yolAdimlari(TUTARLI, yol).map(({ gorevli: _g, ...a }) => a));
    expect(m.notlar).toEqual([...yol.notlar, '3 bin TL aşılırsa Genel Müdür Yardımcısı imzalar.']);
    expect(yol.notlar).toHaveLength(1);
  });
});
