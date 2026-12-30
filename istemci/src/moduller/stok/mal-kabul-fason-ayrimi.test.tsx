import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { MalKabulTaslagiCevabi } from '#paylasilan/sozlesme/stok-mal-kabul-taslagi.ts';
import type { AcikSiparisSatiri, FasonIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { sorguIstemcisi } from '../../ortak/veri/sorgu-istemcisi.ts';
import { MalKabul, baskaLotEkle, birimiOkunmadiMi, bosSatir, fasonNedenleri, kalemDegistir, kartinBirimiyle, siparistenSatir, type Satir } from './MalKabul.tsx';
import { GONDERILMEDI, isOnaysiz } from './SiparisFasonIsi.tsx';
import { alanHatalari, genelIleti } from './alan-hatasi.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import { DEPOCU, MUDUR, ac as sayfaAc, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 5696: eksik alan adıyla söylenir, fason hizmet siparişi malzeme siparişinden ayrılır. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const siparis = (id: number, d: Partial<AcikSiparisSatiri> = {}): AcikSiparisSatiri => ({
  id, siparisNo: `ORN-SIP-${String(id)}`, talepNo: `ORN-TLP-${String(id)}`, tedarikciAdi: 'Örnek Tedarikçi', malzemeId: 901, malzemeTur: 'hammadde', kalemAdi: `Deneme mil ${String(id)}`, miktar: '10', kalanMiktar: '10', birim: 'adet',
  beklenenTeslim: null, uretimEmriId: null, emirNo: null, projeId: null, projeAdi: null, isEmriId: null, stokBirimi: 'adet', donusum: null, ...d,
});
const IS = { emirNo: 'ORN-UE-12', opNo: 40, adim: 'Isıl işlem', gonderilen: 10, cikacak: 0, donen: 4, hurda: 0, firmada: 6 };
const ISLENEN = { no: 933, kod: 'YM-933', ad: 'Deneme flanş' };
// İşe bağlı fason hizmeti, işe bağlı olmayan fason hizmeti, kartı olmayan malzeme.
const fason = (id: number, is: Partial<typeof IS> = {}, d: Partial<AcikSiparisSatiri> = {}) => siparis(id, { malzemeId: 800, malzemeTur: 'hizmet', hizmetAdi: 'Deneme ısıl işlem', kalemAdi: `Deneme kalem ${String(id)}`, uretimEmriId: 12, emirNo: 'ORN-UE-12',
  isEmriId: id + 100, uygulananMalzeme: ISLENEN, fasonIsi: { ...IS, ...is }, emirIptal: false, ...d });
const SIFIR = { gonderilen: 0, donen: 0, firmada: 0 };
const issiz = (id: number) => siparis(id, { malzemeId: 800, malzemeTur: 'hizmet', hizmetAdi: 'Deneme kaplama', kalemAdi: `Deneme kalem ${String(id)}`, uygulananMalzeme: ISLENEN });
const kartsiz = (id: number, d: Partial<AcikSiparisSatiri> = {}) => siparis(id, { malzemeId: null, kalemAdi: `Deneme lama ${String(id)}`, ...d });

const KUTU = { id: 77, kod: 'FSN-01', tur: 'fason', ad: 'Deneme fasoncu', depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 3, haritaGozId: null, haritaAlanId: null, surum: 1, yer: null, ilkMalzemeAd: null, malzemeSayisi: 0 };
const kutuBakiyesi = (id: number, malzemeId: number, partiId: number) => ({ id, malzemeId, malzemeAd: null, ilkGiris: '2026-10-01T08:00:00+03:00', ambalaj: null, statuId: null, konumId: 77, konumKod: 'FSN-01', partiId, partiEtiketi: `FP-${String(partiId)}`, miktar: '10.000' });
const isleri = (l: AcikSiparisSatiri[]): FasonIsleriCevabi['isler'] => l.filter((x) => x.fasonIsi && x.fasonIsi.gonderilen > 0 && x.emirIptal !== true).map((x) => ({ isEmriId: x.isEmriId!, emirNo: x.fasonIsi!.emirNo, opNo: 40, adim: 'Isıl işlem', gonderilen: x.fasonIsi!.gonderilen, donen: x.fasonIsi!.donen, hurda: 0,
  donenKart: { malzemeId: 933, kod: 'YM-933', ad: 'Deneme flanş', birim: 'adet' }, statulu: false, donusYolu: 'gkk' }));
const BIRIM: Record<number, string> = { 902: 'kg' };
interface Kurulum { kullanici?: Kullanici; taslak?: MalKabulTaslagiCevabi; kabul?: () => Response; siparisCevabi?: () => Response | Promise<Response>; donusum?: Record<string, unknown> }
function kur(siparisler: AcikSiparisSatiri[], d: Kurulum = {}): Istek[] {
  const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
  const ozet = (id: number) => json(200, { ozet: { id, tur: id >= 930 ? 'yarimamul' : 'hammadde', kod: `K-${String(id)}`, ad: `Deneme kart ${String(id)}`, onayDurumu: 'aktif', kullanilabilir: true, birim: BIRIM[id] ?? 'adet' }, ...(d.donusum === undefined ? {} : { donusum: d.donusum }) });
  return sunucuKur(d.kullanici ?? DEPOCU, {
    'GET /stok/konumlar': () => json(200, { ...bos, satirlar: [KUTU] }),
    'GET /stok/konumlar/77': () => json(200, { konum: KUTU, raf: null, bakiyeler: [kutuBakiyesi(1, 905, 7), kutuBakiyesi(2, 905, 8), kutuBakiyesi(3, 906, 9)], haritaYeri: null, zemin: null, pasif: null, sonHareketId: 90 }),
    'GET /stok/mal-kabuller': () => json(200, bos),
    'GET /stok/acik-siparis-satirlari': d.siparisCevabi ?? (() => json(200, { satirlar: siparisler })),
    'GET /stok/fason-isleri': () => json(200, { isler: isleri(siparisler) }),
    ...Object.fromEntries([901, 902, 903, 905, 906, 933].map((id) => [`GET /stok/malzemeler/${String(id)}/ozet`, () => ozet(id)])),
    'GET /stok/ara': () => json(200, { sonuclar: [] }),
    'GET /stok/mal-kabul-taslagi': () => json(200, d.taslak ?? { taslak: null }),
    'POST /stok/mal-kabul-taslagi/kaydet': () => json(200, { surum: 9, guncellendi: '2026-12-23T09:45:00+03:00' }),
    'POST /stok/mal-kabul-taslagi/sil': () => json(200, { silindi: true }),
    'POST /stok/mal-kabul': d.kabul ?? (() => json(200, { belge: { id: 5, no: 'ORN-MK-5' }, hareketIdler: [] })),
  });
}
const ac = () => render(<QueryClientProvider client={sorguIstemcisi()}><BildirimSaglayici><MemoryRouter initialEntries={['/stok']}><MalKabul gomulu /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
const telefonOl = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));

const kalem = (no: number) => screen.getByRole('group', { name: `Kalem ${String(no)}` });
async function ekle(id: number): Promise<void> {
  fireEvent.change(await screen.findByLabelText('Sipariş ya da malzeme ara'), { target: { value: `SIP-${String(id)}` } });
  const satir = (await screen.findByText(`ORN-SIP-${String(id)}`, { selector: 'td *, td' })).closest('tr')!;
  fireEvent.click(within(satir).getByRole('button', { name: 'Ekle' }));
  await waitFor(() => expect((screen.getByLabelText('Sipariş ya da malzeme ara') as HTMLInputElement).value).toBe(''));
}
const yaz = (kap: HTMLElement, etiket: string | RegExp, deger: string) => { fireEvent.change(within(kap).getByLabelText(etiket), { target: { value: deger } }); };
const kabulDugmesi = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Kabul et/ });
const neden = () => document.getElementById(kabulDugmesi().getAttribute('aria-describedby') ?? '')?.textContent ?? '';
const gonderilen = (l: Istek[]) => l.filter((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul').map((i) => (i.govde as { satirlar: Record<string, unknown>[] }).satirlar);
const kapali = async (metin: string | RegExp) => { await waitFor(() => expect(neden()).toMatch(metin instanceof RegExp ? metin : new RegExp(metin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))); expect(kabulDugmesi().disabled).toBe(true); };
async function acildi(): Promise<void> { await waitFor(() => expect(kabulDugmesi().disabled).toBe(false)); }
const red = (alan: string, mesaj: string) => () => json(400, { kod: 'DOGRULAMA', alan, mesaj });

describe('5696 eksik fason alanı gönderilmeden söylenir', () => {
  it('giden malzeme, kutu ve çok partili kutuda parti sırayla istenir; istek ancak hepsi dolunca, seçilen değerlerle gider', async () => {
    const istekler = kur([issiz(51)]);
    ac();
    await ekle(51);
    await kapali('Fasondan dönüşte fason kutusunu seçin. Giden malzemeyi seçin.');
    expect(within(kalem(1)).getByLabelText('Giden malzeme *')).toBeTruthy();
    await screen.findAllByRole('option', { name: /FSN-01/ });
    yaz(kalem(1), /^Fason kutusu/, '77');
    expect(neden()).toBe('Giden malzemeyi seçin.');
    // Listeden seçilmemiş metin kart değildir.
    yaz(kalem(1), 'Giden malzeme *', 'flanş');
    expect(neden()).toBe('Giden malzemeyi seçin.');
    fireEvent.click(kabulDugmesi());
    yaz(kalem(1), 'Giden malzeme *', '905');
    await kapali('Giden partiyi seçin.');
    yaz(kalem(1), /^Giden parti/, '8');
    await acildi();
    expect(gonderilen(istekler)).toHaveLength(0);
    fireEvent.click(kabulDugmesi());
    await waitFor(() => expect(gonderilen(istekler)).toHaveLength(1));
    expect(gonderilen(istekler)[0]![0]).toMatchObject({ malzemeId: 933, siparisSatirId: 51, fason: { malzemeId: 905, konumId: 77, partiId: 8 } });
  });
  it('iki kalemde ikincinin eksiği sırasıyla yazar; tek partili kartta parti sorulmaz', async () => {
    const istekler = kur([issiz(51), issiz(52)]);
    ac();
    await ekle(51);
    await screen.findAllByRole('option', { name: /FSN-01/ });
    yaz(kalem(1), /^Fason kutusu/, '77'); yaz(kalem(1), 'Giden malzeme *', '906');
    await ekle(52);
    yaz(kalem(2), /^Fason kutusu/, '77');
    await kapali(/^2\. kalemde giden malzemeyi seçin\.$/);
    fireEvent.click(kabulDugmesi());
    expect(gonderilen(istekler)).toHaveLength(0);
    yaz(kalem(2), 'Giden malzeme *', '906');
    await acildi();
  });
  it.each([['hiç gönderilmemiş işte', fason(51, SIFIR)], ['emri iptal işte', fason(51, {}, { emirIptal: true })]])('%s "Fason işi" alanı yoktur; neden yalnız kutuyu ister', async (_ad, x) => {
    kur([x]);
    ac();
    await ekle(51);
    await kapali(/^Fasondan dönüşte fason kutusunu seçin\./);
    expect(within(kalem(1)).queryByLabelText('Fason işi')).toBeNull();
  });
  it('gönderilmiş işin seçimi kaldırılınca iş ya da kutu istenir', async () => {
    kur([fason(51)]);
    ac();
    await ekle(51);
    await waitFor(() => expect(within(kalem(1)).getByLabelText<HTMLSelectElement>('Fason işi').value).toBe('151'));
    yaz(kalem(1), 'Fason işi', '');
    await kapali('Fasondan dönüşte fason işini ya da fason kutusunu seçin.');
  });
  it('neden cümlesi: miktarı 0 olan (gelmeyen) kalem sayılmaz, işe bağlı kalemde giden malzeme sorulmaz', () => {
    const s = (d: Partial<Satir>): Satir => ({ ...bosSatir(), hizmetKarti: '800', kart: '933', miktar: '5', ...d });
    expect(fasonNedenleri([s({ fasonKonumId: '77', miktar: '0' })], new Set())).toEqual([]);
    expect(fasonNedenleri([s({ fasonIsEmriId: '5' })], new Set())).toEqual([]);
    expect(fasonNedenleri([s({ donus: 'hizmet' })], new Set())).toEqual([]);
    const a = s({ fasonKonumId: '77' }), b = s({ fasonKonumId: '77' }), c = s({ fasonKonumId: '77', gidenKart: '905' });
    expect(fasonNedenleri([a, b, c], new Set([c.anahtar]))).toEqual(['1., 2. kalemde giden malzemeyi seçin.', '3. kalemde giden partiyi seçin.']);
  });
});

describe('5696 kartı olmayan sipariş kalemi', () => {
  it('siparişte yazan ad ve seçici görünür, seçim kendiliğinden gelmez; seçilmeden istek gitmez, seçilen kart gider', async () => {
    const istekler = kur([kartsiz(45)]);
    ac();
    await ekle(45);
    const secici = within(kalem(1)).getByLabelText<HTMLInputElement>('Malzeme *');
    expect(secici.value).toBe('');
    expect(kalem(1).textContent).toContain('Siparişte malzeme kartı yok: Deneme lama 45. Gelen malzemenin kartını seçin.');
    fireEvent.click(kabulDugmesi());
    expect(document.activeElement).toBe(secici);
    expect(gonderilen(istekler)).toHaveLength(0);
    // Yazılıp listeden seçilmemiş ad kart değildir.
    fireEvent.change(secici, { target: { value: 'lama' } });
    fireEvent.click(kabulDugmesi());
    expect(gonderilen(istekler)).toHaveLength(0);
    fireEvent.change(secici, { target: { value: '903' } });
    await waitFor(() => expect(neden()).not.toContain('okunuyor'));
    fireEvent.click(kabulDugmesi());
    await waitFor(() => expect(gonderilen(istekler)).toHaveLength(1));
    expect(gonderilen(istekler)[0]![0]).toMatchObject({ malzemeId: 903, miktar: '10', siparisSatirId: 45 });
  });
  it('birimi farklı ve dönüşümü olmayan kart: siparişin 10 adedi 10 kg sanılmaz, miktar yazılmadan istek gitmez', async () => {
    const istekler = kur([kartsiz(45)]);
    ac();
    await ekle(45);
    yaz(kalem(1), 'Malzeme *', '902');
    const sayilan = await within(kalem(1)).findByLabelText<HTMLInputElement>(/Sayılan miktar \(kg\)/);
    await waitFor(() => expect(sayilan.value).toBe(''));
    fireEvent.click(kabulDugmesi());
    expect(gonderilen(istekler)).toHaveLength(0);
  });
  it('birim ve dönüşüm seçilen karttan okunur; kart sonradan değişince yazılan miktar yalnız birim değiştiyse düşer', () => {
    const c = (id: number, birim: string, donusum: unknown = null) => ({ ozet: { id, tur: 'hammadde', kod: null, ad: null, onayDurumu: 'aktif', kullanilabilir: true, birim }, donusum }) as unknown as Parameters<typeof kartinBirimiyle>[1];
    const bas: Satir = { ...siparistenSatir(bosSatir(), kartsiz(45)), kart: '903', kartElle: true };
    expect(birimiOkunmadiMi(bas)).toBe(true);
    const adet = { ...bas, ...kartinBirimiyle(bas, c(903, 'adet'), false) };
    expect([adet.miktar, birimiOkunmadiMi(adet)]).toEqual(['10', false]);
    const sayilan = { ...adet, miktar: '7', kart: '904' };
    expect(birimiOkunmadiMi(sayilan)).toBe(true);
    expect({ ...sayilan, ...kartinBirimiyle(sayilan, c(904, 'adet'), false) }.miktar).toBe('7');
    expect({ ...sayilan, ...kartinBirimiyle(sayilan, c(904, 'kg'), false) }.miktar).toBe('');
    // "Siparişe teslim" eski birimin sayısıdır; yeni birimde siparişe yazılmaz.
    const teslimli = { ...sayilan, siparisMiktari: '3' };
    expect({ ...teslimli, ...kartinBirimiyle(teslimli, c(904, 'adet'), false) }.siparisMiktari).toBe('3');
    expect({ ...teslimli, ...kartinBirimiyle(teslimli, c(904, 'kg'), false) }.siparisMiktari).toBe('');
  });
  it('"Başka lot ekle" ile açılan ikinci lotta da kart seçici durur', async () => {
    kur([kartsiz(45)]);
    ac();
    await ekle(45);
    yaz(kalem(1), 'Malzeme *', '903');
    await waitFor(() => expect(neden()).not.toContain('okunuyor'));
    fireEvent.click(await screen.findByRole('button', { name: 'Kalem 1: başka lot ekle' }));
    await waitFor(() => expect(screen.getAllByLabelText('Malzeme *')).toHaveLength(2));
  });
  it('iki lotta ilk lotun kartı değişince ikincisi de değişir; başka sipariş kalemi değişmez', () => {
    const ilk: Satir = { ...siparistenSatir(bosSatir(), kartsiz(45)), kart: '903', kartElle: true, donusumKarti: '903' };
    const baska: Satir = { ...siparistenSatir(bosSatir(), kartsiz(46)), kart: '903', kartElle: true };
    const l = kalemDegistir(baskaLotEkle([ilk, baska], ilk.anahtar), ilk.anahtar, { kart: '902', kartElle: true });
    expect(l.map((x) => [x.siparisSatirId, x.kart])).toEqual([['45', '902'], ['45', '902'], ['46', '903']]);
  });
});

describe('5696 sunucunun reddettiği alan', () => {
  it('ileti alanın altında alan adıyla durur, imleç oraya gider; alan değişince kalkar, aynı red yeniden gelince yeniden çıkar', async () => {
    kur([issiz(51)], { kabul: red('satirlar.0.fason.miktar', 'Kutuda bu kadar yok.') });
    ac();
    await ekle(51);
    await screen.findAllByRole('option', { name: /FSN-01/ });
    yaz(kalem(1), /^Fason kutusu/, '77'); yaz(kalem(1), 'Giden malzeme *', '906');
    await acildi();
    for (const m of ['30', '40']) {
      yaz(kalem(1), 'Giden miktar', m);
      expect(screen.queryByText(/Kutuda bu kadar yok/)).toBeNull();
      fireEvent.click(kabulDugmesi());
      const ileti = await screen.findByText('Giden miktar: Kutuda bu kadar yok.');
      expect(screen.getAllByText(/Kutuda bu kadar yok/)).toHaveLength(1);
      expect(ileti.closest('.tc-alan')?.contains(within(kalem(1)).getByLabelText('Giden miktar'))).toBe(true);
      await waitFor(() => expect(document.activeElement).toBe(within(kalem(1)).getByLabelText('Giden miktar')));
      await waitFor(() => expect(kabulDugmesi().disabled).toBe(false));
    }
  });
  it('kapalı "Ambalaj, parti ve sertifika" bölümündeki alan reddedilince bölüm açılır ve ikinci kalemin alanında yazar', async () => {
    kur([siparis(41), siparis(42)], { kabul: red('satirlar.1.parti.dokumNo', 'Döküm no zorunlu.') });
    ac();
    await ekle(41); await ekle(42);
    expect([...document.querySelectorAll('.tc-stok-satir details')].some((x) => x.hasAttribute('open'))).toBe(false);
    fireEvent.click(kabulDugmesi());
    const ileti = await within(kalem(2)).findByText('Döküm no: Döküm no zorunlu.');
    expect(ileti.closest('details')?.hasAttribute('open')).toBe(true);
    expect(within(kalem(1)).queryByText(/Döküm no zorunlu/)).toBeNull();
    yaz(kalem(2), 'Döküm no', 'ORN-D-1');
    expect(screen.queryByText(/Döküm no zorunlu/)).toBeNull();
    // Kişinin elle kapattığı bölüm, ikinci redde yeniden açılır.
    const bolum = kalem(2).querySelector('details')!;
    bolum.removeAttribute('open');
    fireEvent.click(kabulDugmesi());
    await within(kalem(2)).findByText('Döküm no: Döküm no zorunlu.');
    expect(bolum.hasAttribute('open')).toBe(true);
  });
  it('alanı ekranda olmayan red kalem sırası ve alan adıyla genel iletide çıkar', async () => {
    kur([siparis(41), siparis(42)], { kabul: red('satirlar.1.fason.partiId', 'Hangi parti?') });
    ac();
    await ekle(41); await ekle(42);
    fireEvent.click(kabulDugmesi());
    expect(await screen.findByText('2. kalem, Giden parti: Hangi parti?')).toBeTruthy();
  });
  it('sıra gönderilene göredir: sayılmayan ilk kalem gönderilmediyse satirlar.0 ikinci kalemdir; kalemi olmayan hata yutulmaz', () => {
    const [a, b] = [bosSatir(), { ...bosSatir(), hizmetKarti: '800' }];
    const g = { satirlar: [a, b], anahtarlar: [b.anahtar] };
    const h = (govde: object) => new ApiHatasi(400, { kod: 'DOGRULAMA', mesaj: 'Seçin.', ...govde } as ConstructorParameters<typeof ApiHatasi>[1]);
    expect(genelIleti(alanHatalari(h({ alan: 'satirlar.0.malzemeId' }), g), g)).toBe('2. kalem, Dönen malzeme: Seçin.');
    expect(alanHatalari(h({ alan: 'irsaliyeTarihi' }), g)).toEqual([]);
    expect(alanHatalari(h({ alan: 'satirlar.7.miktar' }), g)).toEqual([]);
  });
  it('biri kalemde, biri belgede iki alan reddedilirse ikisi de adıyla yazar', async () => {
    // Sunucunun genel iletisi yalnız ilk hatadır; ötekiler ayrıntıdadır.
    const tarih = { alan: 'irsaliyeTarihi', mesaj: 'Geçerli bir tarih girin.' };
    const miktar = { alan: 'satirlar.0.miktar', mesaj: 'Miktar geçersiz.' };
    kur([siparis(41)], { kabul: () => json(400, { kod: 'DOGRULAMA', ...tarih, ayrinti: [tarih, miktar] }) });
    ac();
    await ekle(41);
    fireEvent.click(kabulDugmesi());
    expect(await within(kalem(1)).findByText('Sayılan miktar: Miktar geçersiz.')).toBeTruthy();
    expect(await screen.findByText('İrsaliye tarihi: Geçerli bir tarih girin.')).toBeTruthy();
  });
});

describe('5696 fason işinin durumu', () => {
  const isYazisi = (no = 1) => kalem(no).querySelector('[data-siparis-isi]')?.textContent;
  it('gönderilmiş açık işte iş ve sayılar yazar; uyarı ve ek onay yoktur, istek işle gider', async () => {
    const istekler = kur([fason(51)]);
    ac();
    await ekle(51);
    await waitFor(() => expect(isYazisi()).toBe('Fason işi: ORN-UE-12 · OP 40 Isıl işlem · giden 10, dönen 4, firmada kalan 6'));
    await acildi();
    expect(screen.queryByText(/gönderilmedi|iptal edildi/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yine de kabul et' })).toBeNull();
    fireEvent.click(kabulDugmesi());
    await waitFor(() => expect(gonderilen(istekler)).toHaveLength(1));
    expect(gonderilen(istekler)[0]![0]).toMatchObject({ siparisSatirId: 51, fasonIsi: { isEmriId: 151 } });
  });
  it('depodan çıkmayı bekleyen parça gitmiş sayılmaz', async () => {
    kur([fason(51, { gonderilen: 12, cikacak: 3, donen: 4, firmada: 5 })]);
    ac();
    await ekle(51);
    await waitFor(() => expect(isYazisi()).toContain('giden 9, dönen 4, firmada kalan 5; depodan çıkmayı bekleyen 3'));
  });
  it('hiç gönderilmemiş işte uyarır, yeşil eşleşme çıkmaz; onaysız istek gitmez, onaydan sonra bir istek gider', async () => {
    const istekler = kur([fason(51, SIFIR)]);
    ac();
    await ekle(51);
    const uyari = await within(kalem(1)).findByText(new RegExp(GONDERILMEDI));
    expect(uyari.closest('[role="alert"]')).not.toBeNull();
    expect(screen.queryByText('Dönen kart işlenen malzemeyle eşleşiyor.')).toBeNull();
    await screen.findAllByRole('option', { name: /FSN-01/ });
    yaz(kalem(1), /^Fason kutusu/, '77'); yaz(kalem(1), 'Giden malzeme *', '906');
    await kapali(/^Fason işinin uyarısını onaylayın\.$/);
    fireEvent.click(kabulDugmesi());
    expect(gonderilen(istekler)).toHaveLength(0);
    fireEvent.click(within(kalem(1)).getByRole('button', { name: 'Yine de kabul et' }));
    await acildi();
    fireEvent.click(kabulDugmesi());
    await waitFor(() => expect(gonderilen(istekler)).toHaveLength(1));
    // Uyarının onayı stok onayı yerine geçmez: gövdede eksi onayı yoktur.
    expect(JSON.stringify(istekler.find((i) => i.yol === '/stok/mal-kabul' && i.yontem === 'POST')!.govde)).not.toMatch(/eksiOnay|isOnayi/);
  });
  it('işe bağlı olmayan ya da işi okunmayan siparişte eşleşme bugünkü gibi yeşildir', async () => {
    kur([issiz(51)]);
    ac();
    await ekle(51);
    expect(await screen.findByText('Dönen kart işlenen malzemeyle eşleşiyor.')).toBeTruthy();
    expect(isYazisi()).toBeUndefined();
  });
  it.each([
    ['yetkili', ['satin-alma.oku'], 1],
    ['yetkisiz', [], 0],
  ])('emir iptalse uyarır ve onay ister; siparişe giden bağlantı: %s', async (_ad, ek, adet) => {
    const istekler = kur([fason(51, {}, { emirIptal: true })], { kullanici: { ...DEPOCU, islemler: [...DEPOCU.islemler, ...ek as Kullanici['islemler']] } });
    ac();
    await ekle(51);
    await within(kalem(1)).findByText(/ORN-UE-12 emri iptal edildi\./);
    expect(screen.queryByText(new RegExp(GONDERILMEDI))).toBeNull();
    const bag = within(kalem(1)).queryAllByRole('link', { name: 'Siparişi aç' });
    // Yeni sekmede açılır: yazılmış form yerinde kalır.
    expect(bag.map((x) => [x.getAttribute('href'), x.getAttribute('target')])).toEqual(Array.from({ length: adet }, () => ['/satin-alma/siparisler?ara=ORN-SIP-51', '_blank']));
    await kapali(/Fason işinin uyarısını onaylayın/);
    expect(gonderilen(istekler)).toHaveLength(0);
  });
  it('iki uyarı tek onay ister; iki uyarılı kalemden biri onaylanınca ötekinin sırası yazar', async () => {
    const istekler = kur([fason(51, SIFIR, { emirIptal: true }), fason(52, SIFIR)]);
    ac();
    await ekle(51); await ekle(52);
    await screen.findAllByRole('option', { name: /FSN-01/ });
    for (const n of [1, 2]) { yaz(kalem(n), /^Fason kutusu/, '77'); yaz(kalem(n), 'Giden malzeme *', '906'); }
    await kapali(/^1\., 2\. kalemde fason işinin uyarısını onaylayın\.$/);
    expect(within(kalem(1)).getAllByRole('button', { name: 'Yine de kabul et' })).toHaveLength(1);
    fireEvent.click(within(kalem(1)).getByRole('button', { name: 'Yine de kabul et' }));
    await kapali(/^2\. kalemde fason işinin uyarısını onaylayın\.$/);
    fireEvent.click(kabulDugmesi());
    expect(gonderilen(istekler)).toHaveLength(0);
  });
  it('"Malzeme dönmedi" onay istemez; fasona dönünce ve kalem silinip yeniden eklenince yeniden sorulur', async () => {
    kur([fason(51, SIFIR)]);
    ac();
    await ekle(51);
    const onayla = () => within(kalem(1)).findByRole('button', { name: 'Yine de kabul et' }).then((b) => { fireEvent.click(b); });
    await onayla();
    expect(within(kalem(1)).queryByRole('button', { name: 'Yine de kabul et' })).toBeNull();
    fireEvent.click(within(kalem(1)).getByRole('button', { name: 'Malzeme dönmedi (yalnız hizmet)' }));
    await acildi();
    fireEvent.click(within(kalem(1)).getByRole('button', { name: 'Fasondan malzeme döndü' }));
    await onayla();
    fireEvent.click(screen.getByRole('button', { name: 'Kalem 1: kaldır' }));
    await ekle(51);
    expect(await within(kalem(1)).findByRole('button', { name: 'Yine de kabul et' })).toBeTruthy();
  });
  it('sunucu başka nedenle reddedince onay kalır, yeniden sorulmaz', async () => {
    kur([fason(51, SIFIR)], { kabul: red('satirlar.0.fason.miktar', 'Kutuda bu kadar yok.') });
    ac();
    await ekle(51);
    await screen.findAllByRole('option', { name: /FSN-01/ });
    yaz(kalem(1), /^Fason kutusu/, '77'); yaz(kalem(1), 'Giden malzeme *', '906');
    fireEvent.click(await within(kalem(1)).findByRole('button', { name: 'Yine de kabul et' }));
    await acildi();
    fireEvent.click(kabulDugmesi());
    await screen.findByText('Giden miktar: Kutuda bu kadar yok.');
    expect(within(kalem(1)).getByRole('button', { name: 'Onayı kaldır' })).toBeTruthy();
    await acildi();
  });
  it('onay o uyarılaradır: sonradan emir de iptal olursa yeniden sorulur', () => {
    const x = fason(51, SIFIR);
    const s = { ...siparistenSatir(bosSatir(), x), isOnayi: '51:gonderilmedi' };
    expect([isOnaysiz(s, x), isOnaysiz(s, { ...x, emirIptal: true }), isOnaysiz(s, { ...x, fasonIsi: IS }), isOnaysiz(s, undefined)]).toEqual([false, true, false, false]);
  });
  it('sipariş bilgisi okunurken fason kalemi bekler; okunamazsa bugünkü gibi kabul edilir', async () => {
    let coz: (r: Response) => void = () => undefined;
    const s = { ...siparistenSatir(bosSatir(), fason(51, SIFIR)), fasonKonumId: '77', gidenKart: '906', bekleyenFasonIsi: '' };
    kur([], { siparisCevabi: () => new Promise((r) => { coz = r; }), taslak: { taslak: { govde: { tur: 'satin_alma', irsaliye: '', satirlar: [s] }, surum: 1, guncellendi: '2026-12-30T09:00:00+03:00' } } as MalKabulTaslagiCevabi });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
    await kapali('Sipariş bilgisi okunuyor.');
    // Sorgu istemcisi başarısız okumayı yineler; her deneme aynı cevabı alır.
    for (let i = 0; i < 40 && kabulDugmesi().disabled; i += 1) await act(async () => { coz(json(403, { kod: 'YETKI', mesaj: 'Yetkiniz yok.' })); await new Promise((r) => { setTimeout(r, 100); }); });
    await acildi();
    expect(screen.queryByRole('button', { name: 'Yine de kabul et' })).toBeNull();
  });
  it('eski taslak açılır: iş bugünkü durumuyla okunur, saklı onay düşer, eksik alan söylenir', async () => {
    const { hizmetAdi: _h, ...eski } = siparistenSatir(bosSatir(), fason(51, SIFIR));
    kur([fason(51, SIFIR)], { taslak: { taslak: { govde: { tur: 'satin_alma', irsaliye: 'ORN-IRS-1', satirlar: [{ ...eski, isOnayi: '51:gonderilmedi' }] }, surum: 1, guncellendi: '2026-12-30T09:00:00+03:00' } } as MalKabulTaslagiCevabi });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
    await kapali('Giden malzemeyi seçin.');
    expect(await within(kalem(1)).findByRole('button', { name: 'Yine de kabul et' })).toBeTruthy();
    expect(neden()).toContain('Fason işinin uyarısını onaylayın.');
  });
});

describe('5696 telefon akışı aynı kapıdan geçer', () => {
  it('malzeme kalemi sayılırken gönderilmemiş fason kalemi kabulü durdurur, nedeni yazar; onaydan sonra tek istek gider', async () => {
    telefonOl();
    const istekler = kur([siparis(41), fason(51, SIFIR)]);
    ac();
    await ekle(41); await ekle(51);
    await screen.findAllByRole('option', { name: /FSN-01/ });
    yaz(kalem(2), /^Fason kutusu/, '77'); yaz(kalem(2), 'Giden malzeme *', '906');
    const say = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Kalem kalem say ve kabul et' }));
      const akis = await screen.findByRole('dialog', { name: 'Kalem kalem mal kabul' });
      fireEvent.click(within(akis).getByRole('button', { name: '9' }));
      fireEvent.click(within(akis).getByRole('button', { name: /Sonraki|Özet/ }));
      return akis;
    };
    let akis = await say();
    expect((await within(akis).findByRole('alert')).textContent).toBe('2. kalemde fason işinin uyarısını onaylayın. Bu sayımda görünmeyen: 2. kalem ORN-SIP-51.');
    expect(within(akis).getByRole<HTMLButtonElement>('button', { name: 'Kabul et' }).disabled).toBe(true);
    expect(gonderilen(istekler)).toHaveLength(0);
    fireEvent.click(within(akis).getByRole('button', { name: 'Ayrıntılı gir' }));
    fireEvent.click(await within(kalem(2)).findByRole('button', { name: 'Yine de kabul et' }));
    akis = await say();
    await waitFor(() => expect(within(akis).getByRole<HTMLButtonElement>('button', { name: 'Kabul et' }).disabled).toBe(false));
    fireEvent.click(within(akis).getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(gonderilen(istekler)).toHaveLength(1));
    expect(gonderilen(istekler)[0]!.map((x) => [x.siparisSatirId, x.miktar])).toEqual([[41, '9'], [51, '10']]);
  });
  it.each<[string, AcikSiparisSatiri, string, () => void | Promise<void>]>([
    ['malzemesi seçilmemiş', kartsiz(45), 'malzemeyi seçin.', () => undefined],
    ['miktarı boş', issiz(51), 'miktarı yazın.', async () => {
      await screen.findAllByRole('option', { name: /FSN-01/ });
      yaz(kalem(2), /^Fason kutusu/, '77'); yaz(kalem(2), 'Giden malzeme *', '906'); yaz(kalem(2), /^Sayılan miktar/, '');
    }],
  ])('sayımda görünmeyen kalemin %s olması kabulü durdurur, kalem siparişiyle yazar', async (_ad, x, cumle, hazirla) => {
    telefonOl();
    const istekler = kur([siparis(41), x]);
    ac();
    await ekle(41); await ekle(x.id);
    await hazirla();
    fireEvent.click(screen.getByRole('button', { name: 'Kalem kalem say ve kabul et' }));
    const akis = await screen.findByRole('dialog', { name: 'Kalem kalem mal kabul' });
    fireEvent.click(within(akis).getByRole('button', { name: '9' }));
    fireEvent.click(within(akis).getByRole('button', { name: /Sonraki|Özet/ }));
    expect((await within(akis).findByRole('alert')).textContent).toBe(`2. kalemde ${cumle} Bu sayımda görünmeyen: 2. kalem ${x.siparisNo}.`);
    const dugme = within(akis).getByRole<HTMLButtonElement>('button', { name: 'Kabul et' });
    expect(dugme.disabled).toBe(true);
    fireEvent.click(dugme);
    expect(gonderilen(istekler)).toHaveLength(0);
  });
});

describe('5696 aramada ve kalemde tür', () => {
  it('aynı emrin hammadde ve ısıl işlem siparişi rozetle ayrılır; hizmette önce hizmet adı, altında kalem ve işlenen malzeme; iptal emir rozetlidir ve seçilebilir', async () => {
    kur([siparis(41, { uretimEmriId: 12, emirNo: 'ORN-UE-12' }), fason(51, {}, { emirIptal: true }), siparis(60, { malzemeTur: 'hizmet', malzemeId: 801, hizmetAdi: 'Deneme kalibrasyon' })]);
    ac();
    const satir = async (no: number) => (await screen.findByText(`ORN-SIP-${String(no)}`)).closest('tr')!;
    const rozetler = async (no: number) => [...(await satir(no)).querySelectorAll('.tc-rozet')].map((x) => x.textContent);
    expect(await rozetler(41)).toEqual(['Malzeme']);
    expect(await rozetler(51)).toEqual(['Fason hizmet', 'Emri iptal']);
    expect(await rozetler(60)).toEqual(['Hizmet']);
    expect((await satir(51)).querySelector('td[data-baslik="Malzeme"]')?.textContent).toMatch(/^Deneme ısıl işlem.*Deneme kalem 51.*YM-933 · Deneme flanş/);
    await ekle(51);
    const bas = kalem(1).querySelector('.tc-stok-mk-siparis')!;
    expect(bas.querySelector('.tc-stok-mk-tur')?.textContent).toBe('Fason hizmetDeneme ısıl işlem');
    expect(bas.textContent).toContain('ORN-SIP-51');
    await ekle(41);
    expect(within(kalem(2)).getByText('Malzeme', { selector: '.tc-rozet' })).toBeTruthy();
  });
  it('"Siparişin tümünü ekle" üç hizmet kaleminden yalnız gönderilmemiş olanda uyarır', async () => {
    const ayni = { siparisNo: 'ORN-SIP-9' };
    kur([fason(51, {}, ayni), fason(52, SIFIR, ayni), fason(53, {}, ayni)]);
    ac();
    fireEvent.change(await screen.findByLabelText('Sipariş ya da malzeme ara'), { target: { value: 'SIP-9' } });
    fireEvent.click(await screen.findByRole('button', { name: /Siparişin tümünü ekle/ }));
    await waitFor(() => expect(screen.getAllByText(new RegExp(GONDERILMEDI))).toHaveLength(1));
    expect(within(kalem(2)).getByText(new RegExp(GONDERILMEDI))).toBeTruthy();
  });
});

describe('5696 mal kabul düzeltmesi', () => {
  it('reddedilen alan kendi kaleminde yazar; miktarı 0 olan kalemin boş giden malzemesi düzeltmeyi kapatmaz, dolu miktarlınınki kapatır', async () => {
    const belge = { id: 4, no: 'ORN-MK-4', tur: 'satin_alma', irsaliyeNo: null, irsaliyeTarihi: null, zaman: '2026-10-09T09:00:00+03:00', kisiAd: 'Deneme Depocu', satirSayisi: 2, farkSayisi: 0, duzeltilenId: null, duzeltenId: null };
    const satir = (sira: number) => ({ sira, malzemeId: 933, malzemeAd: 'Deneme flanş', sayilanMiktar: '5.000', partiId: null, partiEtiketi: null, partiBelgeleri: [], konumKod: 'KABUL', hedefKonum: null, hareketId: sira, siparisSatirId: 50 + sira,
      fason: { malzemeId: 906, malzemeAd: 'Deneme pim', miktar: '5.000', konumId: 77, konumKod: 'FSN-01', hareketId: 32, hizmetMalzemeId: 800 }, logoDurumu: 'irsaliye_bekleniyor', logoIrsaliyeSatirNo: null, logoIrsaliyeMiktari: null, gkk: false });
    kur([]);
    const oteki = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => (adres === '/api/stok/mal-kabuller/4' ? json(200, { belge, satirlar: [satir(1), satir(2)] })
      : adres === '/api/stok/mal-kabuller/4/duzelt' ? red('satirlar.1.fason.miktar', 'Kutuda bu kadar yok.')()
        : adres === '/api/oturum' ? json(200, { kullanici: MUDUR }) : oteki(adres, secenek))));
    sayfaAc('/stok/mal-kabul/4');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzelt' }));
    const ac_ = await screen.findByRole<HTMLButtonElement>('button', { name: 'Düzeltme belgesi aç' });
    yaz(kalem(1), 'Giden malzeme *', '');
    await waitFor(() => expect(ac_.disabled).toBe(true));
    expect(screen.getByText('1. kalemde giden malzemeyi seçin.')).toBeTruthy();
    yaz(kalem(1), /Sayılan miktar/, '0');
    await waitFor(() => expect(ac_.disabled).toBe(false));
    fireEvent.click(ac_);
    expect(await within(kalem(2)).findByText('Giden miktar: Kutuda bu kadar yok.')).toBeTruthy();
    expect(within(kalem(1)).queryByText(/Kutuda bu kadar yok/)).toBeNull();
  });
});
