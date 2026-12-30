import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { setOnaylayabilir } from '../merkez/roles.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, backend } from '../merkez/store.ts';
import * as ui from '../merkez/ui.ts';
import { setFiyatKilidi } from '../merkez/util.ts';
import * as kararTaslagi from '../merkez/karar-matrisi.ts';
import { onayaGonderilenleriUnut } from '../merkez/karar-onayi.ts';
import { transport } from '../merkez/tasiyici.ts';
import { belgeEpostasiKur } from '../merkez/belge-epostasi-kopru.ts';
import { kayitsizFirmaKur, type KayitsizFirmaAcilisi } from '../merkez/kayitsiz-firma-kopru.ts';
import * as docs from '../merkez/docs.ts';
import { DosyaHatasi } from '../../belge-merkezi/disari.ts';
import type * as BelgeMerkezi from '../../belge-merkezi/disari.ts';
import { TeklifToplama } from './TeklifToplama.tsx';
import { bas, ciz, doldur, ikili, islem, islemler, K1, K2, karar, kur, kutu, menu, merkeziTaklitEt, ONAY, tablo, talep, teklif } from './teklif-deneme.tsx';

// Teklif sayfası: aşama, tedarikçi işlemleri, teklif isteme, proforma ve sayfanın hangi hâlde neyi kapattığı. Tablo, formlar ve onay kendi dosyalarında.
const yetki = vi.hoisted(() => ({ yazar: true }));
const yukleme = vi.hoisted(() => ({ dosyaYukle: vi.fn() }));
vi.mock('../../belge-merkezi/disari.ts', async (asil) => ({ ...(await asil<typeof BelgeMerkezi>()), dosyaYukle: yukleme.dosyaYukle }));
vi.mock('../../../ortak/veri/yetki.ts', () => ({ useYetki: () => ({ var: (islem: string) => islem !== 'satin-alma.yaz' || yetki.yazar }) }));

const ISTEK_FORMU = {
  icerik: { baslik: 'TEKLİF TALEP FORMU', giris: 'Sayın {YETKILI},', istenenler: [], kapanis: 'Saygılarımızla,', imza1: 'Satın alma', imza2: '', alt: '' },
  surum: 1, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
} as NonNullable<typeof S.istekFormu>;
let yaz: ReturnType<typeof merkeziTaklitEt>;
let eylem: ReturnType<typeof vi.spyOn>;
let ekler: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  yetki.yazar = true;
  yaz = merkeziTaklitEt();
  eylem = vi.spyOn(ui, 'eylemCalistir').mockImplementation(() => undefined);
  ekler = vi.spyOn(backend, 'teklifEkleri').mockResolvedValue([]);
  yukleme.dosyaYukle.mockReset();
  S.istekFormu = ISTEK_FORMU;
  belgeEpostasiKur(() => undefined);
});
afterEach(() => { belgeEpostasiKur(null); cleanup(); setFiyatKilidi(false); setOnaylayabilir(true); vi.useRealTimers(); vi.restoreAllMocks(); S.istekFormu = null; kararTaslagi.taslagiBirak(); onayaGonderilenleriUnut(); });

/** Kayıtsız tedarikçi eklemek geniş ekranda tablo menüsündedir. */
const kayitsizEklenir = () => screen.queryByRole('button', { name: 'Karşılaştırma işlemleri' }) !== null && menu('Karşılaştırma işlemleri').some((x) => x.textContent === 'Kayıtsız tedarikçi teklifi gir');
const sayfa = () => ciz(() => <TeklifToplama />);
/** Üç tedarikçi: ikisi teklif verdi, üçüncüsü eklendi ama sorulmadı. */
const uclu = (ek: Partial<PurchaseRequest> = {}) => ikili({ rfqs: [...talep().rfqs, { supplierId: 'f3', sentAt: null, dueDate: '2099-01-01' }] as PurchaseRequest['rfqs'], ...ek });
const EKLE = 'Tedarikçi ekle', KAYITSIZ = 'Kayıtsız tedarikçi teklifi gir';
const YAZMA = /Tedarikçi ekle|Kayıtsız|Toplu giriş|teklif gir$| seç$|onaya gönder/i;
const secimBolumu = () => screen.queryByRole('region', { name: 'Seçim ve onay' });
const YAZAN_ISLEM = /Teklif gir|Teklif koşulları|Toplu gir|e-postası|Proforma|Kalemleri düzenle|kaldır|sil|Tüm kalemlerini/;

describe('teklif sayfası: talep bilgisi ve hâller', () => {
  it('5125: sayfanın üstünde talep ve kalem bilgisi; uygulanacak malzeme, işlem, tarih ve notlar, tedarikçi yokken de', () => {
    kur(talep({ requester: 'ORN Kişi', needDate: '2026-12-30', priority: 'urgent', notes: 'ORN talep notu', uretimEmriNo: 'ORN-UE-1', rfqs: [], items: [
      { id: 'k1', materialId: null, name: 'ORN kaplama', spec: 'ORN kalem notu', qty: 1200, unit: 'adet', istenenTermin: '2027-01-05',
        parca: { no: 9, kod: 'ORN-9', ad: 'ORN flanş', revizyon: 'B' }, fason: { emirNo: 'ORN-UE-1', opNo: 30, adim: 'Kaplama', firmaAdi: 'ORN Firma' } },
      { id: 'k2', materialId: null, name: 'ORN taşlama', spec: '', qty: null, unit: 'adet', fason: { emirNo: null, opNo: 40, adim: 'Taşlama', firmaAdi: null } },
    ] }));
    sayfa();
    const kart = screen.getByRole('region', { name: 'Talep ve kalem bilgisi' });
    expect(kart.querySelector('details')!.open).toBe(true);
    for (const m of ['ORN Kişi', 'Acil', 'ORN talep notu', 'ORN-UE-1']) expect(within(kart).getByText(m)).toBeTruthy();
    const satir = within(kart).getByText('ORN kaplama').closest('tr')!.textContent!;
    for (const m of ['ORN flanş · ORN-9 · Rev B', 'ORN-UE-1 · Op 30 · Kaplama', '1.200 adet', '05.01.2027', 'ORN kalem notu']) expect(satir).toContain(m);
    expect(within(kart).getByText('ORN taşlama').closest('tr')!.textContent).toContain('Belirtilmedi');
    expect(kart.textContent).not.toContain('ORN Firma');
  });

  it('5124: çizim sayısı talebe götürür; karşılaştırma varken bilgi kapalı, telefonda kalemler ayrı bölümde kapalı gelir', () => {
    kur(talep({ cizimSayisi: 2 }));
    sayfa();
    const kart = () => screen.getByRole('region', { name: 'Talep ve kalem bilgisi' });
    expect(within(kart()).getByRole('link', { name: '2 çizim' }).getAttribute('href')).toMatch(/^\/satin-alma\/talepler\?talep=./);
    expect(kart().querySelectorAll('details')).toHaveLength(1);
    cleanup();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 479px)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    sayfa();
    expect([...kart().querySelectorAll('details')].map((x) => x.open)).toEqual([false, false]);
    vi.unstubAllGlobals();
  });

  it('5125: malzeme talebinde hizmet sütunları ve boş bilgiler çizilmez', () => {
    kur(talep());
    sayfa();
    const kart = screen.getByRole('region', { name: 'Talep ve kalem bilgisi' });
    expect(within(kart).getAllByRole('columnheader').map((x) => x.textContent)).toEqual(['Kalem', 'Miktar']);
    for (const m of ['Talep notu', 'Üretim emri', 'Belirtilmedi']) expect(kart.textContent).not.toContain(m);
  });

  it('tedarikçi yok: aşama "Tedarikçi seç", tek birincil düğme Tedarikçi ekle penceresini açar, tablo yok', async () => {
    kur(talep({ status: 'draft', rfqs: [] }));
    sayfa();
    expect(screen.getByText(/^1\/6 Tedarikçi seç$/)).toBeTruthy();
    expect(screen.getByText(/Henüz tedarikçi eklenmedi/)).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Teklif karşılaştırma' })).toBeNull();
    const ekle = screen.getAllByRole('button', { name: EKLE });
    expect([ekle.length, ekle[0]!.className.includes('birincil')]).toEqual([1, true]);
    fireEvent.click(ekle[0]!);
    expect(await screen.findByRole('dialog', { name: 'Tedarikçi ekle · RFQ-ORN-1' })).toBeTruthy();
  });

  it('kalemsiz talepte teklif girilmez: tablo ve kayıtsız tedarikçi düğmesi yok', () => {
    kur(talep({ items: [] }));
    sayfa();
    expect(screen.queryByRole('table', { name: 'Teklif karşılaştırma' })).toBeNull();
    expect(kayitsizEklenir()).toBe(false);
  });

  it('teklif bekleniyor: seçim yok; e-posta menüden o tedarikçiye gider; son günü geçen tedarikçi sütunda yazar', () => {
    kur(talep({ rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2026-12-02' }] as PurchaseRequest['rfqs'] }));
    sayfa();
    expect(screen.getByRole('heading', { name: 'ORN talep' })).toBeTruthy();
    expect(screen.getByText('Teklif isteği RFQ-ORN-1').previousElementSibling?.textContent).toBe('ST-ORN-1');
    expect(screen.queryByRole('button', { name: /: .* seç$/ })).toBeNull();
    expect(tablo().textContent).toContain('Son gün 02.12.2026 geçti');
    islem('ORN İki', 'Teklif isteme e-postası');
    expect(eylem).toHaveBeenLastCalledWith('belge-eposta', { sid: 'f2' });
  });

  it('5124: onayı kaldırılan talepte teklifler okunur; giriş, istek ve seçim kapalıdır, neden ve bağlantı yazar', () => {
    kur(ikili({ status: 'reqApproval',
      talepOnaylari: [{ id: 1, tur: 'ret', onayKaldirma: 'kaldirma', kisiId: 5, kisiAdi: 'ORN Alıcı', vekaletenAdi: null, notlar: 'ORN', zaman: '2026-12-02T09:00:00Z' }] as unknown as PurchaseRequest['talepOnaylari'] }));
    sayfa();
    expect(screen.getByText(/teklif adımları durdu/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Talebi aç' }).getAttribute('href')).toBe('/satin-alma/talepler?talep=t1');
    expect(kutu('ORN-K1', 'ORN Bir')!.getAttribute('aria-label')).toContain('10,00 ₺');
    expect(screen.queryByRole('button', { name: YAZMA })).toBeNull();
    expect(islemler('ORN Bir').some((x) => YAZAN_ISLEM.test(x))).toBe(false);
  });

  it('onayda kilit notu ve onayın nerede verildiği yazar; seçim, ekleme ve yazan işlem yok', () => {
    setOnaylayabilir(false);
    kur(ikili({ status: 'approval', award: karar() }));
    sayfa();
    expect(screen.getByText('Onayda: fiyat ve seçim kilitli. Onay, onay yetkisi olan kişide; Onaylar sayfasından verilir.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: YAZMA })).toBeNull();
    expect(kutu('ORN-K1', 'ORN Bir')!.getAttribute('aria-label')).toContain('seçili');
    expect(islemler('ORN Bir').some((x) => /kaldır|Proforma|Teklif koşulları|Toplu gir/.test(x))).toBe(false);
  });

  it('onay bekleyen karar onay yetkilisine aynı sayfada karar düğmeleriyle açılır; yetkisize ve yalnız okuyana düğme yok', () => {
    kur(ikili({ status: 'approval', award: karar() }));
    sayfa();
    expect(screen.getByRole('button', { name: 'Hepsini reddet' })).toBeTruthy();
    cleanup(); setOnaylayabilir(false); sayfa();
    expect(screen.queryByRole('button', { name: /reddet|onayla/i })).toBeNull();
    cleanup(); setOnaylayabilir(true); yetki.yazar = false; sayfa();
    expect(screen.queryByRole('button', { name: /reddet|onayla/i })).toBeNull();
  });

  it('4658: onaylı kararda yazara Düzenle; karar ve onay geçmişi kalır, durum değerlendirmeye döner; okuyana düğme yok', () => {
    kur(ikili({ status: 'approval', award: karar({ approvals: [ONAY] }) }));
    sayfa();
    expect(screen.getAllByText('Teklif onaylandı').length).toBeGreaterThan(0);
    bas('Düzenle');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Düzenle' }));
    const n = yaz.mock.calls.at(-1)![2] as PurchaseRequest;
    expect([n.status, n.award!.quoteId, n.award!.approvals!.length]).toEqual(['eval', 'q1', 1]);
    expect(n.log.at(-1)!.t).toBe('Karar düzenlemeye açıldı; yeniden onay gerekir');
    cleanup(); yetki.yazar = false;
    kur(ikili({ status: 'approval', award: karar({ approvals: [ONAY] }) }));
    sayfa();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
  });

  it('iptal salt okunur; bilinmeyen talep "Talep bulunamadı"', () => {
    kur(ikili({ status: 'cancelled' }));
    sayfa();
    expect(screen.getByText('Talep iptal edildi; teklifler salt okunur.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: YAZMA })).toBeNull();
    cleanup(); V.id = 'yok'; sayfa();
    expect(screen.getByText('Talep bulunamadı')).toBeTruthy();
  });

  it('fiyat görmeyen okuyucu: sayfada fiyat ve tutar yok, kilit notu var; giriş ve seçim yok', () => {
    yetki.yazar = false; setFiyatKilidi(true);
    kur(ikili({ quotes: [teklif('q1', 'f1', {})] }));
    sayfa();
    expect(tablo().textContent).not.toMatch(/₺|\b0,00\b/);
    expect(screen.getByText(/yetkinizde değil/)).toBeTruthy();
    expect([screen.queryByRole('button', { name: YAZMA }), secimBolumu()]).toEqual([null, null]);
  });

  it('fiyat görmeyen alıcı: teklif ve proforma girilmez; tedarikçi eklenir ve kaldırılır', () => {
    setFiyatKilidi(true);
    kur(uclu());
    sayfa();
    expect(screen.getByRole('button', { name: EKLE })).toBeTruthy();
    expect(kayitsizEklenir()).toBe(false);
    const l = islemler('ORN Üç');
    expect(l).toContain('Tedarikçiyi kaldır');
    expect(l.some((x) => /Teklif gir|Proforma|Toplu gir/.test(x))).toBe(false);
  });

  it('fiyat gören ama yazamayan (müdür): fiyatlar okunur, teklif talep formu açılır; giriş, seçim, e-posta ve kaldırma yok', () => {
    yetki.yazar = false;
    kur(uclu());
    sayfa();
    expect(kutu('ORN-K1', 'ORN Bir')!.getAttribute('aria-label')).toContain('10,00 ₺');
    expect([screen.queryByRole('button', { name: YAZMA }), secimBolumu()]).toEqual([null, null]);
    const l = islemler('ORN Bir');
    expect(l).toContain('Teklif talep formu (PDF)');
    expect(l.some((x) => YAZAN_ISLEM.test(x))).toBe(false);
  });

  it('teklif talep formu o tedarikçiyle açılır; kurumun form şablonu yoksa işlem listede yok', async () => {
    kur(talep());
    sayfa();
    islem('ORN İki', 'Teklif talep formu (PDF)');
    const p = await screen.findByRole('dialog', { name: 'Teklif Talep Formu' });
    await vi.waitFor(() => { expect(p.querySelector('.doc-istek')).not.toBeNull(); });
    for (const m of ['ORN İki', 'RFQ-ORN-1', 'ORN-K1']) expect(p.querySelector('.doc-istek')!.textContent).toContain(m);
    cleanup(); S.istekFormu = null; sayfa();
    expect(islemler('ORN İki')).not.toContain('Teklif talep formu (PDF)');
  });
});

// Tedarikçi eklemek teklif istemek değildir; form indirilince ya da e-posta programında açılınca "soruldu" olur.
describe('sorulmamış tedarikçi (4450)', () => {
  const eklenmis = (ek: Partial<PurchaseRequest> = {}) => talep({ rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: null, dueDate: '2099-01-01' }] as PurchaseRequest['rfqs'], ...ek });
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00')); });
  const gonderim = () => S.requests.t1!.rfqs.map((x) => x.sentAt);
  const formuBas = async (ad: string) => {
    const basim = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    islem(ad, 'Teklif talep formu (PDF)');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Teklif Talep Formu' })).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(basim).toHaveBeenCalledTimes(1);
  };
  const taslakAc = (ad: string) => { islem(ad, 'Teklif isteme e-postası'); return screen.findByRole('dialog', { name: new RegExp(`Teklif isteme e-postası: ${ad}`) }); };

  it('aşama Gönder; sütunda sorulmadığı yazar, form ve e-posta her birinde var', () => {
    // Tedarikçi ekleme penceresi istenecek kalemleri yazar; bu, istendi demek değildir.
    kur(eklenmis({ rfqs: ['f1', 'f2'].map((supplierId) => ({ supplierId, sentAt: null, dueDate: '2099-01-01', items: ['k1'] })) as PurchaseRequest['rfqs'] }));
    sayfa();
    expect(screen.getByText(/^2\/6 Gönder$/)).toBeTruthy();
    expect(within(tablo()).getAllByText(/sorulmadı/i)).toHaveLength(2);
    for (const ad of ['ORN Bir', 'ORN İki']) expect(islemler(ad)).toEqual(expect.arrayContaining(['Teklif talep formu (PDF)', 'Teklif isteme e-postası', 'Teklif gir']));
  });

  it('form yazdırılınca yalnız o firma bugün sorulur; geçmişe bir satır', async () => {
    kur(eklenmis());
    sayfa();
    await formuBas('ORN Bir');
    expect([yaz.mock.calls.length, gonderim()]).toEqual([1, ['2026-12-10', null]]);
    expect(S.requests.t1!.log.at(-1)?.t).toBe('Teklif istendi (form): ORN Bir');
  });

  it('sorulmuş firmada form yeniden basılsa da tarih değişmez; yazamayan basınca gönderim yazılmaz', async () => {
    kur(talep());
    sayfa();
    await formuBas('ORN Bir');
    expect([yaz.mock.calls.length, gonderim()[0]]).toEqual([0, '2026-12-01']);
    cleanup();
    vi.mocked(docs.printDoc).mockClear();
    yetki.yazar = false; vi.mocked(transport.canWrite).mockReturnValue(false);
    kur(eklenmis());
    sayfa();
    await formuBas('ORN Bir');
    expect([yaz.mock.calls.length, gonderim()[0]]).toEqual([0, null]);
  });

  it('belge e-postası kapalıyken taslak: "Metni kopyala" yazmaz, "E-posta programında aç" o firmayı sorulmuş yapar', async () => {
    belgeEpostasiKur(null);
    kur(eklenmis());
    S.suppliers.f1 = { id: 'f1', name: 'ORN Bir', email: 'orn@ornek.invalid' } as unknown as Supplier;
    vi.spyOn(ui, 'copyText').mockResolvedValue(undefined as never);
    sayfa();
    const p = await taslakAc('ORN Bir');
    fireEvent.click(within(p).getByRole('button', { name: 'Metni kopyala' }));
    expect(yaz).not.toHaveBeenCalled();
    const baglanti = p.querySelector<HTMLAnchorElement>('a[href^="mailto:"]')!;
    baglanti.addEventListener('click', (e) => { e.preventDefault(); });
    fireEvent.click(baglanti);
    expect([yaz.mock.calls.length, gonderim()]).toEqual([1, ['2026-12-10', null]]);
    expect(S.requests.t1!.log.at(-1)?.t).toBe('Teklif istendi (e-posta): ORN Bir');
  });

  it('hatırlatma kutusu yalnız sorulmuş firmada', async () => {
    belgeEpostasiKur(null);
    kur(talep({ rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '2099-01-01' }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2099-01-01' }] as PurchaseRequest['rfqs'] }));
    sayfa();
    expect(within(await taslakAc('ORN Bir')).queryByRole('checkbox', { name: /Hatırlatma metni/ })).toBeNull();
    cleanup(); sayfa();
    expect(within(await taslakAc('ORN İki')).getByRole('checkbox', { name: /Hatırlatma metni/ })).toBeTruthy();
  });

  it('sistem e-postası kuyruğa alınınca ekran yalnız yerelde güncellenir; kapalı ya da iptal talepte gönderim yazılmaz', () => {
    kur(eklenmis());
    ui.teklifIstendiIsaretle('t1', 'f2', 'e-posta', false);
    expect(gonderim()).toEqual([null, '2026-12-10']);
    for (const status of ['ordered', 'cancelled'] as const) {
      kur(eklenmis({ status }));
      ui.teklifIstendiIsaretle('t1', 'f1', 'form');
      expect(gonderim()).toEqual([null, null]);
    }
    expect(yaz).not.toHaveBeenCalled();
  });
});

describe('tedarikçiyi kaldırma ve proforma', () => {
  it('teklifsiz tedarikçi sorulmadan, teklifli onayla ve teklifiyle kalkar', async () => {
    vi.spyOn(backend, 'tedarikciEkleri').mockResolvedValue([]);
    kur(uclu());
    sayfa();
    islem('ORN Üç', 'Tedarikçiyi kaldır');
    await vi.waitFor(() => { expect(S.requests.t1!.rfqs.map((x) => x.supplierId)).toEqual(['f1', 'f2']); });
    expect(screen.queryByRole('dialog', { name: 'Tedarikçiyi kaldır' })).toBeNull();
    expect(S.requests.t1!.log.at(-1)?.t).toBe('ORN Üç tablodan kaldırıldı');
    islem('ORN İki', 'Tedarikçiyi ve teklifini kaldır');
    const onay = screen.getByRole('dialog', { name: 'Tedarikçiyi kaldır' });
    expect(onay.textContent).toContain('girilmiş teklifi de silinir, proforması varsa o da kalkar');
    expect(S.requests.t1!.quotes).toHaveLength(2);
    fireEvent.click(within(onay).getByRole('button', { name: 'Kaldır' }));
    expect([S.requests.t1!.rfqs.map((x) => x.supplierId), S.requests.t1!.quotes.map((q) => q.id)]).toEqual([['f1'], ['q1']]);
    expect(S.requests.t1!.log.at(-1)?.t).toBe('ORN İki tablodan kaldırıldı (teklifiyle)');
  });

  it('5685: proforması olan teklifsiz tedarikçi kalkarken dosyanın da gideceği söylenir; vazgeçilince kalır', async () => {
    vi.spyOn(backend, 'tedarikciEkleri').mockResolvedValue([{ ozet: 'd'.repeat(64), ad: 'ORN-on.pdf', boyut: 10, zaman: '2026-12-08T09:00:00Z' }]);
    kur(uclu());
    sayfa();
    islem('ORN Üç', 'Tedarikçiyi kaldır');
    const onay = await screen.findByRole('dialog', { name: 'Tedarikçiyi kaldır' });
    expect(onay.textContent).toContain('eklenen proforması da kalkar');
    expect(onay.textContent).not.toContain('teklifi');
    fireEvent.click(within(onay).getByRole('button', { name: 'Vazgeç' }));
    expect(S.requests.t1!.rfqs).toHaveLength(3);
  });

  it('5685: proforma listesi okunamazsa teklifsiz tedarikçi sorulmadan kalkmaz', async () => {
    const oku = vi.spyOn(backend, 'tedarikciEkleri').mockResolvedValue(null);
    kur(uclu());
    sayfa();
    islem('ORN Üç', 'Tedarikçiyi kaldır');
    await vi.waitFor(() => { expect(oku).toHaveBeenCalled(); });
    await Promise.all(oku.mock.results.map((x) => x.value as Promise<unknown>));
    await Promise.resolve();
    expect(S.requests.t1!.rfqs).toHaveLength(3);
  });

  it('5685: tedarikçinin ikinci teklifi silinirken proformanın da gideceği sorulur; onayla yalnız o teklif silinir', () => {
    kur(uclu({ quotes: [teklif('q1', 'f1', { k1: 10 }), teklif('q2', 'f1', { k1: 11 })] }));
    sayfa();
    const dugme = screen.getAllByRole('button', { name: /^ORN Bir.* işlemleri$/ }).at(-1)!;
    fireEvent.click(dugme);
    fireEvent.click(screen.getByRole('menuitem', { name: /Bu teklifi sil/ }));
    expect(eylem).not.toHaveBeenCalled();
    const onay = screen.getByRole('dialog', { name: 'Teklifi sil' });
    expect(onay.textContent).toContain('proforması varsa o da kalkar');
    fireEvent.click(within(onay).getByRole('button', { name: 'Sil' }));
    expect(eylem.mock.calls).toEqual([['del-quote', { qid: expect.stringMatching(/^q[12]$/) as string }]]);
  });

  it('kararda seçili teklifin tedarikçisi kaldırılamaz, nedeni yazar; işlevin kendisi de reddeder', () => {
    kur(uclu({ award: karar() }));
    sayfa();
    const m = menu('ORN Bir işlemleri').find((x) => x.textContent?.startsWith('Tedarikçiyi ve teklifini kaldır'))!;
    expect((m as HTMLButtonElement).disabled || m.getAttribute('aria-disabled') === 'true').toBe(true);
    expect(`${m.textContent ?? ''}${m.title}`).toContain('Kararda seçili; önce kararı değiştirin');
    expect(ui.tedarikciyiKaldir('t1', 'f1')).toBe(false);
    expect(S.requests.t1!.rfqs).toHaveLength(3);
  });

  // jsdom'un File'ında arrayBuffer yok; tarayıcıdaki gibi içerik verilir.
  const dosya = (ad: string) => Object.assign(new File(['%PDF-1.4'], ad, { type: 'application/pdf' }), { arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
  it('proforma teklife eklenir ve bağlantısı okunur; yükleme hatası söylenir, ek yazılmaz', async () => {
    const ek = [{ ozet: 'b'.repeat(64), ad: 'ORN-proforma.pdf', boyut: 10, zaman: '2026-12-08T09:00:00Z' }];
    const bagla = vi.spyOn(backend, 'teklifEkiBagla').mockResolvedValue(ek), ileti = vi.spyOn(ui, 'toast').mockImplementation(() => undefined);
    yukleme.dosyaYukle.mockResolvedValue('b'.repeat(64));
    kur(uclu());
    sayfa();
    const secici = screen.getByLabelText('Proforma dosyası');
    ekler.mockResolvedValue(ek);
    islem('ORN İki', 'Proforma ekle');
    fireEvent.change(secici, { target: { files: [dosya('ORN-proforma.pdf')] } });
    await vi.waitFor(() => { expect(ileti).toHaveBeenCalledWith('Proforma teklife eklendi'); });
    expect(bagla.mock.calls).toEqual([['t1', 'q2', expect.any(String), { ozet: 'b'.repeat(64), dosyaAdi: 'ORN-proforma.pdf' }]]);
    expect(ekler, 'katlı bölüm açılmadan dosya sorulmaz').not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Diğer teklif koşulları'));
    expect((await screen.findAllByRole('link', { name: 'ORN-proforma.pdf' })).some((a) => a.getAttribute('href')!.includes('/teklifler/q2/ekler/'))).toBe(true);
    yukleme.dosyaYukle.mockRejectedValue(new DosyaHatasi('Dosya 20 MB sınırını aşıyor.'));
    islem('ORN Bir', 'Proforma ekle');
    fireEvent.change(secici, { target: { files: [dosya('ORN-buyuk.pdf')] } });
    await vi.waitFor(() => { expect(ileti).toHaveBeenCalledWith('Dosya 20 MB sınırını aşıyor.'); });
    expect(bagla).toHaveBeenCalledTimes(1);
  });

  it('5675: teklifi girilmemiş tedarikçiye proforma hemen eklenir ve bağlantısı okunur; kayıtlı olmayan tedarikçide dosya teklif formunda bekler', async () => {
    const ek = [{ ozet: 'c'.repeat(64), ad: 'ORN-on.pdf', boyut: 10, zaman: '2026-12-08T09:00:00Z' }];
    const bagla = vi.spyOn(backend, 'tedarikciEkiBagla').mockResolvedValue(ek), ileti = vi.spyOn(ui, 'toast').mockImplementation(() => undefined);
    vi.spyOn(backend, 'tedarikciEkleri').mockResolvedValue(ek);
    yukleme.dosyaYukle.mockResolvedValue('c'.repeat(64));
    kur(uclu({ rfqs: [...talep().rfqs, { supplierId: '3', sentAt: null, dueDate: '2099-01-01' }] as PurchaseRequest['rfqs'] }));
    sayfa();
    const uc = screen.getAllByRole('button', { name: / işlemleri$/ }).map((x) => x.getAttribute('aria-label')!.replace(/ işlemleri$/, '')).at(-1)!;
    islem(uc, 'Proforma ekle');
    fireEvent.change(screen.getByLabelText('Proforma dosyası'), { target: { files: [dosya('ORN-on.pdf')] } });
    await vi.waitFor(() => { expect(ileti).toHaveBeenCalledWith('Proforma eklendi; teklif girilince teklife geçer'); });
    expect(bagla.mock.calls).toEqual([['t1', 3, expect.any(String), { ozet: 'c'.repeat(64), dosyaAdi: 'ORN-on.pdf' }]]);
    fireEvent.click(screen.getByText('Diğer teklif koşulları'));
    expect((await screen.findByRole('link', { name: 'ORN-on.pdf' })).getAttribute('href')).toContain('/tedarikciler/3/ekler/');
  });

  it('5674: teklif girilmiş, gönderimi işaretlenmemiş tedarikçide de teklif isteme formu ve e-postası üç nokta menüsündedir', () => {
    kur(ikili({ rfqs: talep().rfqs.map((x) => ({ ...x, sentAt: null })) as unknown as PurchaseRequest['rfqs'] }));
    sayfa();
    const adlar = menu('ORN Bir işlemleri').map((x) => x.textContent ?? '');
    expect(adlar.some((x) => x.startsWith('Teklif isteme e-postası'))).toBe(true);
    expect(adlar.some((x) => x.startsWith('Proforma ekle'))).toBe(true);
  });
});

describe('kalem bazlı istek (4508)', () => {
  const kismi = (ek: Partial<PurchaseRequest> = {}) => talep({ items: [K1, K2], rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01', items: ['k1'] }, { supplierId: 'f2', sentAt: '2026-12-01', dueDate: '2099-01-01' }] as PurchaseRequest['rfqs'], ...ek });

  it('Kalemleri düzenle: teklifi gelmiş kalem çıkarılamaz; eklenen kalem kayda yansır, yeniden gönderim söylenir', () => {
    kur(kismi({ status: 'eval', quotes: [teklif('q1', 'f1', { k1: 10 })] }));
    sayfa();
    islem('ORN Bir', 'Kalemleri düzenle');
    const p = screen.getByRole('dialog', { name: 'Kalemleri düzenle · ORN Bir' });
    const k1 = within(p).getByRole('checkbox', { name: '1. ORN-K1' }) as HTMLInputElement;
    expect([k1.checked, k1.disabled]).toEqual([true, true]);
    expect(within(p).getByText('Teklifi var; çıkarılamaz')).toBeTruthy();
    expect(within(p).getByText(/eklediğiniz kalem için formu ya da e-postayı yeniden gönderin/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('checkbox', { name: '2. ORN-K2' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kalemleri kaydet' }));
    expect([yaz.mock.calls.length, S.requests.t1!.rfqs[0]!.items]).toEqual([1, ['k1', 'k2']]);
  });

  it('"Yeniden gönderilecek" sütunda yazar; form verilince kalkar, ilk gönderim tarihi değişmez', () => {
    kur(kismi({ rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01', items: ['k1', 'k2'], yenidenGonderilecek: true }] as PurchaseRequest['rfqs'] }));
    sayfa();
    expect(tablo().textContent).toContain('Yeniden gönderilecek');
    ui.teklifIstendiIsaretle('t1', 'f1', 'form');
    const x = S.requests.t1!.rfqs[0]!;
    expect([x.sentAt, x.kalemleriGonderildi, x.yenidenGonderilecek, yaz.mock.calls.length]).toEqual(['2026-12-01', true, undefined, 1]);
    cleanup(); sayfa();
    expect(tablo().textContent).not.toContain('Yeniden gönderilecek');
  });

  it('istekKalemleriniYaz: bütün kalemler istenmişken hepsi seçiliyse kayıt yok; boş seçim reddedilir', () => {
    kur(kismi());
    expect([ui.istekKalemleriniYaz('t1', 'f2', ['k2', 'k1']), ui.istekKalemleriniYaz('t1', 'f2', [])]).toEqual([true, false]);
    expect(yaz).not.toHaveBeenCalled();
    expect(S.requests.t1!.rfqs[1]!.items).toBeUndefined();
  });
});

describe('kayıtlı olmayan tedarikçi (4532)', () => {
  const kayitsiz = (id: string, ad: string, fiyat: number): Quote => teklif(id, '', { k1: fiyat }, { supplierName: ad });
  const adSor = (ad: string) => {
    menu('Karşılaştırma işlemleri');
    fireEvent.click(screen.getByRole('menuitem', { name: KAYITSIZ }));
    const p = screen.getByRole('dialog', { name: 'Kayıtlı olmayan tedarikçi teklifi' });
    doldur(p, /Tedarikçi adı/, ad);
    return p;
  };
  const gir = (p: HTMLElement) => within(p).getByRole('button', { name: 'Teklif gir' }) as HTMLButtonElement;
  const sutunlari = () => screen.queryAllByRole('button', { name: / işlemleri$/ }).map((x) => x.getAttribute('aria-label')).filter((x) => x !== 'Karşılaştırma işlemleri');

  it('ad yazılınca teklif penceresi açılır; teklif firmasız ve adıyla kaydedilir, sütunu "Kayıtlı değil" ile kalır; form ve e-posta yok', async () => {
    vi.spyOn(transport, 'yazimSonucu').mockResolvedValue(true);
    kur(talep());
    sayfa();
    fireEvent.click(gir(adSor('ORN Serbest Atölye')));
    const p = await screen.findByRole('dialog', { name: /^Teklif gir ORN Serbest Atölye/ });
    doldur(p, 'ORN-K1: birim fiyat', '7');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(screen.queryByRole('dialog', { name: /^Teklif gir/ })).toBeNull(); });
    const q = S.requests.t1!.quotes.find((x) => x.supplierName === 'ORN Serbest Atölye')!;
    expect([yaz.mock.calls.length, q.supplierId, q.prices]).toEqual([1, '', { k1: 7 }]);
    expect(within(tablo()).getByText(/Kayıtlı değil/)).toBeTruthy();
    expect(sutunlari().filter((x) => x?.startsWith('ORN Serbest'))).toHaveLength(1);
    expect(islemler('ORN Serbest Atölye').some((x) => /formu|e-postası/.test(x))).toBe(false);
  });

  it('kayıtlı firmanın adı yazılırsa giriş açılmaz, listeden eklemesi söylenir; vazgeçilen yeni tedarikçi yazılmaz', async () => {
    kur(talep());
    sayfa();
    const p = adSor('orn bir');
    expect(within(p).getByText(/ORN Bir kayıtlı/)).toBeTruthy();
    expect(gir(p).disabled).toBe(true);
    doldur(p, /Tedarikçi adı/, 'ORN Geçici');
    fireEvent.click(gir(p));
    fireEvent.click(within(await screen.findByRole('dialog', { name: /^Teklif gir ORN Geçici/ })).getByRole('button', { name: 'Vazgeç' }));
    islem('ORN Geçici', 'Tedarikçiyi kaldır');
    expect(sutunlari()).toEqual(['ORN Bir işlemleri', 'ORN İki işlemleri']);
    expect(yaz).not.toHaveBeenCalled();
  });

  it('ayrı adlar ayrı sütun; aynı ad (büyük küçük harf) aynı tedarikçinin iki teklifidir', () => {
    kur(talep({ status: 'eval', rfqs: [], quotes: [kayitsiz('q1', 'ORN Bir Usta', 10), kayitsiz('q2', 'ORN Öteki Usta', 12), kayitsiz('q3', 'orn bir usta', 9)] }));
    sayfa();
    expect(sutunlari()).toEqual(['ORN Bir Usta (1) işlemleri', 'ORN Bir Usta (2) işlemleri', 'ORN Öteki Usta işlemleri']);
  });

  it('4538: uzun unvan başlıkta kısalır, tam ad ipucunda okunur', () => {
    const uzun = 'ORN UZUN ADLI METAL KAPLAMA BOYA İMALAT TAŞIMACILIK SANAYİ TİCARET LİMİTED ŞİRKETİ';
    kur(talep({ status: 'eval', rfqs: [], quotes: [kayitsiz('q1', uzun, 10)] }));
    sayfa();
    expect(within(tablo()).getByText('ORN UZUN ADLI METAL KAPLAMA BOYA İMALAT…')).toBeTruthy();
    expect(tablo().querySelector(`[title^="${uzun}"]`)).not.toBeNull();
  });

  it('kaldırmak yalnız onun teklifini siler; onayda ve yazamayanda ekleme düğmesi yok', () => {
    kur(talep({ status: 'eval', quotes: [kayitsiz('q1', 'ORN Bir Usta', 10), teklif('q2', 'f1', { k1: 11 })] }));
    sayfa();
    islem('ORN Bir Usta', 'Tedarikçiyi ve teklifini kaldır');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Tedarikçiyi kaldır' })).getByRole('button', { name: 'Kaldır' }));
    expect(S.requests.t1!.quotes.map((q) => q.id)).toEqual(['q2']);
    for (const [status, yazar] of [['approval', true], ['rfq', false]] as const) {
      cleanup(); yetki.yazar = yazar; kur(talep({ status })); sayfa();
      expect(kayitsizEklenir(), status).toBe(false);
    }
  });

  it('4661: seçiliyken onaya gönder kaydetmez, firmaya bağlama penceresini açar; bağlanınca aynı gönderim sürer', () => {
    const ac = vi.fn();
    kayitsizFirmaKur(ac);
    kur(ikili({ rfqs: [], quotes: [teklif('q1', '', { k1: 10, k2: 20 }, { supplierName: 'ORN Kayitsiz' }), teklif('q2', 'f2', { k1: 12, k2: 21 })] }));
    sayfa();
    for (const k of ['ORN-K1', 'ORN-K2']) bas(`${k}: ORN Kayitsiz seç`);
    bas('Hepsini onaya gönder');
    const p = screen.queryByRole('dialog');
    if (p) fireEvent.click(within(p).getByRole('button', { name: /onaya gönder/i }));
    expect([yaz.mock.calls.length, S.requests.t1!.status, ac.mock.calls.length]).toEqual([0, 'eval', 1]);
    const acilis = ac.mock.calls[0]![0] as KayitsizFirmaAcilisi;
    expect([acilis.talepId, acilis.teklifIdler, acilis.devam?.etiket]).toEqual(['t1', ['q1'], 'Onaya gönder']);
    S.requests.t1!.quotes[0]!.supplierId = 'f1';
    acilis.devam!.yap();
    expect(yaz).toHaveBeenCalledTimes(1);
    kayitsizFirmaKur(null);
  });
});
