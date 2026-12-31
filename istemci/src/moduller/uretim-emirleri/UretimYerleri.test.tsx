import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimDurumuCevabi, AdimliEmirAyrintisi, EmirAyrintiCevabi, IsEmri, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EmirAyrintisi } from './EmirAyrintisi.tsx';
import { UretimYerleri, degisimEngeli, kismiFasonBilgisi, otomatikKontrolEtiketi } from './UretimYerleri.tsx';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from './test-ortak.tsx';

// Emirde adımın iç ya da dış üretimi (UE-URY). Veriler uydurmadır.
const EMIR = {
  id: 3, emirNo: 'EM-3', parcaNo: 'DNM-001', parcaAd: 'Deneme mil', adet: 10, istasyon: null, durum: 'planli', acan: { id: 7, ad: 'Deneme Planlamaci' },
  acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null, malzemeNo: 501,
} satisfies IzlemeEmri;
const adim = (opNo: number, ek: Partial<IsEmri> = {}): IsEmri => ({
  id: opNo, opNo, sira: opNo / 10, tip: { id: 1, ad: 'Tornalama', kod: 'TOR' }, ad: `Adım ${opNo}`, tur: 'rota', ekAciklama: null,
  kaynak: { tur: 'makine', id: 4, kod: 'M-1', ad: 'Tezgah' }, istasyon: { id: 2, kod: 'IS-1', ad: 'İstasyon 1' }, ayarSuresiDk: '10', birimSureDk: '2',
  terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, durum: 'bekliyor', baslama: null, bitis: null, saglamAdet: null,
  bilesenler: [], adaylar: [], fason: null, uretimYeriDegisimi: null, ...ek,
});
const ayrinti = (isEmirleri: IsEmri[]): AdimliEmirAyrintisi => ({
  id: 3, emirNo: 'EM-3', urun: { id: 501, kod: 'DNM-001', ad: 'Deneme mil' }, adet: 10, oncelik: 3, baslangic: null, teslim: null, durum: 'planli', arsiv: false,
  kaynakRotaRevizyonId: 1, adimSayisi: isEmirleri.length, tamamAdim: 0, siradaki: null, aciklama: null, acilma: '2026-10-06T08:00:00+00:00', surum: 4,
  isEmirleri, eski: null,
});
const FASONDA = adim(20, {
  kaynak: { tur: 'fason', id: 41, kod: 'F-01', ad: 'Deneme kaplama' }, istasyon: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 5,
  fason: { gonderilen: 0, donenSaglam: 0, donenHurda: 0, hareketler: [] },
});
const ekran = [{ yol: '/uretim-emirleri/:id', ekran: EmirAyrintisi }];
// Emrin evi (Reçete ve Rota) bileşeni `duzenlenir` ile çizer (1391 a).
const ev = [{ yol: '/ev/:id', ekran: () => <UretimYerleri emir={{ id: 3, malzemeNo: 501 }} duzenlenir /> }];
// Adım tablosu statüyü adım durumundan okur (3581); iş emirlerinden aynı sırayla bir adım durumu cevabı kurulur.
const durumDan = (isEmirleri: IsEmri[]): AdimDurumuCevabi => ({
  emirId: 3, emirNo: 'EM-3', urun: { kod: 'DNM-001', ad: 'Deneme mil' }, adet: 10, teslim: null, durum: 'planli', rotaYuzde: null,
  hazirlik: { maddeler: [], muafiyetler: [], isEmirleri: [] }, yetki: { sablon: false },
  adimlar: isEmirleri.map((a) => ({
    isEmriId: a.id, opNo: a.opNo, ad: a.ad, durum: a.durum, calisma: null, bagimlilik: 'bekleyen', fason: a.fason !== null, hedef: 10, yapilan: a.saglamAdet ?? 0,
    yuzde: 0, sistemStatusu: a.durum === 'tamam' ? 'bitti' : a.durum === 'calisiyor' ? 'uretimde' : 'baslayabilir', nedenler: [], maddeler: [], tedarik: [], elle: null,
    onaylar: [], elleEksikler: [], gecmis: [], liste: [], sablon: null, sablonFarklari: [],
  })),
});
const yollar = (isEmirleri: IsEmri[], ek: Record<string, (g: unknown) => Response> = {}) => ({
  'GET /adimli-emirler/3/adim-durumu': () => json(200, durumDan(isEmirleri)),
  'GET /uretim-emirleri/3': () => json(200, { emir: EMIR, kayitlar: [] } satisfies EmirAyrintiCevabi),
  'GET /adimli-emirler/3': () => json(200, { emir: ayrinti(isEmirleri) }),
  'GET /adimli-emirler/fason-firmalari': () => json(200, { firmalar: [{ id: 41, kod: 'F-01', ad: 'Deneme kaplama', fason: true }] }),
  ...ek,
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Emirde iç ve dış üretim', () => {
  it('4694: hatalı parçanın kalite kararı adımı karar verilene kadar "Kalitede, karar bekliyor" der; elle eklenen başka ek adım demez', () => {
    const karar = (durum: IsEmri['durum']) => otomatikKontrolEtiketi(adim(30, { tur: 'ek', ad: 'Kalite kararı', ekAciklama: 'OP 20: Takım kırılması', durum }));
    expect([karar('bekliyor'), karar('tamam'), karar('iptal')]).toEqual(['Kalitede, karar bekliyor', null, null]);
    expect(otomatikKontrolEtiketi(adim(30, { tur: 'ek', ad: 'Çapak alma', ekAciklama: 'elle' }))).toBeNull();
    expect(otomatikKontrolEtiketi(adim(30, { ad: 'Kalite kararı' }))).toBeNull();
  });

  it('her adımın nerede yapıldığı görünür; emri yazan başlamamış adımı fasona alır, firma ve termin gider', async () => {
    const istekler = sunucuKur(YAZAR, yollar([adim(10, { durum: 'calisiyor', baslama: '2026-10-06T09:00:00+00:00' }), adim(20)], {
      'POST /adimli-emirler/3/uretim-yeri': () => json(200, { emir: ayrinti([adim(10), FASONDA]) }),
    }));
    ac(ev, '/ev/3');
    const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
    expect(within(tablo).getAllByText('İç üretim')).toHaveLength(2);
    expect(within(tablo).getByText('Başladı; değişmez.')).toBeTruthy();
    fireEvent.click(within(tablo).getByRole('button', { name: 'Fasona al' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText('Nerede yapılır'), { target: { value: 'fason' } });
    const kaydet = within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Fason firma' }));
    fireEvent.click(await screen.findByRole('option', { name: /Deneme kaplama/ }));
    // Termin isteğe bağlı (kullanıcı kararı): boşken kaydedilebilir; girilirse 1-365 olmalı.
    expect(kaydet.disabled).toBe(false);
    fireEvent.change(within(pencere).getByLabelText(/Termin/), { target: { value: '0' } });
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/Termin/), { target: { value: '5' } });
    fireEvent.click(kaydet);
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({ yol: '/adimli-emirler/3/uretim-yeri', govde: { opNo: 20, yer: 'fason', firmaId: 41, terminGun: 5, surum: 4 } });
  });

  it('4668: aramada işaretsiz tedarikçi gelir; onay kutusu işaretlenmeden Kaydet kapalı, onaylı istek fasonIsaretle taşır', async () => {
    let cagri = 0;
    const istekler = sunucuKur(YAZAR, yollar([adim(10), adim(20)], {
      'GET /adimli-emirler/fason-firmalari': () => {
        cagri += 1;
        return json(200, { firmalar: [{ id: 41, kod: 'F-01', ad: 'Deneme kaplama', fason: true }, ...(cagri > 1 ? [{ id: 61, kod: null, ad: 'Deneme tedarik', fason: false }] : [])] });
      },
      'POST /adimli-emirler/3/uretim-yeri': () => json(200, { emir: ayrinti([adim(10), FASONDA]) }),
    }));
    ac(ev, '/ev/3');
    const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
    fireEvent.click(within(tablo).getAllByRole('button', { name: 'Fasona al' })[1]!);
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText('Nerede yapılır'), { target: { value: 'fason' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Fason firma' }));
    await screen.findByRole('option', { name: /Deneme kaplama/ });
    fireEvent.change(screen.getByRole('combobox', { name: 'Fason firma ara' }), { target: { value: 'Deneme ted' } });
    fireEvent.click(await screen.findByRole('option', { name: /Deneme tedarik/ }));
    const kaydet = within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.click(within(pencere).getByLabelText('Fason olarak işaretle ve kullan'));
    expect(kaydet.disabled).toBe(false);
    fireEvent.click(kaydet);
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({ govde: { opNo: 20, yer: 'fason', firmaId: 61, fasonIsaretle: true } });
  });

  it('4669: bir kısmı fasona: adet ve firma tek kismi-fason isteğiyle gider; son adımda ve yetkisizde seçenek yok', async () => {
    const FASONCU = { ...YAZAR, islemler: [...YAZAR.islemler, 'uretim-emirleri.fason'] } as typeof YAZAR;
    const istekler = sunucuKur(FASONCU, yollar([adim(10), adim(20)], {
      'POST /adimli-emirler/3/is-emirleri/10/kismi-fason': () => json(200, { emir: ayrinti([adim(10), adim(20)]), altEmirId: 9 }),
    }));
    ac(ev, '/ev/3');
    const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
    fireEvent.click(within(tablo).getAllByRole('button', { name: 'Fasona al' })[0]!);
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText('Nerede yapılır'), { target: { value: 'fason' } });
    fireEvent.change(within(pencere).getByLabelText('Ne kadarı'), { target: { value: 'kismi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Fason firma' }));
    fireEvent.click(await screen.findByRole('option', { name: /Deneme kaplama/ }));
    const kaydet = within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled, 'adet girilmeden').toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Fasona gidecek adet'), { target: { value: '10' } });
    expect(kaydet.disabled, 'emrin tamamı bir kısım değildir').toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Fasona gidecek adet'), { target: { value: '4' } });
    expect(within(pencere).getByText(/OP 20 adımında ana emre katılır/)).toBeTruthy();
    fireEvent.click(kaydet);
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    const post = istekler.filter((i) => i.yontem === 'POST');
    expect(post).toHaveLength(1);
    expect(post[0]).toMatchObject({ yol: '/adimli-emirler/3/is-emirleri/10/kismi-fason', govde: { adet: 4, firmaId: 41, terminGun: null, surum: 4 } });
    expect(post[0]!.kimlik, 'korumalı uç istek kimliğiyle').toMatch(/^[0-9a-f-]{36}$/);
    cleanup();
    // Son adım (OP20) ve yetkisiz (fason yok) kişide "Ne kadarı" yok.
    for (const [kisi, sira] of [[FASONCU, 1], [YAZAR, 0]] as const) {
      sunucuKur(kisi, yollar([adim(10), adim(20)]));
      ac(ev, '/ev/3');
      const t = await screen.findByRole('table', { name: 'Operasyon adımları' });
      fireEvent.click(within(t).getAllByRole('button', { name: 'Fasona al' })[sira]!);
      const p = await screen.findByRole('dialog');
      fireEvent.change(within(p).getByLabelText('Nerede yapılır'), { target: { value: 'fason' } });
      expect(within(p).queryByLabelText('Ne kadarı'), `${kisi.ad} ${String(sira)}`).toBeNull();
      // Yetkili kişide son adımda neden ve yol yazılır (4669-2 a).
      expect(within(p).queryByText(/Son adımın bir kısmı fasona ayrılamaz/) !== null, `${kisi.ad} not`).toBe(sira === 1);
      cleanup();
    }
  });

  it('4669: kısmi seçenek plan canlıya alma ya da bölme ve fason birlikte ister; işaretsiz firma ve termin kısmi isteğe gider', async () => {
    const kisi = (ek: string[]) => ({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.duzenle', ...ek] }) as typeof OKUYUCU;
    for (const [ek, gorur] of [[['plan.canliya-al'], true], [['uretim-emirleri.fason'], false], [['uretim-emirleri.bol-birlestir'], false],
      [['uretim-emirleri.bol-birlestir', 'uretim-emirleri.fason'], true]] as const) {
      sunucuKur(kisi([...ek]), yollar([adim(10), adim(20)]));
      ac(ev, '/ev/3');
      const t = await screen.findByRole('table', { name: 'Operasyon adımları' });
      fireEvent.click(within(t).getAllByRole('button', { name: 'Fasona al' })[0]!);
      const p = await screen.findByRole('dialog');
      fireEvent.change(within(p).getByLabelText('Nerede yapılır'), { target: { value: 'fason' } });
      expect(within(p).queryByLabelText('Ne kadarı') !== null, ek.join('+')).toBe(gorur);
      cleanup();
    }
    let cagri = 0;
    const istekler = sunucuKur(kisi(['plan.canliya-al']), yollar([adim(10), adim(20)], {
      'GET /adimli-emirler/fason-firmalari': () => {
        cagri += 1;
        return json(200, { firmalar: [{ id: 41, kod: 'F-01', ad: 'Deneme kaplama', fason: true }, ...(cagri > 1 ? [{ id: 61, kod: null, ad: 'Deneme tedarik', fason: false }] : [])] });
      },
      'POST /adimli-emirler/3/is-emirleri/10/kismi-fason': () => json(200, { emir: ayrinti([adim(10), adim(20)]), altEmirId: 9 }),
    }));
    ac(ev, '/ev/3');
    const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
    fireEvent.click(within(tablo).getAllByRole('button', { name: 'Fasona al' })[0]!);
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText('Nerede yapılır'), { target: { value: 'fason' } });
    fireEvent.change(within(pencere).getByLabelText('Ne kadarı'), { target: { value: 'kismi' } });
    fireEvent.change(within(pencere).getByLabelText('Fasona gidecek adet'), { target: { value: '3' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Fason firma' }));
    await screen.findByRole('option', { name: /Deneme kaplama/ });
    fireEvent.change(screen.getByRole('combobox', { name: 'Fason firma ara' }), { target: { value: 'Deneme ted' } });
    fireEvent.click(await screen.findByRole('option', { name: /Deneme tedarik/ }));
    fireEvent.click(within(pencere).getByLabelText('Fason olarak işaretle ve kullan'));
    fireEvent.change(within(pencere).getByLabelText('Termin (gün)'), { target: { value: '7' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({
      yol: '/adimli-emirler/3/is-emirleri/10/kismi-fason', govde: { adet: 3, firmaId: 61, fasonIsaretle: true, terminGun: 7, surum: 4 },
    });
  });

  it('4669: katılım adımı sunucudan (dallı rotada sıradaki adım değil); alan yoksa sıradaki adım; null son adım', () => {
    const e = { adet: 10, isEmirleri: [adim(10), adim(20), adim(30)] };
    expect(kismiFasonBilgisi(e, adim(10, { kismiKatilimOpNo: 30 }))).toEqual({ adet: 10, katilimOpNo: 30 });
    expect(kismiFasonBilgisi(e, adim(10))).toEqual({ adet: 10, katilimOpNo: 20 });
    expect(kismiFasonBilgisi(e, adim(20, { kismiKatilimOpNo: null }))).toBeNull();
  });

  it('3207 a: adımın yerini değiştirme düzenleme eylemine bakar; yalnız adım ya da bölme eylemi olan "Fasona al" görmez', async () => {
    for (const [islem, gorur] of [['uretim-emirleri.duzenle', true], ['uretim-emirleri.adim-yaz', false], ['uretim-emirleri.bol-birlestir', false]] as const) {
      sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, islem] } as typeof OKUYUCU, yollar([adim(10), adim(20)]));
      ac(ev, '/ev/3');
      const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
      expect(within(tablo).queryAllByRole('button', { name: 'Fasona al' }).length > 0, islem).toBe(gorur);
      cleanup();
    }
  });

  it('1208: fasonun arkasına giren otomatik GKK adımı etiketiyle görünür; elle eklenen ek adım etiket almaz', async () => {
    const gkk = adim(25, { ad: 'GKK (otomatik)', tur: 'ek', ekAciklama: 'Otomatik GKK', tip: { id: 9, ad: 'Giriş kalite kontrol', kod: 'GKK' } });
    sunucuKur(OKUYUCU, yollar([adim(10), FASONDA, gkk, adim(30, { tur: 'ek', ekAciklama: 'Elle ek' })]));
    ac(ekran, '/uretim-emirleri/3');
    const tablo = await screen.findByRole('table', { name: 'İş emirleri' });
    expect(within(tablo).getAllByText('Otomatik GKK')).toHaveLength(1);
    expect(within(within(tablo).getByText('Otomatik GKK').closest('tr')!).getByText('GKK (otomatik)')).toBeTruthy();
  });

  it('3809: otomatik muayene adımı etiketlenir ve Kalite Merkezi\'nden kapandığı yazılır; tip eksikliği uyarısı adımların üstünde görünür', async () => {
    const muayene = adim(25, { ad: 'Kaynağında muayene (otomatik)', tur: 'ek', ekAciklama: 'Otomatik kaynağında muayene', istasyon: null });
    const uyari = 'GKK operasyon tipi (kod GKK, kalite grubu) tanımlı ya da aktif değil; OP 40 adımının arkasına GKK adımı konamaz.';
    sunucuKur(OKUYUCU, yollar([adim(10), FASONDA, muayene], {
      'GET /adimli-emirler/3': () => json(200, { emir: { ...ayrinti([adim(10), FASONDA, muayene]), kontrolUyarilari: [uyari] } }),
    }));
    ac(ev, '/ev/3');
    const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
    const satir = within(tablo).getByText('Otomatik muayene').closest('tr')!;
    expect(within(satir).getByText("Kalite Merkezi'nden kapanır")).toBeTruthy();
    expect(screen.getByText(uyari)).toBeTruthy();
  });

  it('4298: rotadan gelen dış kontrol adımı tipiyle etiketlenir, yeri "Dış kontrol" ve bekleme günüyle görünür, emirde yeri değişmez', async () => {
    const dis = (opNo: number, kod: string, terminGun: number | null) => adim(opNo, {
      ad: `Kontrol ${opNo}`, kontrolDisi: true, tip: { id: kod === 'GKK' ? 9 : 10, ad: 'Kalite', kod }, kaynak: null, istasyon: null, ayarSuresiDk: null, birimSureDk: null, terminGun,
    });
    sunucuKur(YAZAR, yollar([adim(10), FASONDA, dis(30, 'GKK', 2), dis(40, 'KYM', null)]));
    ac(ev, '/ev/3');
    const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
    const gkk = within(tablo).getByText('Dış kontrol · GKK').closest('tr')!;
    expect(within(gkk).getByText("Kalite Merkezi'nden kapanır")).toBeTruthy();
    expect(within(gkk).getByText('Dış kontrol')).toBeTruthy();
    expect(within(gkk).getByText(/bekleme 2 gün/)).toBeTruthy();
    expect(within(gkk).getByText('Dış kontrol; yeri rotadan gelir.')).toBeTruthy();
    expect(within(gkk).queryByRole('button')).toBeNull();
    const kym = within(tablo).getByText('Dış kontrol · muayene').closest('tr')!;
    expect(within(kym).queryByText(/bekleme/)).toBeNull();
    expect(within(tablo).getAllByText('İç üretim')).toHaveLength(1);
  });

  it('4360: dış muayene türündeki fason adımı "Dış muayene: firma" yazar; türsüz fason "Dış üretim"', async () => {
    sunucuKur(YAZAR, yollar([adim(10), { ...FASONDA, fasonTuru: 'muayene' }, { ...FASONDA, id: 30, opNo: 30, sira: 3, fasonTuru: null }]));
    ac(ev, '/ev/3');
    const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
    expect(within(tablo).getByText('Dış muayene: F-01 Deneme kaplama')).toBeTruthy();
    expect(within(tablo).getByText('Dış üretim: F-01 Deneme kaplama')).toBeTruthy();
  });

  it('fasondaki adım firmasıyla görünür ve içeri alınır; son değişikliği yapan kişi görünür', async () => {
    const istekler = sunucuKur(YAZAR, yollar([adim(10), { ...FASONDA, uretimYeriDegisimi: { yer: 'fason', kisi: { id: 7, ad: 'Deneme Planlamaci' }, zaman: '2026-10-07T08:00:00+00:00' } }], {
      'POST /adimli-emirler/3/uretim-yeri': () => json(200, { emir: ayrinti([adim(10), adim(20)]) }),
    }));
    ac(ev, '/ev/3');
    const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
    expect(within(tablo).getByText('Dış üretim: F-01 Deneme kaplama')).toBeTruthy();
    expect(within(tablo).getByText(/Deneme Planlamaci ·/)).toBeTruthy();
    fireEvent.click(within(tablo).getByRole('button', { name: 'Değiştir' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText('Nerede yapılır'), { target: { value: 'ic' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ opNo: 20, yer: 'ic', firmaId: null, terminGun: null, surum: 4 }); });
  });

  it("3039: Reçete ve Rota'yı okuyamayan kişi adım ekleyemez ve kaldıramaz; iş emri işlemleri kendi yetkisiyle durur, okuyucuda menü yok", async () => {
    sunucuKur(YAZAR, yollar([adim(10), FASONDA]));
    ac(ekran, '/uretim-emirleri/3');
    fireEvent.click(await screen.findByRole('button', { name: 'OP 10 Adım 10 işlemleri' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['İş emrini düzenle', 'Fasona al']);
    expect(screen.queryByRole('button', { name: 'Adım ekle' })).toBeNull();
    cleanup();
    const istekler = sunucuKur(OKUYUCU, yollar([adim(10), FASONDA]));
    ac(ekran, '/uretim-emirleri/3');
    await screen.findByText(/Deneme kaplama/);
    expect(screen.queryByRole('button', { name: /işlemleri$/ })).toBeNull();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('yazma yetkisi olmayan emrin evinde de adımları görür ama değiştiremez', async () => {
    sunucuKur(OKUYUCU, yollar([adim(10), adim(20)]));
    ac(ev, '/ev/3');
    const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
    expect(within(tablo).queryByRole('button', { name: 'Fasona al' })).toBeNull();
    expect(screen.queryByText("Üretim yeri Reçete ve Rota'daki emirde değiştirilir.")).toBeNull();
  });

  it('başlamış, bitmiş ya da fasona gönderilmiş adım değişmez; bekleyen değişir', () => {
    expect(degisimEngeli(adim(10))).toBeNull();
    expect(degisimEngeli(FASONDA)).toBeNull();
    expect(degisimEngeli(adim(10, { durum: 'calisiyor' }))).toBe('Başladı; değişmez.');
    expect(degisimEngeli(adim(10, { durum: 'tamam' }))).toBe('Bitti; değişmez.');
    expect(degisimEngeli({ ...FASONDA, fason: { gonderilen: 3, donenSaglam: 0, donenHurda: 0, hareketler: [] } })).toBe('Fasona gönderildi; değişmez.');
  });
});

describe('İzleme ayrıntısında adım durumu (1787c)', () => {
  it('izlemede her adımın durumu, sağlamı ve karar bekleyeni görünür; alt parça adımı dal etiketi taşır', async () => {
    sunucuKur(OKUYUCU, yollar([
      adim(1010, { sira: 1, durum: 'tamam', saglamAdet: 8, dal: { ad: 'K1', malzeme: { id: 77, kod: 'DNM-ALT', ad: 'Deneme burç' }, kaynakOpNo: 10 } }),
      adim(30, { durum: 'calisiyor', saglamAdet: null, kararBekliyor: 3, dal: null }),
      adim(40, { kararBekliyor: 0, dal: null }),
    ]));
    ac(ekran, '/uretim-emirleri/3');
    const tablo = await screen.findByRole('table', { name: 'İş emirleri' });
    const satirlar = (await within(tablo).findAllByRole('row')).slice(1);
    // 5765: alt parça kendi başlığının altında, rotasındaki OP'siyle; ardından mamulün başlığı ve kendi işlemleri.
    expect(within(satirlar[0]!).getByText('K1')).toBeTruthy();
    expect(within(satirlar[0]!).getByText('DNM-ALT')).toBeTruthy();
    expect(within(satirlar[1]!).getByText('iş 1010')).toBeTruthy();
    expect(within(satirlar[1]!).getByText('Bitti')).toBeTruthy();
    expect(within(satirlar[2]!).getByText('Mamul')).toBeTruthy();
    expect(within(satirlar[3]!).getByText('Üretimde')).toBeTruthy();
    expect(within(satirlar[3]!).getByText('Karar bekleyen 3')).toBeTruthy();
    expect(within(satirlar[4]!).getByText('Başlayabilir')).toBeTruthy();
    expect(within(satirlar[4]!).queryByText(/karar bekleyen/)).toBeNull();
  });

  it('K21 a: alt parçası bitmemiş montaj adımı uyarı taşır; eksik yoksa uyarı yok', async () => {
    const alt = { ad: 'K1', malzeme: { id: 77, kod: 'DNM-ALT', ad: 'Deneme burç' } };
    sunucuKur(OKUYUCU, yollar([
      adim(1020, { sira: 1, dal: { ...alt, kaynakOpNo: 20 }, eksikAltParcalar: [] }),
      adim(40, { durum: 'calisiyor', eksikAltParcalar: [alt] }),
    ]));
    ac(ekran, '/uretim-emirleri/3');
    const tablo = await screen.findByRole('table', { name: 'İş emirleri' });
    const satirlar = (await within(tablo).findAllByRole('row')).slice(1);
    expect(satirlar[3]!.textContent).toContain('Alt parça bekleniyor: K1 DNM-ALT');
    expect(within(satirlar[1]!).queryByText(/Alt parça bekleniyor/)).toBeNull();
  });

  it('emrin evinde (Reçete ve Rota) tablo değişmez: durum ve sağlam sütunu, dal etiketi yok', async () => {
    sunucuKur(YAZAR, yollar([adim(1010, { dal: { ad: 'K1', malzeme: { id: 77, kod: 'DNM-ALT', ad: 'Deneme burç' }, kaynakOpNo: 10 }, kararBekliyor: 2 })]));
    ac(ev, '/ev/3');
    const tablo = await screen.findByRole('table', { name: 'Operasyon adımları' });
    expect(within(tablo).queryByText('Durum')).toBeNull();
    expect(within(tablo).queryByText('Sağlam')).toBeNull();
    expect(within(tablo).queryByText('K1')).toBeNull();
  });

  it('4477: GKK\'ya dönen fasonda karar bekleyen ve karar özeti görünür; karantinasız fasonda özet istenmez', async () => {
    const gkkli = { ...FASONDA, durum: 'calisiyor' as const, karantinaGkk: true, fason: { gonderilen: 10, donenSaglam: 10, donenHurda: 0, hareketler: [] } };
    const istekler = sunucuKur(OKUYUCU, yollar([adim(10), gkkli, adim(30, { kaynak: { tur: 'fason', id: 41, kod: 'F-01', ad: 'Deneme kaplama' }, karantinaGkk: false, fason: { gonderilen: 4, donenSaglam: 0, donenHurda: 0, hareketler: [] } })], {
      'GET /kalite-merkezi/giris/fason/20/ozet': () => json(200, { bekleyenAdet: 2, serbest: 6, sartli: 1, red: 1, son: { kisiAd: 'Deneme Kalite', zaman: '2026-10-07T10:00:00+00:00' } }),
    }));
    ac(ekran, '/uretim-emirleri/3');
    const tablo = await screen.findByRole('table', { name: 'İş emirleri' });
    expect(await within(tablo).findByText("Dönüş GKK'da: 2 adet")).toBeTruthy();
    fireEvent.click(await within(tablo).findByRole('button', { name: /OP 20 .*: durum/ }));
    const pencere = within(await screen.findByRole('dialog'));
    expect(await pencere.findByText(/GKK: kabul 7 \(şartlı 1\), red 1 · Deneme Kalite/)).toBeTruthy();
    expect(istekler.some((i) => i.yol.includes('/fason/30/ozet'))).toBe(false);
  });

  it('4825: red dönen ve uygunsuzluk kararıyla serbest kalan adet GKK kararından ayrı yazar; karar yokken de görünür', async () => {
    const gkkli = { ...FASONDA, durum: 'calisiyor' as const, karantinaGkk: true, fason: { gonderilen: 5, donenSaglam: 5, donenHurda: 0, hareketler: [] } };
    sunucuKur(OKUYUCU, yollar([adim(10), gkkli], {
      'GET /kalite-merkezi/giris/fason/20/ozet': () => json(200, { bekleyenAdet: 3, serbest: 0, sartli: 0, red: 0, redDonen: 2, ncrSerbest: 1, son: null }),
    }));
    ac(ekran, '/uretim-emirleri/3');
    const tablo = await screen.findByRole('table', { name: 'İş emirleri' });
    fireEvent.click(await within(tablo).findByRole('button', { name: /OP 20 .*: durum/ }));
    const pencere = within(await screen.findByRole('dialog'));
    expect(await pencere.findByText('Red döndü: 2 adet')).toBeTruthy();
    expect(pencere.getByText('Uygunsuzluk kararıyla serbest: 1 adet')).toBeTruthy();
    expect(pencere.queryByText(/GKK: kabul/)).toBeNull();
  });

  it('4477: özet adedi okunamadıysa sayı uydurulmaz, "bilinmiyor" yazar', async () => {
    const gkkli = { ...FASONDA, durum: 'calisiyor' as const, karantinaGkk: true, fason: { gonderilen: 10, donenSaglam: 10, donenHurda: 0, hareketler: [] } };
    sunucuKur(OKUYUCU, yollar([adim(10), gkkli], {
      'GET /kalite-merkezi/giris/fason/20/ozet': () => json(200, { bekleyenAdet: null, serbest: null, sartli: 1, red: null, son: { kisiAd: 'Deneme Kalite', zaman: '2026-10-07T10:00:00+00:00' } }),
    }));
    ac(ekran, '/uretim-emirleri/3');
    const tablo = await screen.findByRole('table', { name: 'İş emirleri' });
    fireEvent.click(await within(tablo).findByRole('button', { name: /OP 20 .*: durum/ }));
    const pencere = within(await screen.findByRole('dialog'));
    expect(await pencere.findByText(/GKK: kabul bilinmiyor \(şartlı 1\), red bilinmiyor/)).toBeTruthy();
    expect(screen.queryByText(/Dönüş GKK'da/)).toBeNull();
  });
});
