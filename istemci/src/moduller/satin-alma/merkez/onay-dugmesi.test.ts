import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { merkezAdresi } from './bagla.ts';
import { YAZAN_OTURUM, ekranliBagla, talebiAc, talepYuklendi, sekme, testOturumuYaz } from './test-ekrani.ts';

const K1 = '00000000-0000-4000-8000-0000000000c1';
const QA = '00000000-0000-4000-8000-0000000000a1';
// Kişi ve tedarikçi uydurmadır. Kararı başkası verdi (8): dört gözde kararı verenin Onayla'sı yoktur (4661 D2).
const t: Talep = {
  id: '00000000-0000-4000-8000-000000000301', no: 'ST-2026-001', baslik: 'Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'onayda', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: K1, katalogId: null, ad: 'Deneme kalem', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
  teklifIstekleri: [],
  teklifler: [{ id: QA, firmaId: 3, tedarikciAdi: 'Deneme A', teklifTarihi: '2026-10-05', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null,
    teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: K1, birimFiyat: '100' }] }],
  karar: { mod: 'tek', teklifId: QA, bolunme: [], gerekce: '', kararVerenKisiId: 8, kararVerenAdi: 'Deneme Karar', kararTarihi: '2026-10-06', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
  onaylar: [], hareketler: [], senaryolar: [], surum: 2, olusturma: '2026-10-01T08:00:00.000Z', guncelleme: '2026-10-06T08:00:00.000Z',
};
const acilis: AcilisCevabi = {
  kullanici: { id: 7, ad: 'Deneme Alıcı' }, talepler: [t], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; testOturumuYaz(null); });

async function ac(onaylayabilir: boolean): Promise<{ kok: HTMLElement; kapat: () => void }> {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(acilis), { status: 200, headers: { 'content-type': 'application/json' } })));
  const kok = document.createElement('div');
  document.body.append(kok);
  testOturumuYaz(YAZAN_OTURUM);
  const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {}, onaylayabilir });
  await vi.waitFor(() => expect(talepYuklendi(t.id)).toBe(true));
  talebiAc(t.id);
  await vi.waitFor(() => expect(sekme(kok, 'approval')).not.toBeNull());
  sekme(kok, 'approval')!.click();
  // 4467 D4b: onay teklif toplama sayfasındadır (talebe gidiş oraya yönlenir).
  await vi.waitFor(() => expect(kok.querySelector('.sa-teklif-toplama')?.textContent).toContain('Onayda'));
  return { kok, kapat };
}

describe('TMI Ç5: Satın Alma ekranında onay düğmeleri yalnız onay işlemi olana', () => {
  it('onay işlemi olmayan satın almacı Onayla ve Reddet görmez; onayın kimde olduğu yazılır', async () => {
    const { kok, kapat } = await ac(false);
    expect(kok.querySelector('[data-onay-eylemi="onayla"]')).toBeNull();
    expect(kok.querySelector('[role="region"][aria-label="Onay"]')).toBeNull();
    expect(kok.textContent).toContain('Onay, onay yetkisi olan kişide');
    kapat();
  });
  it('onay işlemi olan kişi düğmeleri görür', async () => {
    const { kok, kapat } = await ac(true);
    const b = kok.querySelector('[aria-label="Onay"]')!;
    expect(b.querySelector('[data-onay-eylemi="onayla"]')?.textContent).toContain('Onayla');
    expect([...b.querySelectorAll('button')].map((x) => x.textContent)).toContain('Reddet');
    kapat();
  });
});

describe('3431 a: e-postadaki Onayla ve Reddet talebi açıp ilgili denetime odaklanır', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); });
  for (const [eylem, secici] of [['onayla', '[data-act="approve"]'], ['reddet', '#ap-note']] as const) {
    it(`${eylem}: ${eylem === 'onayla' ? 'Onayla görünür alana alınır, odak almaz (tek Enter onaylamasın)' : 'ret notu odak alır'}; onay kendiliğinden verilmez`, async () => {
      const kaydir = vi.fn();
      Element.prototype.scrollIntoView = kaydir;
      const fetch = vi.fn(async (_yol: string, _secenek?: RequestInit) => new Response(JSON.stringify(acilis), { status: 200, headers: { 'content-type': 'application/json' } }));
      vi.stubGlobal('fetch', fetch);
      window.history.replaceState(null, '', `/satin-alma/onaylar?talep=${t.id}&eylem=${eylem}`);
      const kok = document.createElement('div');
      document.body.append(kok);
      const kapat = ekranliBagla(kok, { rol: 'approver', sayfa: 'dash', yol: '/satin-alma/onaylar', git: () => {}, onaylayabilir: true });
      if (eylem === 'reddet') await vi.waitFor(() => expect(document.activeElement).toBe(kok.querySelector(secici)));
      else {
        await vi.waitFor(() => expect(kaydir.mock.contexts).toContain(kok.querySelector(secici)));
        expect(document.activeElement).not.toBe(kok.querySelector(secici));
      }
      expect(fetch.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(false);
      expect(new URLSearchParams(window.location.search).get('eylem')).toBeNull();
      expect(new URLSearchParams(window.location.search).get('talep')).toBe(t.id);
      kapat();
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });
  }
});

describe('3466-1: telefondaki ret penceresi', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); });
  it('sayfadaki not pencereye taşınır; pencereye yazılan neden gönderilir ve pencere kapanır', async () => {
    const fetch = vi.fn(async (_yol: string, _secenek?: RequestInit) => new Response(JSON.stringify(acilis), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    window.history.replaceState(null, '', `/satin-alma/onaylar?talep=${t.id}`);
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'approver', sayfa: 'dash', yol: '/satin-alma/onaylar', git: () => {}, onaylayabilir: true });
    await vi.waitFor(() => expect(kok.querySelector('.sa-oy-alt [data-act="ret-penceresi"]')).not.toBeNull());
    kok.querySelector<HTMLTextAreaElement>('#ap-note')!.value = 'ORN- önceki not';
    kok.querySelector<HTMLElement>('.sa-oy-alt [data-act="ret-penceresi"]')!.click();
    const pencere = () => document.querySelector<HTMLTextAreaElement>('#modal-root #ap-ret-notu');
    await vi.waitFor(() => expect(pencere()).not.toBeNull());
    expect(pencere()!.value).toBe('ORN- önceki not');
    pencere()!.value = 'ORN- vade kısa';
    document.querySelector<HTMLElement>('#modal-root [data-act="reject"][data-not="ap-ret-notu"]')!.click();
    await vi.waitFor(() => expect(fetch.mock.calls.some((c) => c[1]?.method === 'POST' && String(c[1]?.body).includes('ORN- vade kısa'))).toBe(true));
    expect(fetch.mock.calls.some((c) => c[1]?.method === 'POST' && String(c[1]?.body).includes('ORN- önceki not'))).toBe(false);
    expect(document.getElementById('modal-root')?.childElementCount ?? 0).toBe(0);
    kapat();
  });

  it('adres öteki talebe geçince açık pencere kapanır; yazılan gerekçe öteki talebi reddetmez (5295)', async () => {
    const oteki: Talep = { ...t, id: '00000000-0000-4000-8000-000000000303', no: 'ST-2026-003', baslik: 'Öteki talep' };
    const fetch = vi.fn(async (_yol: string, _secenek?: RequestInit) => new Response(JSON.stringify({ ...acilis, talepler: [t, oteki] }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    window.history.replaceState(null, '', `/satin-alma/onaylar?talep=${t.id}`);
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'approver', sayfa: 'dash', yol: '/satin-alma/onaylar', git: () => {}, onaylayabilir: true });
    await vi.waitFor(() => expect(kok.querySelector('.sa-oy-alt [data-act="ret-penceresi"]')).not.toBeNull());
    kok.querySelector<HTMLElement>('.sa-oy-alt [data-act="ret-penceresi"]')!.click();
    document.querySelector<HTMLTextAreaElement>('#modal-root #ap-ret-notu')!.value = 'ORN- birincinin gerekçesi';
    merkezAdresi({ talep: oteki.id, bolum: null });
    await vi.waitFor(() => expect(kok.querySelector('.sa-kimlik-no')?.textContent).toBe('ST-2026-003'));
    document.querySelector<HTMLElement>('#modal-root [data-act="reject"]')?.click();
    await new Promise((bitti) => { setTimeout(bitti, 50); });
    expect(fetch.mock.calls.filter((c) => c[1]?.method === 'POST').map((c) => c[0])).toEqual([]);
    expect(document.getElementById('modal-root')?.childElementCount ?? 0).toBe(0);
    kapat();
  });

  it('aynı talebin başka bölümüne geçince açık pencere ve yazılan durur (5295)', async () => {
    const fetch = vi.fn(async (_yol: string, _secenek?: RequestInit) => new Response(JSON.stringify(acilis), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    window.history.replaceState(null, '', `/satin-alma/onaylar?talep=${t.id}`);
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'approver', sayfa: 'dash', yol: '/satin-alma/onaylar', git: () => {}, onaylayabilir: true });
    await vi.waitFor(() => expect(kok.querySelector('.sa-oy-alt [data-act="ret-penceresi"]')).not.toBeNull());
    kok.querySelector<HTMLElement>('.sa-oy-alt [data-act="ret-penceresi"]')!.click();
    document.querySelector<HTMLTextAreaElement>('#modal-root #ap-ret-notu')!.value = 'ORN- yarım gerekçe';
    merkezAdresi({ talep: t.id, bolum: 'compare' });
    expect(document.querySelector<HTMLTextAreaElement>('#modal-root #ap-ret-notu')?.value).toBe('ORN- yarım gerekçe');
    kapat();
  });
});

describe('3431 a: onay yetkili satın almacıda e-postadaki eylem teklif toplamadaki onay bölümünde aynı denetimi bulur (4467 D4b)', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); Reflect.deleteProperty(Element.prototype, 'scrollIntoView'); });
  it('onayla: Onayla görünür alana alınır, odak almaz; reddet: not alanı odak alır; yazma yok, eylem adresten silinir', async () => {
    for (const eylem of ['onayla', 'reddet'] as const) {
      const kaydir = vi.fn();
      Element.prototype.scrollIntoView = kaydir;
      const fetch = vi.fn(async (_yol: string, _secenek?: RequestInit) => new Response(JSON.stringify(acilis), { status: 200, headers: { 'content-type': 'application/json' } }));
      vi.stubGlobal('fetch', fetch);
      window.history.replaceState(null, '', `/satin-alma/talepler?talep=${t.id}&eylem=${eylem}`);
      const kok = document.createElement('div');
      document.body.append(kok);
      testOturumuYaz(YAZAN_OTURUM);
      const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {}, onaylayabilir: true });
      // Talep, önceki testin yerelde değiştirdiği hâliyle (ör. reddedilmiş) önce çizilebilir; sunucudan gelen onayda hâli beklenir.
      await vi.waitFor(() => expect(kok.querySelector('#ap-onayla')?.getAttribute('data-onay-eylemi')).toBe('onayla'), { timeout: 3000 });
      if (eylem === 'onayla') {
        // Ekran yeniden çizilebilir; kaydırılan öğe aynı işaretli Onayla düğmesidir.
        await vi.waitFor(() => expect((kaydir.mock.contexts as Element[]).some((e) => e.id === 'ap-onayla' && e.getAttribute('data-onay-eylemi') === 'onayla')).toBe(true));
        expect(document.activeElement?.getAttribute('data-onay-eylemi')).not.toBe('onayla');
      } else await vi.waitFor(() => expect(document.activeElement).toBe(kok.querySelector('[data-onay-eylemi="reddet"]')));
      expect(new URLSearchParams(window.location.search).get('eylem')).toBeNull();
      expect(fetch.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(false);
      kapat();
      document.body.innerHTML = '';
    }
  });
});

// 4417: merkezin Talepler süzgeci (TMI Ç3 "Onayda" sayısı) kalktı; onaylı kararlı talep Talepler tek tablosunda "Siparişe çevir" tuşuyla
// ayrılır (talep/eylem-adresi.test T2, sunucuda talep-sureci.test "4417 kararOnayli").

describe('4665 (T14, Risk 1): eski Onaylar bağlantısı talep onayında talebin sayfasına yönlenir', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); });
  const GONDERIM = { id: 1, tur: 'gonder' as const, zaman: '2026-10-01T08:00:00.000Z', kisiId: 5, kisiAdi: 'Deneme Kişi', notlar: '', vekaletenAdi: null };
  it.each([
    ['gönderilmiş', [GONDERIM]],
    ['5124: beklerken çizimi güncellenmiş', [GONDERIM, { ...GONDERIM, id: 2, tur: 'ret' as const, onayKaldirma: 'duzenleme' as const }]],
  ])('onaycı ?talep=&eylem=onayla ile gelince talebin sayfası dönüşle açılır; karar yazılmaz, merkezin onay gövdesi çizilmez (%s)', async (_ad, talepOnaylari) => {
    const bekleyen: Talep = { ...t, id: '00000000-0000-4000-8000-000000000302', no: 'ST-2026-002', durum: 'talep_onayda', karar: null, talepOnaylari };
    const fetch = vi.fn(async (_yol: string, _secenek?: RequestInit) => new Response(JSON.stringify({ ...acilis, talepler: [bekleyen] }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    window.history.replaceState(null, '', `/satin-alma/onaylar?talep=${bekleyen.id}&eylem=onayla`);
    const kok = document.createElement('div');
    document.body.append(kok);
    const git = vi.fn();
    const kapat = ekranliBagla(kok, { rol: 'approver', sayfa: 'dash', yol: '/satin-alma/onaylar', git, onaylayabilir: true });
    await vi.waitFor(() => expect(git.mock.calls.map((c) => c[0])).toContain(`/satin-alma/talepler?talep=${bekleyen.id}&donus=onaylar`));
    expect(fetch.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(false);
    expect(kok.querySelector('#tap-note')).toBeNull();
    kapat();
  });
});
