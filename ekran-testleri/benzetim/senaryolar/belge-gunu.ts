import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Yarim, dizi, kayit, kisiNo, kollariKos, bul, sayi } from '../ofis/kol.ts';
import { senaryo } from '../senaryo.ts';
import { gunEkle } from './finans.ts';
import type { Kayit, Kol } from '../ofis/kol.ts';
import type { Hesap } from '../../hesaplar.ts';

// Form, proje görevi ve ölçü aleti: kaydı bir kişi açar, öteki işler, üçüncüsü onaylar. Onaylanan kayıt değişmez; iki onaycı aynı anda
// basınca biri yazılır.
const YONETICI: Hesap = 'ornek.yonetici';
const MUDUR: Hesap = 'ornek.mudur';
const KALITE: Hesap = 'ornek.kalite';
const PLANLAMA: Hesap = 'ornek.planlama';
const OPERATOR: Hesap = 'ornek.operator1';

export const SON_ADIM = 'belge günü: bütün işler kapandı';

const ICERIK = { ogeler: [
  { anahtar: 'kontrol', baslik: 'BNZ-Kontrol', tur: 'kontrol-maddeleri', maddeler: ['BNZ-Ambalaj hasarsız'], udVar: true },
  { anahtar: 'olcum', baslik: 'BNZ-Ölçüm', tur: 'tablo', satirEnCok: 5, sutunlar: [
    { ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt tol.', tur: 'alt-tolerans' }, { ad: 'Üst tol.', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' },
  ] },
] };
// Sınırın içi, tam sınır ve dışı: 40 +0,1 / -0,1.
const OLCULER = [['BNZ-1', '40', '-0,1', '+0,1', '40,04'], ['BNZ-2', '40', '-0,1', '+0,1', '40,1'], ['BNZ-3', '40', '-0,1', '+0,1', '40,11']];

async function form(k: Kol, bugun: string): Promise<void> {
  const bolumler = async (): Promise<Kayit[]> => dizi(await k.oku(MUDUR, '/formlar/kategoriler'), 'kategoriler');
  if ((await bolumler()).length === 0) await k.iste(YONETICI, 'form bölümü aç', 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'BNZ', ad: 'BNZ-Bölüm' });
  const kategoriId = sayi((await bolumler())[0], 'id');
  const bilgi = { kod: k.b.rastgele.kod('fr').toUpperCase(), ad: k.b.rastgele.kod('form'), kategoriId };
  const yeni = await k.iste(MUDUR, 'form şablonu aç', 'POST', '/formlar/tasarim/ekle', { bilgi });
  const sablon = String(sayi(yeni, 'id'));
  const taslak = await k.iste(MUDUR, 'şablonu çiz', 'POST', `/formlar/tasarim/${sablon}/kaydet`, { bilgi, icerik: ICERIK, surum: sayi(yeni, 'surum') });
  await k.iste(MUDUR, 'şablonu yayınla', 'POST', `/formlar/tasarim/${sablon}/yayinla`, { revNo: '01', revTarihi: bugun, ozet: 'BNZ-ilk yayın', surum: sayi(taslak, 'surum') });
  const acilan = await k.iste(OPERATOR, 'formu doldurmaya aç', 'POST', `/formlar/sablonlar/${sablon}/kayit-ac`, {});
  const id = String(sayi(acilan, 'id'));
  const cevaplar = { kontrol: { maddeler: [{ cevap: 'uygun', aciklama: null }] }, olcum: { satirlar: OLCULER } };
  const dolu = await k.iste(OPERATOR, 'formu doldur', 'POST', `/formlar/kayitlar/${id}/kaydet`, { cevaplar, surum: sayi(acilan, 'surum') });
  const bekleyen = await k.iste(OPERATOR, 'formu onaya gönder', 'POST', `/formlar/kayitlar/${id}/onaya-gonder`, { cevaplar, surum: sayi(dolu, 'surum') });
  await k.red(OPERATOR, 'onaydaki formu değiştirmeyi dene', `/formlar/kayitlar/${id}/kaydet`, { cevaplar: {}, surum: sayi(bekleyen, 'surum') }, /Onay bekleyen form değiştirilemez/);
  await k.biri(MUDUR, 'iki onaycı aynı anda onaylar: biri yazılır', [MUDUR, KALITE], `/formlar/kayitlar/${id}/onayla`, { surum: sayi(bekleyen, 'surum') }, /Form onay beklemiyor/);
  const son = await k.oku(OPERATOR, `/formlar/kayitlar/${id}`);
  const olcum = kayit(kayit(son)['olcumSonuclari'])['olcum'];
  await k.denk(OPERATOR, 'form onaylı; sınırdaki ölçü kabul, dışındaki red', { durum: 'onaylandi', olcum: 'KABUL,KABUL,RED', yazabilir: false },
    { durum: kayit(son)['durum'], olcum: Array.isArray(olcum) ? olcum.join(',') : null, yazabilir: kayit(son)['yazabilir'] });
  await k.red(OPERATOR, 'onaylanan formu değiştirmeyi dene', `/formlar/kayitlar/${id}/kaydet`, { cevaplar: {}, surum: sayi(son, 'surum') }, /Onaylanan form değiştirilemez/);
}

async function proje(k: Kol, bugun: string): Promise<void> {
  const yapan = await kisiNo(k, OPERATOR);
  const kontrol = await kisiNo(k, KALITE);
  const p = await k.iste(PLANLAMA, 'proje aç', 'POST', '/projeler', { ad: k.b.rastgele.kod('proje'), kategori: 'URT', baslangic: bugun, bitis: gunEkle(bugun, 10), sablonId: null });
  const projeId = String(sayi(p, 'id'));
  const gorevler = async (rol: Hesap): Promise<Kayit[]> => dizi(await k.oku(rol, `/projeler/${projeId}/yonetim`), 'gorevler');
  const ad = k.b.rastgele.kod('gorev');
  await k.iste(PLANLAMA, 'görev ver', 'POST', `/projeler/${projeId}/gorevler`, { ad, sorumluKisiId: yapan, kontrolKisiId: kontrol, planBaslangic: bugun, planBitis: gunEkle(bugun, 2) });
  const gorev = async (): Promise<Kayit> => {
    const g = (await gorevler(PLANLAMA)).find((x) => x['ad'] === ad);
    if (g === undefined) throw new Yarim('verilen görev projede yok');
    return g;
  };
  const ilk = await gorev();
  const id = sayi(ilk, 'id');
  const komut = async (rol: Hesap, ne: string, uc: string, surum: number, ek: Kayit = {}): Promise<number> =>
    sayi(kayit(await k.iste(rol, ne, 'POST', `/projeler/gorevler/${String(id)}/${uc}`, { surum, ...ek }))['gorev'], 'surum');
  let surum = await komut(OPERATOR, 'göreve başla', 'basla', sayi(ilk, 'surum'));
  surum = await komut(OPERATOR, 'görevi bitir', 'bitir', surum);
  await k.denk(PLANLAMA, 'biten görev kontrolde bekler, onaylı sayılmaz', { durum: 'kontrolde', onaylandi: false }, await gorev());
  await k.red(MUDUR, 'kontrolü başkasında olan görevi onaylamayı dene', `/projeler/gorevler/${String(id)}/onayla`, { surum }, /kontrolü sana atanmadı/);
  surum = await komut(KALITE, 'görevi gerekçeyle geri gönder', 'geri-gonder', surum, { gerekce: 'BNZ-GERI' });
  await k.denk(PLANLAMA, 'geri gönderilen görev yeniden sürüyor', { durum: 'suruyor', onaylandi: false }, await gorev());
  surum = await komut(OPERATOR, 'görevi yeniden bitir', 'bitir', surum);
  await komut(KALITE, 'görevi onayla', 'onayla', surum);
  await k.denk(PLANLAMA, 'onaylanan görev bitti', { durum: 'bitti', onaylandi: true, ilerleme: 100 }, bul(await gorevler(PLANLAMA), id, 'görev'));
}

async function olcuAleti(k: Kol, bugun: string): Promise<void> {
  const tur = dizi(await k.oku(KALITE, '/olcu-aleti-turleri'), 'turler').find((t) => t['aktif'] === true);
  const no = k.b.rastgele.kod('alet').toUpperCase();
  const alet = await k.iste(KALITE, 'ölçü aleti kaydet', 'POST', '/olcu-aletleri',
    { no, turId: sayi(tur, 'id'), periyotGun: 30, ilkKalibrasyon: { tarih: gunEkle(bugun, -31), sonuc: 'uygun' } });
  const id = sayi(alet, 'id');
  const oku = (): Promise<unknown> => k.oku(MUDUR, `/olcu-aletleri/${String(id)}`);
  await k.denk(MUDUR, 'otuz günlük aletin kalibrasyonu dün geçti', { durum: 'gecmis', kalanGun: -1, vade: gunEkle(bugun, -1) }, await oku());
  await k.iste(KALITE, 'bugün kalibre et', 'POST', `/olcu-aletleri/${String(id)}/kalibrasyon-kaydet`, { tarih: bugun, sonuc: 'uygun', sertifikaNo: 'BNZ-SRT' });
  await k.denk(MUDUR, 'vade otuz gün ileri gider', { sonKalibrasyon: bugun, vade: gunEkle(bugun, 30), kalanGun: 30, kullanimDisi: false }, await oku());
  await k.red(KALITE, 'yarının tarihiyle kalibrasyon yazmayı dene', `/olcu-aletleri/${String(id)}/kalibrasyon-kaydet`, { tarih: gunEkle(bugun, 1), sonuc: 'uygun' }, /bugünden sonra olamaz/);
  await k.iste(KALITE, 'uygunsuz çıkan kalibrasyonu yaz', 'POST', `/olcu-aletleri/${String(id)}/kalibrasyon-kaydet`, { tarih: bugun, sonuc: 'uygunsuz', aciklama: 'BNZ-UYGUNSUZ' });
  const uygunsuz = await oku();
  await k.denk(MUDUR, 'uygunsuz alet kullanım dışı', { durum: 'kullanim-disi', kullanimDisi: true }, uygunsuz);
  const yanlis = dizi(uygunsuz, 'sonKayitlar').find((x) => x['sonuc'] === 'uygunsuz');
  await k.iste(KALITE, 'yanlış yazılan kaydı iptal et', 'POST', `/olcu-aletleri/${String(id)}/kayitlar/${String(sayi(yanlis, 'id'))}/iptal`, { neden: 'BNZ-YANLIS' });
  await k.iste(KALITE, 'aleti yeniden kullanıma al', 'POST', `/olcu-aletleri/${String(id)}/yeniden-kullanima-al`, {});
  await k.denk(MUDUR, 'alet önceki uygun kaydına döner', { kullanimDisi: false, sonKalibrasyon: bugun, vade: gunEkle(bugun, 30) }, await oku());
}

export default senaryo({
  ad: 'belge-gunu',
  roller: [YONETICI, MUDUR, KALITE, PLANLAMA, OPERATOR],
  sonAdim: () => SON_ADIM,
  async kos(b) {
    const bugun = tesisGunu(Date.now());
    await kollariKos(b, MUDUR, SON_ADIM, [['form', (k) => form(k, bugun)], ['proje', (k) => proje(k, bugun)], ['alet', (k) => olcuAleti(k, bugun)]]);
  },
});
