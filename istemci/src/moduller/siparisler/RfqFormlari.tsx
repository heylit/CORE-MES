import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormSablonIcerigi, FormSablonlariCevabi, FormSorusu, RfqFormTuru } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { Dugme, FormPenceresi, Girdi, Kart, Rozet, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { GonderimHatasi } from './GonderimHatasi.tsx';
import { bosYap, zamanMetni } from './gorunum.ts';
import { EVET_HAYIR, ONERI, RFQ_FORMU, SORU_DURUMU, agirlikliPuan, bolumBasligi, eskiSecenekCevabi } from './rfq-gorunum.ts';
import { FORM_ANAHTARI, rfqFormPdfIndir, rfqFormPdfKaydet } from './rfq-pdf-kaydet.ts';
import { eskiyseYenile } from './yazma.ts';

// 3902: RFQ'nun aşama formları. Sorular Sistem Ayarları > Formlar'daki şablondandır; doldurulmuş form kaydedildiği günkü sorularıyla
// görünür. Yazarken güncel şablon açılır, eski cevaplar aynı anahtarlı soruya taşınır.

export function useRfqFormSablonlari() {
  return useQuery({
    queryKey: anahtarlar.rfqFormSablonlari,
    queryFn: () => api.get<FormSablonlariCevabi>('/siparisler/rfq-form-sablonlari'),
    staleTime: 5 * 60_000,
  });
}

const puanMetni = (p: number): string => p.toFixed(2).replace('.', ',');
const esikMetni = (e: string | null): string => (e === null ? '—' : puanMetni(Number(e)));

function cevapMetni(q: FormSorusu, deger: string | null) {
  if (deger === null) return <span className="tc-sp-soluk">Cevaplanmadı</span>;
  if (q.tip === 'durum') {
    const d = SORU_DURUMU[deger as keyof typeof SORU_DURUMU] as (typeof SORU_DURUMU)[keyof typeof SORU_DURUMU] | undefined;
    return d === undefined ? deger : <Rozet ton={d.ton}>{d.etiket}</Rozet>;
  }
  if (q.tip === 'evet-hayir') return EVET_HAYIR[deger as keyof typeof EVET_HAYIR] ?? deger;
  if (q.tip === 'puan') return `${deger} / 5 · ağırlık ${String(q.agirlik ?? '—')}`;
  return deger;
}

// GO/NO-GO önerisi: "3,80 / 5 · eşik 3,50 · öneri GO". Öneri bağlamaz (3902 madde 5 a).
export function PuanOzeti({ icerik, cevaplar }: { icerik: FormSablonIcerigi; cevaplar: Readonly<Record<string, { deger: string | null } | undefined>> }) {
  const { puan, oneri } = agirlikliPuan(icerik, cevaplar);
  if (puan === null) return <p className="tc-sp-ipucu">Puan verilen kriter yok; öneri hesaplanmadı.</p>;
  return (
    <p className="tc-sp-rfq-puan" role="status">
      <strong>{`Ağırlıklı puan ${puanMetni(puan)} / 5`}</strong>
      <span>{`eşik ${esikMetni(icerik.esik)}`}</span>
      {oneri !== null && <Rozet ton={oneri === 'go' ? 'tamam' : 'hata'}>{`Öneri ${ONERI[oneri]}`}</Rozet>}
      <span className="tc-sp-soluk">Öneri bağlamaz; kararı yetkili verir.</span>
    </p>
  );
}

type Degerler = Record<string, { deger: string; not: string }>;

function ilkDegerler(icerik: FormSablonIcerigi, eski: Readonly<Record<string, { deger: string | null; not: string | null }>>): Degerler {
  return Object.fromEntries(icerik.bolumler.flatMap((b) => b.sorular).map((q) => [q.anahtar, { deger: eskiSecenekCevabi(q, eski[q.anahtar]?.deger ?? null), not: eski[q.anahtar]?.not ?? '' }]));
}

function secenekleri(q: FormSorusu): { deger: string; baslik: string }[] {
  if (q.tip === 'evet-hayir') return [{ deger: 'evet', baslik: 'Evet' }, { deger: 'hayir', baslik: 'Hayır' }];
  if (q.tip === 'durum') return (Object.keys(SORU_DURUMU) as (keyof typeof SORU_DURUMU)[]).map((d) => ({ deger: d, baslik: SORU_DURUMU[d].etiket }));
  if (q.tip === 'puan') return ['1', '2', '3', '4', '5'].map((p) => ({ deger: p, baslik: p }));
  return q.secenekler.map((s) => ({ deger: s, baslik: s }));
}

function FormYazPenceresi({ rfq, tur, icerik, kapat }: { rfq: RfqAyrintisi; tur: RfqFormTuru; icerik: FormSablonIcerigi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ortakDosyalarVar = useYetki().var('sayfa.ortak-dosyalar');
  const eski = rfq.formlar[FORM_ANAHTARI[tur]]?.cevaplar ?? {};
  const form = useForm<Degerler, RfqAyrintisi>({
    ilk: ilkDegerler(icerik, eski),
    dogrula: (): AlanHatalari => ({}),
    hataIletisi: `${RFQ_FORMU[tur].baslik} kaydedilemedi.`,
    kaydet: (d) => api.post<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/${tur}-formu-yaz`, {
      cevaplar: Object.fromEntries(Object.entries(d).map(([a, c]) => [a, { deger: bosYap(c.deger), not: bosYap(c.not) }])),
      surum: rfq.surum,
    }),
    basarili: (cevap) => {
      istemci.setQueryData(anahtarlar.rfq(rfq.id), cevap);
      kapat();
      // PDF form kaydından sonra yazılır; yüklenemese de form kayıtlıdır.
      rfqFormPdfKaydet(cevap, tur, ortakDosyalarVar).then(
        (s) => {
          if (s === 'kaydedildi') {
            void istemci.invalidateQueries({ queryKey: anahtarlar.rfqBelgeleri(rfq.id) });
            bildir('tamam', `${RFQ_FORMU[tur].baslik} kaydedildi; PDF RFQ klasörüne eklendi.`);
          }
          else bildir('bilgi', `${RFQ_FORMU[tur].baslik} kaydedildi. PDF ${s === 'yetki-yok' ? 'klasöre yazma hakkınız olmadığı için' : 'RFQ klasörü bulunamadığı için'} eklenmedi; karttan indirebilirsiniz.`);
        },
        (h: unknown) => { bildir('hata', `${RFQ_FORMU[tur].baslik} kaydedildi ama PDF eklenemedi: ${hataIletisi(h, 'bilinmeyen hata')}`); },
      );
    },
    hatada: (h) => eskiyseYenile(istemci, anahtarlar.rfq(rfq.id), h),
  });
  const d = form.degerler;
  const yaz = (a: string, yama: Partial<{ deger: string; not: string }>) => form.degistir({ [a]: { ...(d[a] ?? { deger: '', not: '' }), ...yama } });
  const hataProp = (yol: string) => (form.hata(yol) === undefined ? {} : { hata: form.hata(yol) });
  const notlu = tur !== 'rfq';
  return (
    <FormPenceresi acik kapat={kapat} baslik={`${rfq.no} ${RFQ_FORMU[tur].baslik.toLocaleLowerCase('tr')}`} form={form} kaydetMetni="Formu kaydet">
      <p className="tc-sp-ipucu">{`${RFQ_FORMU[tur].ipucu}. Parça parça kaydedilir.`}</p>
      {icerik.bolumler.filter((b) => b.sorular.length > 0).map((b) => (
        <fieldset key={b.anahtar} className="tc-sp-rfq-grup">
          <legend>{bolumBasligi(tur, b.anahtar)}</legend>
          {b.sorular.map((q) => (
            <div key={q.anahtar} className={notlu ? 'tc-sp-rfq-satir' : undefined}>
              {q.tip === 'metin'
                ? (
                  <Girdi
                    etiket={q.metin} autoComplete="off" maxLength={500} value={d[q.anahtar]?.deger ?? ''} {...(q.ipucu === null ? {} : { placeholder: q.ipucu })}
                    onChange={(o) => yaz(q.anahtar, { deger: o.target.value })} {...hataProp(`cevaplar.${q.anahtar}.deger`)}
                  />
                )
                : (
                  <Secim
                    etiket={q.metin} bosSecenek="Seçilmedi" secenekler={secenekleri(q)} value={d[q.anahtar]?.deger ?? ''}
                    {...(q.ipucu === null ? {} : { ipucu: q.ipucu })}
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
          ))}
        </fieldset>
      ))}
      {tur === 'go-no-go' && <PuanOzeti icerik={icerik} cevaplar={Object.fromEntries(Object.entries(d).map(([a, c]) => [a, { deger: c.deger || null }]))} />}
      <GonderimHatasi form={form} etiket={() => null} />
    </FormPenceresi>
  );
}

// Aşamanın sekmesindeki form kartı: doldurulmuşsa kaydın kendisi, değilse şablonun soruları "Cevaplanmadı" görünür.
export function RfqFormKarti({ rfq, tur, yazilir }: { rfq: RfqAyrintisi; tur: RfqFormTuru; yazilir: boolean }) {
  const sablonlar = useRfqFormSablonlari();
  const [acik, acikYaz] = useState(false);
  const [pdfHazirlaniyor, pdfHazirlaniyorYaz] = useState(false);
  const { bildir } = useBildirim();
  const pdfIndir = () => {
    pdfHazirlaniyorYaz(true);
    rfqFormPdfIndir(rfq, tur)
      .catch((h: unknown) => { bildir('hata', `PDF hazırlanamadı: ${hataIletisi(h, 'bilinmeyen hata')}`); })
      .finally(() => { pdfHazirlaniyorYaz(false); });
  };
  const kayit = rfq.formlar[FORM_ANAHTARI[tur]];
  const sablon = sablonlar.data?.sablonlar.find((s) => s.tur === tur) ?? null;
  const icerik = kayit?.icerik ?? sablon?.icerik ?? null;
  const cevaplar = kayit?.cevaplar ?? {};
  const bolumler = icerik?.bolumler.filter((b) => b.sorular.length > 0) ?? [];
  const cevapli = bolumler.flatMap((b) => b.sorular).filter((q) => cevaplar[q.anahtar]?.deger != null).length;
  const toplam = bolumler.reduce((t, b) => t + b.sorular.length, 0);
  return (
    <Kart
      baslik={RFQ_FORMU[tur].baslik}
      sag={(kayit !== null || (yazilir && sablon !== null)) && (
        <span className="tc-sp-islemler">
          {kayit !== null && <Dugme simge="download" yukleniyor={pdfHazirlaniyor} onClick={pdfIndir}>PDF indir</Dugme>}
          {yazilir && sablon !== null && <Dugme simge="edit" onClick={() => acikYaz(true)}>{kayit === null ? 'Formu doldur' : 'Formu düzenle'}</Dugme>}
        </span>
      )}
    >
      {icerik === null
        ? <p className="tc-sp-ipucu">{sablonlar.isError ? 'Form şablonu alınamadı.' : 'Form yükleniyor.'}</p>
        : toplam === 0
          ? <p className="tc-sp-ipucu">Şablonda soru yok; Sistem Ayarları &gt; Formlar'da eklenir.</p>
          : (
            <div className="tc-sp-yigin">
              <p className="tc-sp-rfq-ozet">{`${String(cevapli)} / ${String(toplam)} soru cevaplandı`}</p>
              {tur === 'go-no-go' && kayit !== null && <PuanOzeti icerik={kayit.icerik} cevaplar={kayit.cevaplar} />}
              {bolumler.map((b) => (
                <section key={b.anahtar} className="tc-sp-rfq-form-bolum" aria-label={bolumBasligi(tur, b.anahtar)}>
                  <h3>{bolumBasligi(tur, b.anahtar)}</h3>
                  <dl className="tc-sp-rfq-form-liste">
                    {b.sorular.map((q) => (
                      <div key={q.anahtar}>
                        <dt>{q.metin}</dt>
                        <dd>
                          {cevapMetni(q, cevaplar[q.anahtar]?.deger ?? null)}
                          {cevaplar[q.anahtar]?.not != null && <span className="tc-sp-soluk tc-sp-rfq-form-not">{cevaplar[q.anahtar]?.not}</span>}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
              {kayit !== null && <p className="tc-sp-soluk">{`Son yazan ${kayit.yazan ?? '—'} · ${zamanMetni(kayit.zaman)} · şablon sürümü ${String(kayit.sablonSurum)}`}</p>}
            </div>
          )}
      {acik && sablon !== null && <FormYazPenceresi rfq={rfq} tur={tur} icerik={sablon.icerik} kapat={() => acikYaz(false)} />}
    </Kart>
  );
}
