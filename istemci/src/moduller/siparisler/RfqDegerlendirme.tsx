import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { FormSablonIcerigi, FormSorusu } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { DegerlendirmeBasligi, NoGoNedeni, RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { CokSatir, Dugme, FormPenceresi, GrupluSecim, Girdi, Kart, OnayPenceresi, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { useAcilisKaydi } from '../../ortak/veri/acilis-kaydi.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import { GonderimHatasi } from './GonderimHatasi.tsx';
import { bosYap, girdiMetni, miktarMetni, sayiGirdisi, zamanMetni } from './gorunum.ts';
import { BASLIK_DURUMU, BASLIK_ETIKETLERI, DEGERLENDIRME_BASLIKLARI, NO_GO_NEDENI, NO_GO_NEDENLERI, ONERI, YAPILABILIRLIK, baslikDurumOnerisi, bolumBasligi, gecmisAsamaUyarisi, goNoGoOnerileri, onTeknikUyarilari, rfqDuzenlenir } from './rfq-gorunum.ts';
import { FormCevapListesi, PuanOzeti, SoruAlanlari, formCevaplari, formIlkDegerleri, useFormPdfIndir, useFormPdfKaydi, useRfqFormSablonlari, type FormDegerleri } from './RfqFormlari.tsx';
import { YerindeForm } from './YerindeForm.tsx';
import { eskiyseYenile, surumCakismasiMi, useRfqDegerlendirir, useRfqKararVerir, yazmaIletisi } from './yazma.ts';

// 3829 dilim 3: ön teknik değerlendirme (altı başlık, kalem kalem yapılabilirlik, tahmini süre, öneri) ve GO / NO-GO kararı.
// 4001-1 a: kartlar yerinde düzenlenir; "bitir" sunucuda eksiksizliği denetler. Karar bölümü değerlendirme bitince açılır.

// Sayfanın tek düzenleme yeri (4001-1 a: aynı anda tek kart düzenlenir); `ac` başka kart düzenlenirken boştur.
export interface Duzenleme { acik: boolean; ac: (() => void) | null; kapat: () => void }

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

type BolumSorulari = Record<DegerlendirmeBasligi, readonly FormSorusu[]>;

// Ön teknik formunun bölümleri değerlendirme başlıklarıyla aynıdır (3902 madde 4 a: bölümler sabit).
function bolumSorulari(icerik: FormSablonIcerigi | null): BolumSorulari {
  const o = {} as BolumSorulari;
  for (const b of DEGERLENDIRME_BASLIKLARI) o[b] = icerik?.bolumler.find((x) => x.anahtar === b)?.sorular ?? [];
  return o;
}

// 4001-1 a ve 4001-2 a: ön teknik değerlendirme ve ön teknik formu tek kartta, yerinde, tek kayıtla. Her başlığın altında o bölümün
// soruları durur; başlık sonucu, kişi elle seçmedikçe soruların en kötüsünü izler.
function DegerlendirmeAlani({ rfq: canli, sablon, kapat, yenile, odak = null }: {
  rfq: RfqAyrintisi; sablon: FormSablonIcerigi | null; kapat: () => void; yenile: () => void; odak?: string | null;
}) {
  const { kayit: rfq, yeni } = useAcilisKaydi(canli);
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const yerlestir = useYerlestir(rfq);
  const pdfKaydet = useFormPdfKaydi();
  const sorular = bolumSorulari(sablon);
  const formVar = DEGERLENDIRME_BASLIKLARI.some((b) => sorular[b].length > 0);
  const ilkCevaplar = sablon === null ? {} : formIlkDegerleri(sablon, rfq.formlar.onTeknik?.cevaplar ?? {});
  const ilk = ilkDegerlendirme(rfq);
  // Kayıtlı sonucu olan başlık elle seçilmiş sayılır; boş başlık sorulardan önerilen sonuçla açılır.
  const [elle, elleYaz] = useState<Readonly<Record<DegerlendirmeBasligi, boolean>>>(
    () => Object.fromEntries(DEGERLENDIRME_BASLIKLARI.map((b) => [b, ilk.basliklar[b].durum !== ''])) as Record<DegerlendirmeBasligi, boolean>,
  );
  const oneri = (b: DegerlendirmeBasligi, cevaplar: FormDegerleri) => baslikDurumOnerisi(sorular[b].map((q) => cevaplar[q.anahtar]?.deger ?? ''));
  const form = useForm<DegerlendirmeDegerleri & { cevaplar: FormDegerleri }, RfqAyrintisi>({
    ilk: {
      ...ilk,
      basliklar: Object.fromEntries(DEGERLENDIRME_BASLIKLARI.map((b) => [b, { ...ilk.basliklar[b], durum: ilk.basliklar[b].durum || (oneri(b, ilkCevaplar) ?? '') }])) as DegerlendirmeDegerleri['basliklar'],
      cevaplar: ilkCevaplar,
    },
    dogrula: (d): AlanHatalari => {
      const h: AlanHatalari = {};
      if (d.cevrimDk.trim() !== '' && !/^\d{1,8}([.,]\d{1,2})?$/.test(d.cevrimDk.trim())) h['cevrimDk'] = 'Dakika: en çok 2 ondalık.';
      if (d.hazirlikDk.trim() !== '' && !/^\d{1,8}([.,]\d{1,2})?$/.test(d.hazirlikDk.trim())) h['hazirlikDk'] = 'Dakika: en çok 2 ondalık.';
      return h;
    },
    alanEsle: (a) => a.replace(/^degerlendirme\./, ''),
    hataIletisi: 'Ön teknik kaydedilemedi.',
    kaydet: (d) => {
      const degerlendirme = {
        basliklar: Object.fromEntries(DEGERLENDIRME_BASLIKLARI.map((b) => [b, { durum: bosNull(d.basliklar[b].durum), not: bosYap(d.basliklar[b].not) }])),
        kalemler: d.kalemler.map((k) => ({ id: k.id, yapilabilirlik: bosNull(k.yapilabilirlik), not: bosYap(k.not) })),
        cevrimDk: d.cevrimDk.trim() === '' ? null : sayiGirdisi(d.cevrimDk),
        hazirlikDk: d.hazirlikDk.trim() === '' ? null : sayiGirdisi(d.hazirlikDk),
        oneri: bosNull(d.oneri),
        acikSorular: bosYap(d.acikSorular),
      };
      const yol = `/siparisler/rfq/${String(rfq.id)}`;
      return formVar
        ? api.post<RfqAyrintisi>(`${yol}/on-teknik-yaz`, { degerlendirme, cevaplar: formCevaplari(d.cevaplar), surum: rfq.surum })
        : api.post<RfqAyrintisi>(`${yol}/degerlendirme-yaz`, { ...degerlendirme, surum: rfq.surum });
    },
    basarili: (cevap) => {
      yerlestir(cevap);
      kapat();
      if (formVar) pdfKaydet(cevap, 'on-teknik');
      // 4054: kayıt engellenmez (4001-1 a); bitirmeyi neyin engellediği kaydın hemen ardından adıyla söylenir.
      const kalan = cevap.durum === 'degerlendirmede' ? degerlendirmeEksikleri(cevap) : [];
      if (kalan.length > 0) bildir('bilgi', `Kaydedildi. Bitirmek için eksik: ${kalan.join(', ')}.`);
      else if (!formVar) bildir('tamam', 'Ön teknik kaydedildi.');
    },
    hatada: (h) => eskiyseYenile(istemci, anahtarlar.rfq(rfq.id), h),
  });
  const d = form.degerler;
  const baslikYaz = (b: DegerlendirmeBasligi, yama: Partial<{ durum: string; not: string }>) => {
    if (yama.durum !== undefined) elleYaz((e) => ({ ...e, [b]: true }));
    form.degistir({ basliklar: { ...d.basliklar, [b]: { ...d.basliklar[b], ...yama } } });
  };
  const cevapYaz = (b: DegerlendirmeBasligi) => (a: string, yama: Partial<{ deger: string; not: string }>) => {
    const cevaplar = { ...d.cevaplar, [a]: { ...(d.cevaplar[a] ?? { deger: '', not: '' }), ...yama } };
    const izle = !elle[b] && yama.deger !== undefined;
    form.degistir({ cevaplar, ...(izle ? { basliklar: { ...d.basliklar, [b]: { ...d.basliklar[b], durum: oneri(b, cevaplar) ?? '' } } } : {}) });
  };
  const kalemYaz = (i: number, yama: Partial<{ yapilabilirlik: string; not: string }>) =>
    form.degistir({ kalemler: d.kalemler.map((k, j) => (j === i ? { ...k, ...yama } : k)) });
  const hataProp = (yol: string) => (form.hata(yol) === undefined ? {} : { hata: form.hata(yol) });
  // 4054: uyarı kutusundaki eksik tıklanınca form o alanla açılır.
  useEffect(() => {
    if (odak === null) return;
    const el = document.querySelector<HTMLElement>(`form[aria-label="Ön teknik değerlendirme"] [name="${odak}"]`);
    el?.scrollIntoView?.({ block: 'center' });
    el?.focus();
  }, [odak]);

  return (
    <YerindeForm baslik="Ön teknik değerlendirme" form={form} vazgec={kapat} kaydetMetni="Ön tekniği kaydet" uyari={gecmisAsamaUyarisi(rfq, 'on-teknik')} yenile={yeni ? yenile : undefined}>
      <p className="tc-sp-ipucu">
        Parça parça kaydedilir. Bitirmek için altı başlık ve her kalem işaretli olmalı; Risk, Engel, şartlı ve yapılamaz not ister. Başlığın
        sonucu, elle seçilmedikçe altındaki soruların en kötüsünü izler.
      </p>
      {DEGERLENDIRME_BASLIKLARI.map((b) => {
        const onerilen = oneri(b, d.cevaplar);
        const durum = d.basliklar[b].durum;
        // 4054: sonuç sorulardan geldiyse işaretlenir; kişi sonucun kendiliğinden değiştiğini görür.
        const sorulardan = !elle[b] && onerilen !== null && durum === onerilen;
        return (
          <fieldset key={b} className="tc-sp-rfq-grup tc-sp-rfq-baslik-grup">
            <legend>{BASLIK_ETIKETLERI[b].baslik}{sorulardan && <> <Rozet ton="bilgi">Sorulardan</Rozet></>}</legend>
            {sorular[b].map((q) => (
              <SoruAlanlari key={q.anahtar} q={q} d={d.cevaplar} yaz={cevapYaz(b)} hata={(y) => form.hata(y)} notlu />
            ))}
            <div className="tc-sp-rfq-satir">
              <Secim
                etiket={`${BASLIK_ETIKETLERI[b].baslik} sonucu`} bosSecenek="Seçilmedi" secenekler={DURUM_SECENEKLERI}
                ipucu={onerilen === null ? BASLIK_ETIKETLERI[b].ipucu : sorulardan ? `Sorulardan geldi: ${BASLIK_DURUMU[onerilen].etiket}. Elle seçerseniz sabitlenir.` : `Sorulardan önerilen: ${BASLIK_DURUMU[onerilen].etiket}`}
                name={`basliklar.${b}.durum`} value={durum} onChange={(o) => baslikYaz(b, { durum: o.target.value })} {...hataProp(`basliklar.${b}.durum`)}
              />
              <Girdi
                etiket={`${BASLIK_ETIKETLERI[b].baslik} notu`} autoComplete="off" maxLength={500} name={`basliklar.${b}.not`} value={d.basliklar[b].not}
                {...(durum === 'risk' || durum === 'engel' ? { ipucu: NOT_GEREKLI } : {})}
                onChange={(o) => baslikYaz(b, { not: o.target.value })} {...hataProp(`basliklar.${b}.not`)}
              />
            </div>
          </fieldset>
        );
      })}
      <fieldset className="tc-sp-rfq-grup">
        <legend>Kalemler</legend>
        {d.kalemler.map((k, i) => (
          <div key={k.id} className="tc-sp-rfq-satir">
            <Secim
              etiket={`Kalem ${String(k.sira)}: ${k.tanim}`} bosSecenek="Seçilmedi" secenekler={YAPILABILIRLIK_SECENEKLERI}
              name={`kalemler.${String(i)}.yapilabilirlik`} value={k.yapilabilirlik} onChange={(o) => kalemYaz(i, { yapilabilirlik: o.target.value })} {...hataProp(`kalemler.${i}.yapilabilirlik`)}
            />
            <Girdi
              etiket={`Kalem ${String(k.sira)} notu`} autoComplete="off" maxLength={500} name={`kalemler.${String(i)}.not`} value={k.not}
              {...(k.yapilabilirlik === 'sartli' || k.yapilabilirlik === 'yapilamaz' ? { ipucu: NOT_GEREKLI } : {})}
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
    </YerindeForm>
  );
}

const NOT_GEREKLI = 'Bitirmek için gerekli';

// Bitir düğmesinin pasif nedeni: seçilmemiş başlık, kalem ve öneri ile eksik notlar, adlarıyla (sunucu aynı kuralı yeniden denetler).
// `alan` düzenleme formundaki alanın adıdır; uyarı kutusu formu o alanla açar.
export interface DegerlendirmeEksigi { metin: string; alan: string }
export function degerlendirmeEksikListesi(rfq: RfqAyrintisi): DegerlendirmeEksigi[] {
  const d = rfq.degerlendirme;
  const eksik: DegerlendirmeEksigi[] = [];
  for (const b of DEGERLENDIRME_BASLIKLARI) {
    const x = d?.basliklar[b];
    if (x?.durum == null) eksik.push({ metin: `${BASLIK_ETIKETLERI[b].baslik} seçilmedi`, alan: `basliklar.${b}.durum` });
    else if (x.durum !== 'uygun' && x.not == null) eksik.push({ metin: `${BASLIK_ETIKETLERI[b].baslik} notu`, alan: `basliklar.${b}.not` });
  }
  rfq.kalemler.forEach((k, i) => {
    if (k.yapilabilirlik === null) eksik.push({ metin: `Kalem ${String(k.sira)} seçilmedi`, alan: `kalemler.${String(i)}.yapilabilirlik` });
    else if (k.yapilabilirlik !== 'yapilabilir' && k.degerlendirmeNotu === null) eksik.push({ metin: `Kalem ${String(k.sira)} notu`, alan: `kalemler.${String(i)}.not` });
  });
  if (d?.oneri == null) eksik.push({ metin: 'Öneri seçilmedi', alan: 'oneri' });
  return eksik;
}
export const degerlendirmeEksikleri = (rfq: RfqAyrintisi): string[] => degerlendirmeEksikListesi(rfq).map((e) => e.metin);

// 4054: bitirmeyi engelleyen eksikler soluk ipucu değil, uyarı kutusu. `ac` verilirse her eksik formu o alanla açar.
function EksikKutusu({ baslik, eksik, ac, ek }: { baslik: string; eksik: readonly DegerlendirmeEksigi[]; ac?: ((alan: string) => void) | null; ek?: ReactNode }) {
  return (
    <div className="tc-sp-bildirim tc-sp-bildirim-uyari tc-sp-rfq-uyari" role="status">
      <strong>{baslik}</strong>
      {eksik.length > 0 && (
        <ul>
          {eksik.map((e) => (
            <li key={e.alan}>
              {ac == null ? e.metin : <button type="button" className="tc-sp-rfq-baglanti tc-sp-rfq-eksik" onClick={() => ac(e.alan)}>{e.metin}</button>}
            </li>
          ))}
        </ul>
      )}
      {ek}
    </div>
  );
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

// Ön teknik kartı (4001-2 a): değerlendirme ve ön teknik formu birlikte; okurken başlık tablosu, kontrol listesi ve kalemler.
export function DegerlendirmeKarti({ rfq, duzenle }: { rfq: RfqAyrintisi; duzenle: Duzenleme }) {
  const degerlendirir = useRfqDegerlendirir();
  const sablonlar = useRfqFormSablonlari();
  const onTeknikSablonu = sablonlar.data?.sablonlar.find((s) => s.tur === 'on-teknik') ?? null;
  const pdf = useFormPdfIndir(rfq, 'on-teknik');
  const [yenileme, yenilemeYaz] = useState(0);
  const [bitir, bitirYaz] = useState(false);
  const [odak, odakYaz] = useState<string | null>(null);
  const d = rfq.degerlendirme;
  const kayit = rfq.formlar.onTeknik;
  // 4001-8 a: değerlendirme bittikten sonra da uyarıyla düzeltilir; bitirmek yalnız değerlendirmede.
  const yazilir = degerlendirir && rfqDuzenlenir(rfq, 'on-teknik');
  const bitirilir = degerlendirir && rfq.durum === 'degerlendirmede';
  const eksikler = degerlendirmeEksikListesi(rfq);
  const eksik = eksikler.map((e) => e.metin);
  const ozet = degerlendirmeOzeti(rfq);
  const duzenleAc = () => { odakYaz(null); duzenle.ac?.(); };
  const eksigeGit = yazilir && duzenle.ac !== null && !sablonlar.isPending ? (alan: string) => { odakYaz(alan); duzenle.ac?.(); } : null;
  const icerik = kayit?.icerik ?? onTeknikSablonu?.icerik ?? null;
  return (
    <Kart
      baslik="Ön teknik değerlendirme"
      sag={!duzenle.acik && (yazilir || kayit !== null) && (
        <span className="tc-sp-islemler">
          {kayit !== null && <Dugme simge="download" yukleniyor={pdf.hazirlaniyor} onClick={pdf.indir}>PDF indir</Dugme>}
          {yazilir && <Dugme simge="edit" disabled={duzenle.ac === null || sablonlar.isPending} onClick={duzenleAc}>{d === null ? 'Değerlendir' : 'Düzenle'}</Dugme>}
          {bitirilir && <Dugme tur="birincil" simge="check" disabled={eksik.length > 0 || duzenle.ac === null} onClick={() => bitirYaz(true)}>Değerlendirmeyi bitir</Dugme>}
        </span>
      )}
    >
      {duzenle.acik
        ? <DegerlendirmeAlani key={yenileme} rfq={rfq} sablon={onTeknikSablonu?.icerik ?? null} kapat={duzenle.kapat} yenile={() => { yenilemeYaz((n) => n + 1); }} odak={odak} />
        : (
          <>
            {ozet !== null && <p className="tc-sp-rfq-ozet">{ozet}</p>}
            {bitirilir && eksik.length > 0 && <EksikKutusu baslik="Değerlendirmeyi bitirmek için eksik" eksik={eksikler} ac={eksigeGit} />}
            {rfq.durum === 'taslak'
              ? <p className="tc-sp-ipucu">RFQ değerlendirmeye gönderilince açılır.</p>
              : (
                <div className="tc-sp-yigin">
                  <Tablo etiket="Değerlendirme başlıkları" sutunlar={baslikSutunlari(rfq)} satirlar={DEGERLENDIRME_BASLIKLARI} satirAnahtari={(b) => b} bosMesaj="Başlık yok." />
                  {icerik !== null && icerik.bolumler.some((b) => b.sorular.length > 0) && (
                    <FormCevapListesi bolumler={icerik.bolumler} cevaplar={kayit?.cevaplar ?? {}} baslik={(a) => bolumBasligi('on-teknik', a)} />
                  )}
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
          </>
        )}
      {bitir && (
        <GecisPenceresi
          rfq={rfq} ad="degerlendirmeyi-bitir" baslik="Değerlendirmeyi bitir" dugme="Bitir ve karara gönder" basari="değerlendirme bitti, karar bekliyor."
          uyarilar={onTeknikUyarilari(kayit, onTeknikSablonu?.icerik.bolumler.some((b) => b.sorular.length > 0) ?? false, d?.basliklar ?? null)}
          govde={`${rfq.no} karara gider. Değerlendirme sonradan da düzeltilebilir; düzeltme uyarıyla kaydedilir ve geçmişe yazılır.`} kapat={() => bitirYaz(false)}
        />
      )}
    </Kart>
  );
}

// ---- Karar ----

interface KararDegerleri { karar: 'go' | 'no-go' | ''; neden: NoGoNedeni | ''; aciklama: string; cevaplar: FormDegerleri }

function kararHatalari(d: KararDegerleri, engelVar: boolean): AlanHatalari {
  const h: AlanHatalari = {};
  if (d.karar === '') h['karar'] = 'GO ya da NO-GO seçin.';
  if (d.karar === 'no-go' && d.neden === '') h['neden'] = 'NO-GO nedeni seçin.';
  if ((d.neden === 'diger' || (d.karar === 'go' && engelVar)) && d.aciklama.trim() === '') h['aciklama'] = 'Gerekçe zorunlu.';
  return h;
}

// 4001-3 a: GO/NO-GO kriterleri ve karar tek kartta, yerinde. "Puanları kaydet" yalnız kriterleri yazar; "Kararı ver" onaydan sonra
// değişen kriterleri yazar ve kararı verir (karar geri dönüşsüz geçiş olduğu için onay penceresi kalır). 4001-4 a: başka yerde
// cevaplanmış kriterler önerilen puanla açılır.
function KararAlani({ rfq: canli, sablon, kapat, yenile }: { rfq: RfqAyrintisi; sablon: FormSablonIcerigi | null; kapat: () => void; yenile: () => void }) {
  const { kayit: rfq, yeni, al } = useAcilisKaydi(canli);
  // 4001-8 a: karar verildikten sonra yalnız kriterler uyarıyla düzeltilir; karar "Yeniden değerlendir" ile değişir.
  const kararVar = rfq.durum === 'karar-bekliyor';
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const yerlestir = useYerlestir(rfq);
  const pdfKaydet = useFormPdfKaydi();
  const engeller = engelliBasliklar(rfq);
  const engelVar = engeller.length > 0;
  const kayit = rfq.formlar.goNoGo;
  const [acilisKayitId] = useState(kayit?.kayitId);
  const formVar = sablon !== null && sablon.bolumler.some((b) => b.sorular.length > 0);
  const oneriler = sablon === null ? {} : goNoGoOnerileri(rfq, sablon);
  const mod = useRef<'puan' | 'karar'>('puan');
  const [soruyor, soruyorYaz] = useState(false);
  const form = useForm<KararDegerleri, RfqAyrintisi>({
    ilk: { karar: '', neden: '', aciklama: '', cevaplar: sablon === null ? {} : formIlkDegerleri(sablon, kayit?.cevaplar ?? {}, oneriler) },
    dogrula: (d) => (mod.current === 'karar' ? kararHatalari(d, engelVar) : {}),
    hataIletisi: 'GO / NO-GO kaydedilemedi.',
    kaydet: async (d) => {
      const yol = `/siparisler/rfq/${String(rfq.id)}`;
      const cevaplar = formCevaplari(d.cevaplar);
      const kayitli = formCevaplari(sablon === null ? {} : formIlkDegerleri(sablon, kayit?.cevaplar ?? {}));
      // Kayıt yokken boş kriterler yazılmaz; önerilen puan kaydedilmemiş cevap sayılır.
      const formYazilir = formVar && JSON.stringify(cevaplar) !== JSON.stringify(kayitli);
      const yazilan = formYazilir ? await api.post<RfqAyrintisi>(`${yol}/go-no-go-formu-yaz`, { cevaplar, surum: rfq.surum }) : null;
      // Karar bundan sonra reddedilirse kriterler yazılmıştır: yeniden denemede kendi yazdığımız sürüm geçerlidir.
      if (yazilan !== null) al(yazilan);
      if (mod.current === 'puan') return yazilan ?? canli;
      return api.post<RfqAyrintisi>(`${yol}/karar`, {
        karar: d.karar, neden: d.karar === 'no-go' && d.neden !== '' ? d.neden : null, aciklama: bosYap(d.aciklama), surum: yazilan?.surum ?? rfq.surum,
      });
    },
    basarili: (cevap) => {
      yerlestir(cevap);
      kapat();
      if (cevap.formlar.goNoGo?.kayitId !== acilisKayitId) pdfKaydet(cevap, 'go-no-go');
      if (mod.current === 'karar') bildir('tamam', `${cevap.no}: ${cevap.durum === 'go' ? 'GO verildi.' : 'NO-GO verildi.'}`);
    },
    hatada: (h) => eskiyseYenile(istemci, anahtarlar.rfq(rfq.id), h),
  });
  const d = form.degerler;
  const aciklamaZorunlu = d.neden === 'diger' || (d.karar === 'go' && engelVar);
  const cevapYaz = (a: string, yama: Partial<{ deger: string; not: string }>) =>
    form.degistir({ cevaplar: { ...d.cevaplar, [a]: { ...(d.cevaplar[a] ?? { deger: '', not: '' }), ...yama } } });
  const kararMetni = d.karar === 'no-go' ? 'NO-GO ver' : d.karar === 'go' ? 'GO ver' : 'Kararı ver';
  const kararIste = () => {
    if (Object.keys(kararHatalari(d, engelVar)).length > 0) { mod.current = 'karar'; form.gonder(); return; }
    soruyorYaz(true);
  };
  return (
    <>
      <YerindeForm
        baslik="GO / NO-GO" form={form} vazgec={kapat} kaydetMetni="Puanları kaydet" kaydetIkincil={kararVar} uyari={gecmisAsamaUyarisi(rfq, 'go-no-go')} yenile={yeni ? yenile : undefined}
        ek={kararVar && <Dugme tur="birincil" simge="check" disabled={form.gonderiliyor} onClick={kararIste}>{kararMetni}</Dugme>}
      >
        {engelVar && <p className="tc-sp-bildirim" role="status">{`Kural: engel olan başlık var (${engeller.join(', ')}); GO için gerekçe zorunlu.`}</p>}
        {rfq.degerlendirme?.oneri != null && (
          <p className="tc-sp-ipucu">{`Değerlendirenin önerisi${rfq.degerlendirme.yazan === null ? '' : ` (${rfq.degerlendirme.yazan})`}: ${ONERI[rfq.degerlendirme.oneri]}`}</p>
        )}
        {sablon !== null && formVar && (
          <>
            {sablon.bolumler.filter((b) => b.sorular.length > 0).map((b) => (
              <fieldset key={b.anahtar} className="tc-sp-rfq-grup">
                <legend>{bolumBasligi('go-no-go', b.anahtar)}</legend>
                {b.sorular.map((q) => <SoruAlanlari key={q.anahtar} q={q} d={d.cevaplar} yaz={cevapYaz} hata={(y) => form.hata(y)} notlu oneri={oneriler[q.anahtar]} />)}
              </fieldset>
            ))}
            <PuanOzeti icerik={sablon} cevaplar={Object.fromEntries(Object.entries(d.cevaplar).map(([a, c]) => [a, { deger: c.deger || null }]))} />
          </>
        )}
        {kararVar && (
        <>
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
        </>
        )}
        <GonderimHatasi form={form} />
      </YerindeForm>
      <OnayPenceresi
        acik={soruyor} baslik={`${rfq.no}: ${kararMetni}`} onayMetni={kararMetni} vazgec={() => soruyorYaz(false)}
        onayla={() => { soruyorYaz(false); mod.current = 'karar'; form.gonder(); }}
      >
        <p>{d.karar === 'go' ? 'RFQ teklife açılır.' : 'Teklif verilmez; karar yetkilisi gerekçeyle yeniden değerlendirmeye açabilir.'} Kriterler sonradan uyarıyla düzeltilebilir; karar yalnız yeniden değerlendirmeyle değişir.</p>
      </OnayPenceresi>
    </>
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

// 4054: değerlendirmedeki RFQ'da GO / NO-GO neden açılmadığını söyler; eksik yoksa bitir düğmesine yönlendirir.
function DegerlendirmeBitmedi({ rfq, git }: { rfq: RfqAyrintisi; git: () => void }) {
  const eksik = degerlendirmeEksikListesi(rfq);
  return (
    <EksikKutusu
      baslik={eksik.length > 0 ? 'Değerlendirme bitmedi; eksik:' : 'Değerlendirme bitirilmedi; Ön teknik sekmesinde \'Değerlendirmeyi bitir\'e basın.'}
      eksik={eksik}
      ek={<span><Dugme simge="wrench" onClick={git}>Ön teknik sekmesine git</Dugme></span>}
    />
  );
}

export function KararKarti({ rfq, duzenle }: { rfq: RfqAyrintisi; duzenle: Duzenleme }) {
  const kararVerir = useRfqKararVerir();
  const sablonlar = useRfqFormSablonlari();
  const gngSablonu = sablonlar.data?.sablonlar.find((s) => s.tur === 'go-no-go') ?? null;
  const kriterVar = gngSablonu !== null && gngSablonu.icerik.bolumler.some((b) => b.sorular.length > 0);
  const pdf = useFormPdfIndir(rfq, 'go-no-go');
  const [yenileme, yenilemeYaz] = useState(0);
  const [yeniden, yenidenYaz] = useState(false);
  const [, adresYaz] = useSearchParams();
  const onTeknigeGit = () => { adresYaz((a) => { const y = new URLSearchParams(a); y.set('sekme', 'on-teknik'); return y; }, { replace: true }); };
  const k = rfq.karar;
  const kayit = rfq.formlar.goNoGo;
  const acik = rfq.durum === 'karar-bekliyor' || (rfq.durum === 'beklemede' && rfq.oncekiDurum === 'karar-bekliyor');
  // Karar veren ön teknik sonucunu burada da görür (3902).
  const ozet = degerlendirmeOzeti(rfq);
  const icerik = kayit?.icerik ?? null;
  return (
    <Kart
      baslik="GO / NO-GO"
      sag={!duzenle.acik && (kararVerir || kayit !== null) && (
        <span className="tc-sp-islemler">
          {kayit !== null && <Dugme simge="download" yukleniyor={pdf.hazirlaniyor} onClick={pdf.indir}>PDF indir</Dugme>}
          {kararVerir && rfq.durum === 'karar-bekliyor' && (
            <Dugme tur="birincil" simge="check" disabled={duzenle.ac === null || sablonlar.isPending} onClick={() => duzenle.ac?.()}>Karar ver</Dugme>
          )}
          {kararVerir && (rfq.durum === 'go' || rfq.durum === 'no-go') && kriterVar && (
            <Dugme simge="edit" disabled={duzenle.ac === null || sablonlar.isPending} onClick={() => duzenle.ac?.()}>Kriterleri düzenle</Dugme>
          )}
          {kararVerir && rfq.durum === 'no-go' && <Dugme simge="rotate" onClick={() => yenidenYaz(true)}>Yeniden değerlendir</Dugme>}
        </span>
      )}
    >
      {ozet !== null && <p className="tc-sp-rfq-ozet">{`Ön teknik: ${ozet}`}</p>}
      {duzenle.acik
        ? <KararAlani key={yenileme} rfq={rfq} sablon={gngSablonu?.icerik ?? null} kapat={duzenle.kapat} yenile={() => { yenilemeYaz((n) => n + 1); }} />
        : (
          <div className="tc-sp-yigin">
            {k !== null ? (
              <dl className="tc-sp-rfq-bilgi">
                <div><dt>Karar</dt><dd><Rozet ton={k.karar === 'go' ? 'tamam' : 'hata'}>{k.karar === 'go' ? 'GO' : 'NO-GO'}</Rozet></dd></div>
                {k.neden !== null && <div><dt>Neden</dt><dd>{NO_GO_NEDENI[k.neden]}</dd></div>}
                <div><dt>Veren</dt><dd>{`${k.veren ?? '—'} · ${zamanMetni(k.zaman)}`}</dd></div>
                {k.aciklama !== null && <div><dt>Açıklama</dt><dd>{k.aciklama}</dd></div>}
              </dl>
            ) : rfq.durum === 'degerlendirmede' ? (
              <DegerlendirmeBitmedi rfq={rfq} git={onTeknigeGit} />
            ) : (
              <p className="tc-sp-ipucu">
                {acik ? (kararVerir ? 'Değerlendirme bitti; karar sizde.' : 'Değerlendirme bitti; karar yetkilisinde.') : 'Değerlendirme bitince açılır.'}
              </p>
            )}
            {kayit !== null && icerik !== null && (
              <>
                <PuanOzeti icerik={icerik} cevaplar={kayit.cevaplar} />
                <FormCevapListesi bolumler={icerik.bolumler} cevaplar={kayit.cevaplar} baslik={(a) => bolumBasligi('go-no-go', a)} />
                <p className="tc-sp-soluk">{`Kriterleri son yazan ${kayit.yazan ?? '—'} · ${zamanMetni(kayit.zaman)}`}</p>
              </>
            )}
            {rfq.yenidenGerekcesi !== null && <p className="tc-sp-soluk">{`Önceki NO-GO yeniden değerlendirmeye açıldı: ${rfq.yenidenGerekcesi}`}</p>}
          </div>
        )}
      {yeniden && (
        <GerekcePenceresi
          rfq={rfq} ad="yeniden-degerlendir" baslik={`${rfq.no} yeniden değerlendir`} etiket="Gerekçe" dugme="Değerlendirmeye aç"
          basari="yeniden değerlendirmeye açıldı." kapat={() => yenidenYaz(false)}
        />
      )}
    </Kart>
  );
}
