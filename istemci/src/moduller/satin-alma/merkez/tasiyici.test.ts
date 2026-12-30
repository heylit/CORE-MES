import { describe, expect, it, vi } from 'vitest';
import type { Talep, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { backend } from './store.ts';
import { pasifEki } from './calc.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { katalogSunucuya, tedarikciEkrana, talepEkrana, talepSunucuya, transport } from './tasiyici.ts';
import { S, settings } from './store.ts';
import type { Settings } from './tipler.ts';
import { uid } from './util.ts';

const K1 = '00000000-0000-4000-8000-000000000011';
const K2 = '00000000-0000-4000-8000-000000000012';
const QA = '00000000-0000-4000-8000-0000000000a1';
const QB = '00000000-0000-4000-8000-0000000000b1';

// Sunucunun sade biçimde gönderdiği (sondaki sıfırsız) her alanı dolu bir talep.
const TALEP: Talep = {
  id: '00000000-0000-4000-8000-000000000001', no: 'ST-2026-001', baslik: 'Deneme bakım sarfı', birim: 'Bakım', talepEdenKisiId: 5, talepEdenAdi: 'Deneme Zeynep', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null,
  acanKisiId: 5, oncelik: 'acil', ihtiyacTarihi: '2026-10-22', notlar: 'Not', durum: 'siparis_verildi', iptalNedeni: '',
  agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 },
  kalemler: [
    { id: K1, katalogId: null, ad: 'Rulman', ozellik: 'SKF', miktar: '40', birim: 'adet', kategori: 'Bakım' },
    { id: K2, katalogId: '00000000-0000-4000-8000-0000000000c1', ad: 'Gres', ozellik: '', miktar: '36.5', birim: 'kg', kategori: '' },
  ],
  teklifIstekleri: [{ firmaId: 3, gonderim: '2026-10-01', sonTarih: '2026-10-04' }, { firmaId: 4, gonderim: '2026-10-01', sonTarih: null }],
  teklifler: [
    { id: QA, firmaId: 3, tedarikciAdi: 'Deneme A', teklifTarihi: '2026-10-05', gecerlilik: '2026-10-20', paraBirimi: 'USD', kur: '41.25', iskontoYuzdesi: '2.5',
      nakliye: '450', digerMasraf: '12.75', baskaMasraf: '120.5', teslimSekli: 'Fabrikamıza teslim', nakliyeDahil: false, terminGun: 7, vadeGun: 60, avansYuzdesi: '30', garantiAy: 12,
      teknikUygun: true, notlar: 'n', ilkToplam: '1200', revizyon: 1, kaynak: 'teklif', fiyatlar: [{ kalemId: K1, birimFiyat: '10.5' }, { kalemId: K2, birimFiyat: '7.125' }] },
    { id: QB, firmaId: 4, tedarikciAdi: 'Deneme B', teklifTarihi: '2026-10-06', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0',
      nakliye: '0', digerMasraf: '0', baskaMasraf: null, teslimSekli: '', nakliyeDahil: true, terminGun: null, vadeGun: 0, avansYuzdesi: '0', garantiAy: null,
      teknikUygun: false, notlar: '', ilkToplam: null, revizyon: 0, kaynak: 'teklif', fiyatlar: [{ kalemId: K1, birimFiyat: '420' }] },
  ],
  karar: {
    mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: K1, teklifId: QB }, { kalemId: K2, teklifId: QA }], gerekce: 'Termin', kararVerenKisiId: 7, kararVerenAdi: 'Deneme Karar Veren',
    kararTarihi: '2026-10-06', ogrenilenler: 'Ambalaj', sabitKurlar: [{ paraBirimi: 'USD', kur: '41.5' }],
    siparisler: [
      { teklifId: QA, no: 'SP-2026-001', siparisNo: 'SA-1', siparisTarihi: '2026-10-07', beklenenTeslim: '2026-10-14', vadeBaslangici: 'teslim', teslimDurumu: 'tamam', kalite: 'kismi_sorun', logo: { durum: 'gonderildi', kayitNo: '4711', hata: null, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null, kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null, logodanAlindi: false },
        satirlar: [{ id: 11, kalemId: K2, miktar: '36.5', birim: 'kg', teslimAlinan: '36.5', sonTeslimTarihi: '2026-10-13', fazlaTeslim: null }] },
      { teklifId: QB, no: 'SP-2026-002', siparisNo: 'SA-2', siparisTarihi: '2026-10-07', beklenenTeslim: null, vadeBaslangici: 'teslim', teslimDurumu: 'bekleniyor', kalite: null, logo: null,
        satirlar: [{ id: 12, kalemId: K1, miktar: '40', birim: 'adet', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null }] },
    ],
  },
  onaylar: [{ id: '00000000-0000-4000-8000-0000000000d1', zaman: '2026-10-06T10:00:00.000Z', kisiId: 9, kisiAdi: 'Deneme Müdür', sonuc: 'onay', dortGozsuz: false, notlar: 'Uygun' }],
  hareketler: [{ id: '00000000-0000-4000-8000-0000000000e1', zaman: '2026-10-01T08:00:00.000Z', kisiId: 5, kisiAdi: 'Deneme Zeynep', metin: 'Talep açıldı' }],
  senaryolar: [{ id: '00000000-0000-4000-8000-0000000000f1', ad: 'Yarı yarıya', kisiId: 7, kisiAdi: 'Deneme Ayşe', olusturma: '2026-10-05T09:00:00.000Z',
    paylar: [{ kalemId: K1, teklifId: QA, miktar: '20' }, { kalemId: K1, teklifId: QB, miktar: '20' }], dengeler: [{ kalemId: K1, denge: null }] }],
  surum: 4, olusturma: '2026-10-01T08:00:00.000Z', guncelleme: '2026-10-07T08:00:00.000Z',
};

describe('TMI taşıyıcısı', () => {
  it('V-33: talep ekran biçimine ve geri çevrilince sunucunun kendi alanları dışında aynı döner (müdür onayı 403 hatasının kalıcı koruması)', () => {
    const geri = talepSunucuya(talepEkrana(TALEP));
    const { no: _n, talepEdenAdi: _a, teslimYontemi: _y, uretimEmriNo: _u, acanKisiId: _k, surum: _s, olusturma: _o, guncelleme: _g, onaylar, hareketler, senaryolar, ...beklenen } = TALEP;
    const { onaylar: gOnay, hareketler: gHareket, senaryolar: gSenaryo, ...gelen } = geri;
    // Siparişte yalnız satın almanın alanları geri gider (teslim ve kalite stoktan ve GKK'dan okunur).
    // Karar verenin adı yalnız çıkışta gelir; sunucuya karar veren kişi kimliği gider, ad gitmez.
    const yalniz = (k: typeof beklenen.karar) => k && { ...k, kararVerenAdi: undefined, siparisler: k.siparisler.map(({ teklifId, siparisNo, siparisTarihi, beklenenTeslim, vadeBaslangici }) => ({ teklifId, siparisNo, siparisTarihi, beklenenTeslim, vadeBaslangici })) };
    expect(gelen).toEqual({ ...beklenen, karar: yalniz(beklenen.karar) });
    // Yalnız eklenen kayıtlarda kişi ve zaman sunucunundur: kimlik, sonuç ve metin korunur.
    expect(gOnay.map((o) => [o.id, o.sonuc, o.notlar])).toEqual(onaylar.map((o) => [o.id, o.sonuc, o.notlar]));
    expect(gHareket.map((h) => [h.id, h.metin])).toEqual(hareketler.map((h) => [h.id, h.metin]));
    expect(gSenaryo.map((s) => [s.id, s.ad, s.paylar, s.dengeler])).toEqual(senaryolar.map((s) => [s.id, s.ad, s.paylar, s.dengeler]));
  });

  it('4508: istenen kalemler ekrana gelir ve kayıtta aynen geri gider; eski (bütün kalemler) istekte alan gitmez, seçim korunur', () => {
    const t: Talep = { ...TALEP, teklifIstekleri: [{ firmaId: 3, gonderim: null, sonTarih: '2026-10-04', kalemIdleri: [K2] }, { firmaId: 4, gonderim: null, sonTarih: null, kalemIdleri: null }] };
    const ekran = talepEkrana(t);
    expect(ekran.rfqs.map((r) => r.items)).toEqual([[K2], null]);
    expect(talepSunucuya(ekran).teklifIstekleri).toEqual([{ firmaId: 3, gonderim: null, sonTarih: '2026-10-04', kalemIdleri: [K2] }, { firmaId: 4, gonderim: null, sonTarih: null }]);
  });

  it('4508 D5: yeniden gönderilecek ekrana gelir, sunucuya geri gitmez; form yeniden verildi işareti yalnız konunca gider', () => {
    const t: Talep = { ...TALEP, teklifIstekleri: [{ firmaId: 3, gonderim: '2026-10-01', sonTarih: null, kalemIdleri: [K1, K2], yenidenGonderilecek: true }] };
    const ekran = talepEkrana(t);
    expect(ekran.rfqs[0]!.yenidenGonderilecek).toBe(true);
    expect(talepSunucuya(ekran).teklifIstekleri).toEqual([{ firmaId: 3, gonderim: '2026-10-01', sonTarih: null, kalemIdleri: [K1, K2] }]);
    ekran.rfqs[0]!.kalemleriGonderildi = true;
    expect(talepSunucuya(ekran).teklifIstekleri[0]!.kalemleriGonderildi).toBe(true);
  });

  it('4441 a madde 7: form kalem bilgisi ekrana eşlenir, talep kaydında sunucuya gitmez', () => {
    const r = talepEkrana({ ...TALEP, kalemFormBilgileri: [{ kalemId: K1, istenenTeslim: '2026-12-20', aciklama: 'ORN pahlı' }, { kalemId: K2, istenenTeslim: null, aciklama: null }] });
    expect(r.items.map((i) => [i.formTeslim, i.formAciklama])).toEqual([['2026-12-20', 'ORN pahlı'], [undefined, undefined]]);
    expect(JSON.stringify(talepSunucuya(r))).not.toContain('ORN pahlı');
  });

  it('4441 a madde 7: form kalem bilgisi son sürümle ayrı komutla gider, dönen talep ekrana yazılır; reddedilirse false', async () => {
    const donen: Talep = { ...TALEP, surum: 7, kalemFormBilgileri: [{ kalemId: K1, istenenTeslim: '2026-12-20', aciklama: 'ORN pahlı' }] };
    const json = (d: number, g: unknown) => new Response(JSON.stringify(g), { status: d, headers: { 'content-type': 'application/json' } });
    const fetchSahte = vi.fn(async () => json(200, donen));
    vi.stubGlobal('fetch', fetchSahte);
    try {
      talepEkrana({ ...TALEP, surum: 6 });
      const kalemler = [{ kalemId: K1, istenenTeslim: '2026-12-20', aciklama: 'ORN pahlı' }];
      expect(await backend.formKalemleriYaz(TALEP.id, kalemler)).toBe(true);
      const [url, istek] = fetchSahte.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe(`/api/satin-alma-talepleri/${TALEP.id}/form-kalemleri`);
      expect(JSON.parse(String(istek.body))).toEqual({ kalemler, surum: 6 });
      expect(S.requests[TALEP.id]?.items.find((i) => i.id === K1)?.formTeslim).toBe('2026-12-20');
      fetchSahte.mockImplementation(async () => json(409, { hata: { kod: 'CAKISMA', ileti: 'Kayıt değişti.' } }));
      expect(await backend.formKalemleriYaz(TALEP.id, kalemler)).toBe(false);
      expect(await backend.formKalemleriYaz('00000000-0000-4000-8000-000000000999', kalemler)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("SAT-38: teslim tarihi stoktan (yalnız tamamlanınca), kalite GKK'dan ekrana eşlenir; sunucuya teslim bilgisi gitmez", () => {
    const r = talepEkrana(TALEP);
    expect(r.award?.mode).toBe('split');
    expect(r.award?.orders?.[QA]).toEqual({
      orderNo: 'SP-2026-001', poNo: 'SA-1', orderDate: '2026-10-07', expectedDate: '2026-10-14', vadeBaslangici: 'teslim', deliveredDate: '2026-10-13', kapanis: null, quality: 'partial', gkkBekleyen: 0, excess: [],
      teslimYeri: '', tedarikciAdresi: '', tedarikciNotu: '', icNot: '',
      logo: { durum: 'gonderildi', kayitNo: '4711', hata: null, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null, kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null, logodanAlindi: false },
    });
    const tek = talepEkrana({ ...TALEP, karar: { ...TALEP.karar!, mod: 'tek', teklifId: QA, bolunme: [], siparisler: [TALEP.karar!.siparisler[0]!] } });
    expect([tek.award?.mode, tek.award?.orderNo, tek.award?.poNo, tek.award?.quality]).toEqual(['single', 'SP-2026-001', 'SA-1', 'partial']);
    expect(talepSunucuya(tek).karar?.siparisler).toEqual([{ teklifId: QA, siparisNo: 'SA-1', siparisTarihi: '2026-10-07', beklenenTeslim: '2026-10-14', vadeBaslangici: 'teslim' }]);
    // Kısmi ya da bekleyen siparişte teslim tarihi boş görünür.
    expect(r.award?.orders?.[QB]?.deliveredDate).toBe('');
    // 4046: GKK bekleyen satır sayısı ekrana eşlenir; sunucu göndermezse 0.
    const bekleyen = talepEkrana({ ...TALEP, karar: { ...TALEP.karar!, siparisler: TALEP.karar!.siparisler.map((s, i) => (i === 1 ? { ...s, kalite: null, gkkBekleyen: 2 } : s)) } });
    expect([bekleyen.award?.orders?.[QA]?.gkkBekleyen, bekleyen.award?.orders?.[QB]?.gkkBekleyen]).toEqual([0, 2]);
  });

  it('5692: kalanı kapatılan siparişte kapanış ekrana gelir; bir kısmı geldiyse teslim günü son kabuldür (karne ve değerlendirme ona bakar), hiç gelmediyse boştur', () => {
    const kapali = (kapanis: 'kalani' | 'gelmeden') => talepEkrana({ ...TALEP, karar: { ...TALEP.karar!, siparisler: TALEP.karar!.siparisler.map((s, i) => (i === 0
      ? { ...s, teslimDurumu: 'kismi', kapanis, satirlar: s.satirlar.map((x) => ({ ...x, sonTeslimTarihi: kapanis === 'kalani' ? '2026-10-13' : null })) } : s)) } }).award?.orders?.[QA];
    expect(kapali('kalani')).toMatchObject({ kapanis: 'kalani', deliveredDate: '2026-10-13' });
    expect(kapali('gelmeden')).toMatchObject({ kapanis: 'gelmeden', deliveredDate: '' });
  });

  it('B-001: karar veren ekranda kişi no değil adıyla görünür; adı olmayan kararda boş; sunucuya ad gitmez', () => {
    expect(talepEkrana(TALEP).award?.by).toBe('Deneme Karar Veren');
    expect(talepEkrana({ ...TALEP, karar: { ...TALEP.karar!, kararVerenAdi: null } }).award?.by).toBe('');
    const geri = talepSunucuya(talepEkrana(TALEP)).karar;
    expect(geri?.kararVerenKisiId).toBe(7);
    expect(geri).not.toHaveProperty('kararVerenAdi');
  });

  it('SH1 a: kalanı aşan teslim sipariş satırında "fazla teslim" olarak ekrana gelir; sunucuya gitmez', () => {
    const OZET = { istenen: '36.5', gerceklesen: '38', birim: 'kg', fazla: '1.5', bildirilen: 0, durum: 'acik', kabul: null } as const;
    const asan = { ...TALEP.karar!.siparisler[0]!, satirlar: [{ ...TALEP.karar!.siparisler[0]!.satirlar[0]!, teslimAlinan: '38', fazlaTeslim: '1.5', fazla: OZET }] };
    const satirId = asan.satirlar[0]!.id;
    const tek = talepEkrana({ ...TALEP, karar: { ...TALEP.karar!, mod: 'tek', teklifId: QA, bolunme: [], siparisler: [asan] } });
    expect(tek.award?.excess).toEqual([{ satirId, item: 'Gres', ozet: OZET }]);
    const bol = talepEkrana({ ...TALEP, karar: { ...TALEP.karar!, siparisler: [asan, TALEP.karar!.siparisler[1]!] } });
    expect([bol.award?.orders?.[QA]?.excess, bol.award?.orders?.[QB]?.excess]).toEqual([[{ satirId, item: 'Gres', ozet: OZET }], []]);
    expect(talepSunucuya(tek).karar?.siparisler).toEqual([{ teklifId: QA, siparisNo: 'SA-1', siparisTarihi: '2026-10-07', beklenenTeslim: '2026-10-14', vadeBaslangici: 'teslim' }]);
  });

  it('3574-2a: sipariş değişikliği ayrı komutla son sürümle gider; öneri dönerse "onayda", uygulanırsa "uygulandi"; sunucu reddederse null', async () => {
    const fetchSahte = vi.fn(async () => new Response(JSON.stringify(TALEP), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchSahte);
    const govde = {
      teklifId: QA, satirlar: [{ kalemId: K1, miktar: '42.5', birim: 'adet', birimFiyat: '10', beklenenTeslim: null, notlar: '', iptal: false }],
      baslik: { vadeGun: 30, kdvOrani: null, teslimYeri: '', tedarikciNotu: '', icNot: '' }, gerekce: 'İhtiyaç arttı', teyitKisi: '', teyitTarihi: null,
    };
    try {
      talepEkrana(TALEP);
      expect(await backend.siparisDegistir(TALEP.id, govde)).toBe('uygulandi');
      const [url, istek] = fetchSahte.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe(`/api/satin-alma-talepleri/${TALEP.id}/siparis-degistir`);
      expect(JSON.parse(String(istek.body))).toEqual({ ...govde, surum: 4 });
      fetchSahte.mockImplementation(async () => new Response(JSON.stringify({ hata: { kod: 'YETKI_YOK', ileti: 'Yetkiniz yok.' } }), { status: 403, headers: { 'content-type': 'application/json' } }));
      expect(await backend.siparisDegistir(TALEP.id, govde)).toBeNull();
      expect(await backend.siparisDegistir('00000000-0000-4000-8000-000000000999', govde)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('4067: aynı talebin komutları sırayla gider; teslim yöntemi dönmeden basılan "Siparişi ver" yeni sürümle gider (409 yok)', async () => {
    const yanitlar: (() => void)[] = [];
    const govdeler: { url: string; surum: number }[] = [];
    let surum = TALEP.surum;
    const fetchSahte = vi.fn(async (url: string, istek: RequestInit) => {
      govdeler.push({ url, surum: (JSON.parse(String(istek.body)) as { surum: number }).surum });
      await new Promise<void>((coz) => yanitlar.push(coz));
      surum += 1;
      return new Response(JSON.stringify({ ...TALEP, surum }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchSahte);
    try {
      talepEkrana(TALEP);
      const yontem = backend.teslimYontemi(TALEP.id, 'firma_getirir');
      const siparis = backend.siparisVer(TALEP.id, { satirlar: [], basliklar: [], gerekce: '' } as never);
      await vi.waitFor(() => expect(govdeler).toHaveLength(1));
      expect(govdeler[0]!.url).toContain('/teslim-yontemi');
      yanitlar.shift()!();
      expect(await yontem).toBe(true);
      await vi.waitFor(() => expect(govdeler).toHaveLength(2));
      expect(govdeler[1]).toEqual({ url: `/api/satin-alma-talepleri/${TALEP.id}/siparis-ver`, surum: TALEP.surum + 1 });
      yanitlar.shift()!();
      expect(await siparis).toBe('verildi');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('2413 a: iptali geri al gerekçe ve son sürümle ayrı komutla gider; dönen durum ekrana yazılır, türetildiyse söylenir; 422 null döner', async () => {
    const iptal: Talep = { ...TALEP, durum: 'iptal', iptalNedeni: 'Deneme ihtiyaç kalktı', surum: 6 };
    const donen: Talep = { ...TALEP, durum: 'degerlendirme', iptalNedeni: '', surum: 7 };
    const json = (d: number, g: unknown) => new Response(JSON.stringify(g), { status: d, headers: { 'content-type': 'application/json' } });
    const fetchSahte = vi.fn(async () => json(200, { talep: donen, durum: 'degerlendirme', turetildi: true }));
    vi.stubGlobal('fetch', fetchSahte);
    try {
      talepEkrana(iptal);
      expect(await backend.iptaliGeriAl(TALEP.id, 'İhtiyaç yeniden doğdu')).toEqual({ durum: 'eval', turetildi: true });
      const [url, istek] = fetchSahte.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe(`/api/satin-alma-talepleri/${TALEP.id}/iptali-geri-al`);
      expect(JSON.parse(String(istek.body))).toEqual({ gerekce: 'İhtiyaç yeniden doğdu', surum: 6 });
      expect(S.requests[TALEP.id]?.status).toBe('eval');
      fetchSahte.mockImplementation(async () => json(422, { hata: { kod: 'GECERSIZ', ileti: 'Talep iptal edilmemiş.' } }));
      expect(await backend.iptaliGeriAl(TALEP.id, 'x')).toBeNull();
      expect(await backend.iptaliGeriAl('00000000-0000-4000-8000-000000000999', 'x')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('2414 a: birleştir seçilen kimliklerle gider ve kaynaklar yeniden okunur; ayır son sürümle gider; red null ve false döner', async () => {
    const json = (d: number, g: unknown) => new Response(JSON.stringify(g), { status: d, headers: { 'content-type': 'application/json' } });
    const KAYNAK = '00000000-0000-4000-8000-000000000002';
    const BIRLESIK: Talep = { ...TALEP, id: '00000000-0000-4000-8000-000000000003', no: 'ST-2026-003', durum: 'taslak', teklifler: [], teklifIstekleri: [], karar: null,
      kaynaklar: [{ talepId: TALEP.id, no: TALEP.no, talepEdenAdi: null, kalemIdleri: [K1], ihtiyacTarihi: null, birim: null, uretimEmriNo: null }], surum: 1 };
    const cagrilar: string[] = [];
    const fetchSahte = vi.fn(async (url: string) => {
      cagrilar.push(url);
      if (url.endsWith('/satin-alma-acilis')) return json(500, { hata: { kod: 'HATA', ileti: 'yüklenemedi' } });
      return json(200, BIRLESIK);
    });
    vi.stubGlobal('fetch', fetchSahte);
    try {
      expect(await backend.talepleriBirlestir([TALEP.id, KAYNAK])).toEqual({ id: BIRLESIK.id, no: 'ST-2026-003' });
      const [url, istek] = fetchSahte.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('/api/satin-alma-talepleri/birlestir');
      expect(JSON.parse(String(istek.body))).toEqual({ id: expect.any(String), talepIdleri: [TALEP.id, KAYNAK] });
      expect(cagrilar.some((u) => u.endsWith('/satin-alma-acilis'))).toBe(true);
      expect(S.requests[BIRLESIK.id]?.kaynaklar).toEqual([{ id: TALEP.id, no: TALEP.no, kalemIdleri: [K1] }]);
      expect(await backend.talepAyir(BIRLESIK.id)).toBe(true);
      const [url2, istek2] = fetchSahte.mock.calls.find((c) => String((c as unknown as [string])[0]).endsWith('/ayir')) as unknown as [string, RequestInit];
      expect(url2).toBe(`/api/satin-alma-talepleri/${BIRLESIK.id}/ayir`);
      expect(JSON.parse(String(istek2.body))).toEqual({ surum: 1 });
      fetchSahte.mockImplementation(async () => json(422, { hata: { kod: 'GECERSIZ', ileti: 'Talebin teklifi ya da kararı var.' } }));
      expect(await backend.talepleriBirlestir([TALEP.id, KAYNAK])).toBeNull();
      expect(await backend.talepAyir(BIRLESIK.id)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('D6 b: sipariş faturaları siparişin anahtarıyla okunur; bağ istek kimliğiyle gider, ağ kopunca aynı kimlikle yinelenir; sunucu reddederse null döner', async () => {
    const LISTE = { faturalar: [{ id: 7, belgeNo: 'DN-1', belgeTarihi: '2026-10-09', aciklama: null, bagli: true, baskaSipariste: false }], uyarilar: [] };
    const cevap = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
    const fetchSahte = vi.fn(async () => cevap(LISTE));
    vi.stubGlobal('fetch', fetchSahte);
    try {
      expect(await backend.siparisFaturalari(TALEP.id, QA)).toEqual(LISTE.faturalar);
      expect(String((fetchSahte.mock.calls[0] as unknown as [string])[0])).toBe(`/api/satin-alma-siparis-faturalari?talepId=${TALEP.id}&teklifId=${QA}`);
      fetchSahte.mockReset();
      fetchSahte.mockImplementationOnce(async () => { throw new TypeError('ağ koptu'); }).mockImplementation(async () => cevap(LISTE));
      expect(await backend.siparisFaturasiBagla(TALEP.id, QA, 7, true)).toEqual({ liste: LISTE.faturalar, uyarilar: [] });
      const istekler = fetchSahte.mock.calls.map((c) => c as unknown as [string, RequestInit]);
      expect(istekler.length).toBe(2);
      expect(istekler[0]![0]).toBe(`/api/satin-alma-talepleri/${TALEP.id}/siparis-faturasi`);
      expect(JSON.parse(String(istekler[0]![1].body))).toEqual({ teklifId: QA, belgeId: 7, bagla: true });
      const kimlikler = istekler.map(([, i]) => new Headers(i.headers).get(ISTEK_KIMLIGI_BASLIGI));
      expect(kimlikler[0]).toBeTruthy();
      expect(kimlikler[1]).toBe(kimlikler[0]);
      fetchSahte.mockImplementation(async () => cevap({ ...LISTE, uyarilar: ['Siparişin tamamı henüz teslim alınmadı.'] }));
      expect((await backend.siparisFaturasiBagla(TALEP.id, QA, 7, true))?.uyarilar).toEqual(['Siparişin tamamı henüz teslim alınmadı.']);
      fetchSahte.mockImplementation(async () => cevap({ hata: { kod: 'GECERSIZ', ileti: 'Fatura başka bir siparişe bağlı; önce oradan kaldırın.' } }, 422));
      expect(await backend.siparisFaturasiBagla(TALEP.id, QA, 7, true)).toBeNull();
      expect(await backend.siparisFaturalari(TALEP.id, QA)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('3984: kataloğa ekle araması malzeme ve hizmet kartlarını birlikte getirir; iki listede geçen kart bir kez gelir', async () => {
    const kart = (no: number, kod: string) => ({ no, kod, ad: `Deneme ${kod}`, birim: 'adet', kategori: null, katalogId: null, stokBirimi: null, birimKg: null, hammadde: false, ayrinti: [] });
    const json = (d: number, g: unknown) => new Response(JSON.stringify(g), { status: d, headers: { 'content-type': 'application/json' } });
    const fetchSahte = vi.fn(async (adres: string) => json(200, {
      malzemeler: new URL(adres, 'http://x').searchParams.get('tur') === 'hizmet' ? [kart(9, 'HZ-ORN-00001'), kart(1, 'HM-ORN-00001')] : [kart(1, 'HM-ORN-00001')],
    }));
    vi.stubGlobal('fetch', fetchSahte);
    try {
      const l = await backend.malzemeAra('ORN');
      expect(l.map((m) => m.kod)).toEqual(['HM-ORN-00001', 'HZ-ORN-00001']);
      const turler = fetchSahte.mock.calls.map((c) => new URL(String(c[0]), 'http://x').searchParams.get('tur')).sort();
      expect(turler).toEqual(['hizmet', 'malzeme']);
    } finally { vi.unstubAllGlobals(); }
  });

  it('S-03: düz http bağlamında (randomUUID yok) ekran kimliği yine üretilir, v4 biçiminde', () => {
    vi.stubGlobal('crypto', { getRandomValues: (b: Uint8Array) => b.fill(7) });
    try {
      expect(uid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('S-07 ve S-09: ağ kopunca yeni talep ekranda kalır, uyarı görünür; aynı kimlik ve aynı gövdeyle yeniden gider, gidince uyarı kalkar', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<span id="kayit-uyari" hidden></span>';
    // talepEkrana kimliği "sunucuda var" diye işaretler; ekran verisi yeni kimlikle kopyalanınca talep sunucuda yoktur (açma yolu).
    const yeni = { ...talepEkrana(TALEP), id: '00000000-0000-4000-8000-000000000778', status: 'draft' as const };
    let kopuk = true;
    const istekler: { kimlik: string | null; govde: string }[] = [];
    const fetchSahte = vi.fn(async (_url: string, i: RequestInit) => {
      istekler.push({ kimlik: new Headers(i.headers).get(ISTEK_KIMLIGI_BASLIGI), govde: String(i.body) });
      if (kopuk) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify({ ...TALEP, id: yeni.id, durum: 'taslak' }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchSahte);
    try {
      S.requests[yeni.id] = yeni;
      transport.write('requests', yeni.id, yeni);
      await vi.advanceTimersByTimeAsync(3_500);
      expect(istekler.length).toBeGreaterThanOrEqual(3);
      expect(document.getElementById('kayit-uyari')!.hidden).toBe(false);
      expect(S.requests[yeni.id]).toBeDefined();
      kopuk = false;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(document.getElementById('kayit-uyari')!.hidden).toBe(true);
      expect(new Set(istekler.map((x) => x.kimlik)).size).toBe(1);
      expect(new Set(istekler.map((x) => x.govde)).size).toBe(1);
      expect(S.requests[yeni.id]?.status).toBe('draft');
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('S-07: sunucu reddederse (4xx) yeniden denenmez, ekran sunucudan yeniden yüklenir', async () => {
    const yollar: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      yollar.push(url);
      return new Response(JSON.stringify({ hata: { kod: 'GECERSIZ', ileti: 'Olmaz.' } }), { status: 422, headers: { 'content-type': 'application/json' } });
    }));
    try {
      talepEkrana(TALEP);
      transport.write('requests', TALEP.id, talepEkrana(TALEP));
      await vi.waitFor(() => expect(yollar).toContain('/api/satin-alma-acilis'));
      expect(yollar.filter((u) => u.endsWith('/kaydet'))).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('5513: listede olmayan para birimiyle kayıttan sonra yalnız ayarlar yeniden okunur; listede olan para biriminde okunmaz', async () => {
    const ayarlar = {
      sirket: '', kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }, { paraBirimi: 'USD', kur: '45', aylikFaizYuzdesi: '0.9' }], agirliklar: { maliyet: 50, termin: 20, tedarikci: 20, garanti: 10 },
      gecerlilikGun: 15, enAzTeklif: 2, fiyatUyariYuzdesi: '10', kurTarihi: null, kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: false, surum: 2,
    };
    const yollar: string[] = [], eski = S.settings;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      yollar.push(url);
      return new Response(JSON.stringify(url.endsWith('/satin-alma-acilis') ? { ayarlar } : TALEP), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const okuma = () => yollar.filter((u) => u.endsWith('/satin-alma-acilis')).length;
    try {
      S.settings = { ...settings(), currencies: { TRY: { rate: 1, monthly: 3 } } as Settings['currencies'] };
      expect(settings().currencies.USD).toEqual({ rate: null, monthly: null });
      transport.write('requests', TALEP.id, talepEkrana(TALEP));
      await vi.waitFor(() => expect(S.settings!.currencies.USD).toEqual({ rate: 45, monthly: 0.9 }));
      transport.write('requests', TALEP.id, talepEkrana(TALEP));
      expect(await transport.yazimSonucu('requests', TALEP.id)).toBe(true);
      expect([yollar.filter((u) => u.endsWith('/kaydet')).length, okuma()]).toEqual([2, 1]);
    } finally {
      S.settings = eski;
      vi.unstubAllGlobals();
    }
  });

  it('K1 (3696): teklifin kaynağı geri gider (yoksa onaylayanın kaydı satın alma işi sayılıp 403 alır); sunucu reddedince yazım sonucu false', async () => {
    const ekran = talepEkrana(TALEP);
    expect(talepSunucuya(ekran).teklifler.map((q) => q.kaynak)).toEqual(['teklif', 'teklif']);
    const siparisli = talepEkrana({ ...TALEP, teklifler: [{ ...TALEP.teklifler[0]!, kaynak: 'siparis' }, TALEP.teklifler[1]!] });
    expect(talepSunucuya(siparisli).teklifler.map((q) => q.kaynak)).toEqual(['siparis', 'teklif']);
    expect(await transport.yazimSonucu('requests', 'hic-yazilmadi')).toBe(true);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ kod: 'YETKI_YOK', mesaj: 'Bu değişiklik için yetkiniz yok.' }), { status: 403, headers: { 'content-type': 'application/json' } })));
    try {
      transport.write('requests', TALEP.id, talepEkrana(TALEP));
      expect(await transport.yazimSonucu('requests', TALEP.id)).toBe(false);
      expect(transport.retNedeni('requests', TALEP.id)).toBe('Bu değişiklik için yetkiniz yok.');
      expect(transport.retNedeni('requests', 'hic-yazilmadi')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Değer eşlemesi: durum, öncelik ve sayılar; TRY teklifinde kur gönderilmez', () => {
    const r = talepEkrana(TALEP);
    expect([r.status, r.priority, r.items[1]?.qty, r.quotes[0]?.prices[K2], r.quotes[0]?.fxRate]).toEqual(['ordered', 'urgent', 36.5, 7.125, 41.25]);
    const g = talepSunucuya({ ...r, quotes: r.quotes.map((q) => ({ ...q, currency: 'TRY', fxRate: 5 })) });
    expect(g.teklifler.every((q) => q.kur === null)).toBe(true);
  });

  it('SA2 b: katalog kalemi karta bağlı yazılır; ad, kategori ve birim sunucuya gitmez, kartsız kalem yazılmaz', () => {
    const m = { id: K1, code: 'HM-00001', name: 'Karttaki ad', category: 'Metal', unit: 'kg', spec: 'SKF', notes: 'Not', aliases: ['6205'], createdAt: 1, malzemeNo: 7 };
    expect(katalogSunucuya(m, 3)).toEqual({ id: K1, malzemeNo: 7, ozellik: 'SKF', notlar: 'Not', takmaAdlari: ['6205'], surum: 3 });
    expect(() => katalogSunucuya({ ...m, malzemeNo: undefined }, null)).toThrow('malzeme kartına');
  });

  it('SAT-41 S5 a: finansta pasif firma ekrana active:false gelir; seçim listelerinde adın yanına (pasif) yazılır, aktifte ve bilinmeyende yazılmaz', () => {
    const ted: Tedarikci = {
      firmaId: 3, ad: 'Deneme Tedarik', vergiNo: null, yetkili: null, telefon: null, eposta: null, sehir: null, firmaAktif: true, firmaSurum: 2,
      durum: 'onayli', kaliteDurumu: null, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: 1, olusturma: '2026-10-01T08:00:00.000Z',
    };
    const aktif = tedarikciEkrana(ted);
    const pasif = tedarikciEkrana({ ...ted, firmaId: 4, firmaAktif: false });
    expect([aktif.active, pasif.active]).toEqual([true, false]);
    expect([pasifEki(aktif), pasifEki(pasif), pasifEki({})]).toEqual(['', ' (pasif)', '']);
    // 4441 a madde 4: formlardaki cari kodu sunucudan gelir; yoksa alan yok.
    expect([aktif.cariKodu, tedarikciEkrana({ ...ted, cariKodu: 'ORN-CARI-3' }).cariKodu]).toEqual([undefined, 'ORN-CARI-3']);
  });

  it('236 a: ekranın tedarikçi durumu Kalite Merkezi onayından türer; Aday ve Askıda askıda işaretlenir, kaydı olmayan Kalite kaydı yok görünür (3279 a)', () => {
    const ted: Tedarikci = {
      firmaId: 5, ad: 'Deneme Kalite', vergiNo: null, yetkili: null, telefon: null, eposta: null, sehir: null, firmaAktif: true, firmaSurum: 1,
      durum: 'askida', kaliteDurumu: null, puan: 3, notlar: '', kategoriler: [], degerlendirmeler: [], surum: 1, olusturma: '2026-10-01T08:00:00.000Z',
    };
    const durumu = (kaliteDurumu: Tedarikci['kaliteDurumu']) => { const e = tedarikciEkrana({ ...ted, kaliteDurumu }); return [e.status, e.kaliteDurumu]; };
    // Satın almanın eski durum sütunu (burada askida) ekranın durumunu belirlemez.
    expect(durumu(null)).toEqual(['unregistered', null]);
    expect(durumu('Onaylı')).toEqual(['approved', 'Onaylı']);
    expect(durumu('Şartlı onaylı')).toEqual(['trial', 'Şartlı onaylı']);
    expect(durumu('Aday')).toEqual(['suspended', 'Aday']);
    expect(durumu('Askıda')).toEqual(['suspended', 'Askıda']);
  });
});

// 3442-6 (Test T1): ekranda seçilen ödeme yöntemi gövdeye gider, sunucudan geleni geri okunur. Yazma kırılırsa sunucu alansız
// gövdede saklananı koruduğu için eski değer sessizce kalır; bu yüzden gidiş ve dönüş ayrı ölçülür.
describe('3442-6 teklifin ödeme yöntemi', () => {
  const ilk = (t: ReturnType<typeof talepSunucuya>) => t.teklifler.find((q) => q.id === QA)!;
  it('sunucudan gelen yöntem ekrana, ekrandaki yöntem gövdeye gider; boş seçim null, hiç bilinmeyen alan gönderilmez', () => {
    const t: Talep = { ...TALEP, teklifler: [{ ...TALEP.teklifler[0]!, odemeYontemi: 'cek' }, TALEP.teklifler[1]!] };
    const r = talepEkrana(t);
    expect(r.quotes.find((q) => q.id === QA)?.payMethod).toBe('cek');
    expect(ilk(talepSunucuya(r)).odemeYontemi).toBe('cek');
    r.quotes.find((q) => q.id === QA)!.payMethod = 'senet';
    expect(ilk(talepSunucuya(r)).odemeYontemi).toBe('senet');
    r.quotes.find((q) => q.id === QA)!.payMethod = null;
    expect(ilk(talepSunucuya(r)).odemeYontemi).toBeNull();
    // Alanı hiç taşımayan teklif (eski istemci ya da sunucu alanı göndermedi): gövdede alan yok, sunucu saklananı korur.
    const eski = talepEkrana(TALEP);
    expect('payMethod' in eski.quotes.find((q) => q.id === QB)!).toBe(false);
    expect('odemeYontemi' in talepSunucuya(eski).teklifler.find((q) => q.id === QB)!).toBe(false);
  });
});
