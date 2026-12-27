import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { bul, dizi, kayit, kollariKos, sayi } from '../ofis/kol.ts';
import { senaryo } from '../senaryo.ts';
import { gunEkle } from './finans.ts';
import { pdfYukle } from './yonetim-belgesi-gunu.ts';
import type { Kayit, Kol } from '../ofis/kol.ts';
import type { Hesap } from '../../hesaplar.ts';

// Bakım: talep, yasal kontrol, atık ve sözleşme, bakımdaki tezgâh, araç masrafı.
const YONETICI: Hesap = 'ornek.yonetici';
const MUDUR: Hesap = 'ornek.mudur';
const DEPO: Hesap = 'ornek.depo';
const OPERATOR: Hesap = 'ornek.operator1';

export const SON_ADIM = 'bakım günü: bütün işler kapandı';
const DEGISTI = /değiştirildi/;

async function talepler(k: Kol): Promise<void> {
  const ac = async (): Promise<Kayit> => kayit(kayit(await k.iste(OPERATOR, 'bakım talebi aç', 'POST', '/idari-isler/talepler/ac',
    { kategori: 'elektrik', yer: k.b.rastgele.kod('yer'), aciliyet: 'normal' }))['talep']);
  const gorulen = async (id: number): Promise<Kayit> => bul(dizi(await k.oku(OPERATOR, '/idari-isler/taleplerim'), 'satirlar'), id, 'talep');
  const adres = (t: Kayit, komut: string): string => `/idari-isler/talepler/${String(sayi(t, 'id'))}/${komut}`;
  const yap = async (t: Kayit, ad: string, komut: string, ek: Kayit = {}): Promise<Kayit> =>
    kayit(kayit(await k.iste(YONETICI, ad, 'POST', adres(t, komut), { surum: sayi(t, 'surum'), ...ek }))['talep']);

  const ilk = await ac();
  await k.red(OPERATOR, 'talebi açan kendi talebini üstlenmeyi dene', adres(ilk, 'ustlen'), { surum: sayi(ilk, 'surum') }, /yetki/i);
  await k.biri(YONETICI, 'talebi iki kez üstlen: biri yazılır', [YONETICI, YONETICI], adres(ilk, 'ustlen'), { surum: sayi(ilk, 'surum') }, /üstlenilemez|değiştirildi/);
  const alinan = await gorulen(sayi(ilk, 'id'));
  await k.denk(OPERATOR, 'açan talebinin yapıldığını görür', { durum: 'yapiliyor' }, alinan);
  const birakilan = await yap(alinan, 'talebi bırak', 'birak');
  await k.denk(YONETICI, 'bırakılan talep yeniden bekler, üstleneni kalmaz', { durum: 'yeni', ustlenenKisiId: null }, birakilan);
  await k.red(YONETICI, 'nedensiz reddetmeyi dene', adres(birakilan, 'reddet'), { surum: sayi(birakilan, 'surum'), neden: ' ' }, /Red nedeni zorunlu/);
  const redli = await yap(birakilan, 'nedeniyle reddet', 'reddet', { neden: 'BNZ-RED' });
  await k.denk(OPERATOR, 'açan reddi ve nedenini görür', { durum: 'reddedildi', sonucNotu: 'BNZ-RED' }, await gorulen(sayi(ilk, 'id')));
  await k.red(YONETICI, 'reddedilen talebi kapatmayı dene', adres(redli, 'kapat'), { surum: sayi(redli, 'surum'), sonucNotu: null }, /Reddedilmiş talep kapatılamaz/);

  const ikinci = await ac();
  // Başkasının talebi "yok" sayılır; varlığı söylenmez.
  await k.red(DEPO, 'başkasının talebini geri çekmeyi dene', adres(ikinci, 'geri-cek'), { surum: sayi(ikinci, 'surum') }, /Talep bulunamadı/);
  await k.iste(OPERATOR, 'talebi geri çek', 'POST', adres(ikinci, 'geri-cek'), { surum: sayi(ikinci, 'surum') });
  const cekilen = await gorulen(sayi(ikinci, 'id'));
  await k.denk(OPERATOR, 'geri çekilen talep kapanır', { durum: 'geri_cekildi' }, cekilen);
  await k.red(YONETICI, 'geri çekilen talebi üstlenmeyi dene', adres(cekilen, 'ustlen'), { surum: sayi(cekilen, 'surum') }, /Geri çekilmiş talep üstlenilemez/);
}

interface Kalem { son: () => Kayit; adres: string; yapildi: (ad: string, g: Kayit) => Promise<Kayit>; dene: (ad: string, g: Kayit, ileti: RegExp) => Promise<void>; bitir: () => Promise<void> }
async function kalemAc(k: Kol, ad: string, govde: Kayit): Promise<Kalem> {
  let son = kayit(kayit(await k.iste(YONETICI, ad, 'POST', '/idari-isler/kontroller/ekle', { ad: k.b.rastgele.kod('kontrol'), ...govde }))['kontrol']);
  const id = sayi(son, 'id');
  const adres = `/idari-isler/kontroller/${String(id)}`;
  return {
    son: () => son, adres,
    yapildi: async (adim, g) => {
      const c = kayit(await k.iste(YONETICI, adim, 'POST', `${adres}/yapildi`, { surum: sayi(son, 'surum'), ...g }));
      son = kayit(c['kontrol']);
      return c;
    },
    dene: (adim, g, ileti) => k.red(YONETICI, adim, `${adres}/yapildi`, { surum: sayi(son, 'surum'), ...g }, ileti),
    bitir: async () => {
      son = kayit(kayit(await k.iste(YONETICI, 'kalemi bitir', 'POST', `${adres}/bitir`, { surum: sayi(son, 'surum'), neden: 'BNZ-BITTI' }))['kontrol']);
      const kalan = dizi(await k.oku(YONETICI, '/idari-isler/kontroller'), 'kontroller').some((x) => x['id'] === id);
      const biten = dizi(await k.oku(YONETICI, '/idari-isler/kontroller/bitenler'), 'kontroller').some((x) => x['id'] === id);
      await k.denk(YONETICI, 'biten kalem listeden düşer, bitenlerde durur', { kalan: false, biten: true }, { kalan, biten });
    },
  };
}
const neden = (kalem: Kayit): unknown => kayit(kalem['bekleyen'])['neden'] ?? null;

async function yasalKontrol(k: Kol, bugun: string): Promise<void> {
  const kalem = await kalemAc(k, 'aylık yasal kontrol kalemi aç', { tur: 'yasal', siklikDeger: 1, siklikBirim: 'ay', sonrakiTarih: '2026-01-20' });
  const durum = (): Kayit => ({ ...kalem.son(), neden: neden(kalem.son()) });
  const uygun = { yapilma: '2026-01-31', sonuc: 'uygun', belgeNo: 'BNZ-1' };
  await kalem.dene('yarının kontrolünü yazmayı dene', { ...uygun, yapilma: gunEkle(bugun, 1) }, /bugünden sonra olamaz/);
  await kalem.dene('sonuçsuz yasal kontrol yazmayı dene', { ...uygun, sonuc: null }, /sonucunu seçin/);
  await kalem.dene('belge numarasız yasal kontrol yazmayı dene', { ...uygun, belgeNo: null }, /belge no zorunlu/);
  const eskiSurum = sayi(kalem.son(), 'surum');
  await kalem.yapildi('raporu gelmeden uygun yaz', uygun);
  await k.denk(YONETICI, 'rapor gelene kadar tarih ilerlemez', { sonrakiTarih: '2026-01-20', neden: 'rapor' }, durum());
  await k.red(YONETICI, 'eski sayfadan ikinci kez yazmayı dene', `${kalem.adres}/yapildi`, { ...uygun, surum: eskiSurum }, DEGISTI);
  const kayitId = sayi(kalem.son()['bekleyen'], 'kayitId');
  const rapor = await pdfYukle(k, YONETICI, 'BNZ-RAPOR.pdf');
  await k.iste(YONETICI, 'raporu ekle', 'POST', `${kalem.adres}/kayitlar/${String(kayitId)}/rapor-ekle`, { surum: sayi(kalem.son(), 'surum'), ...rapor });
  const listedeki = async (): Promise<Kayit> => bul(dizi(await k.oku(YONETICI, '/idari-isler/kontroller'), 'kontroller'), sayi(kalem.son(), 'id'), 'kontrol');
  let son = await listedeki();
  // 31 Ocak'tan bir ay sonrası şubatın son günüdür; ay taşmaz.
  await k.denk(YONETICI, 'rapor gelince sonraki kontrol şubatın son günü, süresi geçti', { sonrakiTarih: '2026-02-28', neden: null, grup: 'gecti' }, { ...son, neden: neden(son) });

  const yaz = async (ad: string, g: Kayit): Promise<Kayit> => {
    const c = kayit(await k.iste(YONETICI, ad, 'POST', `${kalem.adres}/yapildi`, { surum: sayi(son, 'surum'), ...g }));
    son = kayit(c['kontrol']);
    return { ...son, neden: neden(son), gecmise: c['gecmise'] };
  };
  const uygunsuz = { yapilma: gunEkle(bugun, -1), sonuc: 'uygun-degil', belgeNo: 'BNZ-2' };
  await k.red(YONETICI, 'uygun çıkmayan kontrole sonraki tarih yazmayı dene', `${kalem.adres}/yapildi`, { ...uygunsuz, surum: sayi(son, 'surum'), sonrakiTarih: gunEkle(bugun, 30) }, /sonraki tarih girilmez/);
  await k.denk(YONETICI, 'uygun çıkmayan ekipman yeniden kontrol bekler', { sonrakiTarih: '2026-02-28', neden: 'uygun-degil', gecmise: false }, await yaz('uygun değil yaz', uygunsuz));
  const isler = dizi(await k.oku(YONETICI, '/idari-isler/bugun'), 'isler').filter((i) => i['tur'] === 'kontrol').map((i) => kayit(i['kontrol'])['id']);
  await k.denk(YONETICI, 'uygun çıkmayan ekipman bugünün işlerinde durur', { var: true }, { var: isler.includes(son['id']) });
  await k.denk(YONETICI, 'sonradan girilen eski kontrol uygunsuzluğu kapatmaz', { sonrakiTarih: '2026-02-28', neden: 'uygun-degil', gecmise: true },
    await yaz('eski tarihli uygun kontrolü yaz', { yapilma: '2026-02-10', sonuc: 'uygun', belgeNo: 'BNZ-3', rapor: await pdfYukle(k, YONETICI, 'BNZ-ESKI.pdf') }));
  await k.denk(YONETICI, 'raporlu yeniden kontrol kalemi kapatır', { sonrakiTarih: gunEkle(bugun, 60), kalanGun: 60, grup: 'sonra', neden: null, gecmise: false },
    await yaz('yeniden kontrolü raporuyla yaz', { yapilma: bugun, sonuc: 'uygun', belgeNo: 'BNZ-4', sonrakiTarih: gunEkle(bugun, 60), rapor: await pdfYukle(k, YONETICI, 'BNZ-YENI.pdf') }));
  const kayitlar = dizi(await k.oku(YONETICI, `${kalem.adres}/kayitlar`), 'kayitlar');
  const uygunsuzu = kayitlar.find((x) => x['belgeNo'] === 'BNZ-2');
  await k.denk(YONETICI, 'dört kontrol de geçmişte, uygunsuzun sonraki tarihi boş', { adet: 4, sonrakiTarih: null, raporlu: 3 },
    { adet: kayitlar.length, sonrakiTarih: uygunsuzu?.['sonrakiTarih'], raporlu: kayitlar.filter((x) => dizi(x, 'raporlar').length === 1).length });
  await k.iste(YONETICI, 'kalemi bitir', 'POST', `${kalem.adres}/bitir`, { surum: sayi(son, 'surum'), neden: null });
  await k.red(YONETICI, 'biten kaleme kontrol yazmayı dene', `${kalem.adres}/yapildi`, { ...uygun, surum: sayi(son, 'surum') + 1 }, /Biten kalem değiştirilemez/);
}

async function atikVeSozlesme(k: Kol, bugun: string): Promise<void> {
  const atik = await kalemAc(k, 'iki haftada bir atık teslimi aç', { tur: 'atik', siklikDeger: 2, siklikBirim: 'hafta', sonrakiTarih: bugun });
  await atik.dene('miktarsız atık teslimi yazmayı dene', { yapilma: bugun }, /miktar ve birim zorunlu/);
  await atik.dene('sıfır miktarlı atık teslimi yazmayı dene', { yapilma: bugun, miktar: '0', birim: 'kg' }, /sıfırdan büyük/);
  await atik.dene('atık teslimine kontrol sonucu yazmayı dene', { yapilma: bugun, miktar: '12.5', birim: 'kg', sonuc: 'uygun' }, /yalnız yasal kontrolde/);
  await atik.yapildi('atık teslimini yaz', { yapilma: bugun, miktar: '12.5', birim: 'kg' });
  await k.denk(YONETICI, 'sonraki teslim on dört gün sonra', { sonrakiTarih: gunEkle(bugun, 14), kalanGun: 14, grup: 'yakin' }, atik.son());
  const teslim = dizi(await k.oku(YONETICI, `${atik.adres}/kayitlar`), 'kayitlar')[0];
  await k.denk(YONETICI, 'teslim edilen miktar yazıldığı gibi', { miktar: 12.5, birim: 'kg' }, { miktar: Number(teslim?.['miktar']), birim: teslim?.['birim'] });
  await atik.bitir();

  const sozlesme = await kalemAc(k, 'sıklığı olmayan sözleşme aç', { tur: 'sozlesme', sonrakiTarih: gunEkle(bugun, 5) });
  await sozlesme.dene('yeni bitişi yazmadan sözleşme yenilemeyi dene', { yapilma: bugun }, /sonraki tarih girilir/);
  await sozlesme.dene('yapıldığı günden önceki bitişi dene', { yapilma: bugun, sonrakiTarih: bugun }, /yapılma tarihinden sonra olmalı/);
  await sozlesme.dene('sözleşmeye miktar yazmayı dene', { yapilma: bugun, miktar: '1', birim: 'kg', sonrakiTarih: gunEkle(bugun, 90) }, /yalnız atık tesliminde/);
  await sozlesme.yapildi('sözleşmeyi yenile', { yapilma: bugun, sonrakiTarih: gunEkle(bugun, 90) });
  await k.denk(YONETICI, 'sözleşme yeni bitişine ilerler', { sonrakiTarih: gunEkle(bugun, 90), kalanGun: 90, grup: 'sonra' }, sozlesme.son());
  await sozlesme.bitir();
}

async function tezgahBakimi(k: Kol): Promise<void> {
  const im = await k.iste(MUDUR, 'iş merkezi aç', 'POST', '/is-merkezleri', { kod: k.b.rastgele.kod('bim'), ad: 'BNZ-Merkez', aciklama: null });
  const ist = await k.iste(MUDUR, 'istasyon aç', 'POST', '/istasyonlar', { kod: k.b.rastgele.kod('bist'), ad: 'BNZ-Istasyon', isMerkeziId: sayi(im, 'id'), tip: 'talasli' });
  const tezgah = { kod: k.b.rastgele.kod('bmak'), ad: 'BNZ-Tezgah', istasyonId: sayi(ist, 'id') };
  const mak = await k.iste(MUDUR, 'tezgâh aç', 'POST', '/makineler', tezgah);
  const id = sayi(mak, 'id');
  const adres = `/makineler/${String(id)}/durum`;
  const yaz = async (ad: string, g: Kayit): Promise<Kayit> => {
    const satir = dizi(await k.iste(MUDUR, ad, 'POST', adres, g), 'durumlar').find((d) => d['makineId'] === id);
    return kayit(satir);
  };
  const canli = async (): Promise<Kayit | undefined> => dizi(await k.oku(MUDUR, '/makine-canli-durumlari'), 'durumlar').find((d) => d['makineId'] === id);
  let son: Kayit = {};
  // Yarıda düşen denemenin tezgâhı arızalı ve açık kalmasın.
  try {
    await k.denk(MUDUR, 'işi olmayan tezgâh boş görünür', { durum: 'bos' }, await canli());
    await k.red(OPERATOR, 'operatörle bakıma almayı dene', adres, { durum: 'bakim', aciklama: null, surum: 0 }, /yetki/i);
    const ilk = await yaz('tezgâhı bakıma al', { durum: 'bakim', aciklama: 'BNZ-BAKIM', surum: 0 });
    await k.denk(MUDUR, 'tezgâh bakımda görünür, açıklaması okunur', { durum: 'bakim', aciklama: 'BNZ-BAKIM' }, await canli());
    const govde = { durum: 'ariza', aciklama: 'BNZ-ARIZA', surum: sayi(ilk, 'surum') };
    await k.biri(MUDUR, 'arızayı iki kez yaz: biri yazılır', [MUDUR, YONETICI], adres, govde, DEGISTI);
    await k.denk(MUDUR, 'tezgâh arızalı görünür', { durum: 'ariza', aciklama: 'BNZ-ARIZA' }, await canli());
    await k.red(MUDUR, 'eski sayfadan "çalışır" yazmayı dene', adres, { ...govde, durum: 'calisir' }, DEGISTI);
    son = await yaz('tezgâhı yeniden çalışır yap', { durum: 'calisir', aciklama: null, surum: sayi(ilk, 'surum') + 1 });
    await k.denk(MUDUR, '"çalışır" yazılan işsiz tezgâh çalışıyor değil, boştur', { durum: 'bos' }, await canli());
  } finally {
    await k.iste(MUDUR, 'tezgâhı pasife al', 'POST', `/makineler/${String(id)}/guncelle`, { ...tezgah, aktif: false, surum: sayi(mak, 'surum') });
  }
  await k.red(MUDUR, 'pasif tezgâhı bakıma almayı dene', adres, { durum: 'bakim', aciklama: null, surum: sayi(son, 'surum') }, /Pasif makineye durum verilmez/);
}

async function aracMasrafi(k: Kol, bugun: string): Promise<void> {
  const r = k.b.rastgele;
  const plaka = `${String(r.aralik(1, 81)).padStart(2, '0')} BKM ${String(r.aralik(1000, 9999))}`;
  const arac = kayit(await k.iste(YONETICI, 'araç kartı aç', 'POST', '/idari-isler/araclar/ekle', { plaka, tur: 'kamyonet', sahiplik: 'sirket', km: 1000 }))['arac'];
  const adres = `/idari-isler/araclar/${String(sayi(arac, 'id'))}`;
  const toplam = async (): Promise<Kayit> => ({ yilToplami: kayit(await k.oku(YONETICI, `${adres}/masraflar`))['yilToplami'] });
  const govde = { tarih: bugun, tur: 'bakim', tutar: '1250.55', kdv: '208.43', km: 1000 };
  const dene = (ad: string, ek: Kayit, ileti: RegExp): Promise<void> => k.red(YONETICI, ad, `${adres}/masraf-ekle`, { ...govde, ...ek }, ileti);
  await k.denk(YONETICI, 'masrafı olmayan aracın toplamı boş, sıfır değil', { yilToplami: null }, await toplam());
  await dene('yarının masrafını yazmayı dene', { tarih: gunEkle(bugun, 1) }, /bugünden ileri olamaz/);
  await dene('sıfır tutar yazmayı dene', { tutar: '0' }, /sıfırdan büyük/);
  await dene('üç kuruş basamağı yazmayı dene', { tutar: '10.005', kdv: null }, /iki kuruş basamaklı/);
  await dene('tutar kadar KDV yazmayı dene', { kdv: '1250.55' }, /tutardan küçük olmalı/);
  await k.iste(YONETICI, 'bakım masrafını yaz', 'POST', `${adres}/masraf-ekle`, govde);
  const ikinci = kayit(await k.iste(YONETICI, 'yakıt masrafını yaz', 'POST', `${adres}/masraf-ekle`, { ...govde, tur: 'yakit', tutar: '99.45', kdv: null }))['masraf'];
  // 1.250,55 + 99,45 = 1.350,00
  await k.denk(YONETICI, 'yıl toplamı iki masrafın toplamı', { yilToplami: '1350.00' }, await toplam());
  const iptal = `/idari-isler/masraflar/${String(sayi(ikinci, 'id'))}/iptal`;
  await k.red(YONETICI, 'nedensiz iptali dene', iptal, { surum: sayi(ikinci, 'surum'), neden: '' }, /İptal nedeni zorunlu/);
  await k.biri(YONETICI, 'masrafı iki kez iptal et: biri yazılır', [YONETICI, YONETICI], iptal, { surum: sayi(ikinci, 'surum'), neden: 'BNZ-IPTAL' }, /zaten iptal edilmiş|değiştirildi/);
  await k.denk(YONETICI, 'iptal edilen masraf toplamdan düşer', { yilToplami: '1250.55' }, await toplam());
}

export default senaryo({
  ad: 'bakim-gunu',
  roller: [YONETICI, MUDUR, DEPO, OPERATOR],
  sonAdim: () => SON_ADIM,
  async kos(b) {
    const bugun = tesisGunu(Date.now());
    await kollariKos(b, YONETICI, SON_ADIM, [
      ['talep', talepler], ['yasal', (k) => yasalKontrol(k, bugun)], ['atik', (k) => atikVeSozlesme(k, bugun)],
      ['tezgah', tezgahBakimi], ['masraf', (k) => aracMasrafi(k, bugun)],
    ]);
  },
});
