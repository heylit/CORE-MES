import type { TeklifFormuAlanAnahtari, TeklifFormuDili, TeklifFormuIcerigi, TeklifFormuKurumu } from '#paylasilan/sozlesme/siparisler.ts';
import type { BelgeBilgisi, BelgeBolumu, BelgeModeli, BelgeSutunu } from '../../ortak/pdf/index.ts';
import type { FormVerisi } from './TeklifFormuKagidi.tsx';
import { FORM_SOZLERI, alanBasilir, alanDegeri, alanEtiketi, alanlariDoldur, formSayisi, formTarihi, hitap } from './teklif-formu.ts';

export interface TeklifPdfGirdisi { dil: TeklifFormuDili; icerik: TeklifFormuIcerigi; kurum: TeklifFormuKurumu; veri: FormVerisi }

const ONAY_ADLARI = new Set(['müşteri onayı', 'firma onayı', 'onay', 'customer confirmation', 'company confirmation', 'customer approval']);
const imzaAdi = (ad: string): string => (ONAY_ADLARI.has(ad.trim().toLocaleLowerCase('tr')) ? '' : ad.trim());

// 4026: teklif formunun PDF'i ekrandaki kâğıtla aynı içerikten (şablon metni, gizlenen alanlar, alan etiketleri ve değerleri) ortak belge
// parçasıyla basılır. Kâğıdın antet yerleşimi ve logosu PDF'te yoktur: kurum bilgisi alt başlıkta, gizlilik ve doküman kontrolü bilgi ızgarasındadır.
export function teklifBelgesi({ dil, icerik, kurum, veri }: TeklifPdfGirdisi): BelgeModeli {
  const z = FORM_SOZLERI[dil];
  // 4422: şablonda yazılmadıysa dilin varsayılanı.
  const gizlilik = icerik.gizlilik?.trim() || z.gizlilik;
  const uyari = icerik.uyari?.trim() || z.kontrolsuzKopya;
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
    ['teklifNo', veri.no], ['teklifSurum', String(veri.surumNo)], ['teklifTur', alanDegeri(icerik, 'teklifTur', z.satisTeklifi)],
    ['teklifTarih', formTarihi(veri.tarih, dil)], ['teklifGecerlilik', formTarihi(veri.gecerlilik, dil)],
  ]);
  const termin = veri.terminTarihi === null ? null : formTarihi(veri.terminTarihi, dil);
  const teslimGun = veri.teslimGun === null ? null : `${String(veri.teslimGun)} ${z.gun}`;
  const satirTeslimi = b('kosulTermin') && termin !== null ? termin : b('kosulTeslim') ? teslimGun : null;
  const odeme = satirlar([['kosulOdeme', veri.odemeKosulu !== null && veri.odemeKosulu.trim() !== '' ? veri.odemeKosulu : null], ['teklifPara', para]]);
  const teslimat = satirlar([
    ['kosulTeslim', teslimGun ?? '—'], ['kosulTermin', termin], ['kosulGecerlilik', formTarihi(veri.gecerlilik, dil)],
    ['teklifKonu', alanDegeri(icerik, 'teklifKonu', veri.baslik)],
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
  const kdvOrani = t === null ? null : `%${formSayisi(t.kdvOrani, dil, 'miktar')}`;
  const sutun = {
    aciklama: b('sutunAciklama'), miktar: b('sutunMiktar'), birim: b('sutunBirim'), fiyat: b('sutunBirimFiyat'), tutar: b('sutunTutar'),
    kdv: kdvOrani !== null, teslim: satirTeslimi !== null,
  };
  const sutunlar: BelgeSutunu[] = [
    { baslik: '#', oran: 0.4, hiza: 'sag' },
    ...(kodlu ? [{ baslik: e('sutunKod'), oran: 1.5 }] : []),
    ...(sutun.aciklama ? [{ baslik: e('sutunAciklama'), oran: 2.6 }] : []),
    ...(sutun.miktar ? [{ baslik: e('sutunMiktar'), oran: 0.8, hiza: 'sag' as const }] : []),
    ...(sutun.birim ? [{ baslik: e('sutunBirim'), oran: 0.7 }] : []),
    ...(yerli ? [{ baslik: e('sutunYerlilik'), oran: 0.8, hiza: 'sag' as const }] : []),
    ...(sutun.fiyat ? [{ baslik: e('sutunBirimFiyat'), oran: 1.1, hiza: 'sag' as const }] : []),
    ...(iskontoSutunu ? [{ baslik: e('sutunIskontolu'), oran: 1.1, hiza: 'sag' as const }] : []),
    ...(sutun.kdv ? [{ baslik: z.kdvOrani, oran: 0.6, hiza: 'sag' as const }] : []),
    ...(sutun.tutar ? [{ baslik: `${e('sutunTutar')} (${para})`, oran: 1.3, hiza: 'sag' as const }] : []),
    ...(sutun.teslim ? [{ baslik: z.teslimTarihi, oran: 0.9, hiza: 'sag' as const }] : []),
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
    ...(sutun.kdv ? [kdvOrani ?? ''] : []),
    ...(sutun.tutar ? [formSayisi(s.tutar, dil)] : []),
    ...(sutun.teslim ? [satirTeslimi ?? ''] : []),
  ]);
  const belge = icerik.belge;
  const belgeSatirlari: BelgeBilgisi[] = [
    { etiket: z.gizlilikDerecesi, deger: gizlilik },
    ...(belge === undefined ? [] : ([[z.dokumanNo, belge.no], [z.yayin, belge.yayin], [z.revTarihi, belge.revTarihi], [z.revNo, belge.revNo]] as const)
      .filter(([, d]) => d.trim() !== '').map(([etiket, deger]) => ({ etiket, deger }))),
  ];
  const kurumSatirlari = [kurum.adres, [kurum.telefon && `${z.tel} ${kurum.telefon}`, kurum.eposta].filter(Boolean).join(' · '), kurum.vergi].filter((x) => x !== '');
  const kurumSatiri = [kurum.unvan, ...kurumSatirlari].filter((x) => x !== '').join(' · ');
  const liste = (baslik: string, l: BelgeBilgisi[]): BelgeBolumu[] => (l.length > 0 ? [{ tur: 'baslik', metin: baslik }, { tur: 'liste', satirlar: l }] : []);
  // 4422: EkoTiger Satış Teklifi sırası; ekrandaki kâğıtla aynı içerik.
  const bolumler: BelgeBolumu[] = [
    ...liste(z.teklif, teklif),
    ...liste(z.musteri, musteri),
    ...liste(z.teklifiVeren, [
      { etiket: z.unvan, deger: kurum.unvan }, { etiket: z.adres, deger: kurum.adres },
      { etiket: z.tel, deger: [kurum.telefon, kurum.eposta].filter(Boolean).join(' · ') }, { etiket: z.vergi, deger: kurum.vergi },
    ].filter((x) => x.deger !== '')),
    ...liste(z.odemeVeFiyat, odeme),
    ...liste(z.teslimatVeReferans, teslimat),
    ...(giris === '' ? [] : [{ tur: 'paragraf' as const, metin: giris }]),
    { tur: 'tablo', sutunlar, satirlar: kalemler, toplamlar },
    ...(alt === '' ? [] : [{ tur: 'baslik' as const, metin: z.aciklama }, { tur: 'paragraf' as const, metin: alt }]),
    ...(icerik.sartlar.length > 0
      ? [{ tur: 'baslik' as const, metin: z.teklifSartlari }, ...icerik.sartlar.map((s, i) => ({ tur: 'paragraf' as const, metin: `${String(i + 1)}. ${s}` }))]
      : []),
  ];
  const imzalar = [
    ...(b('imzaFirma') ? [[e('imzaFirma'), imzaAdi(icerik.imza1) || kurum.unvan], [z.onaylayan, veri.onaylayan ?? '']] : []),
    ...(b('imzaMusteri') ? [[e('imzaMusteri'), imzaAdi(icerik.imza2) || (musteriAd ?? '')]] : []),
  ].map((p) => p.filter((x) => x.trim() !== '').join(' · '));
  return {
    baslik: icerik.baslik,
    altBaslik: kurumSatiri === '' ? null : kurumSatiri,
    bilgiler: belgeSatirlari,
    bolumler,
    ...(imzalar.length > 0 ? { imzalar } : {}),
    altBilgi: [gizlilik, z.olusturan.replace('{KURUM}', kurum.unvan), `${veri.no} · ${z.surum} ${String(veri.surumNo)}`, uyari].join(' · '),
  };
}

// Her sürüm ayrı dosyadır; aynı sürüm yeniden basılınca Ortak Dosyalar'da o dosyanın yeni sürümü olur.
export const teklifDosyaAdi = (veri: Pick<FormVerisi, 'no' | 'surumNo'>): string => `Teklif ${veri.no} S${String(veri.surumNo)}`;

export async function teklifPdf(g: TeklifPdfGirdisi): Promise<Uint8Array> {
  const { belgePdf } = await import('../../ortak/pdf/index.ts');
  return belgePdf(teklifBelgesi(g));
}
