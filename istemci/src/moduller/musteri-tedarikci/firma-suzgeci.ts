import type { FirmaKaydi, FirmaTuru } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { aramaMetni } from '#paylasilan/kayit-aramasi.ts';

// Tek firma listesinin süzgeç, arama ve ilişki kuralları; ekran ve form aynı kuralı kullanır.
export const FIRMA_SUZGECLERI = ['hepsi', 'musteri', 'tedarikci', 'fason', 'pasif'] as const;
export type FirmaSuzgeci = (typeof FIRMA_SUZGECLERI)[number];
export const SUZGEC_ADI: Record<FirmaSuzgeci, string> = { hepsi: 'Tümü', musteri: 'Müşteri', tedarikci: 'Tedarikçi', fason: 'Fason', pasif: 'Pasif' };

export interface Iliski { musteri: boolean; tedarikci: boolean; fason: boolean }
export const iliskisi = (f: { tur: FirmaTuru; fason: boolean }): Iliski => ({ musteri: f.tur !== 'tedarikci', tedarikci: f.tur !== 'musteri', fason: f.fason });
// Hiçbiri seçilmemişse tür yoktur: kayıt gitmez.
export const iliskidenTur = (i: Iliski): FirmaTuru | null => (i.musteri && i.tedarikci ? 'ikisi' : i.musteri ? 'musteri' : i.tedarikci ? 'tedarikci' : null);
// Fason yalnız tedarikçide olur (MT-20): fason işaretlenince tedarikçi de işaretlenir, tedarikçi kaldırılınca fason da kalkar.
export function iliskiDegistir(i: Iliski, ad: keyof Iliski, acik: boolean): Iliski {
  if (ad === 'fason') return acik ? { ...i, fason: true, tedarikci: true } : { ...i, fason: false };
  if (ad === 'tedarikci') return acik ? { ...i, tedarikci: true } : { ...i, tedarikci: false, fason: false };
  return { ...i, musteri: acik };
}
export const suzgecIliskisi = (s: FirmaSuzgeci): Iliski => ({ musteri: s === 'musteri', tedarikci: s === 'tedarikci' || s === 'fason', fason: s === 'fason' });
export function iliskiMetni(f: { tur: FirmaTuru; fason: boolean }): string {
  const i = iliskisi(f);
  return [i.musteri && 'Müşteri', i.tedarikci && 'Tedarikçi', i.fason && 'Fason'].filter(Boolean).join(', ');
}

// İki yönlü firma hem Müşteri'de hem Tedarikçi'dedir (MT-2). Pasif yalnız kendi süzgecinde sayılır.
export function suzgeceUyar(f: Pick<FirmaKaydi, 'tur' | 'fason' | 'aktif'>, s: FirmaSuzgeci): boolean {
  if (s === 'pasif') return !f.aktif;
  if (!f.aktif) return false;
  return s === 'hepsi' || iliskisi(f)[s];
}
export function suzgecSayilari(l: readonly FirmaKaydi[]): Record<FirmaSuzgeci, number> {
  const sayi: Record<FirmaSuzgeci, number> = { hepsi: 0, musteri: 0, tedarikci: 0, fason: 0, pasif: 0 };
  for (const f of l) for (const s of FIRMA_SUZGECLERI) if (suzgeceUyar(f, s)) sayi[s] += 1;
  return sayi;
}

const rakamlar = (m: string): string => m.replace(/\D/g, '');
// Ülke ve şehirler arası öneki atılmış numara: 0532…, +90 532…, 90532… ve 0090532… aynı numaradır.
function yalinNumara(m: string): string {
  const d = rakamlar(m).replace(/^00/, '').replace(/^90(?=\d{10,11}$)/, '');
  return /^0\d{10}$/.test(d) ? d.slice(1) : d;
}
// Yalnız numara gibi yazılan arama telefonda aranır; üç haneden kısası her numarada geçer.
const NUMARA = /^[\d\s()+./-]+$/;
function telefonEslesir(telefon: string | null, aranan: string): boolean {
  if (telefon === null || !NUMARA.test(aranan) || rakamlar(aranan).length < 3) return false;
  const n = yalinNumara(telefon);
  if (n === '') return false;
  const ham = rakamlar(aranan).replace(/^00/, '');
  return [`90${n}`, `0${n}`].some((t) => t.includes(ham));
}

// Sade metin firma başına bir kez kurulur: 5000 firmada her harfte yeniden kurmak yazmayı geciktirir.
const metinler = new WeakMap<FirmaKaydi, string>();
function aranacakMetin(f: FirmaKaydi): string {
  let m = metinler.get(f);
  if (m === undefined) {
    m = aramaMetni([f.kod, f.ad, f.vergiNo, ...f.eskiKodlar, f.ePosta, f.il, ...f.kategoriler.map((k) => k.ad ?? k.kod), ...f.sektorler.map((s) => s.ad)]
      .filter((p) => p !== null && p !== '').join(' ')) ?? '';
    metinler.set(f, m);
  }
  return m;
}
// Boşlukla yazılan numara tek değerdir: parça parça aranırsa "00" ile "12" her vergi numarasında ve kodda geçer.
function numaraEslesir(f: FirmaKaydi, ara: string): boolean {
  const ham = rakamlar(ara);
  return telefonEslesir(f.telefon, ara) || [f.vergiNo, f.kod, ...f.eskiKodlar].some((d) => d !== null && d.replace(/\s/g, '').includes(ham));
}
// Yazılan sözcüklerin hepsi geçmelidir; "kaplama izmir" gibi iki ayrı alana bakan arama da bulur.
export function firmaSuzucu(ara: string): (f: FirmaKaydi) => boolean {
  const aranan = aramaMetni(ara);
  if (aranan === null) return () => true;
  const parcalar = aranan.split(' ');
  if (parcalar.length > 1 && NUMARA.test(ara) && rakamlar(ara).length >= 3) return (f) => numaraEslesir(f, ara) || aranacakMetin(f).includes(aranan);
  return (f) => {
    const m = aranacakMetin(f);
    return telefonEslesir(f.telefon, ara) || parcalar.every((p) => m.includes(p) || telefonEslesir(f.telefon, p));
  };
}

export interface AdresSuzgeci {
  suzgec: FirmaSuzgeci;
  // Pasif süzgecinde tür de istenmişse (eski `?tur=musteri&aktif=false`) İlişki sütununun süzgeç metni.
  iliski: string | null;
  // `tür|kod`; aynı ad iki türde olabildiği için adla değil anahtarla eşlenir.
  kategori: string;
  sektor: string;
}
export function adrestenSuzgec(p: URLSearchParams): AdresSuzgeci {
  const tur = p.get('tur');
  const cip: FirmaSuzgeci = p.get('fason') === 'true' || tur === 'fason' ? 'fason' : tur === 'musteri' || tur === 'tedarikci' ? tur : 'hepsi';
  const pasif = p.get('aktif') === 'false';
  return { suzgec: pasif ? 'pasif' : cip, iliski: pasif && cip !== 'hepsi' ? SUZGEC_ADI[cip] : null, kategori: p.get('kategori') ?? '', sektor: p.get('sektor') ?? '' };
}
export function adreseSuzgec(p: URLSearchParams, s: FirmaSuzgeci): URLSearchParams {
  const y = new URLSearchParams(p);
  for (const a of ['tur', 'fason', 'aktif', 'sayfa', 'sirala', 'yon']) y.delete(a);
  if (s === 'pasif') y.set('aktif', 'false'); else if (s !== 'hepsi') y.set('tur', s);
  return y;
}
// Kategori ile sektör birlikte "ve"dir (MT-SNF-6).
export const adreseUyar = (f: FirmaKaydi, a: Pick<AdresSuzgeci, 'kategori' | 'sektor'>): boolean =>
  (a.kategori === '' || f.kategoriler.some((k) => `${k.tur}|${k.kod}` === a.kategori)) && (a.sektor === '' || f.sektorler.some((s) => s.kod === a.sektor));

export type EksikAlan = 'vergiNo' | 'telefon' | 'ePosta' | 'adres' | 'faaliyetTurleri';
const EKSIK_ADI: Record<EksikAlan, string> = { vergiNo: 'vergi no', telefon: 'telefon', ePosta: 'e-posta', adres: 'adres', faaliyetTurleri: 'faaliyet türü' };
// Yalnız uyarıdır, kaydı durdurmaz. `faaliyetSayisi` null: sınıflandırma okunmadı, eksik denmez.
export function eksikBilgi(f: { tur: FirmaTuru } & Record<'vergiNo' | 'telefon' | 'ePosta' | 'adres', string | null>, faaliyetSayisi: number | null): { alan: EksikAlan; ad: string }[] {
  const alanlar: EksikAlan[] = (['vergiNo', 'telefon', 'ePosta', 'adres'] as const).filter((a) => (f[a] ?? '').trim() === '');
  if (f.tur !== 'musteri' && faaliyetSayisi === 0) alanlar.push('faaliyetTurleri');
  return alanlar.map((alan) => ({ alan, ad: EKSIK_ADI[alan] }));
}
