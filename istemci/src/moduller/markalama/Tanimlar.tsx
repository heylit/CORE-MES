import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Vector3 } from 'three';
import type {
  AlanGovdesi, EmirSecimi, IstasyonOperasyonlariCevabi, IstasyonOperasyonu, MarkalamaTanimi, OnizlemeCevabi, SayacKapsami, TanimAktiflikGovdesi, TanimEkleGovdesi, TanimKaydetGovdesi, TanimlarCevabi,
} from '#paylasilan/sozlesme/markalama.ts';
import {
  Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, Rozet, Secim, Tablo, kayitIziSutunu, useBildirim, useListeKipi, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { useYururlukOnayi } from '../../ortak/yururluk/YururlukUyarisi.tsx';
import {
  AZAMI_ALAN, ICERIK_ADLARI, ICERIKLER, KAPSAM_ADLARI, KOD_TURLERI, KOD_TURU_ADLARI, SABLON_ACIKLAMALARI, SABLON_PARCALARI, SAYAC_KAPSAMLARI, YAZI_TIPI_ADLARI,
  YAZI_TIPLERI, YONTEM_ADLARI, YONTEMLER,
} from './adlar.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EmirArama, OperasyonListesi } from './IsSecimi.tsx';
import { ModelPaneli } from './ModelPaneli.tsx';
import { yerOlustur } from './sahne.ts';
import { olcuMetni, sayi, taslakHatasi } from './taslak.ts';
import './markalama.css';

interface Taslak {
  id: number | null;
  surum: number | null;
  malzemeId: number | null;
  malzemeKodu: string | null;
  // Yalnız ekranda: malzemeden başlanan yeni tanımda seçimin adı.
  malzemeAdi: string | null;
  opNo: string;
  // 3788: yeni tanımın çıktığı emir (malzeme ve revizyon ondan); emreOzel ise tanım yalnız bu emirde geçer.
  kaynakEmir: EmirSecimi | null;
  emreOzel: boolean;
  emirNo: string | null;
  // Boş: bütün teknik resim revizyonları.
  cizimRevizyonKodu: string;
  seriSablonu: string;
  sayacKapsami: SayacKapsami;
  baslangicSirasi: string;
  dogrulama: boolean;
  aktif: boolean;
  model: MarkalamaTanimi['model'];
  alanlar: AlanGovdesi[];
}

const yeniAlan = (sira: number): AlanGovdesi => ({
  ad: sira === 0 ? 'Seri no' : `Marka ${sira + 1}`, icerik: sira === 0 ? 'seri' : 'sabit', sabitMetin: null, kodTuru: 'yok', yontem: 'lazer',
  yaziYuksekligiMm: null, yaziDerinligiMm: null, yaziTipi: null, program: null, yuzey: null, yer: null,
});

const YENI: Taslak = {
  id: null, surum: null, malzemeId: null, malzemeKodu: null, malzemeAdi: null, opNo: '', kaynakEmir: null, emreOzel: false, emirNo: null, cizimRevizyonKodu: '', seriSablonu: '{PARCA}-{YY}{WW}-{SEQ:5}', sayacKapsami: 'malzeme',
  baslangicSirasi: '1', dogrulama: true, aktif: true, model: null, alanlar: [yeniAlan(0)],
};

const taslakYap = (t: MarkalamaTanimi): Taslak => ({
  id: t.id, surum: t.surum, malzemeId: t.malzemeId, malzemeKodu: t.malzemeKodu, malzemeAdi: null, opNo: String(t.opNo), kaynakEmir: null, emreOzel: t.uretimEmriId !== null,
  emirNo: t.emirNo, cizimRevizyonKodu: t.cizimRevizyonKodu ?? '', seriSablonu: t.seriSablonu,
  sayacKapsami: t.sayacKapsami, baslangicSirasi: String(t.baslangicSirasi), dogrulama: t.dogrulama, aktif: t.aktif, model: t.model,
  alanlar: t.alanlar.map(({ sira: _sira, ...a }) => a),
});

const bosOlur = (metin: string): string | null => (metin.trim() === '' ? null : metin);

const secenekler = <T extends string>(degerler: readonly T[], adlar: Readonly<Record<T, string>>) => degerler.map((deger) => ({ deger, baslik: adlar[deger] }));

// 4072: liste markalama istasyonuna giden operasyonlarla birleşir; tanımı olmayan operasyon kendi satırıyla gelir.
type Satir =
  | { tur: 'tanim'; t: MarkalamaTanimi; op: IstasyonOperasyonu | undefined }
  | { tur: 'operasyon'; op: IstasyonOperasyonu };
const SUZGECLER = [
  { deger: 'hepsi', baslik: 'Tümü' }, { deger: 'tanimsiz', baslik: 'Tanım yok' }, { deger: 'tanimli', baslik: 'Tanımlı' },
] as const;
type Suzgec = (typeof SUZGECLER)[number]['deger'];
const opAnahtari = (malzemeId: number, opNo: number) => `${String(malzemeId)}:${String(opNo)}`;

const sutunlar = (yazabilir: boolean, tanimAc: (o: IstasyonOperasyonu) => void): readonly Sutun<Satir>[] => [
  { anahtar: 'malzeme', baslik: 'Malzeme', mono: true, kirilmaz: true, sabit: 'sol', hucre: (r) => (r.tur === 'tanim' ? r.t.malzemeKodu ?? `#${r.t.malzemeId}` : r.op.malzemeKodu ?? `#${r.op.malzemeId}`) },
  { anahtar: 'op', baslik: 'Op', mono: true, kirilmaz: true, hucre: (r) => (r.tur === 'tanim' ? r.t.opNo : r.op.opNo) },
  { anahtar: 'operasyon', baslik: 'Operasyon', hucre: (r) => r.op?.ad ?? null },
  { anahtar: 'istasyon', baslik: 'İstasyon', mono: true, hucre: (r) => r.op?.istasyonKodu ?? null },
  { anahtar: 'rev', baslik: 'Teknik resim', hucre: (r) => (r.tur === 'operasyon' ? null : r.t.cizimRevizyonKodu === null ? 'Bütün revizyonlar' : <span className="mono">Rev {r.t.cizimRevizyonKodu}</span>) },
  { anahtar: 'emir', baslik: 'Emir', hucre: (r) => (r.tur === 'operasyon' ? null : r.t.uretimEmriId === null ? 'Bütün emirler' : <Rozet ton="uyari">{r.t.emirNo ?? `#${r.t.uretimEmriId}`}</Rozet>) },
  { anahtar: 'sablon', baslik: 'Seri şablonu', mono: true, hucre: (r) => (r.tur === 'tanim' ? r.t.seriSablonu : null) },
  { anahtar: 'marka', baslik: 'Marka', hucre: (r) => (r.tur === 'tanim' ? r.t.alanlar.length : null) },
  { anahtar: 'model', baslik: '3B', hucre: (r) => (r.tur === 'operasyon' ? null : r.t.model ? <Rozet ton="tamam">Model var</Rozet> : <Rozet ton="pasif">Yok</Rozet>) },
  {
    anahtar: 'aktif', baslik: 'Durum', hucre: (r) => {
      if (r.tur === 'tanim') return r.t.aktif ? <Rozet ton="tamam">Etkin</Rozet> : <Rozet ton="pasif">Pasif</Rozet>;
      return yazabilir
        ? <span className="tc-mrk-tanimsiz"><Rozet ton="uyari">Tanım yok</Rozet><Dugme simge="plus" onClick={() => tanimAc(r.op)}>Tanım aç</Dugme></span>
        : <Rozet ton="uyari">Tanım yok</Rozet>;
    },
  },
  kayitIziSutunu((r) => (r.tur === 'tanim' ? r.t.iz : null)),
];

// Kutu yazılan metni tutar: "0," ya da "0,0" yazılırken değer 0'dır ve metin değerden yeniden yazılsaydı ondalık girilemezdi.
// Değer dışarıdan değişirse (yer yeniden işaretlendi) metin değerden yazılır. Boş ya da sayı olmayan metin `bos` değerini verir.
function OlcuGirdi({ etiket, ipucu, deger, degistir, bos = null }: {
  etiket: string; ipucu?: string; deger: number | null; degistir: (d: number | null) => void; bos?: number | null;
}) {
  const [durum, durumYaz] = useState({ metin: olcuMetni(deger), deger });
  if (durum.deger !== deger) durumYaz({ metin: olcuMetni(deger), deger });
  return (
    <Girdi
      etiket={etiket}
      ipucu={ipucu}
      inputMode="decimal"
      value={durum.deger === deger ? durum.metin : olcuMetni(deger)}
      onChange={(o) => {
        const d = sayi(o.target.value) ?? bos;
        durumYaz({ metin: o.target.value, deger: d });
        degistir(d);
      }}
    />
  );
}

function AlanFormu({ sira, alan, degistir, yerKaldir }: { sira: number; alan: AlanGovdesi; degistir: (a: Partial<AlanGovdesi>) => void; yerKaldir: () => void }) {
  const yer = alan.yer;
  return (
    <div className="tc-mrk-alan-formu">
      <h4 className="tc-mrk-alt-baslik">{sira}. marka · {alan.ad || 'Adsız'}</h4>
      <div className="tc-mrk-izgara">
        <Girdi etiket="Marka adı" value={alan.ad} maxLength={60} onChange={(o) => degistir({ ad: o.target.value })} />
        <Secim
          etiket="İçerik"
          secenekler={secenekler(ICERIKLER, ICERIK_ADLARI)}
          value={alan.icerik}
          onChange={(o) => {
            const icerik = o.target.value as AlanGovdesi['icerik'];
            degistir({ icerik, sabitMetin: icerik === 'sabit' ? alan.sabitMetin ?? '' : null });
          }}
        />
        {alan.icerik === 'sabit' && (
          <Girdi etiket="Sabit metin" value={alan.sabitMetin ?? ''} maxLength={40} onChange={(o) => degistir({ sabitMetin: o.target.value })} />
        )}
        <Secim etiket="Kod" secenekler={secenekler(KOD_TURLERI, KOD_TURU_ADLARI)} value={alan.kodTuru} onChange={(o) => degistir({ kodTuru: o.target.value as AlanGovdesi['kodTuru'] })} />
        <Secim
          etiket="Yazı tipi"
          secenekler={secenekler(YAZI_TIPLERI, YAZI_TIPI_ADLARI)}
          bosSecenek="Makinenin varsayılanı"
          value={alan.yaziTipi ?? ''}
          onChange={(o) => degistir({ yaziTipi: o.target.value === '' ? null : o.target.value as NonNullable<AlanGovdesi['yaziTipi']> })}
        />
        <OlcuGirdi etiket="Yazı yüksekliği (mm)" ipucu="Boş bırakılabilir" deger={alan.yaziYuksekligiMm} degistir={(d) => degistir({ yaziYuksekligiMm: d })} />
        <OlcuGirdi etiket="Yazı derinliği (mm)" ipucu="Boş bırakılabilir; ör. 0,05" deger={alan.yaziDerinligiMm} degistir={(d) => degistir({ yaziDerinligiMm: d })} />
        <Girdi etiket="Program / şablon dosyası" value={alan.program ?? ''} maxLength={40} onChange={(o) => degistir({ program: bosOlur(o.target.value) })} />
        <Girdi etiket="Yüzey tarifi" ipucu="Operatörün okuyacağı kısa tarif" value={alan.yuzey ?? ''} maxLength={120} onChange={(o) => degistir({ yuzey: bosOlur(o.target.value) })} />
      </div>
      <div className="tc-mrk-alan">
        <span className="tc-mrk-ipucu" aria-hidden="true">Yöntem</span>
        <div className="tc-mrk-yontemler" role="radiogroup" aria-label="Markalama yöntemi">
          {YONTEMLER.map((y) => (
            <button
              key={y}
              type="button"
              role="radio"
              aria-checked={alan.yontem === y}
              className={`tc-mrk-yontem${alan.yontem === y ? ' tc-mrk-yontem-secili' : ''}`}
              onClick={() => degistir({ yontem: y })}
            >
              {YONTEM_ADLARI[y]}
            </button>
          ))}
        </div>
      </div>
      {yer === null ? (
        <p className="tc-mrk-ipucu">Yer seçilmedi: modelin yüzeyine dokunarak işaretleyin.</p>
      ) : (
        <div className="tc-mrk-izgara">
          <OlcuGirdi etiket="En (mm)" bos={0} deger={yer.enMm} degistir={(d) => degistir({ yer: { ...yer, enMm: d ?? 0 } })} />
          <OlcuGirdi etiket="Boy (mm)" bos={0} deger={yer.boyMm} degistir={(d) => degistir({ yer: { ...yer, boyMm: d ?? 0 } })} />
          <OlcuGirdi etiket="Açı (°)" bos={0} deger={yer.aciDerece} degistir={(d) => degistir({ yer: { ...yer, aciDerece: d ?? 0 } })} />
          <Dugme simge="x" onClick={yerKaldir}>Yeri kaldır</Dugme>
        </div>
      )}
    </div>
  );
}

function Onizleme({ tanimId }: { tanimId: number }) {
  const q = useQuery({ queryKey: anahtarlar.onizleme(tanimId, null), queryFn: () => api.get<OnizlemeCevabi>(`/markalama/tanimlar/${tanimId}/onizleme`) });
  if (q.isPending) return null;
  if (q.isError) return <p className="tc-mrk-ipucu">{hataIletisi(q.error, 'Önizleme alınamadı.')}</p>;
  return (
    <div className="tc-mrk-onizleme" aria-label="Sıradaki seri numaraları">
      {q.data.numaralar.map((n) => <span key={n} className="mono">{n}</span>)}
    </div>
  );
}

// 3B model teknik resimle aynı revizyonda olmalı: yer modelde işaretlenir, biçim çizimden gelir. Farklıysa kayıt durmaz, uyarılır.
function revizyonUyarisi(t: Taslak): string | null {
  const rev = t.cizimRevizyonKodu.trim();
  if (t.model === null || rev === '' || t.model.revizyon.toLocaleUpperCase('tr') === rev.toLocaleUpperCase('tr')) return null;
  return `3B model revizyonu (${t.model.revizyon}) teknik resim revizyonundan (${rev}) farklı; markanın yerini denetleyin.`;
}

// 3914: form üç numaralı bölümdür; numara doldurma sırasıdır.
function Bolum({ no, children }: { no: number; children: string }) {
  return <h3 className="tc-mrk-bolum"><span className="tc-mrk-sira" aria-hidden="true">{no}</span>{children}</h3>;
}

// 3788: yeni tanım emirden ya da malzemeden başlar. Emirden: malzeme ve teknik resim revizyonu emrinkidir (kilitli), operasyon emrin
// adımlarından seçilir, tanım istenirse yalnız bu emre özel olur. Malzemeden: revizyon yazılır (boş: bütün revizyonlar), operasyon yürürlükteki rotadan.
function YeniTanimSecimi({ t, degistir, tanimlar }: { t: Taslak; degistir: (d: Partial<Taslak>) => void; tanimlar: readonly MarkalamaTanimi[] }) {
  const emir = t.kaynakEmir;
  const rev = t.cizimRevizyonKodu.trim().toUpperCase();
  const emirId = t.emreOzel && emir !== null ? emir.id : null;
  const tanimli = new Set(tanimlar.filter((d) => d.malzemeId === t.malzemeId && d.uretimEmriId === emirId
    && (d.cizimRevizyonKodu ?? '').trim().toUpperCase() === rev).map((d) => d.opNo));
  const temizle = () => degistir({ kaynakEmir: null, emreOzel: false, emirNo: null, malzemeId: null, malzemeKodu: null, malzemeAdi: null, model: null, opNo: '', cizimRevizyonKodu: '' });
  return (
    <div className="tc-mrk-form">
      <Bolum no={1}>Ne markalanacak?</Bolum>
      {emir === null && t.malzemeId === null && (
        <>
          <EmirArama
            etiket="Emir ya da malzeme ara"
            sec={(e) => degistir({
              kaynakEmir: e, emirNo: e.emirNo, malzemeId: e.malzemeId, malzemeKodu: e.malzemeKodu, cizimRevizyonKodu: e.cizimRevizyonKodu ?? '', opNo: '', model: null,
            })}
            malzemeSec={(id, kod, ad) => degistir({ malzemeId: id, malzemeKodu: kod, malzemeAdi: ad })}
          />
        </>
      )}
      {emir !== null && (
        <>
          <div className="tc-mrk-secim">
            <dl className="tc-mrk-bilgi">
              <dt>Emir</dt><dd className="mono">{emir.emirNo} · {emir.adet} adet</dd>
              <dt>Malzeme</dt><dd className="mono">{emir.malzemeKodu ?? `#${emir.malzemeId}`}</dd>
              <dt>Teknik resim</dt><dd>{emir.cizimRevizyonKodu === null ? 'Emre revizyon sabitlenmemiş' : <span className="mono">Rev {emir.cizimRevizyonKodu} · emrin çizimi</span>}</dd>
            </dl>
            <Dugme simge="x" onClick={temizle}>Seçimi değiştir</Dugme>
          </div>
          <div className="tc-mrk-yontemler" role="radiogroup" aria-label="Tanım hangi emirlerde geçer">
            {([false, true] as const).map((ozel) => (
              <button key={String(ozel)} type="button" role="radio" aria-checked={t.emreOzel === ozel}
                className={`tc-mrk-yontem${t.emreOzel === ozel ? ' tc-mrk-yontem-secili' : ''}`}
                onClick={() => degistir({ emreOzel: ozel })}
              >
                {ozel ? `Yalnız ${emir.emirNo}` : 'Bütün emirler'}
              </button>
            ))}
          </div>
        </>
      )}
      {emir === null && t.malzemeId !== null && (
        <>
          <div className="tc-mrk-secim">
            <dl className="tc-mrk-bilgi">
              <dt>Malzeme</dt><dd><b className="mono">{t.malzemeKodu}</b>{t.malzemeAdi !== null && ` · ${t.malzemeAdi}`}</dd>
            </dl>
            <Dugme simge="x" onClick={temizle}>Seçimi değiştir</Dugme>
          </div>
          <Girdi etiket="Teknik resim revizyonu" ipucu="Boş bırakılırsa bütün revizyonlarda geçer (ör. C)" maxLength={20}
            value={t.cizimRevizyonKodu} onChange={(o) => degistir({ cizimRevizyonKodu: o.target.value, opNo: '' })} />
        </>
      )}
      {(emir !== null || t.malzemeId !== null) && (
        <>
          <h4 className="tc-mrk-alt-baslik">Operasyon</h4>
          <OperasyonListesi
            kaynak={emir !== null ? { emirId: emir.id } : { malzemeId: t.malzemeId ?? 0 }}
            secili={t.opNo === '' ? null : Number(t.opNo)}
            sec={(o) => degistir({ opNo: String(o.opNo) })}
            tanimli={tanimli}
          />
        </>
      )}
    </div>
  );
}

function Duzenleyici({ ilk, yazabilir, kaydedildi, tanimlar }: {
  ilk: Taslak; yazabilir: boolean; kaydedildi: (id: number) => void; tanimlar: readonly MarkalamaTanimi[];
}) {
  const [t, tYaz] = useState<Taslak>(ilk);
  const [secili, seciliYaz] = useState(0);
  const [denetim, denetimYaz] = useState<string | null>(null);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const degistir = (d: Partial<Taslak>) => tYaz((o) => ({ ...o, ...d }));
  const alanDegistir = (i: number, d: Partial<AlanGovdesi>) => tYaz((o) => ({ ...o, alanlar: o.alanlar.map((a, j) => (j === i ? { ...a, ...d } : a)) }));
  const yururlukOnayi = useYururlukOnayi((h) => (h instanceof ApiHatasi ? h.govde : null));
  const kaydet = useMutation({
    mutationFn: async () => {
      const ortak = {
        seriSablonu: t.seriSablonu, sayacKapsami: t.sayacKapsami, baslangicSirasi: sayi(t.baslangicSirasi) ?? 0, dogrulama: t.dogrulama, model: t.model,
        alanlar: t.alanlar,
      };
      if (t.id === null) {
        const govde: TanimEkleGovdesi = {
          ...ortak, malzemeId: t.malzemeId ?? 0, opNo: sayi(t.opNo) ?? 0,
          uretimEmriId: t.emreOzel && t.kaynakEmir !== null ? t.kaynakEmir.id : null, cizimRevizyonKodu: bosOlur(t.cizimRevizyonKodu.trim()),
        };
        return api.post<MarkalamaTanimi>('/markalama/tanimlar/ekle', govde);
      }
      return yururlukOnayi.sor((emirsizOnay) => {
        const govde: TanimKaydetGovdesi = { ...ortak, surum: t.surum ?? 0, ...(emirsizOnay && { emirsizOnay }) };
        return api.post<MarkalamaTanimi>(`/markalama/tanimlar/${t.id}/kaydet`, govde);
      });
    },
    onSuccess: async (kayit) => {
      if (kayit === null) return;
      tYaz(taslakYap(kayit));
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      bildir('tamam', 'Markalama tanımı kaydedildi');
      kaydedildi(kayit.id);
    },
  });
  // Pasif tanım seri vermez ve istasyonda görünmez; listede kalır, geri etkinleştirilebilir.
  const aktiflik = useMutation({
    mutationFn: (aktif: boolean) => yururlukOnayi.sor((emirsizOnay) => {
      const govde: TanimAktiflikGovdesi = { aktif, surum: t.surum ?? 0, ...(emirsizOnay && { emirsizOnay }) };
      return api.post<MarkalamaTanimi>(`/markalama/tanimlar/${t.id}/aktiflik`, govde);
    }),
    onSuccess: async (kayit) => {
      if (kayit === null) return;
      tYaz(taslakYap(kayit));
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      bildir('tamam', kayit.aktif ? 'Tanım etkinleştirildi' : 'Tanım pasif yapıldı');
    },
  });
  const sahneMarkalari = t.alanlar.flatMap((a, i) => (a.yer === null ? [] : [{
    sira: i, yer: a.yer, metin: a.icerik === 'sabit' ? a.sabitMetin ?? '' : t.seriSablonu,
  }]));
  const yerSec = yazabilir && t.alanlar[secili]
    ? (nokta: Vector3, normal: Vector3) => {
      const onceki = t.alanlar[secili]?.yer;
      alanDegistir(secili, { yer: yerOlustur(nokta, normal, onceki?.enMm, onceki?.boyMm, onceki?.aciDerece) });
    }
    : undefined;

  return (
    <div className="tc-mrk-duzen">
      {yururlukOnayi.pencere}
      <Kart
        baslik={t.id === null ? 'Yeni markalama tanımı'
          : `${t.malzemeKodu ?? `#${t.malzemeId}`} · Op ${t.opNo}${t.cizimRevizyonKodu === '' ? '' : ` · Rev ${t.cizimRevizyonKodu}`}${t.emreOzel ? ` · ${t.emirNo ?? ''}` : ''}`}
        simge="tag"
        {...(t.aktif ? {} : { sag: <Rozet ton="pasif">Pasif</Rozet> })}
      >
        <fieldset className="tc-mrk-form" disabled={!yazabilir}>
          {t.id === null && <YeniTanimSecimi t={t} degistir={degistir} tanimlar={tanimlar} />}
          {t.id !== null && <Bolum no={1}>Ne markalanacak?</Bolum>}
          {t.id !== null && (
            <p className="tc-mrk-ipucu">
              {t.cizimRevizyonKodu === '' ? 'Bütün teknik resim revizyonlarında' : <>Teknik resim <b className="mono">Rev {t.cizimRevizyonKodu}</b> için</>}
              {' · '}{t.emreOzel ? <>yalnız <b className="mono">{t.emirNo}</b> emrinde</> : 'bütün emirlerde'} geçer.
            </p>
          )}
          {revizyonUyarisi(t) !== null && <p className="tc-mrk-ipucu" role="status">{revizyonUyarisi(t)}</p>}
          <Bolum no={2}>Seri numarası</Bolum>
          <div className="tc-mrk-izgara">
            <div className="tc-mrk-tam-satir">
              <Girdi etiket="Şablon" className="mono" value={t.seriSablonu} maxLength={60} onChange={(o) => degistir({ seriSablonu: o.target.value })} />
            </div>
            <Secim etiket="Sayaç" secenekler={secenekler(SAYAC_KAPSAMLARI, KAPSAM_ADLARI)} value={t.sayacKapsami} onChange={(o) => degistir({ sayacKapsami: o.target.value as SayacKapsami })} />
            <Girdi etiket="Başlangıç sırası" inputMode="numeric" value={t.baslangicSirasi} onChange={(o) => degistir({ baslangicSirasi: o.target.value })} />
          </div>
          <div className="tc-mrk-parcalar" aria-label="Şablon parçaları">
            {SABLON_PARCALARI.map((p) => (
              <button key={p} type="button" className="tc-mrk-parca" title={SABLON_ACIKLAMALARI[p]} onClick={() => degistir({ seriSablonu: t.seriSablonu + p })}>
                <span className="mono">{p}</span> {SABLON_ACIKLAMALARI[p]}
              </button>
            ))}
          </div>
          {t.id !== null && <Onizleme key={t.surum} tanimId={t.id} />}
          <IsaretKutusu etiket="Markadan sonra okutup doğrula" checked={t.dogrulama} onChange={(o) => degistir({ dogrulama: o.target.checked })} />

          <Bolum no={3}>Markalar</Bolum>
          <div className="tc-mrk-tablo-kap">
            <table className="tc-mrk-tablo">
              <thead>
                <tr>
                  <th scope="col" className="tc-mrk-genis">#</th><th scope="col">Marka</th><th scope="col" className="tc-mrk-genis">İçerik</th>
                  <th scope="col" className="tc-mrk-genis">Yöntem</th><th scope="col" className="tc-mrk-genis">Kod</th>
                  <th scope="col" className="tc-mrk-genis">Yükseklik</th><th scope="col">Yer</th>
                  {yazabilir && <th scope="col"><span className="tc-gizli-etiket">İşlem</span></th>}
                </tr>
              </thead>
              <tbody>
                {t.alanlar.map((a, i) => (
                  <tr key={i} className={i === secili ? 'tc-mrk-tablo-secili' : undefined} onClick={() => seciliYaz(i)}>
                    <td className="tc-mrk-genis"><span className="tc-mrk-sira">{i + 1}</span></td>
                    <td>
                      <button type="button" className="tc-mrk-marka-sec" aria-pressed={i === secili} onClick={(o) => { o.stopPropagation(); seciliYaz(i); }}>
                        {a.ad || 'Adsız'}
                      </button>
                    </td>
                    <td className="tc-mrk-genis">{a.icerik === 'sabit' ? `Sabit${a.sabitMetin ? `: ${a.sabitMetin}` : ''}` : 'Seri no'}</td>
                    <td className="tc-mrk-genis">{YONTEM_ADLARI[a.yontem]}</td>
                    <td className="tc-mrk-genis">{KOD_TURU_ADLARI[a.kodTuru]}</td>
                    <td className="tc-mrk-genis">{a.yaziYuksekligiMm === null ? '—' : `${olcuMetni(a.yaziYuksekligiMm)} mm`}</td>
                    <td>{a.yer === null ? <Rozet ton="uyari">Yer yok</Rozet> : <Rozet ton="tamam">İşaretli</Rozet>}</td>
                    {yazabilir && (
                      <td>
                        <span className="tc-mrk-marka-arac">
                          <Dugme simge="up" aria-label="Yukarı al" disabled={i === 0} onClick={(o) => { o.stopPropagation(); tYaz((d) => { const l = [...d.alanlar]; [l[i - 1], l[i]] = [l[i]!, l[i - 1]!]; return { ...d, alanlar: l }; }); seciliYaz(i - 1); }} />
                          <Dugme simge="trash" aria-label="Markayı sil" disabled={t.alanlar.length === 1} onClick={(o) => { o.stopPropagation(); tYaz((d) => ({ ...d, alanlar: d.alanlar.filter((_, j) => j !== i) })); seciliYaz(0); }} />
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {yazabilir && t.alanlar.length < AZAMI_ALAN && (
            <Dugme simge="plus" onClick={() => { tYaz((o) => ({ ...o, alanlar: [...o.alanlar, yeniAlan(o.alanlar.length)] })); seciliYaz(t.alanlar.length); }}>Marka ekle</Dugme>
          )}
          {t.alanlar[secili] && (
            <AlanFormu key={secili} sira={secili + 1} alan={t.alanlar[secili]} degistir={(d) => alanDegistir(secili, d)} yerKaldir={() => alanDegistir(secili, { yer: null })} />
          )}
          {denetim !== null && <p className="tc-mrk-hata" role="alert">{denetim}</p>}
          {denetim === null && kaydet.isError && <p className="tc-mrk-hata" role="alert">{hataIletisi(kaydet.error, 'Tanım kaydedilemedi')}</p>}
          {aktiflik.isError && <p className="tc-mrk-hata" role="alert">{hataIletisi(aktiflik.error, 'Tanımın durumu değiştirilemedi')}</p>}
        </fieldset>
        {yazabilir && (
          <div className="tc-mrk-arac">
            <Dugme tur="birincil" simge="check" yukleniyor={kaydet.isPending} disabled={t.malzemeId === null} onClick={() => {
              const hata = taslakHatasi({ yeni: t.id === null, opNo: t.opNo, baslangicSirasi: t.baslangicSirasi, alanlar: t.alanlar });
              denetimYaz(hata);
              if (hata === null) kaydet.mutate();
            }}
            >
              Kaydet
            </Dugme>
            {t.id !== null && (
              <Dugme simge={t.aktif ? 'x' : 'check'} yukleniyor={aktiflik.isPending} onClick={() => aktiflik.mutate(!t.aktif)}>
                {t.aktif ? 'Pasif yap' : 'Etkinleştir'}
              </Dugme>
            )}
          </div>
        )}
      </Kart>
      <Kart baslik="3B önizleme" simge="cube">
        {t.malzemeId === null
          ? <DurumKutusu durum="bos" mesaj="Önce malzemeyi seçin." />
          : (
            <ModelPaneli
              malzemeId={t.malzemeId}
              model={t.model}
              {...(yazabilir ? { modelSec: (m: Taslak['model']) => degistir({ model: m }) } : {})}
              markalar={sahneMarkalari}
              secili={secili}
              {...(yerSec ? { yerSec } : {})}
            />
          )}
      </Kart>
    </div>
  );
}

export function Tanimlar() {
  const oturum = useOturum();
  const yazabilir = oturum.data?.islemler.includes('markalama.tanim-yaz') === true;
  const kip = useListeKipi();
  const [secim, secimYaz] = useState<number | 'yeni' | null>(null);
  const [yeni, yeniYaz] = useState<Taslak>(YENI);
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  const liste = useQuery({ queryKey: anahtarlar.tanimlar, queryFn: () => api.get<TanimlarCevabi>('/markalama/tanimlar') });
  // Düzenleyici uzun tablonun altında açılır: açılınca ona kaydırılır ve odak verilir, yoksa düğme bir şey yapmamış görünür.
  const formYeri = useRef<HTMLDivElement>(null);
  const acilan = secim === 'yeni' ? `yeni:${String(yeni.malzemeId)}:${yeni.opNo}` : secim;
  useEffect(() => {
    if (acilan === null || formYeri.current === null) return;
    formYeri.current.scrollIntoView?.({ block: 'start' });
    formYeri.current.focus({ preventScroll: true });
  }, [acilan]);
  const operasyonlar = useQuery({
    queryKey: anahtarlar.istasyonOperasyonlari, queryFn: () => api.get<IstasyonOperasyonlariCevabi>('/markalama/istasyon-operasyonlari'),
  });
  if (liste.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (liste.isError) return <DurumKutusu durum="hata" yenile={() => { void liste.refetch(); }} />;
  const secili = typeof secim === 'number' ? liste.data.tanimlar.find((t) => t.id === secim) : undefined;
  const ops = operasyonlar.data?.operasyonlar ?? [];
  const opBul = new Map(ops.map((o) => [opAnahtari(o.malzemeId, o.opNo), o]));
  const tanimsizlar: Satir[] = ops.filter((o) => o.tanimSayisi === 0).map((op) => ({ tur: 'operasyon', op }));
  const tanimlilar: Satir[] = liste.data.tanimlar.map((t) => ({ tur: 'tanim', t, op: opBul.get(opAnahtari(t.malzemeId, t.opNo)) }));
  const satirlar = suzgec === 'tanimsiz' ? tanimsizlar : suzgec === 'tanimli' ? tanimlilar : [...tanimsizlar, ...tanimlilar];
  const tanimAc = (o: IstasyonOperasyonu) => {
    yeniYaz({ ...YENI, malzemeId: o.malzemeId, malzemeKodu: o.malzemeKodu ?? `#${String(o.malzemeId)}`, opNo: String(o.opNo) });
    secimYaz('yeni');
  };
  return (
    <div className="tc-mrk-sayfa">
      <Kart
        baslik="Markalama tanımları"
        simge="target"
        sag={yazabilir ? <Dugme tur="birincil" simge="plus" onClick={() => { yeniYaz(YENI); secimYaz('yeni'); }}>Yeni tanım</Dugme> : undefined}
      >
        <div className="tc-mrk-liste">
        <Tablo
          etiket="Markalama tanımları"
          kip={kip}
          sutunlar={sutunlar(yazabilir, tanimAc)}
          satirlar={satirlar}
          satirAnahtari={(r) => (r.tur === 'tanim' ? `t${String(r.t.id)}` : `o${opAnahtari(r.op.malzemeId, r.op.opNo)}`)}
          satirSec={(r) => { if (r.tur === 'tanim') secimYaz(r.t.id); else if (yazabilir) tanimAc(r.op); }}
          bosMesaj={suzgec === 'tanimsiz' ? 'Tanımı eksik markalama operasyonu yok' : 'Henüz markalama tanımı yok'}
          arac={{
            suzgec: {
              etiket: 'Tanım durumu', secili: suzgec, sec: (d) => suzgecYaz(d as Suzgec),
              secenekler: SUZGECLER.map((x) => ({
                deger: x.deger, baslik: `${x.baslik} ${String(x.deger === 'tanimsiz' ? tanimsizlar.length : x.deger === 'tanimli' ? tanimlilar.length : tanimsizlar.length + tanimlilar.length)}`,
              })),
            },
          }}
        />
        </div>
        {operasyonlar.isError && <p className="tc-mrk-hata" role="alert">{hataIletisi(operasyonlar.error, 'Markalama istasyonundaki operasyonlar okunamadı')}</p>}
      </Kart>
      <div ref={formYeri} tabIndex={-1} className="tc-mrk-form-yeri">
        {secim === 'yeni' && <Duzenleyici key={`yeni:${String(yeni.malzemeId)}:${yeni.opNo}`} ilk={yeni} yazabilir={yazabilir} kaydedildi={secimYaz} tanimlar={liste.data.tanimlar} />}
        {secili && <Duzenleyici key={secili.id} ilk={taslakYap(secili)} yazabilir={yazabilir} kaydedildi={secimYaz} tanimlar={liste.data.tanimlar} />}
      </div>
    </div>
  );
}
