import type { KmGirisAyrintisi, KmGirisCevabi, KmGirisKaydi } from './sozlesme/kalite-merkezi.ts';

// 5677: GKK formunun künyesi. Ekran ve PDF aynı grupları aynı sırayla buradan çizer. Bulunamayan alan null kalır (çizgi görünür).
export interface GkkKunyeAlani { ad: string; deger: string | null; genis?: boolean; ton?: 'tamam' | 'uyari' }
export interface GkkKunyeGrubu { baslik: string; alanlar: readonly GkkKunyeAlani[] }

export const gkkMiktarMetni = (m: string | null): string | null => (m === null || m.trim() === '' || Number.isNaN(Number(m.replace(',', '.')))
  ? null : Number(m.replace(',', '.')).toLocaleString('tr-TR', { maximumFractionDigits: 3 }));
export const gkkTarihMetni = (t: string | null): string | null => (t === null ? null : t.slice(0, 10).split('-').reverse().join('.'));
// Birimi adet olmayan girişte (kg, metre) başlık "miktar" der.
export const adetMi = (birim: string | null): boolean => (birim ?? 'adet').trim().toLocaleLowerCase('tr') === 'adet';
export const miktarBasliklari = (birim: string | null): { gelen: string; uygun: string; uygunsuz: string } => (adetMi(birim)
  ? { gelen: 'Gelen adet', uygun: 'Uygun adet', uygunsuz: 'Uygunsuz adet' } : { gelen: 'Gelen miktar', uygun: 'Uygun miktar', uygunsuz: 'Uygunsuz miktar' });

const birlesik = (l: readonly (string | null | undefined)[], ara = ', '): string | null => l.filter((x) => x != null && x.trim() !== '').join(ara) || null;

type KunyeKaydi = Pick<KmGirisKaydi, 'malzemeId' | 'malzemeKod' | 'malzemeAd' | 'miktar' | 'birim' | 'partiEtiketi' | 'tedarikciAdi' | 'siparisNo' | 'sertifikaVar'
  | 'iade' | 'musteriAdi' | 'projeKodu' | 'emirNo' | 'parcaNo' | 'olcu' | 'irsaliyeNo'>;
type KunyeAyrintisi = Pick<KmGirisAyrintisi, 'kunye' | 'cinsi' | 'kalite' | 'form' | 'dokumNo' | 'tedarikciPartiNo' | 'sertifikaNo' | 'istenenSertifikalar'> & { talep?: { kabulSiniri: string | null } | null | undefined };
export function gkkKunyesi({ kayit: k, ayrinti: a }: { kayit: KunyeKaydi; ayrinti: KunyeAyrintisi }): GkkKunyeGrubu[] {
  const i = a.kunye;
  const iade = k.iade === true;
  const is: GkkKunyeAlani[] = [
    { ad: 'Müşteri', deger: k.musteriAdi ?? null }, { ad: 'Müşteri sipariş no', deger: i?.musteriSiparisNo ?? null }, { ad: 'Proje', deger: k.projeKodu ?? null }, { ad: 'İş emri', deger: k.emirNo ?? null },
    { ad: 'Parça numarası', deger: k.parcaNo == null ? null : birlesik([k.parcaNo, i?.parcaRev ? `rev ${i.parcaRev}` : null], ' ') }, { ad: 'Parça adı', deger: i?.parcaAdi ?? null },
  ];
  const kritik = i?.kritik ?? null, anahtar = i?.anahtarSayisi ?? null;
  return [
    { baslik: 'Malzeme', alanlar: [
      { ad: 'Malzeme', deger: birlesik([k.malzemeKod ?? `#${String(k.malzemeId)}`, k.malzemeAd], ' · '), genis: true }, { ad: 'Cinsi', deger: a.cinsi }, { ad: 'Tipi', deger: birlesik([a.kalite, a.form]) },
      { ad: 'Stok ölçüleri', deger: k.olcu ?? null }, { ad: miktarBasliklari(k.birim).gelen, deger: birlesik([gkkMiktarMetni(k.miktar), k.birim], ' ') },
      { ad: 'Lot / seri no', deger: k.partiEtiketi }, { ad: 'Döküm no', deger: a.dokumNo },
    ] },
    { baslik: 'Teslim ve belge', alanlar: [
      ...(iade ? [] : [{ ad: 'Tedarikçi firma', deger: k.tedarikciAdi }, { ad: 'Sipariş no', deger: k.siparisNo }]),
      { ad: 'Tedarikçi parti no', deger: a.tedarikciPartiNo }, { ad: 'İrsaliye no ve tarihi', deger: birlesik([k.irsaliyeNo, gkkTarihMetni(i?.irsaliyeTarihi ?? null)], ' · ') },
      { ad: 'Sertifika durumu', deger: k.sertifikaVar ? 'Eklenmiş' : 'Eklenmemiş', ton: k.sertifikaVar ? 'tamam' : 'uyari' }, { ad: 'Sertifika no', deger: a.sertifikaNo },
      { ad: 'İstenen sertifika', deger: birlesik(a.istenenSertifikalar) }, ...(a.talep ? [{ ad: 'Kabul sınırı', deger: a.talep.kabulSiniri ?? 'Kartın sınırı' }] : []),
    ] },
    ...(is.every((x) => x.deger === null) ? [] : [{ baslik: 'Kullanılacağı iş', alanlar: [
      ...is, { ad: 'Kritik parça', deger: kritik === null ? null : kritik ? 'Evet' : 'Hayır', ...(kritik ? { ton: 'uyari' as const } : {}) },
      { ad: 'Anahtar özellik', deger: anahtar === null ? null : anahtar === 0 ? 'Yok' : `${String(anahtar)} ölçü (KK)` },
    ] }]),
  ];
}

// Kâğıtta künyenin son grubu: ekrandaki "Talep ve sipariş" ile "Malzeme kartı". Künyede zaten yazan kart alanı yinelenmez.
const UZUN_DEGER = 28;
export function gkkTalepVeKart({ kayit: k, ayrinti: a }: KmGirisCevabi): GkkKunyeGrubu {
  const t = a.talep ?? null;
  const talep: GkkKunyeAlani[] = t === null
    ? [{ ad: 'Talep', deger: k.iade === true ? 'Müşteri iadesi: talep ve satın alma siparişi yok' : k.siparisNo === null ? 'Siparişsiz giriş: talep ve sipariş bağı yok' : 'Siparişe bağlı talep bulunamadı' }]
    : [{ ad: 'Talep no', deger: t.talepNo }, { ad: 'Talep eden', deger: t.talepEden }, { ad: 'Kalem', deger: t.kalemAd }, { ad: 'Özellik', deger: t.kalemOzellik }, { ad: 'Talep açıklaması', deger: t.kalemAciklama }];
  const kunyede: Record<string, string | null | undefined> = {
    Kod: k.malzemeKod, Ad: k.malzemeAd, Cinsi: a.cinsi, Kalite: a.kalite, Form: a.form, 'Ölçü': k.olcu, 'Stok birimi': k.birim, 'İstenen sertifika': birlesik(a.istenenSertifikalar),
  };
  const kart = (a.kart ?? []).filter((x) => kunyede[x.ad]?.trim() !== x.deger);
  return { baslik: 'Talep ve malzeme kartı', alanlar: [...talep, ...kart].filter((x) => x.deger !== null && x.deger.trim() !== '').map((x) => (x.deger!.length > UZUN_DEGER ? { ...x, genis: true } : x)) };
}

// Kayıtsız boş form: dolu formdaki alan adlarının hepsi, değerleri elle yazılmak üzere boş.
export function gkkBosKunyesi(): GkkKunyeGrubu[] {
  const dolu = gkkKunyesi({
    kayit: { malzemeId: 0, malzemeKod: null, malzemeAd: null, miktar: '', birim: null, partiEtiketi: null, tedarikciAdi: null, siparisNo: null, sertifikaVar: false, emirNo: '-' },
    ayrinti: { cinsi: null, kalite: null, form: null, dokumNo: null, tedarikciPartiNo: null, sertifikaNo: null, istenenSertifikalar: [], talep: { kabulSiniri: null } },
  });
  return [...dolu, { baslik: 'Talep ve malzeme kartı', alanlar: ['Talep no', 'Talep eden', 'Standart', 'Talep açıklaması'].map((ad): GkkKunyeAlani => ({ ad, deger: null })) }]
    .map((g) => ({ baslik: g.baslik, alanlar: g.alanlar.map((x) => ({ ad: x.ad, deger: null, ...(x.genis ? { genis: true } : {}) })) }));
}
