import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { KucukResimlerCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { BitenEmirlerCevabi, Emir, EmirAyrintiCevabi, EmirlerCevabi, IzlemeEmri, ParcaRevizyonlariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { EksikEmirlerCevabi, SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { EmirAyrintisi } from './EmirAyrintisi.tsx';
import { UretimEmirleri, type EmirAcmaYuvasi } from './UretimEmirleri.tsx';
import { OKUYUCU, TERMINALCI, YAZAR, ac, filtrePaneli, json, sunucuKur } from './test-ortak.tsx';
import { yazilamayanCsv } from './YazilamayanSayim.tsx';

const ACAN = { id: 7, ad: 'Deneme Planlamaci' };
const IST = { id: 3, ad: 'Deneme Tezgah 1' };
const TEMEL = {
  parcaNo: 'DNM-001', parcaAd: 'Deneme mil', adet: 10, istasyon: IST, acan: ACAN,
  acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null,
};
// Fikstürler sözleşme tipine uyar (satisfies).
const PLANLI = { ...TEMEL, id: 1, emirNo: 'EM-1', durum: 'planli' } satisfies Emir;
const BASLAMIS = { ...TEMEL, id: 2, emirNo: 'EM-2', durum: 'basladi', baslama: '2026-10-06T09:00:00+00:00' } satisfies Emir;
const BITMIS = {
  ...TEMEL, id: 3, emirNo: 'EM-3', durum: 'bitti', baslama: '2026-10-06T09:00:00+00:00', bitis: '2026-10-06T11:00:00+00:00', saglamAdet: 8, bitenUrun: { adet: 8, opNo: null },
} satisfies IzlemeEmri;

const liste = (emirler: Emir[]) => ({ emirler }) satisfies EmirlerCevabi;
const ekran = [{ yol: '/uretim-emirleri', ekran: UretimEmirleri }, { yol: '/uretim-emirleri/:id', ekran: EmirAyrintisi }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('UretimEmirleri liste', () => {
  it('emirleri gosterir; biten adet sunucunun hesabıdır; bilinmeyende çizgi', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI, BITMIS])) });
    ac(ekran, '/uretim-emirleri');
    expect(await screen.findByText('EM-1')).toBeTruthy();
    const satirlar = screen.getAllByRole('row');
    const planli = satirlar.find((s) => within(s).queryByText('EM-1'))!;
    const bitmis = satirlar.find((s) => within(s).queryByText('EM-3'))!;
    // 4070: emir adedi, sağlam ve hurda ayrı sütunlardır (3039'daki birleşik "Sağlam / adet" yerine).
    const hucre = (r: HTMLElement, b: string) => r.querySelector(`td[data-baslik="${b}"]`)?.textContent;
    expect([hucre(planli, 'Emir adedi'), hucre(planli, 'Biten adet'), hucre(planli, 'Hurda')]).toEqual(['10', '—', '—']);
    expect([hucre(bitmis, 'Emir adedi'), hucre(bitmis, 'Biten adet')]).toEqual(['10', '8']);
    expect(within(bitmis).getByText('Üretimi bitti')).toBeTruthy();
    expect(within(planli).getByText('DNM-001')).toBeTruthy();
  });

  it('liste yana kayan tablodur; Emir no sütunu solda sabit kalır', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    const tablo = screen.getByRole('table', { name: 'Üretim emirleri' });
    expect(tablo.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    // 4549: ilk sütun satırı açan "Ayrıntı" düğmesidir; Emir no ondan sonra gelir ve sabit kalır.
    const ilkBaslik = within(tablo).getAllByRole('columnheader').find((b) => b.textContent === 'Emir / iş emri no')!;
    expect(ilkBaslik.classList.contains('tc-tablo-sabit-sol')).toBe(true);
  });

  it('3039, 5655: Filtre durumları sayılarıyla sunar ve listeyi süzer; seçilen çip olur, çip yalnız kendini kaldırır; liste tek okumadır; "Şu an" çalışan ya da sıradaki adımı yazar', async () => {
    const CALISAN = { ...BASLAMIS, bitenUrun: { adet: 0, opNo: 30 }, canli: { calisma: 'calisiyor', saglam: 2, hurda: 0, durusNedeni: null, durusBaslangic: null, isEmri: { id: 70, opNo: 20, ad: 'Frezeleme', makineId: null } } } satisfies IzlemeEmri;
    const DURAN = { ...BASLAMIS, id: 5, emirNo: 'EM-5', canli: { calisma: 'durdu', saglam: 1, hurda: 0, durusNedeni: { id: 1, ad: 'Arıza' }, durusBaslangic: '2026-10-06T10:00:00+00:00', isEmri: { id: 71, opNo: 10, ad: 'Tornalama', makineId: null } } } satisfies Emir;
    const SIRADA = { ...PLANLI, acikAdimlar: [{ isEmriId: 72, opNo: 10, ad: 'Tornalama', istasyon: null, durum: 'bekliyor', calisma: null }] } as Emir;
    const istekler = sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([SIRADA, CALISAN, DURAN])) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    const cipler = filtrePaneli();
    expect(within(within(cipler).getByRole('group', { name: 'Durum' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Tümü 3', 'Taslak 0', 'Planlı 1', 'Üretimde 2', 'Duran 1']);
    expect(within(cipler).queryByRole('group', { name: 'İşaret' }), 'işaretli emir yok').toBeNull();
    const suAn = (no: string) => screen.getByText(no).closest('tr')!.querySelector('td[data-baslik="Şu an"]')?.textContent;
    expect(suAn('EM-1')).toBe('Sırada: OP 10 Tornalama');
    // 4922: o anki adımın adedi "Şu an"da durur, Biten adet son adımın çıkışıdır (satırda 0).
    expect(suAn('EM-2')).toBe('OP 20 Frezeleme2 sağlam · Deneme Tezgah 1');
    expect(screen.getByText('EM-2').closest('tr')!.querySelector('td[data-baslik="Biten adet"]')?.textContent).toBe('0');
    expect(suAn('EM-5')).toBe('OP 10 Tornalama · Durdu: Arıza1 sağlam · Deneme Tezgah 1');
    fireEvent.click(within(cipler).getByRole('button', { name: 'Duran 1' }));
    expect(within(cipler).getByRole('button', { name: 'Duran 1' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('EM-5')).toBeTruthy();
    expect(screen.queryByText('EM-1')).toBeNull();
    expect(screen.queryByText('EM-2')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('1 / 3 açık emir');
    expect(screen.getByRole('button', { name: 'Filtre (1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Duran süzgecini kaldır' }));
    expect(screen.getByText('EM-1')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/uretim-emirleri?')).map((i) => i.yol)).toEqual(['/uretim-emirleri?istasyonsuz=1']);
  });

  it('3039: "Kapanış bekliyor" sayısı kapanış kuyruğundandır ve Kapanış onaylarını açar; kuyruk okunamazsa çip yok', async () => {
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, liste([PLANLI])),
      'GET /kapanislar': () => json(200, { satirlar: [], toplam: 4, sayfa: 1, sayfaBoyu: 50 }),
    });
    const Kapanis = () => <p>Kapanış sayfası</p>;
    ac([{ yol: '/uretim-emirleri/kapanis', ekran: Kapanis }, ...ekran], '/uretim-emirleri');
    fireEvent.click(await screen.findByRole('button', { name: 'Kapanış bekliyor 4' }));
    expect(await screen.findByText('Kapanış sayfası')).toBeTruthy();
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])), 'GET /kapanislar': () => json(403, { kod: 'YETKI', mesaj: 'Yetki yok.' }) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    expect(screen.queryByRole('button', { name: /Kapanış bekliyor/ })).toBeNull();
  });

  it('3755: parçada "Rev 00" ya da seçilmemişte "Rev —"; seçim isteyen açık emir için çip çıkar ve süzer, yoksa çip yok', async () => {
    const SECILMIS = { ...PLANLI, malzemeNo: 9, parcaRevizyonu: '00', parcaRevizyonuSecimGerekli: false } as Emir;
    const BOS = { ...BASLAMIS, malzemeNo: 9, parcaRevizyonu: null, parcaRevizyonuSecimGerekli: true } as Emir;
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([SECILMIS, BOS])) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    const rev = (no: string) => screen.getByText(no).closest('tr')!.querySelector('.tc-emir-rev')?.textContent;
    expect([rev('EM-1'), rev('EM-2')]).toEqual(['Rev 00', 'Rev —']);
    const cipler = filtrePaneli();
    fireEvent.click(within(cipler).getByRole('button', { name: 'Parça revizyonu seçilmemiş 1' }));
    expect(screen.queryByText('EM-1')).toBeNull();
    expect(screen.getByText('EM-2')).toBeTruthy();
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([SECILMIS])) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    expect(screen.queryByRole('button', { name: /Parça revizyonu seçilmemiş/ })).toBeNull();
  });

  it('4484: "Rota" sütunu rota adı ve revizyonudur, aynı rotada yenisi yürürlükteyse alt satırda; rotasız emirde "Rotasız"; Parça rev. ayrı sütun', async () => {
    const ROTALI = { ...PLANLI, malzemeNo: 9, parcaRevizyonu: '01', rota: { ad: 'Standart', standart: true, harf: 'A', yururlugeAlma: null, yururlukteHarf: 'B' } } as Emir;
    const GUNCEL = { ...BASLAMIS, malzemeNo: 9, parcaRevizyonu: '02', rota: { ad: 'FAI', standart: false, harf: 'C', yururlugeAlma: null, yururlukteHarf: 'C' } } as Emir;
    const ROTASIZ = { ...BITMIS, durum: 'planli', bitis: null, saglamAdet: null, malzemeNo: 9, parcaRevizyonu: null, rota: null } as Emir;
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([ROTALI, GUNCEL, ROTASIZ])) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    const hucre = (no: string, baslik: string) => screen.getByText(no).closest('tr')!.querySelector(`td[data-baslik="${baslik}"]`)?.textContent;
    expect([hucre('EM-1', 'Rota'), hucre('EM-2', 'Rota'), hucre('EM-3', 'Rota')]).toEqual(['Standart · Rev AYürürlükte Rev B', 'FAI · Rev C', 'Rotasız']);
    expect([hucre('EM-1', 'Parça rev.'), hucre('EM-2', 'Parça rev.'), hucre('EM-3', 'Parça rev.')]).toEqual(['Rev 01', 'Rev 02', 'Rev —']);
    // Revizyon malzeme adının altında tekrar yazılmaz.
    expect(hucre('EM-1', 'Malzeme / operasyon')).toBe('DNM-001Deneme mil');
  });

  it('bos liste ve sunucu hatasi gosterilir', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([])) });
    ac(ekran, '/uretim-emirleri');
    expect(await screen.findByText('Açık emir yok')).toBeTruthy();
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(503, { kod: 'MESGUL', mesaj: 'Sunucu meşgul.' }) });
    ac(ekran, '/uretim-emirleri');
    expect(await screen.findByText('Sunucu meşgul.')).toBeTruthy();
  });

  it('3039, 5453: "Yeni üretim emri" yalnız açabilene görünür ve pencereyi açar; açamayan "Emre iş ekle"yi görür; ?yeni=1 pencereyi ürünle açar; ?ara= listeyi süzer', async () => {
    const yuva = (acabilir: boolean): EmirAcmaYuvasi => ({
      acabilir, ustDugmeler: <p>Excel düğmesi</p>, sar: (i) => i, isAcma: {}, yeniEmir: (y) => <p>Pencere açık: {y.urun ?? 'ürün yok'}</p>,
    });
    sunucuKur(YAZAR, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI, BITMIS])) });
    ac(ekran, '/uretim-emirleri?ara=EM-3');
    expect(await screen.findByText('EM-3')).toBeTruthy();
    expect(screen.queryByText('EM-1')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni üretim emri' })).toBeNull();
    cleanup();
    sunucuKur(YAZAR, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])) });
    const Acan = () => <UretimEmirleri emirAcma={yuva(true)} />;
    ac([{ yol: '/uretim-emirleri', ekran: Acan }], '/uretim-emirleri');
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni üretim emri' }));
    expect(screen.getByText('Pencere açık: ürün yok')).toBeTruthy();
    cleanup();
    sunucuKur(YAZAR, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])) });
    ac([{ yol: '/uretim-emirleri', ekran: Acan }], '/uretim-emirleri?yeni=1&urun=11');
    expect(await screen.findByText('Pencere açık: 11')).toBeTruthy();
    cleanup();
    sunucuKur(YAZAR, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])) });
    const Acamayan = () => <UretimEmirleri emirAcma={yuva(false)} />;
    ac([{ yol: '/uretim-emirleri', ekran: Acamayan }], '/uretim-emirleri?yeni=1');
    await screen.findByText('EM-1');
    expect(screen.queryByText(/Pencere açık/)).toBeNull();
    expect(screen.queryByText('Excel düğmesi')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni üretim emri' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Emre iş ekle' }));
    const isler = within(await screen.findByRole('dialog', { name: 'Emre iş ekle' }));
    expect(isler.queryByRole('button', { name: /^Yeni emir/ })).toBeNull();
    expect(isler.getByRole('button', { name: /^Telafi/ })).toBeTruthy();
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])) });
    ac([{ yol: '/uretim-emirleri', ekran: Acamayan }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    expect(screen.queryByRole('button', { name: 'Emre iş ekle' })).toBeNull();
  });
});

describe('UretimEmirleri bitenler (kart #1323)', () => {
  const sayfa = (satirlar: Emir[], no: number, toplam: number) => ({ satirlar, toplam, sayfa: no, sayfaBoyu: 1 }) satisfies BitenEmirlerCevabi;

  it('Filtre > Biten biten emirleri sunucudan sayfa sayfa ister; panel yalnız kapalı durumları sayısıyla sunar (3039, 5655)', async () => {
    const IPTAL = { ...TEMEL, id: 4, emirNo: 'EM-4', durum: 'iptal', iptal: '2026-10-06T10:00:00+00:00' } satisfies Emir;
    const istekler = sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, liste([PLANLI])),
      'GET /uretim-emirleri/bitenler': () => {
        const yol = istekler.at(-1)?.yol ?? '';
        if (yol.includes('durum=iptal')) return json(200, sayfa([IPTAL], 1, 1));
        if (yol.includes('durum=bitti')) return json(200, sayfa([BITMIS], 1, 1));
        return json(200, yol.includes('sayfa=2') ? sayfa([IPTAL], 2, 2) : sayfa([BITMIS], 1, 2));
      },
    });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(within(filtrePaneli()).getByRole('button', { name: /^Biten/ }));
    expect(await screen.findByText('EM-3')).toBeTruthy();
    expect(screen.queryByText('EM-1')).toBeNull();
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/adimli-emirler/adim-matrisi?emirler=3'), 'adımlar yalnız gösterilen biten emirlere sorulur').toBe(true); });
    const cipler = filtrePaneli();
    await waitFor(() => { expect(within(within(cipler).getByRole('group', { name: 'Durum' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Tümü 2', 'Bitti 1', 'İptal 1']); });
    expect(within(cipler).queryByRole('group', { name: 'Adım' })).toBeNull();
    expect(istekler.some((i) => i.yol === '/uretim-emirleri/bitenler?istasyonsuz=1&sayfa=1')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Sonraki/ }));
    expect(await screen.findByText('EM-4')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/uretim-emirleri/bitenler?istasyonsuz=1&sayfa=2')).toBe(true);
    // 4814: sıralama sunucudan ve ilk sayfadan istenir; sunucunun dizemediği sütunda düğme yoktur.
    const tablo = screen.getByRole('table', { name: 'Biten üretim emirleri' });
    expect(within(tablo).queryByRole('button', { name: 'Hurda' })).toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: 'Emir adedi' }));
    expect(await screen.findByText('EM-3')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/uretim-emirleri/bitenler?istasyonsuz=1&sayfa=1&sirala=adet&yon=artan')).toBe(true);
    fireEvent.click(within(cipler).getByRole('button', { name: 'Bitti 1' }));
    await screen.findByText('EM-3');
    expect(istekler.some((i) => i.yol === '/uretim-emirleri/bitenler?istasyonsuz=1&sayfa=1&durum=bitti&sirala=adet&yon=artan')).toBe(true);
  });

  it('?ara= açık emirlerde yoksa "Bitenlerde ara" aramayı sunucuya taşır', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, liste([PLANLI])),
      'GET /uretim-emirleri/bitenler': () => json(200, sayfa([BITMIS], 1, 1)),
    });
    ac(ekran, '/uretim-emirleri?ara=EM-3');
    fireEvent.click(await screen.findByRole('button', { name: 'Bitenlerde ara' }));
    expect(await screen.findByText('EM-3')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/uretim-emirleri/bitenler?istasyonsuz=1&sayfa=1&ara=EM-3')).toBe(true);
  });
});

describe('EmirAyrintisi', () => {
  const ayrinti = (emir: EmirAyrintiCevabi['emir'], kayitlar: EmirAyrintiCevabi['kayitlar'] = []) => json(200, { emir, kayitlar } satisfies EmirAyrintiCevabi);

  it('bitmis emirde fark, ham zamanlar ve kayit defteri gorunur', async () => {
    sunucuKur(TERMINALCI, {
      'GET /uretim-emirleri/3': () => ayrinti(BITMIS, [
        { id: 1, emirId: 3, kisi: { id: 5, ad: 'Deneme Operator' }, istasyon: IST, olay: 'baslat', saglamAdet: null, zaman: '2026-10-06T09:00:00+00:00' },
        { id: 2, emirId: 3, kisi: { id: 5, ad: 'Deneme Operator' }, istasyon: IST, olay: 'bitir', saglamAdet: 8, zaman: '2026-10-06T11:00:00+00:00' },
      ]),
    });
    // Kayıt defteri "Kayıtlar" sekmesindedir; fark künyenin "Şu an"ındadır.
    ac(ekran, '/uretim-emirleri/3');
    expect(await screen.findByText('Emir adedinden 2 eksik')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Kayıtlar' }));
    const kayit = within(screen.getByRole('table', { name: 'Kayıt defteri' }));
    const baslat = kayit.getByText('Başlatıldı').closest('tr')!;
    expect(baslat.querySelector('td[data-baslik="Adet"]')?.textContent).toBe('—Girilmemiş');
    const bitir = kayit.getByText('Bitirildi').closest('tr')!;
    expect(bitir.querySelector('td[data-baslik="Adet"]')?.textContent).toBe('8');
    expect(within(bitir).getByText('Deneme Operator')).toBeTruthy();
  });

  it('3039: planlı emirde aşama çubuğu "Planlı"da durur; fark yok; iş emirleri sekmesi açık gelir', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/1': () => ayrinti(PLANLI) });
    ac(ekran, '/uretim-emirleri/1');
    const cubuk = await screen.findByRole('img', { name: 'Aşama 2 / 6: Planlı' });
    expect([...cubuk.querySelectorAll('i')].map((x) => x.dataset['hal'] ?? null)).toEqual(['gecti', 'simdi', null, null, null, null]);
    expect(screen.queryByText(/Emir adedinden/)).toBeNull();
    expect(screen.getByRole('tab', { name: 'İş emirleri' }).getAttribute('aria-selected')).toBe('true');
  });

  it('4899: birleşen emir başlıkta ve künyede iptal görünmez, birleştiği emri yazar; gerçekten iptal edilen emir iptal kalır', async () => {
    const IPTAL: Emir = { ...PLANLI, durum: 'iptal', iptal: '2026-10-06T09:00:00+00:00' };
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/1': () => ayrinti({ ...IPTAL, birlestigiEmir: { id: 3, emirNo: 'EM-3' } }) });
    ac(ekran, '/uretim-emirleri/1');
    expect(await screen.findByText('EM-3 emriyle birleşti')).toBeTruthy();
    expect(screen.getByText('Adedi o emre geçti')).toBeTruthy();
    expect(screen.queryByText(/İptal/)).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/1': () => ayrinti({ ...IPTAL, birlestigiEmir: null }) });
    ac(ekran, '/uretim-emirleri/1');
    expect(await screen.findByText('İptal edildi')).toBeTruthy();
  });

  it('4484: Emir bilgileri formu rota ve parça revizyonunu yazar; tablo emirdekini şu an geçerliyle karşılaştırır', async () => {
    const ROTA = { ad: 'Standart', standart: true, harf: 'A', yururlugeAlma: '2026-11-20T09:30:00+00:00', yururlukteHarf: 'B' };
    const EMIR = { ...BASLAMIS, malzemeNo: 9, parcaRevizyonu: '01', parcaRevizyonuSecimGerekli: false, rota: ROTA } as Emir;
    const kart = (kod: string, yeni = false) => () => json(200, { cizim: { belgeId: 4, ad: 'Deneme çizim' }, revizyonlar: [
      { revizyonId: 12, kod, durum: 'yayinda', yayinlandi: '2026-12-01T08:00:00+00:00', rotaUyarisi: null },
    ], varsayilanRevizyonId: 12, rotaCizimRevizyonId: null, rotaHarfi: null,
    yeniCizim: yeni ? { kod, yayinlandi: '2026-12-01T08:00:00+00:00', ayniKod: false, geri: false } : null } satisfies ParcaRevizyonlariCevabi);
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/2': () => ayrinti(EMIR), 'GET /adimli-emirler/parca-revizyonlari': kart('02', true) });
    ac(ekran, '/uretim-emirleri/2?sekme=bilgi');
    const bolum = within(await screen.findByRole('region', { name: 'Emir bilgileri' }));
    const deger = (ad: string) => bolum.getByText(ad, { selector: 'dt' }).nextElementSibling?.textContent;
    expect(deger('Rota')).toBe('Standart');
    expect(deger('Rota revizyonu')).toBe(`Rev A · yürürlük ${new Date('2026-11-20T09:30:00+00:00').toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}`);
    expect(deger('Parça revizyonu')).toBe('Rev 01');
    const tablo = within(bolum.getByRole('table', { name: 'Emrin revizyonları' }));
    const satir = (kalem: string) => [...tablo.getByText(kalem).closest('tr')!.querySelectorAll('td')].map((t) => t.textContent);
    expect(satir('Rota (Standart)')).toEqual(['Rota (Standart)', 'Rev A', 'Rev B', 'Yeni revizyon var']);
    expect(await tablo.findByText('Rev 02')).toBeTruthy();
    expect(satir('Parça (çizim)')).toEqual(['Parça (çizim)', 'Rev 01', 'Rev 02', 'Yeni revizyon var']);
    cleanup();
    // Güncel emir: iki satır da "Güncel"; rotasız emirde rota satırı yok, formda "Rotasız".
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/2': () => ayrinti({ ...EMIR, parcaRevizyonu: '02', rota: { ...ROTA, yururlukteHarf: 'A' } } as Emir), 'GET /adimli-emirler/parca-revizyonlari': kart('02') });
    ac(ekran, '/uretim-emirleri/2?sekme=bilgi');
    const guncel = within(await screen.findByRole('table', { name: 'Emrin revizyonları' }));
    await waitFor(() => { expect(guncel.getAllByText('Güncel')).toHaveLength(2); });
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/2': () => ayrinti({ ...EMIR, rota: null } as Emir), 'GET /adimli-emirler/parca-revizyonlari': kart('01') });
    ac(ekran, '/uretim-emirleri/2?sekme=bilgi');
    const rotasiz = within(await screen.findByRole('region', { name: 'Emir bilgileri' }));
    expect(rotasiz.getByText('Rota', { selector: 'dt' }).nextElementSibling?.textContent).toBe('Rotasız');
    expect(rotasiz.queryByText(/^Rota \(/)).toBeNull();
  });

  it('4702: Emir bilgileri planlanan bitişi, sipariş terminini ve emrin teslimini ayrı adla yazar; plan yoksa tarih türetilmez', async () => {
    const oku = async (ek: Partial<IzlemeEmri>) => {
      sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/2': () => ayrinti({ ...BASLAMIS, ...ek } as Emir) });
      ac(ekran, '/uretim-emirleri/2?sekme=bilgi');
      const bolum = within(await screen.findByRole('region', { name: 'Emir bilgileri' }));
      const sonuc = ['Planlanan bitiş', 'Sipariş termini', 'Emrin teslimi'].map((ad) => bolum.getByText(ad, { selector: 'dt' }).nextElementSibling?.textContent);
      cleanup();
      return sonuc;
    };
    const bitis = '2027-01-18T14:00:00+00:00';
    expect(await oku({ termin: '2027-01-20', musteriTermini: '2027-02-10', planBitis: bitis }))
      .toEqual([new Date(bitis).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }), '10 Şub 2027', '20 Oca 2027']);
    expect(await oku({ termin: '2027-01-20', musteriTermini: null, planBitis: null })).toEqual(['Planda yok', '—', '20 Oca 2027']);
    expect(await oku({ termin: '2027-01-20', musteriTermini: null, planBitis: null, iptal: '2027-01-05T08:00:00+00:00' })).toEqual(['—', '—', '20 Oca 2027']);
    expect(await oku({ termin: '2027-01-20', musteriTermini: null, planBitis: null, bitis: '2027-01-05T08:00:00+00:00' })).toEqual(['—', '—', '20 Oca 2027']);
  });

  it('4484: boş yollar: yürürlükte revizyon yok, kartın çizimi yok, parça seçilmemiş; Durum yalnız ikisi bilinince; geçerli olan kartın varsayılanı', async () => {
    const durumRozeti = (satir: HTMLElement) => satir.querySelector('td[data-baslik="Durum"] .tc-rozet');
    const satirOf = (tablo: HTMLElement, kalem: string) => within(tablo).getByText(kalem).closest('tr')!;
    const hucre = (satir: HTMLElement, b: string) => satir.querySelector(`td[data-baslik="${b}"]`)?.textContent;
    const ROTA = { ad: 'Standart', standart: true, harf: 'A', yururlugeAlma: null, yururlukteHarf: null };
    const cizimsiz = () => json(200, { cizim: null, revizyonlar: [], varsayilanRevizyonId: null, rotaCizimRevizyonId: null, rotaHarfi: null } satisfies ParcaRevizyonlariCevabi);
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri/2': () => ayrinti({ ...BASLAMIS, malzemeNo: 9, parcaRevizyonu: '01', rota: ROTA } as Emir),
      'GET /adimli-emirler/parca-revizyonlari': cizimsiz,
    });
    ac(ekran, '/uretim-emirleri/2?sekme=bilgi');
    let tablo = await screen.findByRole('table', { name: 'Emrin revizyonları' });
    const rota = satirOf(tablo, 'Rota (Standart)');
    expect(hucre(rota, 'Şu an geçerli')).toBe('Yürürlükte yok');
    expect(durumRozeti(rota)).toBeNull();
    await waitFor(() => { expect(hucre(satirOf(tablo, 'Parça (çizim)'), 'Şu an geçerli')).toBe('Çizim yok'); });
    expect(durumRozeti(satirOf(tablo, 'Parça (çizim)'))).toBeNull();
    cleanup();
    // Seçilmemiş emir: formda ve tabloda "Seçilmemiş", Durum yok. Kartta iki revizyon: geçerli olan varsayılandır (listede ikinci sırada).
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri/2': () => ayrinti({ ...BASLAMIS, malzemeNo: 9, parcaRevizyonu: null, parcaRevizyonuSecimGerekli: true, rota: null } as Emir),
      'GET /adimli-emirler/parca-revizyonlari': () => json(200, { cizim: { belgeId: 4, ad: 'Deneme çizim' }, revizyonlar: [
        { revizyonId: 11, kod: '01', durum: 'eski', yayinlandi: '2026-10-01T08:00:00+00:00', rotaUyarisi: null },
        { revizyonId: 12, kod: '02', durum: 'yayinda', yayinlandi: '2026-12-01T08:00:00+00:00', rotaUyarisi: null },
      ], varsayilanRevizyonId: 12, rotaCizimRevizyonId: null, rotaHarfi: null } satisfies ParcaRevizyonlariCevabi),
    });
    ac(ekran, '/uretim-emirleri/2?sekme=bilgi');
    const bolum = within(await screen.findByRole('region', { name: 'Emir bilgileri' }));
    expect(bolum.getByText('Parça revizyonu', { selector: 'dt' }).nextElementSibling?.textContent).toBe('Seçilmemiş');
    tablo = bolum.getByRole('table', { name: 'Emrin revizyonları' });
    await waitFor(() => { expect(hucre(satirOf(tablo, 'Parça (çizim)'), 'Şu an geçerli')).toBe('Rev 02'); });
    expect(hucre(satirOf(tablo, 'Parça (çizim)'), 'Emirde')).toBe('Seçilmemiş');
    expect(durumRozeti(satirOf(tablo, 'Parça (çizim)'))).toBeNull();
  });

  // 4287 a: emir Reçete ve Rota'da listelenmez; bağlantı emrin ürününün rotasını Ürün ve rotalar'da açar.
  it('3039: ayrıntıda iptal düğmesi yok; "Rotasını gör" bağlantısı "Bağlantılar" menüsünde, sayfa yetkisine bağlı', async () => {
    const Ev = () => { const yer = useLocation(); return <p>Ev: {yer.pathname}{yer.search}</p>; };
    const rotayaGit = async (emir: Emir, hedef: string) => {
      sunucuKur({ ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.recete-rota'] }, { 'GET /uretim-emirleri/1': () => ayrinti(emir) });
      ac([...ekran, { yol: '/recete-rota/schema', ekran: Ev }], '/uretim-emirleri/1');
      await screen.findByRole('heading', { name: emir.emirNo });
      expect(screen.queryByRole('button', { name: 'İptal et' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Emri başka ekranda aç' }));
      expect(screen.queryByRole('menuitem', { name: "Reçete ve Rota'da gör" })).toBeNull();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Rotasını gör' }));
      expect(await screen.findByText(`Ev: ${hedef}`)).toBeTruthy();
      cleanup();
    };
    await rotayaGit({ ...PLANLI, malzemeNo: 40 } as Emir, '/recete-rota/schema?urun=40');
    // İstasyonlu (kartsız) emirde ürün yoktur: Ürün ve rotalar seçimsiz açılır.
    await rotayaGit({ ...PLANLI, malzemeNo: null } as Emir, '/recete-rota/schema');
    sunucuKur(YAZAR, { 'GET /uretim-emirleri/1': () => ayrinti(PLANLI) });
    ac(ekran, '/uretim-emirleri/1');
    await screen.findByRole('heading', { name: 'EM-1' });
    expect(screen.queryByRole('button', { name: 'Emri başka ekranda aç' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Rotasını gör' })).toBeNull();
  });

  it('bulunamayan emirde sunucu iletisi gosterilir', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/99': () => json(404, { kod: 'BULUNAMADI', mesaj: 'Emir bulunamadı.' }) });
    ac(ekran, '/uretim-emirleri/99');
    expect(await screen.findByText('Emir bulunamadı.')).toBeTruthy();
  });
});

describe('malzeme resmi (kart #688)', () => {
  const KARTLI = { ...PLANLI, malzemeNo: 40 } satisfies Emir;
  const KARTSIZ = { ...BASLAMIS, malzemeNo: null } satisfies Emir;
  const resimler = (r: KucukResimlerCevabi['resimler']) => json(200, { resimler: r } satisfies KucukResimlerCevabi);

  it('liste kartli emirlerin resmini tek istekte alir; resim yoksa ya da cizim merkezi okunamazsa liste yine gorunur', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, liste([KARTLI, KARTSIZ])),
      'GET /cizimler/kucuk-resimler': () => resimler([{ hedefId: 40, belgeId: 2, revizyonId: 6, harf: 'B', kareSayisi: 1, revUyumu: false }]),
    });
    ac(ekran, '/uretim-emirleri');
    const resim = await screen.findByRole('img', { name: 'Deneme mil' });
    expect(resim.getAttribute('src')).toBe('/api/cizimler/kucuk-resim/6/0');
    expect(screen.getByRole('img', { name: 'Revizyon uyuşmuyor' })).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/cizimler/')).map((i) => i.yol)).toEqual(['/cizimler/kucuk-resimler?hedefModul=malzemeler&idler=40']);
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([KARTLI])) });
    ac(ekran, '/uretim-emirleri');
    expect(await screen.findByText('EM-1')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Deneme mil' })).toBeNull();
  });

  it('ayrinti kartli emirde malzeme resmini gosterir, kartsiz emirde satir yok ve istek atilmaz', async () => {
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri/1': () => json(200, { emir: KARTLI, kayitlar: [] } satisfies EmirAyrintiCevabi),
      'GET /cizimler/kucuk-resimler': () => resimler([{ hedefId: 40, belgeId: 2, revizyonId: 6, harf: 'A', kareSayisi: 8, revUyumu: true }]),
    });
    ac(ekran, '/uretim-emirleri/1');
    // 3039: resim emrin kimlik satırındadır.
    expect((await screen.findByRole('img', { name: 'Deneme mil' })).getAttribute('src')).toBe('/api/cizimler/kucuk-resim/6/0');
    cleanup();
    // 4951: çizimi sabit emirde kartın yeni resmi (6) değil, emrin revizyonunun resmi görünür.
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri/1': () => json(200, { emir: { ...KARTLI, parcaRevizyonu: null, parcaCizimRevizyonId: 5 }, kayitlar: [] } satisfies EmirAyrintiCevabi),
      'GET /cizimler/kucuk-resimler': () => resimler([{ hedefId: 40, belgeId: 2, revizyonId: 6, harf: 'B', kareSayisi: 8, revUyumu: true }]),
    });
    ac(ekran, '/uretim-emirleri/1');
    expect((await screen.findByRole('img', { name: 'Deneme mil' })).getAttribute('src')).toBe('/api/cizimler/kucuk-resim/5/0');
    cleanup();
    const istekler = sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/2': () => json(200, { emir: KARTSIZ, kayitlar: [] } satisfies EmirAyrintiCevabi) });
    ac(ekran, '/uretim-emirleri/2');
    expect(await screen.findByRole('heading', { name: 'EM-2' })).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Deneme mil' })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/cizimler/'))).toBe(false);
  });
});

describe('UretimEmirleri SmartES sütunu (3346)', () => {
  const smartes = {
    emirler: [
      { emirId: 1, devreye: null, toplam: { durum: 'gonderildi', gonderilmez: null, gonderilen: 2, toplam: 2, opNo: null, neden: null }, adimlar: [] },
      {
        emirId: 2, devreye: null, toplam: { durum: 'yeniden-denenecek', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: 20, neden: 'SmartES yanıt vermedi' },
        adimlar: [{ isEmriId: 22, opNo: 20, ad: 'Freze', durum: 'yeniden-denenecek', gonderilmez: null, smartesNo: null, neden: 'SmartES yanıt vermedi', yazilamayan: null }],
      },
    ],
  } satisfies SmartesEmirDurumlariCevabi;
  it('emir başına toplam rozet; öne çıkan adım ve neden altta; gitmeyen emirde "—" nedeniyle; görünen emirler tek istekle', async () => {
    const UCUNCU = { ...PLANLI, id: 4, emirNo: 'EM-4' };
    // 4619: SmartES'ten alınan emirde geçmiş sayım farkı dokunmatikte de okunur (altta); farksız emirde yalnız rozet.
    const ALINAN = { ...PLANLI, id: 5, emirNo: 'EM-5' };
    const ALINAN_FARKSIZ = { ...PLANLI, id: 6, emirNo: 'EM-6' };
    const PROJELI = { ...PLANLI, id: 7, emirNo: 'EM-7' };
    const GUNCELLENEN = { ...PLANLI, id: 8, emirNo: 'EM-8' };
    const guncelleme = 'İş emri SmartES’te var, son değişiklik gitmedi: SmartES yanıt vermedi';
    const fark = 'Sayım farkı: 6 adet (SmartES 6, CORE 0)';
    const istekler = sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, liste([PLANLI, BASLAMIS, UCUNCU, ALINAN, ALINAN_FARKSIZ, PROJELI, GUNCELLENEN])),
      'GET /smartes/emir-durumlari': () => json(200, {
        emirler: [...smartes.emirler, { emirId: 4, devreye: null, toplam: { durum: null, gonderilmez: 'esleme-yok', gonderilen: 0, toplam: 0, opNo: null, neden: null }, adimlar: [] },
          {
            emirId: 5, devreye: null, toplam: { durum: 'smartesten', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: 10, neden: fark },
            adimlar: [{ isEmriId: 51, opNo: 10, ad: 'Torna', durum: 'smartesten', gonderilmez: null, smartesNo: 'ORN-W5001', neden: fark, yazilamayan: null }],
          },
          { emirId: 6, devreye: null, toplam: { durum: 'smartesten', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: null, neden: null }, adimlar: [] },
          {
            emirId: 7, devreye: null, toplam: { durum: 'proje-bekliyor', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: 10, neden: 'SmartES’te ORN projesinin açılması bekleniyor' },
            adimlar: [{ isEmriId: 71, opNo: 10, ad: 'Torna', durum: 'proje-bekliyor', gonderilmez: null, smartesNo: null, neden: 'SmartES’te ORN projesinin açılması bekleniyor', yazilamayan: null }],
          },
          {
            emirId: 8, devreye: null, toplam: { durum: 'guncelleme-bekliyor', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: 10, neden: guncelleme },
            adimlar: [{ isEmriId: 81, opNo: 10, ad: 'Torna', durum: 'guncelleme-bekliyor', gonderilmez: null, smartesNo: 'ORN-8-10', neden: guncelleme, yazilamayan: null }],
          }],
      } satisfies SmartesEmirDurumlariCevabi),
    });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    const hucre = (no: string) => screen.getAllByRole('row').find((r) => within(r).queryByText(no))!.querySelector('td[data-baslik="SmartES"]')!;
    await waitFor(() => { expect(hucre('EM-1').textContent).toBe("SmartES'te2/2 adım"); });
    expect(hucre('EM-2').textContent).toBe('Yeniden denenecekOP 20 Freze · SmartES yanıt vermedi');
    expect(hucre('EM-4').textContent).toBe('—');
    expect(hucre('EM-5').textContent).toBe(`SmartES yönetiyorOP 10 Torna · ${fark}`);
    expect(hucre('EM-6').textContent).toBe('SmartES yönetiyor');
    // 4651: projesi SmartES'te açılmamış emir hata değil, "Proje açılıyor" ve öne çıkan adımla.
    expect(hucre('EM-7').textContent).toBe('Proje açılıyorOP 10 Torna · SmartES’te ORN projesinin açılması bekleniyor');
    // 4664: gönderilmiş iş emrinin son değişikliği gitmedi.
    expect(hucre('EM-8').textContent).toBe(`Güncelleme bekliyorOP 10 Torna · ${guncelleme}`);
    expect(within(hucre('EM-4') as HTMLElement).getByLabelText(/eşlemesi yok/)).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/smartes/emir-durumlari')).map((i) => i.yol)).toEqual(['/smartes/emir-durumlari?emir=1,2,4,5,6,7,8']);
  });
  it('4760: devreye alma ve onay bekleyen emir hücrede yazar; bağlantı yalnız ayar yazana', async () => {
    const [ALINAN, ONAYLI, HAZIR] = [{ ...PLANLI, id: 5, emirNo: 'EM-5' }, { ...PLANLI, id: 6, emirNo: 'EM-6' }, { ...PLANLI, id: 7, emirNo: 'EM-7' }];
    const toplam = { durum: 'smartesten', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: null, neden: null } as const;
    const kur = (kisi: typeof OKUYUCU) => {
      sunucuKur(kisi, {
        'GET /uretim-emirleri': () => json(200, liste([ALINAN, ONAYLI, HAZIR])),
        'GET /smartes/emir-durumlari': () => json(200, {
          emirler: [{ emirId: 5, devreye: 'bekliyor', toplam, adimlar: [] }, { emirId: 6, devreye: 'onay-bekliyor', toplam, adimlar: [] }, { emirId: 7, devreye: null, toplam, adimlar: [] }],
        } satisfies SmartesEmirDurumlariCevabi),
      });
      ac(ekran, '/uretim-emirleri');
    };
    const hucre = (no: string) => screen.getAllByRole('row').find((r) => within(r).queryByText(no))!.querySelector<HTMLElement>('td[data-baslik="SmartES"]')!;
    kur(OKUYUCU);
    await waitFor(() => { expect(hucre('EM-5').textContent).toBe('SmartES yönetiyorDevreye alma bekliyor'); });
    expect([hucre('EM-6').textContent, hucre('EM-7').textContent]).toEqual(['SmartES yönetiyorDevreye alma onay bekliyor', 'SmartES yönetiyor']);
    expect(within(hucre('EM-5')).queryByRole('link')).toBeNull();
    cleanup();
    vi.unstubAllGlobals();
    kur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'ayarlar.yaz'] });
    await waitFor(() => { expect(within(hucre('EM-6')).getByRole('link', { name: 'Devreye alma onay bekliyor' }).getAttribute('href')).toBe('/smartes/devreye-alma/6'); });
  });
  it('okunamazsa "Okunamadı"; Bitenler görünümünde sütun yok', async () => {
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, liste([PLANLI])),
      'GET /smartes/emir-durumlari': () => json(500, { kod: 'SUNUCU', mesaj: 'x' }),
      'GET /uretim-emirleri/bitenler': () => json(200, { satirlar: [], sayfa: 1, sayfaBoyu: 50, toplam: 0 }),
    });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    expect((await screen.findAllByText('Okunamadı')).map((x) => x.closest('td')?.getAttribute('data-baslik'))).toEqual(['Adımlar', 'Hazırlık', 'SmartES', 'Yazılamayan sayım']);
    fireEvent.click(within(filtrePaneli()).getByRole('button', { name: /^Biten/ }));
    await screen.findByText('Biten emir yok');
    expect(screen.queryByRole('columnheader', { name: 'SmartES' })).toBeNull();
  });
});

describe('UretimEmirleri "Yazılamayan sayım" sütunu (4761)', () => {
  const GIRDI = 'Önceki adımın parçası (ORN-1) bu istasyonda yetmiyor; 281 eksik. Parçayı bu istasyona teslim ettirin.';
  const toplam = { durum: 'smartesten', gonderilmez: null, gonderilen: 0, toplam: 2, opNo: null, neden: null } as const;
  const adim = (opNo: number, yazilamayan: SmartesEmirDurumlariCevabi['emirler'][number]['adimlar'][number]['yazilamayan']) =>
    ({ isEmriId: 100 + opNo, opNo, ad: 'Freze', durum: 'smartesten' as const, gonderilmez: null, smartesNo: null, neden: null, yazilamayan });
  const takili = (emirId: number): SmartesEmirDurumlariCevabi['emirler'][number] => ({ emirId, devreye: null, toplam, adimlar: [
    adim(50, { saglam: 0, hatali: 2, duzeltme: 0, satir: 1, nedenler: [{ kisa: 'SmartES kullanıcısı eşlenmemiş: ORN-OP9', metin: 'SmartES kullanıcısı eşlenmemiş: ORN-OP9. Eşleyin.' }] }),
    adim(40, { saglam: 281, hatali: 0, duzeltme: 0, satir: 3, nedenler: [{ kisa: 'Önceki adımın parçası bu istasyonda yetmiyor', metin: GIRDI }] }),
  ] });
  const yollar = (emirler: SmartesEmirDurumlariCevabi['emirler']) => ({
    'GET /uretim-emirleri': () => json(200, liste([PLANLI, BASLAMIS])),
    'GET /uretim-emirleri/bitenler': () => json(200, { satirlar: [BITMIS], sayfa: 1, sayfaBoyu: 50, toplam: 1 }),
    'GET /smartes/emir-durumlari': () => json(200, { emirler } satisfies SmartesEmirDurumlariCevabi),
  });
  const hucre = (no: string) => screen.getAllByRole('row').find((r) => within(r).queryByText(no))!.querySelector<HTMLElement>('td[data-baslik="Yazılamayan sayım"]');
  const TAM = `OP 40 · 281 adet · ${GIRDI}\nOP 50 · 2 hatalı · SmartES kullanıcısı eşlenmemiş: ORN-OP9. Eşleyin.`;
  const GOREN = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.smartes' as const] };

  it('ilk adımın adedi ve nedeni, "+1 adım"; ipucunda her adım tam nedeniyle; hücre o emre süzülmüş listeyi açar; takılı olmayan emirde boş', async () => {
    sunucuKur(GOREN, yollar([takili(1), { emirId: 2, devreye: null, toplam, adimlar: [adim(10, null)] }]));
    ac(ekran, '/uretim-emirleri');
    await waitFor(() => { expect(hucre('EM-1')?.textContent).toBe('OP 40 · 281 adet · Önceki adımın parçası bu istasyonda yetmiyor+1 adım'); });
    const bag = within(hucre('EM-1')!).getByRole('link');
    expect([bag.getAttribute('href'), bag.title]).toEqual(['/smartes/onay-bekleyenler?emir=1', TAM]);
    expect(within(hucre('EM-2')!).queryByRole('link')).toBeNull();
    expect(hucre('EM-2')?.textContent).toMatch(/^—/);
  });

  it('SmartES sayfasını göremeyen aynı metni bağlantısız görür', async () => {
    sunucuKur(OKUYUCU, yollar([takili(1)]));
    ac(ekran, '/uretim-emirleri');
    await waitFor(() => { expect(hucre('EM-1')?.textContent).toMatch(/^OP 40 · 281 adet/); });
    expect(within(hucre('EM-1')!).queryByRole('link')).toBeNull();
    expect(within(hucre('EM-1')!).getByTitle(/OP 50 · 2 hatalı/)).toBeTruthy();
  });

  it('hiçbir emirde yazılamayan yoksa sütun yoktur', async () => {
    const istekler = sunucuKur(GOREN, yollar([{ emirId: 1, devreye: null, toplam, adimlar: [adim(10, null)] }]));
    ac(ekran, '/uretim-emirleri');
    await waitFor(() => { expect(istekler.some((i) => i.yol.startsWith('/smartes/emir-durumlari'))).toBe(true); });
    await screen.findAllByText('SmartES yönetiyor');
    expect(screen.queryByRole('columnheader', { name: 'Yazılamayan sayım' })).toBeNull();
  });

  it('biten listede de görünür; SmartES sütunu orada yoktur', async () => {
    const istekler = sunucuKur(GOREN, yollar([takili(3)]));
    ac(ekran, '/uretim-emirleri?gorunum=bitenler');
    await waitFor(() => { expect(hucre('EM-3')?.textContent).toMatch(/^OP 40 · 281 adet/); });
    expect(screen.queryByRole('columnheader', { name: 'SmartES' })).toBeNull();
    expect(istekler.filter((i) => i.yol.startsWith('/smartes/emir-durumlari')).map((i) => i.yol)).toEqual(['/smartes/emir-durumlari?emir=3']);
  });

  it('telefonda "Ayrıntı"da ipucu yerine bütün adımlar tam nedeniyle yazar', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    sunucuKur(GOREN, yollar([takili(1)]));
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('Yazılamayan sayım');
    fireEvent.click(screen.getByRole('button', { name: 'Ayrıntı: EM-1' }));
    const bag = await screen.findByRole('link', { name: /OP 40/ });
    expect([...bag.children].map((x) => x.textContent)).toEqual(TAM.split('\n'));
  });

  it('CSV değeri bütün adımların adedi ve nedenidir; takılı olmayanda boş', () => {
    expect([yazilamayanCsv(takili(1)), yazilamayanCsv({ emirId: 2, devreye: null, toplam, adimlar: [] }), yazilamayanCsv(null)]).toEqual([TAM.replace('\n', ' | '), null, null]);
  });
});

// 4556, 5655: "SmartES'te eksik n" düğmesi; iş emri senkronu kapalıysa düğme yok, adresle de açılmaz.
describe("UretimEmirleri SmartES'te eksik görünümü (4556)", () => {
  const grup = (no: string): EksikEmirlerCevabi['gruplar'][number] => ({
    grup: no, yokSayildi: null, alinanEmir: null, takipNo: null, stok: 'ORN-STK-1', stokAdi: 'ORN mil', kart: null, adet: 10, termin: null, eksikler: ['kart-yok'], rota: null,
    istasyonlar: ['ORN-IST'], makineler: ['ORN-M01'], uretilen: 0, ilerleme: null, tahminiBitis: null, isEmriTarihi: null, ilkGorulme: null, sonGuncelleme: null, smartesProje: null, coreProje: null, projeBilgisi: null, acikEmirler: [],
    satirlar: [{ smartesId: 1, no: `${no}-1`, operasyon: 'ORN-TRN10', istasyon: 'ORN-IST', makine: 'ORN-M01', adet: 10, uretilen: 0, bitti: false, opNo: null, eksikler: ['kart-yok'] }],
  });
  const eksik = (durum: 'acik' | 'kapali', gruplar: EksikEmirlerCevabi['gruplar']) => () => json(200, {
    durum, toplam: gruplar.length, yokSayilan: 0, kumeler: [], sayfa: 1, sayfaBoyu: 25, gruplar,
  } satisfies EksikEmirlerCevabi);
  it('senkron açıkken düğme sayıyla görünür, grupları listeler; geri düğmesi listeye döner', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])), 'GET /smartes/eksik-emirler': eksik('acik', [grup('ORN-T1'), grup('ORN-T2')]) });
    ac(ekran, '/uretim-emirleri');
    fireEvent.click(await screen.findByRole('button', { name: 'SmartES’te eksik 2' }));
    expect(await screen.findByText('ORN-T1')).toBeTruthy();
    expect(screen.getAllByText('Kart bağlı değil').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'CORE’a al' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Üretim emirleri' }));
    expect(await screen.findByText('EM-1')).toBeTruthy();
  });
  it('senkron kapalıyken düğme yok; adresteki görünüm açık emirlere düşer', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])), 'GET /smartes/eksik-emirler': eksik('kapali', []) });
    ac(ekran, '/uretim-emirleri?gorunum=smartes');
    await screen.findByText('EM-1');
    expect(screen.queryByRole('button', { name: /SmartES’te eksik/ })).toBeNull();
    expect(screen.queryByRole('tab'), 'liste sekmesizdir').toBeNull();
  });
  // 4597: arama öteki listeler gibi adreste; görünüm açılınca adresteki arama sunucuya gider.
  it('adresteki ara SmartES eksik isteğine ara olarak gider', async () => {
    const istekler = sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])), 'GET /smartes/eksik-emirler': eksik('acik', [grup('ORN-T2')]) });
    ac(ekran, '/uretim-emirleri?gorunum=smartes&ara=ORN-T2');
    expect(await screen.findByText('ORN-T2')).toBeTruthy();
    await waitFor(() => { expect(istekler.some((i) => i.yol.startsWith('/smartes/eksik-emirler?') && i.yol.includes('ara=ORN-T2'))).toBe(true); });
    expect((screen.getByRole('searchbox', { name: 'SmartES emirlerinde ara' }) as HTMLInputElement).value).toBe('ORN-T2');
  });
});


describe('4626, 5655: adımların durumu emir satırında', () => {
  const adim = (opNo: number, sistemStatusu: string, elle: unknown = null) => ({
    isEmriId: opNo, opNo, ad: `Adım ${String(opNo)}`, durum: 'bekliyor', hedef: 10, yapilan: 0, yuzde: 0, sistemStatusu, elle, sablondanFark: 0, maddeler: [],
  });
  const MATRIS = {
    yazabilir: false,
    emirler: [{
      emirId: 1, emirNo: 'EM-1', urun: { kod: 'DNM-001', ad: 'Deneme mil' }, durum: 'planli', teslim: null, adet: 10, revizyon: null, sonGuncelleme: null,
      sonDurum: null,
      adimlar: [adim(10, 'bitti'), adim(20, 'baslayabilir', { statu: 'malzeme', not: null, kisiAdi: 'K', zaman: '2026-12-19T08:00:00+00:00' }), adim(30, 'onceki')],
    }],
  };
  const NOTLU = { ...PLANLI, sonDurum: { id: 4, metin: 'Malzeme pazartesi geliyor', etiket: null, kisiAdi: 'Deneme Planlamaci', zaman: '2026-12-19T08:00:00+00:00' } } satisfies IzlemeEmri;
  it('5765: alt parçalı emirde adımlar özeti işi parçası ve rotadaki numarasıyla söyler', async () => {
    const [emir] = MATRIS.emirler;
    const parcali = { ...MATRIS, emirler: [{ ...emir, adimlar: [{ ...adim(1010, 'bitti'), dal: { ad: 'K1', kaynakOpNo: 10 } }, { ...adim(1020, 'uretimde'), dal: { ad: 'K1', kaynakOpNo: 20 } }, adim(10, 'onceki')] }] };
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])), 'GET /adimli-emirler/adim-matrisi': () => json(200, parcali) });
    ac(ekran, '/uretim-emirleri');
    const satir = (await screen.findByText('EM-1')).closest('tr')!;
    await waitFor(() => { expect(satir.querySelector('td[data-sutun="adimDurumu"]')?.textContent).toBe('1 / 3 bitti, K1 OP 20 Üretimde'); });
    expect(within(satir).getByRole('button', { name: 'EM-1, K1 OP 20 Adım 1020 (iş 1020): Üretimde' })).toBeTruthy();
  });
  it('açık emir satırı her adımı durumuyla, altında biten sayısını ve sıradaki adımı, Son durum hücresi notu yazar; not listeden, adım matristen okunur', async () => {
    const istekler = sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([NOTLU])), 'GET /adimli-emirler/adim-matrisi': () => json(200, MATRIS) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    const satir = screen.getByText('EM-1').closest('tr')!;
    await waitFor(() => { expect(satir.querySelector('td[data-sutun="adimDurumu"]')?.textContent).toBe('1 / 3 bitti, OP 20 Malzeme'); });
    expect(within(satir).getAllByRole('button', { name: /^EM-1, OP/ }).map((d) => d.getAttribute('aria-label'))).toEqual([
      'EM-1, OP 10 Adım 10: Bitti', 'EM-1, OP 20 Adım 20: Malzeme bekliyor, elle yazıldı', 'EM-1, OP 30 Adım 30: Önceki adımı bekliyor',
    ]);
    expect(satir.querySelector('td[data-sutun="sonDurum"]')?.textContent).toMatch(/^Malzeme pazartesi geliyorDeneme Planlamaci · /);
    // Telefon kartında rozet ve not başlığın altında tam satırda durur (dar değer alanında rozet taşıyordu).
    expect(satir.querySelector('td[data-sutun="adimDurumu"]')?.classList.contains('tc-tablo-tam')).toBe(true);
    expect(satir.querySelector('td[data-sutun="sonDurum"]')?.classList.contains('tc-tablo-tam')).toBe(true);
    expect(istekler.filter((i) => i.yol === '/adimli-emirler/adim-matrisi')).toHaveLength(1);
  });
  // Sayfa izni (sayfa.uretim-emirleri) adımlı okumayı da verir; bu yol menüden açılmaz, yetki dalının iki kolu doğrudan sınanır.
  it('adımları okuyamayan kullanıcı: adım, hazırlık ve son durum sütunu, adım süzgeci ve toplu yazma yok; matris istenmez', async () => {
    const istekler = sunucuKur({ id: 11, ad: 'Deneme Yetkisiz', islemler: [] }, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])), 'GET /adimli-emirler/adim-matrisi': () => json(200, MATRIS) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('EM-1');
    const satir = screen.getByText('EM-1').closest('tr')!;
    for (const s of ['adimDurumu', 'hazirlik', 'sonDurum']) expect(satir.querySelector(`td[data-sutun="${s}"]`), s).toBeNull();
    expect(within(filtrePaneli()).queryByRole('group', { name: 'Adım' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Toplu seç' })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/adimli-emirler/adim-matrisi'))).toBe(false);
  });
  it('yalnız sayfa.adim-durumu izni olan kullanıcı adımları görür, durum yazamaz', async () => {
    sunucuKur({ id: 12, ad: 'Deneme Adim', islemler: ['sayfa.adim-durumu'] }, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])), 'GET /adimli-emirler/adim-matrisi': () => json(200, MATRIS) });
    ac(ekran, '/uretim-emirleri');
    expect(await screen.findByRole('button', { name: /^EM-1, OP 20/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Toplu seç' })).toBeNull();
  });
  it('adım süzgeci emri adımına göre süzer ve adreste durur; matris okunamazsa hücre bunu söyler, "adım yok" demez', async () => {
    const IKINCI = { ...PLANLI, id: 2, emirNo: 'EM-2' };
    const iki = { ...MATRIS, emirler: [...MATRIS.emirler, { ...MATRIS.emirler[0]!, emirId: 2, emirNo: 'EM-2', adimlar: [adim(10, 'bitti')] }] };
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI, IKINCI])), 'GET /adimli-emirler/adim-matrisi': () => json(200, iki) });
    const Adres = () => <p data-testid="adres">{useLocation().search}</p>;
    ac([{ yol: '/uretim-emirleri', ekran: () => <><UretimEmirleri /><Adres /></> }], '/uretim-emirleri');
    await screen.findByRole('button', { name: /^EM-1, OP 20/ });
    const adimSuzgeci = () => within(within(filtrePaneli()).getByRole('group', { name: 'Adım' }));
    expect(adimSuzgeci().getAllByRole('option').map((o) => o.textContent), 'yalnız listede geçen durumlar').toEqual(['Hepsi', 'Bitti', 'Malzeme bekliyor', 'Önceki adımı bekliyor']);
    fireEvent.click(adimSuzgeci().getByRole('checkbox', { name: 'Elle durumu olan adım' }));
    expect(screen.getByText('EM-1')).toBeTruthy();
    expect(screen.queryByText('EM-2')).toBeNull();
    expect(screen.getByTestId('adres').textContent).toBe('?adim-isareti=elle');
    fireEvent.change(adimSuzgeci().getByRole('combobox'), { target: { value: 'onceki' } });
    expect(screen.queryByText('EM-1'), 'iki süzgeç aynı adımda aranır').toBeNull();
    fireEvent.click(within(filtrePaneli()).getByRole('button', { name: 'Tümünü temizle' }));
    expect(screen.getByText('EM-2')).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('');
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, liste([PLANLI])), 'GET /adimli-emirler/adim-matrisi': () => json(503, { kod: 'MESGUL', mesaj: 'Adımlar okunamıyor.' }) });
    ac(ekran, '/uretim-emirleri');
    expect(await screen.findByText('Adımlar okunamıyor.')).toBeTruthy();
    expect(screen.getByText('EM-1').closest('tr')!.querySelector('td[data-sutun="adimDurumu"]')?.textContent).toBe('Okunamadı');
  });
});
