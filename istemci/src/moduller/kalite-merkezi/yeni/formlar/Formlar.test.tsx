import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { kirliAdlar } from '../../../../ortak/rota/ayrilma-uyarisi.tsx';
import { kayitYazmalari, kmAc, kmAdresi, MUAYENECI, MUHENDIS, OKUYAN, YONETICI } from '../test-ortak.tsx';
import { formListesi, terminalFormlari } from './sablonlar.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const kayit = (durum: string, ek: Record<string, unknown> = {}) => ({
  _id: 'f1', kod: 'KF-08', ad: 'FOD kontrol listesi', rev: '00', tarih: '2026-10-01', dolduran: 'Deneme Dolduran', durum, liste: { '1_0': 'Evet' }, ...ek,
});
const DEGISMIS = { _id: 't1', kod: 'KF-08', ad: 'FOD kontrol listesi', rev: '01', yurur: '2026-10-01', dsl: '# Bölüm\n? Madde' };

const kart = async (kod: string) => within((await screen.findByText(kod, { selector: '.tc-km3-kart-ust span' })).closest('article') as HTMLElement);
const satir = async () => within((await screen.findByText('Deneme Dolduran')).closest('tr') as HTMLElement);
const govde = (y: { govde: unknown }) => JSON.stringify(y.govde);

describe('Formlar yetkileri', () => {
  it('mühendis form tasarlar, doldurur ve şablonu düzenler', async () => {
    kmAc('formlar', MUHENDIS);
    expect(await screen.findByRole('button', { name: /Yeni form tasarla/ })).toBeTruthy();
    const k = await kart('KF-08');
    expect(k.getByRole('button', { name: /Doldur/ })).toBeTruthy();
    expect(k.getByRole('button', { name: /Düzenle/ })).toBeTruthy();
  });

  it('muayeneci doldurur ama şablon tasarlayamaz (229 a)', async () => {
    kmAc('formlar', MUAYENECI);
    const k = await kart('KF-08');
    expect(k.getByRole('button', { name: /Doldur/ })).toBeTruthy();
    expect(k.queryByRole('button', { name: /Düzenle/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Yeni form tasarla/ })).toBeNull();
  });

  it('yalnız okuyan yalnız boş form yazdırır', async () => {
    kmAc('formlar', OKUYAN);
    const k = await kart('KF-08');
    expect(k.queryByRole('button', { name: /Doldur/ })).toBeNull();
    expect(k.getByRole('button', { name: /Boş form/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeni form tasarla/ })).toBeNull();
  });

  it('varsayılana dönme mühendis ve yöneticide, muayenecide yok (260 a)', async () => {
    kmAc('formlar', MUHENDIS, { tpl: [DEGISMIS] });
    expect((await kart('KF-08')).getByRole('button', { name: /Varsayılana dön/ })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    kmAc('formlar', YONETICI, { tpl: [DEGISMIS] });
    expect((await kart('KF-08')).getByRole('button', { name: /Varsayılana dön/ })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    kmAc('formlar', MUAYENECI, { tpl: [DEGISMIS] });
    expect((await kart('KF-08')).queryByRole('button', { name: /Varsayılana dön/ })).toBeNull();
  });

  it('onay bekleyen kaydı yalnız mühendis onaylar', async () => {
    kmAc('formlar', MUAYENECI, { frm: [kayit('Onay bekliyor')] });
    expect((await satir()).queryByRole('button', { name: /^Onayla/ })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    kmAc('formlar', MUHENDIS, { frm: [kayit('Onay bekliyor')] });
    expect((await satir()).getByRole('button', { name: /^Onayla/ })).toBeTruthy();
  });

  it('onaylı kayıt düzenlenmez; onayı yalnız mühendis geri alır, silme yalnız yöneticide', async () => {
    kmAc('formlar', MUAYENECI, { frm: [kayit('Onaylandı')] });
    let s = await satir();
    expect(s.queryByRole('button', { name: /Düzenle/ })).toBeNull();
    expect(s.queryByRole('button', { name: /Onayı geri al/ })).toBeNull();
    expect(s.queryByRole('button', { name: /Sil/ })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    kmAc('formlar', MUHENDIS, { frm: [kayit('Onaylandı')] });
    s = await satir();
    expect(s.getByRole('button', { name: /Onayı geri al/ })).toBeTruthy();
    expect(s.queryByRole('button', { name: /Sil/ })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    kmAc('formlar', YONETICI, { frm: [kayit('Onaylandı')] });
    expect((await satir()).getByRole('button', { name: /Sil/ })).toBeTruthy();
  });
});

describe('Form kayıtları', () => {
  it('onaylama onaylayanı göndermez, durumu Onaylandı yapar', async () => {
    const { yazmalar } = kmAc('formlar', MUHENDIS, { frm: [kayit('Onay bekliyor', { onaylayan: 'Sahte', onayTarih: '2026-01-01' })] });
    fireEvent.click((await satir()).getByRole('button', { name: /^Onayla/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'frm')).toHaveLength(1));
    const g = govde(kayitYazmalari(yazmalar, 'frm')[0]!);
    expect(g).toContain('"durum":"Onaylandı"');
    expect(g).not.toContain('onaylayan');
    expect(g).not.toContain('onayTarih');
  });

  it('yanıtsız maddesi olan taslak onaya gönderilmez, tam olan gönderilir', async () => {
    const { yazmalar } = kmAc('formlar', MUAYENECI, { frm: [kayit('Taslak', { liste: { '1_0': '' } })] });
    fireEvent.click((await satir()).getByRole('button', { name: /Onaya gönder/ }));
    expect(await screen.findByText(/yanıtlanmamış/)).toBeTruthy();
    expect(kayitYazmalari(yazmalar, 'frm')).toHaveLength(0);
    cleanup(); vi.unstubAllGlobals();
    const ikinci = kmAc('formlar', MUAYENECI, { frm: [kayit('Taslak')] });
    fireEvent.click((await satir()).getByRole('button', { name: /Onaya gönder/ }));
    await waitFor(() => expect(kayitYazmalari(ikinci.yazmalar, 'frm')).toHaveLength(1));
    expect(govde(kayitYazmalari(ikinci.yazmalar, 'frm')[0]!)).toContain('"durum":"Onay bekliyor"');
  });

  it('doldurulan form dolduranla taslak olarak kaydedilir', async () => {
    const { yazmalar } = kmAc('formlar', MUAYENECI);
    fireEvent.click((await kart('KF-08')).getByRole('button', { name: /Doldur/ }));
    fireEvent.change(await screen.findByLabelText(/Dolduran/), { target: { value: 'Deneme Muayeneci' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslak kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'frm')).toHaveLength(1));
    const g = govde(kayitYazmalari(yazmalar, 'frm')[0]!);
    expect(g).toContain('"kod":"KF-08"');
    expect(g).toContain('"durum":"Taslak"');
    expect(g).toContain('"dolduran":"Deneme Muayeneci"');
  });

  it('4060 a: form bütün adımlar açık akışta açılır; maddeler eksikken onaya gönderilmez, tamamlanınca gönderilir', async () => {
    const { yazmalar } = kmAc('formlar', MUAYENECI);
    fireEvent.click((await kart('KF-08')).getByRole('button', { name: /Doldur/ }));
    expect(await screen.findByRole('button', { name: 'Tek tek sor' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Üretimden' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Dolduran/), { target: { value: 'Deneme Muayeneci' } });
    fireEvent.change(screen.getByLabelText(/Alan \/ hat/), { target: { value: 'Hat 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve onaya gönder' }));
    expect(await screen.findByText('Eksikleri tamamlayın ya da taslak olarak kaydedin.')).toBeTruthy();
    expect(kayitYazmalari(yazmalar, 'frm')).toHaveLength(0);
    screen.getAllByRole('button', { name: 'Yanıtsızları "Evet" yap', hidden: true }).forEach((b) => fireEvent.click(b));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve onaya gönder' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'frm')).toHaveLength(1));
    const g = govde(kayitYazmalari(yazmalar, 'frm')[0]!);
    expect(g).toContain('"durum":"Onay bekliyor"');
    expect(g).toContain('"0_0":"Hat 1"');
    expect(g).toContain('"1_0":"Evet"');
  });

  it('4060 a: iş emri seçilince şablonun parça ve müşteri alanları dolar, parça adedi dolmaz; kayda emir ve parça no yazılır', async () => {
    const sablon = { _id: 't2', kod: 'KF-08', ad: 'FOD kontrol listesi', rev: '01', yurur: '2026-10-01', dsl: '# Parça\nParça no\nParça adı\nParça adedi | sayı\nMüşteri\nMüşteri şikayet no' };
    const { yazmalar } = kmAc('formlar', MUAYENECI, { tpl: [sablon] }, { emirler: [
      { kimlik: 'ms-4', no: 'ORN-MS-4', tip: 'Müşteri siparişi', acik: true, malzemeNo: null, parcaNo: 'ORN-P-7', parcaAdi: 'ORN mil', miktar: 12, termin: null, firmaId: 8, firmaAd: 'ORN-MUSTERI' },
    ] });
    fireEvent.click((await kart('KF-08')).getByRole('button', { name: /Doldur/ }));
    fireEvent.change(await screen.findByLabelText(/Dolduran/), { target: { value: 'Deneme Muayeneci' } });
    await waitFor(() => expect(document.querySelector('datalist option[value="ORN-MS-4"]')).toBeTruthy());
    fireEvent.change(within(screen.getByRole('region', { name: 'Üretimden' })).getByLabelText(/İş emri/), { target: { value: 'ORN-MS-4' } });
    const deger = (r: RegExp) => (screen.getByLabelText(r) as HTMLInputElement).value;
    expect(deger(/^Parça no/)).toBe('ORN-P-7');
    expect(deger(/^Parça adı/)).toBe('ORN mil');
    expect(deger(/^Parça adedi/)).toBe('');
    expect(deger(/^Müşteri$|^Müşteri[^ ş]/)).toBe('ORN-MUSTERI');
    expect(deger(/^Müşteri şikayet no/)).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Taslak kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'frm')).toHaveLength(1));
    const g = govde(kayitYazmalari(yazmalar, 'frm')[0]!);
    expect(g).toContain('"emir":"ORN-MS-4"');
    expect(g).toContain('"parcaNo":"ORN-P-7"');
    expect(g).toContain('"ORN mil"');
  });

  it('4087-2: büyük harfli ve İ\'li etiketler emirden dolar; müşteri talebi ve notu müşteri adıyla dolmaz', async () => {
    const sablon = { _id: 't3', kod: 'KF-08', ad: 'FOD kontrol listesi', rev: '01', yurur: '2026-10-01', dsl: '# Parça\nPARÇA NO\nParça İsmi\nMÜŞTERİ\nMüşteri talebi\nMüşteri notu' };
    kmAc('formlar', MUAYENECI, { tpl: [sablon] }, { emirler: [
      { kimlik: 'ms-4', no: 'ORN-MS-4', tip: 'Müşteri siparişi', acik: true, malzemeNo: null, parcaNo: 'ORN-P-7', parcaAdi: 'ORN mil', miktar: 12, termin: null, firmaId: 8, firmaAd: 'ORN-MUSTERI' },
    ] });
    fireEvent.click((await kart('KF-08')).getByRole('button', { name: /Doldur/ }));
    await waitFor(() => expect(document.querySelector('datalist option[value="ORN-MS-4"]')).toBeTruthy());
    fireEvent.change(within(screen.getByRole('region', { name: 'Üretimden' })).getByLabelText(/İş emri/), { target: { value: 'ORN-MS-4' } });
    const deger = (r: RegExp) => (screen.getByLabelText(r) as HTMLInputElement).value;
    expect(deger(/^PARÇA NO/)).toBe('ORN-P-7');
    expect(deger(/^Parça İsmi/)).toBe('ORN mil');
    expect(deger(/^MÜŞTERİ/)).toBe('ORN-MUSTERI');
    expect(deger(/^Müşteri talebi/)).toBe('');
    expect(deger(/^Müşteri notu/)).toBe('');
  });

  it('bağlı form Doldur ile kendi modülünde yeni kayıt açar', async () => {
    kmAc('formlar', MUHENDIS);
    fireEvent.click((await kart('KF-01')).getByRole('button', { name: /Doldur/ }));
    expect(await screen.findByRole('heading', { name: /Uygunsuzluk kaydet/ })).toBeTruthy();
  });
});

describe('Bilgisi kayıttan dolan formlar (4877 D5)', () => {
  const YERLER = { 'KF-10': 'Değişiklik Yönetimi', 'KF-13': 'Uygunsuzluk kaydının kararı', 'KF-19': 'Etiket Merkezi', 'KF-20': 'Üretim emirleri, uygunluk belgesi', 'KF-21': 'Proses, kontrol planı' };

  it('beş formda Doldur yok; kart bilginin bugünkü yerini söyler, sayfayı açabilen kişiye bağlantı verir', async () => {
    kmAc('formlar', { ...YONETICI, kullanici: { ...YONETICI.kullanici, islemler: [...YONETICI.kullanici.islemler, 'sayfa.kalite-merkezi', 'sayfa.proses'] } });
    for (const [kod, yer] of Object.entries(YERLER)) {
      const k = await kart(kod);
      expect(k.queryByRole('button')).toBeNull();
      expect(k.getByText('kapandı')).toBeTruthy();
      expect(k.getByText(new RegExp(yer))).toBeTruthy();
    }
    expect((await kart('KF-21')).getByRole('link', { name: YERLER['KF-21'] }).getAttribute('href')).toBe('/proses/kontrol-plani');
    const k19 = await kart('KF-19');
    expect(k19.getByText('Etiket: Etiket Merkezi')).toBeTruthy();
    expect(k19.getByText('Karar: gelen malzemede Giriş kontrolü, hatalı parçada Hatalı parçalar, ötekilerde Uygunsuzluklar')).toBeTruthy();
    expect(k19.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/kalite-merkezi/giris-kontrolu', '/kalite-merkezi/hatali-parcalar', '/kalite-merkezi/uygunsuzluklar']);
    expect((await kart('KF-08')).getByRole('button', { name: /Doldur/ })).toBeTruthy();
  });

  it('5412: KF-19 kartındaki karar bağlantısı yalnız o sayfayı açabilene verilir; yerlerin adı herkese yazılır', async () => {
    kmAc('formlar', OKUYAN);
    const k = await kart('KF-19');
    expect(k.getAllByRole('link').map((a) => a.textContent)).toEqual(['Uygunsuzluklar']);
    expect(k.getByText(/hatalı parçada Hatalı parçalar/)).toBeTruthy();
  });

  it('eskiden doldurulmuş kaydı listede kalır ve açılır; terminalde önerilmez', async () => {
    kmAc('formlar', MUHENDIS, { frm: [kayit('Taslak', { kod: 'KF-10', ad: 'Eski kayıt' })] });
    expect((await satir()).getByText(/KF-10/)).toBeTruthy();
    const kodlar = terminalFormlari(formListesi([{ _id: 't2', kod: 'KF-10', ad: 'Deneme', rev: '01', dsl: '# Bölüm\n? Madde', terminal: true }, { ...DEGISMIS, terminal: true }], undefined)).map((f) => f.kod);
    expect(kodlar).toEqual(['KF-08']);
  });
});

describe('Eski ürün durum etiketi stoktaki durumu gösterir (5412)', () => {
  const ESKI = {
    _id: 'e1', kod: 'KF-19', ad: 'Ürün durum etiketi', rev: '00', tarih: '2026-10-01', dolduran: 'Deneme Dolduran', durum: 'Taslak', etiket: true, sonuc: 'KABUL',
    dsl: '# Etiket\nDurum * | seçim: KABUL, RET\nParça no *\nLot / seri no', veri: { '0_0': 'KABUL', '0_1': 'ORN-1', '0_2': 'LT-000040' },
  };
  const DSLSIZ = { ...ESKI, dsl: undefined, veri: undefined, cevaplar: { Durum: 'KABUL', 'Lot no': 'LT-000040' } };
  const LOT = {
    tur: 'lot', parti: { id: 1, lotNo: 'LT-000040', etiket: 'LT-000040' }, ozet: { kod: 'ORN-HAM-1', birim: 'adet' }, toplam: '40',
    bakiyeler: [{ id: 1, kaliteDurumu: 'serbest', miktar: '30.000' }, { id: 2, kaliteDurumu: 'serbest', miktar: '8.000' }, { id: 3, kaliteDurumu: 'red', miktar: '2.000' }],
  };
  const cevap = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
  const ac = (kayitlar: Record<string, unknown>[], coz: () => Response | Promise<Response>) => {
    const istekler: string[] = [];
    const s = kmAc('formlar', MUHENDIS, { frm: kayitlar }, { uc: (y, yol) => { if (!yol.startsWith('/stok/')) return null; istekler.push(`${y} ${decodeURIComponent(yol)}`); return coz(); } });
    return { ...s, istekler };
  };
  const goruntule = async () => { fireEvent.click((await satir()).getByRole('button', { name: /Görüntüle/ })); return within(await screen.findByRole('region', { name: 'Stokta şimdi' })); };
  const belgeler = () => [...document.querySelectorAll('.tc-km-onizleme, .tc-km-baski')].map((e) => e.textContent ?? '');

  it.each([['etiket', ESKI], ['normal form', { ...ESKI, etiket: false }], ['soru-cevap', DSLSIZ]])('%s biçiminde seçim "Formda yazılan" diye anılır, stoktaki durum üstünde ayrı durur', async (_ad, k) => {
    const { istekler, yazmalar } = ac([k], () => cevap(LOT));
    const stok = await goruntule();
    const satirlar = (await stok.findAllByRole('listitem')).map((l) => l.textContent);
    expect(satirlar).toEqual(['SERBEST38 adet', 'RED2 adet']);
    expect(stok.getByText(/Lot LT-000040, malzeme ORN-HAM-1\. Okundu: \d\d\.\d\d\.\d{4} \d\d:\d\d/)).toBeTruthy();
    expect(stok.getByText('Bu lottan ayrılan lotlar burada görünmez')).toBeTruthy();
    expect(belgeler()).toHaveLength(2);
    for (const b of belgeler()) {
      expect(b).toContain('Formda yazılan: KABUL');
      expect(b).toContain("Eski kayıt, parçaya yapıştırılmaz. Güncel durum için Stok'a bakın.");
      expect(b).not.toMatch(/SERBEST|Stokta şimdi/);
    }
    expect(document.querySelector('.tag-st')).toBeNull();
    expect(istekler).toEqual(['GET /stok/kod-coz?kod=LOT:LT-000040']);
    expect(yazmalar).toEqual([]);
  });

  it('boş seçimde "boş" yazar, "Tamamlandı" yazmaz; kişinin kendi etiket formu eskisi gibi basılır', async () => {
    ac([{ ...ESKI, etiket: false, sonuc: 'Tamamlandı', veri: { '0_2': 'LT-000040' } }], () => cevap(LOT));
    await goruntule();
    expect(belgeler()[0]).toContain('Formda yazılan: boş');
    expect(belgeler()[0]).not.toContain('Tamamlandı');
    cleanup(); vi.unstubAllGlobals();
    const { istekler } = ac([{ ...ESKI, kod: 'ORN-F1' }], () => cevap(LOT));
    fireEvent.click((await satir()).getByRole('button', { name: /Görüntüle/ }));
    await waitFor(() => expect(document.querySelector('.tc-km-onizleme .tag-st')?.textContent).toBe('KABUL'));
    expect(belgeler()[0]).not.toMatch(/Formda yazılan|Eski kayıt/);
    expect(screen.queryByRole('region', { name: 'Stokta şimdi' })).toBeNull();
    expect(istekler).toEqual([]);
  });

  it.each([
    ['bulunmayan numara', { tur: 'bilinmiyor', kod: 'x' }, 200, 'Bu numarayla stokta lot bulunamadı'],
    ['lot yerine konum', { tur: 'konum', konum: {}, bakiyeler: LOT.bakiyeler, sonHareketId: 1 }, 200, 'Bu numarayla stokta lot bulunamadı'],
    ['lot yerine malzeme', { tur: 'malzeme', ozet: LOT.ozet, toplam: '40', bakiyeler: LOT.bakiyeler, kesit: null }, 200, 'Bu numarayla stokta lot bulunamadı'],
    ['tükenmiş lot', { ...LOT, bakiyeler: [] }, 200, 'Bu lotun stoğu kalmadı'],
    ['yetkisiz kişi', { kod: 'YETKI', mesaj: 'Yetkiniz yok.' }, 403, 'Stok durumunu görme yetkiniz yok'],
    ['sunucu hatası', { kod: 'SUNUCU', mesaj: 'Deneme hata' }, 500, 'Stok durumu okunamadı'],
  ])('%s: ne olduğu söylenir, durum ve sayı yazılmaz', async (_ad, g, durum, ileti) => {
    ac([ESKI], () => cevap(g, durum));
    const stok = await goruntule();
    expect(await stok.findByText(ileti)).toBeTruthy();
    expect(stok.queryByRole('listitem')).toBeNull();
    // Okunma saati sayı aramasına girmez: dakika 38 olunca adet sanılıyordu.
    expect(screen.getByRole('region', { name: 'Stokta şimdi' }).textContent?.replace(/Okundu: [\d. :]+/, '')).not.toMatch(/SERBEST|RED|38/);
    expect(stok.queryByRole('button') !== null).toBe(durum === 500);
  });

  it('lot alanı tanınmayan kayıtta numaranın kayıttan alınması söylenir', async () => {
    const { istekler } = ac([{ ...ESKI, dsl: '# Etiket\nDurum\nSeri no', veri: { '0_0': 'KABUL', '0_1': 'S-1' } }], () => cevap(LOT));
    expect((await goruntule()).getByText("Lot no okunamadı, kayıttaki numarayı Stok'ta arayın")).toBeTruthy();
    expect(istekler).toEqual([]);
  });

  it('okunamayan durum yeniden okunur', async () => {
    let n = 0;
    ac([ESKI], () => (n++ === 0 ? cevap({ kod: 'SUNUCU', mesaj: 'Deneme hata' }, 500) : cevap(LOT)));
    const stok = await goruntule();
    fireEvent.click(await stok.findByRole('button', { name: 'Yeniden dene' }));
    expect(await stok.findAllByRole('listitem')).toHaveLength(2);
  });

  it('pencere yeniden açılınca stok yeniden okunur, eski cevap gösterilmez', async () => {
    let n = 0;
    const { istekler } = ac([ESKI], () => (n++ === 0 ? cevap(LOT) : cevap({ ...LOT, bakiyeler: [{ id: 3, kaliteDurumu: 'red', miktar: '40.000' }] })));
    expect(await (await goruntule()).findAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Stokta şimdi' })).toBeNull());
    const stok = await goruntule();
    expect((await stok.findAllByRole('listitem')).map((l) => l.textContent)).toEqual(['RED40 adet']);
    expect(istekler).toHaveLength(2);
  });

  it('okuma sürerken alınan baskı ve HTML stok durumu taşımaz; cevap gelince tek istekle pencerede görünür', async () => {
    let gelsin: (r: Response) => void = () => undefined;
    const { istekler } = ac([ESKI], () => new Promise<Response>((t) => { gelsin = t; }));
    const stok = await goruntule();
    expect(await stok.findByText('Okunuyor')).toBeTruthy();
    const govdeler: BlobPart[][] = [];
    vi.stubGlobal('Blob', class { constructor(p: BlobPart[]) { govdeler.push(p); } });
    const ozgun = URL.createObjectURL;
    URL.createObjectURL = () => 'blob:deneme';
    const bas = vi.fn();
    vi.stubGlobal('print', bas);
    const tikla = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const al = () => { fireEvent.click(screen.getByRole('button', { name: /HTML indir/ })); fireEvent.click(screen.getByRole('button', { name: /^Yazdır/ })); };
    try {
      al();
      gelsin(cevap(LOT));
      expect(await stok.findAllByRole('listitem')).toHaveLength(2);
      al();
    } finally {
      URL.createObjectURL = ozgun;
      tikla.mockRestore();
    }
    expect(bas).toHaveBeenCalledTimes(2);
    expect(govdeler).toHaveLength(2);
    for (const b of [...govdeler.map((p) => String(p[0])), ...belgeler()]) {
      expect(b).toContain('Formda yazılan: KABUL');
      expect(b).not.toMatch(/Okunuyor|Stokta şimdi|SERBEST|adet/);
    }
    expect(istekler).toHaveLength(1);
  });

  it('lotsuz kayıtta istek gitmez; ikinci kayıt açılınca geç gelen ilk cevap ona yazılmaz', async () => {
    const bekleyen: ((r: Response) => void)[] = [];
    const { istekler } = ac([ESKI, { ...ESKI, _id: 'e2', dolduran: 'Deneme İkinci', veri: { '0_0': 'RET', '0_1': 'ORN-1' } }], () => new Promise<Response>((t) => { bekleyen.push(t); }));
    await goruntule();
    await waitFor(() => expect(bekleyen).toHaveLength(1));
    fireEvent.click(within(screen.getByText('Deneme İkinci').closest('tr') as HTMLElement).getByRole('button', { name: /Görüntüle/ }));
    const stok = within(screen.getByRole('region', { name: 'Stokta şimdi' }));
    expect(stok.getByText("Kayıtta lot no yazmıyor; parça no ile Stok'ta arayın")).toBeTruthy();
    bekleyen[0]!(cevap(LOT));
    await new Promise((t) => { setTimeout(t, 20); });
    expect(stok.queryByRole('listitem')).toBeNull();
    expect(istekler).toHaveLength(1);
  });

  it('onayı geri alma penceresi içeriğin değişmeyeceğini söyler; öteki formda düzenlenebileceğini', async () => {
    kmAc('formlar', MUHENDIS, { frm: [{ ...ESKI, durum: 'Onaylandı' }] });
    fireEvent.click((await satir()).getByRole('button', { name: /Onayı geri al/ }));
    expect(await screen.findByText(/^Form taslağa döner; içeriği değişmez, olduğu gibi yeniden onaya gönderilir\. Onayı geri alan/)).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    kmAc('formlar', MUHENDIS, { frm: [kayit('Onaylandı')] });
    fireEvent.click((await satir()).getByRole('button', { name: /Onayı geri al/ }));
    expect(await screen.findByText(/^Form taslağa döner ve yeniden düzenlenebilir\./)).toBeTruthy();
  });

  it('listede Düzenle yoktur, öteki kapanan formda vardır; yanıtsız maddesi olsa da olduğu gibi onaya gider', async () => {
    const { yazmalar } = kmAc('formlar', MUHENDIS, { frm: [{ ...ESKI, liste: { '1_0': '' } }] });
    expect((await satir()).queryByRole('button', { name: /Düzenle/ })).toBeNull();
    fireEvent.click((await satir()).getByRole('button', { name: /Onaya gönder/ }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'frm')).toHaveLength(1));
    cleanup(); vi.unstubAllGlobals();
    kmAc('formlar', MUHENDIS, { frm: [kayit('Taslak', { kod: 'KF-10' })] });
    expect((await satir()).getByRole('button', { name: /Düzenle/ })).toBeTruthy();
  });
});

describe('Ürün durum etiketi Etiket Merkezi\'nden (1288, 1548)', () => {
  const ETIKET = {
    _id: 'e1', kod: 'KF-19', ad: 'Ürün durum etiketi', rev: '00', tarih: '2026-10-01', dolduran: 'Deneme Dolduran', durum: 'Taslak', etiket: true,
    dsl: '# Etiket\nDurum * | seçim: KABUL, RET\nParça no *\nLot / seri no', veri: { '0_0': 'RET', '0_1': 'ORN-1', '0_2': 'LT-000040' },
  };
  const ETIKETCI = { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'sayfa.etiket-merkezi' as const] } };
  const lotCoz = (f: ReturnType<typeof kmAc>['fetch'], bakiyeler: number[]) => {
    const onceki = f.getMockImplementation()!;
    f.mockImplementation(async (adres: string, istek?: RequestInit) => (adres.includes('/stok/kod-coz')
      ? new Response(JSON.stringify(bakiyeler.length ? { tur: 'lot', bakiyeler: bakiyeler.map((id) => ({ id })) } : { tur: 'bilinmiyor', kod: 'LOT:LT-000040' }), { status: 200 })
      : onceki(adres, istek)));
  };

  it('etiket formunun kaydı lotun stok satırlarını Etiket Merkezi\'nde kalite durum etiketi olarak açar', async () => {
    const { fetch } = kmAc('formlar', ETIKETCI, { frm: [ETIKET] });
    lotCoz(fetch, [31, 32]);
    fireEvent.click((await satir()).getByRole('button', { name: /Etiket Merkezi'nde bas/ }));
    await waitFor(() => expect(kmAdresi()).toBe('/etiket-merkezi'));
    expect(fetch.mock.calls.some(([a]) => String(a).includes(`/stok/kod-coz?kod=${encodeURIComponent('LOT:LT-000040')}`))).toBe(true);
  });

  it('stokta olmayan lot için bilgi verir, sayfa değişmez; Etiket Merkezi\'ni açamayan ve lotsuz kayıtta düğme yok', async () => {
    const { fetch } = kmAc('formlar', ETIKETCI, { frm: [ETIKET] });
    lotCoz(fetch, []);
    fireEvent.click((await satir()).getByRole('button', { name: /Etiket Merkezi'nde bas/ }));
    expect(await screen.findByText(/LT-000040 stokta yok/)).toBeTruthy();
    expect(kmAdresi()).toBe('/kalite-merkezi/formlar');
    cleanup(); vi.unstubAllGlobals();
    kmAc('formlar', MUHENDIS, { frm: [ETIKET] });
    expect((await satir()).queryByRole('button', { name: /Etiket Merkezi'nde bas/ })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    kmAc('formlar', ETIKETCI, { frm: [{ ...ETIKET, veri: { '0_0': 'RET' } }] });
    expect((await satir()).queryByRole('button', { name: /Etiket Merkezi'nde bas/ })).toBeNull();
  });

  it('2196: "Terminalde doldurulur" işareti şablonla kaydedilir; işaretsiz eski şablon terminale düşmez', async () => {
    const { yazmalar } = kmAc('formlar', MUHENDIS, { tpl: [DEGISMIS] });
    fireEvent.click((await kart('KF-08')).getByRole('button', { name: /Düzenle/ }));
    const kutu = await screen.findByLabelText('Terminalde doldurulur');
    expect((kutu as HTMLInputElement).checked).toBe(false);
    expect(kirliAdlar()).toEqual([]);
    fireEvent.click(kutu);
    expect(kirliAdlar()).toEqual(['Form tasarımı']);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'tpl')).toHaveLength(1));
    expect(govde(kayitYazmalari(yazmalar, 'tpl')[0]!)).toContain('"terminal":true');
    const eski = formListesi([DEGISMIS], undefined);
    expect(eski.find((f) => f.kod === 'KF-08')?.terminal).toBe(false);
    expect(terminalFormlari(eski)).toEqual([]);
    expect(terminalFormlari(formListesi([{ ...DEGISMIS, terminal: true }], undefined)).map((f) => f.kod)).toEqual(['KF-08']);
  });

  it('3118: GKK şablonunun boş formu ve tasarımcı önizlemesi ekrandaki gibi Uygun / Uygun değil / Bakılmadı başlıklarıyla basılır', async () => {
    kmAc('formlar', MUHENDIS);
    fireEvent.click((await kart('GKK-01')).getByRole('button', { name: /Boş form/ }));
    const basliklar = async () => (await screen.findAllByRole('columnheader')).map((h) => h.textContent);
    expect(await basliklar()).toEqual(expect.arrayContaining(['Uygun', 'Uygun değil', 'Bakılmadı']));
    expect(await basliklar()).not.toContain('UD');
    cleanup();
    kmAc('formlar', MUHENDIS);
    fireEvent.click((await kart('KF-08')).getByRole('button', { name: /Boş form/ }));
    expect(await basliklar()).toEqual(expect.arrayContaining(['Evet', 'Hayır', 'UD']));
    cleanup();
    kmAc('formlar', MUHENDIS);
    fireEvent.click((await kart('GKK-02')).getByRole('button', { name: /Düzenle/ }));
    expect(await screen.findByRole('group', { name: 'Hangi kart türlerinde açılır' })).toBeTruthy();
    expect(await basliklar()).toEqual(expect.arrayContaining(['Uygun', 'Uygun değil', 'Bakılmadı']));
    expect(await basliklar()).not.toContain('Evet');
  });
});
