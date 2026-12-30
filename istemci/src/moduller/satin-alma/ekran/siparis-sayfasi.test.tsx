import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, SiparisFasonu, SiparisTakibiCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SiparisIrsaliyeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { fireEvent, screen, within } from '@testing-library/react';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import '../merkez/store.ts';
import { V } from '../merkez/store.ts';
import { siparisAc } from '../merkez/ui.ts';
import { acilisOku, hedefAdres, merkezAc } from '../merkez/bagla.ts';
import { YAZAN_OTURUM, ekranliBagla, talepYuklendi, testOturumuYaz } from '../merkez/test-ekrani.ts';

// 4453 (kullanıcı 13.12 18:09, A seçeneği): Siparişler listesinden açılan siparişin sayfası talep sayfası düzeninde: başlıkta sipariş no ve
// tedarikçi, durum rozeti, iki sütun bilgi, aşama şeridi ve sekmeler; seçili sekmenin içeriği altta. Veriler uydurmadır (ORN-).
const K1 = '00000000-0000-4000-8000-000000044531';
const K2 = '00000000-0000-4000-8000-000000044532';
const QA = '00000000-0000-4000-8000-0000000445a1';
const TALEP: Talep = {
  id: '00000000-0000-4000-8000-000000044530', no: 'ST-ORN-4453', baslik: 'ORN çubuk alımı', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN Kişi', teslimYontemi: null,
  uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'siparis_verildi', iptalNedeni: '', agirliklar: null,
  kalemler: [
    { id: K1, katalogId: null, ad: 'ORN-MIL-40', ozellik: '', miktar: '10', birim: 'adet', kategori: '' },
    { id: K2, katalogId: null, ad: 'ORN-LAMA-20', ozellik: '', miktar: '4', birim: 'kg', kategori: '' },
  ],
  teklifIstekleri: [],
  teklifler: [{ id: QA, firmaId: 3, tedarikciAdi: 'ORN Tedarik', teklifTarihi: '2026-10-05', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null,
    teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: K1, birimFiyat: '100' }, { kalemId: K2, birimFiyat: '50' }] }],
  karar: {
    mod: 'tek', teklifId: QA, bolunme: [], gerekce: '', kararVerenKisiId: 7, kararVerenAdi: 'ORN Alıcı', kararTarihi: '2026-10-06', ogrenilenler: '', sabitKurlar: [],
    siparisler: [{ teklifId: QA, no: 'SP-ORN-4453', siparisNo: 'ORN-DIS-9', siparisTarihi: '2026-10-07', beklenenTeslim: '2026-10-20', vadeBaslangici: 'teslim', teslimDurumu: 'kismi', kalite: null, logo: null,
      satirlar: [
        { id: 51, kalemId: K1, miktar: '10', birim: 'adet', teslimAlinan: '4', sonTeslimTarihi: '2026-10-10', fazlaTeslim: null },
        { id: 52, kalemId: K2, miktar: '4', birim: 'kg', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null },
      ] }],
  },
  onaylar: [{ id: '00000000-0000-4000-8000-0000000445d1', zaman: '2026-10-06T10:00:00.000Z', kisiId: 9, kisiAdi: 'ORN Müdür', sonuc: 'onay', dortGozsuz: false, notlar: '' }],
  hareketler: [], senaryolar: [], surum: 3, olusturma: '2026-10-01T08:00:00.000Z', guncelleme: '2026-10-07T08:00:00.000Z',
};
const ACILIS: AcilisCevabi = {
  kullanici: { id: 7, ad: 'ORN Alıcı' }, talepler: [TALEP], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};
const TAKIP: SiparisTakibiCevabi = { siparisler: [{ teklifId: QA, satirIdleri: [51, 52], paraBirimi: 'TRY', kdvOrani: '20', kdvElle: false, kdvSecenekleri: ['0', '10', '20'],
  faturalar: [{ belgeNo: 'ORN-FT-1', belgeTarihi: '2026-10-12', vade: '2026-11-11' }], odemePlani: [{ tur: 'vade', vade: '2026-11-11', yontem: 'banka', tutar: '1440' }] }] };
const IRSALIYE: SiparisIrsaliyeleriCevabi = { irsaliyeler: [{ siparisSatirId: 51, malKabulId: 8, malKabulNo: 'MK-ORN-8', irsaliyeNo: 'ORN-IRS-8', zaman: '2026-10-10T07:00:00.000Z', belgeler: [] }] };
// Bölünmüş talep: K1 A tedarikçisinden, K2 B tedarikçisinden; her siparişin kendi irsaliyesi ve faturası.
const QB = '00000000-0000-4000-8000-0000000445b1';
const BOLUNMUS: Talep = {
  ...TALEP, id: '00000000-0000-4000-8000-000000044540', no: 'ST-ORN-4454',
  teklifler: [TALEP.teklifler[0]!, { ...TALEP.teklifler[0]!, id: QB, firmaId: 4, tedarikciAdi: 'ORN Tedarik B' }],
  karar: {
    ...TALEP.karar!, mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: K1, teklifId: QA }, { kalemId: K2, teklifId: QB }],
    siparisler: [
      { ...TALEP.karar!.siparisler[0]!, no: 'SP-ORN-A', satirlar: [TALEP.karar!.siparisler[0]!.satirlar[0]!] },
      { ...TALEP.karar!.siparisler[0]!, teklifId: QB, no: 'SP-ORN-B', siparisNo: '', teslimDurumu: 'bekleniyor', satirlar: [TALEP.karar!.siparisler[0]!.satirlar[1]!] },
    ],
  },
};
const BOLUNMUS_TAKIP: SiparisTakibiCevabi = { siparisler: [
  { ...TAKIP.siparisler[0]!, satirIdleri: [51], faturalar: [{ belgeNo: 'ORN-FT-A', belgeTarihi: '2026-10-12', vade: '2026-11-11' }] },
  { ...TAKIP.siparisler[0]!, teklifId: QB, satirIdleri: [52], faturalar: [{ belgeNo: 'ORN-FT-B', belgeTarihi: '2026-10-14', vade: '2026-11-13' }] },
] };
const BOLUNMUS_IRSALIYE: SiparisIrsaliyeleriCevabi = { irsaliyeler: [
  { siparisSatirId: 51, malKabulId: 8, malKabulNo: 'MK-ORN-8', irsaliyeNo: 'ORN-IRS-A', zaman: '2026-10-10T07:00:00.000Z', belgeler: [] },
  { siparisSatirId: 52, malKabulId: 9, malKabulNo: 'MK-ORN-9', irsaliyeNo: 'ORN-IRS-B', zaman: '2026-10-11T07:00:00.000Z', belgeler: [] },
] };
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200, headers: { 'content-type': 'application/json' } });

afterEach(() => { vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; V.siparis = null; V.siparisSekme = 'kalemler'; });

interface Acilis { takipDurumu?: number; fiyatGorur?: boolean; talep?: Talep; takip?: SiparisTakibiCevabi; irsaliye?: SiparisIrsaliyeleriCevabi; teklif?: string; ac?: boolean }
async function siparisiAc({ takipDurumu = 200, fiyatGorur = true, talep = TALEP, takip = TAKIP, irsaliye = IRSALIYE, teklif = QA, ac = true }: Acilis = {}): Promise<{ kok: HTMLElement; kapat: () => void; gidilen: string[] }> {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = String(adres).replace('/api', '');
    if (yol === `/satin-alma-talepleri/${talep.id}/siparis-takibi`) return takipDurumu === 200 ? json(takip) : new Response('{}', { status: takipDurumu });
    if (yol.startsWith('/stok/siparis-irsaliyeleri')) return json(irsaliye);
    if (yol.includes('/cizimler')) return json({ cizimler: [], kaldirilanlar: [] });
    return json({ ...ACILIS, talepler: [talep] });
  }));
  const kok = document.createElement('div');
  document.body.append(kok);
  const gidilen: string[] = [];
  const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: (a) => { gidilen.push(a); }, fiyatGorur });
  await vi.waitFor(() => expect(talepYuklendi(talep.id)).toBe(true));
  if (ac) {
    siparisAc(talep.id, teklif);
    await vi.waitFor(() => expect(kok.querySelector('[data-sp-bolum]')).not.toBeNull());
  }
  return { kok, kapat, gidilen };
}
const sekmeler = (kok: HTMLElement) => [...kok.querySelectorAll<HTMLElement>('[role="tab"]')];
const sekme = (kok: HTMLElement, ad: string) => sekmeler(kok).find((s) => s.textContent?.includes(ad))!;
const ozet = (kok: HTMLElement) => [...kok.querySelectorAll('.sa-ekran-siparis .tc-sayi-karti')].map((k) => [k.querySelector('.tc-sayi-baslik')?.textContent, k.querySelector('.tc-sayi-okunan')?.textContent ?? k.querySelector('.tc-sayi-deger')?.textContent]);
const bolum = (kok: HTMLElement) => kok.querySelector<HTMLElement>('[data-sp-bolum]')!;

describe('4453 siparişin sayfası (talep sayfası düzeni)', () => {
  // 5672: K1'in 10'undan 4'ü geldi, K2 hiç gelmedi; termin 20.10.2026.
  const iptalBandi = async (kalemler: string[], g: { talep?: Talep; teklif?: string; siparis?: Partial<NonNullable<Talep['karar']>['siparisler'][number]>; okuyan?: boolean } = {}): Promise<string | null> => {
    const taban = g.talep ?? TALEP;
    const talep: Talep = { ...taban, iptalEmirler: kalemler.map((kalemId) => ({ kalemId, emirNo: `UE-ORN-${kalemId === K1 ? '1' : '2'}` })), emirliKalemler: [K1, K2],
      karar: { ...taban.karar!, siparisler: taban.karar!.siparisler.map((x) => ({ ...x, ...g.siparis })) } };
    testOturumuYaz(g.okuyan ? { ...YAZAN_OTURUM, islemler: ['satin-alma.oku'] } : YAZAN_OTURUM);
    const { kok, kapat } = await siparisiAc({ talep, ...(g.teklif === undefined ? {} : { teklif: g.teklif }) });
    const metin = [...kok.querySelectorAll('.sa-ekran-siparis .tc-bant')].map((b) => b.textContent ?? '').find((t) => t.includes('iptal edildi')) ?? null;
    kapat();
    return metin;
  };
  const LOGODA = { durum: 'gonderildi', kayitNo: 'ORN-L-1', hata: null, iptalDurumu: null, iptalHata: null, kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null, logodanAlindi: false } as never;
  it('5672: emri iptal edilen siparişte bant emri, beklenen miktarı ve geçen termini yazar; önerilen iş siparişin hâline ve yetkiye göre', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-25T09:00:00+03:00'));
    try {
      const bas = 'Siparişin üretim emri iptal edildiUE-ORN-1 için 6 adet bekleniyor, termini 20.10.2026 tarihinde geçti. Malzeme gerekmiyorsa ';
      const son = async (kalemler: string[], g?: Parameters<typeof iptalBandi>[1]): Promise<string> => /gerekmiyorsa (.*)$/.exec((await iptalBandi(kalemler, g))!)![1]!;
      const satirlar = TALEP.karar!.siparisler[0]!.satirlar;
      const gelmedi = { satirlar: satirlar.map((x) => ({ ...x, teslimAlinan: null })) };
      const duzenle = 'siparişi düzenleyip miktarı düşürün ya da satırı iptal edin.';
      expect(await iptalBandi([K1])).toBe(bas + duzenle);
      expect(await iptalBandi([K1, K2], { siparis: { logo: LOGODA } })).toBe('Siparişin üretim emirleri iptal edildiUE-ORN-1, UE-ORN-2 için 6 adet bekleniyor, termini 20.10.2026 tarihinde geçti; 4 kg bekleniyor, termini 20.10.2026 tarihinde geçti. Malzeme gerekmiyorsa kalanı kapatın.');
      // Kalanı kapatmak öteki emrin malını da keser; satır kilitli değilse düzenlenir, Logo'da irsaliyeliyse kilitlidir.
      expect(await son([K1], { siparis: { logo: LOGODA, ...gelmedi } })).toBe(duzenle);
      expect(await son([K1], { siparis: { logo: LOGODA } })).toBe('tedarikçiyle görüşün.');
      // Hiç mal gelmemiş siparişin bütün satırları iptal edilemez.
      expect(await son([K1, K2], { siparis: gelmedi })).toBe('talebi iptal edin; sipariş de kalkar.');
      expect(await son([K2], { talep: BOLUNMUS, teklif: QB }), 'talep iptali öteki tedarikçinin siparişini de kaldırır').toBe('tedarikçiyle görüşün.');
      expect(await son([K1], { siparis: { logo: { ...(LOGODA as object), logodanAlindi: true } as never } })).toBe("siparişi Logo'da değiştirin.");
      expect(await son([K1], { okuyan: true })).toBe('satın almaya haber verin.');
    } finally { vi.useRealTimers(); }
  });
  it('5672: bant yalnız emri iptal edilen kalemin siparişinde; tamamı gelen, kalanı kapatılan ve iptal edilen siparişte yok', async () => {
    expect(await iptalBandi([])).toBeNull();
    expect(await iptalBandi([K1], { talep: BOLUNMUS, teklif: QA })).toContain('UE-ORN-1 için 6 adet bekleniyor');
    expect(await iptalBandi([K1], { talep: BOLUNMUS, teklif: QB })).toBeNull();
    const satirlar = TALEP.karar!.siparisler[0]!.satirlar;
    expect(await iptalBandi([K1], { siparis: { satirlar: [{ ...satirlar[0]!, teslimAlinan: '10' }, satirlar[1]!] } })).toBeNull();
    // İade edilip yenisi beklenen malın günü iade günüdür (sunucudaki öneriyle aynı kural).
    expect(await iptalBandi([K1], { siparis: { satirlar: [{ ...satirlar[0]!, iadeBekleme: '2999-01-05' }, satirlar[1]!] } })).toContain('6 adet bekleniyor. ');
    for (const alan of ['kapatmaDurumu', 'iptalDurumu']) expect(await iptalBandi([K1], { siparis: { logo: { ...(LOGODA as object), [alan]: 'bekliyor' } as never } }), alan).toBeNull();
  });
  it('4921: onaylı olmayan tedarikçiye verilen siparişte durum, gerekçe, yazan ve zaman; onaylıda satır yok; fiyat görmeyende gerekçe metni yok', async () => {
    const satir = (kok: HTMLElement) => [...kok.querySelectorAll('.sa-ekran-siparis .tc-bilgi-satir')].find((s) => s.querySelector('dt')?.textContent === 'Onaylı olmayan tedarikçi')?.querySelector('dd') ?? null;
    const ile = (gerekce: string | null): Talep => ({ ...TALEP, karar: { ...TALEP.karar!, siparisler: [{ ...TALEP.karar!.siparisler[0]!,
      onaysizTedarikci: { durum: 'aday', gerekce, kisiAdi: 'ORN Alıcı', zaman: new Date(2026, 9, 7, 14, 5).toISOString() } }] } });
    const ilk = await siparisiAc({ talep: ile('ORN tek kaynak') });
    expect([...satir(ilk.kok)!.querySelectorAll('.sa-sp-onaysiz > *')].map((x) => x.textContent)).toEqual(['Aday', 'ORN tek kaynak', 'ORN Alıcı, 07.10.2026 14:05']);
    ilk.kapat();
    const kilitli = await siparisiAc({ talep: ile(null) });
    expect([...satir(kilitli.kok)!.querySelectorAll('.sa-sp-onaysiz > *')].map((x) => x.textContent)).toEqual(['Aday', 'ORN Alıcı, 07.10.2026 14:05']);
    kilitli.kapat();
    const onayli = await siparisiAc();
    expect(satir(onayli.kok)).toBeNull();
    onayli.kapat();
  });
  it('başlıkta no, altında tedarikçi ve durum; özet kartları, bilgi, aşama şeridi ve beş sekme; açılışta Kalemler', async () => {
    const { kok, kapat } = await siparisiAc();
    // 4545: uzun firma adı başlığı kırmasın diye başlık yalnız sipariş no; tedarikçi alt satırda bir kez.
    expect(kok.querySelector('.tc-sbaslik-ad')?.textContent).toBe('SP-ORN-4453');
    expect(kok.querySelector('.sa-ekran-siparis .sa-sp-tedarikci')?.textContent).toBe('ORN Tedarik');
    expect(kok.querySelector('.sa-ekran-siparis .sa-tek-bilgi')?.textContent).toContain('Kısmi geldi');
    expect(ozet(kok)).toEqual([['Teslim', '0/2 kalem'], ['Beklenen teslim', '20.10.2026'], ['Tutar', '1.200 ₺'], ['Ödeme', '30 gün']]);
    const bilgi = [...kok.querySelectorAll('.sa-ekran-siparis .tc-bilgi-satir')].map((s) => [s.querySelector('dt')!.textContent, s.querySelector('dd')!.textContent]);
    expect(bilgi).toEqual(expect.arrayContaining([['Dış sipariş no', 'ORN-DIS-9'], ['Talep', 'ST-ORN-4453']]));
    expect(bilgi.map((b) => b[0])).not.toContain('Tedarikçi');
    expect(bilgi.map((b) => b[0])).not.toContain('Kalemler');
    expect([...kok.querySelectorAll('.sa-ekran-siparis .tc-asamalar > li')].map((l) => l.textContent)).toEqual([
      expect.stringContaining('Sipariş'), expect.stringContaining('Teslim'), expect.stringContaining('Kalite'), expect.stringContaining('Fatura'),
    ]);
    // Kısmi teslimde sıradaki aşama Teslim; gelen kalem sayısı şeritte tekrar yazılmaz (Teslim kartında).
    await vi.waitFor(() => expect(kok.querySelector('.sa-ekran-siparis .tc-asamalar > li[aria-current="step"]')?.textContent).toBe('TeslimSırada'));
    await vi.waitFor(() => expect(sekmeler(kok).map((s) => s.textContent?.replace(/[\d()]/g, '').trim())).toEqual(['Kalemler', 'Mal kabul ve irsaliye', 'Kalite', 'Fatura ve ödeme', 'Hareketler ve geçmiş']));
    expect(sekme(kok, 'Kalemler').getAttribute('aria-selected')).toBe('true');
    // Gövde yalnız seçili sekme: yalnız bu siparişin kalemleri, teslim alınan ve kalan.
    expect(kok.querySelectorAll('[data-sp-bolum]')).toHaveLength(1);
    expect(bolum(kok).dataset.spBolum).toBe('kalemler');
    expect(bolum(kok).textContent).toContain('ORN-MIL-40');
    expect(bolum(kok).querySelector('td[data-l="Kalan"]')?.textContent).toContain('6');
    // 4545: satırda teslim çubuğu (gelen / sipariş miktarı) ve tabloda toplam.
    expect([...bolum(kok).querySelectorAll<HTMLProgressElement>('.sa-sp-cubuk progress')].map((p) => [p.value, p.max])).toEqual([[4, 10], [0, 4]]);
    expect(bolum(kok).querySelector('.sa-sp-toplam')?.textContent).toContain('1.200,00');
    kapat();
  });

  // Beklenen teslim ve Ödeme kartlarının metni bugüne ve teklife bağlıdır: saat sabitlenir (termin 20.10.2026).
  const kart = (kok: HTMLElement, ad: string) => [...kok.querySelectorAll<HTMLElement>('.sa-ekran-siparis .tc-sayi-karti')].find((k) => k.querySelector('.tc-sayi-baslik')?.textContent === ad)!;
  const altMetin = (kok: HTMLElement, ad: string) => kart(kok, ad).querySelector('.tc-sayi-alt')?.textContent;
  it('4545: termini geçmiş sipariş: Beklenen teslim kartı hata tonunda, "N gün gecikti"', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-25T09:00:00+03:00'));
    const { kok, kapat } = await siparisiAc();
    try {
      expect(kart(kok, 'Beklenen teslim').dataset.ton).toBe('hata');
      expect(altMetin(kok, 'Beklenen teslim')).toBe('5 gün gecikti');
    } finally { kapat(); vi.useRealTimers(); }
  });
  it('4545: termini gelmemiş sipariş: ton yok, kalan gün; yarın ve bugün adıyla', async () => {
    for (const [gun, metin] of [['2026-10-17', '3 gün kaldı'], ['2026-10-19', 'Yarın'], ['2026-10-20', 'Bugün']] as const) {
      vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${gun}T09:00:00+03:00`));
      const { kok, kapat } = await siparisiAc();
      try {
        expect(kart(kok, 'Beklenen teslim').dataset.ton).toBeUndefined();
        expect(altMetin(kok, 'Beklenen teslim')).toBe(metin);
      } finally { kapat(); document.body.innerHTML = ''; vi.useRealTimers(); }
    }
  });
  it('4829: malın hepsi gelip bir kısmı iade edildiyse Beklenen teslim kartı geçmiş termine "Bugün" ya da gecikme yazmaz, yenisinin beklendiğini yazar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-25T09:00:00+03:00'));
    const s = TALEP.karar!.siparisler[0]!;
    const { kok, kapat } = await siparisiAc({ talep: { ...TALEP, karar: { ...TALEP.karar!, siparisler: [{ ...s, satirlar: [
      { ...s.satirlar[0]!, teslimAlinan: '7', iadeEdilen: '3', iadeBekleme: '2026-10-25' }, { ...s.satirlar[1]!, teslimAlinan: '4' }] }] } } });
    try {
      expect(kart(kok, 'Beklenen teslim').dataset.ton).toBeUndefined();
      expect(altMetin(kok, 'Beklenen teslim')).toBe('İade edilenin yenisi bekleniyor');
      expect(within(kok).getAllByText('İade edildi, 3 adet bekleniyor').length).toBeGreaterThan(0);
    } finally { kapat(); vi.useRealTimers(); }
  });
  it('4545: Ödeme kartı vade ve avansı tekliften okur: vadesiz teklif Peşin, avanssız teklif "avanssız"', async () => {
    const pesin: Talep = { ...TALEP, teklifler: [{ ...TALEP.teklifler[0]!, vadeGun: 0, avansYuzdesi: '20' }] };
    let a = await siparisiAc({ talep: pesin });
    try {
      expect(ozet(a.kok).find((o) => o[0] === 'Ödeme')?.[1]).toBe('Peşin');
      expect(altMetin(a.kok, 'Ödeme')).toBe('Teslimde, %20 avans');
    } finally { a.kapat(); document.body.innerHTML = ''; }
    a = await siparisiAc();
    try {
      expect(ozet(a.kok).find((o) => o[0] === 'Ödeme')?.[1]).toBe('30 gün');
      expect(altMetin(a.kok, 'Ödeme')).toBe('Vade, avanssız');
    } finally { a.kapat(); }
  });

  it('4468: Logo hatası sayfada uzun metin yazmaz; Logo satırında kısa rozet, basınca tam metin balonda', async () => {
    const UZUN = "Logo lisansı dolu. Logo'da boş kullanıcı lisansı yok; okuma sürüyor, yazmalar bekliyor.";
    const logo = { durum: 'hata' as const, kayitNo: null, hata: UZUN, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null, kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null, logodanAlindi: false };
    const talep = { ...TALEP, karar: { ...TALEP.karar!, siparisler: TALEP.karar!.siparisler.map((x) => ({ ...x, logo })) } } as Talep;
    const { kok, kapat } = await siparisiAc({ talep });
    const satir = [...kok.querySelectorAll<HTMLElement>('.sa-ekran-siparis .tc-bilgi-satir')].find((s) => s.querySelector('dt')?.textContent === 'Logo')!;
    expect(satir.querySelector('dd')!.textContent).toBe('Logo: lisansı dolu');
    expect(kok.textContent).not.toContain('boş kullanıcı lisansı');
    fireEvent.click(within(satir).getByRole('button', { name: /Logo: lisansı dolu\. Logo durumu: ayrıntı/ }));
    expect((await screen.findByRole('dialog', { name: 'Logo durumu' })).textContent).toContain(UZUN);
    kapat();
  });
  it('4708: fason siparişte "Fason gidiş ve dönüş" sekmesi: özet, sefer satırları ve notlar; bilgide sipariş sebebi adımıyla', async () => {
    const sefer = { isEmriId: 77, giden: null, donen: null, hurda: null, depoda: 0, belgeNo: null, kisiAdi: 'ORN Depocu', gerekce: null };
    const fason: SiparisFasonu = {
      adimlar: [{ isEmriId: 77, emirNo: 'ORN-UE-1', opNo: 20, ad: 'ORN Kaplama', acik: true, siparisSayisi: 2, teslimYeri: 'ORN Sonraki', kaynaktaMuayene: true }],
      siparisAdedi: 10, giden: 9, donen: 4, hurda: 1, depoda: 3, firmada: 1, donmeyen: 0,
      hareketler: [
        { ...sefer, anahtar: 'hareket:1', tarih: '2026-10-08', yon: 'gidis', giden: 6, firmadaKalan: 6 },
        { ...sefer, anahtar: 'hareket:2', tarih: '2026-10-10', yon: 'donus', donen: 4, hurda: 1, firmadaKalan: 1, belgeNo: 'MK-ORN-8' },
        { ...sefer, anahtar: 'hareket:3', tarih: '2026-10-11', yon: 'gidis', giden: 3, depoda: 3, firmadaKalan: 1, gerekce: '<b>ORN</b> not' },
      ],
    };
    const { kok, kapat } = await siparisiAc({ talep: { ...TALEP, sebep: 'fason' }, takip: { siparisler: [{ ...TAKIP.siparisler[0]!, fason }] } });
    await vi.waitFor(() => expect(sekmeler(kok).map((s) => s.textContent?.replace(/[()]/g, '').trim())[1]).toMatch(/^Fason gidiş ve dönüş\s*3\b/));
    const bilgi = [...kok.querySelectorAll('.sa-ekran-siparis .tc-bilgi-satir')].map((s) => [s.querySelector('dt')!.textContent, s.querySelector('dd')!.textContent]);
    expect(bilgi).toContainEqual(['Sipariş sebebi', 'Fason adım · ORN-UE-1 · OP 20 ORN Kaplama']);
    fireEvent.click(sekme(kok, 'Fason gidiş ve dönüş'));
    await vi.waitFor(() => expect(bolum(kok).dataset.spBolum).toBe('fason'));
    const b = bolum(kok);
    expect([...b.querySelectorAll('.sa-si-ozet > div')].map((d) => [d.querySelector('dt')!.textContent, d.querySelector('dd')!.textContent]))
      .toEqual([['Sipariş', '10 adet'], ['Giden', '9'], ['Dönen', '4'], ['Hurda', '1'], ['Firmada', '1'], ['Depodan çıkacak', '3']]);
    const hucreler = [...b.querySelectorAll('tr[data-sefer]')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
    expect(hucreler).toEqual([
      ['08.10.2026', 'Gidiş', '6', '–', '–', '6', '–', 'ORN Depocu'],
      ['10.10.2026', 'Dönüş', '–', '4', '1', '1', 'MK-ORN-8', 'ORN Depocu'],
      ['11.10.2026', 'Gidiş 3 adet depodan çıkmadı <b>ORN</b> not', '3', '–', '–', '1', '–', 'ORN Depocu'],
    ]);
    expect(b.textContent).toContain('Teslim yeri: ORN Sonraki. Kaynağında muayene var.');
    expect(b.textContent).toContain('adımının 2 siparişi var');
    kapat();
  });

  it('4708: ortak olmayan siparişte Gönderilecek yazar; gidişi olmayan siparişte boş durum; kapanan adımda dönmeyen adet', async () => {
    const adim = { isEmriId: 77, emirNo: 'ORN-UE-1', opNo: 20, ad: null, acik: false, siparisSayisi: 1, teslimYeri: null, kaynaktaMuayene: false };
    const fason: SiparisFasonu = { adimlar: [adim], siparisAdedi: 10, giden: 4, donen: 0, hurda: 0, depoda: 0, firmada: 0, donmeyen: 4, hareketler: [] };
    const { kok, kapat } = await siparisiAc({ takip: { siparisler: [{ ...TAKIP.siparisler[0]!, fason }] } });
    await vi.waitFor(() => expect(sekme(kok, 'Fason gidiş ve dönüş')).toBeTruthy());
    fireEvent.click(sekme(kok, 'Fason gidiş ve dönüş'));
    await vi.waitFor(() => expect(bolum(kok).dataset.spBolum).toBe('fason'));
    expect([...bolum(kok).querySelectorAll('.sa-si-ozet > div')].at(-1)?.textContent).toBe('Gönderilecek6');
    for (const m of ['Adım kapandı; 4 adet dönmedi.', 'Henüz gidiş yok.']) expect(bolum(kok).textContent).toContain(m);
    expect(bolum(kok).textContent, 'fabrikaya dönen adımda siparişin teslim yeri yinelenmez').not.toContain('Teslim yeri');
    kapat();
  });

  it('4827: gönderilebilenden fazla giden fason parça başlıkta rozet, sekmede sayıları ve onaylayanıyla; onayı yoksa kabul edildi yazmaz', async () => {
    const adim = { emirNo: 'ORN-UE-1', opNo: 20, ad: null, acik: true, siparisSayisi: 1, teslimYeri: null, kaynaktaMuayene: false };
    const fason: SiparisFasonu = {
      adimlar: [
        { ...adim, isEmriId: 77, gidisFazlasi: { gonderilebilir: 10, giden: 12, fazla: 2, onay: { kisiAd: '<b>ORN</b> Depocu', zaman: '2026-12-23T08:00:00.000Z' } } },
        { ...adim, isEmriId: 78, opNo: 30, gidisFazlasi: { gonderilebilir: 4, giden: 5, fazla: 1, onay: null } }, { ...adim, isEmriId: 79, opNo: 40 },
      ],
      siparisAdedi: 10, giden: 17, donen: 0, hurda: 0, depoda: 0, firmada: 17, donmeyen: 0, hareketler: [],
    };
    const { kok, kapat } = await siparisiAc({ takip: { siparisler: [{ ...TAKIP.siparisler[0]!, fason }] } });
    await vi.waitFor(() => expect([...kok.querySelectorAll('.sa-tek-bilgi .tc-rozet')].map((r) => r.textContent).filter((m) => m?.startsWith('Gidişte')))
      .toEqual(['Gidişte fazla +2 adet, kabul edildi', 'Gidişte fazla +1 adet']));
    fireEvent.click(sekme(kok, 'Fason gidiş ve dönüş'));
    await vi.waitFor(() => expect(bolum(kok).dataset.spBolum).toBe('fason'));
    expect([...bolum(kok).querySelectorAll('[data-sa-gidis-fazlasi]')].map((p) => p.textContent)).toEqual([
      'Gidişte fazla +2 adet, kabul edildi ORN-UE-1 · OP 20: Gönderilebilen 10, giden 12. Onaylayan: <b>ORN</b> Depocu, 23.12.2026 11:00. Önceki adımın sayımı girilince kalkar.',
      'Gidişte fazla +1 adet ORN-UE-1 · OP 30: Gönderilebilen 4, giden 5. Önceki adımın sayımı girilince kalkar.',
    ]);
    kapat();
  });

  it('sekmeye basınca gövde o bölüme geçer: mal kabul ve irsaliye, fatura, hareketler (en yeni üstte)', async () => {
    const { kok, kapat } = await siparisiAc();
    await vi.waitFor(() => expect(sekme(kok, 'Fatura')).toBeTruthy());
    sekme(kok, 'Mal kabul').click();
    await vi.waitFor(() => expect(bolum(kok).dataset.spBolum).toBe('malkabul'));
    await vi.waitFor(() => expect(bolum(kok).querySelector('td[data-l="İrsaliye no"]')?.textContent).toBe('ORN-IRS-8'));
    sekme(kok, 'Fatura').click();
    await vi.waitFor(() => expect(bolum(kok).querySelector('td[data-l="Fatura no"]')?.textContent).toBe('ORN-FT-1'));
    sekme(kok, 'Hareketler').click();
    await vi.waitFor(() => expect(bolum(kok).dataset.spBolum).toBe('hareketler'));
    const h = [...bolum(kok).querySelectorAll('[data-sp-hareketler] > li')];
    expect(h.map((l) => l.querySelector('b')?.textContent)).toEqual(['Fatura bağlandı', 'Mal kabul', 'Sipariş verildi']);
    // Tarih kendi öğesinde (dar ölçüde metnin üstüne iner, bitişik okunmaz).
    expect(h[0]!.querySelector('.sa-sp-h-tarih')?.textContent).toBe('12.10.2026');
    kapat();
  });

  it('Siparişi düzenle başlıktaki ana düğmedir: 4467 düzenleme formu sayfa altında değil üstte pencerede açılır, Vazgeç kapatır', async () => {
    testOturumuYaz(YAZAN_OTURUM);
    const { kok, kapat } = await siparisiAc();
    const ana = () => [...kok.querySelectorAll<HTMLButtonElement>('.sa-ekran-siparis button')].find((b) => b.textContent?.includes('Siparişi düzenle'));
    await vi.waitFor(() => expect(ana()).toBeTruthy());
    ana()!.click();
    const p = await screen.findByRole('dialog', { name: /Siparişi düzenle/ });
    expect(kok.querySelector('[data-sp-duzenle]')).toBeNull();
    expect(within(p).getByRole('button', { name: 'Kaydet' })).toBeTruthy();
    expect(within(p).getByRole('combobox', { name: 'Teslim yöntemi' })).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: /Siparişi düzenle/ })).toBeNull());
    expect(V.siparis).toBe(QA);
    // Kalkan paneldeki öteki işlemler başlığın menüsünde (4435 sırası); Siparişi değiştir düzenle penceresine katıldı.
    kok.querySelector<HTMLButtonElement>('button[aria-label="SP-ORN-4453: diğer işlemler"]')!.click();
    await vi.waitFor(() => expect(document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0));
    const ogeler = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((x) => x.textContent?.trim());
    expect(ogeler).toEqual(expect.arrayContaining(['Kalanı kapat', 'Faturalar', 'Sertifikalar']));
    expect(ogeler.some((x) => x?.includes('Siparişi değiştir'))).toBe(false);
    kapat();
  });

  it('okuyucuda Siparişi düzenle yok; fiyat görmeyende bilgide Tutar yok', async () => {
    const { kok, kapat } = await siparisiAc({ fiyatGorur: false });
    await vi.waitFor(() => expect(kok.querySelector('.sa-ekran-siparis .tc-bilgi')).not.toBeNull());
    const adlar = [...kok.querySelectorAll('.sa-ekran-siparis .tc-bilgi-satir dt')].map((d) => d.textContent);
    expect(adlar).toContain('Logo');
    expect(adlar).not.toContain('Tutar');
    expect(ozet(kok).map((o) => o[0])).toEqual(['Teslim', 'Beklenen teslim', 'Ödeme']);
    expect(bolum(kok).querySelector('.sa-sp-toplam')).toBeNull();
    expect([...kok.querySelectorAll('.sa-ekran-siparis button')].some((b) => b.textContent?.includes('Siparişi düzenle'))).toBe(false);
    // 4467: düzenleme panelinden menüye taşınan sipariş işlemleri yalnız yazana; okuyucu menüsünde yalnız Talebi aç ve Çizimler.
    kok.querySelector<HTMLButtonElement>('button[aria-label="SP-ORN-4453: diğer işlemler"]')!.click();
    await vi.waitFor(() => expect(document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0));
    expect([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((x) => x.textContent?.trim())).toEqual([expect.stringMatching(/^Talebi aç/), 'Çizimler']);
    kapat();
  });

  it('takip okunamazsa sayfa çalışır; mal kabul ve fatura sekmesi "Okunamadı" der, sayaç çizilmez', async () => {
    const { kok, kapat } = await siparisiAc({ takipDurumu: 500 });
    await vi.waitFor(() => expect(sekme(kok, 'Mal kabul')).toBeTruthy());
    sekme(kok, 'Mal kabul').click();
    await vi.waitFor(() => expect(bolum(kok).textContent).toContain('Okunamadı'));
    expect(sekme(kok, 'Mal kabul').textContent).toBe('Mal kabul ve irsaliye');
    expect(bolum(kok).textContent).not.toContain('ORN-IRS-8');
    kapat();
  });

  it('bölünmüş talepte B siparişinin sayfası yalnız B: kalemi ve sayacı, mal kabulü, faturası; Fatura bağla yalnız B', async () => {
    const { kok, kapat } = await siparisiAc({ talep: BOLUNMUS, takip: BOLUNMUS_TAKIP, irsaliye: BOLUNMUS_IRSALIYE, teklif: QB });
    expect(kok.querySelector('.tc-sbaslik-ad')?.textContent).toBe('SP-ORN-B');
    expect(kok.querySelector('.sa-ekran-siparis .sa-sp-tedarikci')?.textContent).toBe('ORN Tedarik B');
    expect(bolum(kok).textContent).toContain('ORN-LAMA-20');
    expect(bolum(kok).textContent).not.toContain('ORN-MIL-40');
    expect(sekme(kok, 'Kalemler').textContent).toContain('1');
    expect(ozet(kok)[0]).toEqual(['Teslim', '0/1 kalem']);
    await vi.waitFor(() => expect(sekme(kok, 'Mal kabul')).toBeTruthy());
    sekme(kok, 'Mal kabul').click();
    await vi.waitFor(() => expect(bolum(kok).querySelector('td[data-l="İrsaliye no"]')?.textContent).toBe('ORN-IRS-B'));
    expect(bolum(kok).textContent).not.toContain('ORN-IRS-A');
    sekme(kok, 'Fatura').click();
    await vi.waitFor(() => expect(bolum(kok).querySelector('td[data-l="Fatura no"]')?.textContent).toBe('ORN-FT-B'));
    expect(bolum(kok).textContent).not.toContain('ORN-FT-A');
    bolum(kok).querySelector<HTMLButtonElement>('[data-act="order-invoices"]')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Siparişin faturaları'));
    expect(document.querySelector('#fi-order')).toBeNull();
    expect(document.querySelector('.mb')?.textContent).toContain('ORN Tedarik B');
    kapat();
  });

  it('?talep=&siparis= adresiyle sipariş sayfası açılır; menüden Talebi aç herkesin gördüğü talep sayfasına gider', async () => {
    const { kok, kapat, gidilen } = await siparisiAc({ ac: false });
    merkezAc(acilisOku(new URLSearchParams(`talep=${TALEP.id}&siparis=${QA}`))!);
    await vi.waitFor(() => expect(kok.querySelector('[data-sp-bolum]')).not.toBeNull());
    expect(V.siparis).toBe(QA);
    kok.querySelector<HTMLButtonElement>('button[aria-label="SP-ORN-4453: diğer işlemler"]')!.click();
    const oge = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((x) => x.textContent?.includes('Talebi aç'));
    await vi.waitFor(() => expect(oge()).toBeTruthy());
    oge()!.click();
    // 4681: herkesin gördüğü talep sayfası (Talepler); satın almaya özel ikinci bir talep sayfası açılmaz.
    await vi.waitFor(() => expect(gidilen.at(-1)).toBe(`/satin-alma/talepler?talep=${TALEP.id}`));
    kapat();
  });

  it('adres siparişi taşır; adresten açılış aynı siparişi açar', () => {
    expect(hedefAdres('request', TALEP.id, 'buyer', '/satin-alma/siparisler', QA)).toBe(`/satin-alma/siparisler?talep=${TALEP.id}&siparis=${QA}`);
    expect(acilisOku(new URLSearchParams(`talep=${TALEP.id}&siparis=${QA}`))).toEqual({ talep: TALEP.id, bolum: null, siparis: QA });
  });
});

describe('5050 siparişin sayfasında kaynak', () => {
  it.each([[true, 1, 'ORN-L1'], [false, 0, 'Logo: gönderildi (ORN-L1)']] as const)('Logo\'dan alınmış sipariş (%s) başlıkta işaretli; alttaki Logo satırında kaynak yinelenmez', async (logodanAlindi, sayi, alttaki) => {
    const logo = { durum: 'gonderildi' as const, kayitNo: 'ORN-L1', hata: null, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null, kapatmaDurumu: null, kapatmaHata: null,
      bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null, logodanAlindi };
    const { kok, kapat } = await siparisiAc({ talep: { ...TALEP, karar: { ...TALEP.karar!, siparisler: [{ ...TALEP.karar!.siparisler[0]!, logo }] } } });
    expect(kok.querySelectorAll('.sa-ekran-siparis .sa-tek-bilgi .tc-kaynak-logo')).toHaveLength(sayi);
    expect(within(kok).getByText('Logo', { selector: 'dt' }).nextElementSibling?.textContent).toBe(alttaki);
    kapat();
  });
});
