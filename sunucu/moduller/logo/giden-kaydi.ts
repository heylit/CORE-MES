import type { Db } from '#cekirdek/db.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import type { GidenBelgeKaydi } from '#paylasilan/sozlesme/giden-belge-kaydi.ts';
import { koddanKartKimlikleri, malzemeOzetleri } from '../malzemeler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { projeKodFirmalari } from '../projeler/disari.ts';
import { logoBelgeBasliklari, type LogoBelgeBasligiTuru } from '../satin-alma/disari.ts';
import { logoSiraBasliklari } from '../siparisler/disari.ts';
import { malzemeFisiBasliklari } from '../stok/disari.ts';
import { belgeTuruMu, type BelgeTuru } from './sorgular.ts';

// 4947: Logo'ya gitmeyen belgenin numarası, firması ve ekrandaki yeri. Giden kutusundaki "belge no" türe göre başka kaydın kimliğidir; kimliğin neye ait
// olduğu yalnız bu dosyada yazar. Tutar ve fiyat okunmaz.
interface Baslik { no: string; tarih: string | null; firmaId: number | null; yol: string | null }
interface Kaynak {
  // Firma bu işlemlerden biri olana; yer ayrıca sayfayı açabilene görünür (açamayacağı sayfaya bağlantı verilmez).
  oku: readonly Islem[];
  sayfa: Islem;
  // Belgeyi düzeltebilen işlemler: gitmeyen belgesini görür (4947 madde 23 a). Boşsa belge yalnız yöneticinin izlemesindedir.
  duzelt: readonly Islem[];
  bul: (db: Db, kimlikler: readonly number[]) => Promise<Map<number, Baslik>>;
}

const MALZEME_YOLU = (kimlik: string): string => `/malzemeler?kart=${encodeURIComponent(kimlik)}`;
const donustur = <X>(m: ReadonlyMap<number, X>, f: (x: X, id: number) => Baslik): Map<number, Baslik> => new Map([...m].map(([id, x]) => [id, f(x, id)]));
const satinAlma = (tur: LogoBelgeBasligiTuru): Kaynak => ({
  oku: ['satin-alma.oku', 'satin-alma.yaz'], sayfa: 'sayfa.satin-alma', duzelt: ['satin-alma.yaz', 'satin-alma.fatura-bagla'], bul: (db, k) => logoBelgeBasliklari(db, tur, k),
});
const satis = (tur: 'teklif' | 'siparis'): Kaynak => ({
  oku: ['siparisler.oku'], sayfa: 'sayfa.siparisler', duzelt: ['siparisler.yaz'],
  bul: async (db, k) => donustur(await logoSiraBasliklari(db, tur, k), (s) => ({
    no: s.no, tarih: s.tarih, firmaId: s.firmaId, yol: `/siparisler/${tur === 'teklif' ? 'teklifler/' : ''}${String(s.belgeId)}`,
  })),
});

const KAYNAKLAR = {
  'malzeme-karti': {
    oku: ['sayfa.malzemeler'], sayfa: 'sayfa.malzemeler', duzelt: ['malzemeler.yaz'],
    bul: async (db, k) => donustur(await malzemeOzetleri(db, [...k]), (m) => ({ no: m.kod, tarih: null, firmaId: null, yol: MALZEME_YOLU(m.kimlik) })),
  },
  'satin-alma-siparisi': satinAlma('siparis'),
  'satin-alma-siparis-satiri': satinAlma('siparis-satiri'),
  'satin-alma-siparis-grubu': satinAlma('siparis-grubu'),
  'satin-alma-talebi': satinAlma('talep'),
  'satis-teklifi-sirasi': satis('teklif'),
  'satis-siparisi-sirasi': satis('siparis'),
  proje: {
    oku: ['sayfa.projeler', 'projeler.oku'], sayfa: 'sayfa.projeler', duzelt: ['projeler.yaz'],
    bul: async (db, k) => donustur(await projeKodFirmalari(db, k), (p, id) => ({ no: p.kod, tarih: null, firmaId: p.firmaId, yol: `/projeler/${String(id)}` })),
  },
  'stok-fisi': {
    oku: ['sayfa.stok', ...STOK_ISLEMLERI], sayfa: 'sayfa.stok', duzelt: [],
    bul: async (db, k) => donustur(await malzemeFisiBasliklari(db, k), (f, id) => ({ no: f.no, tarih: f.tarih, firmaId: null, yol: `/stok/malzeme-fisleri/${String(id)}` })),
  },
  // Devreye alma fişinin kendi sayfası yoktur; emrin Fişler sekmesinden düzeltilir ve gönderilir.
  'devreye-fisi': {
    oku: ['sayfa.uretim-emirleri'], sayfa: 'sayfa.uretim-emirleri', duzelt: [],
    bul: async (db, k) => donustur(await malzemeFisiBasliklari(db, k), (f) => ({
      no: f.no, tarih: f.tarih, firmaId: null, yol: f.uretimEmriId === null ? null : `/uretim-emirleri/${String(f.uretimEmriId)}?sekme=fisler`,
    })),
  },
} as const satisfies Readonly<Record<string, Kaynak>>;
type KaynakAdi = keyof typeof KAYNAKLAR;

// Yeni belge türü burada karşılığı yazılmadan derlenmez. null: satır yalnız CORE no ile görünür.
export const GIDEN_KAYNAGI: Readonly<Record<BelgeTuru, KaynakAdi | null>> = {
  malzeme: 'malzeme-karti', hizmet: 'malzeme-karti', 'malzeme-guncelleme': 'malzeme-karti',
  siparis: 'satin-alma-siparisi', 'siparis-guncelleme': 'satin-alma-siparisi', 'siparis-kapatma': 'satin-alma-siparisi',
  'siparis-bekletme': 'satin-alma-siparisi', 'siparis-iptal': 'satin-alma-siparisi',
  karsilama: 'satin-alma-siparis-satiri',
  'siparis-grubu': 'satin-alma-siparis-grubu', 'siparis-grubu-iptal': 'satin-alma-siparis-grubu',
  talep: 'satin-alma-talebi',
  'siparisler-teklifi': 'satis-teklifi-sirasi', 'siparisler-siparisi': 'satis-siparisi-sirasi',
  // Eski satış kuyruğunun kaydı kaldırıldı; kimliği bugünkü siparişin kimliği değildir.
  'satis-teklifi': null, 'satis-siparisi': null,
  proje: 'proje',
  'sarf-fisi': 'stok-fisi', 'uretim-girisi': 'stok-fisi', 'fire-fisi': 'stok-fisi', 'ambar-fisi': 'stok-fisi', 'sayim-fazlasi': 'stok-fisi', 'sayim-eksigi': 'stok-fisi',
  'devreye-sarf': 'devreye-fisi', 'devreye-giris': 'devreye-fisi',
  // İrsaliye gönderiminin kaynağı bağlı değil (irsaliye-gonderim.ts): kimliğin hangi kayda ait olacağı orada belli olur.
  'satin-alma-irsaliyesi': null, 'satis-irsaliyesi': null, 'konsinye-irsaliyesi': null,
};

// Kaynağı tanımsız tür kimsenin sayılmaz.
export function duzeltilebilenTurler(islemler: readonly Islem[]): BelgeTuru[] {
  return (Object.keys(GIDEN_KAYNAGI) as BelgeTuru[]).filter((tur) => {
    const ad = GIDEN_KAYNAGI[tur];
    return ad !== null && (KAYNAKLAR[ad].duzelt as readonly Islem[]).some((i) => islemler.includes(i));
  });
}

export async function gidenKayitlari(
  db: Db, belgeler: readonly { belge: string; no: number }[], islemler: readonly Islem[],
): Promise<(b: { belge: string; no: number }) => GidenBelgeKaydi | null> {
  const kaynagi = (belge: string): KaynakAdi | null => (belgeTuruMu(belge) ? GIDEN_KAYNAGI[belge] : null);
  const kimlikler = new Map<KaynakAdi, Set<number>>();
  for (const b of belgeler) {
    const k = kaynagi(b.belge);
    if (k !== null) kimlikler.set(k, (kimlikler.get(k) ?? new Set()).add(b.no));
  }
  const okur = (k: Kaynak): boolean => k.oku.some((i) => islemler.includes(i));
  const basliklar = new Map<KaynakAdi, Map<number, Baslik>>();
  for (const [ad, k] of kimlikler) basliklar.set(ad, await KAYNAKLAR[ad].bul(db, [...k]));
  const firmaIdleri = new Set([...basliklar.values()].flatMap((m) => [...m.values()].flatMap((b) => (b.firmaId === null ? [] : [b.firmaId]))));
  const firmalar = firmaIdleri.size === 0 ? new Map<number, string>() : await firmaAdlari(db, [...firmaIdleri]);
  return ({ belge, no }) => {
    const ad = kaynagi(belge);
    const b = ad === null ? undefined : basliklar.get(ad)?.get(no);
    if (ad === null || b === undefined) return null;
    const gorur = okur(KAYNAKLAR[ad]);
    return {
      no: b.no, tarih: b.tarih, firma: gorur && b.firmaId !== null ? firmalar.get(b.firmaId) ?? null : null,
      yol: gorur && islemler.includes(KAYNAKLAR[ad].sayfa) ? b.yol : null,
    };
  };
}

export async function eksikKartYollari(db: Db, kodlar: readonly string[], islemler: readonly Islem[]): Promise<Map<string, string>> {
  if (!islemler.includes('sayfa.malzemeler')) return new Map();
  return new Map([...await koddanKartKimlikleri(db, kodlar)].map(([kod, kimlik]) => [kod, MALZEME_YOLU(kimlik)]));
}
