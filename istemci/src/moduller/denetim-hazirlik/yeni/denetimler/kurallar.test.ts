import { describe, expect, it } from 'vitest';
import type { IcDenetimSatiri } from '#paylasilan/sozlesme/ic-denetimler.ts';
import { ayir, bosForm, cevaptanForm, denetciSecenekleri, denetimRozeti, govde, gunEkle, hatalari, listeOner, siradakiCevapsiz, taslaklariOku, taslaklariSakla } from './kurallar.ts';

const BUGUN = '2030-01-15';
const satir = (ek: Partial<IcDenetimSatiri>): IcDenetimSatiri => ({
  id: 1, no: 'D-1', departman: { no: 3, ad: 'Örnek Bölüm' }, liste: { id: 7, ad: 'Örnek liste' }, denetci: { id: 5, ad: 'Deneme Kişi' }, planTarihi: '2030-01-20',
  durum: 'planli', baslama: null, bitis: null, soruSayisi: null, cevapSayisi: 0, uygunDegil: 0, surum: 1, ...ek,
});

describe('iç denetim kuralları', () => {
  it('cevap gövdesi yalnız sonucun istediği alanları taşır', () => {
    const dolu = { ...bosForm('uygun_degil', BUGUN), surum: 2, gorulen: ' Görülen ', sorumluId: '4', bakilmamaNedeni: 'eski' };
    expect(govde(9, dolu)).toEqual({ soruId: 9, sonuc: 'uygun_degil', surum: 2, gorulen: 'Görülen', bakilmamaNedeni: null, sorumluId: 4, takipTarihi: '2030-02-14', seviye: 'minor' });
    expect(govde(9, { ...dolu, sonuc: 'gozlem' })).toMatchObject({ gorulen: 'Görülen', sorumluId: null, takipTarihi: null, seviye: null });
    expect(govde(9, { ...dolu, sonuc: 'bakilmadi', gorulen: ' ' })).toMatchObject({ gorulen: null, bakilmamaNedeni: 'eski', sorumluId: null });
  });

  it('eksik alan sonuca göre söylenir; Uygun hiçbir alan istemez', () => {
    expect(hatalari(bosForm('uygun', BUGUN))).toEqual({});
    expect(Object.keys(hatalari({ ...bosForm('uygun_degil', BUGUN), takipTarihi: '' }))).toEqual(['gorulen', 'sorumluId', 'takipTarihi']);
    expect(Object.keys(hatalari(bosForm('gozlem', BUGUN)))).toEqual(['gorulen']);
    expect(Object.keys(hatalari(bosForm('bakilmadi', BUGUN)))).toEqual(['bakilmamaNedeni']);
  });

  it('uygun olmayan cevap düzeltilirken sorumlusu, tarihi ve seviyesi korunur', () => {
    const c = { sonuc: 'uygun_degil' as const, gorulen: 'x', bakilmamaNedeni: null, sorumlu: { id: 4, ad: 'K' }, takipTarihi: '2030-03-01', seviye: 'major' as const, cevaplayan: { id: 5, ad: 'D' }, zaman: '', surum: 1, dof: null, fotograflar: [] };
    expect(cevaptanForm(c, BUGUN)).toMatchObject({ sorumluId: '4', takipTarihi: '2030-03-01', seviye: 'major' });
  });

  it('sıradaki cevapsız soru önce ileride, yoksa baştan aranır; hepsi cevaplıysa yoktur', () => {
    const l = [{ cevap: null }, { cevap: 1 }, { cevap: null }, { cevap: 1 }];
    expect([siradakiCevapsiz(l, 0), siradakiCevapsiz(l, 2), siradakiCevapsiz(l, 3), siradakiCevapsiz(l, -1)]).toEqual([2, 0, 0, 0]);
    expect(siradakiCevapsiz([{ cevap: 1 }], 0)).toBeNull();
  });

  it('rozet: bugünkü plan gecikmiş değildir; bu ay ve ileri tarih ayrılır', () => {
    const metin = (ek: Partial<IcDenetimSatiri>) => denetimRozeti(satir(ek), BUGUN).metin;
    expect([metin({ planTarihi: '2030-01-14' }), metin({ planTarihi: BUGUN }), metin({ planTarihi: '2030-02-01' })]).toEqual(['Gecikti', 'Bu ay', 'Planlı']);
    expect(metin({ durum: 'suruyor', soruSayisi: 12, cevapSayisi: 5 })).toBe('Sürüyor: 5 / 12');
    expect(metin({ durum: 'suruyor', soruSayisi: 12, cevapSayisi: 12 })).toBe('12 / 12, bitirilmeyi bekliyor');
    expect([metin({ durum: 'bitti' }), metin({ durum: 'bitti', uygunDegil: 2 })]).toEqual(['Bitti', 'Bitti: 2 uygun değil']);
  });

  it('süren denetim en üsttedir, planlar tarih sırasındadır; kapananlar ayrılır', () => {
    const { siradaki, kapanan } = ayir([satir({ id: 1, planTarihi: '2030-03-01' }), satir({ id: 2, durum: 'bitti' }), satir({ id: 3, planTarihi: '2030-02-01' }), satir({ id: 4, durum: 'suruyor', planTarihi: '2030-04-01' }), satir({ id: 5, durum: 'iptal' })]);
    expect(siradaki.map((d) => d.id)).toEqual([4, 3, 1]);
    expect(kapanan.map((d) => d.id)).toEqual([2, 5]);
  });

  it('bölümün listesi, yoksa tek ortak liste önerilir; birden çoksa kişi seçer', () => {
    const ortak = { id: 1, ad: 'Ortak', departmanNo: null }; const kendi = { id: 2, ad: 'Bölümün', departmanNo: 3 };
    expect([listeOner([ortak, kendi], '3'), listeOner([ortak, kendi], '4'), listeOner([ortak, { ...ortak, id: 9 }], '4'), listeOner([kendi], '4')]).toEqual(['2', '1', '', '']);
  });

  it('denetçi listesinde bölümün kendi çalışanı yoktur; bölümü bilinmeyen işaretlenir', () => {
    const l = [{ id: 1, ad: 'A', departmanNo: 3, kademe: null }, { id: 2, ad: 'B', departmanNo: 4, kademe: 'bas_denetci' as const }, { id: 3, ad: 'C', departmanNo: null, kademe: null }];
    expect(denetciSecenekleri(l, '3').map((x) => x.baslik)).toEqual(['B (Baş denetçi)', 'C (kademe yazılmamış, bölümü bilinmiyor)']);
  });

  it('gün ekleme ay ve yıl sonunu geçer', () => { expect(gunEkle('2029-12-15', 30)).toBe('2030-01-14'); });

  it('taslak kişiye ve denetime bağlıdır', () => {
    const t = { 1: { ...bosForm('gozlem', BUGUN), gorulen: 'Benim' } };
    taslaklariSakla(5, 11, t);
    expect([taslaklariOku(5, 11), taslaklariOku(6, 11), taslaklariOku(5, 12)]).toEqual([t, {}, {}]);
    taslaklariSakla(5, 11, {});
    expect(sessionStorage).toHaveLength(0);
  });
});
