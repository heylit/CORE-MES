import { createHash } from 'node:crypto';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Yarim, bul, dizi, kayit, kisiNo, kollariKos, sayi } from '../ofis/kol.ts';
import { senaryo } from '../senaryo.ts';
import { gunEkle } from './finans.ts';
import type { Kayit, Kol } from '../ofis/kol.ts';
import type { Hesap } from '../../hesaplar.ts';

// Prosedür, yüklenen form ve mevzuat: kalite hazırlar, yalnız Genel Müdür Yardımcısı ya da vekili yayımlar, herkes yayımlananı okur (4886 D4).
const YONETICI: Hesap = 'ornek.yonetici';
const MUDUR: Hesap = 'ornek.mudur';
const KALITE: Hesap = 'ornek.kalite';
const OPERATOR: Hesap = 'ornek.operator1';

export const SON_ADIM = 'yönetim belgesi günü: bütün işler kapandı';
const YAYIMLAMA = 'belge-merkezi.yonetim-yayimla';

export async function pdfYukle(k: Kol, rol: Hesap, dosyaAdi: string): Promise<{ ozet: string; dosyaAdi: string }> {
  const veri = Buffer.from(`%PDF-1.4\n% ${k.b.rastgele.kod('pdf')}\n%%EOF\n`);
  const ozet = createHash('sha256').update(veri).digest('hex');
  const cevap = kayit(await k.iste(rol, 'dosya sunucuda var mı sor', 'POST', '/dosyalar/eksikler', { ozetler: [ozet] }))['eksikler'];
  if (!Array.isArray(cevap) || !cevap.includes(ozet)) throw new Yarim('yeni dosya eksikler listesinde yok');
  const yazilan = await k.iste(rol, 'dosyayı yükle', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: veri.toString('base64') });
  await k.denk(rol, 'dosya bütün geldi', { tamam: true }, yazilan);
  return { ozet, dosyaAdi };
}

// Robotun oturum açtığı hesaplarda Genel Müdür Yardımcısı yok: kendi kişisini açar, müdür ona vekâlet eder. Müdürün kendi rolü değişmez.
interface Veren { id: number; ad: string; vekalet: Kayit | null }
async function verenAc(k: Kol): Promise<Veren> {
  const rol = dizi(await k.oku(YONETICI, '/roller'), 'roller').find((r) => r['ad'] === 'Genel Müdür Yardımcısı');
  const verenAdi = k.b.rastgele.kod('kisi');
  const kisi = await k.iste(YONETICI, 'kişi aç', 'POST', '/kisiler', { ad: verenAdi });
  const veren = sayi(kisi, 'id');
  await k.iste(YONETICI, 'kişiye hesap aç', 'POST', `/kisiler/${String(veren)}/hesap-ac`,
    { kullaniciAdi: verenAdi.toLowerCase().replaceAll('-', '.'), rolId: sayi(rol, 'id'), surum: sayi(kisi, 'surum') });
  return { id: veren, ad: verenAdi, vekalet: null };
}

async function vekaletVer(k: Kol, bugun: string, veren: Veren): Promise<void> {
  const vekil = await kisiNo(k, MUDUR);
  const govde = { verenKisiId: veren.id, vekilKisiId: vekil, baslangic: bugun, bitis: gunEkle(bugun, 1), islemler: [YAYIMLAMA] };
  await k.red(KALITE, 'başkası adına vekâlet vermeyi dene', '/kisiler/vekaletler/ekle', govde, /yetki/i);
  await k.red(YONETICI, 'dünden başlayan vekâlet vermeyi dene', '/kisiler/vekaletler/ekle', { ...govde, baslangic: gunEkle(bugun, -1) }, /bugünden önce olamaz/);
  const v = dizi(await k.iste(YONETICI, 'yayımlama vekâleti ver', 'POST', '/kisiler/vekaletler/ekle', govde), 'vekaletler')[0];
  veren.vekalet = v ?? null;
  await k.denk(YONETICI, 'vekâlet bugün etkin', { durum: 'etkin', islem: YAYIMLAMA }, v);
  await k.red(YONETICI, 'aynı vekâleti ikinci kez vermeyi dene', '/kisiler/vekaletler/ekle', govde, /çakışan/);
}

// Kişiyi pasife almak kalan vekâletini de etkisiz kılar; iptal ya da denetimi düşse de yapılır.
async function vereniKapat(k: Kol, veren: Veren): Promise<void> {
  try {
    if (veren.vekalet !== null) {
      await k.iste(YONETICI, 'vekâleti iptal et', 'POST', `/kisiler/vekaletler/${String(sayi(veren.vekalet, 'id'))}/iptal`, { surum: sayi(veren.vekalet, 'surum') });
      await k.denk(MUDUR, 'vekâleti biten müdür yayımlayamaz', { yayimlar: false, hazirlar: true }, kayit(await k.oku(MUDUR, '/yonetim-belgeleri'))['yetki']);
    }
  } finally {
    const kisi = bul(dizi(await k.oku(YONETICI, '/kisiler'), 'kisiler'), veren.id, 'kişi');
    await k.iste(YONETICI, 'kişiyi pasife al', 'POST', `/kisiler/${String(veren.id)}/pasife-al`, { surum: sayi(kisi, 'surum') });
  }
}

async function yonetimBelgesi(k: Kol, bugun: string): Promise<void> {
  const veren = await verenAc(k);
  // Kurulumda ya da belgede hangi adım düşerse düşsün vekâlet açık kalmaz: ertesi günün belgesi dünkü kişi adına yayımlanır, ayrı bir hata
  // gibi görünürdü.
  try {
    await vekaletVer(k, bugun, veren);
    await belgeninOmru(k, bugun, veren.ad);
  } finally {
    await vereniKapat(k, veren);
  }
}

async function belgeninOmru(k: Kol, bugun: string, verenAdi: string): Promise<void> {
  const bolumler = async (): Promise<Kayit[]> => dizi(await k.oku(KALITE, '/yonetim-belgeleri/secenekler'), 'bolumler');
  // Form senaryosu da bölüm açar; kod ayrı olduğu için yan yana koşunca çakışmazlar.
  if ((await bolumler()).length === 0) await k.iste(YONETICI, 'belge bölümü aç', 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'BNY', ad: 'BNZ-Yönetim' });
  const bolum = (await bolumler())[0];
  const numara = k.b.rastgele.kod('belge').toUpperCase();
  const bilgi = { numara, ad: 'BNZ-Prosedür', tur: 'prosedur', bolumId: sayi(bolum, 'id'), gizlilik: null, kisitli: false, gorenRoller: [], gozdenGecirme: null };
  let son = kayit(await k.iste(KALITE, 'prosedür aç', 'POST', '/yonetim-belgeleri',
    { bilgi, ...(await pdfYukle(k, KALITE, 'BNZ-1.pdf')), revNo: null, revTarihi: null, neDegisti: null }));
  const id = sayi(son['belge'], 'id');
  const adres = `/yonetim-belgeleri/${String(id)}`;
  const surum = (): number => sayi(son['belge'], 'surum');
  const taslakNo = (): number => sayi(kayit(son['belge'])['acik'], 'surumId');
  const govde = (ek: Kayit = {}): Kayit => ({ surumId: taslakNo(), surum: surum(), ...ek });
  const yap = async (rol: Hesap, ad: string, uc: string, g: Kayit): Promise<void> => { son = kayit(await k.iste(rol, ad, 'POST', `${adres}/${uc}`, g)); };
  const taslak = (revNo: string, revTarihi: string, neDegisti: string | null = null): Kayit => govde({ revNo, revTarihi, neDegisti, dosya: null });
  const okurdaki = async (): Promise<Kayit | undefined> => dizi(await k.oku(OPERATOR, '/yonetim-belgeleri'), 'belgeler').find((b) => b['id'] === id);
  const acan = async (): Promise<Kayit> => { const l = dizi(await k.oku(OPERATOR, adres), 'surumler'); return { surum: l.length, revNo: l[0]?.['revNo'] }; };

  await k.denk(OPERATOR, 'yayımlanmayan belgeyi okuyan görmez', { gorunur: false }, { gorunur: (await okurdaki()) !== undefined });
  await k.red(KALITE, 'revizyon numarası olmadan onaya göndermeyi dene', `${adres}/onaya-gonder`, govde(), /Revizyon numarası girin/);
  await yap(KALITE, 'yarının tarihiyle taslağı kaydet', 'taslak-kaydet', taslak('00', gunEkle(bugun, 1)));
  await k.red(KALITE, 'yarının tarihiyle onaya göndermeyi dene', `${adres}/onaya-gonder`, govde(), /bugünden sonra olamaz/);
  const eskiSayfa = taslak('09', bugun);
  await yap(KALITE, 'taslağı düzelt', 'taslak-kaydet', taslak('00', bugun));
  await k.red(KALITE, 'eski sayfadan taslağın üstüne yazmayı dene', `${adres}/taslak-kaydet`, eskiSayfa, /değiştirildi/);
  await k.red(MUDUR, 'yürürlüğe girmemiş belgeyi kaldırmayı dene', `${adres}/kaldir`, { neden: 'BNZ', surum: surum() }, /taslağı silin/);
  await yap(KALITE, 'onaya gönder', 'onaya-gonder', govde());
  await k.red(KALITE, 'onaydaki taslağı değiştirmeyi dene', `${adres}/taslak-kaydet`, taslak('01', bugun), /onay bekliyor/);
  await yap(KALITE, 'onaydan geri çek', 'geri-cek', govde());
  await yap(KALITE, 'yeniden onaya gönder', 'onaya-gonder', govde());
  await yap(MUDUR, 'gerekçeyle geri çevir', 'geri-cevir', govde({ neden: 'BNZ-GERI' }));
  await k.denk(KALITE, 'geri çevrilen taslak yayımlanmadı', { durum: 'taslak', acik: 'taslak' }, { durum: kayit(son['belge'])['durum'], acik: kayit(kayit(son['belge'])['acik'])['durum'] });
  await yap(KALITE, 'düzeltip onaya gönder', 'onaya-gonder', govde());
  await k.red(KALITE, 'hazırlayan kendi belgesini yayımlamayı dene', `${adres}/yayimla`, govde({ gozdenGecirme: null }), /yetki/i);
  await k.red(YONETICI, 'her yetkisi olan yöneticiyle yayımlamayı dene', `${adres}/yayimla`, govde({ gozdenGecirme: null }), /yalnız Genel Müdür Yardımcısı/);
  await k.biri(MUDUR, 'iki kez yayımla: biri yazılır', [MUDUR, MUDUR], `${adres}/yayimla`, govde({ gozdenGecirme: gunEkle(bugun, 365) }), /değiştirildi|onay beklemiyor|taslak yok/);

  const oku = async (): Promise<void> => { son = kayit(await k.oku(KALITE, adres)); };
  await oku();
  await k.denk(KALITE, 'vekil, veren adına yayımladı', { durum: 'yayinda', adina: verenAdi }, { durum: kayit(son['belge'])['durum'], adina: dizi(son, 'surumler')[0]?.['adina'] });
  await k.denk(OPERATOR, 'okuyan yayımlanan revizyonu görür', { revNo: '00', durum: 'yayinda' }, await okurdaki());

  const yeni = async (revNo: string): Promise<Kayit> => ({ ...(await pdfYukle(k, KALITE, 'BNZ-2.pdf')), revNo, revTarihi: bugun, neDegisti: null, surum: surum() });
  // Kâğıtta "0" ile "00" aynı numaradır.
  await k.red(KALITE, 'aynı revizyon numarasını başka yazımla dene', `${adres}/surum-ekle`, await yeni('0'), /büyük olmalı/);
  await yap(KALITE, 'yeni sürüm ekle', 'surum-ekle', await yeni('01'));
  await k.red(KALITE, 'ne değiştiğini yazmadan onaya göndermeyi dene', `${adres}/onaya-gonder`, govde(), /Ne değiştiğini yazın/);
  await yap(KALITE, 'ne değiştiğini yaz', 'taslak-kaydet', taslak('01', bugun, 'BNZ-DEGISIKLIK'));
  await yap(KALITE, 'yeni sürümü onaya gönder', 'onaya-gonder', govde());
  await k.denk(OPERATOR, 'yeni sürüm onaydayken okuyan eskisini görür', { revNo: '00' }, await okurdaki());
  await k.denk(OPERATOR, 'belgeyi açan okuyan da onaydaki sürümü görmez', { surum: 1, revNo: '00' }, await acan());
  await yap(MUDUR, 'yeni sürümü yayımla', 'yayimla', govde({ gozdenGecirme: null }));
  const gorulen = dizi(await k.oku(OPERATOR, adres), 'surumler');
  const durumu = (revNo: string): unknown => gorulen.find((s) => s['revNo'] === revNo)?.['durum'];
  await k.denk(OPERATOR, 'yayında tek sürüm kalır, eskisi okunur', { yeni: 'yayinda', eski: 'eski', yayinda: 1, toplam: 2 },
    { yeni: durumu('01'), eski: durumu('00'), yayinda: gorulen.filter((s) => s['durum'] === 'yayinda').length, toplam: gorulen.length });

  await yap(KALITE, 'üçüncü sürümü aç', 'surum-ekle', await yeni('02'));
  await k.red(MUDUR, 'açık taslağı olan belgeyi kaldırmayı dene', `${adres}/kaldir`, { neden: 'BNZ', surum: surum() }, /açık bir taslağı var/);
  await k.denk(KALITE, 'taslak silinince belge kalır', { belgeSilindi: false }, await k.iste(KALITE, 'taslağı sil', 'POST', `${adres}/taslak-sil`, govde()));
  await oku();
  await yap(MUDUR, 'yürürlükten kaldır', 'kaldir', { neden: 'BNZ-KALDIR', surum: surum() });
  await k.red(KALITE, 'kaldırılan belgeye sürüm eklemeyi dene', `${adres}/surum-ekle`, await yeni('03'), /yürürlükten kaldırıldı/);
}

// 5680: şirketin formu yükleyenle yürürlüğe girer, kâğıtta yürürlükte olan prosedür beyanla alınır; aynı dosya ve küçük revizyon yazılmaz.
async function topluYukleme(k: Kol, bugun: string): Promise<void> {
  if (dizi(await k.oku(KALITE, '/yonetim-belgeleri/secenekler'), 'bolumler').length === 0) await k.iste(YONETICI, 'yükleme bölümü aç', 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'BNF', ad: 'BNZ-Formlar' });
  const bolumId = sayi(dizi(await k.oku(KALITE, '/yonetim-belgeleri/secenekler'), 'bolumler')[0], 'id');
  const yeniSatir = async (tur: string, revNo: string | null, numara = k.b.rastgele.kod('form').toUpperCase()): Promise<Kayit> => ({
    numara, ad: 'BNZ-Yüklenen', tur, bolumId, revNo, revTarihi: revNo === null ? null : bugun, neDegisti: null, kisitli: false, gorenRoller: [], sistemFormu: null, dosyalar: [await pdfYukle(k, KALITE, 'BNZ-F.pdf')],
  });
  const yukle = async (ad: string, g: Kayit): Promise<Kayit> => kayit(await k.iste(KALITE, ad, 'POST', '/yonetim-belgeleri/yukle', g));
  const okurdaki = async (numara: unknown): Promise<Kayit | undefined> => dizi(await k.oku(OPERATOR, '/yonetim-belgeleri'), 'belgeler').find((b) => b['numara'] === numara);
  const form = await yeniSatir('form', '00');
  await k.red(OPERATOR, 'okuyan form yüklemeyi dener', '/yonetim-belgeleri/yukle', form, /yetki/i);
  await k.denk(KALITE, 'yüklenen form yürürlüğe girer', { durum: 'yururlukte' }, await yukle('formu yükle', form));
  await k.denk(OPERATOR, 'okuyan yüklenen formu görür', { revNo: '00', tur: 'form', kagittan: false }, await okurdaki(form['numara']));
  await k.denk(KALITE, 'aynı dosya ikinci kez yazılmaz', { durum: 'vardi' }, await yukle('aynı formu yeniden yükle', form));
  await k.denk(KALITE, 'büyümeyen revizyon yazılmaz', { durum: 'yazilmadi' }, await yukle('aynı revizyonla başka dosya yükle', await yeniSatir('form', '0', String(form['numara']))));
  await k.denk(KALITE, 'büyük revizyon yürürlüğe girer', { durum: 'yururlukte' }, await yukle('yeni revizyonu yükle', { ...(await yeniSatir('form', '01', String(form['numara']))), neDegisti: 'BNZ-YENI' }));
  await k.denk(OPERATOR, 'okuyan yeni revizyonu görür', { revNo: '01' }, await okurdaki(form['numara']));
  const prosedur = await yeniSatir('prosedur', '02');
  await k.denk(KALITE, 'kâğıttaki prosedür yürürlüğe girer', { durum: 'yururlukte' }, await yukle('prosedürü yükle', prosedur));
  await k.denk(OPERATOR, 'kâğıttan alındığı görünür', { revNo: '02', kagittan: true }, await okurdaki(prosedur['numara']));
  await k.denk(KALITE, 'prosedürün sonraki revizyonu onaya gider', { durum: 'onayda' }, await yukle('prosedürün yeni revizyonunu yükle', { ...(await yeniSatir('prosedur', '03', String(prosedur['numara']))), neDegisti: 'BNZ-YENI' }));
  await k.denk(OPERATOR, 'onay beklerken eski revizyon yürürlüktedir', { revNo: '02' }, await okurdaki(prosedur['numara']));
  // Onay görevi açık kalmaz: robotun günü bekleyen iş bırakmadan kapanır.
  const bekleyen = dizi(await k.oku(KALITE, '/yonetim-belgeleri'), 'belgeler').find((b) => b['numara'] === prosedur['numara']);
  await k.iste(KALITE, 'onaydan geri çek', 'POST', `/yonetim-belgeleri/${String(sayi(bekleyen, 'id'))}/geri-cek`, { surumId: sayi(kayit(bekleyen)['acik'], 'surumId'), surum: sayi(bekleyen, 'surum') });
  const taslak = await yeniSatir('form', null);
  await k.denk(KALITE, 'revizyonu yazılmayan form taslak kalır', { durum: 'taslak' }, await yukle('revizyonsuz formu yükle', taslak));
  await k.denk(OPERATOR, 'taslağı okuyan görmez', { gorunur: false }, { gorunur: (await okurdaki(taslak['numara'])) !== undefined });
}

async function mevzuat(k: Kol, bugun: string): Promise<void> {
  const bilgi = { tur: 'yonetmelik', numara: k.b.rastgele.kod('mevzuat'), ad: 'BNZ-Yönetmelik', yayimlayan: null, baglanti: 'https://ornek.invalid/yonetmelik', yayin: null, bolumler: [], aralikAy: 1 };
  let son = kayit(await k.iste(KALITE, 'mevzuat kaydı aç', 'POST', '/dis-kaynaklar', { bilgi }));
  const id = sayi(son['kaynak'], 'id');
  const adres = `/dis-kaynaklar/${String(id)}`;
  const surum = (): number => sayi(son['kaynak'], 'surum');
  const yap = async (ad: string, uc: string, g: Kayit): Promise<void> => { son = kayit(await k.iste(KALITE, ad, 'POST', `${adres}/${uc}`, { ...g, surum: surum() })); };
  await k.red(KALITE, 'aynı numarayla ikinci kaydı dene', '/dis-kaynaklar', { bilgi }, /başka bir kayıtta var/);
  // 31 Ocak'tan bir ay sonrası şubatın son günüdür; ay taşmaz.
  await yap('31 Ocak kontrolünü yaz', 'kontrol', { sonuc: 'ayni', tarih: '2026-01-31', aciklama: null });
  await k.denk(OPERATOR, 'sonraki kontrol şubatın son günü, süresi geçti', { sonKontrol: '2026-01-31', sonrakiKontrol: '2026-02-28', gecti: true, etkiBekliyor: false },
    kayit(await k.oku(OPERATOR, adres))['kaynak']);
  await k.red(KALITE, 'öncekinden eski kontrol yazmayı dene', `${adres}/kontrol`, { sonuc: 'ayni', tarih: '2026-01-30', aciklama: null, surum: surum() }, /son kontrolden önce olamaz/);
  await k.red(KALITE, 'yarının kontrolünü yazmayı dene', `${adres}/kontrol`, { sonuc: 'ayni', tarih: gunEkle(bugun, 1), aciklama: null, surum: surum() }, /bugünden sonra olamaz/);
  await k.red(KALITE, 'ne değiştiğini yazmadan "değişmiş" demeyi dene', `${adres}/kontrol`, { sonuc: 'degismis', tarih: bugun, aciklama: null, surum: surum() }, /Ne değiştiğini yazın/);
  await k.red(KALITE, 'değişiklik yokken etki yazmayı dene', `${adres}/etki`, { aciklama: 'BNZ-ETKI', surum: surum() }, /Değerlendirilecek değişiklik yok/);
  await yap('değişikliği yaz', 'kontrol', { sonuc: 'degismis', tarih: bugun, aciklama: 'BNZ-DEGISTI' });
  await k.denk(KALITE, 'değişiklik etkisini bekler, süre yenilenir', { sonKontrol: bugun, gecti: false, etkiBekliyor: true }, son['kaynak']);
  await yap('etkisini yaz', 'etki', { aciklama: 'BNZ-ETKI' });
  await k.denk(KALITE, 'etki yazılınca bekleyen kalmaz', { etkiBekliyor: false, sonKontrol: bugun }, son['kaynak']);
  await yap('bilgiyi düzelt', 'bilgi', { bilgi: { ...bilgi, aralikAy: null } });
  await k.denk(KALITE, 'aralığı olmayan kayıtta sonraki gün uydurulmaz', { sonrakiKontrol: null, gecti: false }, son['kaynak']);
  await yap('kaydı kaldır', 'kaldir', { neden: 'BNZ-KALDIR' });
  await k.red(KALITE, 'kaldırılan kayda kontrol yazmayı dene', `${adres}/kontrol`, { sonuc: 'ayni', tarih: bugun, aciklama: null, surum: surum() }, /kaldırıldı/);
}

export default senaryo({
  ad: 'yonetim-belgesi-gunu',
  roller: [YONETICI, MUDUR, KALITE, OPERATOR],
  sonAdim: () => SON_ADIM,
  async kos(b) {
    const bugun = tesisGunu(Date.now());
    await kollariKos(b, KALITE, SON_ADIM, [['yonetim-belgesi', (k) => yonetimBelgesi(k, bugun)], ['toplu-yukleme', (k) => topluYukleme(k, bugun)], ['mevzuat', (k) => mevzuat(k, bugun)]]);
  },
});
