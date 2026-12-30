import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { KmKararOzetleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { Bant, Dugme, Kart, Menu, OnayPenceresi, useBildirim, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { varsayilanAql } from '../aql.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { useBelgeYukleme } from '../belgeler/index.tsx';
import { BelgeGoruntule } from '../Ekler.tsx';
import { useFormIsleri } from '../formlar/isler.tsx';
import { formBul } from '../formlar/sablonlar.ts';
import { GkkFormu } from '../giris/GkkFormu.tsx';
import { HataliFormu } from '../hatali/HataliFormu.tsx';
import { lotRetNcrOnDegeri, retAciklamasi, type LotDegeri } from '../lot/hesap.ts';
import { LOT_CSV } from '../lot/index.tsx';
import { LotFormu } from '../lot/LotFormu.tsx';
import { retNcrOnDegeri, type MuayeneDegeri } from '../muayene/hesap.ts';
import { kayitCsvIndir, MUAYENE_CSV } from '../muayene/csv.ts';
import { MuayeneBelgesi } from '../muayene/MuayeneBelgesi.tsx';
import { MuayeneFormu } from '../muayene/MuayeneFormu.tsx';
import { kilitliMi } from '../kurallar.ts';
import { useOnizleme } from '../Onizleme.tsx';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import { FORM_BASLIGI_AYARI } from '../tasinan.ts';
import { YENI_KAYIT, type Lot, type Muayene } from '../tipler.ts';
import { FormSec } from './FormSec.tsx';
import { useKaliteDosyasi } from './KaliteDosyasi.tsx';
import { KayitPenceresi } from './KayitPenceresi.tsx';
import { KayitListesi } from './Liste.tsx';
import { arananEmir, ayniEmrinKayitlari, emirKaydi, kayitBul, kayitlariKur, OZET_YOK, TUR_ADI, type KaliteKaydi } from './satirlar.ts';
import '../giris/giris.css';
import '../lot/lot.css';
import '../muayene/muayene.css';
import '../uygunsuzluk/uygunsuzluk.css';
import './kayitlar.css';

const OZET_ANAHTARI = ['kalite-merkezi', 'karar-ozetleri'] as const;
const KESILEN_ADI: Readonly<Record<KmKararOzetleriCevabi['kesilen'][number], string>> = { giris: 'giriş kontrolü', fason: 'fason dönüşü', hatali: 'hatalı parça kararı' };
type Form = { tur: 'muayene'; on?: Partial<Muayene>; kayit?: Muayene } | { tur: 'lot'; on?: Partial<Lot> } | { tur: 'form-sec' | 'bos-form' };
type Ret = { tur: 'muayene'; d: MuayeneDegeri } | { tur: 'lot'; d: LotDegeri };

export const KayitlarSayaci: KmSayaci = null;

// Sonuçlanan her kalite kaydı tek listede; elle başlatılan kayıtlar "Yeni"dedir (5365).
export function Kayitlar({ veri, yetki, gecis, gecisTamam, git }: EkranOzellikleri) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const onizle = useOnizleme();
  const gezin = useNavigate();
  const ayarAcar = useYetki().var('ayarlar.yaz') && yetki.ayar;
  const [ara, araYaz] = useAdresAramasi();
  // Formlar Merkezi'nin "Boş form" bağlantısı formu kodundan arar.
  const [adres, adresYaz] = useSearchParams();
  const bosAranan = adres.get('form-ara');
  const [acik, acikYaz] = useState<string | null>(null);
  const [sayfada, sayfadaYaz] = useState(false);
  const [form, formYaz] = useState<Form | null>(null);
  const [ret, retYaz] = useState<Ret | null>(null);
  const [beklenen, beklenenYaz] = useState<string | null>(null);
  // Giriş kontrolü ve hatalı parça kararları yalnız kararı verebilen kişinin okuduğu uçtadır.
  const ozetler = useQuery({ queryKey: OZET_ANAHTARI, queryFn: () => api.get<KmKararOzetleriCevabi>('/kalite-merkezi/karar-ozetleri'), enabled: yetki.onayla });
  const kayitlar = useMemo(() => kayitlariKur(veri, ozetler.data ?? OZET_YOK), [veri, ozetler.data]);
  const isler = useFormIsleri({ veri, yetki, git });
  const yukleme = useBelgeYukleme(veri);
  const dosya = useKaliteDosyasi(veri, yetki, (kimlik) => { git('uygunsuzluklar', { ac: kimlik }); });
  const emir = useMemo(() => arananEmir(veri, ara), [veri, ara]);

  useEffect(() => {
    if (!gecis?.ac) return;
    gecisTamam();
    if (gecis.ac !== YENI_KAYIT) { beklenenYaz(gecis.ac); return; }
    if (!yetki.yaz) return;
    const { tur, muayeneTuru, kod, ...on } = gecis.on ?? {};
    const f = typeof kod === 'string' ? formBul(isler.liste, kod) : undefined;
    if (f) isler.doldur(f, typeof on['emir'] === 'string' ? { emir: on['emir'] } : undefined);
    else if (tur === 'muayene') formYaz({ tur, on: { ...on, ...(muayeneTuru ? { tur: muayeneTuru } : {}) } as Partial<Muayene> });
    else if (tur === 'lot') formYaz({ tur, on });
    else if (tur === 'belge') yukleme.yukle(null);
    else formYaz({ tur: 'form-sec' });
  // Geçiş bir kez işlenir.
  }, [gecis]);
  // Bağlantının andığı kayıt sunucudan gelen özetlerde olabilir; liste tamamlanmadan "yok" denmez.
  const ozetBekliyor = yetki.onayla && ozetler.isPending;
  useEffect(() => {
    if (beklenen === null) return;
    // Süren muayene kayıt değil iştir, listede yoktur; bağlantı ölçümün kendisini açar.
    const suren = veri.insp.find((i) => i._id === beklenen && !kilitliMi('insp', i));
    if (suren) {
      beklenenYaz(null);
      if (yetki.yaz) formYaz({ tur: 'muayene', kayit: suren });
      else onizle(`${suren.no ?? ''} raporu`, `Muayene_${suren.no ?? ''}`, <MuayeneBelgesi veri={veri} i={suren} />);
      return;
    }
    const k = kayitBul(kayitlar, beklenen);
    if (k === undefined && ozetBekliyor) return;
    beklenenYaz(null);
    if (k) acikYaz(k.id); else bildir('bilgi', ozetler.isError ? 'Kayıt bulunamadı; giriş kontrolü ve hatalı parça kararları okunamadı.' : 'Bu kayıt artık yok.');
  }, [beklenen, kayitlar, ozetBekliyor]);

  const kapat = () => { acikYaz(null); sayfadaYaz(false); };
  const secili = acik === null ? undefined : kayitlar.find((k) => k.id === acik);
  const kaynak = secili?.kaynak;
  if (sayfada && (kaynak?.tur === 'giris' || kaynak?.tur === 'hatali')) {
    const don = () => { sayfadaYaz(false); void istemci.invalidateQueries({ queryKey: OZET_ANAHTARI }); };
    return (
      <div className="tc-km-gkk">
        {kaynak.tur === 'giris' ? <GkkFormu id={kaynak.r.malKabulSatirId} sablonlar={veri.tpl} cihazlar={veri.dev} aql={varsayilanAql(veri.ayarlar)} kapat={don} /> : <HataliFormu id={kaynak.r.id} veri={veri} yetki={yetki} git={git} sira={null} kapat={don} />}
      </div>
    );
  }

  const olcum = (e: { id: number; no: string; malzemeNo: number | null } | null) => {
    // Üretim emrinin ölçümü resimdeki balona girer; emirsiz ölçüm formla yazılır.
    if (e?.malzemeNo != null) git('resimler', { on: { malzemeNo: e.malzemeNo, emir: `ue-${String(e.id)}` } });
    else formYaz({ tur: 'muayene' });
  };
  const emrinKaynagi = emir === null ? undefined : veri.emir.find((e) => e._id === `ue-${String(emir.id)}`);
  const emirAlanlari = emrinKaynagi === undefined ? undefined : { emir: emrinKaynagi.no ?? '', parcaNo: emrinKaynagi.parcaNo ?? '', parcaAdi: emrinKaynagi.parcaAdi ?? '' };
  const yeniler: MenuOgesi[] = [
    { anahtar: 'ncr', baslik: 'Uygunsuzluk bildir', simge: 'alert', sec: () => { git('uygunsuzluklar', { ac: YENI_KAYIT, ...(emir ? { on: { emir: emir.no } } : {}) }); } },
    { anahtar: 'olcum', baslik: emir?.malzemeNo != null ? 'Ölçüm gir' : 'Emirsiz ölçüm', simge: 'ruler', sec: () => { olcum(emir); } },
    { anahtar: 'lot', baslik: 'Lot kabul', simge: 'scan', sec: () => { formYaz({ tur: 'lot', ...(emirAlanlari ? { on: emirAlanlari } : {}) }); } },
    { anahtar: 'belge', baslik: 'Belge yükle', simge: 'upload', sec: () => { yukleme.yukle(emrinKaynagi ? { bagi: { col: 'emir', id: emrinKaynagi._id, no: emrinKaynagi.no ?? '', parcaNo: emrinKaynagi.parcaNo ?? '' } } : null); } },
    { anahtar: 'form', baslik: 'Form doldur', simge: 'edit', sec: () => { formYaz({ tur: 'form-sec' }); } },
  ];
  const girisCsv = () => {
    csvIndir('gkk', ['GKK no', 'Mal kabul', 'Malzeme', 'Malzeme adı', 'Lot', 'Tedarikçi', 'Müşteri', 'Sipariş', 'Miktar', 'Birim', 'Kabul', 'Hatalı', 'Sonuç', 'NCR', 'GKK yapan', 'GKK zamanı', 'Karar veren'],
      kayitlar.flatMap((k) => (k.kaynak.tur === 'giris' ? [k.kaynak.r].map((r) => [r.gkkNo, r.malKabulNo, r.malzemeKod, r.malzemeAd, r.partiEtiketi, r.tedarikciAdi, r.musteriAdi, r.siparisNo, r.miktar, r.birim, r.kabulMiktar, r.hataliMiktar, k.sonuc, r.ncrNo, r.gkkKisiAd, r.gkkZaman, r.kararKisiAd]) : [])));
  };
  const secenekler = [
    { anahtar: 'bos-form', baslik: 'Boş form yazdır', simge: 'printer' as const, sec: () => { formYaz({ tur: 'bos-form' }); } },
    { anahtar: 'insp-csv', baslik: 'Muayene kayıtları (CSV)', simge: 'download' as const, sec: () => { kayitCsvIndir('insp', veri.insp, MUAYENE_CSV); } },
    { anahtar: 'lot-csv', baslik: 'Lot kabul kayıtları (CSV)', simge: 'download' as const, sec: () => { kayitCsvIndir('lot', veri.lot, LOT_CSV); } },
    ...(ayarAcar ? [{ anahtar: 'form-basligi', baslik: 'Form başlığı ayarı', simge: 'gear' as const, sec: () => { void gezin(FORM_BASLIGI_AYARI); } }] : []),
    ...(ozetler.data ? [{ anahtar: 'gkk-csv', baslik: 'Giriş kontrolü kayıtları (CSV)', simge: 'download' as const, sec: girisCsv }] : []),
  ];
  const duzelt = (x: { tur: 'muayene'; r: Muayene } | { tur: 'lot'; r: Lot }) => {
    kapat();
    if (x.tur === 'lot') {
      const { parcaNo, parcaAdi, tedarikci, lotNo, emir: e, siparis, N, seviye, kr, mj, mn } = x.r;
      // Aynı lotun düzeltilen kararı muayene sıkılığına ikinci kez sayılmaz.
      formYaz({ tur: 'lot', on: { parcaNo, parcaAdi, tedarikci, lotNo, emir: e, siparis, N, seviye, kr, mj, mn, yenidenSunum: true } as Partial<Lot> });
      return;
    }
    const bag = emirKaydi(veri, x.r.emir ?? '');
    if (bag?.malzemeNo != null) { olcum(bag); return; }
    const { parcaNo, parcaAdi, rev, lot, emir: e, miktar, numune, tedarikci, tur, faiNeden, faiKapsam } = x.r;
    // Ölçülecekler gelir, ölçülen değerler gelmez: düzeltme yeniden ölçülerek yazılır.
    const chars = (x.r.chars ?? []).map(({ olcum: _o, olcumler: _l, sonuc: _s, ...c }) => c);
    formYaz({ tur: 'muayene', on: { parcaNo, parcaAdi, rev, lot, emir: e, miktar, numune, tedarikci, tur, faiNeden, faiKapsam, chars } as Partial<Muayene> });
  };
  const ac = (k: KaliteKaydi) => { acikYaz(k.id); };
  const dosyaEmri = secili === undefined ? null : emirKaydi(veri, secili.emir);
  const kesilen = ozetler.data?.kesilen ?? [];
  return (
    <div className="tc-km-u">
      <Kart baslik="Kalite kayıtları" sag={yetki.yaz ? <Menu etiket="Yeni kayıt" metin="Yeni" simge="plus" ogeler={yeniler} /> : undefined}>
        {ozetler.isError && <Bant ton="uyari" eylem={<Dugme onClick={() => { void ozetler.refetch(); }}>Yeniden dene</Dugme>}>Giriş kontrolü ve hatalı parça kararları okunamadı; listede yok. {hataIletisi(ozetler.error, '')}</Bant>}
        {kesilen.length > 0 && <Bant ton="uyari">En yeni kayıtlar listede; daha eski {kesilen.map((x) => KESILEN_ADI[x]).join(' ve ')} kayıtları burada yok.</Bant>}
        <KayitListesi kayitlar={kayitlar} kararGorur={yetki.onayla} ara={ara} araYaz={araYaz} ac={ac} secenekler={secenekler}
          sag={emir ? <Menu etiket={`${emir.no} kalite dosyası`} metin={`${emir.no} kalite dosyası`} simge="file" ogeler={dosya.ogeler(emir)} /> : undefined} />
      </Kart>
      {secili && kaynak?.tur === 'belge' && <BelgeGoruntule belge={kaynak.r} veri={veri} yetki={yetki} kapat={kapat} />}
      {secili && kaynak?.tur !== 'belge' && (
        <KayitPenceresi key={secili.id} veri={veri} yetki={yetki} k={secili} yakinlar={ayniEmrinKayitlari(kayitlar, secili)} isler={isler} kapat={kapat} ac={ac} formuAc={() => { sayfadaYaz(true); }} duzelt={duzelt}
          ncrAc={(kimlik) => { git('uygunsuzluklar', { ac: kimlik }); }}
          dosya={dosyaEmri ? [{ anahtar: 'dosya', baslik: `${dosyaEmri.no} kayıtlarını göster`, simge: 'list', sec: () => { kapat(); araYaz(dosyaEmri.no); } }] : []} />
      )}
      {form?.tur === 'muayene' && <MuayeneFormu veri={veri} yetki={yetki} key={form.kayit?._id} kayit={form.kayit ?? null} on={form.on} kapat={() => { formYaz(null); }} retOldu={(d) => { retYaz({ tur: 'muayene', d }); }} />}
      {form?.tur === 'lot' && <LotFormu veri={veri} yetki={yetki} kayit={null} on={form.on} kapat={() => { formYaz(null); }} retOldu={(d) => { retYaz({ tur: 'lot', d }); }} />}
      {form?.tur === 'form-sec' && <FormSec veri={veri} yetki={yetki} isler={isler} emir={emir?.no ?? null} kapat={() => { formYaz(null); }} />}
      {(form?.tur === 'bos-form' || bosAranan !== null) && (
        <FormSec veri={veri} yetki={yetki} isler={isler} emir={null} bos ilkAra={bosAranan ?? ''} kapat={() => {
          formYaz(null);
          if (bosAranan !== null) adresYaz((p) => { const y = new URLSearchParams(p); y.delete('form-ara'); return y; }, { replace: true });
        }} />
      )}
      {isler.ekran}
      {yukleme.ekran}
      {dosya.ekran}
      <OnayPenceresi acik={ret !== null} baslik={ret?.tur === 'lot' ? 'Lot reddedildi' : 'Muayene ret'} onayMetni="Uygunsuzluk bildir" vazgec={() => { retYaz(null); }}
        onayla={() => { retYaz(null); if (ret) git('uygunsuzluklar', { ac: YENI_KAYIT, on: ret.tur === 'lot' ? lotRetNcrOnDegeri(ret.d) : retNcrOnDegeri(ret.d) }); }}>
        {ret && <p>{ret.d.no ?? TUR_ADI[ret.tur]} reddedildi. {ret.tur === 'lot' ? `${retAciklamasi(ret.d)}. ` : ''}Uygun olmayan ürün için uygunsuzluk açılsın mı?</p>}
      </OnayPenceresi>
    </div>
  );
}
