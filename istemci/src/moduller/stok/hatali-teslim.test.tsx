import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonHataliParcasi, KaliteIstasyonuSecimi } from '#paylasilan/sozlesme/stok.ts';
import { acEkran, json, ornekTeslim, sunucuKur, type Istek } from './test-ortak.tsx';
import { EtiketSatiri, HataliTeslimSatiri } from './IstasyonEtiketleri.tsx';
import { ReworkeGonder } from './ReworkeGonder.tsx';
import { GelenTeslim } from './sepet-satirlari.tsx';

// 5349: kaliteye teslim edilmemiş hatalı parça istasyonda görünür ve Etiketler penceresinden yollanır. Veriler ORN-.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek', 'etiket-merkezi.bas'] };
const YER = { ad: 'ORN Torna', hedef: null, teslimNo: null, zaman: null, teslim: null };
const HATALI: IstasyonHataliParcasi = {
  id: 31, lotNo: 'ORN-LOT-1-H', opNo: 10, adet: 2, neden: 'ORN çapak', karar: null, zaman: '2026-12-17T10:00:00+03:00', etiket: 'basildi', uretimEmri: { id: 30, emirNo: 'ORN-UE-30' },
  yer: { ...YER, durum: 'istasyonda' }, sonraki: null,
};
const YOLDA: IstasyonHataliParcasi = { ...HATALI, yer: { ...YER, durum: 'yolda', hedef: 'ORN Kalite', teslimNo: 'TS-000077', zaman: '2026-12-17T10:20:00+03:00', teslim: { id: 77, surum: 3 } } };
const KUTU = { gelenler: [], gonderdiklerim: [], isteklerim: [], bendenIstenenler: [], okutarakAlinanlar: [], istasyonlar: [{ id: 2, kod: 'ORN-TORNA-1', ad: 'ORN Torna' }], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] };
type Yollar = Parameters<typeof sunucuKur>[1];

interface Secenek { bekleyen?: () => IstasyonHataliParcasi[]; isin?: () => IstasyonHataliParcasi[]; emir?: number | null; kisi?: Kullanici; kod?: string; ek?: Yollar }
function kur({ bekleyen = () => [HATALI], isin = () => [], emir = 30, kisi = OPERATOR, kod = 'ORN-TORNA-1', ek = {} }: Secenek = {}): Istek[] {
  const istekler = sunucuKur(kisi, {
    'GET /stok/teslim-kutusu': () => json(200, KUTU),
    'GET /stok/hatali-parcalar/teslim-bekleyenler': () => json(200, { hataliParcalar: bekleyen() }),
    'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, { etiketler: [], hataliParcalar: isin() }),
    'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, { istasyon: KUTU.istasyonlar[0], gelen: { bekleyen: [], yolda: [] }, cikan: [], edilen: [] }),
    'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }),
    ...ek,
  });
  acEkran(<HataliTeslimSatiri istasyonKodu={kod} uretimEmriId={emir} urunKodu="ORN-PRC-1" />);
  return istekler;
}
const uyari = () => screen.findByRole('button', { name: /kaliteye teslim edilmedi$/ });
const bolum = async () => { fireEvent.click(await uyari()); return within(await within(await screen.findByRole('dialog', { name: 'Etiketler' })).findByRole('region', { name: 'Hatalı parçalar' })); };
const yazmalar = (i: Istek[]) => i.filter((x) => x.yontem === 'POST').map((x) => [x.yol, x.govde]);
const kutu = async (ad: string) => within(await screen.findByRole('dialog', { name: ad }));

describe('5349 istasyondaki uyarı satırı', () => {
  it('adet toplamını yazar; parça açık işin değilse önceki işten kaldığını söyler; iş yokken de durur', async () => {
    kur({ bekleyen: () => [HATALI, { ...HATALI, id: 32, adet: 1, uretimEmri: { id: 40, emirNo: 'ORN-UE-40' } }] });
    expect((await uyari()).textContent).toBe('3 hatalı, kaliteye teslim edilmedi');
    cleanup();
    kur({ emir: 99 });
    expect((await uyari()).textContent).toBe('Önceki işten 2 hatalı, kaliteye teslim edilmedi');
    cleanup();
    kur({ emir: null });
    expect((await uyari()).textContent).toBe('2 hatalı, kaliteye teslim edilmedi');
    expect((await bolum()).getByText('ORN-UE-30', { exact: false })).toBeTruthy();
  });

  it('bekleyen yoksa, istasyon kişinin değilse ya da teslim yetkisi yoksa satır yoktur; yetkisize uç da sorulmaz', async () => {
    const bos = kur({ bekleyen: () => [] });
    await waitFor(() => expect(bos.some((x) => x.yol.startsWith('/stok/hatali-parcalar/teslim-bekleyenler?istasyonId=2'))).toBe(true));
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    const baskasi = kur({ kod: 'ORN-FREZE-9' });
    await waitFor(() => expect(baskasi.some((x) => x.yol === '/stok/teslim-kutusu')).toBe(true));
    expect(baskasi.some((x) => x.yol.includes('teslim-bekleyenler'))).toBe(false);
    cleanup();
    const yetkisiz = kur({ kisi: { ...OPERATOR, islemler: ['etiket-merkezi.bas'] } });
    await waitFor(() => expect(yetkisiz.some((x) => x.yol === '/oturum')).toBe(true));
    expect(yetkisiz.filter((x) => x.yol !== '/oturum')).toEqual([]);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('5349 Etiketler penceresinden kaliteye teslim', () => {
  it('önce ne, kaç, nereden nereye sorulur; onaylanınca yola çıkar, satır kalkar', async () => {
    let gitti = false;
    const istekler = kur({
      bekleyen: () => (gitti ? [] : [HATALI]), isin: () => [gitti ? YOLDA : HATALI],
      ek: { 'POST /stok/hatali-parcalar/31/kaliteye-teslim': () => { gitti = true; return json(200, { teslimler: [ornekTeslim()], yer: YOLDA.yer, uyari: null }); } },
    });
    const b = await bolum();
    expect(b.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(b.getByRole('button', { name: 'ORN-LOT-1-H: kaliteye teslim et' }));
    const soru = await kutu('Kaliteye teslim ediyor musunuz?');
    expect(soru.getByRole('list', { name: 'Kontrol et' }).textContent).toMatch(/ORN-LOT-1-H.*2 adet.*ORN Torna.*Kalite/);
    expect(yazmalar(istekler)).toEqual([]);
    fireEvent.click(soru.getByRole('button', { name: 'Teslim et' }));
    await waitFor(() => expect(yazmalar(istekler)).toEqual([['/stok/hatali-parcalar/31/kaliteye-teslim', {}]]));
    expect(await b.findByText('Kaliteye yolda')).toBeTruthy();
    expect(b.getByRole('button', { name: 'ORN-LOT-1-H: geri çek' })).toBeTruthy();
    expect(b.queryByRole('button', { name: /kaliteye teslim et/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /kaliteye teslim edilmedi$/, hidden: true })).toBeNull();
  });

  it('birden çok kalite istasyonu varsa aynı kutuda sorulur; seçilen gönderilir', async () => {
    const ayrinti: KaliteIstasyonuSecimi = { neden: 'kalite-istasyonu-secilmeli', istasyonlar: [{ id: 61, ad: 'ORN Kalite 1' }, { id: 62, ad: 'ORN Kalite 2' }] };
    const istekler = kur({ ek: { 'POST /stok/hatali-parcalar/31/kaliteye-teslim': (g) => ((g as { hedefIstasyonId?: number }).hedefIstasyonId === undefined
      ? json(409, { kod: 'CAKISMA', mesaj: 'Hangi kalite istasyonuna gideceğini seçin.', ayrinti }) : json(200, { teslimler: [ornekTeslim()], yer: YOLDA.yer, uyari: null })) } });
    fireEvent.click((await bolum()).getByRole('button', { name: /kaliteye teslim et$/ }));
    const soru = await kutu('Kaliteye teslim ediyor musunuz?');
    fireEvent.click(soru.getByRole('button', { name: 'Teslim et' }));
    fireEvent.click(await soru.findByRole('button', { name: 'ORN Kalite 2' }));
    fireEvent.click(soru.getByRole('button', { name: 'Teslim et' }));
    await waitFor(() => expect(yazmalar(istekler)).toEqual([['/stok/hatali-parcalar/31/kaliteye-teslim', {}], ['/stok/hatali-parcalar/31/kaliteye-teslim', { hedefIstasyonId: 62 }]]));
  });

  it('yoldaki parça geri çekilir', async () => {
    const istekler = kur({ bekleyen: () => [{ ...HATALI, id: 50, lotNo: 'ORN-LOT-9-H' }], isin: () => [YOLDA], ek: { 'POST /stok/teslimler/77/iptal-et': () => json(200, { teslim: ornekTeslim({ durum: 'iptal' }) }) } });
    fireEvent.click(await (await bolum()).findByRole('button', { name: 'ORN-LOT-1-H: geri çek' }));
    await waitFor(() => expect(yazmalar(istekler)).toEqual([['/stok/teslimler/77/iptal-et', { surum: 3 }]]));
  });

  it('etiketi bekleyen parçada birincil düğme etikettir, teslim engellenmez; basılınca teslim birincildir', async () => {
    kur({ bekleyen: () => [{ ...HATALI, etiket: 'bekliyor' }, { ...HATALI, id: 32, lotNo: 'ORN-LOT-2-H' }] });
    const b = await bolum();
    const tur = (ad: string) => b.getByRole<HTMLButtonElement>('button', { name: ad });
    expect(tur('ORN-LOT-1-H: hatalı etiketini yazdır').className).toContain('birincil');
    expect(tur('ORN-LOT-1-H: kaliteye teslim et').className).not.toContain('birincil');
    expect(tur('ORN-LOT-1-H: kaliteye teslim et').disabled).toBe(false);
    expect(tur('ORN-LOT-2-H: kaliteye teslim et').className).toContain('birincil');
  });
});

describe('5349 rework istasyonuna gönderme', () => {
  const sonraki = { durum: 'gonderilebilir' as const, yer: 'ORN Kalite', hedef: 'ORN Freze 2', teslimNo: null };
  it('Etiketler penceresinde istasyonu belli parça sorularak gider', async () => {
    const istekler = kur({ isin: () => [{ ...HATALI, id: 44, lotNo: 'ORN-LOT-4-H', karar: 'rework', yer: null, sonraki }], ek: { 'POST /stok/hatali-parcalar/44/reworke-gonder': () => json(200, { teslimler: [ornekTeslim()], sonraki: null }) } });
    fireEvent.click(await (await bolum()).findByRole('button', { name: "ORN-LOT-4-H: ORN Freze 2'ye gönder" }));
    fireEvent.click((await kutu('Gönderiyor musunuz?')).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(yazmalar(istekler).map(([yol]) => yol)).toEqual(['/stok/hatali-parcalar/44/reworke-gonder']));
  });

  it('listedeki düğme de sorar; yazılınca haber verir, vazgeçilince vermez', async () => {
    const gonderildi = vi.fn();
    const istekler = sunucuKur(OPERATOR, { 'POST /stok/hatali-parcalar/44/reworke-gonder': () => json(200, { teslimler: [ornekTeslim()], sonraki: null }) });
    acEkran(<ReworkeGonder parca={{ id: 44, ad: 'ORN-LOT-4-H', emirNo: 'ORN-UE-30', adet: 2, sonraki }} gonderildi={gonderildi} />);
    const ac = () => fireEvent.click(screen.getByRole('button', { name: "ORN-LOT-4-H: ORN Freze 2'ye gönder" }));
    ac();
    fireEvent.click((await kutu('Gönderiyor musunuz?')).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect([yazmalar(istekler), gonderildi.mock.calls]).toEqual([[], []]);
    ac();
    fireEvent.click((await kutu('Gönderiyor musunuz?')).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(gonderildi).toHaveBeenCalledTimes(1));
  });
});

describe('5349 etiket satırı okunamayınca', () => {
  it('satır kaybolmaz, "Okunamadı" der ve pencereyi açar; "Tamam" yazmaz', async () => {
    sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu': () => json(200, KUTU), 'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(500, { kod: 'IC_HATA', mesaj: 'ORN' }),
      'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }), 'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, { etiketler: [], hataliParcalar: [HATALI] }),
      'GET /stok/hatali-parcalar/teslim-bekleyenler': () => json(200, { hataliParcalar: [HATALI] }),
    });
    acEkran(<EtiketSatiri istasyonId={2} uretimEmriId={30} urunKodu="ORN-PRC-1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Etiketler: sayı okunamadı' }));
    expect(screen.getByText('Okunamadı')).toBeTruthy();
    expect(screen.queryByText('Tamam')).toBeNull();
    expect((await screen.findAllByText('ORN-LOT-1-H')).length).toBe(1);
  });
});

describe('5349 kalitenin aldığı satır', () => {
  it('kart ve soru kutusu hatalı lotun numarasını yazar; aynı malzemenin öteki teslimi adıyla kalır', async () => {
    sunucuKur(OPERATOR, { 'GET /stok/hatali-parcalar/karantina-alanlari': () => json(200, { alanlar: [], onerilenId: null }) });
    const t = ornekTeslim({ malzemeAd: 'ORN flanş' });
    acEkran(<><GelenTeslim t={{ ...t, id: 501, kaliteDurumu: 'karar_bekliyor', hataliKaydiId: 31, hataliLotNo: 'ORN-UL-0202-H' }} sade /><GelenTeslim t={{ ...t, id: 502 }} sade /></>);
    const [hatali, saglam] = (await screen.findAllByRole('button', { name: /^Teslim al,/ }));
    expect(screen.getByText('ORN-UL-0202-H · hatalı parça')).toBeTruthy();
    fireEvent.click(hatali!);
    const k = await kutu('Teslim alıyor musunuz?');
    expect(k.getByRole('listitem').textContent).toContain('ORN-UL-0202-H · hatalı parça');
    expect(k.getByText('ORN-UL-0202-H').className).toBe('tc-stok-kontrol-lot');
    fireEvent.click(k.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(saglam!);
    expect((await kutu('Teslim alıyor musunuz?')).getByRole('listitem').textContent).toContain('ORN flanş');
  });
});
