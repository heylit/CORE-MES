import { describe, expect, it } from 'vitest';
import type { YonetimBelgesiSatiri } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import type { YonetimDosyaTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { bosSatir, denetle, deger, dosyaBirlestir, dosyadanSatir, hucreCoz, kayitSatiri, kilit, olayUygula, siradakiKod, type Ortam, type Satir } from './kurallar.ts';
import type { UstBilgi } from './ust-bilgi.ts';

const BOLUMLER = [{ id: 1, kod: 'KAL', ad: 'ORN-Kalite' }, { id: 2, kod: 'DEP', ad: 'ORN-Depo' }];
const YOK: UstBilgi = { kod: null, rev: null, revTarihi: null, celiski: null };
let n = 0;
const dosya = (ad: string, ozet = `o${String(++n)}`) => ({ ad, tur: ad.split('.').at(-1) as YonetimDosyaTuru, ozet, veri: new Blob([ad]) });
const okut = (ad: string, ust: Partial<UstBilgi> = {}, klasorler: string[] = [], ozet?: string): Satir => dosyadanSatir(dosya(ad, ozet), klasorler, { ...YOK, ...ust }, BOLUMLER);
const belge = (ek: Partial<YonetimBelgesiSatiri> = {}): YonetimBelgesiSatiri => ({
  id: 5, numara: 'ORN.KAL.FR.005', ad: 'ORN-Kayıtlı', tur: 'form', bolumId: 1, bolum: 'ORN-Kalite', durum: 'yayinda', kisitli: false, revNo: '02', revTarihi: '2026-03-05', yayimlandi: '2026-03-05T09:00:00+03:00', gozdenGecirme: null,
  gozdenGecirmeGecti: false, acik: null, surum: 1, dosya: { surumId: 50, tur: 'docx', es: null }, kagittan: false, sistemFormu: null, ozetler: { yayimlanmis: ['duran'], acik: [] }, ...ek,
});
const acik = (ek: Partial<NonNullable<YonetimBelgesiSatiri['acik']>> = {}) => ({ surumId: 60, durum: 'taslak' as const, revNo: null, revTarihi: null, neDegisti: null, dosyaVar: true, ilk: true, eksik: 'Revizyon numarası girin.', geriCevrildi: false, ...ek });
const ortam = (kayitlar: YonetimBelgesiSatiri[] = [], ek: Partial<Ortam> = {}): Ortam => ({ kayitlar, formKodlari: [], geriCevrilenKodlar: [], bolumler: BOLUMLER, bugun: '2026-12-30', ...ek });
const yaz = (s: Satir, h: Satir['h']): Satir => ({ ...s, h: { ...s.h, ...h } });
const kontrol = (l: readonly Satir[], o = ortam()) => { const m = denetle(l, o); return l.map((s) => m.get(s.id)); };
const kisa = (l: readonly Satir[], o = ortam()) => kontrol(l, o).map((x) => x?.kisa);

describe('dosyadan satır', () => {
  it('kod, ad, tür, bölüm ve revizyon addan; tarih üst bilgiden gelir, bilinmeyen boş kalır', () => {
    const s = okut('ORN.KAL.FR.003 SAYIM TUTANAĞI Rev2.docx', { revTarihi: '2026-02-01' });
    expect((['kod', 'ad', 'tur', 'bolum', 'rev', 'tarih', 'kitle'] as const).map((a) => deger(s, a))).toEqual(['ORN.KAL.FR.003', 'Sayım Tutanağı', 'Form', 'ORN-Kalite', '02', '01.02.2026', 'Herkes']);
    const kodsuz = okut('Notlar.pdf', {}, ['Belgeler', 'ORN-Depo']);
    expect([deger(kodsuz, 'kod'), deger(kodsuz, 'bolum'), deger(kodsuz, 'tarih')]).toEqual(['', 'ORN-Depo', '']);
    expect(kisa([kodsuz])).toEqual(['Kod eksik']);
  });

  it('T1: ad ile üst bilgi çelişince kod bekler ve ikisini de yazar, kod yazılınca açılır; revizyon boş kalır', () => {
    const s = okut('ORN.KAL.FR.003 Tutanak Rev02.docx', { kod: 'ORN.KAL.FR.030', revTarihi: '2026-02-01' });
    expect(kontrol([s])[0]).toMatchObject({ tur: 'eksik', kisa: 'Kod belirsiz', neden: expect.stringMatching(/ORN\.KAL\.FR\.003.*ORN\.KAL\.FR\.030/) as string });
    const [duzelen] = olayUygula([s], { hucreler: [{ satir: s.id, sutun: 'kod', deger: 'ORN.KAL.FR.030' }], yeniSatirlar: [] } as unknown as Parameters<typeof olayUygula>[1]);
    expect(kisa([duzelen as Satir])).toEqual(['Yeni']);
    const r = okut('ORN.KAL.FR.004 Tutanak Rev02.docx', { rev: '03', revTarihi: '2026-02-01' });
    expect(deger(r, 'rev')).toBe('');
    expect(kontrol([r])[0]).toMatchObject({ kisa: 'Taslak: rev belirsiz', neden: expect.stringMatching(/Rev 02.*Rev 03/) as string });
  });
});

describe('aynı koddaki dosyalar', () => {
  const F = (rev: string, uzanti: string, ozet?: string) => okut(`ORN.KAL.FR.007 Ad Rev${rev}.${uzanti}`, { revTarihi: '2026-02-01' }, [], ozet);
  it('PDF ile Word tek satır olur, PDF önde durur; aynı dosya ikinci kez alınmaz; iki Word bekler', () => {
    const l = dosyaBirlestir([], [F('01', 'docx', 'w1'), F('01', 'pdf', 'p1'), F('01', 'pdf', 'p1')]);
    expect(l.map((s) => s.dosyalar.map((d) => d.tur))).toEqual([['pdf', 'docx']]);
    expect(kisa(l)).toEqual(['Yeni']);
    expect(kisa(dosyaBirlestir([], [F('01', 'docx'), F('01', 'xlsx')]))).toEqual(['Kod iki kez', 'Kod iki kez']);
  });
  it('T2: revizyonu ayrı PDF ile Word ve aynı revizyonda üç dosya bekler', () => {
    expect(kisa(dosyaBirlestir([], [F('01', 'pdf'), F('02', 'docx')]))).toEqual(['Rev uyuşmuyor', 'Rev uyuşmuyor']);
    expect(kisa(dosyaBirlestir([], [F('01', 'pdf'), F('01', 'docx'), F('01', 'xlsx')]))).toEqual(['Kod iki kez', 'Kod iki kez', 'Kod iki kez']);
  });
  it('T3: en büyük revizyon yazılır, sonuç sıraya bağlı değildir; harfli karışıksa hepsi bekler', () => {
    const l = [F('01', 'docx'), F('03', 'docx'), F('02', 'docx')];
    expect(kisa(dosyaBirlestir([], l))).toEqual(['Eski revizyon', 'Yeni', 'Eski revizyon']);
    expect(kisa(dosyaBirlestir([], l.toReversed()))).toEqual(['Eski revizyon', 'Yeni', 'Eski revizyon']);
    expect(kisa([F('01', 'docx'), yaz(F('02', 'docx'), { rev: 'A' })])).toEqual(['Kod iki kez', 'Kod iki kez']);
  });
});

describe('kayıtlı kod', () => {
  const satir = (h: Satir['h'], ozet?: string) => yaz(okut('ORN.KAL.FR.005 Ad.docx', {}, [], ozet), h);
  it('aynı dosya zaten var; büyük revizyon ne değiştiğini ister ve kayıttaki bilgiler kalır; büyümeyen yazılmaz', () => {
    const o = ortam([belge()]);
    expect(kisa([satir({}, 'duran')], o)).toEqual(['Zaten var']);
    expect(kontrol([satir({ rev: '03', tarih: '01.06.2026' })], o)[0]).toMatchObject({ tur: 'eksik', hucre: 'degisen' });
    expect(kontrol([satir({ rev: '03', tarih: '01.06.2026', degisen: 'ORN' })], o)[0]).toMatchObject({ tur: 'revizyon', varis: 'yururluk', kisa: 'Rev 02 yerine 03' });
    expect(kontrol([satir({ rev: '2', tarih: '01.06.2026', degisen: 'ORN' })], o)[0]?.tur).toBe('hata');
    expect(kontrol([satir({ rev: '03', tarih: '01.06.2020', degisen: 'ORN' })], o)[0]).toMatchObject({ tur: 'taslak' });
  });
  it('açık taslak, onay bekleyen ve kaldırılan kodda satır bekler', () => {
    for (const k of [belge({ acik: acik({ ilk: false }) }), belge({ acik: acik({ durum: 'onay-bekliyor', ilk: false }) }), belge({ durum: 'kaldirildi' })]) {
      expect(['eksik', 'hata']).toContain(kontrol([satir({ rev: '03', tarih: '01.06.2026', degisen: 'ORN' })], ortam([k]))[0]?.tur);
    }
  });
  it('sistem formunun ve tasarlanan formun kodu açılmaz; yalnız ayırıcısı farklı kod uyarılır, durmaz', () => {
    const s = (kod: string) => yaz(okut('ORN.KAL.FR.005 Ad.docx'), { kod, rev: '00', tarih: '01.06.2026' });
    expect(kisa([s('gkk-01'), s('TSR.1')], ortam([], { formKodlari: ['TSR.1'] }))).toEqual(['Kod dolu', 'Kod dolu']);
    expect(kontrol([s('ORN-KAL-FR-005')], ortam([belge()]))[0]).toMatchObject({ tur: 'yeni', neden: expect.stringMatching(/Benzeri var: ORN\.KAL\.FR\.005/) as string });
  });
});

describe('kayıtlı belgenin satırı', () => {
  it('10, 15: yürürlükteki kod, revizyon ve form türü kilitlidir; prosedür forma çevrilemez; değişmeyen satır yazılmaz', () => {
    const b = belge();
    for (const a of ['kod', 'rev', 'tarih', 'degisen', 'tur'] as const) expect(kilit(b, a)).not.toBeNull();
    for (const a of ['ad', 'bolum', 'kitle', 'sistem'] as const) expect(kilit(b, a)).toBeNull();
    const p = belge({ tur: 'prosedur' });
    expect(kilit(p, 'tur')).toBeNull();
    expect(hucreCoz('tur', 'Form', BOLUMLER, p)).toHaveProperty('neden');
    expect(hucreCoz('tur', 'talimat', BOLUMLER, p)).toEqual({ deger: 'Talimat' });
    expect(hucreCoz('tur', 'Liste', BOLUMLER, { ...p, kagittan: true })).toHaveProperty('neden');
    expect(hucreCoz('tur', 'Form', BOLUMLER, belge({ tur: 'talimat', durum: 'taslak', revNo: null, acik: acik({ geriCevrildi: true }) }))).toHaveProperty('neden');
    expect(kontrol([kayitSatiri(b)], ortam([b]))[0]?.tur).toBe('duruyor');
    expect(kisa([yaz(kayitSatiri(b), { ad: 'ORN-Yeni ad' })], ortam([b]))).toEqual(['1 bilgi değişti']);
  });
  it('33: taslağın eksiği tamamlanınca form ve kâğıttan prosedür yürürlüğe, geri çevrilen onaya gider', () => {
    const tamam = { rev: '00', tarih: '01.06.2026' };
    const varis = (ek: Partial<YonetimBelgesiSatiri>) => { const b = belge({ durum: 'taslak', revNo: null, revTarihi: null, acik: acik(), ...ek }); return kontrol([yaz(kayitSatiri(b), tamam)], ortam([b]))[0]?.varis; };
    expect([varis({}), varis({ tur: 'prosedur' }), varis({ tur: 'prosedur', acik: acik({ geriCevrildi: true }) }), varis({ tur: 'liste' }), varis({ acik: acik({ dosyaVar: false }) })]).toEqual(['yururluk', 'kagittan', 'onay', 'onay', null]);
  });
});

it('geri çevrilen kodun yeniden yüklenen prosedürü "Onaya gider" yazar ve nedenini söyler; form ve öteki kodlar etkilenmez', () => {
  const o = ortam([], { geriCevrilenKodlar: ['ORN.KAL.PR.001'] });
  const s = (kod: string, tur: string) => yaz(okut('x.pdf', {}, [], kod + tur), { kod, ad: 'ORN', tur, bolum: 'ORN-Kalite', rev: '00', tarih: '01.02.2026' });
  const [a, b, c] = [kontrol([s('orn.kal.pr.001', 'Prosedür')], o)[0], kontrol([s('ORN.KAL.PR.001', 'Form')], o)[0], kontrol([s('ORN.KAL.PR.002', 'Prosedür')], o)[0]];
  expect([a?.varis, b?.varis, c?.varis]).toEqual(['onay', 'yururluk', 'kagittan']);
  expect(a).toMatchObject({ kisa: expect.stringMatching(/^Onaya gider/) as string, neden: expect.stringMatching(/geri çevrildi.*Genel Müdür Yardımcısı'nın onayına gider/) as string });
  // Kayıtlı taslağın kodu geri çevrilmiş koda çevrilirse de öyledir.
  const t = belge({ tur: 'prosedur', durum: 'taslak', revNo: null, revTarihi: null, acik: acik() });
  expect(kontrol([yaz(kayitSatiri(t), { kod: 'ORN.KAL.PR.001', rev: '00', tarih: '01.06.2026' })], ortam([t], { geriCevrilenKodlar: ['ORN.KAL.PR.001'] }))[0]?.varis).toBe('onay');
});

it('30: tarih ve revizyon ya doğru okunur ya neden yazar; gün ile ay yer değiştirmez', () => {
  const t = (m: string) => hucreCoz('tarih', m, BOLUMLER, null);
  expect([t('1.2.2026'), t('2026-02-01'), t('46054')]).toEqual([{ deger: '01.02.2026' }, { deger: '01.02.2026' }, { deger: '01.02.2026' }]);
  for (const m of ['1/2/26', '31.02.2026', '2026']) expect(t(m)).toHaveProperty('neden');
  expect([hucreCoz('rev', 'Rev.02', BOLUMLER, null), hucreCoz('rev', '2', BOLUMLER, null), hucreCoz('rev', 'a', BOLUMLER, null)]).toEqual([{ deger: '02' }, { deger: '02' }, { deger: 'A' }]);
  expect(hucreCoz('bolum', 'dep', BOLUMLER, null)).toEqual({ deger: 'ORN-Depo' });
  expect(hucreCoz('bolum', 'yok', BOLUMLER, null)).toHaveProperty('neden');
});

it('sıradaki kod bölümün ve türün sonrakidir; o bölümde yoksa 001, düzen bilinmiyorsa verilmez', () => {
  const [kal, dep] = BOLUMLER as [(typeof BOLUMLER)[0], (typeof BOLUMLER)[0]];
  const var_ = ['ORN.KAL.FR.009', 'ORN.KAL.FR.010', 'ORN.KAL.PR.044'];
  expect([siradakiKod('form', kal, var_), siradakiKod('form', dep, var_), siradakiKod('form', kal, ['GKK-01'])]).toEqual(['ORN.KAL.FR.011', 'ORN.DEP.FR.001', null]);
});

it('elle yazılan satır taslaktır; gelecekteki tarih durur', () => {
  const s = bosSatir({ h: { kod: 'ORN.KAL.FR.020', ad: 'ORN', tur: 'Form', bolum: 'ORN-Kalite' } });
  expect(kontrol([s])[0]?.tur).toBe('taslak');
  expect(kontrol([yaz(s, { tarih: '01.01.2027' })])[0]).toMatchObject({ tur: 'hata', hucre: 'tarih' });
});
