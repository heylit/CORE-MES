import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IkPuantajCevabi } from '#paylasilan/sozlesme/ik.ts';
import { IK_YONETICI, ikAc, ornekVeri } from '../test-ortak.tsx';

type Govde = Record<string, unknown>;
interface Istek { yol: string; kimlikler: string[] }

beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx')]); });
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-20T09:00:00')); });
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); vi.useRealTimers(); });

// Sunucunun kuralı: kimlik kayıtlıysa sürümsüz yazma 409 alır, toplu yazma ya hep ya hiç. `kayip`: yazılır ama cevabı ulaşmaz.
function sunucu(puantaj?: IkPuantajCevabi) {
  const veri = ornekVeri();
  const yazilan = new Map<string, { govde: Govde; surum: number }>();
  const istekler: Istek[] = [];
  const silinen = new Set<string>();
  // `kendiOnayi`: sunucu gönderilen onayı değil bunu yazar. `gec`: yazma listeye ancak çakışma cevabından sonra düşer. `yasak`: okuma 403.
  const durum = { kayip: 0, istekler, yazilan, silinen, kendiOnayi: null as string | null, gec: false, yasak: false };
  const asil = globalThis.fetch;
  const json = (g: unknown, kod = 200) => new Response(JSON.stringify(g), { status: kod });
  const satir = (kimlik: string) => ({ ...veri.kayitlar[0]!, tur: 'att' as const, kimlik, ...yazilan.get(kimlik)! });
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = new URL(adres, 'http://yerel').pathname.replace(/^\/api/, '');
    if (yol === '/ik/veri' && durum.yasak) return json({ kod: 'YETKI_YOK', mesaj: 'Yetkiniz yok.' }, 403);
    if (yol === '/ik/veri') return json({ ...veri, kayitlar: [...veri.kayitlar, ...[...yazilan.keys()].filter((k) => !durum.gec && !silinen.has(k)).map(satir)] });
    if (yol === '/ik/puantaj' && puantaj) return json(puantaj);
    if (istek?.method !== 'POST' || !yol.startsWith('/ik/devam/')) return asil(adres, istek);
    const g = JSON.parse(String(istek.body)) as { govde: Govde; surum: number | null; kayitlar?: { kimlik: string; govde: Govde; surum: number | null }[] };
    const gelen = g.kayitlar ?? [{ kimlik: String(g.govde['id']), govde: g.govde, surum: g.surum }];
    istekler.push({ yol, kimlikler: gelen.map((k) => k.kimlik) });
    if (gelen.some((k) => (yazilan.get(k.kimlik)?.surum ?? null) !== k.surum)) {
      durum.gec = false;
      return json({ kod: 'CAKISMA', mesaj: 'Bu kayıt siz açtıktan sonra değiştirildi.', ayrinti: { neden: 'eski-surum' } }, 409);
    }
    for (const k of gelen) yazilan.set(k.kimlik, { govde: { ...k.govde, ...(durum.kendiOnayi ? { onay: durum.kendiOnayi } : {}) }, surum: (k.surum ?? 0) + 1 });
    if (durum.kayip > 0) { durum.kayip -= 1; throw new TypeError('Failed to fetch'); }
    const kayitlar = gelen.map((k) => satir(k.kimlik));
    return json(g.kayitlar ? { kayitlar, gecmis: [] } : { kayit: kayitlar[0], gecmis: [] });
  }));
  return durum;
}

// Bağlantı kopukken liste de yenilenemez.
function listeyiKopar(): () => void {
  const f = globalThis.fetch;
  let kopuk = true;
  vi.stubGlobal('fetch', (a: string, i?: RequestInit) => (kopuk && a.endsWith('/ik/veri') ? Promise.reject(new TypeError('Failed to fetch')) : f(a, i)));
  return () => { kopuk = false; };
}

describe('cevabı gelmeyen mesai kaydı ikinci kez yazılmaz', () => {
  const formAc = async (kisi = 'emp_b') => {
    fireEvent.click(await screen.findByRole('button', { name: 'Kayıt ekle' }));
    const p = await screen.findByRole('dialog');
    const yaz = (ad: RegExp, value: string) => { fireEvent.change(within(p).getByLabelText(ad), { target: { value } }); };
    yaz(/^Çalışan/, kisi); yaz(/^Süre/, '4');
    return { p, yaz, kaydet: () => { fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' })); } };
  };

  it('form: aynı değerlerle yeniden basınca tek kayıt kalır, form kaydedildi diye kapanır', async () => {
    ikAc('/ik/devam');
    const s = sunucu(); s.kayip = 1;
    const f = await formAc();
    const baglan = listeyiKopar();
    f.kaydet();
    expect(await within(f.p).findByText(/Cevap gelmedi; kayıt yazılmış olabilir/)).toBeTruthy();
    baglan();
    f.kaydet();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(s.yazilan.size).toBe(1);
    expect(s.istekler).toHaveLength(2);
    expect(new Set(s.istekler.flatMap((i) => i.kimlikler)).size).toBe(1);
  });

  // 'yenilendi': cevapsız denemeden sonra liste kendiliğinden okunmuş, kayıt ekranda.
  for (const liste of ['yenilenemedi', 'yenilendi'] as const) {
    const kaybet = async () => {
      ikAc('/ik/devam');
      const s = sunucu(); s.kayip = 1;
      const f = await formAc();
      const baglan = listeyiKopar();
      if (liste === 'yenilendi') baglan();
      f.kaydet();
      await within(f.p).findByText(/Cevap gelmedi/);
      if (liste === 'yenilendi') await waitFor(() => { expect(screen.getByRole('table', { name: 'Devam ve mesai kayıtları' }).textContent).toContain('20.10.2026'); });
      baglan();
      const [kimlik, k] = [...s.yazilan.entries()][0]!;
      return { s, f, kimlik, k };
    };

    it(`form: arada değer değiştiyse söylenir, sonraki basış son yazılanı geçirir (liste ${liste})`, async () => {
      const { s, f } = await kaybet();
      f.yaz(/^Süre/, '5');
      f.kaydet();
      expect(await within(f.p).findByText(/önceki basışta yazılmış, ama yazdıklarınız ondan farklı/)).toBeTruthy();
      expect([...s.yazilan.values()].map((x) => x.govde['saat'])).toEqual([4]);
      f.kaydet();
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      expect([...s.yazilan.values()].map((x) => [x.govde['saat'], x.surum])).toEqual([[5, 2]]);
    });

    it(`form: arada başkası düzeltip onayladıysa onun yazdığı kalır (liste ${liste})`, async () => {
      const { s, f, kimlik, k } = await kaybet();
      const baskasinin = { govde: { ...k.govde, saat: 3, onay: 'Onaylandı' }, surum: 3 };
      s.yazilan.set(kimlik, baskasinin);
      for (const basis of [2, 3]) {
        f.kaydet();
        await waitFor(() => { expect(s.istekler).toHaveLength(basis); });
        expect(await within(f.p).findByText(/sonra değiştirilmiş; bu basışta bir şey yazılmadı/)).toBeTruthy();
      }
      expect([...s.yazilan.values()]).toEqual([baskasinin]);
    });
  }

  it('form: farklı olduğu söylendikten sonra başkası değiştirdiyse yine ezilmez', async () => {
    ikAc('/ik/devam');
    const s = sunucu(); s.kayip = 1;
    const f = await formAc();
    f.kaydet();
    await within(f.p).findByText(/Cevap gelmedi/);
    f.yaz(/^Süre/, '5');
    f.kaydet();
    await within(f.p).findByText(/yazdıklarınız ondan farklı/);
    const [kimlik, k] = [...s.yazilan.entries()][0]!;
    s.yazilan.set(kimlik, { govde: { ...k.govde, saat: 3 }, surum: 2 });
    f.kaydet();
    expect(await within(f.p).findByText(/sonra değiştirilmiş/)).toBeTruthy();
    expect([...s.yazilan.values()].map((x) => x.govde['saat'])).toEqual([3]);
  });

  it('form: arada silindiyse geri gelmez', async () => {
    ikAc('/ik/devam');
    const s = sunucu(); s.kayip = 1;
    const f = await formAc();
    f.kaydet();
    await within(f.p).findByText(/Cevap gelmedi/);
    const [kimlik, k] = [...s.yazilan.entries()][0]!;
    s.yazilan.set(kimlik, { ...k, surum: 2 }); s.silinen.add(kimlik);
    f.kaydet();
    expect(await within(f.p).findByText(/sonra silinmiş/)).toBeTruthy();
    expect(s.yazilan.get(kimlik)!.surum).toBe(2);
  });

  it('form: arada yalnız onay değiştiyse o da söylenir', async () => {
    ikAc('/ik/devam');
    const s = sunucu(); s.kayip = 1;
    const f = await formAc();
    const baglan = listeyiKopar();
    f.kaydet();
    await within(f.p).findByText(/Cevap gelmedi/);
    baglan();
    f.yaz(/^Onay/, 'Beklemede');
    f.kaydet();
    expect(await within(f.p).findByText(/yazdıklarınız ondan farklı/)).toBeTruthy();
    f.kaydet();
    await waitFor(() => { expect([...s.yazilan.values()].map((k) => k.govde['onay'])).toEqual(['Beklemede']); });
  });

  const onayVeremeyen: typeof IK_YONETICI = { id: 5, ad: 'Deneme Yazan', islemler: ['ik.oku', 'ik.devam-yaz', 'sayfa.ik'] };
  for (const [ad, kullanici, kisi] of [['onay veremeyen', onayVeremeyen, 'emp_b'], ['kendi mesaisini giren onaycı', IK_YONETICI, 'emp_a']] as const) {
    it(`form: ${ad} değiştirmeden basınca sunucunun "Beklemede"si fark sayılmaz`, async () => {
      ikAc('/ik/devam', { kullanici });
      const s = sunucu(); s.kayip = 1; s.kendiOnayi = 'Beklemede';
      const f = await formAc(kisi);
      f.kaydet();
      await within(f.p).findByText(/Cevap gelmedi/);
      f.kaydet();
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      expect(s.yazilan.size).toBe(1);
    });
  }

  it('form: çakışmadan sonra liste okunamazsa silinmiş denmez, form durur', async () => {
    ikAc('/ik/devam');
    const s = sunucu(); s.kayip = 1;
    const f = await formAc();
    listeyiKopar();
    f.kaydet();
    await within(f.p).findByText(/Cevap gelmedi/);
    f.kaydet();
    await waitFor(() => { expect(s.istekler).toHaveLength(2); });
    await waitFor(() => { expect((within(f.p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false); });
    expect(within(f.p).getByText(/Cevap gelmedi/)).toBeTruthy();
    expect(within(f.p).queryByText(/silinmiş/)).toBeNull();
  });

  it('liste yenilenemezse ekran durur ve bunu söyler; yetki kalktıysa kayıtlar gösterilmez', async () => {
    const { istemci } = ikAc('/ik/devam');
    const s = sunucu();
    await screen.findByRole('table', { name: 'Devam ve mesai kayıtları' });
    const baglan = listeyiKopar();
    await istemci.refetchQueries({ queryKey: ['ik', 'yeni', 'veri'] });
    expect(await screen.findByText(/Liste yenilenemedi/)).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Devam ve mesai kayıtları' })).toBeTruthy();
    baglan();
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    await waitFor(() => { expect(screen.queryByText(/Liste yenilenemedi/)).toBeNull(); });
    s.yasak = true;
    await istemci.refetchQueries({ queryKey: ['ik', 'yeni', 'veri'] });
    expect(await screen.findByText('Yetkiniz yok.')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Devam ve mesai kayıtları' })).toBeNull();
  });

  it('yeni açılan form yeni kayıt yazar', async () => {
    ikAc('/ik/devam');
    const s = sunucu();
    (await formAc()).kaydet();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    (await formAc()).kaydet();
    await waitFor(() => { expect(s.yazilan.size).toBe(2); });
  });

  const fazla = (personel: string, tarih: string) => ({
    personel, kilitli: false, plan: null,
    kayitlar: [{ tarih, durum: 'calisti' as const, giris: '08:00', cikis: '18:00', aciklama: null, surum: 1, yazan: 'x', yazildi: `${tarih}T18:00:00Z`, calismaDakika: 540, fazlaDakika: 60, fazlaTuru: 'Fazla mesai' as const }],
  });
  const ekim: IkPuantajCevabi = {
    ay: '2026-10', gunler: Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`),
    kisiler: [fazla('emp_b', '2026-10-01'), fazla('emp_a', '2026-10-02')],
  };

  for (const [ad, dugme, adet] of [['tek', 'Devam kaydına aktar', 1], ['toplu', 'Hepsini aktar (2)', 2]] as const) {
    it(`puantaj önerisi (${ad}): aktarım cevapsız kalınca yeniden aktarmak ikinci kaydı açmaz`, async () => {
      ikAc('/ik/devam');
      const s = sunucu(ekim);
      fireEvent.click(await screen.findByRole('tab', { name: 'Puantaj' }));
      const bas = async () => { fireEvent.click((await screen.findAllByRole('button', { name: dugme }))[0]!); };
      await screen.findByText('Fazla mesai önerileri');
      const baglan = listeyiKopar();
      s.kayip = 1;
      await bas();
      expect(await screen.findByText(/Cevap gelmedi; kayıt yazılmış olabilir/)).toBeTruthy();
      baglan();
      await bas();
      await waitFor(() => { expect(screen.queryAllByRole('button', { name: 'Devam kaydına aktar' })).toHaveLength(2 - adet); });
      expect(s.istekler).toHaveLength(1);
      expect(s.yazilan.size).toBe(adet);
    });
  }

  it('puantaj önerisi: aktarılan kayıt arada silindiyse öneri yeni kimlikle yeniden aktarılır', async () => {
    ikAc('/ik/devam');
    const s = sunucu(ekim);
    fireEvent.click(await screen.findByRole('tab', { name: 'Puantaj' }));
    await screen.findByText('Fazla mesai önerileri');
    const bas = async () => { fireEvent.click((await screen.findAllByRole('button', { name: 'Devam kaydına aktar' }))[0]!); };
    const baglan = listeyiKopar();
    s.kayip = 1;
    await bas();
    await screen.findByText(/Cevap gelmedi/);
    baglan();
    const [kimlik, k] = [...s.yazilan.entries()][0]!;
    s.yazilan.set(kimlik, { ...k, surum: 2 }); s.silinen.add(kimlik);
    await bas();
    expect(await screen.findByText(/Aktarım arada değişmiş/)).toBeTruthy();
    await bas();
    await waitFor(() => { expect(screen.queryAllByRole('button', { name: 'Devam kaydına aktar' })).toHaveLength(1); });
    expect(s.yazilan.size - s.silinen.size).toBe(1);
  });

  const oneriyeGit = async () => { fireEvent.click(await screen.findByRole('tab', { name: 'Puantaj' })); await screen.findByText('Fazla mesai önerileri'); };
  const aktarBas = async () => { fireEvent.click((await screen.findAllByRole('button', { name: 'Devam kaydına aktar' }))[0]!); };
  const ayrilipDon = {
    'sekme değişince': async () => { fireEvent.click(screen.getByRole('tab', { name: 'Kayıtlar' })); await screen.findByRole('table', { name: 'Devam ve mesai kayıtları' }); await oneriyeGit(); },
    'ay değişince': async () => { fireEvent.click(screen.getByRole('button', { name: 'Önceki ay' })); fireEvent.click(await screen.findByRole('button', { name: 'Sonraki ay' })); await screen.findByText('Fazla mesai önerileri'); },
  };
  for (const [ad, git] of Object.entries(ayrilipDon)) {
    it(`puantaj önerisi: cevapsız aktarımdan sonra ${ad} de yazılmış mesai yeniden gitmez`, async () => {
      ikAc('/ik/devam');
      const s = sunucu(ekim);
      await oneriyeGit();
      const baglan = listeyiKopar();
      s.kayip = 1;
      await aktarBas();
      await screen.findByText(/Cevap gelmedi/);
      await git();
      // Liste okunamıyorken yeni aktarım gitmez.
      await aktarBas();
      expect(await screen.findByText(/Liste okunamadı; önceki kayıt yazılmış olabilir/)).toBeTruthy();
      expect(s.istekler).toHaveLength(1);
      baglan();
      await aktarBas();
      await waitFor(() => { expect(screen.queryAllByRole('button', { name: 'Devam kaydına aktar' })).toHaveLength(1); });
      expect(s.yazilan.size).toBe(1);
    });
  }

  it('puantaj önerisi: bağlantı kopukken basılan ikinci aktarım gitmez, bağlantı gelince de kendiliğinden yazılmaz', async () => {
    ikAc('/ik/devam');
    const s = sunucu(ekim);
    await oneriyeGit();
    const baglan = listeyiKopar();
    s.kayip = 1;
    await aktarBas();
    await screen.findByText(/Cevap gelmedi/);
    act(() => { onlineManager.setOnline(false); });
    await ayrilipDon['sekme değişince']();
    await aktarBas();
    expect(await screen.findByText(/Liste okunamadı/)).toBeTruthy();
    baglan();
    act(() => { onlineManager.setOnline(true); });
    await waitFor(() => { expect(screen.queryAllByRole('button', { name: 'Devam kaydına aktar' })).toHaveLength(1); });
    expect(s.istekler).toHaveLength(1);
    expect(s.yazilan.size).toBe(1);
  });

  it('puantaj önerisi: yarıda kesilen okuma sonradan bitse de liste okunmuş sayılmaz', async () => {
    ikAc('/ik/devam');
    const s = sunucu(ekim);
    await oneriyeGit();
    // Cevapsız yazmanın ardından başlayan okuma asılı kalır; ikinci basış onu kesip yenisini başlatır, o da hata alır.
    const f = globalThis.fetch;
    const okumalar: (() => void)[] = [];
    let kopuk = true;
    vi.stubGlobal('fetch', (a: string, i?: RequestInit) => {
      if (!kopuk || !a.endsWith('/ik/veri')) return f(a, i);
      if (okumalar.length > 0) return Promise.reject(new TypeError('Failed to fetch'));
      const cevap = f(a, i);
      return new Promise<Response>((coz) => { okumalar.push(() => { coz(cevap); }); });
    });
    s.kayip = 1;
    await aktarBas();
    await screen.findByText(/Cevap gelmedi/);
    await waitFor(() => { expect(okumalar).toHaveLength(1); });
    await ayrilipDon['sekme değişince']();
    await aktarBas();
    await screen.findByText(/Liste okunamadı/);
    await act(async () => { okumalar[0]!(); await new Promise((coz) => { setTimeout(coz, 20); }); });
    await aktarBas();
    await waitFor(() => { expect(screen.getAllByText(/Liste okunamadı/).length).toBeGreaterThan(0); });
    expect(s.istekler).toHaveLength(1);
    kopuk = false;
    await aktarBas();
    await waitFor(() => { expect(screen.queryAllByRole('button', { name: 'Devam kaydına aktar' })).toHaveLength(1); });
    expect(s.istekler).toHaveLength(1);
    expect(s.yazilan.size).toBe(1);
  });

  it('form: çakışmadan sonra bağlantı kopuksa silinmiş denmez', async () => {
    ikAc('/ik/devam');
    const s = sunucu(); s.kayip = 1;
    const f = await formAc();
    const baglan = listeyiKopar();
    f.kaydet();
    await within(f.p).findByText(/Cevap gelmedi/);
    baglan();
    // Çakışma cevabı gelirken bağlantı kopar: okuma bekletilir, hata vermeden döner.
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (a: string, i?: RequestInit) => {
      const c = await asil(a, i);
      if (c.status === 409) onlineManager.setOnline(false);
      return c;
    });
    f.kaydet();
    await waitFor(() => { expect(s.istekler).toHaveLength(2); });
    await waitFor(() => { expect((within(f.p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false); });
    expect(within(f.p).getByText(/Cevap gelmedi/)).toBeTruthy();
    expect(within(f.p).queryByText(/silinmiş/)).toBeNull();
  });

  it('puantaj önerisi: toplu aktarımın biri önceden yazılmışsa aktarıldı denmez, kalan yeniden aktarılır', async () => {
    ikAc('/ik/devam');
    const s = sunucu(ekim);
    await oneriyeGit();
    const baglan = listeyiKopar();
    s.kayip = 1; s.gec = true;
    await aktarBas();
    await screen.findByText(/Cevap gelmedi/);
    baglan();
    fireEvent.click(screen.getByRole('button', { name: 'Hepsini aktar (2)' }));
    expect(await screen.findByText(/Aktarım arada değişmiş/)).toBeTruthy();
    expect(screen.queryByText('2 kayıt devam kaydına aktarıldı.')).toBeNull();
    expect(s.yazilan.size).toBe(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Hepsini aktar (1)' }));
    await waitFor(() => { expect(s.yazilan.size).toBe(2); });
  });
});
