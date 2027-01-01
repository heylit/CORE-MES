import { useQuery } from '@tanstack/react-query';
import type { SiparisAkisEmri, SiparisAkisKalemi, SiparisAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import { planBitisiNedeni } from '../../ortak/veri/plan-bitisi.ts';
import { fazlaMetni } from '#paylasilan/fazla-miktari.ts';
import type { FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { ustKayitAdetMetni } from '#paylasilan/sozlesme/ust-kayit-listesi.ts';
import { FazlaRozeti, Rozet, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KARSILAMA_YOLU_ADLARI, SIPARIS_ASAMASI, terminMetni, zamanMetni } from './gorunum.ts';
import { hedefMetni, iadeSayisi, sevkiTamam } from './iade.tsx';

// 3429-1 a (A): onaydan kapanışa siparişin akışı. Akış modülü emir, plan, sevk ve faturadan okur; ekran yalnız gösterir.
// Taslakta akış yoktur; okuma siparişi okuyan işlemle açıktır (sunucu denetler).
export function useSiparisAkisi(siparis: Pick<SiparisAyrintisi, 'id' | 'durum'>) {
  return useQuery({
    queryKey: anahtarlar.siparisAkisi(siparis.id),
    queryFn: () => api.get<SiparisAkisiCevabi>(`/akis/siparisler/${siparis.id}`),
    enabled: siparis.durum !== 'taslak',
  });
}

const sayi = (n: number | null): string => (n === null ? '—' : n.toLocaleString('tr-TR', { maximumFractionDigits: 3 }));
export const EMIR_DURUMU: Record<SiparisAkisEmri['durum'], { etiket: string; ton: RozetTonu }> = {
  taslak: { etiket: 'Taslak', ton: 'uyari' },
  planli: { etiket: 'Planlı', ton: 'bilgi' },
  basladi: { etiket: 'Üretimde', ton: 'bilgi' },
  bitti: { etiket: 'Bitti', ton: 'tamam' },
  iptal: { etiket: 'İptal', ton: 'pasif' },
};
const FATURA: Record<SiparisAkisiCevabi['fatura'], string> = { yok: 'Kesilmedi', kismi: 'Kısmi', tam: 'Tamam', karsilastirilamaz: 'Kontrol edin' };

// 4391 madde 8: partilere dağıtılmış ana emir (üst kayıt) iş değildir; durumu yerine partileri yazan başlıktır, partileri hemen ardından gelir.
function ustKayitSirasi(emirler: readonly SiparisAkisEmri[]): SiparisAkisEmri[] {
  const ustler = new Set(emirler.filter((e) => e.ustKayit === true).map((e) => e.id));
  const altta = (e: SiparisAkisEmri) => e.ustEmirId != null && ustler.has(e.ustEmirId);
  return emirler.filter((e) => !altta(e)).flatMap((e) => [e, ...(ustler.has(e.id) ? emirler.filter((a) => a.ustEmirId === e.id) : [])]);
}

// Sevki izlenen kalem (kapanış eksikleriyle aynı kural): üretilen ya da stoktan / satın alınarak karşılanan. Ötekinde sayı bilinmez, sıfır yazılmaz.
export const sevkiIzlenir = (k: Pick<SiparisAkisKalemi, 'uretilir' | 'karsilama'>): boolean => k.uretilir || k.karsilama !== 'uret';

function Emirler({ k }: { k: SiparisAkisKalemi }) {
  if (k.emirler.length === 0) {
    return <span className="tc-sp-soluk">{k.karsilama !== 'uret' ? KARSILAMA_YOLU_ADLARI[k.karsilama] : k.uretilir ? 'Emir yok' : 'Üretilmez'}</span>;
  }
  const ustler = new Set(k.emirler.filter((e) => e.ustKayit === true).map((e) => e.id));
  // Emirler yan yana akan yazı gibi kırılmasın: her emir kendi satırında, partiler üst kaydın altında içeride.
  return (
    <span className="tc-sp-akis-emirler">
      {ustKayitSirasi(k.emirler).map((e) => (
        <span key={e.id} className={e.ustEmirId != null && ustler.has(e.ustEmirId) ? 'tc-sp-akis-emir tc-sp-akis-parti' : 'tc-sp-akis-emir'}>
          <span className="tc-sp-akis-no">{e.no}</span>
          {e.ustKayit === true && e.partiOzeti != null
            ? <span className="tc-sp-soluk">{ustKayitAdetMetni(e)}</span>
            : <Rozet ton={EMIR_DURUMU[e.durum].ton} gorunum="cizgi">{EMIR_DURUMU[e.durum].etiket}</Rozet>}
        </span>
      ))}
    </span>
  );
}

// 4827: siparişten fazla sevke alınan kalemler tek rozette. Tek kalemde fazlanın kendisi yazar ve penceresi açılır; birden çoksa sayısı.
export interface FazlaKalem { satirId: number; ad: string; ozet: FazlaOzeti }
export const KalemFazlasi = ({ f }: { f: FazlaKalem }) => <FazlaRozeti ozet={f.ozet} hedef={{ satisSatirId: f.satirId }} ad={f.ad} />;
export const fazlaKalemMetni = (l: readonly FazlaKalem[]): string => (l.length === 1 ? fazlaMetni(l[0]!.ozet) : `Fazla: ${String(l.length)} kalem${l.some((f) => f.ozet.durum === 'acik') ? '' : ', kabul edildi'}`);
export function SiparisFazlasi({ fazlalar }: { fazlalar: readonly FazlaKalem[] }) {
  const [tek] = fazlalar;
  if (tek === undefined) return null;
  return fazlalar.length === 1 ? <KalemFazlasi f={tek} /> : <Rozet ton={fazlalar.some((f) => f.ozet.durum === 'acik') ? 'uyari' : 'pasif'}>{fazlaKalemMetni(fazlalar)}</Rozet>;
}

// Neden cümlesi dar kartta alt satıra iner; tarih bölünmez.
const planBitisi = (k: SiparisAkisKalemi): string => (k.planBitis === null ? planBitisiNedeni(k) ?? '—' : zamanMetni(k.planBitis).replaceAll(' ', '\u00a0'));

const SUTUNLAR: Sutun<SiparisAkisKalemi>[] = [
  { anahtar: 'sira', baslik: 'No', mono: true, kirilmaz: true, hucre: (k) => k.sira },
  { anahtar: 'kalem', baslik: 'Kalem', hucre: (k) => k.malzemeAdi ?? k.malzemeKodu ?? '—' },
  { anahtar: 'emir', baslik: 'Emir', kartTamSatir: true, hucre: (k) => <Emirler k={k} />, csv: (k) => k.emirler.map((e) => e.no).join(' ') },
  {
    anahtar: 'plan', baslik: 'Plan bitişi',
    hucre: (k) => (k.terminRiski === null ? planBitisi(k)
      : <span className="tc-sp-akis-plan"><span>{planBitisi(k)}</span><span className="tc-sp-akis-risk">{`${k.planBitis === null ? 'en az ' : ''}${String(k.terminRiski)} gün geç`}</span></span>),
    csv: (k) => k.planBitis ?? '',
  },
  { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, hucre: (k) => terminMetni(k.termin) },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (k) => `${sayi(k.miktar)}${k.birim ? ` ${k.birim}` : ''}` },
  { anahtar: 'uretilen', baslik: 'Üretilen', hizala: 'sag', kirilmaz: true, hucre: (k) => sayi(k.uretilen) },
  {
    anahtar: 'sevk', baslik: 'Teslim edilen', hizala: 'sag', kirilmaz: true,
    hucre: (k) => (sevkiIzlenir(k) ? <span className="tc-sp-akis-teslim"><span>{`${sayi(k.sevkEdilen)} / ${(k.iade?.ek ?? 0) > 0 ? hedefMetni(k.miktar, k.iade) : sayi(k.miktar)}`}</span>{k.yolda > 0 && <span className="tc-sp-soluk">{`${sayi(k.yolda)} yolda`}</span>}{iadeSayisi(k.iade) !== null && <span className="tc-sp-soluk">{iadeSayisi(k.iade)}</span>}</span> : '—'),
    csv: (k) => (sevkiIzlenir(k) ? k.sevkEdilen : ''),
  },
];

export interface Adim { ad: string; deger: string; hal: 'tam' | 'kismi' | 'bos' }
export function adimlar(a: SiparisAkisiCevabi): Adim[] {
  const uretilen = a.kalemler.filter((k) => k.uretilir);
  const emirli = uretilen.filter((k) => k.emirler.some((e) => e.durum !== 'iptal')).length;
  const planli = uretilen.filter((k) => k.planBitis !== null || k.emirler.some((e) => e.durum !== 'taslak' && e.durum !== 'iptal')).length;
  const bitmis = uretilen.filter((k) => k.uretilen !== null && k.uretilen >= k.miktar).length;
  const izlenen = a.kalemler.filter(sevkiIzlenir);
  const teslim = izlenen.filter((k) => sevkiTamam(k.miktar, k.sevkEdilen, k.iade)).length;
  // Sayı tamamlanan kalemdir; başlamış ama bitmemiş kalem de adımı "kısmi" gösterir (aşama rozetiyle çelişmesin).
  const hal = (n: number, toplam: number, kismi = false): Adim['hal'] => (toplam === 0 || (n === 0 && !kismi) ? 'bos' : n >= toplam ? 'tam' : 'kismi');
  const t = uretilen.length;
  return [
    { ad: 'Onay', deger: 'Onaylı', hal: 'tam' },
    { ad: 'Emir', deger: `${emirli} / ${t}`, hal: hal(emirli, t) },
    { ad: 'Plan', deger: `${planli} / ${t}`, hal: hal(planli, t) },
    { ad: 'Üretim', deger: `${bitmis} / ${t}`, hal: hal(bitmis, t, uretilen.some((k) => (k.uretilen ?? 0) > 0)) },
    { ad: 'Sevk', deger: izlenen.length === 0 ? '—' : `${teslim} / ${izlenen.length}`, hal: hal(teslim, izlenen.length, izlenen.some((k) => k.sevkEdilen > 0 || k.yolda > 0)) },
    { ad: 'Fatura', deger: FATURA[a.fatura], hal: a.fatura === 'tam' ? 'tam' : a.fatura === 'yok' ? 'bos' : 'kismi' },
  ];
}

// Kapanış eksikleri sevki yalnız ölçülen kalemde arar; ölçülmeyen kalem varken "teslimat tamam" denmez.
export const teslimatBiliniyor = (a: Pick<SiparisAkisiCevabi, 'kalemler'>): boolean => a.kalemler.every(sevkiIzlenir);
export const SEVKI_BILINMEYEN = 'Sevki izlenmeyen kalem var; teslim edildiğini siz denetleyin.';

export function AsamaRozeti({ asama, terminRiski = null }: { asama: SiparisAkisiCevabi['asama'] | undefined; terminRiski?: number | null }) {
  const a = asama === undefined ? undefined : SIPARIS_ASAMASI[asama];
  return (
    <>
      {a !== undefined && <Rozet ton={a.ton} gorunum="cizgi">{a.etiket}</Rozet>}
      {/* 3429-2 D: Kokpit'teki planlanan bitiş kalem termininden sonra. */}
      {terminRiski !== null && <Rozet ton="hata" gorunum="cizgi">{`Termin riski · ${String(terminRiski)} gün`}</Rozet>}
    </>
  );
}

// Sipariş içindeki Üretim sekmesi: adımlar sayfanın üstündeki aşama şeridindedir, burada yalnız kalemlerin akışı.
export function AkisTablosu({ akis }: { akis: SiparisAkisiCevabi }) {
  return (
    <div className="tc-sp-yigin">
      <Tablo etiket="Kalemlerin akışı" sutunlar={SUTUNLAR} satirlar={akis.kalemler} satirAnahtari={(k) => k.id} bosMesaj="Kalem yok." />
      {akis.kalemler.some((k) => !sevkiIzlenir(k)) && (
        <p className="tc-sp-ipucu">Üretilmeyen ve karşılama yolu seçilmemiş kalemin sevki izlenmez; teslim edilen sütunu boş kalır.</p>
      )}
    </div>
  );
}
