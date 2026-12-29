import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, backend } from '../merkez/store.ts';
import { transport } from '../merkez/tasiyici.ts';
import * as ui from '../merkez/ui.ts';
import { GIDEN_ONERI } from '../merkez/onay-onerisi.ts';
import { setOnaylayabilir } from '../merkez/roles.ts';
import { ONAY_BUTCESI } from '../merkez/onay-butcesi.ts';
import { taslagiBirak } from '../merkez/karar-matrisi.ts';
import { onayaGonderilenleriUnut } from '../merkez/karar-onayi.ts';
import { setFiyatKilidi } from '../merkez/util.ts';
import { OnaySayfasi } from './OnaySayfasi.tsx';
import { ciz, doldur, ikili, karar, kur, kutu, kutuAc, merkeziTaklitEt, ONAY, tablo, talep, talepYenilendi, teklif, telefonda } from './teklif-deneme.tsx';

// Onaylayanın sayfası: satın almanınkiyle aynı tablo ve karar çubuğu (hepsi, bir kısmı ya da hiçbiri).
let yaz: ReturnType<typeof merkeziTaklitEt>;
beforeEach(() => { yaz = merkeziTaklitEt(); S.me = { id: 'u7', email: '', name: 'ORN Onaylayan' }; setOnaylayabilir(true); ONAY_BUTCESI.veri = null; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); setOnaylayabilir(false); setFiyatKilidi(false); S.me = null; ONAY_BUTCESI.veri = null; taslagiBirak(); onayaGonderilenleriUnut(); GIDEN_ONERI.x = null; });

const onayda = (ek: Partial<PurchaseRequest> = {}) => ikili({ status: 'approval', award: karar(), ...ek });
const ac = (r: PurchaseRequest, ayar: object = {}) => { kur(r); S.settings = { ...DEFAULT_SETTINGS, approvalLimits: [{ max: null, role: 'Genel müdür' }], ...ayar }; return ciz(() => { const x = S.requests[S.requests['t2'] ? 't2' : 't1']!; return <OnaySayfasi key={x.id} r={x} />; }); };
const cubuk = () => screen.getByRole('region', { name: 'Onay' });
const ozet = () => document.querySelector('dl[aria-label="Karar özeti"]')!.textContent;
const dugme = (ad: string) => within(cubuk()).getByRole('button', { name: ad }) as HTMLButtonElement;
const notYaz = (metin: string) => { doldur(cubuk(), /Not|not/, metin); };
const sonYazilan = () => yaz.mock.calls.at(-1)![2] as PurchaseRequest;

describe('Onay sayfası', () => {
  it('kararın tablosu seçilenleri gösterir, seçtirmez; çubukta tutar, not ve üç karar düğmesi vardır', () => {
    ac(onayda());
    expect(kutu('ORN-K1', 'ORN Bir')!.getAttribute('aria-label')).toContain('seçili');
    expect(kutu('ORN-K1', 'ORN İki')!.getAttribute('aria-label')).not.toContain('seçili');
    expect(within(tablo()).queryByRole('button', { name: /seç$|onaya gönder/ })).toBeNull();
    expect(cubuk().textContent).toContain('2/2 kalem · 80 ₺');
    expect(within(cubuk()).getAllByRole('button').map((x) => x.textContent)).toEqual(['Hepsini reddet', 'Öneriyle geri gönder', 'Hepsini onayla']);
    // Kutudan açılan form yalnız okunur.
    const p = kutuAc('ORN-K1', 'ORN İki');
    expect(within(p).getByText('Teklif yalnız okunur.')).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Kaydet' })).toBeNull();
  });

  it('5497: vadeli kararda esas tutar ödenecek olandır, vade düşülmüş hâli adıyla ikincildir', () => {
    ac(onayda({ quotes: [teklif('q1', 'f1', { k1: 1000, k2: 2000 }, { payDays: 60 }), teklif('q2', 'f2', { k1: 1200, k2: 1800 })] }));
    expect(cubuk().textContent).toContain('2/2 kalem · 8.000 ₺');
    expect(ozet()).toMatch(/^Ödenecek tutar8\.000 ₺KDV hariç, peşin değeri 7\.\d{3} ₺/);
  });

  it('5497: başkasına ödenen masraf ödenecek tutarın içindedir ve yazar', () => {
    ac(onayda({ quotes: [teklif('q1', 'f1', { k1: 1000, k2: 2000 }, { thirdPartyCost: 700 }), teklif('q2', 'f2', { k1: 1200, k2: 1800 })] }));
    expect(cubuk().textContent).toContain('2/2 kalem · 8.700 ₺');
    expect(ozet()).toMatch(/^Ödenecek tutar8\.700 ₺KDV hariç, nakliye ve masraf 700 ₺ dahil, başkasına ödenen 700 ₺ dahil/);
  });

  it('onay: kayıtta oturumun adı ve not yazar', () => {
    ac(onayda());
    notYaz('ORN termin uygun');
    fireEvent.click(dugme('Hepsini onayla'));
    expect(sonYazilan().award!.approvals!.at(-1)).toMatchObject({ decision: 'approved', by: 'u7', name: 'ORN Onaylayan', note: 'ORN termin uygun' });
    expect(sonYazilan().log.at(-1)!.t).toBe('Onaylandı: ORN termin uygun');
  });

  it('ret nedensiz gitmez; nedeniyle talep değerlendirmeye döner', () => {
    ac(onayda());
    fireEvent.click(dugme('Hepsini reddet'));
    expect(yaz).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(within(cubuk()).getByRole('textbox', { name: 'Nedenini yazın (zorunlu not)' }));
    notYaz('ORN vade kısa');
    fireEvent.click(dugme('Hepsini reddet'));
    expect(sonYazilan().status).toBe('eval');
    expect(sonYazilan().award!.approvals!.at(-1)).toMatchObject({ decision: 'rejected', note: 'ORN vade kısa', name: 'ORN Onaylayan' });
    expect(sonYazilan().log.at(-1)!.t).toBe('Reddedildi: ORN vade kısa');
  });

  describe('öneriyle geri gönderme (5499)', () => {
    const oneriCubugu = () => screen.getByRole('region', { name: 'Öneri' });
    const oneriDugmesi = (ad: string) => within(oneriCubugu()).getByRole('button', { name: ad }) as HTMLButtonElement;
    const daire = (kalem: string, firma: string) => within(tablo()).getByRole('button', { name: new RegExp(`^${kalem}: ${firma} se[çc]`) });
    const basili = (kalem: string) => within(tablo()).getAllByRole('button', { pressed: true }).map((x) => x.getAttribute('aria-label')!).filter((x) => x.startsWith(kalem));
    const basla = () => { fireEvent.click(dugme('Öneriyle geri gönder')); };

    it('tablo öneri kipine geçer: daireler açılır, onay işaretleri kapanır; vazgeçince işaretler olduğu gibi durur (h)', () => {
      ac(onayda());
      fireEvent.click(within(tablo()).getByRole('checkbox', { name: 'ORN-K2: onayla' }));
      basla();
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Önerdiğiniz tekliflerin dairesine basın' }));
      expect(within(tablo()).queryByRole('checkbox')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Onay' })).toBeNull();
      expect(oneriDugmesi('Satın almaya geri gönder').disabled).toBe(true);
      fireEvent.click(oneriDugmesi('Vazgeç'));
      expect((within(tablo()).getByRole('checkbox', { name: 'ORN-K2: onayla' }) as HTMLInputElement).checked).toBe(false);
      expect(within(tablo()).queryByRole('button', { name: / seç$/ })).toBeNull();
    });

    it('(j) satırda tek basılı daire vardır; satın almanın seçimi çerçevesiyle durur, aynı daireye yeniden basınca ona dönülür (E6)', () => {
      ac(onayda());
      basla();
      expect(basili('ORN-K1')).toEqual(['ORN-K1: ORN Bir seç']);
      fireEvent.click(daire('ORN-K1', 'ORN İki'));
      expect(basili('ORN-K1')).toEqual(['ORN-K1: ORN İki seç, Sizin seçiminiz']);
      expect(kutu('ORN-K1', 'ORN Bir')!.getAttribute('aria-label')).toContain('satın almanın seçimi');
      expect(kutu('ORN-K1', 'ORN Bir')!.parentElement!.hasAttribute('data-eski')).toBe(true);
      expect(kutu('ORN-K1', 'ORN İki')!.parentElement!.hasAttribute('data-onaylayanin')).toBe(true);
      expect(oneriCubugu().textContent).toContain('1 kalemde başka teklif seçtinizÖnerinizle 84 ₺, satın almanın seçimiyle 80 ₺');
      fireEvent.click(daire('ORN-K1', 'ORN İki'));
      expect(basili('ORN-K1')).toEqual(['ORN-K1: ORN Bir seç']);
      expect(oneriDugmesi('Satın almaya geri gönder').disabled).toBe(true);
    });

    it('(a) gerekçesiz gitmez; kayda yalnız farklı kalem, gerekçe ve o günkü koşul yazılır', () => {
      ac(onayda({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), teklif('q2', 'f2', { k1: 12, k2: 18 }, { payDays: 45, otherCost: 5, discountPct: 10 })] }));
      basla();
      fireEvent.click(daire('ORN-K1', 'ORN İki'));
      fireEvent.click(oneriDugmesi('Satın almaya geri gönder'));
      expect(yaz).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(within(oneriCubugu()).getByRole('textbox', { name: 'Gerekçeyi yazın (zorunlu)' }));
      doldur(oneriCubugu(), /Gerekçe/, 'ORN vadesi uzun');
      fireEvent.click(oneriDugmesi('Satın almaya geri gönder'));
      expect(sonYazilan()).toMatchObject({ status: 'eval', award: { mode: 'single', quoteId: 'q1' } });
      expect(sonYazilan().award!.approvals!.at(-1)).toMatchObject({ decision: 'rejected', name: 'ORN Onaylayan', note: 'ORN vadesi uzun', oneri: { atama: { k1: 'q2' }, gerekce: 'ORN vadesi uzun', kosullar: { k1: { birim: 10.8, para: 'TRY', masraf: 5, vade: 45, avans: 0 } } } });
      expect(sonYazilan().log.at(-1)!.t).toBe('Öneriyle geri gönderildi: ORN vadesi uzun');
    });

    it('seçilemeyen teklifin dairesi onaylayana da kapalıdır', () => {
      ac(onayda({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }), teklif('q2', 'f2', { k1: 12, k2: 18 }, { compliant: false })] }));
      basla();
      expect((within(tablo()).getByRole('button', { name: 'ORN-K1: ORN İki seçilemez, Teknik şartlara uygun değil' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('kayıt reddedilirse kip, seçimler ve gerekçe ekranda durur; kabul edilince kapanır (E5)', async () => {
      const sonuc = vi.spyOn(transport, 'yazimSonucu').mockResolvedValue(false), r = onayda();
      ac(r);
      fireEvent.click(within(tablo()).getByRole('checkbox', { name: 'ORN-K2: onayla' }));
      doldur(cubuk(), /^Not/, 'ORN sonra');
      basla();
      fireEvent.click(daire('ORN-K1', 'ORN İki'));
      doldur(oneriCubugu(), /Gerekçe/, 'ORN termin');
      fireEvent.click(oneriDugmesi('Satın almaya geri gönder'));
      // Yazım beklenirken talep değerlendirmede görünür, reddedilince onaya geri döner.
      talepYenilendi({ ...r, status: 'eval' });
      expect(screen.queryByRole('region', { name: 'Öneri' })).toBeNull();
      await act(async () => { await Promise.resolve(); });
      talepYenilendi({ ...r });
      expect(basili('ORN-K1')).toEqual(['ORN-K1: ORN İki seç, Sizin seçiminiz']);
      expect((within(oneriCubugu()).getByRole('textbox') as HTMLTextAreaElement).value).toBe('ORN termin');
      // Vazgeçince kipten önce kaldırılan işaret ve not da durur; odak karar çubuğundadır.
      fireEvent.click(oneriDugmesi('Vazgeç'));
      expect(cubuk().textContent).toContain('1/2 kalem');
      expect((within(cubuk()).getByRole('textbox') as HTMLTextAreaElement).value).toBe('ORN sonra');
      expect(document.activeElement).toBe(cubuk());
      basla();
      fireEvent.click(daire('ORN-K1', 'ORN İki'));
      doldur(oneriCubugu(), /Gerekçe/, 'ORN termin');
      sonuc.mockResolvedValue(true);
      fireEvent.click(oneriDugmesi('Satın almaya geri gönder'));
      await act(async () => { await Promise.resolve(); });
      expect(screen.queryByRole('region', { name: 'Öneri' })).toBeNull();
    });

    it('(g) telefon: daireler kartlarda açılır, gerekçe pencerede sorulur', () => {
      telefonda();
      ac(onayda());
      fireEvent.click(dugme('Reddet…'));
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Kararı geri çevir' })).getByRole('button', { name: 'Öneriyle geri gönder' }));
      fireEvent.click(screen.getByRole('button', { name: 'ORN-K2: ORN İki seç' }));
      fireEvent.click(oneriDugmesi('Satın almaya geri gönder'));
      const p = screen.getByRole('dialog', { name: 'Öneriyle geri gönder' });
      fireEvent.click(within(p).getByRole('button', { name: 'Satın almaya geri gönder' }));
      expect(yaz).not.toHaveBeenCalled();
      doldur(p, /Gerekçe/, 'ORN daha ucuz');
      fireEvent.click(within(p).getByRole('button', { name: 'Satın almaya geri gönder' }));
      expect(sonYazilan().award!.approvals!.at(-1)!.oneri!.atama).toEqual({ k2: 'q2' });
    });
  });

  it('kısmi onay: işareti kalkan kalem tutardan düşer, notsuz gitmez; tek istekte döner ve sonuç numarasıyla yazar', async () => {
    const kismi = vi.spyOn(backend, 'kismiOnayVer').mockResolvedValue({ ayrilanId: 't2', ayrilanNo: 'ST-ORN-1-2' });
    const ileti = vi.spyOn(ui, 'toast').mockImplementation(() => undefined);
    ac(onayda());
    fireEvent.click(within(tablo()).getByRole('checkbox', { name: 'ORN-K2: onayla' }));
    expect(cubuk().textContent).toContain('1/2 kalem · 20 ₺');
    expect(cubuk().textContent).toContain('1 kalem satın almaya döner; ötekiler siparişe geçer.');
    fireEvent.click(dugme('1 kalemi onayla'));
    expect(kismi).not.toHaveBeenCalled();
    notYaz('ORN ikinci teklif alın');
    fireEvent.click(dugme('1 kalemi onayla'));
    expect(kismi).toHaveBeenCalledExactlyOnceWith('t1', ['k2'], 'ORN ikinci teklif alın');
    await vi.waitFor(() => { expect(ileti).toHaveBeenCalledWith('1 kalem onaylandı; 1 kalem ST-ORN-1-2 numarasıyla satın almaya döndü'); });
    expect(yaz).not.toHaveBeenCalled();
  });

  it('kısmi onay reddedilirse işaret ve not durur; hiç işaret kalmayınca onay kapalıdır', async () => {
    vi.spyOn(backend, 'kismiOnayVer').mockResolvedValue(null);
    ac(onayda());
    fireEvent.click(within(tablo()).getByRole('checkbox', { name: 'ORN-K2: onayla' }));
    notYaz('ORN not');
    fireEvent.click(dugme('1 kalemi onayla'));
    await act(async () => { await Promise.resolve(); });
    expect((within(tablo()).getByRole('checkbox', { name: 'ORN-K2: onayla' }) as HTMLInputElement).checked).toBe(false);
    expect((within(cubuk()).getByRole('textbox') as HTMLTextAreaElement).value).toBe('ORN not');
    fireEvent.click(within(tablo()).getByRole('checkbox', { name: 'ORN-K1: onayla' }));
    expect(dugme('0 kalemi onayla').disabled).toBe(true);
  });

  it('tek kalemde işaret kutusu yoktur ve düğme "Onayla"dır', () => {
    ac(talep({ status: 'approval', quotes: [teklif('q1', 'f1', { k1: 10 })], award: karar() }));
    expect(within(tablo()).queryByRole('checkbox')).toBeNull();
    expect(dugme('Onayla').className).toContain('birincil');
    expect(dugme('Reddet').className).not.toContain('birincil');
  });

  it('dört göz: kararı veren onaylayamaz, geri çekebilir; kapalıyken ayrı pencerede sorulur', () => {
    const kendi = onayda({ award: karar({ kararVerenId: 'u7' }) });
    const ilk = ac(kendi, { dortGoz: true });
    expect(cubuk().textContent).toContain('Başka bir yetkilinin onayı bekleniyor.');
    expect(within(cubuk()).getAllByRole('button').map((x) => x.textContent)).toEqual(['Hepsini reddet']);
    expect(within(tablo()).queryByRole('checkbox')).toBeNull();
    ilk.unmount();
    ac(kendi, { dortGoz: false });
    fireEvent.click(dugme('Hepsini onayla'));
    expect(yaz).not.toHaveBeenCalled();
    const p = screen.getByRole('dialog', { name: 'Kendi kararınızı onaylıyor musunuz?' });
    expect(p.textContent).toContain('Bu kararı siz verdiniz. Onaylayınca sipariş verilebilir.');
    expect(p.textContent).toContain('ORN Bir · 80 ₺');
    fireEvent.click(within(p).getByRole('button', { name: 'Hepsini onayla' }));
    expect(sonYazilan().award!.approvals!.at(-1)).toMatchObject({ decision: 'approved', by: 'u7' });
  });

  it('4947: aşımı onaylayamayana Onayla kapalıdır ve nedeni bağlıdır, geri çevirme açıktır; onaylayabilene ve bütçe okunamayınca açıktır', () => {
    const veri = (asimiOnaylar: boolean) => ({ asimiOnaylar, talepler: [{ talepId: 't1', satirlar: [{ yil: 2030, birim: 'Bakım', birimYazili: true, kalem: 'Üretim maliyeti', durum: 'asiyor' as const, butce: '50.00', kalan: '10.00', buAlim: '80.00', kursuz: 0 }] }] });
    ONAY_BUTCESI.veri = veri(false);
    const ilk = ac(onayda());
    expect(dugme('Hepsini onayla').disabled).toBe(true);
    expect(document.getElementById(dugme('Hepsini onayla').getAttribute('aria-describedby')!)!.textContent).toBe('Bütçe aşımı: Genel Müdür onaylar.');
    expect([dugme('Hepsini reddet').disabled, dugme('Öneriyle geri gönder').disabled]).toEqual([false, false]);
    ilk.unmount();
    for (const v of [veri(true), null]) {
      ONAY_BUTCESI.veri = v;
      const s = ac(onayda());
      expect(dugme('Hepsini onayla').disabled).toBe(false);
      s.unmount();
    }
  });

  it('onaylanmış kararda, onay işlemi olmayanda ve fiyat görmeyende karar çubuğu yoktur; tablo okunur', () => {
    ac(onayda({ award: karar({ approvals: [ONAY] }) })).unmount();
    for (const hazirla of [() => { ac(onayda({ award: karar({ approvals: [ONAY] }) })); }, () => { setOnaylayabilir(false); ac(onayda()); }, () => { setOnaylayabilir(true); setFiyatKilidi(true); ac(onayda()); }]) {
      hazirla();
      expect(screen.queryByRole('region', { name: 'Onay' })).toBeNull();
      expect(tablo()).toBeTruthy();
      cleanup();
    }
  });

  it('telefon: ret penceresinde not sorulur; başka talebe geçince pencere kapanır ve yazılan ötekini reddetmez (5295)', () => {
    telefonda();
    ac(onayda());
    fireEvent.click(dugme('Reddet…'));
    const p = screen.getByRole('dialog', { name: 'Kararı geri çevir' });
    fireEvent.click(within(p).getByRole('button', { name: 'Hepsini reddet' }));
    expect(yaz).not.toHaveBeenCalled();
    doldur(p, /Not/, 'ORN birincinin gerekçesi');
    talepYenilendi({ ...onayda(), id: 't2', no: 'ST-ORN-2' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(dugme('Reddet…'));
    expect((within(screen.getByRole('dialog')).getByRole('textbox') as HTMLTextAreaElement).value).toBe('');
    expect(yaz).not.toHaveBeenCalled();
    fireEvent.change(within(screen.getByRole('dialog')).getByRole('textbox'), { target: { value: 'ORN ikinci' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hepsini reddet' }));
    expect(sonYazilan()).toMatchObject({ id: 't2', status: 'eval' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
