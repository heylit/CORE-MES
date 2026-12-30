import { useQuery } from '@tanstack/react-query';
import type { GidisatOlcusu, IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import type { SatinAlmaOzetiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { YatayCubukKarti, sayi as grafikSayi, type KategoriSatiri } from '../../ortak/arayuz/grafik/grafikler.tsx';
import { useKaynakBildir } from '../../ortak/arayuz/pano-baglami.ts';
import type { AnaSayfaKaynagi } from '../../ortak/rota/ana-sayfa.ts';
import { SURE, anahtarlar, cagri } from './talep/ortak.ts';

// Rol panosu kaynakları (kart 1585, 4594 D3). Pano kartlarıyla aynı özet ucu ve sorgu anahtarı; yetkisiz sayı uçta null gelir,
// null sayı kalem ya da sıfır yazmaz.
const useOzet = () => useQuery({ queryKey: anahtarlar.ozet, queryFn: () => cagri.get('/satin-alma/ozet', SURE) });
const sayi = (n: number): string => n.toLocaleString('tr-TR');
const dolu = (n: number | null): n is number => n !== null && n > 0;
const gunMetni = (g: number | null): string | null => (g === null ? null : `En eskisi ${sayi(g)} gündür bekliyor`);

// Satın almacının günü: geciken teslim ve ihtiyacı geçen talep önce, sonra onay, karar ve sipariş, en son bu hafta gelecekler.
export function satinAlmaKalemleri(o: SatinAlmaOzetiCevabi): IsKalemi[] {
  const k: IsKalemi[] = [];
  if (dolu(o.gecikenTeslim)) {
    k.push({ anahtar: 'geciken-teslim', baslik: `${sayi(o.gecikenTeslim)} siparişin teslimi gecikti`, ayrinti: gunMetni(o.gecikenEnEskiGun), aciliyet: 'gecikmis',
      sonTarih: null, yol: '/satin-alma/siparisler', eylem: 'Tedarikçiyi ara', neden: 'Gecikme üretim planını kaydırır.', adet: o.gecikenTeslim });
  }
  if (dolu(o.ihtiyaciGecen)) {
    k.push({ anahtar: 'ihtiyaci-gecen', baslik: `${sayi(o.ihtiyaciGecen)} talebin ihtiyaç tarihi geçti`, ayrinti: gunMetni(o.ihtiyaciGecenEnEskiGun), aciliyet: 'gecikmis',
      sonTarih: null, yol: '/satin-alma/talepler', eylem: 'Talepleri aç', neden: 'Malzeme bekleyen iş başlayamaz.', adet: o.ihtiyaciGecen });
  }
  if (dolu(o.kararVerilecek)) {
    k.push({ anahtar: 'karar', baslik: `${sayi(o.kararVerilecek)} talepte teklif kararı bekleniyor`, ayrinti: 'Teklifler geldi, tedarikçi seçilmedi', aciliyet: 'bugun',
      sonTarih: null, yol: '/satin-alma/talepler', eylem: 'Karar ver', neden: null, adet: o.kararVerilecek });
  }
  if (dolu(o.siparisVerilecek)) {
    k.push({ anahtar: 'siparis', baslik: `${sayi(o.siparisVerilecek)} onaylı talebe sipariş verilecek`, ayrinti: 'Onaylandı, sipariş açılmadı', aciliyet: 'bugun',
      sonTarih: null, yol: '/satin-alma/talepler', eylem: 'Sipariş ver', neden: null, adet: o.siparisVerilecek });
  }
  if (dolu(o.buHaftaGelecekTeslim)) {
    k.push({ anahtar: 'bu-hafta', baslik: `${sayi(o.buHaftaGelecekTeslim)} siparişin teslimi bu hafta`, ayrinti: 'Mal kabule hazırlık', aciliyet: 'hafta',
      sonTarih: null, yol: '/satin-alma/siparisler', eylem: 'Listele', neden: null, adet: o.buHaftaGelecekTeslim });
  }
  return k;
}

// Onaylayanın işi: kararı verilmiş talep onayını bekler, başkasının işini durdurur.
export function onayKalemi(o: SatinAlmaOzetiCevabi): IsKalemi[] {
  if (!dolu(o.onayBekleyen)) return [];
  return [{ anahtar: 'onay', baslik: `${sayi(o.onayBekleyen)} satın alma talebi onayınızı bekliyor`, ayrinti: 'Kararı verilmiş', aciliyet: 'bekliyor',
    sonTarih: null, yol: '/satin-alma/onaylar', eylem: 'Onayla', neden: 'Onaysız talebe sipariş verilemez.', adet: o.onayBekleyen }];
}

// Planlama Müdürü'nün işi: 1. onayı verilmeyen talep 2. onaya gitmez.
export function planlamaOnayiKalemi(o: SatinAlmaOzetiCevabi): IsKalemi[] {
  const n = o.planlamaBekleyen ?? null;
  if (!dolu(n)) return [];
  return [{ anahtar: 'planlama-onayi', baslik: `${sayi(n)} satın alma talebi 1. onayınızı bekliyor`, ayrinti: 'Planlama onayı', aciliyet: 'bekliyor',
    sonTarih: null, yol: '/satin-alma/talepler?durum=talep-onayi', eylem: 'Onayla', neden: '1. onay gelmeden talep satın almaya düşmez.', adet: n }];
}

// Depo için aynı sayı mal kabule götürür; depo satın alma sayfasını görmez.
export function malKabulKalemi(o: SatinAlmaOzetiCevabi): IsKalemi[] {
  if (!dolu(o.teslimBekleyenSatir)) return [];
  return [{ anahtar: 'mal-kabul', baslik: `${sayi(o.teslimBekleyenSatir)} sipariş satırı mal kabul bekliyor`, ayrinti: 'Satın alma siparişi, tamamı gelmemiş', aciliyet: 'hafta',
    sonTarih: null, yol: '/stok/mal-kabul', eylem: 'Mal kabul', neden: null, adet: o.teslimBekleyenSatir }];
}

// Halkalar: tedarik akışının sayıları; görülemeyen sayı null (boş halka).
export function tedarikOlculeri(o: SatinAlmaOzetiCevabi): GidisatOlcusu[] {
  const olcu = (anahtar: string, ad: string, deger: number | null, birim: string): GidisatOlcusu =>
    ({ anahtar, ad, deger, birim, kiyas: null, plan: null, seri: [], dagilim: [] });
  return [
    olcu('acik-talep', 'Açık talep', o.acikTalep, 'talep'),
    olcu('acik-siparis', 'Açık sipariş', o.acikSiparis, 'sipariş'),
    olcu('teslim-bekleyen', 'Teslim bekleyen satır', o.teslimBekleyenSatir, 'satır'),
  ];
}

// Depo için aynı sayı: mal kabul bekleyen satır.
export const malKabulOlcusu = (o: SatinAlmaOzetiCevabi): GidisatOlcusu[] =>
  [{ anahtar: 'mal-kabul', ad: 'Mal kabul bekleyen satır', deger: o.teslimBekleyenSatir, birim: 'satır', kiyas: null, plan: null, seri: [], dagilim: [] }];

export function akisSatirlari(o: SatinAlmaOzetiCevabi): KategoriSatiri[] {
  const satirlar: (Omit<KategoriSatiri, 'deger'> & { deger: number | null })[] = [
    { etiket: 'Açık talep', kisa: 'Talep', deger: o.acikTalep, yol: '/satin-alma/talepler' },
    { etiket: 'Onay bekleyen', kisa: 'Onay', deger: o.onayBekleyen, yol: '/satin-alma/onaylar', dikkat: true },
    { etiket: 'Açık sipariş', kisa: 'Sipariş', deger: o.acikSiparis, yol: '/satin-alma/siparisler' },
    { etiket: 'Teslim bekleyen satır', kisa: 'Teslim', deger: o.teslimBekleyenSatir, yol: '/satin-alma/siparisler' },
  ];
  return satirlar.flatMap(({ deger, ...s }) => (deger === null ? [] : [{ ...s, deger }]));
}

function bildirici(uret: (o: SatinAlmaOzetiCevabi) => IsKalemi[] | GidisatOlcusu[]) {
  return function Kaynak() {
    const o = useOzet();
    useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : uret(o.data));
    return null;
  };
}
const Isler = bildirici(satinAlmaKalemleri);
const Onay = bildirici(onayKalemi);
const PlanlamaOnayi = bildirici(planlamaOnayiKalemi);
const MalKabul = bildirici(malKabulKalemi);
const Olcu = bildirici(tedarikOlculeri);
const MalKabulOlcu = bildirici(malKabulOlcusu);

function AkisGrafigi() {
  const o = useOzet();
  return (
    <YatayCubukKarti baslik="Tedarik akışı" alt="Talepten teslime, bugün açık olan" simge="truck" siralama={false}
      hata={o.isError} yuklendi={o.data !== undefined} satirlar={o.data === undefined ? [] : akisSatirlari(o.data)} bicim={(n) => grafikSayi(n, 0)} />
  );
}

export const anaSayfaKaynaklari: AnaSayfaKaynagi[] = [
  { anahtar: 'satin-alma-is', tur: 'is', baslik: 'Satın alma', simge: 'tag', sira: 310, islem: 'satin-alma.yaz', yolunda: 'Bekleyen satın alma işi yok', masaustu: 'evet', kaynak: Isler },
  { anahtar: 'satin-alma-onay-is', tur: 'is', baslik: 'Satın alma onayı', simge: 'check', sira: 300, islem: 'satin-alma.onayla', yolunda: 'Onay bekleyen talep yok', masaustu: 'evet', kaynak: Onay },
  { anahtar: 'satin-alma-planlama-onayi-is', tur: 'is', baslik: 'Talebin 1. onayı', simge: 'check', sira: 305, islem: 'satin-alma.planlama-onayi', yolunda: '1. onay bekleyen talep yok', masaustu: 'evet', kaynak: PlanlamaOnayi },
  { anahtar: 'satin-alma-mal-kabul-is', tur: 'is', baslik: 'Mal kabul', simge: 'truck', sira: 330, islem: 'stok.giris', yolunda: 'Mal kabul bekleyen satır yok', masaustu: 'evet', kaynak: MalKabul },
  { anahtar: 'satin-alma-olcu', tur: 'gidisat', baslik: 'Tedarik', simge: 'truck', sira: 300, islem: 'satin-alma.oku', veya: ['satin-alma.yaz'], kaynak: Olcu },
  { anahtar: 'satin-alma-mal-kabul-olcu', tur: 'gidisat', baslik: 'Mal kabul', simge: 'truck', sira: 310, islem: 'stok.giris', widget: { yol: '/satin-alma' }, masaustu: 'evet', kaynak: MalKabulOlcu },
  { anahtar: 'satin-alma-akis-grafik', tur: 'grafik', baslik: 'Tedarik akışı', simge: 'truck', sira: 300, bolum: 'teslim', anaSayfada: true, islem: 'satin-alma.oku', veya: ['satin-alma.yaz'], widget: { yol: '/satin-alma', genis: true }, masaustu: 'evet', kaynak: AkisGrafigi },
];
