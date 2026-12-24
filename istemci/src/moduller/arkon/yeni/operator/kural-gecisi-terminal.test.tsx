import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4213-2, 4273: terminal, makine ayrımı kipini ve NC program maddesinin etkisini Çalışma kurallarından okur. Durdur'da engeli bugünkü gibi önceden gösterir;
// Sorarak geç ve Direkt geç'te engellemez (son söz sunucunun). Paket, makine ve emir adları uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const PAKET = {
  id: 'tmi-ie-77', no: 'UE-DENEME-77', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: 77, isEmriId: 770 },
};
const TESIS = {
  wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }],
  mcs: [{ id: 'MK-1', name: 'Deneme makine 1', st: 'IST-1' }, { id: 'MK-2', name: 'Deneme makine 2', st: 'IST-1' }],
};
const SECENEKLER = [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'sor', etiket: 'Sorarak geç' }, { deger: 'gec', etiket: 'Direkt geç' }];
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar?: { state?: string; mcs?: unknown }[] }).satirlar ?? []);

function kur(
  kipler: Record<string, string>, ek: (adres: string, istek?: RequestInit) => Response | null = () => null,
  kayitEkle?: (tur: string, satirlar: Record<string, unknown>[]) => unknown, pakete: object = {}, durum?: string,
): { istekler: Istek[]; ayrimOkundu: () => boolean } {
  const istekler = sunucuKur(ISTASYONLU, {
    belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: { ...PAKET, ...pakete } }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
      ...(durum ? { results: [{ kimlik: PAKET.id, surum: 1, govde: { machine: 'IST-1', id: PAKET.id, pkgId: PAKET.id, orderNo: PAKET.no, state: durum, good: 0, scrap: 0, at: 1 } }] } : {}) }, ...(kayitEkle ? { kayitEkle } : {}),
  });
  const asil = globalThis.fetch;
  let ayrim = false;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const a = String(adres);
    if (a.endsWith('/uretim-emirleri/terminal-kurallari')) {
      const ayarlar = Object.entries(kipler).filter(([a]) => !a.startsWith('madde:'))
        .map(([anahtar, deger]) => ({ ayar: { anahtar, tur: 'secim', deger, baslik: 'B', aciklama: 'A', secenekler: SECENEKLER }, guncelleyen: null, zaman: null }));
      // 4273: hazırlık maddesinin etkisi madde satırındadır.
      const maddeler = Object.entries(kipler).filter(([a]) => a.startsWith('madde:'))
        .map(([a, etki]) => ({ kod: a.slice(6), ad: 'B', kisa: 'B', sistem: true, acik: true, etki, kurulum: 'gec', kilitli: false, surum: 1 }));
      return new Response(JSON.stringify({ ayarlar, maddeler, yazabilir: false, gevsek: 0, sonYediGunGecis: 0 }), { status: 200 });
    }
    if (a.includes('/arkon/makine-ayrimlari')) {
      ayrim = true;
      return new Response(JSON.stringify({ planMakinesi: null, ayrimlar: [{ mc: 'MK-2', emirNo: 'UE-DENEME-88', opNo: 20, baslangic: '2026-10-21T10:30:00+03:00' }] }), { status: 200 });
    }
    return ek(a, istek) ?? asil(adres, istek);
  });
  return { istekler, ayrimOkundu: () => ayrim };
}

const AYRIM = 'uretim-emirleri.terminal-makine-ayrimi';
const CNC = 'madde:cnc';

// 4693 D2: cihazın makinesi emirde seçili değil ve emrin makinesi başka.
const EMIR_DISI = 'uretim-emirleri.terminal-emir-makinesi-disi';

async function bagliCihazdaBaslat(kip: string): Promise<Istek[]> {
  window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
  window.localStorage.setItem('arkon:machine', JSON.stringify('MK-2'));
  const { istekler, ayrimOkundu } = kur({ [AYRIM]: kip });
  arkonAc('/uretim-terminali');
  expect(await screen.findByRole('heading', { name: /UE-DENEME-77/ }, { timeout: 10000 })).toBeTruthy();
  await waitFor(() => { expect(ayrimOkundu()).toBe(true); }, { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 300));
  fireEvent.click(within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ }));
  return istekler;
}

describe('4213-2 terminal kipleri (Üretim Terminali)', () => {
  it('makine ayrımı Durdur: cihazın makinesi başka işe ayrılmışsa başlatılmaz, ayrım yazılır', async () => {
    const istekler = await bagliCihazdaBaslat('durdur');
    expect(await screen.findByText(/UE-DENEME-88/, undefined, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.queryByRole('dialog', { name: 'Malzeme kartını okut' })).toBeNull();
    expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(false);
  }, 40000);

  it.each(['sor', 'gec'])('makine ayrımı %s: ayrılmış makine kilitlenmez, başlatma kart sorusuna geçer (son söz sunucunun)', async (kip) => {
    await bagliCihazdaBaslat(kip);
    expect(await screen.findByRole('dialog', { name: 'Malzeme kartını okut' }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByText(/UE-DENEME-88/)).toBeNull();
  }, 40000);

  const hazirlik = (maddeler: { madde: string; durum: string }[]) => ({
    maddeler: maddeler.map((m) => ({ ...m, muafTutulur: m.madde === 'cnc', isEmriDuzeyi: true })),
    muafiyetler: [],
    isEmirleri: [{ isEmriId: 770, opNo: 10, ad: 'Torna', bitti: false, maddeler }],
  });
  const hazirlikla = (kip: string, maddeler: { madde: string; durum: string }[]) => kur({ [CNC]: kip }, (a) =>
    (a.includes('/adimli-emirler/77/hazirlik') ? new Response(JSON.stringify(hazirlik(maddeler)), { status: 200 }) : null));

  it.each([
    ['durdur', 'Başlatılamaz · eksik: NC program'],
    ['sor', 'Eksik: NC program · başlatırken gerekçe sorulur'],
    ['gec', 'Eksik: NC program · başlatma engellenmez'],
  ])('yalnız NC program eksikken kip %s: "%s"', async (kip, metin) => {
    hazirlikla(kip, [{ madde: 'cnc', durum: 'eksik' }]);
    arkonAc('/uretim-terminali');
    expect(await screen.findByText(metin, undefined, { timeout: 10000 })).toBeTruthy();
    if (kip !== 'durdur') expect(screen.queryByText(/^Başlatılamaz/)).toBeNull();
  }, 40000);

  it('NC program Uyarır iken başka durduran madde eksikse "Başlatılamaz" yalnız durduranı sayar', async () => {
    hazirlikla('gec', [{ madde: 'cnc', durum: 'eksik' }, { madde: 'talimat-okundu', durum: 'eksik' }]);
    arkonAc('/uretim-terminali');
    expect(await screen.findByText('Başlatılamaz · eksik: Talimat okundu', undefined, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('4960: elle "hazır değil" NC program, madde Uyarır iken de "Başlatılamaz" der; etki terminal kurallarından değil iş emrinin cevabından okunur', async () => {
    const v = hazirlik([{ madde: 'cnc', durum: 'eksik' }]);
    const govde = { ...v, isEmirleri: v.isEmirleri.map((i) => ({ ...i, maddeler: [{ madde: 'cnc', durum: 'eksik', etki: 'durdur' }] })) };
    kur({ [CNC]: 'gec' }, (a) => (a.includes('/adimli-emirler/77/hazirlik') ? new Response(JSON.stringify(govde), { status: 200 }) : null));
    arkonAc('/uretim-terminali');
    expect(await screen.findByText('Başlatılamaz · eksik: NC program', undefined, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  // Ret -> pencere -> onay: CORE'un "Sorarak geç" reddi pencereyi açar; onay gövdesi reddedilen kaydın kimliği, engellerin kuralları ve
  // kırpılmış gerekçedir. Vazgeç'te işin başlatılmadığı söylenir.
  const RET_METNI = 'Üretim bu işi ORN-TEZGAH-5 için verdi; iş yalnız orada başlar ve sürer.';
  async function retliBaslat(onayCevabi: () => Response, kartla = false): Promise<{ onaylar: unknown[]; cid: () => string }> {
    const onaylar: unknown[] = [];
    let cid = '';
    kur({ 'uretim-emirleri.terminal-kartsiz-baslatma': 'sor' }, (a, istek) => {
      if (!a.endsWith('/arkon/kural-gecisi')) return null;
      onaylar.push(JSON.parse(String(istek?.body)));
      return onayCevabi();
    }, (tur, satirlar) => {
      const baslat = tur === 'events' ? satirlar.find((x) => x['state'] === 'running') : undefined;
      if (baslat === undefined) return { eklenen: satirlar.length };
      cid = String(baslat['cid']);
      return {
        eklenen: 0, uyarilar: [],
        reddedilen: [{ cid, ileti: RET_METNI, tmiDurum: 'queued', kuralGecisi: { emirId: 77, eylem: 'baslat', engeller: [
          { kural: 'atama-disi', metin: RET_METNI }, { kural: 'makine-ayrimi', metin: 'ORN-TEZGAH-3 bu saatte başka işe ayrılmış.' },
        ] } }],
      };
    });
    arkonAc('/uretim-terminali');
    expect(await screen.findByRole('heading', { name: /UE-DENEME-77/ }, { timeout: 10000 })).toBeTruthy();
    const baslat = within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ }) as HTMLButtonElement;
    await waitFor(() => { expect(baslat.disabled).toBe(false); }, { timeout: 10000 });
    fireEvent.click(baslat);
    const k = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' }, { timeout: 10000 });
    if (kartla) {
      fireEvent.change(within(k).getByPlaceholderText(/RP 120/), { target: { value: 'RP:5' } });
      fireEvent.click(within(k).getByRole('button', { name: /Kartla başlat/ }));
    } else {
      fireEvent.change(within(k).getByLabelText(/Kartsız başlatma gerekçesi/), { target: { value: 'ORN kart basılamadı' } });
      fireEvent.click(await within(k).findByRole('button', { name: /Kartsız başlat/ }));
    }
    return { onaylar, cid: () => cid };
  }

  it('ret pencereyi açar; onay gövdesi kayıt kimliği, engel kuralları ve kırpılmış gerekçe', async () => {
    const { onaylar, cid } = await retliBaslat(() => new Response(JSON.stringify({ tamam: true }), { status: 200 }));
    const p = await screen.findByRole('dialog', { name: /Bu iş şu kurallara takıldı \(2\)/ }, { timeout: 15000 });
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: '  ORN-TEZGAH-5 arızalı  ' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle başlat' }));
    await waitFor(() => { expect(onaylar).toHaveLength(1); }, { timeout: 10000 });
    expect(onaylar[0]).toEqual({ emirId: 77, cid: cid(), kuralGecisi: { kurallar: ['atama-disi', 'makine-ayrimi'], gerekce: 'ORN-TEZGAH-5 arızalı' } });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: /Bu iş şu kurallara takıldı/ })).toBeNull(); }, { timeout: 10000 });
  }, 40000);

  it.each([['kartsız', false], ['kartla', true]])('Vazgeç onay göndermez, işin başlatılmadığını söyler; iş Sırada kalır (%s başlatma)', async (_ad, kartla) => {
    const { onaylar } = await retliBaslat(() => new Response(JSON.stringify({ tamam: true }), { status: 200 }), kartla);
    const p = await screen.findByRole('dialog', { name: /Bu iş şu kurallara takıldı/ }, { timeout: 15000 });
    fireEvent.click(within(p).getByRole('button', { name: /Vazgeç/ }));
    expect(await screen.findByText(/İşiniz başlatılmadı/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(onaylar).toEqual([]);
    // Ret CORE'daki hâli (sırada) bildirir: iş ekranda çalışıyor kalmaz, Başlat yeniden görünür.
    const durum = within(screen.getByRole('group', { name: 'İş durumu' }));
    expect(await durum.findByRole('button', { name: /Başlat/ }, { timeout: 10000 })).toBeTruthy();
    expect(document.body.textContent).toMatch(/Sırada/);
    await new Promise((r) => setTimeout(r, 2500));
    expect(document.body.textContent).not.toMatch(/Çalışıyor|Üretim başladı/);
  }, 40000);

  // 4693 D2: devralınan makine emirde seçili değilse sunucu devralmayı gerekçe ister diye reddeder; pencere açılır, aynı devralma gerekçeyle gider.
  async function devralmayaKadar(cevaplar: (() => Response)[], tutan = { id: 9, ad: 'Deneme kişi' }, pencerede?: (p: HTMLElement) => void): Promise<unknown[]> {
    const gidenler: unknown[] = [];
    kur({ 'uretim-emirleri.terminal-kartsiz-baslatma': 'sor' }, (a, istek) => {
      if (!a.endsWith('/arkon/makine-devral')) return null;
      gidenler.push(JSON.parse(String(istek?.body)));
      return cevaplar[gidenler.length - 1]!();
    }, (tur, satirlar) => {
      const baslat = tur === 'events' ? satirlar.find((x) => x['state'] === 'running') : undefined;
      if (baslat === undefined) return { eklenen: satirlar.length };
      return { eklenen: 0, uyarilar: [], reddedilen: [{ cid: String(baslat['cid']), ileti: 'MK-2 dolu', tmiDurum: 'queued', makineDolu: {
        devralEmirId: 77, devralIsEmriId: 771, doluOlan: { isEmriId: 881, kullanimId: 5, makine: { id: 2, ad: 'Deneme makine 2' }, emir: { id: 88, emirNo: 'UE-DENEME-88' }, kisi: tutan, baslama: '2026-10-21T10:30:00+03:00' },
      } }] };
    });
    arkonAc('/uretim-terminali');
    expect(await screen.findByRole('heading', { name: /UE-DENEME-77/ }, { timeout: 10000 })).toBeTruthy();
    const baslat = within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ }) as HTMLButtonElement;
    await waitFor(() => { expect(baslat.disabled).toBe(false); }, { timeout: 10000 });
    fireEvent.click(baslat);
    const k = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' }, { timeout: 10000 });
    fireEvent.change(within(k).getByLabelText(/Kartsız başlatma gerekçesi/), { target: { value: 'ORN kart basılamadı' } });
    fireEvent.click(await within(k).findByRole('button', { name: /Kartsız başlat/ }));
    const durdur = await screen.findByRole('button', { name: DEVRAL }, { timeout: 15000 });
    pencerede?.(durdur.closest('[role="dialog"]') as HTMLElement);
    fireEvent.click(durdur);
    const p = await screen.findByRole('dialog', { name: 'Bu iş şu kurala takıldı' }, { timeout: 10000 });
    expect(p.textContent).toContain('Emirde seçili olmayan makine');
    expect(screen.queryByRole('button', { name: DEVRAL })).toBeNull();
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN-TEZGAH-1 arızalı' } });
    return gidenler;
  }
  const DEVRAL = 'Durdur ve başlat';
  const DISI_RET = () => new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'MK-2 bu emirde seçili değil.', ayrinti: { kuralGecisi: [{ kural: 'emir-makinesi-disi', metin: 'MK-2 bu emirde seçili değil.' }] } }), { status: 409 });

  it('4693 D2: gerekçe isteyen devralma pencereyi açar, aynı devralma gerekçeyle yeniden gönderilir', async () => {
    const gidenler = await devralmayaKadar([DISI_RET, () => new Response(JSON.stringify({ tamam: true }), { status: 200 })]);
    fireEvent.click(screen.getByRole('button', { name: 'Gerekçeyle başlat' }));
    await waitFor(() => { expect(gidenler).toHaveLength(2); }, { timeout: 10000 });
    expect(gidenler[0]).toMatchObject({ emirId: 77, isEmriId: 771, kullanimId: 5, durdurulanEmirId: 88, durdurulanIsEmriId: 881 });
    expect(gidenler[1]).toEqual({ ...(gidenler[0] as object), kuralGecisi: { kurallar: ['emir-makinesi-disi'], gerekce: 'ORN-TEZGAH-1 arızalı' } });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Bu iş şu kurala takıldı' })).toBeNull(); }, { timeout: 10000 });
    expect(await screen.findByText(/UE-DENEME-88 durduruldu; işiniz başlatıldı/)).toBeTruthy();
  }, 40000);

  it('4727: makineyi oturumdaki operatör tutuyorsa pencere "siz başlattınız" der', async () => {
    let metin = '';
    await devralmayaKadar([DISI_RET], { id: OPERATOR.kullanici.id, ad: OPERATOR.kullanici.ad }, (p) => { metin = p.textContent; });
    expect(metin).toContain('Deneme makine 2 makinesinde UE-DENEME-88 işini siz başlattınız, önce durdurulmalı.');
    expect(metin).not.toContain(`${OPERATOR.kullanici.ad}, `);
  }, 40000);

  it('4693 D2: devralma gerekçesi yine reddedilirse pencere nedeniyle açık kalır; Vazgeç işin başlatılmadığını söyler', async () => {
    const gidenler = await devralmayaKadar([DISI_RET, () => new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'Kural artık durdurur.' }), { status: 409 })]);
    fireEvent.click(screen.getByRole('button', { name: 'Gerekçeyle başlat' }));
    expect(await screen.findByText(/Kural artık durdurur/, undefined, { timeout: 10000 })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Bu iş şu kurala takıldı' })).getByRole('button', { name: /Vazgeç/ }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Bu iş şu kurala takıldı' })).toBeNull(); }, { timeout: 10000 });
    expect(gidenler).toHaveLength(2);
  }, 40000);

  // Ayardaki iş başka makineye bağlı cihazda da görünür. Kural soracaksa "Plan başka makinede" ayrıca sorulmaz; kural Direkt geç'teyse eski soru kalır.
  it.each([['sor', false], ['gec', true]])('4693 D2: emirde seçili olmayan bağlı makinede kip %s iken plan farkı penceresi: %s', async (kip, acilir) => {
    window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
    window.localStorage.setItem('arkon:machine', JSON.stringify('MK-2'));
    kur({ [EMIR_DISI]: kip, [AYRIM]: 'gec', 'uretim-emirleri.terminal-kartsiz-baslatma': 'sor' }, undefined, undefined, { mc: 'MK-1' }, 'setup');
    arkonAc('/uretim-terminali');
    expect(await screen.findByRole('heading', { name: /UE-DENEME-77/ }, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 500));
    fireEvent.click(within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat|Üretime/ }));
    if (acilir) expect(await screen.findByRole('dialog', { name: 'Plan başka makinede' }, { timeout: 10000 })).toBeTruthy();
    else {
      await new Promise((r) => setTimeout(r, 700));
      expect(screen.queryByRole('dialog', { name: 'Plan başka makinede' })).toBeNull();
    }
  }, 40000);
});
