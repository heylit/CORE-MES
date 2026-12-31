import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ESKI_SURUM_ILETISI } from '#paylasilan/hata.ts';
import { YENILE_ILETISI } from '../../../ortak/arayuz/KayitHatasi.tsx';
import { taslakOku } from './AdimliForm.tsx';
import { lotAnahtari } from './aql.ts';
import { cizilsin, surumluSunucu, type SurumluSunucu } from './surumlu-sunucu-test-ortak.ts';
import { kmAc, kmBildirimDuzenle, kmKayitIslemi, tedarikciDuzenle, YONETICI, type SunucuSecenegi, type TestKayitlari } from './test-ortak.tsx';
import { KM_SORGU_ANAHTARI } from './veri.ts';

// Aynı kaydı iki kişi açar: ikinci Kaydet ilkinin yazdığını silmemelidir. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

function kur(gorunum: string, kayitlar: TestKayitlari, s: SurumluSunucu = surumluSunucu(kayitlar), secenek: SunucuSecenegi = {}) {
  const { istemci } = kmAc(gorunum, YONETICI, {}, { ...secenek, uc: s.uc });
  const yenilensin = async () => { await act(async () => { await istemci.invalidateQueries({ queryKey: KM_SORGU_ANAHTARI }); }); await cizilsin(); };
  return { s, yenilensin };
}
// Üst üste iki pencerede öndekinin düğmesi son çizilendir.
const kaydet = () => {
  for (let i = 0; i < 12 && screen.queryAllByRole('button', { name: /^Kaydet/ }).length === 0; i += 1) fireEvent.click(screen.getByRole('button', { name: /^İleri/ }));
  fireEvent.click(screen.getAllByRole('button', { name: /^Kaydet/ }).at(-1)!);
};
const basinca = async (s: SurumluSunucu, kol: string, n: number) => { kaydet(); await waitFor(() => { expect(s.yazmalar(kol)).toHaveLength(n); }); await cizilsin(); };
const satirDugmesi = async (metin: string, ad: RegExp) => { fireEvent.click(within((await screen.findAllByText(metin)).map((x) => x.closest('tr')).find((x) => x !== null)!).getByRole('button', { name: ad })); };
const formSecici = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Yeni kayıt' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Form doldur' }));
  return within(await screen.findByRole('dialog', { name: 'Form doldur' }));
};
const adimDugmesi = async (bolum: RegExp, ad: string) => { fireEvent.click(within(await screen.findByRole('region', { name: bolum })).getByRole('button', { name: ad })); };
const yeniMetin = (alan: RegExp, deger: string) => { fireEvent.change(screen.getByLabelText(alan), { target: { value: deger } }); };

interface Form { ad: string; gorunum: string; kol: string; kayit: { _id: string } & Record<string, unknown>; ek?: TestKayitlari; alan: RegExp; k: string; oteki: string; ac?: () => Promise<void> }
const DOF = { _id: 'c1', no: 'DOF-2026-0001', baslik: 'ORN sapma', acilis: '2026-10-01', termin: '2026-11-01', sorumlu: 'ORN kişi', durum: 'Açık', adim: 0 };
const NCR = { _id: 'n1', no: 'NCR-2026-0001', tarih: '2026-10-01', durum: 'Açık', parcaNo: 'ORN-P-1', tanim: 'ORN tanım' };
const VIR = { _id: 'v1', no: 'VIR-2026-0001', tarih: '2026-10-01', parcaNo: 'ORN-P-1', durum: 'Taslak', ncrRef: 'n1', hazirlayan: 'ORN kişi', etkilenen: 1 };
const FRM = { _id: 'f1', kod: 'KF-08', ad: 'ORN liste', rev: '00', tarih: '2026-10-01', dolduran: 'ORN Dolduran', dsl: '# Bölüm\n? Madde', liste: { '0_0': 'Evet' }, durum: 'Taslak' };
const TPL = { _id: 't1', kod: 'KF-08', ad: 'ORN liste', rev: '01', yurur: '2026-10-01', dsl: '# Bölüm\n? Madde' };

const FORMLAR: Form[] = [
  { ad: 'uygunsuzluk', gorunum: 'uygunsuzluklar?ac=n1', kol: 'ncr', kayit: NCR, alan: /^Parça no/, k: 'parcaNo', oteki: 'mrbGerekce', ac: kmBildirimDuzenle },
  { ad: 'DÖF', gorunum: 'uygunsuzluklar?ac=c1', kol: 'capa', kayit: DOF, alan: /^Problem başlığı/, k: 'baslik', oteki: 'kokNeden', ac: () => adimDugmesi(/^DÖF/, 'DÖF formunu aç') },
  { ad: 'VIR', gorunum: 'uygunsuzluklar?ac=v1', kol: 'vir', kayit: VIR, ek: { ncr: [NCR] }, alan: /^Parça no/, k: 'parcaNo', oteki: 'proje', ac: () => adimDugmesi(/^Müşteri onayı/, 'Talep formunu aç') },
  { ad: 'muayene', gorunum: 'muayeneler?ac=i1', kol: 'insp', kayit: { _id: 'i1', no: 'MUA-2026-0001', tarih: '2026-10-01', tur: 'Final', parcaNo: 'ORN-P-1', rev: 'A', muayeneci: 'ORN', sonuc: 'Devam ediyor', chars: [{ balon: '1', ad: 'ORN görünüş', tip: 'Nitel', olcum: 'Uygun' }] }, alan: /^Parça no/, k: 'parcaNo', oteki: 'lot' },
  { ad: 'lot', gorunum: 'lot-kabul?ac=l1', kol: 'lot', kayit: { _id: 'l1', no: 'LOT-2026-0001', tarih: '2026-10-01', parcaNo: 'ORN-P-1', N: 100, seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5', bKr: 0, bMj: 0, bMn: 0, muayeneci: 'ORN' }, alan: /^Parça no/, k: 'parcaNo', oteki: 'not' },
  { ad: 'tedarikçi', gorunum: 'tedarikciler?ac=s1', kol: 'sup', kayit: { _id: 's1', kod: 'ORN-T1', ad: 'ORN firma', onay: 'Onaylı' }, alan: /^Firma adı/, k: 'ad', oteki: 'irtibat', ac: () => tedarikciDuzenle('ORN firma', true) },
  { ad: 'form kaydı', gorunum: 'kayitlar?ac=f1', kol: 'frm', kayit: FRM, alan: /^Alan \/ bölüm/, k: 'bolum', oteki: 'emir', ac: () => kmKayitIslemi('Düzenle') },
  { ad: 'form tasarımı', gorunum: 'kayitlar', kol: 'tpl', kayit: TPL, alan: /^Form adı/, k: 'ad', oteki: 'ne', ac: async () => {
    fireEvent.click(within((await formSecici()).getByText('KF-08').closest('li')!).getByRole('button', { name: /işlemleri$/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Formu düzenle' }));
  } },
  { ad: 'parça', gorunum: 'parcalar', kol: 'parca', kayit: { _id: 'p-ORN-P-1', parcaNo: 'ORN-P-1', sinif: '', not: '' }, alan: /^Not/, k: 'not', oteki: 'sinif', ac: async () => {
    fireEvent.click(await screen.findByRole('row', { name: /ORN-P-1/ }));
    fireEvent.click(await screen.findByRole('button', { name: /diğer işlemler/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Parça bilgisini düzenle' }));
  } },
  { ad: 'bayrak', gorunum: 'kutuphane', kol: 'bayrak', kayit: { _id: 'b1', metin: 'ORN1', sekil: 'altıgen', sinif: 'Kritik', kanal: '' }, alan: /^Anlamı/, k: 'anlam', oteki: 'ozel', ac: () => satirDugmesi('ORN1', /Düzenle/) },
];
const BASKASI: Record<string, string> = { sinif: 'Kritik', ozel: 'KC' };

describe.each(FORMLAR)('$ad formu açıkken kaydı başkası değiştirir', (f) => {
  const deger = BASKASI[f.oteki] ?? 'ORN başkası';
  const ac = async () => {
    const e = kur(f.gorunum, { ...f.ek, [f.kol]: [f.kayit] });
    await f.ac?.();
    await screen.findByLabelText(f.alan);
    const acilis = e.s.surum(f.kol, f.kayit._id);
    yeniMetin(f.alan, 'ORN yazılan');
    e.s.baskasiYazar(f.kol, f.kayit._id, { [f.oteki]: deger });
    return { ...e, acilis };
  };

  it('K1, K2: ekran arkada yenilenir; Kaydet her basışta açılıştaki sürümle gider ve reddedilir, yazılan durur', async () => {
    const { s, yenilensin, acilis } = await ac();
    await yenilensin();
    await basinca(s, f.kol, 1);
    expect(await screen.findByText(YENILE_ILETISI)).toBeTruthy();
    await yenilensin();
    await basinca(s, f.kol, 2);
    expect(s.yazmalar(f.kol).map((x) => [x.surum, x.durum])).toEqual([[acilis, 409], [acilis, 409]]);
    expect(s.govde(f.kol, f.kayit._id)?.[f.oteki]).toBe(deger);
    expect(s.yazmalar('iz')).toEqual([]);
  });

  it('K3, K4: yenilenmeden Kaydet reddedilir, "Kaydı yenile" çıkar; yenilenen formda yeniden yazılan ve ötekinin yazdığı birlikte kaydolur', async () => {
    const { s } = await ac();
    await basinca(s, f.kol, 1);
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    // Yenilenen form ilk adımdan başlar; kişinin yazdığı gitmiştir.
    expect(((await screen.findByLabelText(f.alan)) as HTMLInputElement).value).toBe(String(f.kayit[f.k] ?? ''));
    expect(screen.queryByText(YENILE_ILETISI)).toBeNull();
    yeniMetin(f.alan, 'ORN ikinci');
    await basinca(s, f.kol, 2);
    expect(s.yazmalar(f.kol).map((x) => x.durum)).toEqual([409, 200]);
    expect(s.govde(f.kol, f.kayit._id)).toMatchObject({ [f.oteki]: deger, [f.k]: 'ORN ikinci' });
    for (const x of s.istekler) expect(Object.keys(x.govde)).not.toContain('_surum');
  });
});

const kapananKayit = { ...FRM, durum: 'Onay bekliyor' };
const pencerede = async (ad: string | RegExp) => within(await screen.findByRole('dialog', { name: ad }));

describe('Pencere açıkken kayıt değişir', () => {
  it.each([
    ['form onayı', 'Onay bekliyor', async () => { fireEvent.click(await screen.findByRole('button', { name: 'Onayla' })); }, 'KF-08 onayı', 'Kaydet'],
    ['onayı geri al', 'Onaylandı', () => kmKayitIslemi('Onayı geri al'), 'KF-08 onayını geri al', 'Onayı geri al'],
    ['silme', 'Taslak', () => kmKayitIslemi('Sil'), 'Kaydı sil', 'Sil'],
  ])('K6, K7 %s: yazılmaz, söylenir, pencere kapanır', async (_ad, durum, ac, baslik, onay) => {
    const { s, yenilensin } = kur('kayitlar?ac=f1', { frm: [{ ...kapananKayit, durum }] });
    await ac();
    const p = await pencerede(baslik);
    s.baskasiYazar('frm', 'f1', { bolum: 'ORN başka bölüm' });
    await yenilensin();
    fireEvent.click(p.getByRole('button', { name: onay }));
    expect(await screen.findByText(ESKI_SURUM_ILETISI)).toBeTruthy();
    expect(s.yazmalar('frm').map((x) => x.durum)).toEqual([409]);
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: baslik })).toBeNull(); });
    expect(s.govde('frm', 'f1')).toMatchObject({ durum, bolum: 'ORN başka bölüm' });
  });

  it('tedarikçi formu açıkken kaydı başkası siler: yazılan durur, Kaydet reddedilir', async () => {
    const { s, yenilensin } = kur('tedarikciler', { sup: [{ _id: 's1', kod: 'ORN-T1', ad: 'ORN firma' }] });
    await tedarikciDuzenle('ORN firma');
    await screen.findByLabelText(/^Firma adı/);
    yeniMetin(/^Firma adı/, 'ORN yazılan');
    s.baskasiSiler('sup', 's1');
    await yenilensin();
    expect((screen.getByLabelText(/^Firma adı/) as HTMLInputElement).value).toBe('ORN yazılan');
    await basinca(s, 'sup', 1);
    expect(s.yazmalar('sup').map((x) => x.durum)).toEqual([409]);
    expect((screen.getByLabelText(/^Firma adı/) as HTMLInputElement).value).toBe('ORN yazılan');
    expect(s.govde('sup', 's1')).toBeNull();
  });

  it('K6 pencereden onaya gönderme: ekran eskiyse yazılmaz; güncel kayıt gelince geçer, ötekinin yazdığı durur', async () => {
    const { s } = kur('kayitlar?ac=f1', { frm: [{ ...FRM }] });
    const gonder = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Onaya gönder' })); };
    await screen.findByRole('button', { name: 'Onaya gönder' });
    s.baskasiYazar('frm', 'f1', { bolum: 'ORN başka bölüm' });
    await gonder();
    expect(await screen.findByText(ESKI_SURUM_ILETISI)).toBeTruthy();
    expect(s.govde('frm', 'f1')?.durum).toBe('Taslak');
    await cizilsin();
    await gonder();
    await waitFor(() => { expect(s.govde('frm', 'f1')).toMatchObject({ durum: 'Onay bekliyor', bolum: 'ORN başka bölüm' }); });
  });

  it('K21 denetimden gelen DÖF kapanmaz; pencere güncel kaydı gösterir, onu görerek yeniden kapatılır', async () => {
    const bulgu = { ...DOF, adim: 8, kokNeden: 'ORN neden', aksiyon: 'ORN faaliyet', etkinlik: 'Etkin', etkinlikKanit: 'ORN kanıt', kaynak: 'denetim-hazirlik', kaynakAnahtari: 'DNT-2030-004|12' };
    const s = surumluSunucu({ capa: [bulgu] });
    const kullanici = { ...YONETICI, kullanici: { ...YONETICI.kullanici, islemler: [...YONETICI.kullanici.islemler, 'kalite-merkezi.denetim-dofu-kapat' as const] } };
    kmAc('uygunsuzluklar?ac=c1', kullanici, {}, { uc: s.uc });
    await adimDugmesi(/^DÖF/, "DÖF'ü kapat");
    const p = await pencerede(/kapatılsın mı/);
    s.baskasiYazar('capa', 'c1', { kokNeden: 'ORN yeni neden' });
    fireEvent.click(p.getByRole('button', { name: "DÖF'ü kapat" }));
    expect(await (await pencerede(/kapatılsın mı/)).findByText('ORN yeni neden')).toBeTruthy();
    expect(screen.getAllByText(ESKI_SURUM_ILETISI).length).toBeGreaterThan(0);
    expect(s.govde('capa', 'c1')?.durum).toBe('Açık');
    fireEvent.click((await pencerede(/kapatılsın mı/)).getByRole('button', { name: "DÖF'ü kapat" }));
    await waitFor(() => { expect(s.yazmalar('capa').map((x) => x.durum)).toEqual([409, 200]); });
  });

});

describe('K8 DÖF adımları art arda işaretlenir', () => {
  const adim = async () => within(await screen.findByRole('region', { name: /^DÖF/ }));
  const isaretle = async (...nolar: number[]) => { for (const n of nolar) fireEvent.click((await adim()).getByRole('button', { name: new RegExp(`^${String(n)} `) })); };

  it('üç işaret tek Kaydet ile gider', async () => {
    const { s } = kur('uygunsuzluklar?ac=c1', { capa: [DOF] });
    await isaretle(1, 2, 3);
    expect(s.yazmalar('capa')).toEqual([]);
    fireEvent.click((await adim()).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar('capa').map((x) => [x.durum, x.govde.adim])).toEqual([[200, 3]]); });
  });

  it.each([false, true])('arada başkası yazdıysa ezilmez, yeniden basınca da kendiliğinden geçmez (akış yenilendi: %s)', async (yenilendi) => {
    const { s, yenilensin } = kur('uygunsuzluklar?ac=c1', { capa: [DOF] });
    await isaretle(1, 2);
    s.baskasiYazar('capa', 'c1', { kokNeden: 'ORN başkası', adim: 5 });
    if (yenilendi) await yenilensin();
    for (const n of [1, 2]) {
      fireEvent.click((await adim()).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => { expect(s.yazmalar('capa')).toHaveLength(n); });
      await cizilsin();
    }
    expect(s.yazmalar('capa').map((x) => x.durum)).toEqual([409, 409]);
    expect(s.govde('capa', 'c1')).toMatchObject({ adim: 5, kokNeden: 'ORN başkası' });
  });
});

describe('K9 iki kayıt yazan form yarım kalır', () => {
  const dofAc = async () => {
    const e = kur('uygunsuzluklar?ac=n1', { ncr: [NCR] });
    await kmKayitIslemi('DÖF aç');
    fireEvent.change(await screen.findByLabelText(/Sorumlu/), { target: { value: 'ORN kişi' } });
    return { ...e, kol: 'capa', bekle: { durum: 'DÖF açıldı' } };
  };
  const virAc = async () => {
    const e = kur('uygunsuzluklar?ac=v1', { ncr: [NCR], vir: [{ ...VIR, musteriYetkili: 'ORN yetkili', musteriOnayTarihi: '2026-10-05', musteriKarari: 'Onaylandı (olduğu gibi kullan)' }] });
    await adimDugmesi(/^Müşteri onayı/, 'Talep formunu aç');
    await screen.findByLabelText(/^Parça no/);
    return { ...e, kol: 'vir', bekle: { mrb: 'Olduğu gibi kullan (müşteri onaylı)' } };
  };

  const FORMU: Record<string, RegExp> = { capa: /^DÖF \/ 8D aç/, vir: /^VIR-2026-0001/ };

  it.each([['DÖF', dofAc], ['VIR', virAc]])('%s: uygunsuzluk yazılamadı, arada başkası onu değiştirdi; yeniden Kaydet güncel uygunsuzluğa yazar, kayıt bir kez açılır', async (_ad, ac) => {
    const { s, yenilensin, kol } = await ac();
    s.bozuk = 'ncr';
    kaydet();
    await waitFor(() => { expect(s.yazmalar('ncr')).toHaveLength(1); });
    await cizilsin();
    s.bozuk = null;
    s.baskasiYazar('ncr', 'n1', { mrbGerekce: '', tanim: 'ORN başkasının tanımı' });
    await yenilensin();
    kaydet();
    await waitFor(() => { expect(s.yazmalar('ncr')).toHaveLength(2); });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: FORMU[kol]! })).toBeNull(); });
    expect(s.yazmalar('ncr').map((x) => x.durum)).toEqual([500, 200]);
    expect(s.yazmalar(kol).map((x) => x.durum)).toEqual([200, 200]);
    expect(s.kimlikler(kol)).toHaveLength(1);
    expect(s.govde('ncr', 'n1')?.tanim).toBe('ORN başkasının tanımı');
    expect(s.govde('ncr', 'n1')?.durum).not.toBe('Açık');
  });

  it('DÖF: uygunsuzluk ekran yenilenmeden değiştiyse ezilmez, söylenir', async () => {
    const { s } = await dofAc();
    s.baskasiYazar('ncr', 'n1', { tanim: 'ORN başkasının tanımı' });
    kaydet();
    expect(await screen.findByText(/DÖF kaydedildi ama NCR-2026-0001 güncellenemedi/)).toBeTruthy();
    expect(s.govde('ncr', 'n1')).toMatchObject({ durum: 'Açık', tanim: 'ORN başkasının tanımı' });
    kaydet();
    await waitFor(() => { expect(s.govde('ncr', 'n1')).toMatchObject({ durum: 'DÖF açıldı', tanim: 'ORN başkasının tanımı' }); });
    expect(s.kimlikler('capa')).toHaveLength(1);
  });
});

describe('Sürüm kaydın içeriği değildir', () => {
  it('K15 tedarikçi: listenin hesapladığı alanlar kayda yazılmaz', async () => {
    const kayit = { _id: 's1', kod: 'ORN-T1', ad: 'ORN firma', onay: 'Onaylı' };
    const { s } = kur('tedarikciler', { sup: [kayit], ncr: [{ ...NCR, tedarikci: 's1' }] });
    await tedarikciDuzenle('ORN firma');
    fireEvent.change(await screen.findByLabelText(/^Firma adı/), { target: { value: 'ORN yeni ad' } });
    kaydet();
    await waitFor(() => { expect(s.yazmalar('sup')).toHaveLength(1); });
    const formdakiler = Object.keys(s.yazmalar('sup')[0]!.govde);
    for (const k of ['risk', 'ncrSayisi', 'puan', 'nedenler', '_surum']) expect(formdakiler).not.toContain(k);
    expect(s.govde('sup', 's1')?.ad).toBe('ORN yeni ad');
  });
});

describe('K18 kaydın cevabı kaybolur', () => {
  const kaynak = (kol: string, govde: Record<string, unknown>) => (kol === 'ncr' && !govde.kirmiziSayilan ? { kirmiziSayilan: ['ORN-L1'] } : {});
  const bildirilir = () => { fireEvent.click(screen.getByRole('button', { name: 'Bildir' })); };
  const yeniNcr = async () => {
    const s = surumluSunucu({}, kaynak);
    const e = kur('uygunsuzluklar', {}, s);
    fireEvent.click(await screen.findByRole('button', { name: 'Uygunsuzluk bildir' }));
    fireEvent.change(await screen.findByLabelText(/^Parça no/), { target: { value: 'ORN-P-1' } });
    fireEvent.change(screen.getByLabelText(/^Hata tipi/), { target: { value: 'Boyutsal' } });
    fireEvent.change(screen.getByLabelText(/^Ne gördünüz/), { target: { value: 'ORN tanım' } });
    s.kaybolacak = 1;
    bildirilir();
    await screen.findByText(/Sunucuya şu an ulaşılamıyor/);
    return e;
  };

  it.each([false, true])('yeni uygunsuzluk yeniden Bildir ile tamamlanır, tek kayıt ve tek numara kalır (akış yenilendi: %s)', async (yenilendi) => {
    const { s, yenilensin } = await yeniNcr();
    if (yenilendi) await yenilensin();
    bildirilir();
    expect(await screen.findByText(/^NCR-.* açıldı$/)).toBeTruthy();
    expect(s.kimlikler('ncr')).toHaveLength(1);
    expect(s.yazmalar('ncr')).toHaveLength(1);
    expect(s.govde('ncr', s.kimlikler('ncr')[0]!)?.no).toMatch(/-0001$/);
    expect(s.yazmalar('iz')).toEqual([]);
  });

  it.each([false, true])('arada kişi bir alan daha yazdıysa son yazdığı kaydolur, sunucunun eklediği alan durur (akış yenilendi: %s)', async (yenilendi) => {
    const { s, yenilensin } = await yeniNcr();
    if (yenilendi) await yenilensin();
    fireEvent.change(screen.getByLabelText(/^Proje/), { target: { value: 'ORN sonradan' } });
    bildirilir();
    expect(await screen.findByText(/^NCR-.* açıldı$/)).toBeTruthy();
    expect(s.kimlikler('ncr')).toHaveLength(1);
    expect(s.govde('ncr', s.kimlikler('ncr')[0]!)).toMatchObject({ proje: 'ORN sonradan', kirmiziSayilan: ['ORN-L1'] });
    expect(s.yazmalar('ncr').at(-1)!.govde.kirmiziSayilan).toEqual(['ORN-L1']);
  });

  it('arada başkası değiştirdiyse ezilmez', async () => {
    const { s, yenilensin } = await yeniNcr();
    s.baskasiYazar('ncr', s.kimlikler('ncr')[0]!, { mrbGerekce: 'ORN başkası' });
    await yenilensin();
    bildirilir();
    expect(await screen.findByRole('button', { name: 'Kaydı yenile' })).toBeTruthy();
    expect(s.govde('ncr', s.kimlikler('ncr')[0]!)?.mrbGerekce).toBe('ORN başkası');
  });

  it('"Kaydı yenile" bırakılan yeni kaydın saklı taslağını da siler; kaydın kendisi açılır', async () => {
    const { s, yenilensin } = await yeniNcr();
    await waitFor(() => { expect(taslakOku('ncr')?.d.parcaNo).toBe('ORN-P-1'); }, { timeout: 3000 });
    s.baskasiYazar('ncr', s.kimlikler('ncr')[0]!, { mrbGerekce: 'ORN başkası' });
    await yenilensin();
    bildirilir();
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    await cizilsin(700);
    expect(taslakOku('ncr')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Uygunsuzluk bildir' })).toBeNull();
    expect(await screen.findByRole('region', { name: 'Ürün kararı' })).toBeTruthy();
  });

  // Kaybolan ilk kayıt akışla gelmişken form onu başkasının kaydı sayarsa kişi kaydı hiç bitiremez ya da sonuç değişir.
  const yeniden = async (e: ReturnType<typeof kur>, kol: string) => {
    e.s.kaybolacak = 1;
    kaydet();
    await screen.findByText(/Sunucuya şu an ulaşılamıyor/);
    await e.yenilensin();
    kaydet();
  };

  it('yeni lot: yeniden Kaydet tek kayıtla biter, kendi ret sonucu sıkılığını değiştirmez', async () => {
    const e = kur('lot-kabul', { lot: [{ _id: 'l1', no: 'LOT-2026-0001', tarih: '2026-10-01', parcaNo: 'ORN-P-1', tedarikci: '', anahtar: lotAnahtari('ORN-P-1', ''), karar: 'Ret', N: 100 }] });
    fireEvent.click(await screen.findByRole('button', { name: /^Lot kabul kaydı/ }));
    yeniMetin(/^Parça no/, 'ORN-P-1');
    fireEvent.change((await screen.findByRole('dialog')).querySelector('input[type="number"], input[inputmode]')!, { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: /^İleri/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^İleri/ }));
    for (const alan of [/^Bulunan kritik/, /^Bulunan majör/, /^Bulunan minör/]) yeniMetin(alan, '9');
    yeniMetin(/^Muayeneci/, 'ORN kişi');
    await yeniden(e, 'lot');
    await waitFor(() => { expect(screen.queryByText(/Sunucuya şu an ulaşılamıyor/)).toBeNull(); });
    await cizilsin();
    expect(e.s.kimlikler('lot')).toHaveLength(2);
    const yeni = e.s.govde('lot', e.s.kimlikler('lot').find((x) => x !== 'l1')!);
    expect(yeni).toMatchObject({ siddet: 'Normal', karar: 'Ret' });
    expect(new Set(e.s.yazmalar('lot').map((x) => x.govde.siddet))).toEqual(new Set(['Normal']));
  });

  it('yeni form tasarımı: yeniden Kaydet kendi doküman numarasına takılmaz, tek kayıtla biter', async () => {
    const e = kur('kayitlar', {});
    fireEvent.click((await formSecici()).getByRole('button', { name: /Yeni form tasarla/ }));
    yeniMetin(/^Doküman no/, 'ORN-KF-90');
    yeniMetin(/^Form adı/, 'ORN form');
    yeniMetin(/^Form içeriği/, '# Bölüm\n? Madde');
    await yeniden(e, 'tpl');
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(e.s.kimlikler('tpl')).toHaveLength(1);
  });

  it('yeni parça: yeniden Kaydet "zaten kayıtlı" demez, tek kayıtla biter', async () => {
    const s = surumluSunucu({});
    const e = kur('parcalar', {}, s, { parcalar: [{ malzemeNo: 41, kod: 'ORN-P-3', ad: 'ORN parça', aktif: true }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni parça, resim ya da PPAP dosyası' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Parça ekle' }));
    fireEvent.click(await screen.findByRole('button', { name: /Kart seç/ }));
    const secici = await pencerede('Malzeme kartı seç');
    fireEvent.change(secici.getByLabelText('Kart ara'), { target: { value: 'orn' } });
    fireEvent.click(await secici.findByText('ORN-P-3'));
    await screen.findAllByText('ORN parça');
    await yeniden(e, 'parca');
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(s.kimlikler('parca')).toHaveLength(1);
  });

  it('var olan kaydın kaybolan değişikliği de kişinin kendi yazdığı sayılır', async () => {
    const { s, yenilensin } = kur('uygunsuzluklar?ac=n1', { ncr: [NCR] });
    await kmBildirimDuzenle();
    fireEvent.change(await screen.findByLabelText(/^Parça no/), { target: { value: 'ORN-P-2' } });
    s.kaybolacak = 1;
    kaydet();
    await screen.findByText(/Sunucuya şu an ulaşılamıyor/);
    await yenilensin();
    kaydet();
    expect(await screen.findByText('Uygunsuzluk güncellendi')).toBeTruthy();
    expect(s.govde('ncr', 'n1')?.parcaNo).toBe('ORN-P-2');
  });
});

describe('K20 onayı geri alınan form', () => {
  it('ekran "Taslak" gösterir; düzenlenip kaydedilir', async () => {
    const { s, yenilensin } = kur('kayitlar?ac=f1', { frm: [{ ...FRM, durum: 'Onaylandı' }] });
    await kmKayitIslemi('Onayı geri al');
    fireEvent.click((await pencerede('KF-08 onayını geri al')).getByRole('button', { name: 'Onayı geri al' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'KF-08 onayını geri al' })).toBeNull(); });
    await yenilensin();
    expect(screen.getAllByText('Taslak').length).toBeGreaterThan(0);
    await kmKayitIslemi('Düzenle');
    fireEvent.change(await screen.findByLabelText(/^Alan \/ bölüm/), { target: { value: 'ORN bölüm' } });
    kaydet();
    await waitFor(() => { expect(s.govde('frm', 'f1')).toMatchObject({ durum: 'Onay bekliyor', bolum: 'ORN bölüm' }); });
  });

  it('onaylayanın adı, sunucu yazar yazmaz kendi ekranında görünür', async () => {
    const s = surumluSunucu({ frm: [kapananKayit] }, (_k, g) => (g.durum === 'Onaylandı' ? { onaylayan: 'ORN Onaylayan' } : {}));
    kur('kayitlar?ac=f1', {}, s);
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    fireEvent.click((await pencerede('KF-08 onayı')).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('ORN Onaylayan')).toBeTruthy();
  });
});
