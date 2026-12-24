import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { rotalariTopla } from '../../../ortak/rota/kesif.ts';
import { rotalar } from '../rotalar.tsx';
import { menuAlanlari } from './menu.ts';
import { GORUNUMLER, adrestenGorunum, gorunumAdresi } from './gorunumler.ts';
import { ikBicimi, ikSabitleri, motorKur } from './motor.ts';
import { CALISAN, IK_OKUYAN, IK_YONETICI, MUDUR, ikAc, ornekVeri } from './test-ortak.tsx';

// IkYeni parçayı tembel yükler; ilk testin findBy beklemesi (1 sn) soğuk dönüşümü de ödemesin diye
// modüller testlerden önce yüklenir.
beforeAll(async () => { await Promise.all([import('./IkYeni.tsx'), import('./personel/index.tsx'), import('./izin-devam/index.tsx'), import('./bordro/index.tsx'), import('./islemlerim/index.tsx')]); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const sekme = (ad: string) => screen.queryByRole('tab', { name: ad });
const sekmeAdlari = () => within(screen.getByRole('tablist', { name: 'İnsan Kaynakları' })).getAllByRole('tab').map((s) => s.textContent);
// Alanın sayfaları: seçili olanı `cip` ile, hepsini `cipler` ile okur.
const cip = (alan: string, ad: string) => within(screen.getByRole('group', { name: `${alan} sayfaları` })).getByRole('button', { name: ad });
const seciliCip = (alan: string, ad: string) => waitFor(() => { expect(cip(alan, ad).getAttribute('aria-pressed')).toBe('true'); });

describe('İK yeni ekran: rotalar ve adresler', () => {
  it('yollar birbiriyle ve PDKS yoluyla çakışmaz', () => {
    expect(() => rotalariTopla({ 'ik/rotalar.tsx': { rotalar } })).not.toThrow();
  });

  it('her görünümün adresi geri aynı görünüme çözülür; kök adres Bugün ve Benim sayfam', () => {
    for (const g of Object.keys(GORUNUMLER) as (keyof typeof GORUNUMLER)[]) {
      const t = GORUNUMLER[g];
      expect(adrestenGorunum(t.kok, t.adres === '' ? undefined : t.adres)).toBe(g);
    }
    expect(gorunumAdresi('bugun')).toBe('/ik');
    expect(gorunumAdresi('calisan', 'emp_b')).toBe('/ik/calisan/emp_b');
    expect(gorunumAdresi('calisan', 'emp_b', 'belge')).toBe('/ik/calisan/emp_b?bolum=belge');
    expect(gorunumAdresi('ekiptakvim')).toBe('/ik-islemlerim/ekip-takvimi');
    expect(adrestenGorunum('/ik', 'yok')).toBeNull();
  });

  it('motor ve sabitler ortak kaynaktan gelir (211 a); kaynak yoksa null döner', () => {
    const motor = motorKur([{ id: 'emp_a', kind: 'emp', ad: 'Ayşe', soyad: 'Örnek', iseGiris: '2020-01-06', brutMaas: 50000 }], null);
    expect(motor?.fullName(motor.activeEmps()[0])).toBe('Ayşe Örnek');
    expect(ikSabitleri()?.STAGES).toContain('İşe alındı');
    expect(ikBicimi()?.validIBAN('TR00')).toBe(false);
    expect(motorKur([], null, undefined, null)).toBeNull();
    expect(ikSabitleri(null)).toBeNull();
  });

  it('tipli yüzün dönüş biçimi motorla aynı (ISTEK-P1)', () => {
    const motor = motorKur([{ id: 'emp_a', kind: 'emp', ad: 'Ayşe', soyad: 'Örnek', iseGiris: '2020-01-06', brutMaas: 50000 }], null);
    const ayse = motor?.activeEmps()[0];
    if (!motor || !ayse) throw new Error('motor yok');
    const bakiye = motor.leaveBalance(ayse, new Date(2026, 4, 1));
    expect(bakiye.rows.map((r) => r.k)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(bakiye.rows[0]?.ann).toBeInstanceOf(Date);
    expect(typeof bakiye.rows[0]?.note).toBe('string');
    expect(motor.settingsList('primler').every((p) => typeof p.id === 'string' && typeof p.kidem === 'boolean')).toBe(true);
    expect(motor.tesvikById('t0')?.tur).toBe('yok');
    for (const p of motor.settingsList('primler')) expect(motor.primDesc(p)).toMatch(/;/);
    expect(Array.isArray(motor.empPrims(ayse))).toBe(true);
    expect(motor.curBrut(ayse)).toBe(50000);
    expect(Object.keys(motor.benefitCfg(ayse, 'yemek')).sort()).toEqual(['deger', 'hesap', 'kisisel', 'yontem']);
    expect(motor.docList().length).toBeGreaterThan(0);
    expect(motor.missingDocs(ayse)).toEqual(motor.docList());
  });
});

describe('İK yeni ekran: gezinme', () => {
  it('altı alan sekmedir; alanın sayfaları altında durur ve her biri kendi adresini açar', async () => {
    ikAc('/ik/izinler');
    expect(await screen.findByRole('tab', { name: 'Zaman', selected: true })).toBeTruthy();
    expect(sekmeAdlari()).toEqual(['Bugün', 'Çalışanlar', 'Zaman', 'Bordro', 'Gelişim', 'Yönetim']);
    await seciliCip('Zaman', 'İzinler');
    fireEvent.click(cip('Zaman', 'Devam ve mesai'));
    expect(await screen.findByRole('heading', { name: 'Devam ve mesai' })).toBeTruthy();
    await seciliCip('Zaman', 'Devam ve mesai');
    fireEvent.click(sekme('Bordro') as HTMLElement);
    expect(await screen.findByRole('tab', { name: 'Bordro', selected: true })).toBeTruthy();
    await seciliCip('Bordro', 'Bordro');
  });

  it('eski on yedi sayfanın hepsi altı alandan birindedir; tek sayfalı alan alt sıra çizmez', async () => {
    const alanlar = menuAlanlari('/ik').map((a) => [a.baslik, a.maddeler.map((m) => m.baslik)]);
    expect(alanlar).toEqual([
      ['Bugün', ['Bugün']], ['Çalışanlar', ['Personel', 'Organizasyon']], ['Zaman', ['İzinler', 'Devam ve mesai', 'PDKS aktar', 'Vardiyalar ve tatiller']],
      ['Bordro', ['Bordro', 'BES takibi', 'Hesaplamalar', 'Maliyet planı']], ['Gelişim', ['Performans', 'Eğitim', 'İşe alım']],
      ['Yönetim', ['Raporlar', 'Değişiklik günlüğü', 'Ayarlar']],
    ]);
    ikAc('/ik');
    expect(await screen.findByRole('tab', { name: 'Bugün', selected: true })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Bugün sayfaları' })).toBeNull();
  });

  it('başka modülün sayfası (PDKS) aynı çatıyla açılır: başlığı, Ara ve Yardım yerinde; İK kaydını okuyamayana araçlar çizilmez', async () => {
    ikAc('/ik/pdks', { kullanici: IK_YONETICI });
    expect(await screen.findByRole('heading', { name: 'PDKS aktar' })).toBeTruthy();
    await seciliCip('Zaman', 'PDKS aktar');
    fireEvent.click(await screen.findByRole('button', { name: 'Ara' }));
    expect(await screen.findByRole('dialog', { name: 'Ara' })).toBeTruthy();
    cleanup();
    ikAc('/ik/pdks', { kullanici: { ...IK_YONETICI, islemler: IK_YONETICI.islemler.filter((i) => i !== 'ik.oku') } });
    expect(await screen.findByRole('heading', { name: 'PDKS aktar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ara' })).toBeNull();
    expect(vi.mocked(fetch).mock.calls.filter(([adres]) => String(adres).includes('/ik/veri'))).toEqual([]);
  });

  it('kişinin açamadığı sayfa alt sırada çıkmaz: PDKS aktarımı ve vardiya kendi yetkisini ister', async () => {
    ikAc('/ik/izinler', { kullanici: IK_OKUYAN });
    expect(await screen.findByRole('tab', { name: 'Zaman', selected: true })).toBeTruthy();
    const adlar = within(screen.getByRole('group', { name: 'Zaman sayfaları' })).getAllByRole('button').map((d) => d.textContent);
    expect(adlar).toEqual(['İzinler', 'Devam ve mesai']);
  });

  it('eski Pano ve Yapılacaklar adresleri Bugün ekranını açar', async () => {
    for (const yol of ['/ik/pano', '/ik/yapilacaklar']) {
      ikAc(yol);
      expect(await screen.findByRole('heading', { name: 'Bugün' }), yol).toBeTruthy();
      cleanup();
    }
  });

  it('ayrıntı sayfasında alanı ve üst sayfası seçili görünür', async () => {
    ikAc('/ik/calisan/emp_b');
    expect(await screen.findByRole('tab', { name: 'Çalışanlar', selected: true })).toBeTruthy();
    await seciliCip('Çalışanlar', 'Personel');
  });

  it('İK okuması olmayan kişi İK sayfasının görünümlerini açamaz', async () => {
    ikAc('/ik/bordro', { kullanici: CALISAN, veri: ornekVeri({ rol: 'calisan', personelKimlik: 'emp_c' }) });
    expect(await screen.findByText('Bu görünüm bulunamadı ya da size açık değil.')).toBeTruthy();
  });
});

describe('İK yeni ekran: İK İşlemlerim ve 214 a', () => {
  it('çalışan ekip maddelerini görmez', async () => {
    ikAc('/ik-islemlerim', { kullanici: CALISAN, veri: ornekVeri({ rol: 'calisan', personelKimlik: 'emp_c' }) });
    expect(await screen.findByRole('tab', { name: 'Benim sayfam', selected: true })).toBeTruthy();
    expect(sekme('Mesailerim')).toBeTruthy();
    expect(sekme('Onaylar')).toBeNull();
    expect(sekme('Ekip')).toBeNull();
  });

  it('izin onayı olan yönetici ekip maddelerini görür', async () => {
    ikAc('/ik-islemlerim/onaylar', { kullanici: MUDUR, veri: ornekVeri({ rol: 'yonetici', personelKimlik: 'emp_a' }) });
    expect(await screen.findByRole('tab', { name: 'Onaylar', selected: true })).toBeTruthy();
    expect(sekme('Ekip ve izin takvimi')).toBeTruthy();
  });

  it('ekibi olan ama izin onayı olmayan kişi Onaylar adresini açamaz', async () => {
    ikAc('/ik-islemlerim/onaylar', { kullanici: CALISAN, veri: ornekVeri({ rol: 'yonetici', personelKimlik: 'emp_a' }) });
    expect(await screen.findByText('Bu görünüm bulunamadı ya da size açık değil.')).toBeTruthy();
  });
});

describe('İK yeni ekran: salt okunur', () => {
  it('yazma işlemi olmayan kişiye salt okunur şeridi çıkar', async () => {
    ikAc('/ik', { kullanici: IK_OKUYAN, veri: ornekVeri({ saltOkunur: true }) });
    expect(await screen.findByText('Bu kayıtları yalnızca görüntüleyebilirsiniz.')).toBeTruthy();
  });
  it('yazabilen kişide şerit yok', async () => {
    ikAc('/ik', { kullanici: IK_YONETICI });
    expect(await screen.findByRole('tab', { name: 'Bugün', selected: true })).toBeTruthy();
    expect(screen.queryByText('Bu kayıtları yalnızca görüntüleyebilirsiniz.')).toBeNull();
  });
});

describe('İK yeni ekran: eski ekrandan taşınan araçlar (1614)', () => {
  it('kişi sayfasındaki izin talebi gerçek formu açar, yer tutucu kalmadı', async () => {
    ikAc('/ik/calisan/emp_b');
    fireEvent.click(await screen.findByRole('button', { name: 'İzin talebi' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni izin' });
    expect(within(pencere).queryByText('Bu görünüm hazırlanıyor')).toBeNull();
    expect(await within(pencere).findByLabelText(/İzin türü/)).toBeTruthy();
  });

  it('Ara kişiyi bulur, Enter kişi sayfasını açar', async () => {
    ikAc('/ik');
    fireEvent.click(await screen.findByRole('button', { name: 'Ara' }));
    const kutu = within(await screen.findByRole('dialog', { name: 'Ara' })).getByRole('combobox');
    fireEvent.change(kutu, { target: { value: 'mehmet' } });
    expect(screen.getByRole('option', { name: /Mehmet Deneme/ })).toBeTruthy();
    fireEvent.keyDown(kutu, { key: 'Enter' });
    expect(await screen.findByRole('tab', { name: 'Çalışanlar', selected: true })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Ara' })).toBeNull();
  });

  it('reddedilen: salt okuyan aramada personel ekle görmez', async () => {
    ikAc('/ik', { kullanici: IK_OKUYAN, veri: ornekVeri({ saltOkunur: true }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Ara' }));
    fireEvent.change(within(await screen.findByRole('dialog', { name: 'Ara' })).getByRole('combobox'), { target: { value: 'ekle' } });
    const islemler = screen.getAllByRole('option').map((o) => o.textContent).filter((t) => t?.startsWith('İşlem'));
    expect(islemler).toEqual(['İşlemAday ekle']);
  });

  it('Yardım ve F1 kılavuzu içeriğin yanında panel olarak açar (1617 a); sayfa kullanılır kalır', async () => {
    ikAc('/ik');
    fireEvent.click(await screen.findByRole('button', { name: /Yardım/ }));
    const kilavuz = await screen.findByRole('complementary', { name: 'Kullanım kılavuzu' });
    expect(within(kilavuz).getByText('Bu sayfa hakkında')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Bugün', selected: true })).toBeTruthy();
    fireEvent.click(within(kilavuz).getByRole('button', { name: 'Kılavuzu kapat' }));
    expect(screen.queryByRole('complementary', { name: 'Kullanım kılavuzu' })).toBeNull();
    fireEvent.keyDown(window, { key: 'F1' });
    expect(await screen.findByRole('complementary', { name: 'Kullanım kılavuzu' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Kılavuzu kapat' }), { key: 'Escape' });
    expect(screen.queryByRole('complementary', { name: 'Kullanım kılavuzu' })).toBeNull();
  });

  it('kılavuzdaki "İlgili sayfayı aç" Ayarlar\'ın ilgili bölümünü seçer (1617 a)', async () => {
    ikAc('/ik');
    fireEvent.click(await screen.findByRole('button', { name: /Yardım/ }));
    const kilavuz = await screen.findByRole('complementary', { name: 'Kullanım kılavuzu' });
    fireEvent.click(within(kilavuz).getByRole('button', { name: /SGK teşvikleri/ }));
    fireEvent.click(within(kilavuz).getByRole('button', { name: 'İlgili sayfayı aç' }));
    expect(await screen.findByRole('tab', { name: 'Yönetim', selected: true })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Teşvikler', pressed: true })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Kullanım kılavuzu' })).toBeTruthy();
  });
});

describe('İK yeni ekran: aramadan doğrudan form (1617 a)', () => {
  const ara = async (adres: string, q: string, kullanici = IK_YONETICI) => {
    ikAc(adres, { kullanici });
    fireEvent.click(await screen.findByRole('button', { name: 'Ara' }));
    const kutu = within(await screen.findByRole('dialog', { name: 'Ara' })).getByRole('combobox');
    fireEvent.change(kutu, { target: { value: q } });
    fireEvent.click(screen.getByRole('option', { name: new RegExp(q) }));
  };

  it('Görüşme planla ve Aday ekle formu sayfa değiştirmeden açar', async () => {
    await ara('/ik/personel', 'Görüşme planla');
    expect(await screen.findByRole('dialog', { name: /görüşme/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Çalışanlar', selected: true })).toBeTruthy();
    cleanup();
    await ara('/ik/personel', 'Aday ekle');
    expect(await screen.findByRole('dialog', { name: /aday/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Çalışanlar', selected: true })).toBeTruthy();
  });

  it('Toplu zam bordroya geçip formu, Personel aktar personele geçip aktarmayı açar', async () => {
    await ara('/ik', 'Toplu ücret güncelle');
    expect(await screen.findByRole('dialog', { name: 'Toplu ücret güncelleme' })).toBeTruthy();
    // Bordro parçası ilk kez açılıyorsa gezinme pencereden sonra biter.
    expect(await screen.findByRole('tab', { name: 'Bordro', selected: true })).toBeTruthy();
    cleanup();
    await ara('/ik', 'Personel aktar');
    expect(await screen.findByRole('tab', { name: 'Çalışanlar', selected: true })).toBeTruthy();
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('Yeni parametre dönemi formu açar', async () => {
    await ara('/ik', 'Yeni parametre dönemi');
    expect(await screen.findByRole('dialog', { name: 'Yeni parametre dönemi' })).toBeTruthy();
  });

  it('reddedilen: yazamayan kişide işlem formu açmaz, sayfayı açar', async () => {
    await ara('/ik', 'Toplu ücret güncelle', IK_OKUYAN);
    expect(await screen.findByRole('tab', { name: 'Bordro', selected: true })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
