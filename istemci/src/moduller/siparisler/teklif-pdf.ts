import type { TeklifFormuAlanAnahtari, TeklifFormuDili, TeklifFormuIcerigi, TeklifFormuKurumu } from '#paylasilan/sozlesme/siparisler.ts';
import type { BelgeBilgisi, BelgeBolumu, BelgeModeli, BelgeSutunu } from '../../ortak/pdf/index.ts';
import type { FormVerisi } from './TeklifFormuKagidi.tsx';
import { FORM_SOZLERI, alanBasilir, alanDegeri, alanEtiketi, alanlariDoldur, formSayisi, formTarihi, hitap } from './teklif-formu.ts';

export interface TeklifPdfGirdisi { dil: TeklifFormuDili; icerik: TeklifFormuIcerigi; kurum: TeklifFormuKurumu; veri: FormVerisi }

const ONAY_ADLARI = new Set(['müşteri onayı', 'firma onayı', 'onay', 'customer confirmation', 'company confirmation', 'customer approval']);
const imzaAdi = (ad: string): string => (ONAY_ADLARI.has(ad.trim().toLocaleLowerCase('tr')) ? '' : ad.trim());

// 4026: teklif formunun PDF'i ekrandaki kâğıtla aynı içerikten (şablon metni, gizlenen alanlar, alan etiketleri ve değerleri) ortak belge
// parçasıyla basılır. Kâğıdın antet yerleşimi ve logosu PDF'te yoktur: kurum bilgisi alt başlıkta, doküman kontrol satırları bilgi ızgarasındadır.
export function teklifBelgesi({ dil, icerik, kurum, veri }: TeklifPdfGirdisi): BelgeModeli {
  const z = FORM_SOZLERI[dil];
  const b = (k: TeklifFormuAlanAnahtari) => alanBasilir(icerik, k);
  const e = (k: TeklifFormuAlanAnahtari) => alanEtiketi(icerik, k, dil);
  const musteriAd = alanDegeri(icerik, 'musteriUnvan', veri.musteri.ad);
  const doldur = (m: string) => alanlariDoldur(m, {
    musteri: musteriAd ?? '', yetkili: hitap(veri.ilgili, musteriAd, dil), teklifNo: veri.no, gecerlilik: formTarihi(veri.gecerlilik, dil),
    teslimGun: veri.teslimGun === null ? '—' : String(veri.teslimGun),
  });
  const giris = doldur(icerik.giris).trim();
  const alt = doldur(icerik.alt).trim();
  const iskontolu = veri.iskontoOrani !== null && Number(veri.iskontoOrani) > 0;
  const kodlu = b('sutunKod') && veri.satirlar.some((s) => s.kod !== null);
  const yerli = b('sutunYerlilik') && veri.satirlar.some((s) => s.yerlilik !== null);
  const iskontoSutunu = iskontolu && b('sutunIskontolu');
  const para = veri.paraBirimi;
  const satirlar = (l: [TeklifFormuAlanAnahtari, string | null][]): BelgeBilgisi[] =>
    l.flatMap(([k, d]) => (d === null || !b(k) ? [] : [{ etiket: e(k), deger: d }]));
  const musteri = satirlar([
    ['musteriUnvan', musteriAd ?? '—'], ['musteriAdres', alanDegeri(icerik, 'musteriAdres', veri.musteri.adres)],
    ['musteriVergiDairesi', alanDegeri(icerik, 'musteriVergiDairesi', veri.musteri.vergiDairesi)], ['musteriVergiNo', alanDegeri(icerik, 'musteriVergiNo', veri.musteri.vergiNo)],
    ['musteriIlgili', veri.ilgili.trim() === '' ? null : veri.ilgili.trim()],
  ]);
  const teklif = satirlar([
    ['teklifNo', veri.no], ['teklifTur', alanDegeri(icerik, 'teklifTur', z.satisTeklifi)], ['teklifSurum', String(veri.surumNo)],
    ['teklifTarih', formTarihi(veri.tarih, dil)], ['teklifGecerlilik', formTarihi(veri.gecerlilik, dil)],
    ['teklifKonu', alanDegeri(icerik, 'teklifKonu', veri.baslik)], ['teklifPara', para],
  ]);
  const kosullar = satirlar([
    ['kosulTeslim', veri.teslimGun === null ? '—' : `${String(veri.teslimGun)} ${z.gun}`],
    ['kosulTermin', veri.terminTarihi === null ? null : formTarihi(veri.terminTarihi, dil)],
    ['kosulOdeme', veri.odemeKosulu !== null && veri.odemeKosulu.trim() !== '' ? veri.odemeKosulu : null],
    ['kosulGecerlilik', formTarihi(veri.gecerlilik, dil)],
  ]);
  const t = veri.toplam;
  const toplamEtiketi = (k: TeklifFormuAlanAnahtari): string => {
    if (k === 'toplamIskonto') return `${e(k)} (%${formSayisi(veri.iskontoOrani, dil, 'miktar')})`;
    if (k === 'toplamKdv' && t !== null) return `${e(k)} (%${formSayisi(t.kdvOrani, dil, 'miktar')})`;
    return e(k);
  };
  const toplamlar: BelgeBilgisi[] = t === null ? [] : ([
    ['toplamAra', iskontolu ? formSayisi(t.araToplam, dil) : null],
    ['toplamIskonto', iskontolu ? `−${formSayisi(t.iskontoTutari, dil)}` : null],
    ['toplamKdvHaric', formSayisi(t.kdvHaric, dil)],
    ['toplamKdv', formSayisi(t.kdvTutari, dil)],
    ['toplamGenel', `${formSayisi(t.genelToplam, dil)} ${para}`],
  ] as [TeklifFormuAlanAnahtari, string | null][]).flatMap(([k, d]) => (d === null || !b(k) ? [] : [{ etiket: toplamEtiketi(k), deger: d }]));
  const sutun = { aciklama: b('sutunAciklama'), miktar: b('sutunMiktar'), birim: b('sutunBirim'), fiyat: b('sutunBirimFiyat'), tutar: b('sutunTutar') };
  const sutunlar: BelgeSutunu[] = [
    { baslik: '#', oran: 0.4, hiza: 'sag' },
    ...(kodlu ? [{ baslik: e('sutunKod'), oran: 1.5 }] : []),
    ...(sutun.aciklama ? [{ baslik: e('sutunAciklama'), oran: 2.6 }] : []),
    ...(sutun.miktar ? [{ baslik: e('sutunMiktar'), oran: 0.8, hiza: 'sag' as const }] : []),
    ...(sutun.birim ? [{ baslik: e('sutunBirim'), oran: 0.7 }] : []),
    ...(yerli ? [{ baslik: e('sutunYerlilik'), oran: 0.8, hiza: 'sag' as const }] : []),
    ...(sutun.fiyat ? [{ baslik: e('sutunBirimFiyat'), oran: 1.1, hiza: 'sag' as const }] : []),
    ...(iskontoSutunu ? [{ baslik: e('sutunIskontolu'), oran: 1.1, hiza: 'sag' as const }] : []),
    ...(sutun.tutar ? [{ baslik: `${e('sutunTutar')} (${para})`, oran: 1.3, hiza: 'sag' as const }] : []),
  ];
  const kalemler = veri.satirlar.map((s, i) => [
    String(i + 1),
    ...(kodlu ? [s.kod ?? ''] : []),
    ...(sutun.aciklama ? [s.ad] : []),
    ...(sutun.miktar ? [formSayisi(s.miktar, dil, 'miktar')] : []),
    ...(sutun.birim ? [s.birim ?? ''] : []),
    ...(yerli ? [s.yerlilik === null ? '' : `%${formSayisi(s.yerlilik, dil, 'miktar')}`] : []),
    ...(sutun.fiyat ? [formSayisi(s.birimFiyat, dil, 'fiyat')] : []),
    ...(iskontoSutunu ? [formSayisi(s.iskontoluFiyat, dil, 'fiyat')] : []),
    ...(sutun.tutar ? [formSayisi(s.tutar, dil)] : []),
  ]);
  const belge = icerik.belge;
  const belgeSatirlari: BelgeBilgisi[] = belge === undefined ? [] : ([[z.dokumanNo, belge.no], [z.yayin, belge.yayin], [z.revTarihi, belge.revTarihi], [z.revNo, belge.revNo]] as const)
    .filter(([, d]) => d.trim() !== '').map(([etiket, deger]) => ({ etiket, deger }));
  const kurumSatiri = [kurum.unvan, kurum.adres, [kurum.telefon && `${z.tel} ${kurum.telefon}`, kurum.eposta].filter(Boolean).join(' · '), kurum.vergi]
    .filter((x) => x !== '').join(' · ');
  const bolumler: BelgeBolumu[] = [
    ...(musteri.length > 0 ? [{ tur: 'baslik' as const, metin: z.musteri }, { tur: 'liste' as const, satirlar: musteri }] : []),
    ...(teklif.length > 0 ? [{ tur: 'baslik' as const, metin: z.teklif }, { tur: 'liste' as const, satirlar: teklif }] : []),
    ...(giris === '' ? [] : [{ tur: 'paragraf' as const, metin: giris }]),
    { tur: 'tablo', sutunlar, satirlar: kalemler, toplamlar },
    ...(kosullar.length > 0 ? [{ tur: 'baslik' as const, metin: z.kosullar }, { tur: 'liste' as const, satirlar: kosullar }] : []),
    ...(icerik.sartlar.length > 0
      ? [{ tur: 'baslik' as const, metin: z.sartlar }, ...icerik.sartlar.map((s, i) => ({ tur: 'paragraf' as const, metin: `${String(i + 1)}. ${s}` }))]
      : []),
  ];
  const imzalar = ([['imzaFirma', icerik.imza1, kurum.unvan], ['imzaMusteri', icerik.imza2, musteriAd ?? '']] as const)
    .filter(([k]) => b(k)).map(([k, ad, alti]) => [e(k), imzaAdi(ad), alti.trim()].filter((x) => x !== '').join(' · '));
  return {
    baslik: icerik.baslik,
    altBaslik: kurumSatiri === '' ? null : kurumSatiri,
    ...(belgeSatirlari.length > 0 ? { bilgiler: belgeSatirlari } : {}),
    bolumler,
    ...(imzalar.length > 0 ? { imzalar } : {}),
    altBilgi: [alt, `${veri.no} · ${z.surum} ${String(veri.surumNo)}`].filter((x) => x !== '').join(' · '),
  };
}

// Her sürüm ayrı dosyadır; aynı sürüm yeniden basılınca Ortak Dosyalar'da o dosyanın yeni sürümü olur.
export const teklifDosyaAdi = (veri: Pick<FormVerisi, 'no' | 'surumNo'>): string => `Teklif ${veri.no} S${String(veri.surumNo)}`;

export async function teklifPdf(g: TeklifPdfGirdisi): Promise<Uint8Array> {
  const { belgePdf } = await import('../../ortak/pdf/index.ts');
  return belgePdf(teklifBelgesi(g));
}
