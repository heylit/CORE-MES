import { randomUUID } from 'node:crypto';
import { ADRES, expect, test } from './ortak.ts';

// Her sayfada en çok bir birincil (sarı) düğme (kullanıcı kararı 2155-9 a, 06.11.2026): ikincisi çizgili olur, izleme sayfası
// birincil taşımaz. Menüdeki bütün sayfalar gezilir; içerikteki görünür birincil düğmeler sayılır (kabuk sayılmaz).
// BORC bugün kuralı aşan dış modül sayfalarıdır: ekranları teslim olduğu gibidir, bulgu modülün UYUM-BORCU.md dosyasında
// "bağlamada kapanacak" başlığındadır. Sayı yalnız düşebilir; yeni sayfa ya da artan sayı testi düşürür.
// Sayım veri yüklenince ve sayı art arda üç okumada aynı kalınca yapılır. Satır başına birincil taşıyan liste (sayısı günün
// verisine bağlı) HARIC'te sayılmaz; o borç da modülün UYUM-BORCU.md dosyasındadır.
test.use({ hesap: 'ornek.yonetici' });

const BORC: Readonly<Record<string, number>> = {
  '/ayarlar': 15,
  '/cnc-kurulum': 3,
  // Motor'un borcu; kök adres (/plan) Kokpit'tir ve sınırdadır.
  '/plan/plan': 3,
  // Planlama'nın ikinci menü görünümleri (B-2483-48): ekranlar teslim olduğu gibidir; sayı yalnız düşebilir.
  // Satış siparişleri, Malzeme ve fason ile Kapasite'nin yerine geçtiği eski ekranlar kendi adresiyle, Ayarlar ve raporlar'ın yerleri
  // `?yer=` ile ölçülür (5121).
  '/plan/siparisler?eski=ysiparis': 3,
  '/plan/malzeme?eski=terminler': 3,
  '/plan/siparisler?eski=denge': 3,
  '/plan/ayarlar?yer=maliyet': 2,
  '/plan/ayarlar?yer=gider': 2,
  '/plan/malzeme?eski=malzplan': 2,
  '/plan/malzeme?eski=fasonplan': 2,
  '/plan/kapasite?eski=ufuk': 2,
  '/plan/kapasite?eski=mesaiplan': 2,
  '/plan/siparisler?eski=sevkiyat': 2,
  '/recete-rota/plan': 3,
  '/degisiklik-yonetimi': 2,
  '/recete-rota': 2,
  '/recete-rota/schema': 2,
  '/finans/firmalar': 2,
  '/stok/mal-kabul': 2,
  '/stok/malzemeler': 2,
};

const HARIC: Readonly<Record<string, string>> = {
  // Finans yapılacaklar listesi: her satırda bir birincil (Tahsilat gir, Ödeme gir, Tahsil edildi, Ödendi).
  '/finans': '.tc-fa-is-eylem',
  // İK'nın Bugün ekranı (4879 a): her işin satırında bir birincil (Onayla, Değerlendir, Bildirge verildi).
  '/ik': '.tc-ikr-is-eylem',
  // Depo işleri (4470): her satırda yapılacak işin bir birincili (Kabul et, Sevk et, Teslim et, Say); eski adresler /stok'a yönlenir.
  '/stok': '.tc-stok-eylem',
  '/stok/mal-kabul': '.tc-stok-eylem',
  '/stok/sepet': '.tc-stok-eylem',
  '/stok/depo-sevk': '.tc-stok-eylem',
  // Basılacaklar (4871): bekleyen her etiketin satırında bir birincil (Bas); yandaki etiketin Bas düğmesi sayılır.
  '/etiket-merkezi': '.tc-etk-kayit-son',
};

// Bütün sayfalar tek testte 3,5 dakika sürüyor ve ekran işinin sonuna kalınca süreyi tek başına uzatıyordu: sayfalar parçalara
// bölünür, parçalar yan yana koşar. Her parça listeyi baştan toplar; sayfanın parçası adresinden hesaplanır,
// böylece bir parçanın listesi farklı çıksa da öteki sayfalar yerinde kalır ve hiçbiri sessizce atlanmaz.
const PARCA = 4;
const parcasi = (yol: string): number => [...yol].reduce((t, h) => t + (h.codePointAt(0) ?? 0), 0) % PARCA;
for (let parca = 0; parca < PARCA; parca += 1) {
  test(`her sayfada en çok bir birincil düğme; bugünkü aşımlar borç listesindedir ve artmaz (${String(parca + 1)}/${String(PARCA)})`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'düğme sayısı genişliğe bağlı değil; bir genişlikte sınanır');
    test.setTimeout(300_000);
    await ac('/');
    const yollar: string[] = await page.evaluate(() => [...new Set(
      [...document.querySelectorAll('a[href^="/"]')].map((a) => (a.getAttribute('href') ?? '').split(/[?#]/)[0] ?? ''),
    )].filter((y) => y !== '' && !/cikis|oturum/.test(y)));
    expect(yollar.length).toBeGreaterThan(20);
    // Planlama sayfalarındaki birincil sayısı çalışma olup olmamasına bağlıdır: sonuç veritabanındaki duruma ve spec sırasına bağlı
    // kalmasın diye çalışma her koşuda açılır (var olan çalışmaya dokunmaz).
    // Dört parça yan yana koşar: ilk kaydı aynı anda açan parçalardan biri 409 alır, kayıt o an vardır ve ikinci istek onu döner.
    const olustur = () => page.request.post(`${ADRES}/api/plan/planlama-calismasi/olustur`, { headers: { 'istek-kimligi': randomUUID() } });
    let calisma = await olustur();
    if (calisma.status() === 409) calisma = await olustur();
    expect(calisma.status(), await calisma.text()).toBe(200);
    // Planlama'nın alt görünümleri yalnız ikinci menüdedir (B-2483-48): menüden toplanır, kök sayfayla birlikte ölçülür.
    await ac('/plan');
    // Planlama kabı (.tc-py) da, içindeki motor tahtası (.tc-pym) da data-gorunum taşır; yalnız kap beklenir.
    await expect(page.locator('.tc-py[data-gorunum]')).toBeVisible();
    const planlama = await page.evaluate(() => [...new Set(
      [...document.querySelectorAll('a[href^="/plan/"]')].map((a) => (a.getAttribute('href') ?? '').split(/[?#]/)[0] ?? ''),
    )]);
    expect(planlama.length).toBeGreaterThanOrEqual(4);
    // Ayarlar ve raporlar'ın yerleri menüde bağlantı değildir (5121).
    const sekmeler = ['saglik', 'analiz', 'zaman', 'fason', 'takvim', 'personel', 'malzeme', 'aparat', 'matris', 'maliyet', 'plan-maliyeti', 'gider'].map((y) => `/plan/ayarlar?yer=${y}`);
    // Motor menüde değildir (4246), Kokpit'in Diğer menüsünden; eski ekranlar yeni sayfalarının Diğer menüsünden açılır.
    const menuDisi = ['/plan/plan', '/plan/siparisler?eski=ysiparis', '/plan/siparisler?eski=sevkiyat', '/plan/siparisler?eski=denge', '/plan/siparisler?bakis=maliyet',
      '/plan/malzeme?bakis=takvim', '/plan/malzeme?eski=malzplan', '/plan/malzeme?eski=terminler', '/plan/malzeme?eski=fasonplan',
      '/plan/kapasite?sure=hafta', '/plan/kapasite?sure=yil', '/plan/kapasite?eski=ufuk', '/plan/kapasite?eski=mesaiplan'];
    for (const y of [...planlama, ...sekmeler, ...menuDisi]) if (!yollar.includes(y)) yollar.push(y);

    const asan: string[] = [];
    const hepsi = ['/', ...yollar.filter((y) => y !== '/')];
    for (const yol of hepsi.filter((y) => parcasi(y) === parca)) {
      await ac(yol);
      const say = () => page.evaluate((haric) => {
        const kok = document.querySelector('main.tc-kabuk-icerik') ?? document.body;
        if (kok.querySelector('[aria-busy="true"]')) return -1;
        return [...kok.querySelectorAll<HTMLElement>('.tc-dugme-birincil')].filter((d) => {
          const k = d.getBoundingClientRect();
          return k.width > 0 && k.height > 0 && getComputedStyle(d).visibility !== 'hidden' && (haric === null || d.closest(haric) === null);
        }).length;
      }, HARIC[yol] ?? null);
      // Yükleme sürerken sayı değişir: art arda üç aynı okuma (yarım saniye arayla) beklenir.
      let okumalar: number[] = [];
      await expect.poll(async () => {
        okumalar = [...okumalar, await say()].slice(-3);
        return okumalar.length === 3 && okumalar[0] !== -1 && okumalar.every((o) => o === okumalar[0]);
      }, { message: `${yol}: birincil sayısı durulmadı`, intervals: [500], timeout: 20_000 }).toBe(true);
      const sayi = okumalar[0] ?? 0;
      const sinir = BORC[yol] ?? 1;
      if (sayi > sinir) asan.push(`${yol}: ${String(sayi)} birincil (sınır ${String(sinir)})`);
    }
    expect(asan).toEqual([]);
  });
}
