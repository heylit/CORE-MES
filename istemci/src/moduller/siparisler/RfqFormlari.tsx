import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormSablonIcerigi, FormSablonlariCevabi, FormSorusu, RfqFormTuru } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { Dugme, Girdi, Kart, Rozet, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { useAcilisKaydi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { GonderimHatasi } from './GonderimHatasi.tsx';
import { bosYap, zamanMetni } from './gorunum.ts';
import { EVET_HAYIR, PUAN_OLCEGI, RFQ_FORMU, SORU_DURUMU, agirlikMetni, agirlikliPuan, bolumBasligi, eskiSecenekCevabi, gecmisAsamaUyarisi, listeIpucu, puanAdi, puanCumlesi, secimCevabi } from './rfq-gorunum.ts';
import { FORM_ANAHTARI, rfqFormPdfIndir, rfqFormPdfKaydet } from './rfq-pdf-kaydet.ts';
import { eskiyseYenile } from './yazma.ts';
import { YerindeForm } from './YerindeForm.tsx';

// 3902: RFQ'nun aşama formları. Sorular Sistem Ayarları > Formlar'daki şablondandır; doldurulmuş form kaydedildiği günkü sorularıyla
// görünür. Yazarken güncel şablon açılır, eski cevaplar aynı anahtarlı soruya taşınır. 4001-1 a: kart yerinde forma döner, pencere açılmaz.

export function useRfqFormSablonlari() {
  return useQuery({
    queryKey: anahtarlar.rfqFormSablonlari,
    queryFn: () => api.get<FormSablonlariCevabi>('/siparisler/rfq-form-sablonlari'),
    staleTime: 5 * 60_000,
  });
}


export function cevapMetni(q: FormSorusu, deger: string | null) {
  if (deger === null) return <span className="tc-sp-soluk">Cevaplanmadı</span>;
  if (q.tip === 'durum') {
    const d = SORU_DURUMU[deger as keyof typeof SORU_DURUMU] as (typeof SORU_DURUMU)[keyof typeof SORU_DURUMU] | undefined;
    return d === undefined ? deger : <Rozet ton={d.ton}>{d.etiket}</Rozet>;
  }
  if (q.tip === 'evet-hayir') return EVET_HAYIR[deger as keyof typeof EVET_HAYIR] ?? deger;
  if (q.tip === 'puan') return `${deger} / 5${puanAdi(deger) === null ? '' : ` ${puanAdi(deger) ?? ''}`} · ${agirlikMetni(q.agirlik)}`;
  return secimCevabi(q, deger);
}

// 1-5 eksende 0-100 yer (çubuk çizimi).
const eksenYeri = (p: number): number => Math.min(100, Math.max(0, ((p - 1) / 4) * 100));

// GO/NO-GO önerisi (3902 madde 5 a, bağlamaz). 4058 a: tek cümle ve eşik çizgili çubuk; puanın nerede durduğu ve ne demek olduğu yazar.
export function PuanOzeti({ icerik, cevaplar }: { icerik: FormSablonIcerigi; cevaplar: Readonly<Record<string, { deger: string | null } | undefined>> }) {
  const { puan, oneri } = agirlikliPuan(icerik, cevaplar);
  if (puan === null) return <p className="tc-sp-ipucu">Puan verilen kriter yok; öneri hesaplanmadı.</p>;
  const esik = icerik.esik === null ? null : eksenYeri(Number(icerik.esik));
  const yer = eksenYeri(puan);
  return (
    <div className="tc-sp-rfq-puan" role="status">
      <p>
        <strong>{puanCumlesi(puan, icerik.esik, oneri)}</strong>
        {' '}<span className="tc-sp-soluk">Öneri bağlamaz; kararı yetkili verir.</span>
      </p>
      <svg className="tc-sp-rfq-puan-cubuk" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
        {esik === null
          ? <rect className="tc-sp-rfq-puan-bos" x="0" y="3" width="100" height="4" />
          : (
            <>
              <rect className="tc-sp-rfq-puan-alt" x="0" y="3" width={esik} height="4" />
              <rect className="tc-sp-rfq-puan-ust" x={esik} y="3" width={100 - esik} height="4" />
              <rect className="tc-sp-rfq-puan-esik" x={Math.max(0, esik - 0.3)} y="0" width="0.6" height="10" />
            </>
          )}
        <rect className={oneri === 'no-go' ? 'tc-sp-rfq-puan-yer tc-sp-rfq-puan-yer-alt' : 'tc-sp-rfq-puan-yer'} x={Math.min(98.6, Math.max(0, yer - 0.7))} y="1" width="1.4" height="8" />
      </svg>
      <div className="tc-sp-rfq-puan-eksen" aria-hidden="true">
        <span>1 çok zayıf</span>
        <span>5 çok iyi</span>
      </div>
    </div>
  );
}

// 4058 a: puan listeden değil, adı yazan düğmelerden seçilir; ağırlık sözle yazar.
function PuanSecimi({ q, deger, sec, ipucu, hata }: { q: FormSorusu; deger: string; sec: (d: string) => void; ipucu: string | null; hata: string | undefined }) {
  return (
    <div className={`tc-alan${hata === undefined ? '' : ' tc-alan-hatali'}`}>
      <span className="tc-alan-etiket">{q.metin} <Rozet ton="pasif">{agirlikMetni(q.agirlik)}</Rozet></span>
      <div className="tc-sp-rfq-olcek" role="radiogroup" aria-label={q.metin} aria-invalid={hata === undefined ? undefined : true}>
        {(Object.keys(PUAN_OLCEGI) as (keyof typeof PUAN_OLCEGI)[]).map((p) => (
          <button
            key={p} type="button" role="radio" aria-checked={deger === p} aria-label={`${p} ${PUAN_OLCEGI[p]}`}
            className={deger === p ? 'tc-sp-rfq-olcek-dugme tc-sp-rfq-olcek-secili' : 'tc-sp-rfq-olcek-dugme'}
            onClick={() => sec(deger === p ? '' : p)}
          >
            <b>{p}</b><small>{PUAN_OLCEGI[p]}</small>
          </button>
        ))}
      </div>
      {(hata ?? ipucu) !== null && <p className="tc-alan-alt" role={hata === undefined ? undefined : 'alert'}>{hata ?? ipucu}</p>}
    </div>
  );
}

export type FormDegerleri = Record<string, { deger: string; not: string }>;
type EskiCevaplar = Readonly<Record<string, { deger: string | null; not: string | null }>>;

// Yazarken güncel şablon açılır; eski cevap aynı anahtarlı soruya taşınır. Cevapsız soruya öneri varsa (4001-4 a) öneriyle açılır.
export function formIlkDegerleri(icerik: FormSablonIcerigi, eski: EskiCevaplar, oneriler: Readonly<Record<string, string>> = {}): FormDegerleri {
  return Object.fromEntries(icerik.bolumler.flatMap((b) => b.sorular).map((q) => {
    const kayitli = eskiSecenekCevabi(q, eski[q.anahtar]?.deger ?? null);
    return [q.anahtar, { deger: kayitli === '' ? (oneriler[q.anahtar] ?? '') : kayitli, not: eski[q.anahtar]?.not ?? '' }];
  }));
}

export const formCevaplari = (d: FormDegerleri) =>
  Object.fromEntries(Object.entries(d).map(([a, c]) => [a, { deger: bosYap(c.deger), not: bosYap(c.not) }]));

function secenekleri(q: FormSorusu): { deger: string; baslik: string }[] {
  if (q.tip === 'evet-hayir') return [{ deger: 'evet', baslik: 'Evet' }, { deger: 'hayir', baslik: 'Hayır' }];
  if (q.tip === 'durum') return (Object.keys(SORU_DURUMU) as (keyof typeof SORU_DURUMU)[]).map((d) => ({ deger: d, baslik: SORU_DURUMU[d].etiket }));
  if (q.tip === 'puan') return ['1', '2', '3', '4', '5'].map((p) => ({ deger: p, baslik: p }));
  return q.secenekler.map((s) => ({ deger: s, baslik: s }));
}

// Bir sorunun alanları: cevap ve (RFQ formu dışında) not. Öneri ipucu yalnız cevap öneriyle aynıyken görünür.
export function SoruAlanlari({ q, d, yaz, hata, notlu, oneri }: {
  q: FormSorusu; d: FormDegerleri; yaz: (a: string, yama: Partial<{ deger: string; not: string }>) => void; hata: (yol: string) => string | undefined;
  notlu: boolean; oneri?: string | undefined;
}) {
  const hataProp = (yol: string) => (hata(yol) === undefined ? {} : { hata: hata(yol) });
  const deger = d[q.anahtar]?.deger ?? '';
  const ipucu = oneri !== undefined && oneri === deger ? `Önerilen: ${oneri}${q.tip === 'puan' ? ' / 5' : ''} (değiştirebilirsiniz)` : q.ipucu;
  return (
    <div className={notlu ? 'tc-sp-rfq-satir' : undefined}>
      {q.tip === 'puan'
        ? <PuanSecimi q={q} deger={deger} sec={(v) => yaz(q.anahtar, { deger: v })} ipucu={ipucu} hata={hata(`cevaplar.${q.anahtar}.deger`)} />
        : q.tip === 'metin'
        ? (
          <Girdi
            etiket={q.metin} autoComplete="off" maxLength={500} value={deger} {...(q.ipucu === null ? {} : { placeholder: q.ipucu })}
            onChange={(o) => yaz(q.anahtar, { deger: o.target.value })} {...hataProp(`cevaplar.${q.anahtar}.deger`)}
          />
        )
        : (
          <Secim
            etiket={q.metin} bosSecenek="Seçilmedi" secenekler={secenekleri(q)} value={deger}
            {...(ipucu === null ? {} : { ipucu })}
            onChange={(o) => yaz(q.anahtar, { deger: o.target.value })} {...hataProp(`cevaplar.${q.anahtar}.deger`)}
          />
        )}
      {notlu && (
        <Girdi
          etiket={`${q.metin} notu`} autoComplete="off" maxLength={500} value={d[q.anahtar]?.not ?? ''}
          onChange={(o) => yaz(q.anahtar, { not: o.target.value })} {...hataProp(`cevaplar.${q.anahtar}.not`)}
        />
      )}
    </div>
  );
}

// Form kaydından sonra PDF RFQ klasörüne yazılır; yüklenemese de form kayıtlıdır.
export function useFormPdfKaydi() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ortakDosyalarVar = useYetki().var('sayfa.ortak-dosyalar');
  return (cevap: RfqAyrintisi, tur: RfqFormTuru) => {
    rfqFormPdfKaydet(cevap, tur, ortakDosyalarVar).then(
      (s) => {
        if (s === 'kaydedildi') {
          void istemci.invalidateQueries({ queryKey: anahtarlar.rfqBelgeleri(cevap.id) });
          bildir('tamam', `${RFQ_FORMU[tur].baslik} kaydedildi; PDF RFQ klasörüne eklendi.`);
        }
        else bildir('bilgi', `${RFQ_FORMU[tur].baslik} kaydedildi. PDF ${s === 'yetki-yok' ? 'klasöre yazma hakkınız olmadığı için' : 'RFQ klasörü bulunamadığı için'} eklenmedi; karttan indirebilirsiniz.`);
      },
      (h: unknown) => { bildir('hata', `${RFQ_FORMU[tur].baslik} kaydedildi ama PDF eklenemedi: ${hataIletisi(h, 'bilinmeyen hata')}`); },
    );
  };
}

// 4001-1 a: RFQ formu kartın içinde yerinde doldurulur.
function FormYazAlani({ rfq: canli, tur, icerik, kapat, yenile }: {
  rfq: RfqAyrintisi; tur: RfqFormTuru; icerik: FormSablonIcerigi; kapat: () => void; yenile: () => void;
}) {
  const { kayit: rfq, yeni } = useAcilisKaydi(canli);
  const istemci = useQueryClient();
  const pdfKaydet = useFormPdfKaydi();
  const form = useForm<FormDegerleri, RfqAyrintisi>({
    ilk: formIlkDegerleri(icerik, rfq.formlar[FORM_ANAHTARI[tur]]?.cevaplar ?? {}),
    dogrula: (): AlanHatalari => ({}),
    hataIletisi: `${RFQ_FORMU[tur].baslik} kaydedilemedi.`,
    kaydet: (d) => api.post<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/${tur}-formu-yaz`, { cevaplar: formCevaplari(d), surum: rfq.surum }),
    basarili: (cevap) => { istemci.setQueryData(anahtarlar.rfq(rfq.id), cevap); kapat(); pdfKaydet(cevap, tur); },
    hatada: (h) => eskiyseYenile(istemci, anahtarlar.rfq(rfq.id), h),
  });
  const d = form.degerler;
  const yaz = (a: string, yama: Partial<{ deger: string; not: string }>) => form.degistir({ [a]: { ...(d[a] ?? { deger: '', not: '' }), ...yama } });
  return (
    <YerindeForm baslik={RFQ_FORMU[tur].baslik} form={form} vazgec={kapat} kaydetMetni="Formu kaydet" uyari={gecmisAsamaUyarisi(rfq, tur)} yenile={yeni ? yenile : undefined}>
      <p className="tc-sp-ipucu">{`${RFQ_FORMU[tur].ipucu}. Parça parça kaydedilir.`}</p>
      {icerik.bolumler.filter((b) => b.sorular.length > 0).map((b) => (
        <fieldset key={b.anahtar} className="tc-sp-rfq-grup">
          <legend>{bolumBasligi(tur, b.anahtar)}</legend>
          {b.sorular.map((q) => <SoruAlanlari key={q.anahtar} q={q} d={d} yaz={yaz} hata={form.hata} notlu={tur !== 'rfq'} />)}
        </fieldset>
      ))}
      <GonderimHatasi form={form} etiket={() => null} />
    </YerindeForm>
  );
}

// Bölüm bölüm soru ve cevaplar (okuma görünümü); ön teknik ve GO/NO-GO kartları da kullanır.
export function FormCevapListesi({ bolumler, cevaplar, baslik }: {
  bolumler: FormSablonIcerigi['bolumler']; cevaplar: EskiCevaplar; baslik: (anahtar: string) => string;
}) {
  return (
    <>
      {bolumler.filter((b) => b.sorular.length > 0).map((b) => (
        <section key={b.anahtar} className="tc-sp-rfq-form-bolum" aria-label={baslik(b.anahtar)}>
          <h3>{baslik(b.anahtar)}</h3>
          <dl className="tc-sp-rfq-form-liste">
            {b.sorular.map((q) => (
              <div key={q.anahtar}>
                <dt>{q.metin}{listeIpucu(q) !== null && <small className="tc-sp-soluk tc-sp-rfq-form-ipucu">{listeIpucu(q)}</small>}</dt>
                <dd>
                  {cevapMetni(q, cevaplar[q.anahtar]?.deger ?? null)}
                  {cevaplar[q.anahtar]?.not != null && <span className="tc-sp-soluk tc-sp-rfq-form-not">{cevaplar[q.anahtar]?.not}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}

export function useFormPdfIndir(rfq: RfqAyrintisi, tur: RfqFormTuru) {
  const [hazirlaniyor, hazirlaniyorYaz] = useState(false);
  const { bildir } = useBildirim();
  const indir = () => {
    hazirlaniyorYaz(true);
    rfqFormPdfIndir(rfq, tur)
      .catch((h: unknown) => { bildir('hata', `PDF hazırlanamadı: ${hataIletisi(h, 'bilinmeyen hata')}`); })
      .finally(() => { hazirlaniyorYaz(false); });
  };
  return { indir, hazirlaniyor };
}

// Aşamanın sekmesindeki form kartı: doldurulmuşsa kaydın kendisi, değilse şablonun soruları "Cevaplanmadı" görünür.
// `duzenle` sayfanın tek düzenleme yerini tutar (4001-1 a: aynı anda tek kart düzenlenir).
export function RfqFormKarti({ rfq, tur, yazilir, duzenle }: {
  rfq: RfqAyrintisi; tur: RfqFormTuru; yazilir: boolean; duzenle: { acik: boolean; ac: (() => void) | null; kapat: () => void };
}) {
  const sablonlar = useRfqFormSablonlari();
  const pdf = useFormPdfIndir(rfq, tur);
  const [yenileme, yenilemeYaz] = useState(0);
  const kayit = rfq.formlar[FORM_ANAHTARI[tur]];
  const sablon = sablonlar.data?.sablonlar.find((s) => s.tur === tur) ?? null;
  const icerik = kayit?.icerik ?? sablon?.icerik ?? null;
  const cevaplar = kayit?.cevaplar ?? {};
  const bolumler = icerik?.bolumler.filter((b) => b.sorular.length > 0) ?? [];
  const cevapli = bolumler.flatMap((b) => b.sorular).filter((q) => cevaplar[q.anahtar]?.deger != null).length;
  const toplam = bolumler.reduce((t, b) => t + b.sorular.length, 0);
  const ac = duzenle.ac;
  return (
    <Kart
      baslik={RFQ_FORMU[tur].baslik}
      sag={!duzenle.acik && (kayit !== null || (yazilir && sablon !== null)) && (
        <span className="tc-sp-islemler">
          {kayit !== null && <Dugme simge="download" yukleniyor={pdf.hazirlaniyor} onClick={pdf.indir}>PDF indir</Dugme>}
          {yazilir && sablon !== null && <Dugme simge="edit" disabled={ac === null} onClick={() => ac?.()}>{kayit === null ? 'Formu doldur' : 'Formu düzenle'}</Dugme>}
        </span>
      )}
    >
      {duzenle.acik && sablon !== null
        ? <FormYazAlani key={yenileme} rfq={rfq} tur={tur} icerik={sablon.icerik} kapat={duzenle.kapat} yenile={() => { yenilemeYaz((n) => n + 1); }} />
        : icerik === null
          ? <p className="tc-sp-ipucu">{sablonlar.isError ? 'Form şablonu alınamadı.' : 'Form yükleniyor.'}</p>
          : toplam === 0
            ? <p className="tc-sp-ipucu">Şablonda soru yok; Sistem Ayarları &gt; Belge ve numaralar &gt; RFQ formları konusunda eklenir.</p>
            : (
              <div className="tc-sp-yigin">
                <p className="tc-sp-rfq-ozet">{`${String(cevapli)} / ${String(toplam)} soru cevaplandı`}</p>
                {tur === 'go-no-go' && kayit !== null && <PuanOzeti icerik={kayit.icerik} cevaplar={kayit.cevaplar} />}
                <FormCevapListesi bolumler={bolumler} cevaplar={cevaplar} baslik={(a) => bolumBasligi(tur, a)} />
                {kayit !== null && <p className="tc-sp-soluk">{`Son yazan ${kayit.yazan ?? '—'} · ${zamanMetni(kayit.zaman)} · şablon sürümü ${String(kayit.sablonSurum)}`}</p>}
              </div>
            )}
    </Kart>
  );
}
