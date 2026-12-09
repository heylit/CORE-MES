import { describe, expect, it } from 'vitest';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { kalemNerede, kalemSatirlari, kalemSuzgeceUyar, miktarMetni, type Kalem } from './nerede.ts';

const kalem = (ek: Partial<Kalem> = {}): Kalem => ({ ad: 'Deneme çubuk', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, ...ek });
const talep = (durum: Talebim['durum'], kalemler: Kalem[] = [kalem()], ek: Partial<Talebim> = {}): Talebim => ({
  id: '00000000-0000-4000-8000-000000000001', no: 'ST-2026-001', baslik: 'Deneme talep', durum, ihtiyacTarihi: '2026-12-10', olusturma: '2026-12-01T08:00:00Z',
  uretimEmriNo: null, kaynak: 'elle', kalemler, ...ek,
});
const nerede = (t: Talebim, i = 0) => kalemNerede(t, t.kalemler[i]!);

describe('K1: talep durumundan nokta ve grup', () => {
  it.each([
    ['taslak', 0, 'satin'], ['teklif_isteniyor', 1, 'satin'], ['degerlendirme', 1, 'satin'], ['onayda', 2, 'satin'],
    ['siparis_verildi', 3, 'yolda'], ['teslim_alindi', 5, 'geldi'],
  ] as const)('%s: nokta %i, grup %s', (durum, sira, grup) => {
    expect(nerede(talep(durum))).toMatchObject({ sira, grup });
  });

  it('iptal: nokta yok, kapalı grup', () => {
    expect(nerede(talep('iptal'))).toMatchObject({ sira: null, metin: 'İptal', grup: 'iptal' });
  });

  it('kalemin siparişi varsa talep onayda olsa da kalem Sipariş noktasındadır; siparişsiz kalem talebin durumunda kalır', () => {
    const t = talep('onayda', [kalem({ siparisTermini: '2026-12-12' }), kalem({ ad: 'Deneme levha' })]);
    expect(nerede(t, 0)).toMatchObject({ sira: 3, grup: 'yolda' });
    expect(nerede(t, 1)).toMatchObject({ sira: 2, grup: 'satin' });
  });

  it('onay bekleyen şartlı alternatif kalemi "Sizi bekliyor" grubuna alır; izin verilmişse almaz', () => {
    const alt = (izin: 'talep' | null) => ({ teklifId: '00000000-0000-4000-8000-000000000901', alternatif: { kalite: '6082', durum: null, yuzey: null, olcu: {} }, nedenler: [], izin, izinZaman: null, izinNotu: null });
    expect(nerede(talep('degerlendirme', [kalem({ sartliAlternatifler: [alt(null)] })])).grup).toBe('sizde');
    expect(nerede(talep('degerlendirme', [kalem({ sartliAlternatifler: [alt('talep')] })])).grup).toBe('satin');
  });

  it('iptal geri alınınca aynı kalem iptal grubundan ait gruba döner', () => {
    expect(nerede(talep('iptal')).grup).toBe('iptal');
    expect(nerede(talep('teklif_isteniyor')).grup).toBe('satin');
  });

  it('veri yoksa uydurulmaz: terminsiz kalemde beklenen ve gecikme boştur, pay sıfırdır', () => {
    expect(nerede(talep('teklif_isteniyor'))).toMatchObject({ beklenen: null, gecGun: null, pay: 0 });
    expect(nerede(talep('siparis_verildi'))).toMatchObject({ beklenen: null, gecGun: null, pay: 0 });
  });
});

describe('K2: beklenen geliş', () => {
  it('sipariş termini istenen günden sonraysa kaç gün geç olduğu yazılır; talep tarihi kalemin tarihi yoksa devreye girer', () => {
    expect(nerede(talep('siparis_verildi', [kalem({ siparisTermini: '2026-12-20', ihtiyacTarihi: '2026-12-10' })]))).toMatchObject({ beklenen: '2026-12-20', gecGun: 10 });
    expect(nerede(talep('siparis_verildi', [kalem({ siparisTermini: '2026-12-13' })]))).toMatchObject({ beklenen: '2026-12-13', gecGun: 3 });
  });

  it('zamanında ya da erken gelen kalemde gecikme yok', () => {
    expect(nerede(talep('siparis_verildi', [kalem({ siparisTermini: '2026-12-10' })])).gecGun).toBeNull();
    expect(nerede(talep('siparis_verildi', [kalem({ siparisTermini: '2026-12-05' })])).gecGun).toBeNull();
  });

  it('istenen gün yoksa gecikme hesaplanmaz', () => {
    expect(nerede(talep('siparis_verildi', [kalem({ siparisTermini: '2026-12-20' })], { ihtiyacTarihi: null })).gecGun).toBeNull();
  });

  it('bölünmüş kalemde firma sayısı pay olarak gelir; sipariş payı bildirilmemişse tek firmadır', () => {
    expect(nerede(talep('siparis_verildi', [kalem({ siparisTermini: '2026-12-20', siparisPayAdedi: 2 })])).pay).toBe(2);
    expect(nerede(talep('siparis_verildi', [kalem({ siparisTermini: '2026-12-20' })])).pay).toBe(1);
  });
});

describe('kalem satırları ve süzgeç', () => {
  it('çok kalemli talep her kalem için ayrı satır verir; satır anahtarı talep ve kalem kimliğidir', () => {
    const t = talep('onayda', [kalem({ id: 'a1' }), kalem({ id: 'a2', ad: 'Deneme levha', siparisTermini: '2026-12-12' }), kalem({ ad: 'Deneme burç' })]);
    const s = kalemSatirlari([t]);
    expect(s.map((x) => x.k.ad)).toEqual(['Deneme çubuk', 'Deneme levha', 'Deneme burç']);
    expect(s.map((x) => x.anahtar)).toEqual([`${t.id}:a1`, `${t.id}:a2`, `${t.id}:2`]);
    expect(s.map((x) => x.n.grup)).toEqual(['satin', 'yolda', 'satin']);
  });

  it('açık süzgeç iptal ve gelmişi çıkarır; hepsi kapalıları da getirir; grup süzgeci yalnız o grubu', () => {
    const g = (grup: 'sizde' | 'satin' | 'yolda' | 'geldi' | 'iptal') => ({ grup });
    expect((['sizde', 'satin', 'yolda', 'geldi', 'iptal'] as const).map((x) => kalemSuzgeceUyar(g(x), 'acik'))).toEqual([true, true, true, false, false]);
    expect((['sizde', 'satin', 'yolda', 'geldi', 'iptal'] as const).map((x) => kalemSuzgeceUyar(g(x), 'hepsi'))).toEqual([true, true, true, true, true]);
    expect(kalemSuzgeceUyar(g('geldi'), 'geldi')).toBe(true);
    expect(kalemSuzgeceUyar(g('satin'), 'geldi')).toBe(false);
  });

  it('miktar yerel biçimle yazılır; sayı olmayan metin aynen kalır', () => {
    expect(miktarMetni('1250.5')).toBe('1.250,5');
    expect(miktarMetni('~')).toBe('~');
  });
});
