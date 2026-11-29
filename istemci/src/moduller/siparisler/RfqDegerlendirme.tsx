import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { DegerlendirmeBasligi, NoGoNedeni, RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { CokSatir, Dugme, FormPenceresi, GrupluSecim, Girdi, Kart, OnayPenceresi, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import { GonderimHatasi } from './GonderimHatasi.tsx';
import { bosYap, girdiMetni, miktarMetni, sayiGirdisi, zamanMetni } from './gorunum.ts';
import { BASLIK_DURUMU, BASLIK_ETIKETLERI, DEGERLENDIRME_BASLIKLARI, NO_GO_NEDENI, NO_GO_NEDENLERI, ONERI, YAPILABILIRLIK, onTeknikUyarilari } from './rfq-gorunum.ts';
import { PuanOzeti, useRfqFormSablonlari } from './RfqFormlari.tsx';
import { eskiyseYenile, surumCakismasiMi, useRfqDegerlendirir, useRfqKararVerir, yazmaIletisi } from './yazma.ts';

// 3829 dilim 3: ön teknik değerlendirme (altı başlık, kalem kalem yapılabilirlik, tahmini süre, öneri) ve GO / NO-GO kararı.
// Değerlendirme yan pencerede parça parça kaydedilir; "bitir" sunucuda eksiksizliği denetler. Karar bölümü değerlendirme bitince açılır.

type Kalem = RfqAyrintisi['kalemler'][number];

function useYerlestir(rfq: RfqAyrintisi) {
  const istemci = useQueryClient();
  return (cevap: RfqAyrintisi) => {
    istemci.setQueryData(anahtarlar.rfq(rfq.id), cevap);
    void istemci.invalidateQueries({ queryKey: anahtarlar.rfqListeleri });
  };
}

// Gövdesi yalnız sürüm olan geçiş (gönder, bitir, devam): onay penceresi, hata pencerede.
export function GecisPenceresi({ rfq, ad, baslik, govde, dugme, basari, kapat, uyarilar = [] }: {
  rfq: RfqAyrintisi; ad: 'degerlendirmeye-gonder' | 'degerlendirmeyi-bitir' | 'devam-et'; baslik: string; govde: string; dugme: string; basari: string; kapat: () => void;
  uyarilar?: readonly string[];
}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yerlestir = useYerlestir(rfq);
  const [hata, hataYaz] = useState<string | null>(null);
  const gonder = useMutation({
    mutationFn: () => api.post<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/${ad}`, { surum: rfq.surum }),
    onSuccess: (cevap) => { yerlestir(cevap); bildir('tamam', `${cevap.no}: ${basari}`); kapat(); },
    onError: (h) => {
      hataYaz(yazmaIletisi(h, 'İşlem yapılamadı.'));
      if (surumCakismasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.rfq(rfq.id) });
    },
  });
  return (
    <OnayPenceresi acik baslik={baslik} onayMetni={dugme} yukleniyor={gonder.isPending} vazgec={kapat} onayla={() => gonder.mutate()}>
      <div className="tc-sp-yigin">
        <p>{govde}</p>
        {uyarilar.length > 0 && (
          <div className="tc-sp-bildirim tc-sp-rfq-uyari" role="status">
            <strong>Uyarı (bitirmeyi engellemez)</strong>
            <ul>{uyarilar.map((u) => <li key={u}>{u}</li>)}</ul>
          </div>
        )}
        {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
      </div>
    </OnayPenceresi>
  );
}

// ---- Değerlendirme ----

interface DegerlendirmeDegerleri {
  basliklar: Record<DegerlendirmeBasligi, { durum: string; not: string }>;
  kalemler: { id: number; sira: number; tanim: string; yapilabilirlik: string; not: string }[];
  cevrimDk: string;
  hazirlikDk: string;
  oneri: string;
  acikSorular: string;
}

function ilkDegerlendirme(rfq: RfqAyrintisi): DegerlendirmeDegerleri {
  const d = rfq.degerlendirme;
  return {
    basliklar: Object.fromEntries(DEGERLENDIRME_BASLIKLARI.map((b) => [b, { durum: d?.basliklar[b].durum ?? '', not: d?.basliklar[b].not ?? '' }])) as DegerlendirmeDegerleri['basliklar'],
    kalemler: rfq.kalemler.map((k) => ({ id: k.id, sira: k.sira, tanim: k.tanim, yapilabilirlik: k.yapilabilirlik ?? '', not: k.degerlendirmeNotu ?? '' })),
    cevrimDk: d?.cevrimDk == null ? '' : girdiMetni(d.cevrimDk),
    hazirlikDk: d?.hazirlikDk == null ? '' : girdiMetni(d.hazirlikDk),
    oneri: d?.oneri ?? '',
    acikSorular: d?.acikSorular ?? '',
  };
}

const bosNull = <T extends string>(m: string): T | null => (m === '' ? null : (m as T));

const DURUM_SECENEKLERI = (Object.keys(BASLIK_DURUMU) as (keyof typeof BASLIK_DURUMU)[]).map((d) => ({ deger: d, baslik: BASLIK_DURUMU[d].etiket }));
const YAPILABILIRLIK_SECENEKLERI = (Object.keys(YAPILABILIRLIK) as (keyof typeof YAPILABILIRLIK)[]).map((d) => ({ deger: d, baslik: YAPILABILIRLIK[d].etiket }));
const ONERI_SECENEKLERI = (Object.keys(ONERI) as (keyof typeof ONERI)[]).map((d) => ({ deger: d, baslik: ONERI[d] }));

const kalemEtiketi = (yol: string): string | null => {
  const k = /^kalemler\.(\d+)\./.exec(yol)?.[1];
  if (k !== undefined) return `Kalem ${String(Number(k) + 1)}`;
  const b = /^basliklar\.([a-z]+)\./.exec(yol)?.[1] as DegerlendirmeBasligi | undefined;
  return b === undefined ? null : BASLIK_ETIKETLERI[b].baslik;
};

function DegerlendirmePenceresi({ rfq, kapat }: { rfq: RfqAyrintisi; kapat: () => void }) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const yerlestir = useYerlestir(rfq);
  const form = useForm<DegerlendirmeDegerleri, RfqAyrintisi>({
    ilk: ilkDegerlendirme(rfq),
    dogrula: (d): AlanHatalari => {
      const h: AlanHatalari = {};
      if (d.cevrimDk.trim() !== '' && !/^\d{1,8}([.,]\d{1,2})?$/.test(d.cevrimDk.trim())) h['cevrimDk'] = 'Dakika: en çok 2 ondalık.';
      if (d.hazirlikDk.trim() !== '' && !/^\d{1,8}([.,]\d{1,2})?$/.test(d.hazirlikDk.trim())) h['hazirlikDk'] = 'Dakika: en çok 2 ondalık.';
      return h;
    },
    hataIletisi: 'Değerlendirme kaydedilemedi.',
    kaydet: (d) => api.post<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/degerlendirme-yaz`, {
      basliklar: Object.fromEntries(DEGERLENDIRME_BASLIKLARI.map((b) => [b, { durum: bosNull(d.basliklar[b].durum), not: bosYap(d.basliklar[b].not) }])),
      kalemler: d.kalemler.map((k) => ({ id: k.id, yapilabilirlik: bosNull(k.yapilabilirlik), not: bosYap(k.not) })),
      cevrimDk: d.cevrimDk.trim() === '' ? null : sayiGirdisi(d.cevrimDk),
      hazirlikDk: d.hazirlikDk.trim() === '' ? null : sayiGirdisi(d.hazirlikDk),
      oneri: bosNull(d.oneri),
      acikSorular: bosYap(d.acikSorular),
      surum: rfq.surum,
    }),
    basarili: (cevap) => { yerlestir(cevap); bildir('tamam', 'Değerlendirme kaydedildi.'); kapat(); },
    hatada: (h) => eskiyseYenile(istemci, anahtarlar.rfq(rfq.id), h),
  });
  const d = form.degerler;
  const baslikYaz = (b: DegerlendirmeBasligi, yama: Partial<{ durum: string; not: string }>) =>
    form.degistir({ basliklar: { ...d.basliklar, [b]: { ...d.basliklar[b], ...yama } } });
  const kalemYaz = (i: number, yama: Partial<{ yapilabilirlik: string; not: string }>) =>
    form.degistir({ kalemler: d.kalemler.map((k, j) => (j === i ? { ...k, ...yama } : k)) });
  const hataProp = (yol: string) => (form.hata(yol) === undefined ? {} : { hata: form.hata(yol) });

  return (
    <FormPenceresi acik kapat={kapat} baslik={`${rfq.no} ön teknik değerlendirme`} form={form} kaydetMetni="Değerlendirmeyi kaydet">
      <p className="tc-sp-ipucu">Parça parça kaydedilir. Bitirmek için altı başlık ve her kalem işaretli olmalı; Risk, Engel, şartlı ve yapılamaz not ister.</p>
      <fieldset className="tc-sp-rfq-grup">
        <legend>Başlıklar</legend>
        {DEGERLENDIRME_BASLIKLARI.map((b) => (
          <div key={b} className="tc-sp-rfq-satir">
            <Secim
              etiket={BASLIK_ETIKETLERI[b].baslik} ipucu={BASLIK_ETIKETLERI[b].ipucu} bosSecenek="Seçilmedi" secenekler={DURUM_SECENEKLERI}
              value={d.basliklar[b].durum} onChange={(o) => baslikYaz(b, { durum: o.target.value })} {...hataProp(`basliklar.${b}.durum`)}
            />
            <Girdi
              etiket={`${BASLIK_ETIKETLERI[b].baslik} notu`} autoComplete="off" maxLength={500} value={d.basliklar[b].not}
              onChange={(o) => baslikYaz(b, { not: o.target.value })} {...hataProp(`basliklar.${b}.not`)}
            />
          </div>
        ))}
      </fieldset>
      <fieldset className="tc-sp-rfq-grup">
        <legend>Kalemler</legend>
        {d.kalemler.map((k, i) => (
          <div key={k.id} className="tc-sp-rfq-satir">
            <Secim
              etiket={`Kalem ${String(k.sira)}: ${k.tanim}`} bosSecenek="Seçilmedi" secenekler={YAPILABILIRLIK_SECENEKLERI}
              value={k.yapilabilirlik} onChange={(o) => kalemYaz(i, { yapilabilirlik: o.target.value })} {...hataProp(`kalemler.${i}.yapilabilirlik`)}
            />
            <Girdi
              etiket={`Kalem ${String(k.sira)} notu`} autoComplete="off" maxLength={500} value={k.not}
              onChange={(o) => kalemYaz(i, { not: o.target.value })} {...hataProp(`kalemler.${i}.not`)}
            />
          </div>
        ))}
      </fieldset>
      <fieldset className="tc-sp-rfq-grup">
        <legend>Genel</legend>
        <div className="tc-sp-rfq-satir">
          <Girdi etiket="Tahmini çevrim (dk/parça)" inputMode="decimal" autoComplete="off" {...form.alan('cevrimDk')} />
          <Girdi etiket="Tahmini hazırlık (dk)" inputMode="decimal" autoComplete="off" {...form.alan('hazirlikDk')} />
        </div>
        <Secim etiket="Öneri" bosSecenek="Seçilmedi" secenekler={ONERI_SECENEKLERI} {...form.alan('oneri')} />
        <CokSatir etiket="Müşteriye açık sorular" maxLength={2000} placeholder="Teklif öncesi müşteriye sorulacaklar" {...form.alan('acikSorular')} />
      </fieldset>
      <GonderimHatasi form={form} etiket={kalemEtiketi} />
    </FormPenceresi>
  );
}

// Bitir düğmesinin pasif nedeni: seçilmemiş başlık, kalem ve öneri ile eksik notlar, adlarıyla (sunucu aynı kuralı yeniden denetler).
export function degerlendirmeEksikleri(rfq: RfqAyrintisi): string[] {
  const d = rfq.degerlendirme;
  const eksik: string[] = [];
  for (const b of DEGERLENDIRME_BASLIKLARI) {
    const x = d?.basliklar[b];
    if (x?.durum == null) eksik.push(`${BASLIK_ETIKETLERI[b].baslik} seçilmedi`);
    else if (x.durum !== 'uygun' && x.not == null) eksik.push(`${BASLIK_ETIKETLERI[b].baslik} notu`);
  }
  for (const k of rfq.kalemler) {
    if (k.yapilabilirlik === null) eksik.push(`Kalem ${String(k.sira)} seçilmedi`);
    else if (k.yapilabilirlik !== 'yapilabilir' && k.degerlendirmeNotu === null) eksik.push(`Kalem ${String(k.sira)} notu`);
  }
  if (d?.oneri == null) eksik.push('Öneri seçilmedi');
  return eksik;
}

// Kart başlığının altındaki tek satır: kaç başlık uygun, riskli, engelli.
export function degerlendirmeOzeti(rfq: RfqAyrintisi): string | null {
  const d = rfq.degerlendirme;
  if (d === null) return null;
  const say = (x: 'uygun' | 'risk' | 'engel') => DEGERLENDIRME_BASLIKLARI.filter((b) => d.basliklar[b].durum === x).length;
  return `${String(say('uygun'))} uygun · ${String(say('risk'))} risk · ${String(say('engel'))} engel`;
}

const engelliBasliklar = (rfq: RfqAyrintisi): string[] =>
  DEGERLENDIRME_BASLIKLARI.filter((b) => rfq.degerlendirme?.basliklar[b].durum === 'engel').map((b) => BASLIK_ETIKETLERI[b].baslik);

function baslikSutunlari(rfq: RfqAyrintisi): Sutun<DegerlendirmeBasligi>[] {
  return [
    { anahtar: 'baslik', baslik: 'Başlık', hucre: (b) => BASLIK_ETIKETLERI[b].baslik },
    {
      anahtar: 'durum', baslik: 'Sonuç', kirilmaz: true,
      hucre: (b) => { const x = rfq.degerlendirme?.basliklar[b].durum ?? null; return x === null ? '—' : <Rozet ton={BASLIK_DURUMU[x].ton}>{BASLIK_DURUMU[x].etiket}</Rozet>; },
      csv: (b) => { const x = rfq.degerlendirme?.basliklar[b].durum ?? null; return x === null ? '' : BASLIK_DURUMU[x].etiket; },
    },
    { anahtar: 'not', baslik: 'Not', hucre: (b) => rfq.degerlendirme?.basliklar[b].not ?? '—' },
  ];
}

const KALEM_SUTUNLARI: Sutun<Kalem>[] = [
  { anahtar: 'sira', baslik: '#', kirilmaz: true, hucre: (k) => String(k.sira) },
  {
    anahtar: 'tanim', baslik: 'Kalem',
    hucre: (k) => <span className="tc-sp-ad"><strong>{k.tanim}</strong>{k.malzemeKodu !== null && <span className="tc-sp-soluk mono">{k.malzemeKodu}</span>}</span>,
    csv: (k) => (k.malzemeKodu === null ? k.tanim : `${k.malzemeKodu} · ${k.tanim}`),
  },
  { anahtar: 'miktar', baslik: 'Miktar', kirilmaz: true, hucre: (k) => `${miktarMetni(k.miktar)}${k.birim === null ? '' : ` ${k.birim}`}` },
  {
    anahtar: 'yapilabilirlik', baslik: 'Sonuç', kirilmaz: true,
    hucre: (k) => (k.yapilabilirlik === null ? 'Bekliyor' : <Rozet ton={YAPILABILIRLIK[k.yapilabilirlik].ton}>{YAPILABILIRLIK[k.yapilabilirlik].etiket}</Rozet>),
    csv: (k) => (k.yapilabilirlik === null ? 'Bekliyor' : YAPILABILIRLIK[k.yapilabilirlik].etiket),
  },
  { anahtar: 'not', baslik: 'Not', hucre: (k) => k.degerlendirmeNotu ?? '—' },
];

export function DegerlendirmeKarti({ rfq }: { rfq: RfqAyrintisi }) {
  const degerlendirir = useRfqDegerlendirir();
  const onTeknikSablonu = useRfqFormSablonlari().data?.sablonlar.find((s) => s.tur === 'on-teknik');
  const [pencere, pencereYaz] = useState<'yaz' | 'bitir' | null>(null);
  const d = rfq.degerlendirme;
  const yazilir = degerlendirir && rfq.durum === 'degerlendirmede';
  const eksik = degerlendirmeEksikleri(rfq);
  const ozet = degerlendirmeOzeti(rfq);
  return (
    <Kart
      baslik="Ön teknik değerlendirme"
      sag={yazilir && (
        <span className="tc-sp-islemler">
          <Dugme simge="edit" onClick={() => pencereYaz('yaz')}>{d === null ? 'Değerlendir' : 'Düzenle'}</Dugme>
          <Dugme tur="birincil" simge="check" disabled={eksik.length > 0} onClick={() => pencereYaz('bitir')}>Değerlendirmeyi bitir</Dugme>
        </span>
      )}
    >
      {ozet !== null && <p className="tc-sp-rfq-ozet">{ozet}</p>}
      {yazilir && eksik.length > 0 && <p className="tc-sp-ipucu">{`Bitirmek için eksik: ${eksik.join(', ')}.`}</p>}
      {rfq.durum === 'taslak'
        ? <p className="tc-sp-ipucu">RFQ değerlendirmeye gönderilince açılır.</p>
        : (
          <div className="tc-sp-yigin">
            <Tablo etiket="Değerlendirme başlıkları" sutunlar={baslikSutunlari(rfq)} satirlar={DEGERLENDIRME_BASLIKLARI} satirAnahtari={(b) => b} bosMesaj="Başlık yok." />
            <Tablo etiket="Kalem değerlendirmesi" sutunlar={KALEM_SUTUNLARI} satirlar={rfq.kalemler} satirAnahtari={(k) => k.id} bosMesaj="Kalem yok." />
            <dl className="tc-sp-rfq-bilgi">
              <div><dt>Tahmini çevrim</dt><dd>{d?.cevrimDk == null ? '—' : `${miktarMetni(d.cevrimDk)} dk/parça`}</dd></div>
              <div><dt>Tahmini hazırlık</dt><dd>{d?.hazirlikDk == null ? '—' : `${miktarMetni(d.hazirlikDk)} dk`}</dd></div>
              <div><dt>Öneri</dt><dd>{d?.oneri == null ? '—' : ONERI[d.oneri]}</dd></div>
            </dl>
            {d?.acikSorular != null && <p className="tc-sp-rfq-aciklama"><strong>Müşteriye açık sorular: </strong>{d.acikSorular}</p>}
            {d !== null && <p className="tc-sp-soluk">{`Son yazan ${d.yazan ?? '—'} · ${zamanMetni(d.guncelleme)}`}</p>}
          </div>
        )}
      {pencere === 'yaz' && <DegerlendirmePenceresi rfq={rfq} kapat={() => pencereYaz(null)} />}
      {pencere === 'bitir' && (
        <GecisPenceresi
          rfq={rfq} ad="degerlendirmeyi-bitir" baslik="Değerlendirmeyi bitir" dugme="Bitir ve karara gönder" basari="değerlendirme bitti, karar bekliyor."
          uyarilar={onTeknikUyarilari(rfq.formlar.onTeknik, onTeknikSablonu?.icerik.bolumler.some((b) => b.sorular.length > 0) ?? false, rfq.degerlendirme?.basliklar ?? null)}
          govde={`${rfq.no} karara gider; değerlendirme bundan sonra değişmez. Düzeltme gerekirse karar yetkilisi NO-GO verip yeniden değerlendirmeye açar.`} kapat={() => pencereYaz(null)}
        />
      )}
    </Kart>
  );
}

// ---- Karar ----

interface KararDegerleri { karar: 'go' | 'no-go' | ''; neden: NoGoNedeni | ''; aciklama: string }

function KararPenceresi({ rfq, kapat }: { rfq: RfqAyrintisi; kapat: () => void }) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const yerlestir = useYerlestir(rfq);
  const engeller = engelliBasliklar(rfq);
  const engelVar = engeller.length > 0;
  const form = useForm<KararDegerleri, RfqAyrintisi>({
    ilk: { karar: '', neden: '', aciklama: '' },
    dogrula: (d): AlanHatalari => {
      const h: AlanHatalari = {};
      if (d.karar === '') h['karar'] = 'GO ya da NO-GO seçin.';
      if (d.karar === 'no-go' && d.neden === '') h['neden'] = 'NO-GO nedeni seçin.';
      if ((d.neden === 'diger' || (d.karar === 'go' && engelVar)) && d.aciklama.trim() === '') h['aciklama'] = 'Gerekçe zorunlu.';
      return h;
    },
    hataIletisi: 'Karar verilemedi.',
    kaydet: (d) => api.post<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/karar`, {
      karar: d.karar, neden: d.karar === 'no-go' && d.neden !== '' ? d.neden : null, aciklama: bosYap(d.aciklama), surum: rfq.surum,
    }),
    basarili: (cevap) => { yerlestir(cevap); bildir('tamam', `${cevap.no}: ${cevap.durum === 'go' ? 'GO verildi.' : 'NO-GO verildi.'}`); kapat(); },
    hatada: (h) => eskiyseYenile(istemci, anahtarlar.rfq(rfq.id), h),
  });
  const d = form.degerler;
  const aciklamaZorunlu = d.neden === 'diger' || (d.karar === 'go' && engelVar);
  return (
    <FormPenceresi acik kapat={kapat} baslik={`${rfq.no} GO / NO-GO`} form={form} kaydetMetni={d.karar === 'no-go' ? 'NO-GO ver' : d.karar === 'go' ? 'GO ver' : 'Kararı ver'}>
      {engelVar && <p className="tc-sp-bildirim" role="status">{`Kural: engel olan başlık var (${engeller.join(', ')}); GO için gerekçe zorunlu.`}</p>}
      {rfq.formlar.goNoGo !== null && <PuanOzeti icerik={rfq.formlar.goNoGo.icerik} cevaplar={rfq.formlar.goNoGo.cevaplar} />}
      {rfq.degerlendirme?.oneri != null && (
        <p className="tc-sp-ipucu">{`Değerlendirenin önerisi${rfq.degerlendirme.yazan === null ? '' : ` (${rfq.degerlendirme.yazan})`}: ${ONERI[rfq.degerlendirme.oneri]}`}</p>
      )}
      <GrupluSecim
        etiket="Karar"
        gruplar={[{ anahtar: 'karar', baslik: 'Karar', secenekler: [
          { deger: 'go', baslik: 'GO', alt: 'Teklif hazırlanır', simge: 'check' },
          { deger: 'no-go', baslik: 'NO-GO', alt: 'Teklif verilmez', simge: 'x' },
        ] }]}
        secili={d.karar === '' ? null : d.karar}
        sec={(k) => form.degistir({ karar: k, ...(k === 'go' ? { neden: '' } : {}) })}
      />
      {form.hata('karar') !== undefined && <p className="tc-sp-hata" role="alert">{form.hata('karar')}</p>}
      {d.karar === 'no-go' && (
        <>
          <GrupluSecim
            etiket="NO-GO nedeni"
            gruplar={[{ anahtar: 'neden', baslik: 'NO-GO nedeni (zorunlu)', secenekler: NO_GO_NEDENLERI.map((n) => ({ deger: n, baslik: NO_GO_NEDENI[n] })) }]}
            secili={d.neden === '' ? null : d.neden}
            sec={(n) => form.degistir({ neden: n })}
          />
          {form.hata('neden') !== undefined && <p className="tc-sp-hata" role="alert">{form.hata('neden')}</p>}
        </>
      )}
      <CokSatir
        etiket={aciklamaZorunlu ? 'Gerekçe' : 'Açıklama (isteğe bağlı)'} required={aciklamaZorunlu} maxLength={1000}
        placeholder={d.karar === 'go' && engelVar ? 'Engel nasıl aşılacak?' : 'Müşteriye ve ekibe not'} {...form.alan('aciklama')}
      />
      <GonderimHatasi form={form} />
    </FormPenceresi>
  );
}

function GerekcePenceresi({ rfq, ad, baslik, etiket, dugme, basari, kapat }: {
  rfq: RfqAyrintisi; ad: 'beklet' | 'yeniden-degerlendir'; baslik: string; etiket: string; dugme: string; basari: string; kapat: () => void;
}) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const yerlestir = useYerlestir(rfq);
  const alan = ad === 'beklet' ? 'not' : 'gerekce';
  const form = useForm<{ metin: string }, RfqAyrintisi>({
    ilk: { metin: '' },
    dogrula: (d): AlanHatalari => (d.metin.trim() === '' ? { metin: `${etiket} zorunlu.` } : {}),
    alanEsle: (a) => (a === alan ? 'metin' : a),
    hataIletisi: 'İşlem yapılamadı.',
    kaydet: (d) => api.post<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/${ad}`, { [alan]: d.metin.trim(), surum: rfq.surum }),
    basarili: (cevap) => { yerlestir(cevap); bildir('tamam', `${cevap.no}: ${basari}`); kapat(); },
    hatada: (h) => eskiyseYenile(istemci, anahtarlar.rfq(rfq.id), h),
  });
  return (
    <FormPenceresi acik kapat={kapat} baslik={baslik} form={form} kaydetMetni={dugme}>
      <CokSatir etiket={etiket} required maxLength={ad === 'beklet' ? 500 : 1000} {...form.alan('metin')} />
    </FormPenceresi>
  );
}

export function BekletPenceresi({ rfq, kapat }: { rfq: RfqAyrintisi; kapat: () => void }) {
  return (
    <GerekcePenceresi
      rfq={rfq} ad="beklet" baslik={`${rfq.no} beklet`} etiket="Ne bekleniyor" dugme="Beklet" basari="beklemeye alındı." kapat={kapat}
    />
  );
}

export function KararKarti({ rfq }: { rfq: RfqAyrintisi }) {
  const kararVerir = useRfqKararVerir();
  const [pencere, pencereYaz] = useState<'karar' | 'yeniden' | null>(null);
  const k = rfq.karar;
  const acik = rfq.durum === 'karar-bekliyor' || (rfq.durum === 'beklemede' && rfq.oncekiDurum === 'karar-bekliyor');
  // Karar ayrı sekmede verilir; karar veren ön teknik sonucunu burada da görür (3902).
  const ozet = degerlendirmeOzeti(rfq);
  return (
    <Kart
      baslik="GO / NO-GO"
      sag={kararVerir && (
        <span className="tc-sp-islemler">
          {rfq.durum === 'karar-bekliyor' && <Dugme tur="birincil" simge="check" onClick={() => pencereYaz('karar')}>Karar ver</Dugme>}
          {rfq.durum === 'no-go' && <Dugme simge="rotate" onClick={() => pencereYaz('yeniden')}>Yeniden değerlendir</Dugme>}
        </span>
      )}
    >
      {ozet !== null && <p className="tc-sp-rfq-ozet">{`Ön teknik: ${ozet}`}</p>}
      {k !== null ? (
        <dl className="tc-sp-rfq-bilgi">
          <div><dt>Karar</dt><dd><Rozet ton={k.karar === 'go' ? 'tamam' : 'hata'}>{k.karar === 'go' ? 'GO' : 'NO-GO'}</Rozet></dd></div>
          {k.neden !== null && <div><dt>Neden</dt><dd>{NO_GO_NEDENI[k.neden]}</dd></div>}
          <div><dt>Veren</dt><dd>{`${k.veren ?? '—'} · ${zamanMetni(k.zaman)}`}</dd></div>
          {k.aciklama !== null && <div><dt>Açıklama</dt><dd>{k.aciklama}</dd></div>}
        </dl>
      ) : (
        <p className="tc-sp-ipucu">
          {acik ? (kararVerir ? 'Değerlendirme bitti; karar sizde.' : 'Değerlendirme bitti; karar yetkilisinde.') : 'Değerlendirme bitince açılır.'}
        </p>
      )}
      {rfq.yenidenGerekcesi !== null && <p className="tc-sp-soluk">{`Önceki NO-GO yeniden değerlendirmeye açıldı: ${rfq.yenidenGerekcesi}`}</p>}
      {pencere === 'karar' && <KararPenceresi rfq={rfq} kapat={() => pencereYaz(null)} />}
      {pencere === 'yeniden' && (
        <GerekcePenceresi
          rfq={rfq} ad="yeniden-degerlendir" baslik={`${rfq.no} yeniden değerlendir`} etiket="Gerekçe" dugme="Değerlendirmeye aç"
          basari="yeniden değerlendirmeye açıldı." kapat={() => pencereYaz(null)}
        />
      )}
    </Kart>
  );
}
