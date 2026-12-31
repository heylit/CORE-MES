import type { KalemSatiri, KalemSutunu, Kutu, KutuOgesi, ToplamSatiri } from '#paylasilan/satin-alma-form-pdf.ts';
import type { KurumLogosuCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { SiparisFormuMetniCevabi, TeklifFormuCevabi, TeklifFormuMetni } from '#paylasilan/sozlesme/siparisler.ts';
import type { BelgeLogosu, FormKagidi } from '../../ortak/pdf/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { belirsizSayi, fiyatMetni, miktarMetni, paraMetni, sayiGirdisi, tarihMetni } from './gorunum.ts';
import { kalemTutari, type SiparisOzeti } from './siparis-ozeti.ts';
import { hitap } from './teklif-formu.ts';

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
  // Siparişi onaylayan kişi; onaysız siparişte ve kaydedilmemiş formda boştur, kâğıtta "—" basılır.
  onaylayan?: string | null;
  // 4763: Logo'dan eksik gelen belge ya da siparişte neyin eksik olduğu ("2 malzeme, firma"). Doluysa kâğıt "EKSİK BELGE" basılır.
  eksik?: string | null;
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
// Firma bilgisi teklif formu ayarındandır; boşsa "Siparişi alan" kutusu basılmaz. Doküman kutusu şablondadır; boşsa bant hücreleri boş kalır.
// 4516 a (M2): metin (başlık, giriş, şartlar, imza adları, alt bilgi, doküman kutusu) sipariş formu şablonundan ya da siparişe özel
// kayıttan gelir; metinsiz çağrı bugünkü sabit düzeni basar. Giriş ve alt bilgide {SIPARIS_NO}, {MUSTERI}, {YETKILI} dolar. Etiketler Türkçedir.
export const EKSIK_BELGE_UYARISI = 'EKSİK BELGE: Logo\'dan eksik geldi, müşteriye gönderilmez.';
const ONAY_ADLARI = new Set(['müşteri onayı', 'firma onayı', 'onay', 'hazırlayan', 'customer confirmation', 'company confirmation', 'customer approval', 'prepared by']);
const imzaAdi = (ad: string): string => (ONAY_ADLARI.has(ad.trim().toLocaleLowerCase('tr')) ? '' : ad.trim());

export function siparisKagidi(
  veri: KagitVerisi, kurum: SiparisKurumu = BOS_KURUM, logo: BelgeLogosu | null = null, metin: TeklifFormuMetni | null = null, ilgili = '',
): FormKagidi {
  const pb = bosIse(veri.paraBirimi.toUpperCase());
  const eksik = veri.eksik ?? null;
  const no = veri.no ?? 'Taslak';
  const icerik = metin?.icerik ?? null;
  const doldur = (m: string): string => m
    .replaceAll('{SIPARIS_NO}', no).replaceAll('{MUSTERI}', veri.firma ?? '').replaceAll('{YETKILI}', hitap(ilgili, veri.firma, 'tr')).trim();
  const giris = icerik === null ? '' : doldur(icerik.giris);
  const altMetni = icerik === null ? '' : doldur(icerik.alt);
  const sartlar = icerik?.sartlar ?? [];
  const belge = icerik?.belge;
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
  const aciklama = [veri.aciklama.trim(), altMetni].filter((x) => x !== '');
  return {
    belgeAdi: `${eksik === null ? '' : 'Eksik belge: '}Sipariş onayı ${no}`,
    baslik: `${eksik === null ? '' : 'EKSİK BELGE · '}${icerik === null ? 'SİPARİŞ ONAYI' : icerik.baslik.toLocaleUpperCase('tr')}`,
    bant: {
      dokNo: belge?.no ?? '', revTarihi: belge?.revTarihi ?? '', revNo: belge?.revNo ?? '', gizlilik: icerik?.gizlilik?.trim() || 'TASNİF DIŞI',
      uyari: `${kurum.unvan.trim() === '' ? '' : `Bu doküman ${kurum.unvan.trim()} tarafından oluşturulmuştur. `}${no} · ${icerik?.uyari?.trim() || 'KONTROLSÜZ KOPYA'}`,
    },
    logo,
    kunye: [
      ['Sipariş no', no], ['Sipariş tarihi', tarihMetni(veri.siparisTarihi || null)],
      ...(veri.musteriSiparisNo.trim() === '' ? [] : [['Müşteri sipariş no', veri.musteriSiparisNo.trim()] as const]),
    ],
    giris: [
      ...(eksik === null ? [] : [{ tur: 'paragraf' as const, parcalar: [{ metin: `${EKSIK_BELGE_UYARISI} Eksik: ${eksik}.`, kalin: true }] }]),
      { tur: 'kutular', kutular: [
        { baslik: 'Müşteri', ogeler: [{ tur: 'ad', metin: firma || 'Müşteri seçilmedi' }] },
        ...(kurumVar ? [{ baslik: 'Siparişi alan', ogeler: [{ tur: 'ad' as const, metin: kurum.unvan || ' ' }, ...kurumSatirlari.map(satir)] }] : []),
      ] },
      ...(odeme.length + teslimat.length === 0 ? [] : [{ tur: 'kutular' as const, kutular: [
        ...(odeme.length > 0 ? [{ baslik: 'Ödeme ve fiyat', ogeler: odeme }] : []),
        ...(teslimat.length > 0 ? [{ baslik: 'Teslimat ve referans', ogeler: teslimat }] : []),
      ] }]),
      ...(giris === '' ? [] : [{ tur: 'paragraf' as const, parcalar: [{ metin: giris }] }]),
    ],
    sutunlar,
    satirlar,
    toplamEtiketSutunu: fiyat ? adlar.indexOf('tutar') : 0,
    toplamlar,
    // Formdaki özetle aynı uyarı: fiyatsız kalem toplama girmez.
    ...(fiyat && veri.ozet.fiyatsiz > 0 ? { tabloAlti: `${String(veri.ozet.fiyatsiz)} kalem fiyatsız; toplama girmedi.` } : {}),
    alt: [
      ...(aciklama.length + sartlar.length === 0 ? [] : [{ tur: 'kutular' as const, kutular: [
        ...(aciklama.length > 0 ? [{ baslik: 'Açıklama', ogeler: aciklama.map(satir) }] : []),
        ...(sartlar.length > 0 ? [{ baslik: 'Sipariş şartları', ogeler: [{ tur: 'liste', maddeler: sartlar, numarali: false } as KutuOgesi] }] : []),
      ] }]),
      { tur: 'kutular', kutular: [
        imza('Hazırlayan', imzaAdi(icerik?.imza1 ?? '') || kurum.unvan, [], 'İmza'), imza('Onaylayan', veri.onaylayan?.trim() || '—', [], 'İmza'),
        imza('Müşteri onayı', imzaAdi(icerik?.imza2 ?? '') || firma, [{ tur: 'satir', metin: 'Ad Soyad / Tarih', soluk: true }], 'Kaşe / İmza'),
      ] },
    ],
    devamAlt: 'Açıklama ve onay sonraki sayfada',
  };
}

export const siparisDosyaAdi = (veri: KagitVerisi): string => `${veri.eksik == null ? '' : 'EKSİK '}Satış siparişi ${veri.no ?? 'taslak'}`;

// PDF parçası (pdf-lib, yazı tipleri) yalnız PDF istenince yüklenir; formun ilk açılışını ağırlaştırmaz.
// Firma bilgisi ve logo okunamazsa (ör. ayarı göremeyen kişi) PDF onlarsız basılır.
// 4516 a (M2): metin kayıtlı siparişte siparişe özel metin, yoksa sipariş formunun varsayılan şablonu basılır (kayıtsız taslakta id yok).
// Şablon ya da kayıt okunamazsa bugünkü sabit düzen basılır.
export function varsayilanSiparisMetni(ayar: TeklifFormuCevabi | null): TeklifFormuMetni | null {
  const s = ayar?.sablonlar.find((x) => x.varsayilan) ?? ayar?.sablonlar[0];
  return s === undefined ? null : { dil: s.dil, icerik: s.icerik };
}

export async function siparisPdf(veri: KagitVerisi, siparisId: number | null = null): Promise<Uint8Array> {
  const [{ formPdf }, { logoVerisi }, ayar, logo, kayit] = await Promise.all([
    import('../../ortak/pdf/index.ts'), import('./teklif-pdf.ts'),
    api.get<TeklifFormuCevabi>('/siparisler/siparis-formu').catch(() => null), api.get<KurumLogosuCevabi>('/kurum-logosu').catch(() => null),
    siparisId === null ? null : api.get<SiparisFormuMetniCevabi>(`/siparisler/${String(siparisId)}/form-metni`).catch(() => null),
  ]);
  return formPdf(siparisKagidi(veri, ayar?.kurum ?? BOS_KURUM, logoVerisi(logo?.logo ?? null), kayit?.metin ?? varsayilanSiparisMetni(ayar)));
}

export async function siparisPdfIndir(veri: KagitVerisi, siparisId: number | null = null): Promise<void> {
  const { pdfDosyaAdi, pdfIndir } = await import('../../ortak/pdf/index.ts');
  pdfIndir(await siparisPdf(veri, siparisId), pdfDosyaAdi(siparisDosyaAdi(veri)));
}
