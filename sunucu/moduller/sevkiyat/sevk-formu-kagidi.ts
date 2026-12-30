import type { BelgeLogosu } from '#paylasilan/pdf/belge-pdf.ts';
import { belgeTarihi } from '#paylasilan/satin-alma-belgeleri.ts';
import type { FormBandi, FormKagidi, KalemSatiri, KalemSutunu, Kutu, KutuOgesi } from '#paylasilan/satin-alma-form-pdf.ts';

// 5681: malın yanında giden sevk formu; satış ve satın alma formlarıyla aynı kâğıt. Mali belge değildir, irsaliye numarası üretmez.
// Fason formunda müşterinin adı ve siparişi, iki formda da fiyat yoktur: girdide bu alanlar fason satırına hiç konmaz. Saf: DOM, ağ ve saat yok.
export const IRSALIYE_DEGIL = 'Bu form irsaliye yerine geçmez; sevkin bilgi ve teslim kâğıdıdır.';
export const TASLAK_UYARISI = 'TASLAK: Depo çıkışı yapılmadı, miktar değişebilir. Çıkış yapılınca formu yeniden basın.';

export interface SevkFormuSatiri {
  kalemId: number;
  malzemeKodu: string | null;
  malzemeAd: string;
  revizyon: string | null;
  lotlar: readonly string[];
  adet: string;
  birim: string | null;
  emirNo: string | null;
  // Yalnız müşteriye giden formda.
  siparisNo: string | null;
  musteriSiparisNo: string | null;
  // Yalnız fason formunda.
  islem: string | null;
  fasonSiparisNo: string | null;
}
export interface SevkFormuGirdisi {
  fason: boolean;
  // Depo çıkışı yapılmış mı; yapılmadıysa tarih plan günüdür.
  cikti: boolean;
  tarih: string | null;
  kurum: { unvan: string; adres: string; telefon: string; eposta: string };
  alici: { ad: string; adres: string | null; telefon: string | null };
  teslimYeri: string | null;
  irsaliyeNo: string | null;
  tasima: { sekil: string | null; arac: string | null; plaka: string | null; sofor: string | null; yuk: string | null };
  teslimEden: string | null;
  satirlar: readonly SevkFormuSatiri[];
}

const sayi = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
const miktar = (m: string): string => sayi.format(Number(m));
const satir = (metin: string): KutuOgesi => ({ tur: 'satir', metin });
const dolu = (l: readonly (readonly [string, string | null])[]): (readonly [string, string])[] =>
  l.flatMap(([a, d]) => (d === null || d.trim() === '' ? [] : [[a, d.trim()] as const]));
// Dosya adı kısa kalsın diye ilk no ve kalanın sayısı; tam numara satırdadır.
const kisa = (l: readonly string[]): string => (l.length > 1 ? `${l[0]!} +${String(l.length - 1)}` : l[0] ?? '');

const LOT_EN_COK = 6;
const lotMetni = (lotlar: readonly string[]): string =>
  `Lot ${lotlar.slice(0, LOT_EN_COK).join(', ')}${lotlar.length > LOT_EN_COK ? ` ve ${String(lotlar.length - LOT_EN_COK)} lot daha` : ''}`;

// Farklı birimler toplanmaz.
function toplam(satirlar: readonly SevkFormuSatiri[]): string | null {
  if (satirlar.length < 2 || new Set(satirlar.map((s) => s.birim ?? '')).size > 1) return null;
  return sayi.format(satirlar.reduce((t, s) => t + Math.round(Number(s.adet) * 1000), 0) / 1000);
}

export function sevkFormuKagidi(g: SevkFormuGirdisi, bant: FormBandi, logo: BelgeLogosu | null): FormKagidi {
  const cokSatir = g.satirlar.length > 1;
  const ad = g.fason ? 'FASON SEVK FORMU' : 'SEVK FORMU';
  const kayit = kisa(g.satirlar.map((s) => String(s.kalemId)));
  const sutunlar: KalemSutunu[] = g.fason
    ? [{ baslik: 'No', genislik: 5, hiza: 'orta' }, { baslik: 'Malzeme / Kod', genislik: 35 }, { baslik: 'Yapılacak işlem', genislik: 22 }, { baslik: 'Emir no', genislik: 14 },
      { baslik: 'Miktar', genislik: 8, hiza: 'sag' }, { baslik: 'Birim', genislik: 6, hiza: 'orta' }, { baslik: 'Teslim alınan', genislik: 10, dolacak: true }]
    : [{ baslik: 'No', genislik: 5, hiza: 'orta' }, { baslik: 'Malzeme / Kod', genislik: 37 }, { baslik: 'Sipariş no', genislik: 20 }, { baslik: 'Emir no', genislik: 14 },
      { baslik: 'Miktar', genislik: 8, hiza: 'sag' }, { baslik: 'Birim', genislik: 6, hiza: 'orta' }, { baslik: 'Teslim alınan', genislik: 10, dolacak: true }];
  const satirlar = g.satirlar.map((s, i): KalemSatiri => {
    const kimlik = [s.revizyon === null ? null : `Revizyon ${s.revizyon}`, cokSatir ? `Sevk kaydı ${String(s.kalemId)}` : null].filter((x) => x !== null).join(' · ');
    const ek = [kimlik, s.lotlar.length === 0 ? '' : lotMetni(s.lotlar)].filter((x) => x !== '');
    const alt = g.fason ? (s.fasonSiparisNo === null ? null : `Sipariş ${s.fasonSiparisNo}`) : s.musteriSiparisNo === null ? null : `Müşteri no ${s.musteriSiparisNo}`;
    return {
      hucreler: [String(i + 1), { ad: s.malzemeAd, ...(s.malzemeKodu === null ? {} : { kod: s.malzemeKodu }), ...(ek.length === 0 ? {} : { ek }) },
        (g.fason ? s.islem : s.siparisNo) ?? '—', s.emirNo ?? '—', miktar(s.adet), (s.birim ?? '').toLocaleUpperCase('tr'), ''],
      kalin: [4], altlar: [null, null, alt, null, null, null, null],
    };
  });
  const t = toplam(g.satirlar);
  const imza = (baslik: string, kisi: string | null, etiket: string): Kutu => ({
    baslik, ogeler: [{ tur: 'ad', metin: kisi ?? ' ' }, { tur: 'satir', metin: 'Ad Soyad / Tarih', soluk: true }, { tur: 'bosluk', yukseklik: 3.5 }, { tur: 'cerceve', yukseklik: 14, etiket }],
  });
  const tasima = dolu([['Taşıma', g.tasima.sekil], ['Araç', [g.tasima.arac, g.tasima.plaka].filter((x) => x !== null).join(' · ')], ['Şoför', g.tasima.sofor], ['Yük', g.tasima.yuk]]);
  const teslimat = dolu([['Teslim yeri', g.teslimYeri]]);
  const kurumSatirlari = [g.kurum.adres, [g.kurum.telefon && `Tel ${g.kurum.telefon}`, g.kurum.eposta].filter(Boolean).join(' · ')].filter((x) => x.trim() !== '');
  return {
    belgeAdi: `${g.fason ? 'Fason sevk formu' : 'Sevk formu'} ${kayit}${g.cikti ? '' : ' (taslak)'}`,
    baslik: g.cikti ? ad : `${ad} (TASLAK)`,
    bant: {
      ...bant, gizlilik: bant.gizlilik.trim() || 'TASNİF DIŞI',
      uyari: `${g.kurum.unvan.trim() === '' ? '' : `Bu doküman ${g.kurum.unvan.trim()} tarafından oluşturulmuştur. `}İrsaliye yerine geçmez · ${bant.uyari.trim() || 'KONTROLSÜZ KOPYA'}`,
    },
    logo,
    kunye: dolu([['Sevk kaydı', cokSatir ? `${String(g.satirlar.length)} kayıt` : kayit], [g.cikti ? 'Sevk tarihi' : 'Planlanan gün', belgeTarihi(g.tarih)], ['İrsaliye no', g.irsaliyeNo]]),
    giris: [
      { tur: 'paragraf', parcalar: [{ metin: g.cikti ? IRSALIYE_DEGIL : `${TASLAK_UYARISI} ${IRSALIYE_DEGIL}`, kalin: true }] },
      { tur: 'kutular', kutular: [
        { baslik: 'Gönderen', ogeler: [{ tur: 'ad', metin: g.kurum.unvan || ' ' }, ...kurumSatirlari.map(satir)] },
        { baslik: g.fason ? 'Fason firma' : 'Alıcı', ogeler: [{ tur: 'ad', metin: g.alici.ad }, ...(g.alici.adres === null ? [] : [satir(g.alici.adres)]), ...(g.alici.telefon === null ? [] : [satir(`Tel ${g.alici.telefon}`)])] },
      ] },
      ...(tasima.length + teslimat.length === 0 ? [] : [{ tur: 'kutular' as const, kutular: [
        ...(tasima.length === 0 ? [] : [{ baslik: 'Taşıma', ogeler: [{ tur: 'bilgi', satirlar: tasima } as const] }]),
        ...(teslimat.length === 0 ? [] : [{ baslik: 'Teslimat', ogeler: [{ tur: 'bilgi', satirlar: teslimat } as const] }]),
      ] }]),
    ],
    sutunlar, satirlar,
    toplamEtiketSutunu: 4,
    toplamlar: t === null ? [] : [{ etiket: 'Toplam', degerler: [t, (g.satirlar[0]!.birim ?? '').toLocaleUpperCase('tr'), ''], vurgu: true }],
    alt: [
      { tur: 'kutular', kutular: [{ baslik: 'Teslim notu', ogeler: [{ tur: 'cerceve', yukseklik: 16, etiket: 'Eksik, hasarlı ya da farklı gelen varsa yazın' }] }] },
      { tur: 'kutular', kutular: [imza('Teslim eden', g.teslimEden, 'İmza'), imza('Taşıyan', g.tasima.sofor, 'İmza'), imza('Teslim alan', null, 'Kaşe / İmza')] },
    ],
    devamAlt: 'Teslim notu ve imzalar sonraki sayfada',
  };
}
