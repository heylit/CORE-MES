import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { AdimDurumuCevabi, AdimliEmirAyrintisi, Emir, EmirAyrintiCevabi, IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EmirAyrintisi, type EmirParcalari } from './EmirAyrintisi.tsx';
import { AdimTablosu } from './AdimTablosu.tsx';
import { OKUYUCU, YAZAR, ac, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 4710: emir ve iş emri emir sayfasının içinden düzenlenir; kilitli alan nedeniyle salt okunurdur. Veriler uydurmadır.
const EMIR = {
  id: 5, emirNo: 'ORN-0005', parcaNo: 'ORN-005', parcaAd: 'Örnek flanş', adet: 40, istasyon: { id: 3, ad: 'Örnek İstasyon' }, durum: 'planli', acan: { id: 7, ad: 'Deneme Planlamaci' },
  acilma: '2027-01-02T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null, malzemeNo: 501, canli: null,
} satisfies Emir;
const isEmri = (opNo: number, ek: Partial<IsEmri> = {}): IsEmri => ({
  id: 50 + opNo / 10, opNo, sira: opNo / 10, tip: { id: 1, ad: 'Tornalama', kod: 'TOR' }, ad: `Örnek iş ${String(opNo)}`, tur: 'rota', ekAciklama: null,
  kaynak: { tur: 'makine', id: 4, kod: 'ORN-T1', ad: 'Örnek tezgah 1' }, istasyon: { id: 2, kod: 'ORN-I', ad: 'Örnek İstasyon' }, ayarSuresiDk: '10', birimSureDk: '2',
  terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, durum: 'bekliyor', baslama: null, bitis: null, saglamAdet: null,
  bilesenler: [], adaylar: [], fason: null, uretimYeriDegisimi: null, ...ek,
});
type Kilitler = NonNullable<AdimliEmirAyrintisi['kilitler']>;
const ACIK = { is: null, tur: null, makine: null, adaylar: null };
const BITTI = 'İş emri bitti; bilgileri değişmez.';
const hepsi = (n: string) => ({ is: n, tur: n, makine: n, adaylar: n });
const FASON = 'Fason adım: firma "Nerede yapılır" ile değişir.';
const KILITLER: Kilitler = {
  hepsi: null, teslim: null, oncelik: null,
  isEmirleri: [{ opNo: 10, ...hepsi(BITTI) }, { opNo: 20, ...ACIK }, { opNo: 30, is: null, tur: 'Fason adımın türü değişmez.', makine: FASON, adaylar: FASON }],
};
const adimli = (ek: Partial<AdimliEmirAyrintisi> = {}): AdimliEmirAyrintisi => ({
  id: 5, emirNo: 'ORN-0005', urun: { id: 501, kod: 'ORN-005', ad: 'Örnek flanş' }, adet: 40, oncelik: 3, baslangic: '2027-01-04', teslim: '2027-01-15', durum: 'planli', arsiv: false,
  kaynakRotaRevizyonId: 1, adimSayisi: 3, tamamAdim: 1, siradaki: null, aciklama: null, acilma: '2027-01-02T08:00:00+00:00', surum: 4, eski: null, emirTuru: 'seri',
  isEmirleri: [
    isEmri(10, { durum: 'tamam', saglamAdet: 40 }), isEmri(20),
    isEmri(30, { kaynak: { tur: 'fason', id: 41, kod: 'ORN-F', ad: 'Örnek kaplama' }, istasyon: null, ayarSuresiDk: null, birimSureDk: null }),
  ],
  kilitler: KILITLER, ...ek,
});
const adimDurumu = (sistemStatusu: AdimDurumuCevabi['adimlar'][number]['sistemStatusu']): AdimDurumuCevabi => ({
  emirId: 5, emirNo: 'ORN-0005', urun: { kod: 'ORN-005', ad: 'Örnek flanş' }, adet: 40, teslim: null, durum: 'planli', rotaYuzde: 50,
  hazirlik: { maddeler: [], muafiyetler: [], isEmirleri: [] }, yetki: { sablon: false },
  adimlar: [10, 20, 30].map((opNo) => ({
    isEmriId: 50 + opNo / 10, opNo, ad: `Örnek iş ${String(opNo)}`, durum: opNo === 10 ? 'tamam' : 'bekliyor', calisma: null, bagimlilik: 'bekleyen', fason: opNo === 30, hedef: 40,
    yapilan: opNo === 10 ? 40 : 0, yuzde: opNo === 10 ? 100 : 0, sistemStatusu: opNo === 10 ? 'bitti' : sistemStatusu, nedenler: [], maddeler: [], elle: null, onaylar: [], elleEksikler: [],
    gecmis: [], tedarik: [], liste: [], sablon: null, sablonFarklari: [],
  })),
});
const yenile = vi.fn();
const parcalar: EmirParcalari = {
  sar: (icerik) => icerik,
  islemler: () => <span>öteki işlemler</span>,
  adimlar: (_id, tablo) => tablo({
    satirlar: [10, 20, 30].map((op) => ({
      opNo: op, ad: `Örnek iş ${String(op)}`, adMetni: `Örnek iş ${String(op)}`, fason: op === 30, ekEtiketi: null, yer: null, baslangic: null, yedek: null, ekle: null,
    })),
  }),
  malzeme: () => null,
  yenile,
};
const engel = (e: string | null) => () => json(200, { surum: 4, adet: 40, engel: e, ihtiyac: [], uyarilar: [], planBayat: false, serbestKalan: [] });
const Adres = () => <span data-testid="adres">{useLocation().search}</span>;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); yenile.mockReset(); });

function sayfa(kullanici: Parameters<typeof sunucuKur>[0], veri: () => AdimliEmirAyrintisi, yollar: Record<string, (g: unknown) => Response> = {}, p: EmirParcalari | null = parcalar) {
  const istekler = sunucuKur(kullanici, {
    'GET /uretim-emirleri/5': () => json(200, { emir: { ...EMIR, rota: { ad: 'Standart', harf: 'B', yururlukteHarf: 'B', yururlugeAlma: null } } as Emir, kayitlar: [] } satisfies EmirAyrintiCevabi),
    'GET /adimli-emirler/5/adim-durumu': () => json(200, adimDurumu('yayin')),
    'GET /adimli-emirler/5/adet-onizleme': engel(null),
    'GET /adimli-emirler/5': () => json(200, { emir: veri() }),
    'GET /makineler': () => json(200, { makineler: [{ id: 4, kod: 'ORN-T1', ad: 'Örnek tezgah 1', aktif: true }, { id: 5, kod: 'ORN-T2', ad: 'Örnek tezgah 2', aktif: true }] }),
    'GET /operasyon-tipleri': () => json(200, { operasyonTipleri: [{ id: 1, kod: 'TOR', ad: 'Tornalama', aktif: true, surum: 1 }] }),
    ...yollar,
  });
  ac([{ yol: '/uretim-emirleri/:id', ekran: () => <EmirAyrintisi parcalar={p ?? undefined} /> }], '/uretim-emirleri/5');
  return istekler;
}
const yazilar = (l: Istek[]) => l.filter((i) => i.yontem === 'POST');
async function emirPenceresi() {
  const d = await screen.findByRole('button', { name: 'Düzenle' });
  await waitFor(() => { expect((d as HTMLButtonElement).disabled).toBe(false); });
  fireEvent.click(d);
  return screen.findByRole('dialog');
}
const kilitli = (p: HTMLElement, ad: string, neden?: string) => within(p).getByRole('group', neden === undefined ? { name: ad } : { name: ad, description: neden });

describe('4710 emir sayfasında Emri düzenle', () => {
  it('okuyucuda Düzenle ve kalem yoktur; öteki işlemler durur', async () => {
    sayfa(OKUYUCU, () => adimli());
    await screen.findByText('öteki işlemler');
    await screen.findByRole('table', { name: 'İş emirleri' });
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^OP \d+ .* işlemleri$/ })).toBeNull();
  });

  it('öncelik ve başlangıç tek istekte gider; tarih gün adıyla okunur; üst modülün okuması yenilenir', async () => {
    const istekler = sayfa(YAZAR, () => adimli(), { 'POST /adimli-emirler/5/duzenle': () => json(200, { emir: adimli({ surum: 5, oncelik: 1 }) }) });
    const p = await emirPenceresi();
    expect(within(p).getByText('4 Oca 2027 Pazartesi')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText('Öncelik'), { target: { value: '1' } });
    fireEvent.change(within(p).getByLabelText('Başlangıç'), { target: { value: '2027-01-05' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazilar(istekler).map((i) => [i.yol, i.govde])).toEqual([['/adimli-emirler/5/duzenle', { baslangic: '2027-01-05', oncelik: 1, surum: 4 }]]);
    expect(yenile).toHaveBeenCalledTimes(1);
  });

  it('değişmeyen bilgiler nedeniyle görünür: malzeme, rota ve emir türü', async () => {
    sayfa(YAZAR, () => adimli());
    const p = await emirPenceresi();
    expect(kilitli(p, 'Malzeme', 'Rota, malzeme listesi ve lotlar bu malzemeye bağlı.').textContent).toBe('ORN-005 Örnek flanş');
    expect(kilitli(p, 'Rota').textContent).toBe('Standart · Rev B');
    expect(kilitli(p, 'Emir türü', 'Yalnız partinin ya da kolun türü değişir.').textContent).toBe('Seri');
  });

  it('başlamış emirde öncelik, siparişe bağlı emirde teslim nedeniyle kilitlidir; öteki alanlar açıktır', async () => {
    sayfa(YAZAR, () => adimli({ kilitler: { ...KILITLER, teslim: 'Bağlı.', oncelik: 'Başladı.' } }));
    const p = await emirPenceresi();
    expect(kilitli(p, 'Teslim', 'Bağlı.').textContent).toBe('15 Oca 2027');
    expect(kilitli(p, 'Öncelik', 'Başladı.').textContent).toBe('Normal');
    expect(within(p).getByLabelText('Başlangıç').tagName).toBe('INPUT');
    expect(within(p).getByLabelText('Açıklama').tagName).toBe('TEXTAREA');
  });

  it('kapalı ya da SmartES emrinde pencere salt okunurdur: neden bir kez üstte, Kaydet yok, adet sorulmaz', async () => {
    const istekler = sayfa(YAZAR, () => adimli({ kilitler: { ...KILITLER, hepsi: 'Kapalı neden.', teslim: 'Kapalı neden.', oncelik: 'Kapalı neden.' } }));
    const p = await emirPenceresi();
    expect(within(p).getAllByText('Kapalı neden.')).toHaveLength(1);
    expect(within(p).queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect(within(p).queryByRole('textbox')).toBeNull();
    for (const a of ['Başlangıç', 'Teslim', 'Öncelik', 'Adet', 'Açıklama']) expect(kilitli(p, a)).toBeTruthy();
    expect(istekler.some((i) => i.yol.includes('adet-onizleme'))).toBe(false);
  });

  it('adet: engel yoksa "Değiştir" kendi penceresinin adresini açar; yazılmış değişiklik varken önce kaydetmek istenir', async () => {
    sayfa(YAZAR, () => adimli(), {}, { ...parcalar, islemler: () => <Adres /> });
    const p = await emirPenceresi();
    const degistir = await within(p).findByRole('button', { name: 'Değiştir' });
    await waitFor(() => { expect((degistir as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.change(within(p).getByLabelText('Açıklama'), { target: { value: 'ORN' } });
    expect(within(p).queryByRole('button', { name: 'Değiştir' })).toBeNull();
    expect(kilitli(p, 'Adet', 'Önce yazdıklarınızı kaydedin.').textContent).toBe('40');
    fireEvent.change(within(p).getByLabelText('Açıklama'), { target: { value: '' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Değiştir' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(screen.getByTestId('adres').textContent).toBe('?islem=adet');
  });

  it('adet engeli sunucunun nedeniyle yazılır; adet penceresi olmayan görünümde yolu söylenir', async () => {
    sayfa(YAZAR, () => adimli(), { 'GET /adimli-emirler/5/adet-onizleme': engel('OP 20 terminalde.') });
    const engelli = await emirPenceresi();
    await waitFor(() => { expect(kilitli(engelli, 'Adet', 'OP 20 terminalde.').textContent).toBe('40'); });
    cleanup(); vi.unstubAllGlobals();
    sayfa(YAZAR, () => adimli(), {}, null);
    expect(kilitli(await emirPenceresi(), 'Adet', 'Adet, Reçete ve Rota okuma yetkisiyle emir sayfasından değişir.')).toBeTruthy();
  });

  it('red: neden pencerede kalır, yazılan silinmez; yeniden okunan emirde dokunulmamış alan yeni değerini alır ve geri yazılmaz', async () => {
    let veri = adimli();
    let red = true;
    const istekler = sayfa(YAZAR, () => veri, {
      'POST /adimli-emirler/5/duzenle': () => {
        if (!red) return json(200, { emir: veri });
        red = false;
        veri = adimli({ surum: 6, teslim: '2027-01-29' });
        return json(409, { kod: 'CAKISMA', mesaj: 'Emir değişti.' });
      },
    });
    const p = await emirPenceresi();
    fireEvent.change(within(p).getByLabelText('Açıklama'), { target: { value: 'ORN not' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    expect((await within(p).findByRole('alert')).textContent).toContain('Emir değişti.');
    await waitFor(() => { expect((within(p).getByLabelText('Teslim') as HTMLInputElement).value).toBe('2027-01-29'); });
    expect((within(p).getByLabelText('Açıklama') as HTMLTextAreaElement).value).toBe('ORN not');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazilar(istekler).at(-1)!.govde).toEqual({ aciklama: 'ORN not', surum: 6 });
  });
});

describe('4710 iş emirleri tablosunda düzenleme', () => {
  const isleri = (op: number) => screen.findByRole('button', { name: `OP ${String(op)} Örnek iş ${String(op)} işlemleri` });
  const kalem = async (op: number, oge = 'İş emrini düzenle') => { fireEvent.click(await isleri(op)); return screen.findByRole('menuitem', { name: oge }); };

  it('değişebilen işin menüsünde düzenleme, bitende bilgileri; bitende aynı pencere salt okunur açılır', async () => {
    sayfa(YAZAR, () => adimli());
    for (const op of [20, 30]) { await kalem(op); fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); }
    fireEvent.click(await kalem(10, 'İş emri bilgileri'));
    const p = await screen.findByRole('dialog', { name: 'OP 10 Örnek iş 10 · ORN-0005-10' });
    expect(within(p).getAllByText(BITTI)).toHaveLength(1);
    expect(within(p).queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect(within(p).queryByRole('textbox')).toBeNull();
    expect(within(p).queryByRole('checkbox')).toBeNull();
  });

  it('başlamamış iş yazılır ve üst modülün okuması yenilenir', async () => {
    const istekler = sayfa(YAZAR, () => adimli(), { 'POST /adimli-emirler/5/is-emri-duzenle': () => json(200, { emir: adimli({ surum: 5 }) }) });
    fireEvent.click(await kalem(20));
    const p = await screen.findByRole('dialog');
    fireEvent.change(within(p).getByLabelText('Birim süre (dk)'), { target: { value: '3,5' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazilar(istekler).map((i) => i.govde)).toEqual([{ opNo: 20, birimSureDk: '3.5', surum: 4 }]);
    expect(yenile).toHaveBeenCalledTimes(1);
  });

  it('terminale gönderilmiş işte uyarı yazılır, gönderilmemişte yazılmaz', async () => {
    const UYARI = 'Bu iş terminale gönderildi. Kaydedince terminaldeki ad ve süre de değişir.';
    sayfa(YAZAR, () => adimli(), { 'GET /adimli-emirler/5/adim-durumu': () => json(200, adimDurumu('baslayabilir')) });
    fireEvent.click(await kalem(20));
    expect(await within(await screen.findByRole('dialog')).findByText(UYARI)).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    sayfa(YAZAR, () => adimli());
    fireEvent.click(await kalem(20));
    const p = await screen.findByRole('dialog');
    await within(p).findByLabelText('ORN-T2 · Örnek tezgah 2');
    expect(within(p).queryByText(UYARI)).toBeNull();
    // 5363: madde şablonda kapalıyken statü "Başlayabilir" kalır; uyarıyı işin terminaldeki yeri belirler.
    for (const terminal of ['gonderilmedi', 'gonderildi'] as const) {
      cleanup(); vi.unstubAllGlobals();
      const d = adimDurumu('baslayabilir');
      sayfa(YAZAR, () => adimli(), { 'GET /adimli-emirler/5/adim-durumu': () => json(200, { ...d, adimlar: d.adimlar.map((a) => ({ ...a, terminal })) }) });
      fireEvent.click(await kalem(20));
      const y = await screen.findByRole('dialog');
      await within(y).findByLabelText('ORN-T2 · Örnek tezgah 2');
      if (terminal === 'gonderildi') expect(await within(y).findByText(UYARI)).toBeTruthy();
      else expect(within(y).queryByText(UYARI)).toBeNull();
    }
  });

  it('fason işte adı değişir; süre ve makine yoktur, firma nedeniyle kilitlidir', async () => {
    sayfa(YAZAR, () => adimli());
    fireEvent.click(await kalem(30));
    const p = await screen.findByRole('dialog');
    expect(within(p).getByLabelText('Ad').tagName).toBe('INPUT');
    expect(kilitli(p, 'Operasyon türü', 'Fason adımın türü değişmez.')).toBeTruthy();
    expect(kilitli(p, 'Firma', FASON).textContent).toBe('Örnek kaplama');
    expect(within(p).queryByText(/süre \(dk\)|süresi \(dk\)/)).toBeNull();
    expect(within(p).queryByText('Ana makine')).toBeNull();
  });

  it('kişiye verilmiş işte kimde olduğu yazılır', async () => {
    const veri = (ek: Partial<IsEmri>) => adimli({ isEmirleri: [isEmri(20, ek)] });
    sayfa(YAZAR, () => veri({ kaynak: { tur: 'kisi', id: 9, kod: null, ad: 'Deneme Operatör' } }));
    fireEvent.click(await kalem(20));
    expect(await within(await screen.findByRole('dialog')).findByText('İş şu an Deneme Operatör adına; makine seçerseniz o makineye geçer.')).toBeTruthy();
  });

  it('istasyonu boş işte (rework kolu, bölünen parti) bütün istasyonların makinesi seçilir ve yazılır', async () => {
    const istekler = sayfa(YAZAR, () => adimli({ isEmirleri: [isEmri(20, { kaynak: null, istasyon: null })] }), {
      'GET /makineler': () => json(200, { makineler: [
        { id: 4, kod: 'ORN-T1', ad: 'Örnek tezgah 1', istasyonId: 2, aktif: true }, { id: 6, kod: 'ORN-T3', ad: 'Örnek tezgah 3', istasyonId: 3, aktif: true },
        { id: 7, kod: 'ORN-T4', ad: 'İstasyonsuz tezgah', istasyonId: null, aktif: true }, { id: 8, kod: 'ORN-T5', ad: 'Pasif tezgah', istasyonId: 3, aktif: false },
      ] }),
      'POST /adimli-emirler/5/adim-kaynagi': () => json(200, { emir: adimli({ surum: 5 }) }),
    });
    fireEvent.click(await kalem(20));
    const p = await screen.findByRole('dialog');
    await within(p).findByRole('option', { name: 'ORN-T3 · Örnek tezgah 3' });
    const makine = within(p).getByLabelText<HTMLSelectElement>('Ana makine');
    expect([...makine.options].map((x) => x.text)).toEqual(['Seçilmedi', 'ORN-T1 · Örnek tezgah 1', 'ORN-T3 · Örnek tezgah 3']);
    expect(within(p).getByText('İşin istasyonu yok, terminale gitmez. Makine seçince istasyonu da yazılır.')).toBeTruthy();
    fireEvent.change(makine, { target: { value: '6' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazilar(istekler).map((i) => [i.yol, i.govde])).toEqual([['/adimli-emirler/5/adim-kaynagi', { opNo: 20, kaynak: { tur: 'makine', id: 6 }, surum: 4 }]]);
  });

  it('yalnız adım yazma yetkisinde makineler, yalnız düzenleme yetkisinde ad kilitlidir', async () => {
    const YETKI = 'Bu alanı değiştirme yetkiniz yok.';
    const eksik = (i: string) => ({ ...YAZAR, islemler: YAZAR.islemler.filter((x) => x !== i) });
    sayfa(eksik('uretim-emirleri.duzenle'), () => adimli());
    fireEvent.click(await kalem(20));
    const p = await screen.findByRole('dialog');
    expect(kilitli(p, 'Ana makine', YETKI).textContent).toBe('ORN-T1 · Örnek tezgah 1');
    expect(within(p).getByLabelText('Ad').tagName).toBe('INPUT');
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    sayfa(eksik('uretim-emirleri.adim-yaz'), () => adimli());
    fireEvent.click(await kalem(20));
    const q = await screen.findByRole('dialog');
    expect(kilitli(q, 'Ad', YETKI)).toBeTruthy();
    expect((await within(q).findByLabelText('Ana makine')).tagName).toBe('SELECT');
  });

  it('üst kayıtta ve Adım Durumu sayfasında kalem yoktur', async () => {
    sayfa(YAZAR, () => adimli(), {}, { ...parcalar, adimlar: (_id, tablo) => tablo({ ustKayit: true, satirlar: [{ opNo: 20, ad: 'X', adMetni: 'X', fason: false, ekEtiketi: null, yer: null, baslangic: null, yedek: null, ekle: null }] }) });
    await screen.findByText('Partilerde');
    expect(screen.queryByRole('button', { name: /^OP 20 .* işlemleri$/ })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    sunucuKur(YAZAR, { 'GET /adimli-emirler/5/adim-durumu': () => json(200, adimDurumu('yayin')), 'GET /adimli-emirler/5': () => json(200, { emir: adimli() }) });
    ac([{ yol: '/adim-durumu', ekran: () => <AdimTablosu emirId={5} /> }], '/adim-durumu');
    await screen.findByRole('table', { name: 'Adımlar ve hazırlık' });
    await screen.findAllByText('Örnek tezgah 1');
    expect(screen.queryByRole('button', { name: /^OP \d+ .*(düzenle|bilgileri)$/ })).toBeNull();
  });
});
