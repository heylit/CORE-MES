import { gunEkle } from '../senaryolar/finans.ts';
import { Yarim, dizi, kayit, kisiNo, sayi } from './kol.ts';
import type { Kayit, Kol } from './kol.ts';
import type { Hesap } from '../../hesaplar.ts';

// İzin talebinin üç onayı (4879): birim sorumlusu müdür, Genel Müdür Yardımcısı, İnsan Kaynakları. Son ikisinin hesabıyla robot oturum
// açmaz; onların yerine vekilleri onaylar. Vekâlet bütün izinlerin onaycısını değiştirir: izin akışı bir günde bir kez koşar.
const YONETICI: Hesap = 'ornek.yonetici';
const MUDUR: Hesap = 'ornek.mudur';
const OPERATOR: Hesap = 'ornek.operator1';
const ONAY = 'ik.izin-onay';
const SIRA_DEGIL = /onay sırası sizde değil/;
const DEGISTI = /değiştirildi/;

interface Izin { kimlik: string; govde: Kayit; surum: number }

async function izinDefteri(k: Kol, bugun: string) {
  const personel = kayit(await k.oku(OPERATOR, '/ik/ben'))['personelKimlik'];
  if (typeof personel !== 'string') throw new Yarim('operatörün personel kartı yok');
  const alinan = dizi(await k.oku(OPERATOR, '/ik/veri'), 'kayitlar').filter((x) => x['tur'] === 'leave').map((x) => kayit(x['govde']));
  const on = `bnz_leave_${String(k.b.gun)}_${String(k.b.kopya)}_${String(k.b.rastgele.aralik(1000, 9999))}`;
  let gun = gunEkle(bugun, 55);
  let sira = 0;
  const adres = (kimlik: string, komut: string): string => `/ik/izinler/${kimlik}/${komut}`;
  return {
    // Önceki gün ya da koşu izin yazmış olabilir; resmi tatile de izin istenmez. Sekiz hafta sonrasından ilk boş iş günü alınır.
    bosGun: async (): Promise<string> => {
      for (let i = 0; i < 90; i += 1) {
        gun = gunEkle(gun, 1);
        if (alinan.some((x) => String(x['baslangic']) <= gun && String(x['bitis']) >= gun)) continue;
        if (sayi(await k.oku(OPERATOR, `/ik/izin-gunu?personel=${personel}&baslangic=${gun}&bitis=${gun}`), 'isGunu') > 0) return gun;
      }
      throw new Yarim('izin istenecek boş iş günü yok');
    },
    yeni: (tur: string, g: string): Izin => {
      sira += 1;
      const kimlik = `${on}_${String(sira)}`;
      return { kimlik, surum: 0, govde: { id: kimlik, kind: 'leave', empId: personel, tur, baslangic: g, bitis: g, gun: 1, durum: 'Beklemede', aciklama: 'BNZ-IZIN' } };
    },
    iste: async (ad: string, i: Izin, ilk = true): Promise<void> => {
      const c = kayit(kayit(await k.iste(OPERATOR, ad, 'POST', adres(i.kimlik, 'talep'), { govde: i.govde, surum: ilk ? null : i.surum }))['kayit']);
      i.surum = sayi(c, 'surum');
    },
    karar: async (rol: Hesap, ad: string, i: Izin, basamak: number, durum = 'Onaylandı'): Promise<void> => {
      const c = kayit(kayit(await k.iste(rol, ad, 'POST', adres(i.kimlik, 'karar'), { durum, surum: i.surum, basamak }))['kayit']);
      i.surum = sayi(c, 'surum');
    },
    kararDene: (rol: Hesap, ad: string, i: Izin, basamak: number, ileti: RegExp): Promise<void> =>
      k.red(rol, ad, adres(i.kimlik, 'karar'), { durum: 'Onaylandı', surum: i.surum, basamak }, ileti),
    dene: (ad: string, i: Izin, ileti: RegExp, ilk = true): Promise<void> =>
      k.red(OPERATOR, ad, adres(i.kimlik, 'talep'), { govde: i.govde, surum: ilk ? null : i.surum }, ileti),
    sil: async (ad: string, i: Izin): Promise<void> => {
      await k.iste(YONETICI, ad, 'POST', adres(i.kimlik, 'iptal'), { surum: i.surum });
    },
    hali: async (rol: Hesap, i: Izin): Promise<Kayit> => {
      const veri = await k.oku(rol, '/ik/veri');
      const son = dizi(veri, 'kayitlar').find((x) => x['kimlik'] === i.kimlik);
      const onay = dizi(veri, 'izinOnaylari').find((x) => x['izin'] === i.kimlik);
      const basamaklar = dizi(onay, 'basamaklar');
      return {
        durum: kayit(son?.['govde'])['durum'] ?? null, sirada: onay?.['sirada'], benim: onay?.['benim'], kalan: onay?.['kalan'],
        kapanan: basamaklar.filter((b) => b['durum'] === 'onay').length, basamaklar,
      };
    },
  };
}
type Defter = Awaited<ReturnType<typeof izinDefteri>>;

export async function izin(k: Kol, bugun: string): Promise<void> {
  const d = await izinDefteri(k, bugun);
  const gun = await d.bosGun();
  const ilk = d.yeni('Mazeret izni', gun);
  await d.iste('izin iste', ilk);
  await d.dene('aynı güne ikinci izin istemeyi dene', d.yeni('Mazeret izni', gun), /çakışan/);
  await d.karar(MUDUR, 'izni birim sorumlusu olarak onayla', ilk, 1);
  await d.kararDene(MUDUR, 'aynı onaya ikinci kez bas', ilk, 1, DEGISTI);
  await k.denk(OPERATOR, 'tek onayla izin kesinleşmez, ikinci onayı bekler', { durum: 'Beklemede', sirada: 2, kapanan: 1 }, await d.hali(OPERATOR, ilk));
  await d.kararDene(YONETICI, 'her yetkisi olan yöneticiyle ikinci onayı vermeyi dene', ilk, 2, SIRA_DEGIL);

  const kisiler = dizi(await k.oku(YONETICI, '/kisiler'), 'kisiler');
  const kisi = (ad: string): number => sayi(kisiler.find((x) => x['kullaniciAdi'] === ad), 'id');
  const verilen: Kayit[] = [];
  const vekaletVer = async (ad: string, veren: number, vekil: number): Promise<void> => {
    const govde = { verenKisiId: veren, vekilKisiId: vekil, baslangic: bugun, bitis: gunEkle(bugun, 1), islemler: [ONAY] };
    verilen.push(...dizi(await k.iste(YONETICI, ad, 'POST', '/kisiler/vekaletler/ekle', govde), 'vekaletler'));
  };
  const [mudur, yonetici] = [await kisiNo(k, MUDUR), await kisiNo(k, YONETICI)];
  // Akış düşse de vekâlet açık kalmaz: ertesi günün izni başka onaycıya gider, ayrı bir hata gibi görünürdü.
  try {
    await vekaletVer('müdür, Genel Müdür Yardımcısı\'na vekâlet eder', kisi('ornek.gmyardimcisi'), mudur);
    await vekaletVer('müdür, İnsan Kaynakları\'na vekâlet eder', kisi('ornek.ik'), mudur);
    await vekaletVer('yönetici, İnsan Kaynakları\'na vekâlet eder', kisi('ornek.ik'), yonetici);
    await ucOnay(k, d, ilk);
    await kalanGun(k, d);
  } finally {
    // Birinin iptali düşerse ötekiler yine iptal edilir.
    const iptal = await Promise.allSettled(verilen.map((v) => k.iste(YONETICI, 'izin vekâletini iptal et', 'POST', `/kisiler/vekaletler/${String(sayi(v, 'id'))}/iptal`, { surum: sayi(v, 'surum') })));
    const kalan = iptal.find((i) => i.status === 'rejected');
    if (kalan !== undefined) throw kalan.reason;
  }
}

async function ucOnay(k: Kol, d: Defter, ilk: Izin): Promise<void> {
  // Onay yalnız gördüğü tarih için sayılır.
  const gun = await d.bosGun();
  ilk.govde = { ...ilk.govde, baslangic: gun, bitis: gun };
  await d.iste('bekleyen iznin gününü değiştir', ilk, false);
  await k.denk(OPERATOR, 'gün değişince verilen onay düşer, sıra başa döner', { durum: 'Beklemede', sirada: 1, kapanan: 0 }, await d.hali(OPERATOR, ilk));
  await d.karar(MUDUR, 'izni birim sorumlusu ve vekil olarak onayla', ilk, 1);
  const ikili = await d.hali(MUDUR, ilk);
  await k.denk(MUDUR, 'art arda iki sırası olan kişi bir kez onaylar, ikisi kapanır', { durum: 'Beklemede', sirada: 3, kapanan: 2, benim: false }, ikili);
  await k.denk(MUDUR, 'ikinci onay verenin adına yazılır', { birinci: null, ikinci: 'Örnek Genel Müdür Yardımcısı' },
    { birinci: dizi(ikili, 'basamaklar')[0]?.['adina'], ikinci: dizi(ikili, 'basamaklar')[1]?.['adina'] });
  await d.kararDene(MUDUR, 'üçüncü onayı da aynı kişiyle vermeyi dene', ilk, 3, SIRA_DEGIL);
  await k.biri(YONETICI, 'son onayı iki kez ver: biri yazılır', [YONETICI, YONETICI], `/ik/izinler/${ilk.kimlik}/karar`, { durum: 'Onaylandı', surum: ilk.surum, basamak: 3 }, DEGISTI);
  await k.denk(OPERATOR, 'üç onayla izin kesinleşir', { durum: 'Onaylandı', kapanan: 3 }, await d.hali(OPERATOR, ilk));
  ilk.surum += 1;
  const degisen: Izin = { ...ilk, govde: { ...ilk.govde, durum: 'Beklemede', aciklama: 'BNZ-DEGISTI' } };
  await d.dene('onaylanmış izni değiştirmeyi dene', degisen, /Yalnız onay bekleyen talebinizi/, false);
  await d.sil('onaylanmış izni iptal et', ilk);
}

// Kalan yıllık izin yalnız onaylanan günle azalır, iptalde geri gelir; aynı güne yeniden izin istenebilir.
async function kalanGun(k: Kol, d: Defter): Promise<void> {
  const gun = await d.bosGun();
  const birinci = d.yeni('Yıllık izin', gun);
  await d.iste('yıllık izin iste', birinci);
  const once = sayi(await d.hali(MUDUR, birinci), 'kalan');
  await d.karar(MUDUR, 'yıllık izni onayla', birinci, 1);
  await d.karar(YONETICI, 'yıllık izni kesinleştir', birinci, 3);
  const ikinci = d.yeni('Yıllık izin', await d.bosGun());
  await d.iste('ikinci yıllık izni iste', ikinci);
  await k.denk(MUDUR, 'kalan izin alınan bir gün kadar azalır', { kalan: once - 1 }, await d.hali(MUDUR, ikinci));
  await d.sil('kesinleşen yıllık izni iptal et', birinci);
  await k.denk(MUDUR, 'iptal edilen gün kalana döner', { kalan: once }, await d.hali(MUDUR, ikinci));
  const yerine = d.yeni('Yıllık izin', gun);
  await d.iste('iptal edilen güne yeniden izin iste', yerine);
  await d.karar(MUDUR, 'izni geri çevir', yerine, 1, 'Reddedildi');
  await k.denk(OPERATOR, 'reddedilen izin onay beklemez', { durum: 'Reddedildi', sirada: null }, await d.hali(OPERATOR, yerine));
  await d.dene('reddedilen izni yeniden açmayı dene', yerine, /yeni talep açın/, false);
  ikinci.govde = { ...ikinci.govde, durum: 'İptal' };
  await d.iste('bekleyen talebi geri çek', ikinci, false);
  await d.kararDene(MUDUR, 'geri çekilen talebi onaylamayı dene', ikinci, 1, /Sonuçlanmış izin talebi değiştirilemez/);
}
