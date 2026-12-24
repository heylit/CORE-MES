import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { EksikSatiri } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import {
  belgeDurumlari, defterKur, defterSatirlari, faaliyetSatirlari, gorulemeyenler, kalibrasyonSatirlari, okunamadiSatiri, tedarikciSatirlari, uygunsuzlukSatirlari,
} from './kurallar.ts';
import { ORNEK_PROFIL_ADI, eskiDenetimleriOku } from '../belge-denetimleri/kurallar.ts';

const BUGUN = '2030-01-15';
const ACIK = { ayrinti: true, sayfa: true };
const ozet = (l: readonly EksikSatiri[]) => l.map((s) => [s.anahtar, s.durum, s.kayitlar.map((k) => `${k.ad} ${k.aciklama}`).join('; ')]);
const alet = (id: number, durum: string, vade: string | null, sonuc: string | null = 'uygun') =>
  ({ id, no: `ORN-${String(id)}`, durum, vade, kayitlar: sonuc === null ? [] : [{ sonuc }] });

describe('denetim eksikleri: kalibrasyon', () => {
  test('K1: geçmiş, kayıtsız, uygunsuz ve yaklaşan ayrı satır; en eski üstte; kullanım dışı alet girmez', () => {
    const l = kalibrasyonSatirlari([
      alet(1, 'gecmis', '2030-01-14'), alet(2, 'gecmis', '2029-12-31'), alet(3, 'kayit-yok', null, null), alet(4, 'yaklasan', '2030-01-15'),
      alet(5, 'gecerli', '2030-12-01'), alet(6, 'kullanim-disi', '2029-01-01'), alet(7, 'gecerli', '2030-12-01', 'uygunsuz'),
    ], BUGUN, true);
    assert.deepEqual(ozet(l), [
      ['kalibrasyon-uygunsuz', 'eksik', 'ORN-7 uygunsuz'],
      ['kalibrasyon-gecmis', 'eksik', 'ORN-2 15 gün geçti; ORN-1 1 gün geçti'],
      ['kalibrasyon-kayitsiz', 'eksik', 'ORN-3 kayıt yok'],
      ['kalibrasyon-yaklasan', 'yaklasan', 'ORN-4 bugün doluyor'],
      ['kalibrasyon-gecerli', 'tamam', ''],
    ]);
    assert.equal(l[1]?.kayitlar[0]?.yol, '/kalibrasyon?alet=2');
    assert.match(l[4]?.metin ?? '', /^1 /, 'uygunsuz alet geçerli sayısına girmez');
    assert.deepEqual(l[1]?.maddeler.map((m) => m.belge), ['iso9001', 'as9100', 'eydep']);
  });

  test('alet yoksa "tamam" denmez; sayfası kapalı kişide bağ yok, alet adı var; altıncı kayıt sayıyla', () => {
    assert.deepEqual(ozet(kalibrasyonSatirlari([alet(6, 'kullanim-disi', null)], BUGUN, true)), [['kalibrasyon-yok', 'gorulemiyor', '']]);
    const [s] = kalibrasyonSatirlari([1, 2, 3, 4, 5, 6].map((i) => alet(i, 'gecmis', '2030-01-01')), BUGUN, false);
    assert.deepEqual([s?.kayitlar.length, s?.fazla, s?.kayitlar[0]?.yol, s?.sayfa], [5, 1, null, null]);
  });
});

describe('denetim eksikleri: kalite kayıtları', () => {
  test('faaliyet: dün geçmiş, bugün yaklaşan, 31 gün sonrası listede yok; tarihsiz açık kayıt eksik', () => {
    const f = (no: string, termin: string) => ({ kimlik: `k/${no}`, no, termin });
    const l = faaliyetSatirlari([f('D3', '2030-02-15'), f('D2', '2030-01-15'), f('D1', '2030-01-14'), f('D4', '2030-02-14')], [{ kimlik: 'x', no: 'D5' }], BUGUN, ACIK);
    assert.deepEqual(ozet(l), [
      ['faaliyet-gecmis', 'eksik', 'D1 1 gün geçti'], ['faaliyet-tarihsiz', 'eksik', 'D5 tarih yok'], ['faaliyet-yaklasan', 'yaklasan', 'D2 bugün doluyor; D4 30 gün kaldı'],
    ]);
    assert.equal(l[0]?.kayitlar[0]?.yol, '/kalite-merkezi/dof?ac=k%2FD1');
    assert.deepEqual(l[0]?.maddeler.map((m) => m.belge), ['iso9001', 'as9100', 'iso27001', 'eydep']);
    assert.deepEqual(ozet(faaliyetSatirlari([], [], BUGUN, ACIK)), [['faaliyet-suresinde', 'tamam', '']]);
  });

  test('uygunsuzluk: bekleyen eskiden yeniye, tarihsiz sonda ve sayıda; hiç yoksa tamam', () => {
    const l = uygunsuzlukSatirlari([{ kimlik: 'b', no: 'U2', tarih: '2030-01-15' }, { kimlik: 'a', no: 'U1', tarih: '2030-01-11' }], [{ kimlik: 'c', no: 'U3' }], BUGUN, ACIK);
    assert.deepEqual(ozet(l), [['uygunsuzluk-bekleyen', 'eksik', 'U1 4 gündür bekliyor; U2 bugün açıldı; U3 tarih yok']]);
    assert.match(l[0]?.metin ?? '', /^3 /);
    assert.deepEqual(ozet(uygunsuzlukSatirlari([], [], BUGUN, ACIK)), [['uygunsuzluk-kararli', 'tamam', '']]);
  });

  test('K4: ayrıntı yetkisi yoksa sayı kalır, kayıt adı ve sayfa bağı gelmez', () => {
    const [s] = faaliyetSatirlari([{ kimlik: 'a', no: 'ORN-GIZLI', termin: '2030-01-01' }], [], BUGUN, { ayrinti: false, sayfa: true });
    assert.deepEqual([s?.metin, s?.kayitlar, s?.fazla, s?.sayfa, s?.aciklama], ['1 düzeltici faaliyetin süresi geçmiş', [], 0, null, 'Kayıtların ayrıntısını görme yetkiniz yok.']);
  });
});

describe('denetim eksikleri: tedarikçi', () => {
  test('durum ve tarihe göre ayrılır; muaf tarihsiz firma güncel, askıdaki ve kapsam dışı sayılmaz', () => {
    const t = (ad: string, durum: string | null, sonraki: string | null = null, kaynak: string | null = 'degerlendirme') => ({ ad, durum, sonraki, kaynak });
    const l = tedarikciSatirlari([
      t('Örn A', 'onayli', '2030-01-10'), t('Örn B', 'sartli_onayli', '2030-01-20'), t('Örn C', 'onayli', '2030-12-01'), t('Örn D', 'onayli'),
      t('Örn E', 'onayli', null, 'kalite_kaydi'), t('Örn F', null, null, null), t('Örn G', 'aday'), t('Örn H', 'askida', '2029-01-01'), t('Örn I', 'kapsam_disi'),
    ], BUGUN, ACIK);
    assert.deepEqual(ozet(l), [
      ['tedarikci-gecmis', 'eksik', 'Örn A 5 gün geçti'], ['tedarikci-tarihsiz', 'eksik', 'Örn E tarih yok'],
      ['tedarikci-degerlendirilmemis', 'eksik', 'Örn F kayıt yok; Örn G aday'], ['tedarikci-yaklasan', 'yaklasan', 'Örn B 5 gün kaldı'], ['tedarikci-guncel', 'tamam', ''],
    ]);
    assert.match(l[4]?.metin ?? '', /^2 /);
    assert.deepEqual(ozet(tedarikciSatirlari([], BUGUN, ACIK)), [['tedarikci-yok', 'gorulemiyor', '']]);
  });
});

describe('denetim eksikleri: denetim defteri', () => {
  const kayit = (profiller: Record<string, unknown>) => ({ deger: JSON.stringify({ data: profiller }) });
  let no = 0;
  const denetim = (d: Record<string, unknown>) => ({ id: `d${String(++no)}`, prog: 'as9100', kind: 'audit', type: '1. gözetim', date: '2030-02-01', end: '', status: 'plan', ...d });
  const profil = (ek: Record<string, unknown> = {}) => ({
    profile: { firma: '' }, audits: [], kys: { procs: [{ id: 's1', name: 'Örnek Üretim' }, { id: 's2', name: 'Örnek Satın Alma' }] }, ic: { plan: { rows: [] }, runs: [] }, ...ek,
  });

  const eskiden = (veri: Parameters<typeof eskiDenetimleriOku>[0]) => defterKur(eskiDenetimleriOku(veri) ?? [], [], [], BUGUN);

  test('iç denetim: geçmiş ayın planı eksik, süren görünür, 30 günü aşan eksik, biten yalnız planı kanıtlar; geçen yılın planı bu yılı göstermez', () => {
    const d = (id: number, planTarihi: string, durum: 'planli' | 'suruyor' | 'bitti', baslamaGunu: string | null = null) => ({ no: `DNT-2030-00${String(id)}`, bolum: 'Örnek Bölüm', planTarihi, durum, baslamaGunu });
    const satirlar = (l: ReturnType<typeof d>[]) => ozet(defterSatirlari(defterKur([], [], l, BUGUN), BUGUN));
    assert.deepEqual(satirlar([]), [['ic-denetim-plansiz', 'gorulemiyor', '']]);
    assert.deepEqual(satirlar([d(1, '2030-01-05', 'bitti', '2030-01-05'), d(2, '2030-02-01', 'planli')]), [['ic-denetim-suresinde', 'tamam', '']]);
    assert.deepEqual(satirlar([d(1, '2029-12-20', 'planli'), d(2, '2030-01-20', 'planli'), d(3, '2030-01-10', 'suruyor', '2030-01-12')]), [
      ['ic-denetim-geciken', 'eksik', 'DNT-2030-001 Örnek Bölüm 12.2029'], ['ic-denetim-bu-ay', 'yaklasan', 'DNT-2030-002 Örnek Bölüm 01.2030'],
      ['ic-denetim-suren', 'yaklasan', 'DNT-2030-003 Örnek Bölüm 12.01.2030 tarihinde başladı'],
    ]);
    assert.deepEqual(satirlar([d(1, '2029-12-01', 'suruyor', '2029-12-16')]).map((x) => x[0]), ['ic-denetim-suren', 'ic-denetim-plansiz']);
    assert.deepEqual(satirlar([d(1, '2029-12-01', 'suruyor', '2029-12-15')]).map((x) => x[0]), ['ic-denetim-acik-kalan', 'ic-denetim-plansiz']);
    assert.deepEqual(satirlar([d(1, '2029-12-01', 'bitti', '2029-12-01')]), [['ic-denetim-plansiz', 'gorulemiyor', '']]);
  });

  test('yeni belge denetimi: günü geçen teslim işaretlenene dek eksiktir; yapılan ve iptal girmez; eskiyle tarih sırasına girer', () => {
    const b = (tur: string, tarih: string, ek: object = {}) => ({ belge: 'eydep' as const, tur, sonGun: false, baslangic: tarih, bitis: tarih, durum: 'planli' as const, ...ek });
    const d = defterKur(eskiDenetimleriOku(kayit({ p: profil({ audits: [denetim({ id: 'e1', prog: 'eydep', date: '2030-03-01' })] }) })) ?? [], [
      b('Örnek teslim', '2029-06-01', { sonGun: true }), b('Yapılan teslim', '2029-06-02', { sonGun: true, durum: 'yapildi' }), b('Örnek değerlendirme', '2030-02-10'), b('İptal', '2030-01-20', { durum: 'iptal' }),
    ], [], BUGUN);
    assert.deepEqual(ozet(defterSatirlari(d, BUGUN)), [['son-gun-teslimsiz', 'eksik', 'EYDEP Örnek teslim 01.06.2029, 228 gün geçti'], ['ic-denetim-plansiz', 'gorulemiyor', '']]);
    assert.equal(belgeDurumlari(d, BUGUN).find((x) => x.belge === 'eydep')?.denetim?.tur, 'Örnek değerlendirme');
  });

  test('aynı ad ve günle birden çok teslim tek satırda sayıyla durur; başka gün ayrı kalır', () => {
    const b = (tarih: string) => ({ belge: 'eydep' as const, tur: 'Örnek teslim', sonGun: true, baslangic: tarih, bitis: tarih, durum: 'planli' as const });
    const s = defterSatirlari(defterKur([], [b('2029-06-01'), b('2029-06-01'), b('2029-06-02')], [], BUGUN), BUGUN).find((x) => x.anahtar === 'son-gun-teslimsiz');
    assert.equal(s?.metin, 'Belge kuruluşuna 3 teslimin günü geçti, yapıldı işareti yok');
    assert.deepEqual(s.kayitlar.map((k) => k.aciklama), ['01.06.2029, 228 gün geçti (2 kayıt)', '02.06.2029, 227 gün geçti']);
  });

  test('takvim: günü geçen plan sonuçsuz sayılır; bitiş günü bugün olan geçmemiştir; son günler ayrı; iptal ve biten girmez', () => {
    const d = eskiden(kayit({ p: profil({ audits: [
      denetim({ date: '2030-01-10', end: '2030-01-14' }), denetim({ prog: 'iso9001', type: 'Aşama 1', date: '2030-01-14', end: '2030-01-15' }),
      denetim({ kind: 'deadline', prog: 'eydep', type: 'Örnek teslim', date: '2030-01-20' }), denetim({ kind: 'deadline', type: 'Örnek yanıt', date: '2030-01-01' }), denetim({ kind: 'deadline', type: 'Eski yanıt', date: '2029-12-15' }),
      denetim({ status: 'cancel', date: '2029-01-01' }), denetim({ status: 'done', date: '2029-01-01' }),
    ] }) }));
    assert.ok(d);
    const l = defterSatirlari(d, BUGUN);
    assert.deepEqual(ozet(l), [
      ['denetim-sonucsuz', 'eksik', '1. gözetim 10.01.2030'], ['son-gun-gecen', 'gorulemiyor', 'AS9100 Örnek yanıt 01.01.2030, 14 gün geçti'],
      ['son-gun-yaklasan', 'yaklasan', 'EYDEP Örnek teslim 20.01.2030, 5 gün kaldı'], ['ic-denetim-plansiz', 'gorulemiyor', ''],
    ]);
    assert.deepEqual(l[0]?.maddeler, [{ belge: 'as9100', madde: null }]);
    assert.deepEqual(belgeDurumlari(d, BUGUN).map((b) => [b.belge, b.denetim?.kalanGun ?? null]), [['iso9001', 0], ['as9100', null], ['iso27001', null], ['eydep', null]]);
  });

  test('sıradaki belge denetimi en yakın dış denetimdir; iç denetim ve örnek profil sayılmaz', () => {
    const d = eskiden(kayit({
      p: profil({ audits: [denetim({ date: '2030-03-01' }), denetim({ date: '2030-02-01' }), denetim({ type: 'İç denetim / ön denetim', date: '2030-01-20' })] }),
      demo: profil({ profile: { firma: ORNEK_PROFIL_ADI }, audits: [denetim({ date: '2030-01-16' }), denetim({ date: '2029-01-01' })] }),
    }));
    assert.deepEqual(belgeDurumlari(d, BUGUN)[1], { belge: 'as9100', denetim: { tarih: '2030-02-01', tur: '1. gözetim', kalanGun: 17 } });
    assert.equal(d && defterSatirlari(d, BUGUN).some((s) => s.durum === 'eksik'), false);
  });

  test('K2: bozuk kayıt null (çağıran "okunamadı" der); kayıt hiç yoksa plan görülemiyor', () => {
    for (const deger of ['{bozuk', '[]', '{}', 'null']) assert.equal(eskiDenetimleriOku({ deger }), null, deger);
    const bos = eskiden(null);
    assert.deepEqual(bos && ozet(defterSatirlari(bos, BUGUN)), [['ic-denetim-plansiz', 'gorulemiyor', '']]);
    const s = okunamadiSatiri('faaliyet');
    assert.deepEqual([s.durum, s.kayitlar.length], ['okunamadi', 0]);
  });
});

test('görülemeyenler: saklama süresinin sorumlusu Kalite Yönetim; dört belgenin her birinde elle bakılacak konu var', () => {
  const l = gorulemeyenler();
  assert.equal(l.find((s) => s.anahtar === 'saklama-suresi')?.sorumlu, 'Kalite Yönetim');
  for (const b of ['iso9001', 'as9100', 'iso27001', 'eydep']) assert.ok(l.some((s) => s.maddeler.some((m) => m.belge === b)), b);
  assert.ok(l.every((s) => s.durum === 'gorulemiyor'));
});
