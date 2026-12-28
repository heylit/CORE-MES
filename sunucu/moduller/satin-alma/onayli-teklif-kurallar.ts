// 5270: kararı onaylanmış, siparişi verilmiş ya da iptal edilmiş talepte kalemler ve kararın teklifleri talep kaydında salt okunurdur.
// Değişikliğin yolu onaylıda "Düzenle", siparişte "Siparişi düzenle" ya da "Düzenlemeye aç", iptalde önce "İptali geri al"dır.
import type { TalepDurumu, TalepYazimi } from '#paylasilan/sozlesme/satin-alma.ts';
import { kalemVadesi } from '#paylasilan/teklif-kosulu.ts';
import { ILETILER, kararDegistiMi, kararGecerliOnayliMi, kararTeklifIdleri, kilitliDurum, ondalikKiyas, ondalikTopla, teklifKuru } from './kurallar.ts';

export const ONAYLI_TEKLIF_ILETILERI = {
  onayli: 'Onaylanmış kararın kalemi, tedarikçisi, fiyatı, miktarı ve ödeme koşulu değişmez; değiştirmek için Düzenle ile değerlendirmeye alın, sonra yeniden onaya gönderin.',
  sipariste: 'Siparişi verilmiş talebin kalemi, tedarikçisi, fiyatı, miktarı ve ödeme koşulu talep kaydıyla değişmez; "Siparişi düzenle" ya da "Düzenlemeye aç" ile değiştirin.',
  siparisKararin: 'Sipariş kararın tedarikçisine verilir; başka tedarikçiye vermek için sipariş penceresini kullanın.',
  iptal: 'İptal edilmiş talebin kalemi, teklifi ve kararı değişmez; önce iptali geri alın.',
} as const;

// Kaydın değiştirebildiği alanlar adıyla yazılır; burada yazmayan alan (sözleşmeye sonradan eklenen de) kilitlidir.
const TEKLIFTE_ACIK = ['terminGun', 'teslimSekli', 'odemeYontemi', 'notlar'] as const;
const FIYATTA_ACIK = ['terminGun', 'teslimSekli'] as const;
// Sunucunun alanları: gövdede gelen değer yazılmaz (ilk toplam ve revizyon SAT-13), bu yüzden kıyaslanmaz.
const TEKLIFTE_SUNUCUNUN = ['kaynak', 'ilkToplam', 'revizyon'] as const;
const FIYATTA_SUNUCUNUN = ['alternatifSonucu', 'talepDegisimi'] as const;
const TEKLIFTE_KIYASSIZ: ReadonlySet<string> = new Set([...TEKLIFTE_ACIK, ...TEKLIFTE_SUNUCUNUN]);
const FIYATTA_KIYASSIZ: ReadonlySet<string> = new Set([...FIYATTA_ACIK, ...FIYATTA_SUNUCUNUN]);
// "10" ile "10.0000" aynıdır. Listede olmayan alan metin olarak kıyaslanır: yeni ondalık alan unutulursa kayıt reddedilir, kilit açılmaz.
const ONDALIK: ReadonlySet<string> = new Set(['kur', 'iskontoYuzdesi', 'nakliye', 'digerMasraf', 'baskaMasraf', 'avansYuzdesi', 'birimFiyat', 'enAzMiktar', 'esik', 'miktar']);

type Teklif = TalepYazimi['teklifler'][number];
type Fiyat = Teklif['fiyatlar'][number];
type Kalem = TalepYazimi['kalemler'][number];

const HICBIRI: ReadonlySet<string> = new Set();
function ayniMi(a: unknown, b: unknown, alan = '', kiyassiz = HICBIRI): boolean {
  const [x, y] = [a ?? null, b ?? null];
  if (typeof x === 'string' && typeof y === 'string') return x === y || (ONDALIK.has(alan) && ondalikKiyas(x, y) === 0);
  if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((d, i) => ayniMi(d, y[i], alan));
  if (x === null || y === null || typeof x !== 'object' || typeof y !== 'object') return x === y;
  const [p, q] = [x as Record<string, unknown>, y as Record<string, unknown>];
  return [...new Set([...Object.keys(p), ...Object.keys(q)])].every((k) => kiyassiz.has(k) || ayniMi(p[k], q[k], k));
}

const basamaklari = (f: Fiyat) => [...(f.basamaklar ?? [])].sort((a, b) => ondalikKiyas(a.esik, b.esik));
// Kalemin vadesi geçerli değeriyle kıyaslanır: boş ile genelin aynısı farklı sayılmaz.
function fiyatlarAyniMi(eski: Teklif, yeni: Teklif): boolean {
  const yeniler = new Map(yeni.fiyatlar.map((f) => [f.kalemId, f]));
  const ozu = (q: Teklif, f: Fiyat) => ({ ...f, basamaklar: basamaklari(f), vadeGun: kalemVadesi(q, f) });
  return eski.fiyatlar.length === yeni.fiyatlar.length && eski.fiyatlar.every((e) => {
    const y = yeniler.get(e.kalemId);
    return y !== undefined && ayniMi(ozu(eski, e), ozu(yeni, y), '', FIYATTA_KIYASSIZ);
  });
}
// Gönderilmeyen kur saklanan kurdur (teklifKuru); TL teklifte kurun anlamı yoktur.
const kuru = (q: Teklif, eski: Teklif): string | null => {
  const k = teklifKuru(q, eski);
  return q.paraBirimi === 'TRY' || k.tur === 'finans' ? null : k.kur;
};
// Onaylı kararda masrafın kime ödendiği düzeltilir, toplamı değişmez. Verilmiş siparişte bu da kilitlidir: masraf belgenin satırıdır.
const masraflari = (q: Teklif, tasinir: boolean) =>
  (tasinir ? { digerMasraf: ondalikTopla([q.digerMasraf, q.baskaMasraf ?? '0']), baskaMasraf: null } : {});
const teklifAyniMi = (eski: Teklif, yeni: readonly Teklif[], masrafTasinir: boolean): boolean => {
  const [y, ...fazla] = yeni.filter((q) => q.id === eski.id);
  return y !== undefined && fazla.length === 0 && fiyatlarAyniMi(eski, y)
    && ayniMi({ ...eski, ...masraflari(eski, masrafTasinir), kur: kuru(eski, eski), fiyatlar: null },
      { ...y, ...masraflari(y, masrafTasinir), kur: kuru(y, eski), fiyatlar: null }, '', TEKLIFTE_KIYASSIZ);
};
// Kartı olmayan kalem sonradan karta bağlanır (sipariş kart ister); bağlı kart değişmez.
function kalemlerAyniMi(eski: readonly Kalem[], yeni: readonly Kalem[], kartBaglanir: boolean): boolean {
  const yeniler = new Map(yeni.map((k) => [k.id, k]));
  const ozu = (k: Kalem) => ({ ad: k.ad.trim(), ozellik: k.ozellik, miktar: k.miktar, birim: k.birim.trim() });
  return eski.length === yeni.length && eski.every((e) => {
    const y = yeniler.get(e.id);
    return y !== undefined && ayniMi(ozu(e), ozu(y)) && (e.katalogId === y.katalogId || (kartBaglanir && e.katalogId === null));
  });
}

type Kayit = Pick<TalepYazimi, 'kalemler' | 'teklifler' | 'karar'> & { durum: TalepDurumu };
export function onayliTeklifReddi(eski: Kayit & Parameters<typeof kararGecerliOnayliMi>[0], yeni: Kayit): string | null {
  const iptal = eski.durum === 'iptal', onayda = eski.durum === 'onayda';
  if (!iptal && !kilitliDurum(eski.durum)) return null;
  // Değerlendirmeye dönen karar (Düzenle, "Yalnız böl") yeniden onay ister; o kayıtta teklif ve kalem de değişir.
  if (onayda && (!kararGecerliOnayliMi(eski) || (!kilitliDurum(yeni.durum) && yeni.durum !== 'iptal'))) return null;
  const kararin = new Set([...kararTeklifIdleri(eski.karar), ...(eski.karar?.siparisler ?? []).map((x) => x.teklifId)]);
  const kilitliler = iptal ? eski.teklifler : eski.teklifler.filter((q) => kararin.has(q.id));
  if (!kararDegistiMi(eski.karar, yeni.karar) && kalemlerAyniMi(eski.kalemler, yeni.kalemler, !iptal)
    && kilitliler.every((q) => teklifAyniMi(q, yeni.teklifler, onayda)) && (!iptal || eski.teklifler.length === yeni.teklifler.length)) return null;
  return iptal ? ONAYLI_TEKLIF_ILETILERI.iptal : onayda ? ONAYLI_TEKLIF_ILETILERI.onayli : ONAYLI_TEKLIF_ILETILERI.sipariste;
}

const verilmisMi = (d: TalepDurumu): boolean => d === 'siparis_verildi' || d === 'teslim_alindi';

// Talep kaydı siparişi yalnız siparişe geçerken ve kararın teklifine açar; verilmiş sipariş yerinde kalır. Siparişe geçişte karar değişmeden önceki listeden kalan teklif sayılmaz.
type Siparisli = { durum: TalepDurumu; karar: Parameters<typeof kararTeklifIdleri>[0] };
export function siparisListesiReddi(eski: Siparisli, yeni: Siparisli): string | null {
  const teklifleri = (t: Siparisli) => (t.karar?.siparisler ?? []).map((x) => x.teklifId);
  const iptal = eski.durum === 'iptal', veriliyor = verilmisMi(yeni.durum);
  const izinli = new Set([...(iptal || verilmisMi(eski.durum) || !veriliyor ? teklifleri(eski) : []), ...(iptal || !veriliyor ? [] : kararTeklifIdleri(yeni.karar))]);
  if (teklifleri(yeni).every((id) => izinli.has(id))) return null;
  return iptal ? ONAYLI_TEKLIF_ILETILERI.iptal : veriliyor ? ONAYLI_TEKLIF_ILETILERI.siparisKararin : ILETILER.onaysizSiparis;
}

// Sipariş Emri verilmiş siparişin belgesidir; iptal edilen talepte sipariş iptalden önce verildiyse basılır. Eski iptalde önceki durum yazmaz, belge açık kalır.
export const siparisBelgesiVarMi = (durum: TalepDurumu, iptalOncesi: TalepDurumu | null): boolean =>
  verilmisMi(durum) || (durum === 'iptal' && (iptalOncesi === null || verilmisMi(iptalOncesi)));

// Onaylı kararın teklifinde masraf bir kutudan ötekine geçti (ya da eski kaydın masrafı ilk kez ayrıldı); talep geçmişine tutarsız yazılır.
export const MASRAF_TASINDI = 'Masrafın kime ödendiği değişti.';
export function masrafTasindiMi(eski: Kayit & Parameters<typeof kararGecerliOnayliMi>[0], yeni: Kayit): boolean {
  if (eski.durum !== 'onayda' || !kilitliDurum(yeni.durum) || !kararGecerliOnayliMi(eski)) return false;
  const kararin = new Set(kararTeklifIdleri(eski.karar));
  return eski.teklifler.some((q) => kararin.has(q.id)
    && yeni.teklifler.some((y) => y.id === q.id && !ayniMi(q.baskaMasraf, y.baskaMasraf, 'baskaMasraf')));
}
