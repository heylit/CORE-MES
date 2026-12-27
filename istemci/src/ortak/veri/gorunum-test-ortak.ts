import { vi } from 'vitest';
import { LISTE_DOLU_ILETISI, LISTE_GORUNUMU_LISTE_SINIRI } from '#paylasilan/liste-gorunumu.ts';

// Test: kişinin hesabındaki kayıtlı görünümleri bellekte tutan sunucu. `kapi` cevabı bekletir ya da bozar; istek işlendikten sonra
// cevap döner, böylece geç gelen cevap o anki değil işlendiği andaki listeyi taşır.
interface Kayit { ad: string; deger: unknown }
interface Istek { uc: 'oku' | 'kaydet' | 'sil' | 'tasi'; tablo: string; kisiId: number; ad?: string; gorunumler?: Kayit[] }
export const yanit = (durum: number, govde: unknown = { kod: 'SUNUCU', mesaj: `Hata ${String(durum)}` }): Response =>
  new Response(JSON.stringify(govde), { status: durum, headers: { 'Content-Type': 'application/json' } });

export function sahteHesap(baslangic: Record<string, Kayit[]> = {}) {
  const hesap = {
    listeler: new Map(Object.entries(baslangic)),
    istekler: [] as Istek[],
    // Verilirse hesap bu kişinindir: başka kişinin ekranından gelen istek reddedilir.
    kisi: null as number | null,
    // Verilirse istek işlenmeden önce çağrılır; döndürdüğü cevap hesaba dokunmadan gider.
    red: null as ((i: Istek) => Response | null) | null,
    kapi: null as ((i: Istek) => Promise<void> | undefined) | null,
    liste: (tablo: string): Kayit[] => hesap.listeler.get(tablo) ?? [],
    adlar: (tablo: string): string[] => hesap.liste(tablo).map((g) => g.ad),
    sayi: (uc: Istek['uc']): number => hesap.istekler.filter((i) => i.uc === uc).length,
    async cevapla(yol: string, govdeMetni?: string | null): Promise<Response | null> {
      const [ad, sorgu] = yol.replace(/^\/api/, '').split('?') as [string, string?];
      if (!ad.startsWith('/profil/liste-gorunum')) return null;
      const govde = JSON.parse(govdeMetni ?? '{}') as { tablo?: string; kisiId?: number; ad?: string; deger?: unknown; gorunumler?: Kayit[] };
      const uc = ad.endsWith('leri') ? 'oku' : ad.split('-').at(-1) as Istek['uc'];
      const alanlar = new URLSearchParams(sorgu);
      const tablo = govde.tablo ?? alanlar.get('tablo') ?? '';
      const kisiId = govde.kisiId ?? Number(alanlar.get('kisiId') ?? NaN);
      if (!Number.isInteger(kisiId)) return yanit(400);
      const istek: Istek = { uc, tablo, kisiId, ...(govde.ad === undefined ? {} : { ad: govde.ad }), ...(govde.gorunumler ? { gorunumler: govde.gorunumler } : {}) };
      hesap.istekler.push(istek);
      const red = hesap.red?.(istek);
      if (red) return red;
      if (hesap.kisi !== null && hesap.kisi !== kisiId) return yanit(409, { kod: 'CAKISMA', mesaj: 'Bu tarayıcıda başka biri oturum açmış. Sayfayı yenileyin.' });
      const once = hesap.liste(tablo);
      let cevap: unknown = { tamam: true };
      if (uc === 'oku') cevap = { gorunumler: once };
      else if (uc === 'kaydet' && once.length >= LISTE_GORUNUMU_LISTE_SINIRI && !once.some((k) => k.ad === govde.ad)) return yanit(422, { kod: 'GECERSIZ', mesaj: LISTE_DOLU_ILETISI });
      else if (uc === 'sil') hesap.listeler.set(tablo, once.filter((g) => g.ad !== govde.ad));
      else {
        const gelen = uc === 'kaydet' ? [{ ad: govde.ad!, deger: govde.deger }] : govde.gorunumler!;
        const tasinmayan: { sira: number; neden: string }[] = [];
        let liste = once;
        gelen.forEach((g, sira) => {
          const ayni = liste.find((k) => k.ad === g.ad);
          if (ayni && uc === 'kaydet') liste = liste.map((k) => (k === ayni ? g : k));
          else if (ayni && JSON.stringify(ayni.deger) === JSON.stringify(g.deger)) return;
          else if (liste.length >= LISTE_GORUNUMU_LISTE_SINIRI) tasinmayan.push({ sira, neden: 'liste-dolu' });
          else liste = [...liste, ayni ? { ...g, ad: `${g.ad} (2)` } : g];
        });
        hesap.listeler.set(tablo, liste);
        if (uc === 'tasi') cevap = { tasinmayan };
      }
      const giden = JSON.stringify(cevap);
      await hesap.kapi?.(istek);
      return yanit(200, JSON.parse(giden));
    },
    // `oteki`: ekranın kendi uçlarını yanıtlayan, daha önce kurulmuş sahte sunucu.
    kur(oteki?: typeof fetch): void {
      vi.stubGlobal('fetch', async (yol: string, secenek?: RequestInit) => (await hesap.cevapla(yol, secenek?.body as string | undefined)) ?? (oteki ? oteki(yol, secenek) : yanit(404)));
    },
  };
  return hesap;
}

// Elle açılan kapı: cevaplar testin istediği sırada gelir.
export function kapiKur(): { bekle: Promise<void>; ac: () => void } {
  let ac: () => void = () => undefined;
  const bekle = new Promise<void>((coz) => { ac = coz; });
  return { bekle, ac };
}
