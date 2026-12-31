import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmGirisAyrintisi, KmGirisBekleyenCevabi, KmGkkKontrolu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { cihazYazicisiKaydet } from '../../../etiket-merkezi/disari.ts';
import { kmAc, kmAdresi, MUAYENECI, MUHENDIS, type TestKayitlari, type TestKullanicisi } from '../test-ortak.tsx';
import { huc } from './test-hucre.ts';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

// Kayıtlar ve adlar sentetiktir.
type Kayit = KmGirisBekleyenCevabi['kayitlar'][number];
const AYRINTI: KmGirisAyrintisi = {
  kartTuru: 'Hammadde', kartTuruKodu: 'hammadde', gkkNoBicimi: 'GKK-2026-0001', cinsi: null, kalite: 'Deneme kalite', form: 'Yuvarlak çubuk', durum: null, yuzey: null, standartlar: [], tolerans: null,
  istenenSertifikalar: [], mensei: null, olculer: [{ ad: 'Çap', deger: '40 mm' }], resimNo: null, revizyon: null, islemler: [],
  dokumNo: 'D-0001', tedarikciPartiNo: null, sertifikaNo: null, kontrol: null,
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const GKK: Kayit = {
  malKabulSatirId: 11, gkkNo: null, gkkTuru: 'hammadde', malKabulNo: 'MK-0001', zaman: '2026-10-30T08:00:00.000Z', malzemeId: 901, malzemeKod: 'HM-0001', malzemeAd: 'Deneme çubuk', birim: 'kg',
  partiId: 4, partiEtiketi: 'LT-000123', sertifikaVar: false, tedarikciAdi: 'Deneme Tedarikçi', siparisNo: 'SA-0001', miktar: '10.000', durum: 'gkk_bekliyor',
  kabulMiktar: null, hataliMiktar: null, gkkKisiAd: null, gkkZaman: null, karar: null, ncrNo: null, kararKisiAd: null, kararZaman: null, not: null,
};
const KARAR: Kayit = { ...GKK, malKabulSatirId: 12, gkkNo: 'GKK-2026-0009', malKabulNo: 'MK-0002', sertifikaVar: true, durum: 'karar_bekliyor', kabulMiktar: '7.000', hataliMiktar: '3.000', gkkKisiAd: 'Deneme Kişi', gkkZaman: '2026-10-30T09:00:00.000Z' };
const KAPALI: Kayit = { ...KARAR, malKabulSatirId: 13, gkkNo: 'GKK-2026-0001', malKabulNo: 'MK-0003', durum: 'kapandi', karar: 'red', ncrNo: 'NCR-2026-0001', kararKisiAd: 'Deneme Kişi', kararZaman: '2026-10-30T10:00:00.000Z' };

interface Secenek { cakisma?: boolean; ayrinti?: KmGirisAyrintisi; tek?: Kayit }
function ac(k: TestKullanicisi, gorunum: string, kayitlar: Kayit[], ek: TestKayitlari = {}, secenek: Secenek = {}) {
  const s = kmAc(gorunum, k, ek);
  const asil = s.fetch.getMockImplementation();
  const tek = new Map<number, Kayit>([GKK, KARAR, KAPALI, ...(secenek.tek ? [secenek.tek] : [])].map((x) => [x.malKabulSatirId, x]));
  const ayrinti = secenek.ayrinti ?? AYRINTI;
  s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    if (yol === '/kalite-merkezi/giris/bekleyenler') return json(200, { kayitlar: kayitlar.filter((x) => tek.get(x.malKabulSatirId)?.durum !== 'kapandi') });
    if (yol.startsWith('/kalite-merkezi/giris/kayitlar?')) return json(200, { kayitlar: [KAPALI], sinirda: false });
    const okuma = /^\/kalite-merkezi\/giris\/(\d+)$/.exec(yol);
    if (okuma) { const x = tek.get(Number(okuma[1])); return x ? json(200, { kayit: x, ayrinti }) : json(404, {}); }
    if (yol === '/kalite-merkezi/giris/11/gkk') {
      s.yazmalar.push({ yol, govde: JSON.parse(String(istek?.body)) });
      if (secenek.cakisma) { tek.set(11, { ...GKK, durum: 'kapandi', kabulMiktar: '10.000', hataliMiktar: '0.000' }); return json(409, { mesaj: 'Bu lotun giriş kontrolü verilmiş.' }); }
      const g = JSON.parse(String(istek?.body)) as { kabul: string; hatali: string; karar: { karar: Kayit['karar'] } | null };
      const yeni: Kayit = {
        ...(secenek.tek ?? GKK), gkkNo: 'GKK-2026-0002', durum: g.karar ? 'kapandi' : Number(g.hatali) > 0 ? 'karar_bekliyor' : 'kapandi', kabulMiktar: g.kabul, hataliMiktar: g.hatali,
        gkkKisiAd: 'Deneme Kişi', gkkZaman: '2026-10-30T09:30:00.000Z', karar: g.karar?.karar ?? null, ncrNo: g.karar ? 'NCR-X' : null,
      };
      tek.set(11, yeni);
      return json(200, { kayit: yeni, ayrinti });
    }
    if (yol === '/kalite-merkezi/giris/12/karar') {
      s.yazmalar.push({ yol, govde: JSON.parse(String(istek?.body)) });
      const yeni: Kayit = { ...tek.get(12)!, durum: 'kapandi', karar: 'red', ncrNo: 'NCR-X' };
      tek.set(12, yeni);
      return json(200, { kayit: yeni, ayrinti });
    }
    return asil ? asil(adres, istek) : json(404, {});
  });
  return s;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('GKK listesi ve formu (1246, 3117, 3118)', () => {
  it('liste sekmeleri bekleyen ve karar bekleyeni ayırır; Yapılan tarih aralığıyla ister; satır formu açar', async () => {
    const s = ac(MUHENDIS, 'giris-kontrolu', [GKK, KARAR]);
    const bekleyen = await screen.findByRole('table', { name: 'Bekleyen GKK' });
    expect(within(bekleyen).getByText('MK-0001')).toBeTruthy();
    expect(within(bekleyen).queryByText('MK-0002')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Karar bekleyen/ }));
    expect(within(await screen.findByRole('table', { name: 'Karar bekleyen' })).getByText('MK-0002')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Yapılan/ }));
    expect(within(await screen.findByRole('table', { name: 'Yapılan GKK' })).getByText('MK-0003')).toBeTruthy();
    expect(s.fetch.mock.calls.some(([a]) => /\/giris\/kayitlar\?baslangic=\d{4}-\d{2}-\d{2}&bitis=\d{4}-\d{2}-\d{2}$/.test(String(a)))).toBe(true);
    fireEvent.click(screen.getByText('MK-0003'));
    expect(await screen.findByText('NCR-2026-0001')).toBeTruthy();
    expect(screen.queryByRole('button', { name: "GKK'yı kaydet" })).toBeNull();
  });

  it('hammadde GKK: malzeme ve lot ayrıntısı görünür; Kısmi kabul miktar, kontrol listesi ve ret kararını tek istekte, tekrar korumalı gönderir', async () => {
    const s = ac(MUHENDIS, 'giris-kontrolu', [GKK], { ncr: [{ no: `NCR-${String(new Date().getFullYear())}-0004` }] });
    fireEvent.click(await screen.findByText('MK-0001'));
    expect(await screen.findByText('Kaydedince verilir')).toBeTruthy();
    expect(screen.getByText('örnek GKK-2026-0001')).toBeTruthy();
    expect((screen.getByLabelText('Kontrol formu') as HTMLSelectElement).value).toBe('GKK-01');
    expect(within(screen.getByRole('table', { name: 'Ölçümler' })).getByText('40 mm')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ölçümlü giriş muayenesi/ })).toBeNull();
    expect(screen.getByText('D-0001')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Seri numaraları/ })).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'İrsaliye ve sipariş uyumlu' })).getByRole('button', { name: 'Uygun' }));
    fireEvent.change(screen.getByLabelText('Çap ölçülen'), { target: { value: '40,02' } });
    fireEvent.click(screen.getByRole('button', { name: /^Kısmi kabul/ }));
    fireEvent.change(screen.getByLabelText(/^Uygunsuz miktar/), { target: { value: '2' } });
    expect(screen.getByText('8 kg')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Gerekçe'), { target: { value: 'Ölçü dışı' } });
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    fireEvent.click(within(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol === '/kalite-merkezi/giris/11/gkk')).toBe(true); });
    const govde = s.yazmalar.find((y) => y.yol === '/kalite-merkezi/giris/11/gkk')?.govde as Record<string, unknown>;
    expect(govde).toMatchObject({ kabul: '8', hatali: '2', not: null, karar: { karar: 'red', ciddiyet: 'Majör', not: 'Ölçü dışı' } });
    const kontrol = govde['kontrol'] as KmGkkKontrolu;
    expect(kontrol.sablon).toEqual({ kod: 'GKK-01', rev: '00', ad: 'Hammadde giriş kontrolü' });
    expect(kontrol.bolumler.map((b) => b.baslik)).toEqual(['Belgeler', 'Malzeme']);
    expect(kontrol.bolumler[0]?.maddeler[0]).toEqual({ metin: 'İrsaliye ve sipariş uyumlu', sonuc: 'uygun' });
    expect(kontrol.bolumler.flatMap((b) => b.maddeler).slice(1).every((m) => m.sonuc === 'bakilmadi')).toBe(true);
    expect(kontrol.bolumler[1]?.alanlar).toEqual([]);
    expect(kontrol.olcumler).toEqual([{ ad: 'Çap', istenen: '40 mm', olculen: '40,02', alt: null, ust: null, sonuc: 'bakilmadi' }]);
    expect(kontrol.islemler).toEqual([]);
    expect(kontrol.seriler).toEqual([]);
    const istek = s.fetch.mock.calls.find(([a]) => String(a).endsWith('/giris/11/gkk'));
    expect(new Headers((istek?.[1] as RequestInit | undefined)?.headers).get('istek-kimligi')).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByRole('heading', { name: 'Kalite kararı' })).toBeTruthy();
    expect(screen.getByText('GKK-2026-0002')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'GKK numarasını kopyala' })).toBeTruthy();
  });

  it('Formlar\'da düzenlenen GKK şablonu formu kurar: zorunlu alan boşken gönderilmez; başka form seçilince maddeler değişir', async () => {
    const dsl = '# Belgeler\n? Deneme maddesi\nÖlçüm aleti *\nSertifika türü | seçim: 2.1, 3.1';
    const tpl = [{ _id: 'tpl-gkk-1', kod: 'GKK-01', rev: '01', ad: 'Deneme hammadde formu', kat: 'Giriş kontrolü', dsl, gkk: { turler: ['hammadde'], olcu: false, islem: false, seri: false } }];
    const s = ac(MUHENDIS, 'giris-kontrolu', [GKK], { tpl });
    fireEvent.click(await screen.findByText('MK-0001'));
    expect(await screen.findByText('Deneme maddesi')).toBeTruthy();
    expect(screen.queryByText('Kart: 40 mm')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Kabul/ }));
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    expect(await screen.findByText('Bu alan zorunlu.')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: "GKK'yı kaydet" })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Ölçüm aleti/), { target: { value: 'DNM-K-01' } });
    fireEvent.change(screen.getByLabelText(/^Sertifika türü/), { target: { value: '3.1' } });
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    fireEvent.click(within(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol.endsWith('/gkk'))).toBe(true); });
    const kontrol = (s.yazmalar.find((y) => y.yol.endsWith('/gkk'))?.govde as { kontrol: KmGkkKontrolu }).kontrol;
    expect(kontrol.sablon).toEqual({ kod: 'GKK-01', rev: '01', ad: 'Deneme hammadde formu' });
    expect(kontrol.bolumler).toEqual([{ baslik: 'Belgeler', maddeler: [{ metin: 'Deneme maddesi', sonuc: 'bakilmadi' }], alanlar: [{ etiket: 'Ölçüm aleti', deger: 'DNM-K-01' }, { etiket: 'Sertifika türü', deger: '3.1' }] }]);
    expect(kontrol.olcumler).toEqual([]);
  });

  it('yeniden girilen reddedilmiş parça: listede işareti, formda önceki belgenin bilgisi görünür; öbür satırda ikisi de yok', async () => {
    const metin = 'Bu parça MK-0000 ile 3 kg girmişti; 2 kg reddedilmiş, karar bekliyor ya da şartlıydı ve o kabul kalktı.';
    const oteki: Kayit = { ...GKK, malKabulSatirId: 14, malKabulNo: 'MK-0004', yenidenGiris: null };
    ac(MUHENDIS, 'giris-kontrolu', [{ ...GKK, yenidenGiris: metin }, oteki], {}, { tek: { ...GKK, yenidenGiris: metin } });
    const tablo = await screen.findByRole('table', { name: 'Bekleyen GKK' });
    expect(within(tablo).getAllByText('Yeniden girildi')).toHaveLength(1);
    expect(within(within(tablo).getByText('MK-0001').closest('tr')!).getByText('Yeniden girildi')).toBeTruthy();
    fireEvent.click(within(tablo).getByText('MK-0001'));
    expect(await screen.findByText(metin)).toBeTruthy();
  });

  it('kayıttan önce başka GKK formu seçilebilir; seçim maddeleri yeniler', async () => {
    ac(MUHENDIS, 'giris-kontrolu', [GKK]);
    fireEvent.click(await screen.findByText('MK-0001'));
    fireEvent.change(await screen.findByLabelText('Kontrol formu'), { target: { value: 'GKK-04' } });
    expect(await screen.findByText('Son kullanma tarihi uygun')).toBeTruthy();
    expect(screen.queryByText('Döküm no sertifikada ve lotta aynı')).toBeNull();
    expect(screen.queryByText('Kart: 40 mm')).toBeNull();
  });

  it('Kısmi kabulde karar sonraya bırakılırsa karar gönderilmez, hatalı Karar bekleyen olur', async () => {
    const s = ac(MUHENDIS, 'giris-kontrolu', [GKK]);
    fireEvent.click(await screen.findByText('MK-0001'));
    fireEvent.click(await screen.findByRole('button', { name: /^Kısmi kabul/ }));
    fireEvent.click(screen.getByLabelText(/kararını sonra ver/));
    fireEvent.change(screen.getByLabelText(/^Uygunsuz miktar/), { target: { value: '3' } });
    expect(screen.queryByLabelText('Ciddiyet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    fireEvent.click(within(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol.endsWith('/gkk'))).toBe(true); });
    expect(s.yazmalar.find((y) => y.yol.endsWith('/gkk'))?.govde).toMatchObject({ kabul: '7', hatali: '3', karar: null });
    expect(await screen.findByRole('heading', { name: 'Hatalı için kalite kararı' })).toBeTruthy();
  });

  it('sonuç seçilmeden ve miktar lotu aşınca GKK gönderilmez; Şartlı kabulde şart zorunludur; Ret lotun tamamıdır', async () => {
    const s = ac(MUHENDIS, 'giris-kontrolu', [GKK]);
    fireEvent.click(await screen.findByText('MK-0001'));
    fireEvent.click(await screen.findByRole('button', { name: "GKK'yı kaydet" }));
    expect(screen.getByText('Sonuç seçin.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Kısmi kabul/ }));
    fireEvent.change(screen.getByLabelText(/^Uygunsuz miktar/), { target: { value: '10' } });
    expect(screen.getByText(/lot miktarından \(10\) küçük olmalı/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    expect(screen.queryByRole('dialog', { name: "GKK'yı kaydet" })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Şartlı kabul/ }));
    expect((screen.getByLabelText(/^Şart/, { selector: 'textarea' }) as HTMLTextAreaElement).required).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^Ret/ }));
    expect(screen.getByText(/Lotun tamamı \(10 kg\) ret/)).toBeTruthy();
    expect(s.yazmalar.some((y) => y.yol.endsWith('/gkk'))).toBe(false);
  });

  it('yarı mamul GKK: işlemler ve seri listesi kontrolle gider; hatalı seri hatalı miktarı önerir', async () => {
    const YM: Kayit = { ...GKK, gkkTuru: 'yari_mamul' };
    const s = ac(MUHENDIS, 'giris-kontrolu', [YM], {}, { ayrinti: { ...AYRINTI, kartTuru: 'Yarı mamul', kartTuruKodu: 'yarimamul', olculer: [], resimNo: 'RS-0001', revizyon: 'B', islemler: ['OP10 Tornalama'] }, tek: YM });
    fireEvent.click(await screen.findByText('MK-0001'));
    expect(await screen.findByText('RS-0001')).toBeTruthy();
    expect(screen.getByText('Resim no ve revizyon kartla aynı')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'OP10 Tornalama' })).getByRole('button', { name: 'Uygun değil' }));
    fireEvent.change(screen.getByLabelText('Seri no'), { target: { value: 'S-1 S-2 S-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
    fireEvent.click(screen.getByRole('button', { name: 'S-2 hatalı' }));
    fireEvent.click(screen.getByRole('button', { name: /^Kısmi kabul/ }));
    expect((screen.getByLabelText(/^Uygunsuz miktar/) as HTMLInputElement).value).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    fireEvent.click(within(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol.endsWith('/gkk'))).toBe(true); });
    const kontrol = (s.yazmalar.find((y) => y.yol.endsWith('/gkk'))?.govde as { kontrol: KmGkkKontrolu }).kontrol;
    expect(kontrol.islemler).toEqual([{ ad: 'OP10 Tornalama', sonuc: 'uygun_degil' }]);
    expect(kontrol.seriler).toEqual([{ no: 'S-1', hatali: false }, { no: 'S-2', hatali: true }]);
    expect(kontrol.sablon.kod).toBe('GKK-02');
    expect(kontrol.bolumler.flatMap((b) => b.maddeler.map((m) => m.metin))).toContain('Resim no ve revizyon kartla aynı');
  });

  it('kabulde "Uygun değil" işaretli madde kaydı engellemez, uyarır', async () => {
    ac(MUHENDIS, 'giris-kontrolu', [GKK]);
    fireEvent.click(await screen.findByText('MK-0001'));
    fireEvent.click(await screen.findByRole('button', { name: /^Kabul/ }));
    expect(screen.queryByText(/uygun değil işaretli/)).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'İrsaliye ve sipariş uyumlu' })).getByRole('button', { name: 'Uygun değil' }));
    // 4877: Kabul seçiliyken "Uygun değil" denirse seçim kalkar; kişi bilerek yeniden seçer.
    expect(screen.getByRole('button', { name: /^Kabul/ }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: /^Kabul/ }));
    expect(screen.getByText(/1 madde uygun değil işaretli; yine de kabul yazılabilir/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    expect(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).toBeTruthy();
  });

  it('"Hatalının kararını sonra ver" yalnız Kısmi kabulde çıkar; Şartlı kabul kararı her zaman aynı istekte şartla gider', async () => {
    const s = ac(MUHENDIS, 'giris-kontrolu', [GKK], { ncr: [{ no: `NCR-${String(new Date().getFullYear())}-0004` }] });
    fireEvent.click(await screen.findByText('MK-0001'));
    const sonra = () => screen.queryByLabelText(/kararını sonra ver/);
    for (const ad of [/^Kabul/, /^Şartlı kabul/, /^Ret/]) {
      fireEvent.click(await screen.findByRole('button', { name: ad }));
      expect(sonra()).toBeNull();
    }
    fireEvent.click(screen.getByRole('button', { name: /^Kısmi kabul/ }));
    fireEvent.click(sonra()!);
    fireEvent.click(screen.getByRole('button', { name: /^Şartlı kabul/ }));
    fireEvent.change(screen.getByLabelText(/^Şartlı miktar/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    expect(screen.queryByRole('dialog', { name: "GKK'yı kaydet" })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Şart/, { selector: 'textarea' }), { target: { value: 'Yalnız deneme işinde' } });
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    fireEvent.click(within(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol.endsWith('/gkk'))).toBe(true); });
    expect(s.yazmalar.find((y) => y.yol.endsWith('/gkk'))?.govde).toMatchObject({ kabul: '6', hatali: '4', karar: { karar: 'sartli_kabul', not: 'Yalnız deneme işinde' } });
  });

  // 4645: ölçüm ayrı muayene değil, formun bölümüdür; sınırdan sonuç çıkar, eklenen karakteristik kayda gider.
  it('ölçümler formun kendi bölümünde: sınır dışı ölçüm Uygun değil olur ve uyarı sayısına girer; eklenen karakteristik sınır ve sonuçla gider', async () => {
    const s = ac(MUHENDIS, 'giris-kontrolu', [GKK]);
    fireEvent.click(await screen.findByText('MK-0001'));
    await screen.findByRole('region', { name: 'Ölçümler' });
    fireEvent.change(screen.getByLabelText('Çap alt sınır'), { target: { value: '39,95' } });
    fireEvent.change(screen.getByLabelText('Çap üst sınır'), { target: { value: '40,05' } });
    fireEvent.change(screen.getByLabelText('Çap ölçülen'), { target: { value: '40,12' } });
    const tablo = screen.getByRole('table', { name: 'Ölçümler' });
    expect(within(tablo).getByText('Uygun değil')).toBeTruthy();
    expect(within(tablo).queryByRole('group', { name: 'Çap sonuç' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ölçü ekle' }));
    fireEvent.change(screen.getByLabelText('Satır 2 özellik'), { target: { value: 'Sertlik' } });
    fireEvent.change(screen.getByLabelText('Sertlik istenen'), { target: { value: '28-32 HRC' } });
    fireEvent.change(screen.getByLabelText('Sertlik ölçülen'), { target: { value: '30' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Sertlik sonuç' })).getByRole('button', { name: 'Uygun' }));
    fireEvent.click(screen.getByRole('button', { name: /^Kabul/ }));
    expect(screen.getByText(/1 madde uygun değil işaretli/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    fireEvent.click(within(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol.endsWith('/gkk'))).toBe(true); });
    const kontrol = (s.yazmalar.find((y) => y.yol.endsWith('/gkk'))?.govde as { kontrol: KmGkkKontrolu }).kontrol;
    expect(kontrol.olcumler).toEqual([
      { ad: 'Çap', istenen: '40 mm', olculen: '40,12', alt: '39,95', ust: '40,05', sonuc: 'uygun_degil' },
      { ad: 'Sertlik', istenen: '28-32 HRC', olculen: '30', alt: null, ust: null, sonuc: 'uygun' },
    ]);
  });

  it('ölçümde ters sınır ya da adsız dolu satır varken GKK gönderilmez', async () => {
    const s = ac(MUHENDIS, 'giris-kontrolu', [GKK]);
    fireEvent.click(await screen.findByText('MK-0001'));
    fireEvent.change(await screen.findByLabelText('Çap alt sınır'), { target: { value: '41' } });
    fireEvent.change(screen.getByLabelText('Çap üst sınır'), { target: { value: '40' } });
    expect(screen.getByText('Alt sınır üst sınırdan büyük.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Kabul/ }));
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    expect(screen.queryByRole('dialog', { name: "GKK'yı kaydet" })).toBeNull();
    fireEvent.change(screen.getByLabelText('Çap alt sınır'), { target: { value: '39' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ölçü ekle' }));
    fireEvent.change(screen.getByLabelText('Satır 2 ölçülen'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    expect(screen.queryByRole('dialog', { name: "GKK'yı kaydet" })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Satır 2 satırını çıkar' }));
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    expect(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).toBeTruthy();
    expect(s.yazmalar).toEqual([]);
  });

  it('kapanmış GKK ölçümleri salt okunur gösterir; sonucu saklanmamış eski ölçümde sonuç uydurulmaz', async () => {
    const kontrol: KmGkkKontrolu = {
      sablon: { kod: 'GKK-01', rev: '00', ad: 'Hammadde' }, bolumler: [],
      olcumler: [{ ad: 'Çap', istenen: '40 mm', olculen: '40,02' }, { ad: 'Boy', istenen: '100', olculen: '101', alt: '99', ust: '100,5', sonuc: 'uygun_degil' }],
      islemler: [], seriler: [],
    };
    ac(MUHENDIS, 'giris-kontrolu', [GKK], {}, { ayrinti: { ...AYRINTI, kontrol } });
    fireEvent.click(await screen.findByRole('button', { name: /^Yapılan/ }));
    fireEvent.click(await screen.findByText('MK-0003'));
    const tablo = await screen.findByRole('table', { name: 'Ölçümler' });
    const satir = (ad: string) => within(tablo).getByText(ad).closest('tr') as HTMLElement;
    expect(within(satir('Çap')).getByText('40,02')).toBeTruthy();
    expect(within(satir('Çap')).queryByText(/^Uygun/)).toBeNull();
    expect(within(satir('Boy')).getByText('Uygun değil')).toBeTruthy();
    expect(within(tablo).queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ölçü ekle' })).toBeNull();
  });

  it('kapanmış GKK kayıttaki formla okunur: şablon kodu, bölüm, madde sonucu ve alan değeri; düzenlenemez', async () => {
    const kontrol: KmGkkKontrolu = {
      sablon: { kod: 'GKK-01', rev: '03', ad: 'Eski hammadde formu' },
      bolumler: [{ baslik: 'Eski bölüm', maddeler: [{ metin: 'Eski madde', sonuc: 'uygun_degil' }, { metin: 'İkinci eski madde', sonuc: 'uygun' }], alanlar: [{ etiket: 'Ölçüm aleti', deger: 'DNM-K-07' }] }],
      olcumler: [], islemler: [], seriler: [],
    };
    ac(MUHENDIS, 'giris-kontrolu', [GKK], {}, { ayrinti: { ...AYRINTI, kontrol } });
    fireEvent.click(await screen.findByRole('button', { name: /^Yapılan/ }));
    fireEvent.click(await screen.findByText('MK-0003'));
    expect(await screen.findByRole('heading', { name: 'Eski bölüm' })).toBeTruthy();
    expect(screen.getByText('· Eski hammadde formu', { exact: false })).toBeTruthy();
    expect(screen.getByText('rev 03', { exact: false })).toBeTruthy();
    const madde = screen.getByText('Eski madde').closest('li') as HTMLElement;
    expect(within(madde).getByText('Uygun değil')).toBeTruthy();
    expect(within(madde).queryByRole('button')).toBeNull();
    expect(screen.getByText('DNM-K-07')).toBeTruthy();
    expect(screen.queryByLabelText('Kontrol formu')).toBeNull();
    expect(screen.queryByText('İrsaliye ve sipariş uyumlu')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Ölçüler' })).toBeNull();
  });

  it('GKK no Karar bekleyen ve Yapılan listesinde görünür; numarayla aranır', async () => {
    ac(MUHENDIS, 'giris-kontrolu', [GKK, KARAR]);
    fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
    const karar = await screen.findByRole('table', { name: 'Karar bekleyen' });
    expect(within(karar).getByRole('columnheader', { name: 'GKK no' })).toBeTruthy();
    expect(within(karar).getByText('GKK-2026-0009')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Yapılan/ }));
    const yapilan = await screen.findByRole('table', { name: 'Yapılan GKK' });
    expect(within(yapilan).getByText('GKK-2026-0001')).toBeTruthy();
    const ara = screen.getByPlaceholderText(/^GKK no/);
    fireEvent.change(ara, { target: { value: 'gkk-2026-0001' } });
    expect(within(await screen.findByRole('table', { name: 'Yapılan GKK' })).getByText('MK-0003')).toBeTruthy();
    fireEvent.change(ara, { target: { value: 'GKK-2026-0777' } });
    expect(await screen.findByText('Aramaya ya da süzgece uyan kayıt yok')).toBeTruthy();
  });

  it('başkası önce yazdıysa (409) form yenilenir ve salt okunur olur', async () => {
    ac(MUHENDIS, 'giris-kontrolu', [GKK], {}, { cakisma: true });
    fireEvent.click(await screen.findByText('MK-0001'));
    fireEvent.click(await screen.findByRole('button', { name: /^Kabul/ }));
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    fireEvent.click(within(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(/az önce yazıldı/)).toBeTruthy();
    await waitFor(() => { expect(screen.queryByRole('button', { name: "GKK'yı kaydet" })).toBeNull(); });
  });

  it('hatalının kararı NCR numarasıyla gider; karar seçimsiz açılır ve seçilmeden yazılmaz (2754 a/a); şartlı kabulde şart zorunludur', async () => {
    const s = ac(MUHENDIS, 'giris-kontrolu', [KARAR], { ncr: [{ no: `NCR-${String(new Date().getFullYear())}-0004` }] });
    fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
    fireEvent.click(await screen.findByText('MK-0002'));
    const karar = await screen.findByLabelText(/^Karar/, { selector: 'select' });
    expect((karar as HTMLSelectElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
    expect(screen.getByText('Karar seçin.')).toBeTruthy();
    expect(s.yazmalar.some((y) => y.yol.includes('/karar'))).toBe(false);
    fireEvent.change(karar, { target: { value: 'sartli_kabul' } });
    expect((screen.getByLabelText(/Şart/) as HTMLTextAreaElement).required).toBe(true);
    fireEvent.change(karar, { target: { value: 'red' } });
    fireEvent.change(screen.getByLabelText('Gerekçe'), { target: { value: 'Ölçü dışı' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol === '/kalite-merkezi/giris/12/karar')).toBe(true); });
    expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/giris/12/karar')?.govde)
      .toMatchObject({ karar: 'red', ciddiyet: 'Majör', not: 'Ölçü dışı' });
    expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/giris/12/karar')?.govde).not.toHaveProperty('ncrNo');
    expect(await screen.findByRole('heading', { name: 'Kalite kararı' })).toBeTruthy();
  });

  // 4829: iade edilenin yenisi siparişte beklensin mi; yalnız siparişe bağlı Ret'te sorulur, hazır seçim Evet.
  const LOT = { siparisMiktari: '10', siparisNeti: '10', lotNeti: '10', lotStogu: '10', birim: 'kg', engel: null };
  const kararAc = async (iadeLotu: Kayit['iadeLotu']) => {
    const s = ac(MUHENDIS, 'giris-kontrolu', [KARAR], {}, { tek: { ...KARAR, iadeLotu } });
    fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
    fireEvent.click(await screen.findByText('MK-0002'));
    const karar = await screen.findByLabelText(/^Karar/, { selector: 'select' });
    const yaz = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
      await waitFor(() => { expect(s.yazmalar.some((y) => y.yol === '/kalite-merkezi/giris/12/karar')).toBe(true); });
      return s.yazmalar.find((y) => y.yol === '/kalite-merkezi/giris/12/karar')!.govde;
    };
    return { sec: (k: string) => { fireEvent.change(karar, { target: { value: k } }); }, yaz };
  };
  it('4829: Red\'de "Yenisi beklenir mi?" Evet seçili ve adediyle sorulur, şartlı kabulde sorulmaz; Hayır gövdeyle gider', async () => {
    const f = await kararAc(LOT);
    f.sec('sartli_kabul');
    expect(screen.queryByText('Yenisi beklenir mi?')).toBeNull();
    f.sec('red');
    const evet = screen.getByRole('button', { name: /^Evet, yenisi beklenir/ }), hayir = screen.getByRole('button', { name: /^Hayır/ });
    expect([evet.getAttribute('aria-pressed'), hayir.getAttribute('aria-pressed')]).toEqual(['true', 'false']);
    expect(evet.textContent).toContain('Siparişte 3 kg yeniden beklenir');
    expect(screen.getByText('Bu seçim karar yazıldıktan sonra değişmez.')).toBeTruthy();
    fireEvent.click(hayir);
    expect(await f.yaz()).toMatchObject({ karar: 'red', yenisiBeklenir: false });
  });
  it('4829: fazla gelen iade ediliyorsa ya da sipariş kapalıysa soru yerine nedeni yazar ve gövdeye seçim girmez', async () => {
    for (const [lot, neden] of [[{ ...LOT, siparisMiktari: '7' }, 'Fazla gelen iade ediliyor; yenisi beklenmez.'], [{ ...LOT, engel: 'ORN sipariş kapalı.' }, 'ORN sipariş kapalı.']] as const) {
      const f = await kararAc(lot);
      f.sec('red');
      expect(screen.getByText(neden)).toBeTruthy();
      expect(screen.queryByText('Yenisi beklenir mi?')).toBeNull();
      expect(await f.yaz()).not.toHaveProperty('yenisiBeklenir');
      cleanup();
    }
  });
  it('4829: GKK ile aynı istekteki Ret\'te soru yazılan ret miktarını izler; onay penceresi seçimi yazar; karar sonraya kalırsa sorulmaz', async () => {
    const s = ac(MUHENDIS, 'giris-kontrolu', [GKK], {}, { tek: { ...GKK, iadeLotu: { ...LOT, siparisNeti: '12' } } });
    fireEvent.click(await screen.findByText('MK-0001'));
    fireEvent.click(await screen.findByRole('button', { name: /^Kısmi kabul/ }));
    fireEvent.change(screen.getByLabelText(/^Uygunsuz miktar/), { target: { value: '5' } });
    expect(screen.getByRole('button', { name: /^Evet, yenisi beklenir/ }).textContent).toContain('Siparişte 3 kg yeniden beklenir');
    fireEvent.click(screen.getByLabelText(/Hatalının kararını sonra ver/));
    expect(screen.queryByText('Yenisi beklenir mi?')).toBeNull();
    fireEvent.click(screen.getByLabelText(/Hatalının kararını sonra ver/));
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    const p = within(screen.getByRole('dialog', { name: "GKK'yı kaydet" }));
    expect(p.getByText(/Siparişte yenisi beklenir\./)).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol === '/kalite-merkezi/giris/11/gkk')).toBe(true); });
    expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/giris/11/gkk')?.govde).toMatchObject({ hatali: '5', karar: { karar: 'red', yenisiBeklenir: true } });
  });
  it('4829: kapanmış kararda seçim görünür; sorulmamış eski kararda satır yoktur', async () => {
    for (const [yenisiBeklenir, metin] of [[true, 'Beklenir'], [false, 'Beklenmez'], [null, null]] as const) {
      ac(MUHENDIS, 'giris-kontrolu', [KARAR], {}, { tek: { ...KAPALI, yenisiBeklenir } });
      fireEvent.click(await screen.findByRole('button', { name: /^Yapılan/ }));
      fireEvent.click(await screen.findByText('MK-0003'));
      await screen.findByRole('heading', { name: 'Kalite kararı' });
      if (metin === null) expect(screen.queryByText('Yenisi')).toBeNull();
      else expect(screen.getByText('Yenisi').nextElementSibling?.textContent).toBe(metin);
      cleanup();
    }
  });

  // 4477: siparişsiz ("diğer") girişte malı getiren tedarikçi olmayabilir; red seçeneği ve açıklaması getirene iadedir.
  it('siparişsiz satırda red "getirene iade" yazar, siparişlide "tedarikçiye iade"', async () => {
    ac(MUHENDIS, 'giris-kontrolu', [KARAR], {}, { tek: { ...KARAR, siparisNo: null, tedarikciAdi: null } });
    fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
    fireEvent.click(await screen.findByText('MK-0002'));
    const karar = await screen.findByLabelText(/^Karar/, { selector: 'select' });
    expect(within(karar).getByRole('option', { name: 'Red (getirene iade)' })).toBeTruthy();
    expect(within(karar).queryByRole('option', { name: /tedarikçiye/ })).toBeNull();
    fireEvent.change(karar, { target: { value: 'red' } });
    expect(screen.getByText(/malı getirene iade çıkışıyla/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Gerekçe'), { target: { value: 'Çatlak' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
    expect(await screen.findByText(/hatalı getirene iade edildi/)).toBeTruthy();
    expect(screen.queryByText(/tedarikçiye iade edildi/)).toBeNull();
    cleanup();
    ac(MUHENDIS, 'giris-kontrolu', [KARAR]);
    fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
    fireEvent.click(await screen.findByText('MK-0002'));
    expect(within(await screen.findByLabelText(/^Karar/, { selector: 'select' })).getByRole('option', { name: 'Red (tedarikçiye iade)' })).toBeTruthy();
  });

  it('4477: bekleyen tabloda siparişsiz lot "Siparişsiz giriş" kaynağıyla, siparişli "Satın alma" ile görünür', async () => {
    ac(MUHENDIS, 'giris-kontrolu', [GKK, { ...GKK, malKabulSatirId: 14, malKabulNo: 'MK-0004', siparisNo: null, tedarikciAdi: null }]);
    const bekleyen = await screen.findByRole('table', { name: 'Bekleyen GKK' });
    const satir = (no: string) => within(bekleyen).getByText(no).closest('tr')!;
    expect(within(satir('MK-0004')).getByText('Siparişsiz giriş')).toBeTruthy();
    expect(within(satir('MK-0004')).queryByText('Satın alma')).toBeNull();
    expect(within(satir('MK-0001')).getByText('Satın alma')).toBeTruthy();
  });

  it('4892: müşteri iadesi listede "Müşteri iadesi" kaynağıyla görünür; kontrolü sağlam ve hatalıyı ayırır, kararsız gönderilir, tedarikçiye iade yazmaz', async () => {
    const iade = { siparisNo: null, tedarikciAdi: null, iade: true } as const;
    ac(MUHENDIS, 'giris-kontrolu', [{ ...GKK, malKabulSatirId: 14, malKabulNo: 'MK-0004', ...iade }]);
    const satir = within(await screen.findByRole('table', { name: 'Bekleyen GKK' })).getByText('MK-0004').closest('tr')!;
    expect(within(satir).getByText('Müşteri iadesi')).toBeTruthy();
    expect(within(satir).queryByText('Siparişsiz giriş')).toBeNull();
    cleanup();
    const s = ac(MUHENDIS, 'giris-kontrolu', [{ ...GKK, ...iade }], {}, { tek: { ...GKK, ...iade } });
    fireEvent.click(await screen.findByText('MK-0001'));
    expect(await screen.findByRole('button', { name: /^Tamamı hatalı/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Şartlı kabul/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Bir kısmı hatalı/ }));
    fireEvent.change(screen.getByLabelText(/^Uygunsuz miktar/), { target: { value: '3' } });
    expect(screen.queryByLabelText('Ciddiyet')).toBeNull();
    expect(screen.queryByText(/tedarikçiye iade/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "GKK'yı kaydet" }));
    fireEvent.click(within(screen.getByRole('dialog', { name: "GKK'yı kaydet" })).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(s.yazmalar.find((y) => y.yol.endsWith('/gkk'))?.govde).toMatchObject({ kabul: '7', hatali: '3', karar: null }); });
  });

  const IADE_SATIRI = { siparisNo: null, tedarikciAdi: null, iade: true } as const;
  const KARARLI = { bekleyen: '3', yenidenIslenen: '0', ozet: null, satirlar: [] };
  const iadeAc = async (ek: Partial<Kayit>, sonra: Partial<Kayit> = {}) => {
    const kayit: Kayit = { ...KARAR, ...IADE_SATIRI, iadeKarari: KARARLI, ...ek };
    const s = ac(MUHENDIS, 'giris-kontrolu', [kayit], {}, { tek: kayit });
    const asil = s.fetch.getMockImplementation()!;
    s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
      if (!/\/12\/(iade-karari|yeniden-kontrol)$/.test(adres)) return asil(adres, istek);
      s.yazmalar.push({ yol: adres.replace(/^\/api/, ''), govde: JSON.parse(String(istek?.body)) });
      return json(200, { kayit: { ...kayit, ...sonra }, ayrinti: AYRINTI });
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
    fireEvent.click(await screen.findByText('MK-0002'));
    return s;
  };

  it('4892: hatalı iadeye adet adet karar yazılır; aşan, gerekçesiz ve irsaliyesiz karar gönderilmez, onay penceresi stoktan düşeni söyler', async () => {
    const satirlar = [{ id: 1, asama: 'karar' as const, karar: 'hurda' as const, miktar: '1.000', saglam: null, hatali: null, irsaliyeNo: null, not: 'ORN çatlak', kisiAd: 'Deneme Kişi', zaman: '2026-10-30T10:00:00.000Z' }];
    const s = await iadeAc({}, { ncrNo: 'NCR-X', durum: 'kapandi', karar: 'red', iadeKarari: { bekleyen: '0', yenidenIslenen: '0', ozet: '1 kg hurda', satirlar } });
    const birinci = within(await screen.findByRole('listitem', { name: 'Karar 1' }));
    expect((birinci.getByLabelText(/^Miktar/) as HTMLInputElement).value).toBe('3');
    const yaz = () => { fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' })); };
    yaz();
    expect(screen.getByRole('alert').textContent).toBe('Karar seçin.');
    fireEvent.change(birinci.getByLabelText(/^Karar/), { target: { value: 'hurda' } });
    fireEvent.change(birinci.getByLabelText(/^Miktar/), { target: { value: '1' } });
    fireEvent.change(birinci.getByLabelText(/^Gerekçe/), { target: { value: 'ORN çatlak' } });
    expect(screen.getByText('2 kg karar beklemeye devam eder.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Karar ekle' }));
    const ikinci = within(screen.getByRole('listitem', { name: 'Karar 2' }));
    expect((ikinci.getByLabelText(/^Miktar/) as HTMLInputElement).value).toBe('2');
    fireEvent.change(ikinci.getByLabelText(/^Karar/), { target: { value: 'geri_gonder' } });
    fireEvent.change(ikinci.getByLabelText(/^Miktar/), { target: { value: '2,5' } });
    yaz();
    expect(screen.getByRole('alert').textContent).toMatch(/bekleyeni \(3\) aşıyor/);
    fireEvent.change(ikinci.getByLabelText(/^Miktar/), { target: { value: '2' } });
    expect(screen.getByRole('alert').textContent).toMatch(/irsaliye no/);
    fireEvent.change(ikinci.getByLabelText(/^İrsaliye no/), { target: { value: 'ORN-IRS-7' } });
    expect(screen.getByRole('alert').textContent).toMatch(/gerekçesini/);
    fireEvent.change(ikinci.getByLabelText(/^Gerekçe/), { target: { value: 'ORN müşteri istedi' } });
    yaz();
    const pencere = within(screen.getByRole('dialog', { name: 'Kararı yaz' }));
    expect(pencere.getByText('2 kg müşteriye geri gönder (irsaliye ORN-IRS-7)')).toBeTruthy();
    expect(pencere.getByText(/stoktan düşer/)).toBeTruthy();
    expect(s.yazmalar).toEqual([]);
    fireEvent.click(pencere.getByRole('button', { name: 'Kararı yaz' }));
    await waitFor(() => { expect(s.yazmalar).toHaveLength(1); });
    expect(s.yazmalar[0]).toEqual({ yol: '/kalite-merkezi/giris/12/iade-karari', govde: { ciddiyet: 'Majör', satirlar: [
      { karar: 'hurda', miktar: '1', not: 'ORN çatlak', irsaliyeNo: null }, { karar: 'geri_gonder', miktar: '2', not: 'ORN müşteri istedi', irsaliyeNo: 'ORN-IRS-7' },
    ] } });
    expect(within(await screen.findByRole('list', { name: 'Verilen kararlar' })).getByText('1 kg hurdaya ayrıldı')).toBeTruthy();
    expect(screen.getByText('İlk kontrolde hatalı')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kararı yaz' })).toBeNull();
  });

  it('4892: yeniden işlenen adet yeniden kontrolle yazılır; bekleyen yokken karar formu çıkmaz', async () => {
    const s = await iadeAc({ iadeKarari: { ...KARARLI, bekleyen: '0', yenidenIslenen: '3' } });
    const saglam = await screen.findByLabelText('Sağlam');
    expect(screen.queryByRole('button', { name: 'Kararı yaz' })).toBeNull();
    fireEvent.change(saglam, { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Yine hatalı'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden kontrolü yaz' }));
    expect(screen.getByRole('alert').textContent).toMatch(/yeniden işleneni \(3\) aşıyor/);
    fireEvent.change(saglam, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden kontrolü yaz' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Yeniden kontrolü yaz' })).getByRole('button', { name: 'Yaz' }));
    await waitFor(() => { expect(s.yazmalar).toEqual([{ yol: '/kalite-merkezi/giris/12/yeniden-kontrol', govde: { saglam: '2', hatali: '1', not: null } }]); });
  });

  it('4892: iadenin formu müşteriyi, nedeni, sevk edildiği lotu ve uygunsuzluğu gösterir; aynı lottan depoda kalan varsa uyarır', async () => {
    const iadeBilgisi = {
      musteriAdi: 'ORN Müşteri A', neden: 'Hatalı', aciklama: 'çap büyük', sevkZamani: '2026-11-20T10:00:00+03:00', irsaliyeNo: 'ORN-IRS-5', siparisNo: 'ORN-SS-9', emirNo: 'ORN-UE-120',
      asilLot: 'ORN-LT-40', asilLotEldeki: '3', ncrNo: 'ORN-NCR-7',
    };
    const iade = { siparisNo: null, tedarikciAdi: null, iade: true } as const;
    const formAc = async (b: typeof iadeBilgisi | null) => {
      ac(MUHENDIS, 'giris-kontrolu', [KARAR], {}, { tek: { ...KARAR, ...iade, iadeBilgisi: b, iadeKarari: KARARLI } });
      fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
      fireEvent.click(await screen.findByText('MK-0002'));
      await screen.findByRole('listitem', { name: 'Karar 1' });
    };
    await formAc(iadeBilgisi);
    const bilgi = document.querySelector<HTMLElement>('dl[aria-label="İade bilgisi"]')!;
    for (const x of ['ORN Müşteri A', 'Hatalı', 'çap büyük', 'ORN-LT-40', 'ORN-IRS-5', 'ORN-SS-9', 'ORN-UE-120', 'ORN-NCR-7']) expect(within(bilgi).getByText(x)).toBeTruthy();
    expect(screen.getByText(/Aynı lottan depoda 3/)).toBeTruthy();
    expect(screen.queryByText('Tedarikçi firma', { selector: 'dt' })).toBeNull();
    cleanup();
    await formAc({ ...iadeBilgisi, asilLotEldeki: '0' });
    expect(screen.queryByText(/Aynı lottan depoda/)).toBeNull();
    cleanup();
    await formAc(null);
    expect(document.querySelector('dl[aria-label="İade bilgisi"]')).toBeNull();
  });

  it('Bugün: bekleyen satırın GKK formu listeden ayrılmadan pencerede açılır', async () => {
    ac(MUHENDIS, '', [GKK]);
    const bolum = await screen.findByRole('region', { name: 'Kalite işleri' });
    expect(within(bolum).getByText('Sertifika yok')).toBeTruthy();
    fireEvent.click(within(bolum).getByRole('button', { name: 'GKK yap' }));
    expect(await screen.findByRole('button', { name: "GKK'yı kaydet" })).toBeTruthy();
    const pencere = screen.getByRole('dialog', { name: /^Giriş kontrolü · MK-0001/ });
    expect(within(pencere).getByText('LT-000123')).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Listeye dön' })).toBeNull();
    expect(kmAdresi()).toBe('/kalite-merkezi');
  });

  it('onay yetkisi olmayan kişide liste istenmez; kısayol bugünkü boş giriş muayenesini açar', async () => {
    const s = ac(MUAYENECI, '', [GKK]);
    await screen.findByRole('heading', { level: 2, name: 'Kalite işleri' });
    expect(screen.queryByText('MK-0001')).toBeNull();
    expect(s.fetch.mock.calls.some(([a]) => String(a).includes('/giris/'))).toBe(false);
    cleanup();
    const t = ac(MUAYENECI, 'giris-kontrolu', [GKK]);
    expect(await screen.findByText('GKK onay yetkisiyle yapılır')).toBeTruthy();
    expect(t.fetch.mock.calls.some(([a]) => String(a).includes('/giris/'))).toBe(false);
  });
});

// 4589-4590: liste satın alma bağını ve kartın özünü gösterir; form talebi, kalemi, kabul sınırını, siparişi ve kartın tam föyünü gösterir.
const TALEPLI: Kayit = { ...GKK, talepNo: 'ST-0001', talepEden: 'Deneme Planlamacı', projeEmir: 'PRJ-1 · UE-0001', kartTuru: 'Hammadde', istenenSertifikalar: ['EN 10204 3.1'] };
const TALEP: NonNullable<KmGirisAyrintisi['talep']> = {
  talepId: '00000000-0000-4000-8000-000000000001', talepNo: 'ST-0001', baslik: 'Deneme talep', talepEden: 'Deneme Planlamacı', birim: 'Planlama', oncelik: 'acil',
  ihtiyacTarihi: '2026-11-05', projeEmir: 'PRJ-1 · UE-0001', talepNotu: 'Deneme not', kalemAd: 'Deneme kalem', kalemOzellik: 'Islah', kalemKategori: 'Çelik',
  kalemAciklama: 'Çatlaksız', talepMiktari: '10', talepBirimi: 'kg', kabulSiniri: null, siparisNo: 'SA-0001', siparisTarihi: '2026-10-20', beklenenTeslim: '2026-10-29',
  siparisMiktari: '10', parcaRevizyonu: null, siparisNotu: null,
};

describe('GKK talep, sipariş ve kart föyü (4589, 4590)', () => {
  it('bekleyen listede talep/sipariş, talep eden, lot, tedarikçi ve istenen sertifika görünür; son sütun İşlem', async () => {
    ac(MUHENDIS, 'giris-kontrolu', [TALEPLI]);
    const tablo = await screen.findByRole('table', { name: 'Bekleyen GKK' });
    const satir = within(tablo).getByText('MK-0001').closest('tr')!;
    for (const m of ['ST-0001', 'SA-0001', 'Deneme Planlamacı', 'LT-000123', 'Deneme Tedarikçi']) expect(within(satir).getByText(m)).toBeTruthy();
    expect(within(satir).getByText(/İstenen: EN 10204 3.1/)).toBeTruthy();
    const basliklar = within(tablo).getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(basliklar.at(-1)).toMatch(/İşlem/);
  });

  // 5676: kullanıcının istediği sıra; üç listede aynıdır, kaydı olmayan bilgi çizgidir.
  const ISTENEN = ['GKK yapan', 'Gelen adet', 'Uygun adet', 'Uygunsuz adet', 'Parça numarası', 'Stok ölçüleri', 'İş emri', 'Müşteri', 'Proje', 'Tedarikçi firma', 'İrsaliye numarası', 'Sertifika durumu'];
  const KUNYELI: Partial<Kayit> = { parcaNo: 'ORN-P-9', olcu: 'Ø40×3000 mm', emirNo: 'ORN-UE-9', musteriAdi: 'ORN Müşteri', projeKodu: 'ORN.P9', irsaliyeNo: 'ORN-IRS-9' };
  const liste = async (sekme: RegExp | null, ad: string, kayit: Kayit) => {
    cleanup();
    const s = ac(MUHENDIS, 'giris-kontrolu', [kayit]);
    const asil = s.fetch.getMockImplementation()!;
    s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => (adres.includes('/giris/kayitlar?') ? json(200, { kayitlar: [kayit], sinirda: false }) : asil(adres, istek)));
    if (sekme !== null) fireEvent.click(await screen.findByRole('button', { name: sekme }));
    const tablo = await screen.findByRole('table', { name: ad });
    await within(tablo).findByText(kayit.malKabulNo);
    return tablo;
  };
  const ilkSutunlar = (tablo: HTMLElement) => within(tablo).getAllByRole('columnheader').slice(0, 13).map((h) => h.textContent?.trim());

  it('5676: üç listede tarih ve GKK yapan başta ayrı sütun, ardından istenen sütunlar aynı sırada; adetler kaydın kendi sayıları', async () => {
    const yapilan = await liste(/^Yapılan/, 'Yapılan GKK', { ...KAPALI, ...KUNYELI });
    expect(ilkSutunlar(yapilan)).toEqual(['Tarih', ...ISTENEN]);
    expect(['Tarih', ...ISTENEN].map((b) => huc(yapilan, b))).toEqual([
      expect.stringMatching(/^30\.10\.2026 /), 'Deneme Kişi', '10 kg', '7', '3', 'ORN-P-9', 'Ø40×3000 mm', 'ORN-UE-9', 'ORN Müşteri', 'ORN.P9', 'Deneme Tedarikçi', 'ORN-IRS-9', 'Var',
    ]);
    const karar = await liste(/^Karar bekleyen/, 'Karar bekleyen', { ...KARAR, ...KUNYELI });
    expect(ilkSutunlar(karar)).toEqual(['Tarih', ...ISTENEN]);
    const bekleyen = await liste(null, 'Bekleyen GKK', { ...GKK, ...KUNYELI });
    expect(ilkSutunlar(bekleyen)).toEqual(['Geliş tarihi', ...ISTENEN]);
    expect(['GKK yapan', 'Gelen adet', 'Uygun adet', 'Uygunsuz adet', 'İrsaliye numarası'].map((b) => huc(bekleyen, b))).toEqual(['—', '10 kg', '—', '—', 'ORN-IRS-9']);
  });

  it('5676: bağı olmayan malda iş bilgisi çizgidir; kontrol edilen gelenden azsa ne kadarının kontrol edildiği yazar', async () => {
    const tablo = await liste(/^Yapılan/, 'Yapılan GKK', { ...KAPALI, tedarikciAdi: null, siparisNo: null, kabulMiktar: '5.000', hataliMiktar: '3.000' });
    expect(['Parça numarası', 'Stok ölçüleri', 'İş emri', 'Müşteri', 'Proje', 'Tedarikçi firma', 'İrsaliye numarası'].map((b) => huc(tablo, b))).toEqual(Array(7).fill('—'));
    expect(['Gelen adet', 'Uygun adet', 'Uygunsuz adet'].map((b) => huc(tablo, b))).toEqual(['10 kg8 kg kontrol edildi', '5', '3']);
  });

  it('formun gelen malzeme bölümünde Talep ve sipariş ile kart föyü açılır alan olarak; kart siparişten sonra değiştiyse uyarı; daraltma yoksa kartın sınırı yazar', async () => {
    ac(MUHENDIS, 'giris-kontrolu', [TALEPLI], {}, {
      tek: TALEPLI, ayrinti: { ...AYRINTI, talep: TALEP, kart: [{ ad: 'Kod', deger: 'HM-0001' }, { ad: 'Tolerans', deger: 'h9' }], kartSiparistenSonraDegisti: true },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'GKK yap' }));
    const talep = (await screen.findByText('Talep ve sipariş · ST-0001')).closest('details')!;
    expect(talep.open).toBe(false);
    for (const m of ['Deneme talep', 'Deneme kalem', 'Islah', 'Çatlaksız', 'Acil', 'Kartın sınırı (daraltma yok)']) expect(within(talep).getByText(m)).toBeTruthy();
    const kart = screen.getByText('Malzeme kartı · Hammadde').closest('details')!;
    expect(within(kart).getByText('h9')).toBeTruthy();
    expect(within(kart).getByText(/siparişten sonra değişti/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Boş form' }).getAttribute('href')).toBe('/api/kalite-merkezi/giris/11/pdf?bos=1');
  });

  it('siparişsiz girişte kart "Siparişsiz giriş" yazar, değişti uyarısı yok', async () => {
    const siparissiz: Kayit = { ...GKK, siparisNo: null, tedarikciAdi: null };
    ac(MUHENDIS, 'giris-kontrolu', [siparissiz], {}, { tek: siparissiz, ayrinti: { ...AYRINTI, talep: null, kart: [{ ad: 'Kod', deger: 'HM-0001' }], kartSiparistenSonraDegisti: false } });
    fireEvent.click(await screen.findByRole('button', { name: 'GKK yap' }));
    expect(await screen.findByText(/Siparişsiz giriş: talep ve sipariş bağı yok/)).toBeTruthy();
    expect(screen.queryByText(/siparişten sonra değişti/)).toBeNull();
  });
});

describe('GKK lot etiketi düğmesi (3713)', () => {
  const ETIKETCI: TestKullanicisi = { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'sayfa.etiket-merkezi'] } };

  it('Yapılan listesinde satır simgesi adlı ve Etiket Merkezi\'ni lot seçili açar; bekleyen ve karar bekleyende yok', async () => {
    ac(ETIKETCI, 'giris-kontrolu', [GKK, KARAR]);
    await screen.findByRole('table', { name: 'Bekleyen GKK' });
    expect(screen.queryByRole('link', { name: /etiketini bas/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Karar bekleyen/ }));
    await screen.findByRole('table', { name: 'Karar bekleyen' });
    expect(screen.queryByRole('link', { name: /etiketini bas/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Yapılan/ }));
    const tablo = await screen.findByRole('table', { name: 'Yapılan GKK' });
    expect(within(tablo).getByRole('link', { name: 'LT-000123 etiketini bas' }).getAttribute('href')).toBe('/etiket-merkezi?tur=lot&id=4');
  });

  it('kapanan GKK formunun sonuç kartında tek "Etiketi bas" vardır; karar bekleyende düğme yerine açıklama görünür', async () => {
    ac(ETIKETCI, 'giris-kontrolu', [GKK, KARAR]);
    fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
    fireEvent.click(await screen.findByText('MK-0002'));
    expect(await screen.findByText('Hatalı kısmın etiketi kalite kararı verilince basılır.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /etiketini bas/ })).toBeNull();
    cleanup();
    ac(ETIKETCI, 'giris-kontrolu', [GKK]);
    fireEvent.click(await screen.findByRole('button', { name: /^Yapılan/ }));
    fireEvent.click(await screen.findByText('MK-0003'));
    await screen.findByText('NCR-2026-0001');
    const baglanti = screen.getAllByRole('link', { name: 'LT-000123 etiketini bas' });
    expect(baglanti).toHaveLength(1);
    expect(baglanti[0]?.querySelector('button')).toBeNull();
    expect(baglanti[0]?.getAttribute('href')).toBe('/etiket-merkezi?tur=lot&id=4');
  });

  it('4871: bu cihazda yazıcı seçiliyse düğme sayfa değiştirmeden lot etiketini basar', async () => {
    cihazYazicisiKaydet('lot', { yaziciId: 3, yaziciAd: 'ORN-YAZICI-1', sablonAnahtar: 'malzeme-etiketi-100x100', sablonAd: 'Malzeme etiketi' });
    const s = ac({ ...ETIKETCI, kullanici: { ...ETIKETCI.kullanici, islemler: [...ETIKETCI.kullanici.islemler, 'etiket-merkezi.bas'] } }, 'giris-kontrolu', [GKK]);
    fireEvent.click(await screen.findByRole('button', { name: /^Yapılan/ }));
    const tablo = await screen.findByRole('table', { name: 'Yapılan GKK' });
    expect(within(tablo).queryByRole('link', { name: /etiketini bas/ })).toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: 'LT-000123 etiketini bas' }));
    await waitFor(() => { expect(s.yazmalar.find((y) => y.yol.endsWith('/etiket-merkezi/sablonlar/malzeme-etiketi-100x100/bas'))?.govde).toMatchObject({ yaziciId: 3, adet: 1, kayit: { tur: 'lot', idler: [4] } }); });
    expect(screen.getByRole('table', { name: 'Yapılan GKK' })).toBeTruthy();
  });

  it('5678: listeden verilen karar kısmın yeni etiketini kendiliğinden basar, sonucu bildirimde yazar; karar kabul edilmezse basılmaz', async () => {
    const BASAN: TestKullanicisi = { ...ETIKETCI, kullanici: { ...ETIKETCI.kullanici, islemler: [...ETIKETCI.kullanici.islemler, 'etiket-merkezi.bas'] } };
    cihazYazicisiKaydet('kalite-durum', { yaziciId: 3, yaziciAd: 'ORN-YAZICI-1', sablonAnahtar: 'malzeme-durum-100x100', sablonAd: 'Malzeme etiketi' });
    for (const durum of [200, 409]) {
      const s = ac(BASAN, 'giris-kontrolu', [KARAR]);
      const asil = s.fetch.getMockImplementation()!;
      const baskilar: unknown[] = [];
      s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
        if (adres.endsWith('/bas')) { baskilar.push((JSON.parse(String(istek?.body)) as { kayit: unknown }).kayit); return json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1 }); }
        const cevap = await asil(adres, istek);
        if (!adres.endsWith('/12/karar')) return cevap;
        return durum === 409 ? json(409, { kod: 'CAKISMA', mesaj: 'Bu lotun kalite kararı verilmiş.' }) : json(200, { ...(await cevap.json() as object), etiketler: [{ tur: 'kalite-durum', id: 31, ad: 'LT-000123 KBL-01' }] });
      });
      fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
      fireEvent.click(await screen.findByText('MK-0002'));
      fireEvent.change(await screen.findByRole('combobox', { name: /^Karar/ }), { target: { value: 'sartli_kabul' } });
      fireEvent.change(screen.getByRole('textbox', { name: /^Şart/ }), { target: { value: 'ORN şart' } });
      fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
      expect(await screen.findByText(durum === 200 ? 'Etiket basıldı, eskisinin üstüne yapıştırın: LT-000123 KBL-01' : /^Bu lotun kalite kararı verilmiş/)).toBeTruthy();
      expect(baskilar).toEqual(durum === 200 ? [{ tur: 'kalite-durum', idler: [31] }] : []);
      // Basılan formda düğme ikinci kâğıdı çağırmaz: geri planda "Yeniden bas" durur. Basılmayan formda ana düğmedir.
      const dugme = await screen.findByRole('button', { name: durum === 200 ? 'LT-000123 etiketini yeniden bas' : 'LT-000123 etiketini bas' });
      expect([dugme.textContent, dugme.className.includes('ikincil')]).toEqual(durum === 200 ? ['Yeniden bas', true] : ['Etiketi bas', false]);
      cleanup();
    }
  });

  it('5678: açık formdaki "Yeniden bas" son kararın etiketine bakar: o etiket çıkmadıysa düğme ana düğmedir, bildirimden basılınca geri çekilir', async () => {
    const BASAN: TestKullanicisi = { ...ETIKETCI, kullanici: { ...ETIKETCI.kullanici, islemler: [...ETIKETCI.kullanici.islemler, 'etiket-merkezi.bas'] } };
    cihazYazicisiKaydet('kalite-durum', { yaziciId: 3, yaziciAd: 'ORN-YAZICI-1', sablonAnahtar: 'malzeme-durum-100x100', sablonAd: 'Malzeme etiketi' });
    const gitti = () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null, etiketSayisi: 1 });
    for (const sorun of ['hata', 'belirsiz'] as const) {
      const s = ac(BASAN, 'giris-kontrolu', [KARAR]);
      const asil = s.fetch.getMockImplementation()!;
      const baskilar = [gitti, () => { if (sorun === 'belirsiz') throw new TypeError('ag yok'); return json(200, { baskiId: 2, sonuc: 'hata', ileti: 'Kâğıt bitti.', etiketSayisi: 0 }); }, gitti];
      let karar = 0;
      s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
        if (adres.endsWith('/bas')) return baskilar.shift()!();
        if (!adres.endsWith('/12/karar')) return asil(adres, istek);
        karar += 1;
        // İlk cevapta hatalı kısmın kararı hâlâ beklenir, form açık kalır.
        return json(200, { ...(karar === 1 ? { kayit: KARAR, ayrinti: AYRINTI } : await (await asil(adres, istek)).json() as object), etiketler: [{ tur: 'kalite-durum', id: 30 + karar, ad: `LT-000123 KBL-0${String(karar)}` }] });
      });
      fireEvent.click(await screen.findByRole('button', { name: /^Karar bekleyen/ }));
      fireEvent.click(await screen.findByText('MK-0002'));
      const kararVer = async () => {
        fireEvent.change(await screen.findByRole('combobox', { name: /^Karar/ }), { target: { value: 'sartli_kabul' } });
        fireEvent.change(screen.getByRole('textbox', { name: /^Şart/ }), { target: { value: 'ORN şart' } });
        fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz' }));
      };
      await kararVer();
      expect(await screen.findByText('Etiket basıldı, eskisinin üstüne yapıştırın: LT-000123 KBL-01')).toBeTruthy();
      await kararVer();
      const kutu = (await screen.findByText(sorun === 'hata' ? 'Etiket (LT-000123 KBL-02) basılmadı: Kâğıt bitti.' : /çıktı mı bilinmiyor/)).closest<HTMLElement>('.tc-bildirim')!;
      expect((await screen.findByRole('button', { name: 'LT-000123 etiketini bas' })).textContent).toBe('Etiketi bas');
      if (sorun === 'hata') {
        fireEvent.click(within(kutu).getByRole('button', { name: 'Yeniden bas' }));
        expect((await screen.findByRole('button', { name: 'LT-000123 etiketini yeniden bas' })).textContent).toBe('Yeniden bas');
      }
      cleanup();
    }
  });

  it('Etiket Merkezi sayfa yetkisi olmayan kişi düğmeyi görmez', async () => {
    ac(MUHENDIS, 'giris-kontrolu', [GKK]);
    fireEvent.click(await screen.findByRole('button', { name: /^Yapılan/ }));
    await screen.findByRole('table', { name: 'Yapılan GKK' });
    fireEvent.click(await screen.findByText('MK-0003'));
    await screen.findByText('NCR-2026-0001');
    expect(screen.queryByRole('link', { name: /etiketini bas/ })).toBeNull();
  });
});
