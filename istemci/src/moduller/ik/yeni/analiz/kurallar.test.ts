import { describe, expect, it } from 'vitest';
import type { IkIzinOnayi } from '#paylasilan/sozlesme/ik.ts';
import { izinOnayi } from '../test-ortak.tsx';
import type { IkYetkisi } from '../yetki.ts';
import { ALAN_ADLARI } from './alanlar.ts';
import {
  acikGorevler, bugunOzeti, engelliYukumlulugu, gorevDurumuDegistir, gorevler, geriAlinabilir, geriAlmaKaydi, geriGetirilebilir, gunlukCsv, gunlukGruplari, gunlukSuz, gunlukYazabilir,
  kayitEtiketi, rapor, sonGunMetni, type AnalizMotoru, type AnalizVerisi, type GunlukSatiri,
} from './kurallar.ts';

// Sentetik veri: ad ve kimlikler uydurmadır.
const BUGUN = new Date(2026, 9, 15);

const motor = (ek: Partial<AnalizMotoru> = {}): AnalizMotoru => ({
  aktifMi: (p, t) => !p.cikisTarihi || new Date(p.cikisTarihi) > (t ?? BUGUN),
  izinBakiyesi: () => ({ kalan: 5, sonrakiGun: 14 }),
  eksikBelgeler: () => [],
  guncelBrut: () => 40000,
  aydaCalisiyor: (p) => !p.cikisTarihi,
  yaka: (p) => (p.departmanId === 'dept_ofis' ? 'Beyaz yaka' : 'Mavi yaka'),
  kademe: () => 'Uzman',
  yakalar: ['Beyaz yaka', 'Mavi yaka'],
  kademeler: ['Uzman'],
  donemBaslangiclari: () => ['2026-01-01', '2026-07-01'],
  ayar: () => undefined,
  ...ek,
});

const veri = (ek: Partial<AnalizVerisi> = {}): AnalizVerisi => ({
  personel: [
    { id: 'emp_a', kind: 'emp', ad: 'Deneme', soyad: 'Bir', departmanId: 'dept_ofis', iseGiris: '2020-03-01', tckn: '1', sgkNo: '1' },
    { id: 'emp_b', kind: 'emp', ad: 'Deneme', soyad: 'İki', departmanId: 'dept_atolye', iseGiris: '2026-10-01', tckn: '1', sgkNo: '1' },
  ],
  departmanlar: [{ id: 'dept_ofis', kind: 'dept', ad: 'Ofis' }, { id: 'dept_atolye', kind: 'dept', ad: 'Atölye' }],
  izinler: [], izinOnaylari: new Map(), devam: [], egitimler: [], gorusmeler: [], adaylar: [], pozisyonlar: [], bordrolar: [], performanslar: [], ben: null, gorevDurumu: {},
  ...ek,
} as AnalizVerisi);

describe('engelli çalışan yükümlülüğü (4857 md. 30)', () => {
  it('yarıma kadar kesir atılır, yarım ve fazlası tama çıkar; eşik altında yükümlülük yoktur', () => {
    expect([49, 50, 66, 83, 84, 116, 117].map((n) => engelliYukumlulugu(n, 50, 3))).toEqual([0, 2, 2, 2, 3, 3, 4]);
  });

  it('50 kişide bir engelli çalışan yetmez: iş çıkar, rapor aynı sayıyı verir', () => {
    const personel = Array.from({ length: 50 }, (_, i) => ({ ...veri().personel[0]!, id: `emp_${String(i)}`, ...(i === 0 ? { engelDurumu: '1. derece' } : {}) }));
    const isler = (sayi: number) => gorevler(veri({ personel: personel.map((p, i) => (i < sayi ? { ...p, engelDurumu: '1. derece' } : p)) }), motor(), BUGUN).map((g) => g.baslik).filter((x) => x.startsWith('Engelli'));
    expect(isler(1)).toEqual(['Engelli çalışan yükümlülüğü karşılanmıyor (1/2)']);
    expect(isler(2)).toEqual([]);
    expect(rapor(veri({ personel }), motor(), BUGUN, String).engelliGerek).toBe(2);
  });
});

const izinKaydi = (ek: Record<string, unknown> = {}) => ({ id: 'leave_1', kind: 'leave', empId: 'emp_a', durum: 'Beklemede', baslangic: '2026-10-20', bitis: '2026-10-21', gun: 2, tur: 'Yıllık izin', ...ek });
const onayi = (ek: Partial<IkIzinOnayi>) => new Map([['leave_1', izinOnayi(ek)]]);
const isi = (ek: Partial<AnalizVerisi>, anahtar: string, m = motor()) => gorevler(veri(ek), m, BUGUN).find((g) => g.anahtar.startsWith(anahtar));
const ikinci = (ek: Record<string, unknown>) => ({ personel: [veri().personel[0]!, { ...veri().personel[1]!, ...ek }] } as Partial<AnalizVerisi>);

describe('Bugün: durum ve yaklaşanlar', () => {
  it('aktif sayı ve bugün izinde olan; bekleyen izin izinde sayılmaz', () => {
    const o = bugunOzeti(veri({ izinler: [izinKaydi({ id: 'l1', durum: 'Onaylandı', baslangic: '2026-10-14', bitis: '2026-10-15' }), izinKaydi({ id: 'l2', baslangic: '2026-10-14', bitis: '2026-10-15' })] } as Partial<AnalizVerisi>), motor(), BUGUN);
    expect(o.aktif).toBe(2);
    expect(o.bugunIzinde.map((l) => l.id)).toEqual(['l1']);
  });

  it('deneme ve sözleşme bitişi yaklaşanlarda yinelenmez, yalnız iştir', () => {
    const v = veri(ikinci({ denemeBitis: '2026-10-30', sozlesmeBitis: '2026-11-05', dogumTarihi: '1990-10-20' }));
    expect(bugunOzeti(v, motor(), BUGUN).olaylar.map((o) => o.tur)).toEqual(['Doğum günü']);
    expect(gorevler(v, motor(), BUGUN).filter((g) => /^(deneme|soz):/.test(g.anahtar)).map((g) => g.grup)).toEqual(['sureli', 'sureli']);
  });
});

describe('Bugün: işler', () => {
  it('bekleyen mesai ve kadro da onay bekleyenlerdedir ve reddedilecekse kaydın yerini açan düğme taşır', () => {
    const mesai = isi({ devam: [{ id: 'att_1', kind: 'att', empId: 'emp_b', tarih: '2026-10-14', tur: 'Fazla mesai', saat: 2, onay: 'Beklemede' }] } as Partial<AnalizVerisi>, 'att:');
    expect([mesai?.grup, mesai?.dugmeler.map((d) => d.eylem)]).toEqual(['onay', [{ tur: 'mesai-onay', devam: 'att_1' }, { tur: 'git', gorunum: 'devam' }]]);
    const kadro = isi({ pozisyonlar: [{ id: 'job_1', kind: 'job', baslik: 'Örnek', durum: 'Onay bekliyor' }] } as Partial<AnalizVerisi>, 'jobappr:');
    expect([kadro?.grup, kadro?.dugmeler.map((d) => d.eylem)]).toEqual(['onay', [{ tur: 'kadro-onay', pozisyon: 'job_1' }, { tur: 'git', gorunum: 'pozisyon', kimlik: 'job_1' }]]);
  });

  it('kimse kendi iznine ve mesaisine karar düğmesi görmez; mesai satırı nedenini yazar', () => {
    const kendi = { ben: 'emp_a', izinler: [izinKaydi()], devam: [{ id: 'att_1', kind: 'att', empId: 'emp_a', tarih: '2026-10-14', tur: 'Fazla mesai', saat: 2, onay: 'Beklemede' }] } as Partial<AnalizVerisi>;
    expect(isi(kendi, 'leave:')?.dugmeler.map((d) => d.eylem.tur)).toEqual(['git']);
    expect(isi(kendi, 'att:')?.aciklama).toMatch(/Kendi kaydınız/);
    expect(isi(kendi, 'att:')?.dugmeler.map((d) => d.eylem.tur)).toEqual(['git']);
  });

  it('kişinin işi kartın ilgili bölümünü açar', () => {
    const bolum = (g: ReturnType<typeof isi>) => g?.dugmeler.map((d) => (d.eylem.tur === 'git' ? `${d.eylem.gorunum}:${d.eylem.kimlik ?? ''}:${d.eylem.bolum ?? ''}` : d.eylem.tur));
    expect(bolum(isi(ikinci({ denemeBitis: '2026-10-30' }), 'deneme:'))).toEqual(['calisan:emp_b:gelisim']);
    expect(bolum(isi(ikinci({ sozlesmeBitis: '2026-11-05' }), 'soz:'))).toEqual(['calisan:emp_b:is']);
    expect(bolum(isi({}, 'sgkin:'))).toEqual(['belge', 'calisan:emp_b:belge']);
    expect(bolum(isi(ikinci({ cikisTarihi: '2026-10-10' }), 'sgkout:'))).toEqual(['cikis-sgk', 'calisan:emp_b:ayrilis']);
    expect(bolum(isi({}, 'pay:'))).toEqual(['bordro:2026-09:']);
  });

  it('deneme değerlendirmesinin son günü bitimden yedi gün öncesidir; iş otuz gün kala çıkar', () => {
    expect(isi(ikinci({ denemeBitis: '2026-11-14' }), 'deneme:')?.son).toBe('2026-11-07');
    expect(isi(ikinci({ denemeBitis: '2026-11-15' }), 'deneme:')).toBeUndefined();
  });

  it('belirli süreli sözleşme altmış gün kala iş olur', () => {
    expect(isi(ikinci({ sozlesmeBitis: '2026-12-14' }), 'soz:')?.son).toBe('2026-12-14');
    expect(isi(ikinci({ sozlesmeBitis: '2026-12-15' }), 'soz:')).toBeUndefined();
  });

  it('altıncı ay değerlendirmesi bir ay kala çıkar, değerlendirme girilince düşer', () => {
    const g = ikinci({ iseGiris: '2026-05-01' });
    expect(isi(g, 'alti:')?.son).toBe('2026-11-01');
    expect(isi({ ...g, performanslar: [{ id: 'perf_1', kind: 'perf', empId: 'emp_b', tarih: '2026-10-12' }] } as Partial<AnalizVerisi>, 'alti:')).toBeUndefined();
    expect(isi(ikinci({ iseGiris: '2026-06-01' }), 'alti:')).toBeUndefined();
  });

  it('eksik belgeler ayrı gruptadır ve her belge kendi işaretleme düğmesidir', () => {
    const g = isi({}, 'docs:emp_a', motor({ eksikBelgeler: () => ['Belge A', 'Belge B'] }));
    expect(g?.grup).toBe('eksik');
    expect(g?.dugmeler.slice(0, 2).map((d) => d.eylem)).toEqual([{ tur: 'belge', personel: 'emp_a', belge: 'Belge A' }, { tur: 'belge', personel: 'emp_a', belge: 'Belge B' }]);
  });

  it('eksi izin bakiyesi ve eksik kimlik numarası izlenen iştir', () => {
    expect(isi({}, 'eksi:', motor({ izinBakiyesi: () => ({ kalan: -2, sonrakiGun: 14 }) }))).toMatchObject({ grup: 'izle', ton: 'bad' });
    expect(isi({}, 'kimlik:')).toBeUndefined();
    expect(isi(ikinci({ sgkNo: '' }), 'kimlik:')?.dugmeler[0]?.eylem).toEqual({ tur: 'git', gorunum: 'calisan', kimlik: 'emp_b', bolum: 'kimlik' });
  });

  it('bekleyen izin karar düğmeleri taşır; yeni girişte SGK bildirgesi gecikmiş görünür', () => {
    const g = gorevler(veri({ izinOnaylari: onayi({}), izinler: [{ id: 'leave_1', kind: 'leave', empId: 'emp_a', durum: 'Beklemede', baslangic: '2026-10-20', bitis: '2026-10-21', gun: 2, tur: 'Yıllık izin' }] } as Partial<AnalizVerisi>), motor(), BUGUN);
    const izin = g.find((x) => x.anahtar === 'leave:leave_1');
    expect(izin?.dugmeler.map((d) => d.eylem.tur)).toEqual(['izin-karar', 'izin-karar']);
    expect(izin?.aciklama, 'Onaylar ekranıyla aynı cümle: 9 - 2').toContain('Onaylanırsa kalan yıllık izin 7 gün');
    expect([izin?.grup, izin?.kova]).toEqual(['onay', 'week']);
    expect(g.find((x) => x.anahtar === 'sgkin:emp_b')?.kova).toBe('late');
  });

  it('4879-2: sırası başkasında olan izin izlenir; kimde ve kaç gündür beklediği, onaycısı olmayan ve sorumlusu tanımsız kişi görünür', () => {
    const v = (ek: Partial<IkIzinOnayi>) => ({ izinler: [izinKaydi({ talepTarihi: '2026-10-10' })], izinOnaylari: onayi(ek) } as unknown as Partial<AnalizVerisi>);
    const izle = isi(v({ sirada: 2, benim: false, onaycilar: ['Onaycı 2'], beri: '2026-10-12T08:00:00Z' }), 'leave:');
    expect([izle?.grup, izle?.dugmeler.map((d) => d.eylem.tur)]).toEqual(['izle', ['git']]);
    expect(izle?.aciklama).toContain('Genel Müdür Yardımcısı onayında: Onaycı 2, 3 gündür');
    expect(isi(v({ benim: false }), 'leave:')?.aciklama, 'ilk basamakta talep tarihinden').toContain('Birim sorumlusu onayında: Ayşe Örnek, 5 gündür');
    const onaycisiz = isi(v({ sirada: 2, benim: false, onaycilar: [], eksik: 'onayci' }), 'leave:');
    expect([onaycisiz?.ton, onaycisiz?.aciklama]).toEqual(['bad', expect.stringContaining('Genel Müdür Yardımcısı onayını verecek kimse tanımlı değil')]);
    expect(isi(v({}), 'sorumlu:')).toBeUndefined();
    expect(isi(v({ sirada: 2, benim: false, eksik: 'sorumlu' }), 'sorumlu:')?.dugmeler[0]?.eylem).toEqual({ tur: 'git', gorunum: 'calisan', kimlik: 'emp_a', bolum: 'is' });
  });

  it('geçen ayın bordrosu kesinleşmemişse iş çıkar; kesinleşince düşer', () => {
    expect(gorevler(veri(), motor(), BUGUN).some((x) => x.anahtar === 'pay:2026-09')).toBe(true);
    const bordrolar = ['emp_a', 'emp_b'].map((id) => ({ id: `pay_${id}_2026-09`, kind: 'pay', empId: id, donem: '2026-09', snap: { net: 1 }, gordum: true }));
    expect(gorevler(veri({ bordrolar } as Partial<AnalizVerisi>), motor(), BUGUN).some((x) => x.anahtar === 'pay:2026-09')).toBe(false);
  });

  it('ertelenen ve gizlenen iş açık listeden düşer, geri alınınca döner', () => {
    const v = veri();
    const ilk = gorevler(v, motor(), BUGUN);
    const anahtar = ilk[0]!.anahtar;
    const ertelenmis = gorevDurumuDegistir(v.gorevDurumu, anahtar, 'ertele', BUGUN);
    expect(ertelenmis[anahtar]).toEqual({ ertele: '2026-10-22' });
    const g2 = gorevler({ ...v, gorevDurumu: ertelenmis }, motor(), BUGUN);
    expect(acikGorevler(g2).some((x) => x.anahtar === anahtar)).toBe(false);
    const geri = gorevDurumuDegistir(ertelenmis, anahtar, 'geri', BUGUN);
    expect(acikGorevler(gorevler({ ...v, gorevDurumu: geri }, motor(), BUGUN)).some((x) => x.anahtar === anahtar)).toBe(true);
  });

  it('son gün metni', () => {
    expect(sonGunMetni('2026-10-13', BUGUN)).toBe('2 gün gecikti');
    expect(sonGunMetni('2026-10-15', BUGUN)).toBe('bugün');
    expect(sonGunMetni(null, BUGUN)).toBe('');
  });
});

describe('Raporlar', () => {
  it('yalnız aktif çalışanları sayar; veri yoksa ortalama null', () => {
    const v = veri({ personel: [...veri().personel, { id: 'emp_c', kind: 'emp', ad: 'Ayrılan', soyad: 'Kişi', cikisTarihi: '2026-05-01' }] } as Partial<AnalizVerisi>);
    const r = rapor(v, motor(), BUGUN, String);
    expect(r.aktif).toBe(2);
    expect(r.yaka.beyaz + r.yaka.mavi).toBe(2);
    expect(r.girisCikis).toHaveLength(12);
    const bos = rapor(veri({ personel: [] }), motor(), BUGUN, String);
    expect(bos.yaka.beyazOzet.ortalamaBrut).toBeNull();
    // Pano'nun ay sayıları buraya taşındı (4879 a).
    expect([r.buAyGiris, r.buAyCikis, r.acikKadro]).toEqual([1, 0, 0]);
  });
});

describe('Değişiklik günlüğü', () => {
  const satir = (ek: Partial<GunlukSatiri>): GunlukSatiri => ({ id: 'g1', t: '2026-10-14T09:30:00Z', op: 'guncelle', rk: 'emp', rid: 'emp_a', label: 'Deneme Bir', by: { name: 'Yönetici' }, ...ek });

  it('süzgeç dönemi, işlemi ve aramayı uygular; günlere böler', () => {
    const s = [satir({}), satir({ id: 'g2', t: '2026-08-01T10:00:00Z' }), satir({ id: 'g3', op: 'ekle', t: '2026-10-14T08:00:00Z' })];
    expect(gunlukSuz(s, {}, ALAN_ADLARI, BUGUN).map((l) => l.id)).toEqual(['g1', 'g3']);
    expect(gunlukSuz(s, { gun: 'tum', op: 'guncelle' }, ALAN_ADLARI, BUGUN).map((l) => l.id)).toEqual(['g1', 'g2']);
    expect(gunlukSuz(s, { gun: 'tum', q: 'yok böyle' }, ALAN_ADLARI, BUGUN)).toHaveLength(0);
    expect(gunlukGruplari(gunlukSuz(s, { gun: 'tum' }, ALAN_ADLARI, BUGUN)).map(([g, l]) => [g, l.length])).toEqual([['2026-10-14', 2], ['2026-08-01', 1]]);
  });

  it('geri alma: önceki değer döner, sonradan değişen alan çakışma olur', () => {
    const l = satir({ changes: [{ f: 'pozisyon', from: 'Usta', to: 'Şef' }, { f: 'telefon', from: null, to: '5' }] });
    const temiz = geriAlmaKaydi({ id: 'emp_a', pozisyon: 'Şef', telefon: '5' }, l, ALAN_ADLARI);
    expect(temiz.cakisan).toEqual([]);
    expect(temiz.yeni).toEqual({ id: 'emp_a', pozisyon: 'Usta' });
    expect(geriAlmaKaydi({ id: 'emp_a', pozisyon: 'Müdür', telefon: '5' }, l, ALAN_ADLARI).cakisan).toHaveLength(1);
  });

  it('büyük değerli güncelleme geri alınmaz; silinen kayıt yalnız yoksa ve anlık hali varsa geri gelir', () => {
    expect(geriAlinabilir(satir({ changes: [{ f: 'belgeler', big: true }] }), true)).toBe(false);
    expect(geriAlinabilir(satir({ changes: [{ f: 'pozisyon', from: 'a', to: 'b' }] }), false)).toBe(false);
    expect(geriGetirilebilir(satir({ op: 'sil', snap: { id: 'emp_a' } }), false)).toBe(true);
    expect(geriGetirilebilir(satir({ op: 'sil', snap: { id: 'emp_a' } }), true)).toBe(false);
    expect(geriGetirilebilir(satir({ op: 'sil', snap: null }), false)).toBe(false);
  });

  it('geri alma kaydın kendi yazma yetkisini ister; bordro ve bilinmeyen tür hiç geri alınmaz', () => {
    const yetki = { personelYaz: true, izinYaz: false } as IkYetkisi;
    expect(gunlukYazabilir(satir({ rk: 'emp' }), yetki)).toBe(true);
    expect(gunlukYazabilir(satir({ rk: 'leave' }), yetki)).toBe(false);
    expect(gunlukYazabilir(satir({ rk: 'pay' }), { ...yetki, bordroKesinlestir: true })).toBe(false);
    expect(gunlukYazabilir(satir({ rk: 'asset' }), yetki)).toBe(false);
  });

  it('gizli alan CSV ve tabloda yalnız "değişti" yazar; kayıt adı kimliğin yerine geçer', () => {
    const l = satir({ changes: [{ f: 'brut', big: true, gizli: true }, { f: 'departmanId', from: 'dept_ofis', to: null }] });
    const c = gunlukCsv([l], ALAN_ADLARI, (id) => (id === 'dept_ofis' ? 'Ofis' : null));
    expect(c.satirlar[0]?.slice(6)).toEqual(['değişti', 'değişti']);
    expect(c.satirlar[1]?.slice(6)).toEqual(['Ofis', '—']);
  });

  it('kayıt etiketi bağlı kişiyi depodan çözer', () => {
    const al = (id: string) => (id === 'emp_a' ? { id, kind: 'emp', ad: 'Deneme', soyad: 'Bir' } : null);
    expect(kayitEtiketi({ id: 'pay_emp_a_2026-09', kind: 'pay', empId: 'emp_a', donem: '2026-09' }, al)).toBe('Deneme Bir: 2026-09 bordrosu');
    expect(kayitEtiketi({ id: 'att_1', kind: 'att', empId: 'emp_x', tur: 'Mesai', tarih: '2026-10-01' }, al)).toBe('—: Mesai 01.10.2026');
  });
});
