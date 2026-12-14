import type { KalemSatiri, KalemSutunu, Kutu, KutuOgesi, ToplamSatiri } from '#paylasilan/satin-alma-form-pdf.ts';
import type { KurumLogosuCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { TeklifFormuCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import type { BelgeLogosu, FormKagidi } from '../../ortak/pdf/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { belirsizSayi, fiyatMetni, miktarMetni, paraMetni, sayiGirdisi, tarihMetni } from './gorunum.ts';
import { kalemTutari, type SiparisOzeti } from './siparis-ozeti.ts';

export interface KagitKalemi { kod: string | null; ad: string; miktar: string; birim: string | null; birimFiyat: string; termin: string | null; aciklama: string }
export interface KagitVerisi {
  no: string | null;
  firma: string | null;
  musteriSiparisNo: string;
  siparisTarihi: string;
  termin: string;
  paraBirimi: string;
  kdvOrani: string;
  odemeKosulu: string;
  odemeVadesiGun: string;
  aciklama: string;
  kalemler: readonly KagitKalemi[];
  ozet: SiparisOzeti;
  fiyatGorur: boolean;
}

const bosIse = (m: string): string => (m.trim() === '' ? '—' : m.trim());
// Miktar ve birim fiyat formdaki metindir ("1234,56" ya da "18.40"); tutarlarla aynı biçimde (binlik ayraçlı) basılır. Okunamayan metin olduğu gibi kalır.
function sayiMetni(m: string, bicim: (s: string) => string): string {
  const t = m.trim();
  if (t === '' || belirsizSayi(t)) return bosIse(t);
  const s = sayiGirdisi(t);
  return /^\d+(\.\d+)?$/.test(s) ? bicim(s) : t;
}
const birimFiyat = (m: string): string => sayiMetni(m, (s) => fiyatMetni(s, '').trim());
const miktar = (m: string): string => sayiMetni(m, miktarMetni);

export interface SiparisKurumu { unvan: string; adres: string; telefon: string; eposta: string; vergi: string }
const BOS_KURUM: SiparisKurumu = { unvan: '', adres: '', telefon: '', eposta: '', vergi: '' };

type Sutun = 'no' | 'tanim' | 'miktar' | 'birim' | 'fiyat' | 'kdv' | 'tutar' | 'termin';
// Yüzde; kalan tanım sütununa gider (teklif formuyla aynı ölçüler).
const GENISLIK: Record<Sutun, number> = { no: 4, tanim: 43, miktar: 7, birim: 6, fiyat: 11, kdv: 6, tutar: 12, termin: 11 };
const satir = (metin: string): KutuOgesi => ({ tur: 'satir', metin });

// 4457: satış siparişi PDF'i "SİPARİŞ ONAYI" olarak teklif formuyla aynı form çizicisinde (referans form düzeni) basılır; formdaki o anki
// değerlerden, kayıtsız taslakta numara yerine "Taslak". Fiyat yetkisi olmayanın PDF'inde fiyat, KDV, tutar, toplam ve vade yoktur.
// Firma bilgisi teklif formu ayarındandır; boşsa "Siparişi alan" kutusu basılmaz. Doküman no ayarı yok: bant hücreleri boş kalır (uydurulmaz).
export function siparisKagidi(veri: KagitVerisi, kurum: SiparisKurumu = BOS_KURUM, logo: BelgeLogosu | null = null): FormKagidi {
  const pb = bosIse(veri.paraBirimi.toUpperCase());
  const no = veri.no ?? 'Taslak';
  const fiyat = veri.fiyatGorur;
  const kodlu = veri.kalemler.some((k) => k.kod !== null);
  const kdv = veri.kdvOrani.trim() === '' ? '' : miktar(veri.kdvOrani);
  const acik: Record<Sutun, boolean> = { no: true, tanim: true, miktar: true, birim: true, fiyat, kdv: fiyat, tutar: fiyat, termin: true };
  const adlar = (Object.keys(GENISLIK) as Sutun[]).filter((a) => acik[a]);
  const artan = 100 - adlar.reduce((x, a) => x + GENISLIK[a], 0);
  const baslik: Record<Sutun, Omit<KalemSutunu, 'genislik'>> = {
    no: { baslik: 'No', hiza: 'orta' }, tanim: { baslik: kodlu ? 'Açıklama / Kod' : 'Açıklama' }, miktar: { baslik: 'Miktar', hiza: 'sag' },
    birim: { baslik: 'Birim', hiza: 'orta' }, fiyat: { baslik: 'Birim fiyat', hiza: 'sag' }, kdv: { baslik: 'KDV %', hiza: 'orta' },
    tutar: { baslik: 'Tutar', hiza: 'sag' }, termin: { baslik: 'Termin', hiza: 'orta' },
  };
  const sutunlar: KalemSutunu[] = adlar.map((a) => ({ ...baslik[a], genislik: GENISLIK[a] + (a === 'tanim' ? artan : 0) }));
  const satirlar: KalemSatiri[] = veri.kalemler.map((k, i) => {
    const h: Record<Sutun, KalemSatiri['hucreler'][number]> = {
      no: String(i + 1),
      tanim: { ad: k.ad, ...(k.kod === null ? {} : { kod: k.kod }), ...(k.aciklama.trim() === '' ? {} : { ek: [k.aciklama.trim()] }) },
      miktar: miktar(k.miktar), birim: (k.birim ?? '').toLocaleUpperCase('tr'), fiyat: birimFiyat(k.birimFiyat), kdv,
      tutar: paraMetni(kalemTutari(k), '').trim(), termin: tarihMetni(k.termin ?? (veri.termin || null)),
    };
    return { hucreler: adlar.map((a) => h[a]), kalin: [adlar.indexOf('tutar'), adlar.indexOf('termin')].filter((x) => x >= 0) };
  });
  const deger = (t: string | null) => [paraMetni(t, '').trim(), pb];
  const toplamlar: ToplamSatiri[] = fiyat ? [
    { etiket: 'Toplam (KDV hariç)', degerler: deger(veri.ozet.araToplam) },
    { etiket: `KDV (%${bosIse(kdv)})`, degerler: deger(veri.ozet.kdvTutari) },
    { etiket: 'Genel toplam', degerler: deger(veri.ozet.genelToplam), vurgu: true },
  ] : [];

  const kurumSatirlari = [kurum.adres, [kurum.telefon && `Tel ${kurum.telefon}`, kurum.eposta].filter(Boolean).join(' · '), kurum.vergi].filter((x) => x.trim() !== '');
  const kurumVar = kurum.unvan.trim() !== '' || kurumSatirlari.length > 0;
  const bilgi = (l: [string, string][]): KutuOgesi[] => {
    const d = l.filter(([, v]) => v.trim() !== '' && v !== '—');
    return d.length > 0 ? [{ tur: 'bilgi', satirlar: d }] : [];
  };
  const odeme = bilgi([
    ['Ödeme', veri.odemeKosulu.trim()], ['Vade', fiyat && veri.odemeVadesiGun.trim() !== '' ? `${veri.odemeVadesiGun.trim()} gün` : ''], ['Para birimi', pb],
  ]);
  const teslimat = bilgi([['Termin', veri.termin ? tarihMetni(veri.termin) : '']]);
  const imza = (b: string, ad: string, alti: KutuOgesi[], cerceve: string): Kutu =>
    ({ baslik: b, ogeler: [{ tur: 'ad', metin: ad || ' ' }, ...alti, { tur: 'bosluk', yukseklik: 3.5 }, { tur: 'cerceve', yukseklik: 9, etiket: cerceve }] });
  const firma = veri.firma ?? '';
  return {
    belgeAdi: `Sipariş onayı ${no}`,
    baslik: 'SİPARİŞ ONAYI',
    bant: {
      dokNo: '', revTarihi: '', revNo: '', gizlilik: 'TASNİF DIŞI',
      uyari: `${kurum.unvan.trim() === '' ? '' : `Bu doküman ${kurum.unvan.trim()} tarafından oluşturulmuştur. `}${no} · KONTROLSÜZ KOPYA`,
    },
    logo,
    kunye: [
      ['Sipariş no', no], ['Sipariş tarihi', tarihMetni(veri.siparisTarihi || null)],
      ...(veri.musteriSiparisNo.trim() === '' ? [] : [['Müşteri sipariş no', veri.musteriSiparisNo.trim()] as const]),
    ],
    giris: [
      { tur: 'kutular', kutular: [
        { baslik: 'Müşteri', ogeler: [{ tur: 'ad', metin: firma || 'Müşteri seçilmedi' }] },
        ...(kurumVar ? [{ baslik: 'Siparişi alan', ogeler: [{ tur: 'ad' as const, metin: kurum.unvan || ' ' }, ...kurumSatirlari.map(satir)] }] : []),
      ] },
      ...(odeme.length + teslimat.length === 0 ? [] : [{ tur: 'kutular' as const, kutular: [
        ...(odeme.length > 0 ? [{ baslik: 'Ödeme ve fiyat', ogeler: odeme }] : []),
        ...(teslimat.length > 0 ? [{ baslik: 'Teslimat ve referans', ogeler: teslimat }] : []),
      ] }]),
    ],
    sutunlar,
    satirlar,
    toplamEtiketSutunu: fiyat ? adlar.indexOf('tutar') : 0,
    toplamlar,
    // Formdaki özetle aynı uyarı: fiyatsız kalem toplama girmez.
    ...(fiyat && veri.ozet.fiyatsiz > 0 ? { tabloAlti: `${String(veri.ozet.fiyatsiz)} kalem fiyatsız; toplama girmedi.` } : {}),
    alt: [
      ...(veri.aciklama.trim() === '' ? [] : [{ tur: 'kutular' as const, kutular: [{ baslik: 'Açıklama', ogeler: [satir(veri.aciklama.trim())] }] }]),
      { tur: 'kutular', kutular: [
        imza('Hazırlayan', kurum.unvan, [], 'İmza'), imza('Onaylayan', '—', [], 'İmza'),
        imza('Müşteri onayı', firma, [{ tur: 'satir', metin: 'Ad Soyad / Tarih', soluk: true }], 'Kaşe / İmza'),
      ] },
    ],
    devamAlt: 'Açıklama ve onay sonraki sayfada',
  };
}

export const siparisDosyaAdi = (veri: KagitVerisi): string => `Satış siparişi ${veri.no ?? 'taslak'}`;

// PDF parçası (pdf-lib, yazı tipleri) yalnız PDF istenince yüklenir; formun ilk açılışını ağırlaştırmaz.
// Firma bilgisi ve logo okunamazsa (ör. ayarı göremeyen kişi) PDF onlarsız basılır.
export async function siparisPdf(veri: KagitVerisi): Promise<Uint8Array> {
  const [{ formPdf }, { logoVerisi }, ayar, logo] = await Promise.all([
    import('../../ortak/pdf/index.ts'), import('./teklif-pdf.ts'),
    api.get<TeklifFormuCevabi>('/siparisler/teklif-formu').catch(() => null), api.get<KurumLogosuCevabi>('/kurum-logosu').catch(() => null),
  ]);
  return formPdf(siparisKagidi(veri, ayar?.kurum ?? BOS_KURUM, logoVerisi(logo?.logo ?? null)));
}

export async function siparisPdfIndir(veri: KagitVerisi): Promise<void> {
  const { pdfDosyaAdi, pdfIndir } = await import('../../ortak/pdf/index.ts');
  pdfIndir(await siparisPdf(veri), pdfDosyaAdi(siparisDosyaAdi(veri)));
}
