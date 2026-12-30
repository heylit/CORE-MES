import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmHataliIncelemeCevabi, KmHataliSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { reworkGonderDugmesiniKur, type ReworkParcasi } from '../../../../ortak/arayuz/rework-gonder-yuvasi.tsx';
import { kirliAdlar } from '../../../../ortak/rota/ayrilma-uyarisi.tsx';
import type { ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import { cihazYazicisiKaydet } from '../../../etiket-merkezi/disari.ts';
import { kmAc, kmAdresi, MUAYENECI, MUHENDIS, type TestKayitlari, type TestKullanicisi } from '../test-ortak.tsx';
import { yerCumlesi, yerMetni } from './yer.ts';
import { adsizOlcumVar, incelemeGovdesi, olcumSatirlari } from './ortak.ts';

const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

// Kayıtlar ve adlar sentetiktir.
const HATALI: KmHataliSatiri = {
  id: 5, uretimEmri: { id: 7, emirNo: 'UE-0007', parcaNo: 'DNM-01', parcaAd: 'Deneme mili' }, isEmri: { id: 70, opNo: 20, ad: 'Tornalama' },
  hedefEmir: { id: 8, emirNo: 'UE-0007-K1' }, kaliteIsEmriId: 80, reworkIsEmriId: 81, hurdaNedeni: { id: 3, kod: 'TK', ad: 'Takım kırılması' },
  adet: 2, aciklama: 'uç kırıldı', kisi: { id: 9, ad: 'Deneme Operatör' }, makine: { id: 4, kod: 'CNC-04', ad: 'Torna' }, zaman: '2026-03-03T08:00:00.000Z',
  karar: null, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false, inceleniyor: false,
  lot: { karantina: 'UL-2600001-H', dogan: null, kaynak: 'UL-2600001' },
};
const YEDI: KmHataliSatiri = { ...HATALI, id: 6, uretimEmri: { ...HATALI.uretimEmri, emirNo: 'UE-0008' }, lot: { karantina: null, dogan: null, kaynak: null }, inceleniyor: true };
const KARARLI: KmHataliSatiri = {
  ...HATALI, id: 9, uretimEmri: { ...HATALI.uretimEmri, emirNo: 'UE-0009' }, karar: 'hurda', kararKisi: { id: 2, ad: 'Deneme Kalite' }, kararZamani: '2026-03-03T09:00:00.000Z',
  kararNotu: 'Kurtarılamaz', ncrKimlik: 'ncr-9', inceleniyor: true,
};
const ONERI: ReworkOnerisi = {
  id: 31, hataliKaydiId: 5, surum: 2, durum: 'bekliyor', ciddiyet: 'Minör', not: 'ORN çapak', sartnameId: null, operasyonTipiId: 61, aciklama: null, oneren: { id: 2, ad: 'Deneme Kalite' },
  onerildi: '2026-03-04T06:00:00.000Z', onayaDustu: '2026-03-04T06:00:00.000Z', kapanis: null,
};
const GERI: ReworkOnerisi = { ...ONERI, id: 30, surum: 1, durum: 'geri_verildi', kapanis: { kisi: { id: 4, ad: 'Deneme Planlama' }, zaman: '2026-03-04T05:30:00.000Z', neden: 'ORN makine arızalı' } };
const SECENEKLER = { operasyonlar: [{ id: 61, ad: 'FRZ Freze' }, { id: 62, ad: 'TES Tesviye' }], sablonlar: [{ id: 71, ad: 'ORN-TKR Deneme tamiri' }] };
const PAY = { adet: 1, opNo: 10, gelmedi: false, neden: 'terminal kapalıydı', nedenYok: null };
const YOK_BENZER = { kayit: 0, adet: 0, sonZaman: null };
const formu = (k: KmHataliSatiri, ek: Partial<KmHataliIncelemeCevabi> = {}): KmHataliIncelemeCevabi => {
  const { inceleniyor: _i, ...kayit } = k;
  return {
    kayit, saglam: { lotNo: 'UL-2600001-A', adet: 8 }, hazirOlculer: [{ ad: 'Dış çap', deger: '20 h7', alt: null, ust: null }, { ad: 'Boy', deger: '85 ±0,1', alt: '84.9', ust: '85.1' }],
    benzer: { parcaOperasyon: { kayit: 3, adet: 7, sonZaman: '2026-02-20T08:00:00.000Z' }, makineNeden: YOK_BENZER }, incelemeler: [], ncrNo: null, kurulKipleri: { rework: 'uyar', kabul: 'uyar', sartli_kabul: 'uyar', hurda: 'uyar', red: 'uyar' }, ...ek,
  };
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Secenek { liste?: KmHataliSatiri[]; kararlilar?: KmHataliSatiri[]; form?: Partial<Record<number, KmHataliIncelemeCevabi>>; kayitlar?: TestKayitlari; gorunum?: string; incelemeDurumu?: number; oneriCevabi?: () => Response }
function ac(k: TestKullanicisi = MUHENDIS, o: Secenek = {}) {
  const s = kmAc(o.gorunum ?? 'hatali-parcalar', k, o.kayitlar ?? {});
  const asil = s.fetch.getMockImplementation();
  const formlar = new Map([HATALI, YEDI, KARARLI].map((x) => [x.id, o.form?.[x.id] ?? formu(x)]));
  const ekler = { yaz: (id: number, f: KmHataliIncelemeCevabi) => { formlar.set(id, f); } };
  s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    const kararsiz = (x: KmHataliSatiri) => formlar.get(x.id)?.kayit.karar == null;
    if (yol === '/kalite-merkezi/hatali/bekleyenler') return json(200, { kayitlar: (o.liste ?? [HATALI, YEDI]).filter(kararsiz) });
    if (yol === '/kalite-merkezi/hatali/kararlilar') return json(200, { kayitlar: o.kararlilar ?? [KARARLI] });
    if (yol.startsWith('/rework-onerileri/')) { s.yazmalar.push({ yol, govde: JSON.parse(String(istek?.body)) }); return o.oneriCevabi?.() ?? json(200, { oneri: ONERI }); }
    const m = /^\/kalite-merkezi\/hatali\/(\d+)(?:\/(inceleme|karar))?$/.exec(yol);
    const f = m ? formlar.get(Number(m[1])) : undefined;
    if (!m || !f) return asil ? asil(adres, istek) : json(404, {});
    if (m[2] === undefined) return json(200, f);
    const govde = JSON.parse(String(istek?.body)) as Record<string, unknown>;
    s.yazmalar.push({ yol, govde });
    if (m[2] === 'inceleme') {
      if (o.incelemeDurumu) return json(o.incelemeDurumu, { mesaj: 'Bu inceleme az önce başka bir ekrandan kaydedildi; formu yenileyin.' });
      const { beklenenSira, ...yazilan } = govde as { beklenenSira: number } & Omit<KmHataliIncelemeCevabi['incelemeler'][number], 'sira' | 'kisiAd' | 'zaman'>;
      const yeni = { ...f, incelemeler: [...f.incelemeler, { ...yazilan, sira: beklenenSira + 1, kisiAd: 'Deneme Kişi', zaman: '2026-03-04T07:00:00.000Z' }] };
      formlar.set(Number(m[1]), yeni);
      return json(200, yeni);
    }
    const yeni = { ...f, ncrNo: 'NCR-2026-0007', kayit: { ...f.kayit, karar: govde.karar as KmHataliSatiri['karar'], ncrKimlik: String(govde.ncrKimlik), kararZamani: '2026-03-04T07:00:00.000Z', kararKisi: { id: 1, ad: 'Deneme Kişi' } } };
    formlar.set(Number(m[1]), yeni);
    return json(200, { kayit: yeni.kayit, uyari: null, ncrNo: yeni.ncrNo, kurul: null });
  });
  return { ...s, ...ekler };
}
const satir = async (emirNo: string) => (await screen.findByText(emirNo)).closest('tr')!;
async function formuAc(emirNo = 'UE-0007') {
  fireEvent.click(within(await satir(emirNo)).getByRole('button', { name: 'İncele' }));
  await screen.findByRole('heading', { name: 'Hatalı Parça İnceleme Formu' });
}
const sec = (etiket: RegExp | string, deger: string) => { fireEvent.change(screen.getByLabelText(etiket), { target: { value: deger } }); };
const kararSec = (ad: RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
async function kararYaz() {
  fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kararı yaz' })).getByRole('button', { name: 'Kararı yaz' }));
}
const yazma = (s: ReturnType<typeof ac>, son: string) => s.yazmalar.find((y) => y.yol.endsWith(son))?.govde as Record<string, unknown> | undefined;

describe('Hatalı parçalar listesi', () => {
  it('bekleyenler lotu, geldiği lotu, makineyi ve inceleme durumunu gösterir; kararlılar ayrı sekmede istenir', async () => {
    const s = ac();
    const a = await satir('UE-0007');
    for (const m of ['UL-2600001-H', 'UL-2600001 lotundan', 'CNC-04 Torna', 'Karar bekliyor']) expect(within(a).getByText(m)).toBeTruthy();
    const b = await satir('UE-0008');
    expect(within(b).getByText('İnceleniyor')).toBeTruthy();
    expect(within(b).queryByText(/UL-/)).toBeNull();
    expect(s.fetch.mock.calls.some(([x]) => String(x).endsWith('/hatali/kararlilar'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Karar verilen/ }));
    expect(within(await satir('UE-0009')).getByText('Hurda')).toBeTruthy();
    expect(screen.queryByText('UE-0007')).toBeNull();
  });

  it('4988: önceki operasyonda sayılmamış adet yalnız payı olan satırda yazar', async () => {
    ac(MUHENDIS, { liste: [{ ...HATALI, sayilmayan: PAY }, { ...YEDI, sayilmayan: null }] });
    expect(within(await satir('UE-0007')).getByText('1 sayılmamış')).toBeTruthy();
    expect(within(await satir('UE-0008')).queryByText(/sayılmamış/)).toBeNull();
  });

  const YER = { ad: 'Freze 1', hedef: null, teslimNo: null, zaman: null, teslim: null };
  const SAAT = '2026-03-03T08:20:00.000Z';
  it.each([
    [{ ...YER, durum: 'istasyonda' as const }, 'İstasyonda', 'Freze 1, teslim edilmedi', 'İstasyonda: Freze 1, kaliteye teslim edilmedi'],
    [{ ...YER, ad: null, durum: 'ayrilmadi' as const }, 'İstasyonda', 'Torna, teslim edilmedi', 'İstasyonda: Torna, kaliteye teslim edilmedi'],
    [{ ...YER, durum: 'yolda' as const, zaman: SAAT }, 'Kaliteye yolda', 'Freze 1, 03.03 11:20', "Kaliteye yolda: Freze 1'den, 03.03 11:20"],
    [{ ...YER, ad: 'Karantina 1', durum: 'karantinada' as const, zaman: SAAT }, 'Karantina 1', 'teslim alındı 03.03 11:20', 'Karantina 1, 03.03 11:20'],
  ])('5349: kararı bekleyen parçanın yeri listede ve formda aynı sözle yazar (%#)', (yer, ad, alt, cumle) => {
    expect(yerMetni({ ...HATALI, yer })).toMatchObject({ ad, alt });
    expect(yerCumlesi({ ...HATALI, yer })).toBe(cumle);
  });

  it.each([
    ['istasyon-bekliyor' as const, null, 'Karantina 1', 'planlama istasyon seçecek'],
    ['gonderilebilir' as const, 'Freze 2', 'Karantina 1', 'Freze 2 seçildi, gönderilmedi'],
    ['yolda' as const, 'Taşlama', 'Yolda', "Taşlama'ya"],
    ['red' as const, null, 'Karantina 1', 'red, burada bekliyor'],
  ])('5349: karardan sonra parçanın sonraki yeri yazar: %s', (durum, hedef, ad, alt) => {
    expect(yerMetni({ ...KARARLI, sonraki: { durum, hedef, yer: 'Karantina 1', teslimNo: null } })).toMatchObject({ ad, alt });
  });

  it('5349: yeri bilinmeyen kayıtta uydurma yer yazmaz', () => {
    expect(yerMetni({ ...HATALI, yer: null })).toBeNull();
    expect(yerCumlesi({ ...KARARLI, sonraki: null })).toBeNull();
  });

  const GONDERILIR = { ...KARARLI, karar: 'rework' as const, lot: { karantina: 'UL-2600009-H', dogan: null, kaynak: 'UL-2600009' }, sonraki: { durum: 'gonderilebilir' as const, yer: 'Karantina 1', hedef: 'Freze 2', teslimNo: null } };
  const VEREN: TestKullanicisi = { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'stok.istek'] } };
  it('5349: rework istasyonu belli parçada gönder düğmesi çizilir; gönderilince liste yeniden okunur', async () => {
    const verilen = vi.fn<(p: ReworkParcasi) => void>();
    reworkGonderDugmesiniKur(({ parca, gonderildi }) => { verilen(parca); return <button type="button" onClick={(e) => { e.stopPropagation(); gonderildi(); }}>gönder</button>; });
    const s = ac(VEREN, { kararlilar: [GONDERILIR] });
    fireEvent.click(await screen.findByRole('button', { name: /^Karar verilen/ }));
    const r = await satir('UE-0009');
    const okuma = () => s.fetch.mock.calls.filter(([x]) => String(x).endsWith('/hatali/kararlilar')).length;
    const once = okuma();
    fireEvent.click(within(r).getByRole('button', { name: 'gönder' }));
    expect(verilen).toHaveBeenLastCalledWith({ id: 9, ad: 'UL-2600009-H', emirNo: 'UE-0009', adet: 2, sonraki: GONDERILIR.sonraki });
    await waitFor(() => { expect(okuma()).toBeGreaterThan(once); });
  });

  it('5349: teslim verme yetkisi olmayan kişide gönder düğmesi yoktur, kayıt açılır', async () => {
    ac(MUHENDIS, { kararlilar: [GONDERILIR] });
    fireEvent.click(await screen.findByRole('button', { name: /^Karar verilen/ }));
    const r = await satir('UE-0009');
    expect(within(r).getByText('Freze 2 seçildi, gönderilmedi')).toBeTruthy();
    expect(within(r).queryByRole('button', { name: /gönder/ })).toBeNull();
    expect(within(r).getByRole('button', { name: 'Aç' })).toBeTruthy();
  });

  it('karar yetkisi olmayan kişide sayfa açılmaz, uç istenmez', async () => {
    const s = ac(MUAYENECI);
    await waitFor(() => { expect(s.fetch).toHaveBeenCalled(); });
    expect(screen.queryByText('UE-0007')).toBeNull();
    expect(s.fetch.mock.calls.some(([x]) => String(x).includes('/hatali/'))).toBe(false);
  });
});

describe('Hatalı parça inceleme formu', () => {
  it('parçanın bilgisi, lotları ve önceki hatalar görünür; karşılığı olmayan makine satırı yazılmaz', async () => {
    ac();
    await formuAc();
    const bolum = screen.getByText('Lottaki sağlam').closest('dl')!;
    for (const m of ['UL-2600001', 'UL-2600001-H', 'UL-2600001-A', '8 adet', 'uç kırıldı', 'CNC-04 Torna']) expect(within(bolum).getByText(m)).toBeTruthy();
    expect(screen.getByText(/3 kayıt, 7 adet; son/)).toBeTruthy();
    expect(screen.queryByText('CNC-04, Takım kırılması')).toBeNull();
    expect(screen.getByRole('link', { name: /Formu yazdır/ }).getAttribute('href')).toBe('/api/kalite-merkezi/hatali/5/pdf');
  });

  it.each([
    [PAY, 'OP 10 sayımında yok: 1 adet', 'Neden: terminal kapalıydı'],
    [{ ...PAY, gelmedi: true }, 'OP 10 adımından gelmedi: 1 adet', 'Neden: terminal kapalıydı'],
    [{ ...PAY, neden: null, nedenYok: 'smartes' as const }, 'OP 10 sayımında yok: 1 adet', "SmartES'ten geldi, neden yazılmadı"],
    [{ ...PAY, neden: null, nedenYok: 'eski' as const }, 'OP 10 sayımında yok: 1 adet', 'Neden yazılmamış'],
  ])('4988: sayılmayan parça ve nedeni formda ve karar onayında yazar, kararı durdurmaz (%#)', async (sayilmayan, metin, neden) => {
    const s = ac(MUHENDIS, { form: { 5: formu({ ...HATALI, sayilmayan }) } });
    await formuAc();
    const bilgi = screen.getByText('Önceki operasyon').closest('div')!;
    expect(bilgi.textContent).toContain(metin);
    expect(bilgi.textContent).toContain(neden);
    kararSec(/^Hurda/);
    sec(/^Ciddiyet/, 'Minör');
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
    const pencere = await screen.findByRole('dialog', { name: 'Kararı yaz' });
    expect(pencere.textContent).toContain(`${metin}. ${neden}.`);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kararı yaz' }));
    await waitFor(() => { expect(yazma(s, 'karar')).toMatchObject({ karar: 'hurda' }); });
  });

  it('4988: sayılmayanı olmayan kayıtta satır ve uyarı yazılmaz', async () => {
    ac();
    await formuAc();
    expect(screen.queryByText('Önceki operasyon')).toBeNull();
  });

  it('4019: makinesi bilinmeyen eski kayıtta "Bilinmiyor"; lotsuz kayıtta lot satırları yazılmaz', async () => {
    ac(MUHENDIS, { form: { 5: formu({ ...HATALI, makine: null, lot: { karantina: null, dogan: null, kaynak: null } }, { saglam: null }) } });
    await formuAc();
    expect(screen.getByText('Bilinmiyor')).toBeTruthy();
    expect(screen.getByText('Lot numarası yok')).toBeTruthy();
    for (const ad of ['Geldiği lot', 'Hatalının lotu', 'Sağlamların lotu', 'Lottaki sağlam']) expect(screen.queryByText(ad)).toBeNull();
  });

  it('hazır ölçü teknik resimdendir ve öyle yazar; resimde ölçü yoksa satır uydurulmaz', async () => {
    ac();
    await formuAc();
    expect(screen.getAllByText('Teknik resim ölçüsü')).toHaveLength(2);
    expect((screen.getByLabelText('Boy alt sınır') as HTMLInputElement).value).toBe('84,9');
    cleanup();
    ac(MUHENDIS, { form: { 5: formu(HATALI, { hazirOlculer: [] }) } });
    await formuAc();
    expect(screen.getByText(/Teknik resimde ölçü girilmemiş/)).toBeTruthy();
    expect(screen.queryByText(/Kart(ta)? ölçü/)).toBeNull();
  });

  it('inceleme kaydedilir: yalnız ölçülen kart satırı gider, sonraki kaydediş sırayı ilerletir; değişmeyen form kaydedilmez', async () => {
    const s = ac();
    await formuAc();
    const kaydet = () => screen.getByRole('button', { name: 'İncelemeyi kaydet' }) as HTMLButtonElement;
    expect(kaydet().disabled).toBe(true);
    sec('Kök neden', 'takim');
    sec('Bulgu', ' uç aşınmış ');
    sec('Dış çap ölçülen', '19,95');
    fireEvent.click(kaydet());
    await waitFor(() => { expect(s.yazmalar).toHaveLength(1); });
    expect(yazma(s, '/hatali/5/inceleme')).toEqual({
      beklenenSira: 0, kokNeden: 'takim', bulgu: 'uç aşınmış',
      olcumler: [{ ad: 'Dış çap', istenen: '20 h7', olculen: '19,95', alt: null, ust: null, sonuc: 'bakilmadi' }],
    });
    await waitFor(() => { expect(kaydet().disabled).toBe(true); });
    expect((screen.getByLabelText('Bulgu') as HTMLTextAreaElement).value).toContain('uç aşınmış');
    sec('Bulgu', 'takım ömrü aşılmış');
    fireEvent.click(kaydet());
    await waitFor(() => { expect(s.yazmalar).toHaveLength(2); });
    expect((s.yazmalar[1]!.govde as { beklenenSira: number }).beklenenSira).toBe(1);
  });

  it('başkası araya kaydettiyse yazılan silinmez, kayıt ve karar kapanır; son hâli yüklenince onunki gelir', async () => {
    const s = ac(MUHENDIS, { incelemeDurumu: 409 });
    await formuAc();
    sec('Bulgu', 'benimki');
    s.yaz(5, formu(HATALI, { incelemeler: [{ sira: 1, kokNeden: 'tezgah', bulgu: 'onunki', olcumler: [], kisiAd: 'Deneme Öteki', zaman: '2026-03-04T06:00:00.000Z' }] }));
    fireEvent.click(screen.getByRole('button', { name: 'İncelemeyi kaydet' }));
    expect(await screen.findByText(/Deneme Öteki bu incelemeyi/)).toBeTruthy();
    expect((screen.getByLabelText('Bulgu') as HTMLTextAreaElement).value).toBe('benimki');
    for (const ad of ['İncelemeyi kaydet', 'Kararı yaz']) expect((screen.getByRole('button', { name: ad }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Son hâlini yükle' }));
    await waitFor(() => { expect((screen.getByLabelText('Bulgu') as HTMLTextAreaElement).value).toBe('onunki'); });
    expect((screen.getByLabelText('Kök neden') as HTMLSelectElement).value).toBe('tezgah');
    expect((screen.getByRole('button', { name: 'Kararı yaz' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('karar NCR numarasını sunucudan alır, tekrar korumalı ve kaydedilmemiş incelemeyle gider; form salt okunur açılır', async () => {
    const s = ac(MUHENDIS, { kayitlar: { ncr: [{ no: 'NCR-2026-0004' }] } });
    await formuAc();
    sec('Kök neden', 'takim');
    kararSec(/^Hurda/);
    expect(screen.getByText(/2 adet emirden eksilir; eksik için telafi emri/)).toBeTruthy();
    sec(/^Ciddiyet/, 'Majör');
    sec('Gerekçe', 'Kurtarılamaz');
    await kararYaz();
    await waitFor(() => { expect(yazma(s, '/hatali/5/karar')).toBeTruthy(); });
    expect(yazma(s, '/hatali/5/karar')).toMatchObject({ karar: 'hurda', ciddiyet: 'Majör', not: 'Kurtarılamaz', inceleme: { beklenenSira: 0, kokNeden: 'takim', bulgu: null, olcumler: [] } });
    expect(String(yazma(s, '/hatali/5/karar')?.ncrKimlik)).toMatch(/^ncr-/);
    // Ekrandaki liste 0004'te kalmış olabilir; numara yalnız sunucudan gelir ve bildirimde o yazar.
    expect(yazma(s, '/hatali/5/karar')).not.toHaveProperty('ncrNo');
    expect((await screen.findByText(/NCR-2026-0007 açıldı/)).textContent).not.toContain('sökün');
    const cagri = s.fetch.mock.calls.find(([x]) => String(x).endsWith('/hatali/5/karar'));
    expect(new Headers((cagri?.[1] as RequestInit | undefined)?.headers).get('istek-kimligi')).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Kararı yaz' })).toBeNull(); });
    expect(screen.getByRole('button', { name: 'NCR-2026-0007' })).toBeTruthy();
    expect(screen.queryByLabelText('Bulgu')).toBeNull();
  });

  it('değişmemiş inceleme kararla yeniden yazılmaz', async () => {
    const s = ac(MUHENDIS, { form: { 5: formu(HATALI, { incelemeler: [{ sira: 2, kokNeden: 'malzeme', bulgu: 'kabarcık', olcumler: [], kisiAd: 'Deneme Kişi', zaman: '2026-03-04T06:00:00.000Z' }] }) } });
    await formuAc();
    kararSec(/^Kabul/);
    sec(/^Ciddiyet/, 'Minör');
    await kararYaz();
    await waitFor(() => { expect(yazma(s, '/hatali/5/karar')).toBeTruthy(); });
    expect(Object.hasOwn(yazma(s, '/hatali/5/karar')!, 'inceleme')).toBe(false);
  });

  it('2754 a/a: karar ve ciddiyet seçimsiz açılır; ikisi seçilmeden onay penceresi açılmaz', async () => {
    const s = ac();
    await formuAc();
    expect((screen.getByLabelText(/^Ciddiyet/) as HTMLSelectElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
    expect(screen.getByText('Karar seçin.')).toBeTruthy();
    expect(screen.getByText('Ciddiyet seçin.')).toBeTruthy();
    kararSec(/^Kabul/);
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
    expect(screen.queryByText('Karar seçin.')).toBeNull();
    expect(screen.getByText('Ciddiyet seçin.')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Kararı yaz' })).toBeNull();
    expect(s.yazmalar).toHaveLength(0);
  });

  it('1211: şartlı kabulde şart zorunludur ve yazılmadan karar gitmez', async () => {
    const s = ac();
    await formuAc();
    kararSec(/^Şartlı kabul/);
    sec(/^Ciddiyet/, 'Minör');
    const sart = screen.getByLabelText(/^Şart/) as HTMLTextAreaElement;
    expect(sart.required).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
    expect(screen.getByText('Şartlı kabulde şart yazılır.')).toBeTruthy();
    fireEvent.change(sart, { target: { value: 'Çapak alınarak kullanılır' } });
    await kararYaz();
    await waitFor(() => { expect(yazma(s, '/hatali/5/karar')).toMatchObject({ karar: 'sartli_kabul', not: 'Çapak alınarak kullanılır' }); });
    // 4871: kabul edilen parçaya yeni etiket basılmaz; eskisi üstünde kalmasın.
    expect(await screen.findByText(/şartlı kabul edildi, NCR-2026-0007 açıldı\. Parçadaki hatalı etiketini sökün/)).toBeTruthy();
  });

  it('2753: arşivdeki emrin hatalısında rework seçeneği yoktur; arşivde olmayanda vardır', async () => {
    ac(MUHENDIS, { form: { 5: formu({ ...HATALI, arsivde: true }) } });
    await formuAc();
    expect(screen.queryByRole('button', { name: /^Rework/ })).toBeNull();
    expect(screen.getByText('Emir arşivde; rework verilemez, hurda, red ya da kabul verin.')).toBeTruthy();
    cleanup();
    ac();
    await formuAc();
    expect(screen.getByRole('button', { name: /^Rework/ })).toBeTruthy();
    expect(screen.queryByText(/Emir arşivde/)).toBeNull();
  });

  const EMIR_ACAN: TestKullanicisi = { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'uretim-emirleri.emir-ac'] } };
  async function kararVer(ad: RegExp) {
    await formuAc();
    kararSec(ad);
    sec(/^Ciddiyet/, 'Majör');
    await kararYaz();
    await screen.findByText(/UE-0007: 2 adet/);
  }
  it('4322: hurda kararından sonra emir açabilene "Telafi emri aç" önerilir; emir sayfasına gider', async () => {
    ac(EMIR_ACAN);
    await kararVer(/^Hurda/);
    fireEvent.click(screen.getByRole('button', { name: 'Telafi emri aç' }));
    await waitFor(() => { expect(kmAdresi()).toBe('/uretim-emirleri/7'); });
  });
  it('4322: emir açamayana ve eksik bırakmayan kararda telafi önerilmez', async () => {
    ac();
    await kararVer(/^Red/);
    expect(screen.queryByRole('button', { name: 'Telafi emri aç' })).toBeNull();
    cleanup();
    ac(EMIR_ACAN);
    await kararVer(/^Kabul/);
    expect(screen.queryByRole('button', { name: 'Telafi emri aç' })).toBeNull();
  });

  it('sıradaki kayda geçerken kaydedilmemiş inceleme sorulur; onaylanınca geçilir', async () => {
    ac();
    await formuAc();
    expect(kirliAdlar()).toEqual([]);
    sec('Bulgu', 'yarım');
    fireEvent.click(screen.getByRole('button', { name: 'Sıradaki (1/2)' }));
    expect(kirliAdlar()).toEqual(['Hatalı ürün incelemesi']);
    const p = await screen.findByRole('dialog', { name: 'Kaydedilmemiş inceleme' });
    expect(screen.getByText(/UE-0007 · OP 20/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydetmeden çık' }));
    expect(await screen.findByText(/UE-0008 · OP 20/)).toBeTruthy();
    expect((screen.getByLabelText('Bulgu') as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByRole('button', { name: 'Sıradaki (2/2)' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('kararlı kayıt salt okunur: bulgu, ölçüm, karar, NCR ve geçmiş; NCR düğmesi uygunsuzluğu açar', async () => {
    ac(MUHENDIS, {
      kayitlar: { ncr: [{ _id: 'ncr-9', no: 'NCR-2026-0009', durum: 'Kapalı' }] },
      form: { 9: formu(KARARLI, { ncrNo: 'NCR-2026-0009', incelemeler: [{ sira: 1, kokNeden: 'takim', bulgu: 'uç aşınmış', olcumler: [{ ad: 'Dış çap', istenen: '20 h7', olculen: '19,95', alt: '19,979', ust: '20', sonuc: 'uygun_degil' }], kisiAd: 'Deneme Kalite', zaman: '2026-03-03T08:30:00.000Z' }] }) },
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Karar verilen/ }));
    fireEvent.click(within(await satir('UE-0009')).getByRole('button', { name: 'Aç' }));
    await screen.findByText('uç aşınmış');
    for (const m of ['Takım', 'Kurtarılamaz', '19,95']) expect(screen.getByText(m)).toBeTruthy();
    expect(screen.getByText('Deneme Operatör: 2 adet hatalı ayırdı: Takım kırılması')).toBeTruthy();
    expect(screen.getByText('Deneme Kalite: hurda kararı verdi, NCR-2026-0009 açıldı')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'İncelemeyi kaydet' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fotoğraf çek' })).toBeNull();
    expect(screen.getByRole('link', { name: /İnceleme formu \(PDF\)/ }).getAttribute('href')).toBe('/api/kalite-merkezi/hatali/9/pdf');
    fireEvent.click(screen.getByRole('button', { name: 'NCR-2026-0009' }));
    await waitFor(() => { expect(kmAdresi()).toContain('/kalite-merkezi/uygunsuzluklar'); });
  });
});

describe('5453: rework önerisi', () => {
  const onerili = (): Secenek => {
    const k: KmHataliSatiri = { ...HATALI, oneri: ONERI };
    return { liste: [k, YEDI], form: { 5: formu(k, { oneriler: [GERI, ONERI], reworkSecenekleri: SECENEKLER }) } };
  };
  const formdan = async (o: Secenek) => {
    const s = ac(MUHENDIS, o);
    fireEvent.click(await screen.findByRole('button', { name: 'Planlama onayında 1' }));
    fireEvent.click(within(await satir('UE-0007')).getByRole('button', { name: 'Aç' }));
    await screen.findByText('FRZ Freze');
    return s;
  };

  it('planlama onayındaki kayıt karar bekleyenlerden ayrıdır; form salt okunur açılır ve iki öneriyi nedeniyle gösterir', async () => {
    await formdan(onerili());
    expect(screen.getByText('Rework önerisi: 2 adet, Minör')).toBeTruthy();
    expect(screen.getByText('ORN çapak')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'İncelemeyi kaydet' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Karar' })).toBeNull();
    for (const m of ['Deneme Planlama: rework önerisini geri verdi: ORN makine arızalı', 'Deneme Operatör: 2 adet hatalı ayırdı: Takım kırılması']) expect(screen.getByText(m)).toBeTruthy();
    expect(screen.getAllByText('Deneme Kalite: rework önerdi')).toHaveLength(2);
  });

  it('kalite önerisini düzeltir ve geri çeker; geri çekilen kayıt yeniden karar bekler', async () => {
    const o = onerili();
    const s = await formdan(o);
    fireEvent.click(screen.getByRole('button', { name: 'Öneriyi düzelt' }));
    const p = await screen.findByRole('dialog', { name: 'Rework önerisini düzelt' });
    expect(within(p).getByLabelText<HTMLTextAreaElement>(/Planlamaya not/).value).toBe('ORN çapak');
    fireEvent.change(within(p).getByLabelText(/Önerilen operasyon/), { target: { value: '62' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yazma(s, '/duzelt')).toEqual({ surum: 2, sartnameId: null, operasyonTipiId: 62, aciklama: 'ORN çapak' }); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    fireEvent.click(screen.getByRole('button', { name: 'Öneriyi geri çek' }));
    const g = await screen.findByRole('dialog', { name: 'Rework önerisi geri çekilsin mi?' });
    expect(within(g).getByText('Rework açılmaz. 2 adet yeniden kalite kararı bekler.')).toBeTruthy();
    s.yaz(5, formu(HATALI, { oneriler: [GERI], reworkSecenekleri: SECENEKLER }));
    fireEvent.click(within(g).getByRole('button', { name: 'Geri çek' }));
    expect((await screen.findAllByRole('group', { name: 'Karar' })).length).toBeGreaterThan(0);
    expect(yazma(s, '/geri-cek')).toEqual({ surum: 2, neden: null });
  });

  it('planlama bu arada onayladıysa neden pencerede yazar, pencere kapanmaz', async () => {
    await formdan({ ...onerili(), oneriCevabi: () => json(409, { kod: 'CAKISMA', mesaj: 'ORN öneri kapandı' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Öneriyi geri çek' }));
    const g = await screen.findByRole('dialog', { name: 'Rework önerisi geri çekilsin mi?' });
    fireEvent.click(within(g).getByRole('button', { name: 'Geri çek' }));
    expect(await within(g).findByText('ORN öneri kapandı')).toBeTruthy();
  });

  it('geri verilen öneri listede ve formun kararında nedeniyle durur; yeniden öneri işiyle gider', async () => {
    const k: KmHataliSatiri = { ...HATALI, oneri: GERI };
    const s = ac(MUHENDIS, { liste: [k], form: { 5: formu(k, { oneriler: [GERI], reworkSecenekleri: SECENEKLER }) } });
    expect(within(await satir('UE-0007')).getByText('Planlama geri verdi')).toBeTruthy();
    await formuAc();
    expect(screen.getByRole('note').textContent).toContain('ORN makine arızalı');
    kararSec(/^Rework/);
    sec(/Ciddiyet/, 'Minör');
    sec(/Rework şablonu/, '71');
    fireEvent.click(screen.getByRole('button', { name: 'Planlamaya öner' }));
    const onay = await screen.findByRole('dialog', { name: 'Planlamaya öner' });
    expect(within(onay).getByText(/2 adet planlamanın onayını bekler/)).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: 'Öner' }));
    await waitFor(() => { expect(yazma(s, '/karar')).toMatchObject({ karar: 'rework', onerilenIs: { sartnameId: 71, operasyonTipiId: null } }); });
  });
});

describe('ölçüm satırları', () => {
  it('kaydedilmiş değer kart satırına yerleşir, kartta olmayan ek satır kalır; dokunulmamış kart satırı ve adsız satır kayda girmez', () => {
    const l = olcumSatirlari([{ ad: 'Çap', deger: '20', alt: null, ust: null }, { ad: 'Boy', deger: '85', alt: '84.9', ust: '85.1' }], [
      { ad: 'Çap', istenen: '20', olculen: '19,9', alt: null, ust: null, sonuc: 'uygun_degil' }, { ad: 'Salgı', istenen: null, olculen: '0,02', alt: null, ust: null, sonuc: 'uygun' },
    ], true);
    expect(l.map((x) => [x.ad, x.kart, x.olculen, x.sonuc])).toEqual([['Çap', true, '19,9', 'uygun_degil'], ['Boy', true, '', 'bakilmadi'], ['Salgı', false, '0,02', 'uygun']]);
    expect([l[1]?.alt, l[1]?.ust]).toEqual(['84,9', '85,1']);
    expect(incelemeGovdesi({ olcumler: l, kokNeden: null, bulgu: ' ' })).toMatchObject({ bulgu: null, olcumler: [{ ad: 'Çap' }, { ad: 'Salgı' }] });
    const adsiz = { ...l[2]!, ad: ' ' };
    expect([adsizOlcumVar(l), adsizOlcumVar([adsiz]), adsizOlcumVar([{ ...adsiz, olculen: '', sonuc: 'bakilmadi' }])]).toEqual([false, true, false]);
  });
});

describe('5678: kararı verilen parçanın etiketi tabloda ve formda', () => {
  const izinli = (...ek: TestKullanicisi['kullanici']['islemler']): TestKullanicisi => ({ ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, ...ek] } });
  const kayit = (id: number, ek: Partial<KmHataliSatiri>): KmHataliSatiri => ({ ...KARARLI, id, uretimEmri: { ...KARARLI.uretimEmri, emirNo: `ORN-UE-${String(id)}` }, lot: { karantina: `ORN-UL-${String(id)}`, dogan: null, kaynak: null }, ...ek });
  const YER_SONRA = { yer: 'Karantina 1', hedef: null, teslimNo: null };
  const VERILENLER = [
    kayit(21, { karar: 'hurda' }), kayit(22, { karar: 'red' }), kayit(23, { karar: 'rework' }),
    kayit(24, { karar: 'kabul', sonraki: { ...YER_SONRA, durum: 'yolda', teslimId: 77 } }),
    // Etiketi kalmayan üç hâl: yerine ulaşan kabul, reddi sonradan bozulan ve bölünmemiş kabul.
    kayit(25, { karar: 'kabul', sonraki: { ...YER_SONRA, durum: 'ulasti' } }), kayit(26, { karar: 'red', sonraki: { ...YER_SONRA, durum: 'ulasti', reddiBozuldu: true } }), kayit(27, { karar: 'sartli_kabul' }),
    kayit(28, { karar: 'kabul', bolunenKayitId: 5 }),
    kayit(29, { karar: 'red', sonraki: { ...YER_SONRA, durum: 'yolda', teslimId: 78, reddiBozuldu: true } }),
  ];
  const baglanti = async (emirNo: string) => within(await satir(emirNo)).queryByRole('link', { name: /etiketini bas$/ })?.getAttribute('href') ?? null;

  it('karar bekleyen ve kararı verilen satırda yazıcı simgesi parçanın bugünkü etiketini açar; etiketi olmayanda yoktur', async () => {
    ac(izinli('sayfa.etiket-merkezi'), { kararlilar: VERILENLER });
    expect(await baglanti('UE-0007')).toBe('/etiket-merkezi?tur=hatali-parca&id=5');
    expect(within(await satir('UE-0007')).getByRole('link', { name: 'UL-2600001-H etiketini bas' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Karar verilen/ }));
    const hepsi: (string | null)[] = [];
    for (const k of VERILENLER) hepsi.push(await baglanti(k.uretimEmri.emirNo));
    const hatali = (id: number) => `/etiket-merkezi?tur=hatali-parca&id=${String(id)}`;
    expect(hepsi).toEqual([hatali(21), hatali(22), hatali(23), '/etiket-merkezi?tur=teslim&id=77', null, null, null, hatali(28), '/etiket-merkezi?tur=teslim&id=78']);
  });

  it('Etiket Merkezi izni olmayan kişi simgeyi görmez', async () => {
    ac(MUHENDIS, { kararlilar: VERILENLER });
    await satir('UE-0007');
    expect(screen.queryByRole('link', { name: /etiketini bas$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /etiketini bas$/ })).toBeNull();
  });

  const ETIKETCI = izinli('sayfa.etiket-merkezi', 'etiket-merkezi.bas');
  const yaziciSec = () => { cihazYazicisiKaydet('hatali-parca', { yaziciId: 3, yaziciAd: 'ORN-YAZICI-1', sablonAnahtar: 'hatali-parca-100x50', sablonAd: 'Hatalı parça' }); };
  const baskilar = (s: ReturnType<typeof ac>) => s.yazmalar.filter((y) => y.yol.endsWith('/bas')).map((y) => (y.govde as { kayit: unknown }).kayit);

  it('yazıcı seçiliyse simge sayfa değiştirmeden basar; çift dokunuş tek etikettir, satır açılmaz', async () => {
    yaziciSec();
    const s = ac(ETIKETCI);
    const simge = within(await satir('UE-0007')).getByRole('button', { name: 'UL-2600001-H etiketini bas' });
    act(() => { simge.click(); simge.click(); });
    await waitFor(() => { expect(baskilar(s)).toHaveLength(1); });
    expect(baskilar(s)).toEqual([{ tur: 'hatali-parca', idler: [5] }]);
    expect(screen.queryByRole('heading', { name: 'Hatalı Parça İnceleme Formu' })).toBeNull();
  });

  it('formdan yazılan kararın etiketi kendiliğinden, bir kez basılır; sonuç bildirimdedir', async () => {
    yaziciSec();
    const s = ac(ETIKETCI);
    await formuAc();
    kararSec(/^Hurda/);
    sec(/^Ciddiyet/, 'Minör');
    await kararYaz();
    expect(await screen.findByText('Etiket basıldı, eskisinin üstüne yapıştırın: UL-2600001-H')).toBeTruthy();
    expect(baskilar(s)).toEqual([{ tur: 'hatali-parca', idler: [5] }]);
  });
});
