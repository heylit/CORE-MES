import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type {
  PfmeaCevabi, PfmeaIsOgesiTuru, PfmeaPlanlamaGovdesi, PfmeaYapiGovdesi, ProsesOperasyonu, ProsesParcaCevabi,
} from '#paylasilan/sozlesme/proses.ts';
import {
  AsamaSeridi, CokSatir, Dugme, DurumKutusu, FormPenceresi, Girdi, Kart, MalzemeSecici, Rozet, Secim, Sekmeler, useBildirim, type SeciliKayit,
} from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { PfmeaSekmesi } from './PfmeaSekmesi.tsx';
import { PfmeaSonuc } from './PfmeaSonuc.tsx';
import { ADIMLAR, IS_OGESI_TURU, adimDurumu, yeniSira } from './pfmea.ts';
import { adrestekiParca } from './yollar.ts';
import './proses.css';

type Pfmea = NonNullable<PfmeaCevabi['pfmea']>;
type Adim = 'planlama' | 'yapi' | 'risk' | 'sonuc';

// Adım uçları sürümle yazar; aynı istek kimliği yeniden denemede çift yazımı önler.
async function adimYaz(no: number, adim: 'planlama' | 'yapi', govde: PfmeaPlanlamaGovdesi | PfmeaYapiGovdesi, istekKimligi: string) {
  return tekrarKorumaliGonder((deneme) => api.post<{ surum: number }>(`/proses/pfmea/${String(no)}/${adim}`, govde, {
    istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}),
  }), { istekKimligi });
}

const gun = (t: string | null): string => (t === null ? '—' : new Date(`${t}T00:00:00`).toLocaleDateString('tr-TR'));

/* ---------------- Adım 1: planlama ---------------- */

interface PlanDegerleri { kapsam: string; baslangic: string; hedefTarih: string; ekip: { ad: string; gorev: string }[] }

function PlanlamaFormu({ no, pfmea, kapat }: { no: number; pfmea: Pfmea | null; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const form = useForm<PlanDegerleri, { surum: number }>({
    ilk: {
      kapsam: pfmea?.kapsam ?? '', baslangic: pfmea?.baslangic ?? '', hedefTarih: pfmea?.hedefTarih ?? '',
      ekip: (pfmea?.ekip ?? []).map((e) => ({ ad: e.ad, gorev: e.gorev ?? '' })),
    },
    hataIletisi: 'Planlama kaydedilemedi.',
    dogrula: (d) => {
      const h: Record<string, string> = {};
      if (d.baslangic !== '' && d.hedefTarih !== '' && d.hedefTarih < d.baslangic) h['hedefTarih'] = 'Hedef tarih başlangıçtan önce olamaz.';
      d.ekip.forEach((e, i) => { if (e.ad.trim() === '') h[`ekip.${String(i)}.ad`] = 'Ad yazılmalı.'; });
      return h;
    },
    kaydet: async (d) => {
      const c = await adimYaz(no, 'planlama', {
        surum: pfmea?.surum ?? null, kapsam: d.kapsam.trim() === '' ? null : d.kapsam.trim(),
        baslangic: d.baslangic === '' ? null : d.baslangic, hedefTarih: d.hedefTarih === '' ? null : d.hedefTarih,
        ekip: d.ekip.map((e) => ({ ad: e.ad.trim(), gorev: e.gorev.trim() === '' ? null : e.gorev.trim() })),
      }, istekKimligi);
      await istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) });
      await istemci.invalidateQueries({ queryKey: anahtarlar.pano() });
      return c;
    },
    basarili: () => { bildirim.bildir('tamam', pfmea === null ? 'PFMEA başlatıldı.' : 'Planlama kaydedildi.'); kapat(); },
  });
  const ekip = form.degerler.ekip;
  const ekipYaz = (i: number, yama: Partial<PlanDegerleri['ekip'][number]>) => { form.degistir({ ekip: ekip.map((e, j) => (j === i ? { ...e, ...yama } : e)) }); };
  return (
    <FormPenceresi acik kapat={kapat} baslik={pfmea === null ? 'PFMEA başlat · Planlama' : 'Planlama'} form={form}>
      <CokSatir etiket="Kapsam" ipucu="Hangi operasyonlar, hangi müşteri isteği; neyin dışarıda kaldığı" rows={3} maxLength={1000} {...form.alan('kapsam')} />
      <div className="tc-proses-form-iki">
        <Girdi etiket="Başlangıç" type="date" {...form.alan('baslangic')} />
        <Girdi etiket="Hedef tarih" type="date" {...form.alan('hedefTarih')} />
      </div>
      <fieldset className="tc-proses-form-liste">
        <legend>Ekip</legend>
        {ekip.map((e, i) => (
          <div key={i} className="tc-proses-form-satir">
            <Girdi etiket="Ad" maxLength={80} value={e.ad} hata={form.hata(`ekip.${String(i)}.ad`)} onChange={(o) => { ekipYaz(i, { ad: o.target.value }); }} />
            <Girdi etiket="Görev" maxLength={80} value={e.gorev} onChange={(o) => { ekipYaz(i, { gorev: o.target.value }); }} />
            <Dugme simge="trash" aria-label={`Ekip üyesi ${String(i + 1)} sil`} onClick={() => { form.degistir({ ekip: ekip.filter((_, j) => j !== i) }); }} />
          </div>
        ))}
        <Dugme simge="plus" disabled={ekip.length >= 30} onClick={() => { form.degistir({ ekip: [...ekip, { ad: '', gorev: '' }] }); }}>Üye ekle</Dugme>
      </fieldset>
    </FormPenceresi>
  );
}

function Planlama({ pfmea, yazabilir, ac }: { pfmea: Pfmea | null; yazabilir: boolean; ac: () => void }) {
  if (pfmea === null) {
    return (
      <div className="tc-proses-pf">
        <DurumKutusu durum="bos" mesaj="Bu parçada PFMEA başlatılmadı. PFMEA zorunlu değildir; müşteri ya da APQP projesi isterse başlatılır." />
        {yazabilir && <div className="tc-proses-pf-arac"><Dugme tur="birincil" simge="plus" onClick={ac}>PFMEA başlat</Dugme></div>}
      </div>
    );
  }
  return (
    <div className="tc-proses-pf">
      <dl className="tc-proses-alanlar">
        <div className="tc-proses-alan-genis"><dt>Kapsam</dt><dd>{pfmea.kapsam ?? '—'}</dd></div>
        <div><dt>Başlangıç</dt><dd>{gun(pfmea.baslangic)}</dd></div>
        <div><dt>Hedef tarih</dt><dd>{gun(pfmea.hedefTarih)}</dd></div>
        <div className="tc-proses-alan-genis">
          <dt>Ekip</dt>
          <dd>{pfmea.ekip.length === 0 ? '—' : pfmea.ekip.map((e) => (e.gorev === null ? e.ad : `${e.ad} (${e.gorev})`)).join(', ')}</dd>
        </div>
      </dl>
      {yazabilir && <div className="tc-proses-pf-arac"><Dugme simge="edit" onClick={ac}>Planlamayı düzenle</Dugme></div>}
    </div>
  );
}

/* ---------------- Adım 2-3: yapı ve işlev ---------------- */

interface YapiDegerleri {
  ogeler: { sira: number; tur: PfmeaIsOgesiTuru; ad: string }[];
  islevler: { sira: number; isOgesiSira: string; metin: string; balonNo: string }[];
}

// Bir operasyonun 4M öğeleri ve işlevleri düzenlenir; öbür operasyonlar olduğu gibi gönderilir (yapı bütün yazılır).
function YapiFormu({ no, veri, pfmea, op, kapat }: { no: number; veri: PfmeaCevabi; pfmea: Pfmea; op: { opNo: number; ad: string }; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const form = useForm<YapiDegerleri, { surum: number }>({
    ilk: {
      ogeler: pfmea.isOgeleri.filter((o) => o.opNo === op.opNo).map(({ sira, tur, ad }) => ({ sira, tur, ad })),
      islevler: pfmea.islevler.filter((i) => i.opNo === op.opNo)
        .map((i) => ({ sira: i.sira, isOgesiSira: i.isOgesiSira === null ? '' : String(i.isOgesiSira), metin: i.metin, balonNo: i.balonNo === null ? '' : String(i.balonNo) })),
    },
    hataIletisi: 'Yapı kaydedilemedi.',
    dogrula: (d) => {
      const h: Record<string, string> = {};
      d.ogeler.forEach((o, i) => { if (o.ad.trim() === '') h[`ogeler.${String(i)}.ad`] = 'İş öğesi adı yazılmalı.'; });
      d.islevler.forEach((x, i) => { if (x.metin.trim() === '') h[`islevler.${String(i)}.metin`] = 'İşlev yazılmalı.'; });
      return h;
    },
    // Sunucunun alan yolu bütün yapının sırasıdır, formdaki operasyonunki değil: genel hata olarak gösterilir.
    alanEsle: () => null,
    kaydet: async (d) => {
      const c = await adimYaz(no, 'yapi', {
        surum: pfmea.surum,
        isOgeleri: [...pfmea.isOgeleri.filter((o) => o.opNo !== op.opNo), ...d.ogeler.map((o) => ({ ...o, opNo: op.opNo, ad: o.ad.trim() }))],
        islevler: [...pfmea.islevler.filter((i) => i.opNo !== op.opNo), ...d.islevler.map((i) => ({
          sira: i.sira, opNo: op.opNo, isOgesiSira: i.isOgesiSira === '' ? null : Number(i.isOgesiSira), metin: i.metin.trim(),
          balonNo: i.balonNo === '' ? null : Number(i.balonNo),
        }))],
      }, istekKimligi);
      await istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) });
      return c;
    },
    basarili: () => { bildirim.bildir('tamam', `OP ${String(op.opNo)} yapısı kaydedildi.`); kapat(); },
  });
  const { ogeler, islevler } = form.degerler;
  const ogeYaz = (i: number, yama: Partial<YapiDegerleri['ogeler'][number]>) => { form.degistir({ ogeler: ogeler.map((o, j) => (j === i ? { ...o, ...yama } : o)) }); };
  const islevYaz = (i: number, yama: Partial<YapiDegerleri['islevler'][number]>) => { form.degistir({ islevler: islevler.map((x, j) => (j === i ? { ...x, ...yama } : x)) }); };
  const ogeSil = (sira: number) => {
    form.degistir({ ogeler: ogeler.filter((o) => o.sira !== sira), islevler: islevler.map((x) => (x.isOgesiSira === String(sira) ? { ...x, isOgesiSira: '' } : x)) });
  };
  const turSecenekleri = (Object.keys(IS_OGESI_TURU) as PfmeaIsOgesiTuru[]).map((t) => ({ deger: t, baslik: IS_OGESI_TURU[t] }));
  const ogeSecenekleri = ogeler.map((o) => ({ deger: String(o.sira), baslik: `${IS_OGESI_TURU[o.tur]} · ${o.ad.trim() === '' ? 'adsız' : o.ad}` }));
  const balonSecenekleri = veri.balonlar.map((b) => ({ deger: String(b.no), baslik: `${String(b.no)} · ${b.nominal}${b.sinif === null ? '' : ` · ${b.sinif}`}` }));
  const zincirde = new Set(pfmea.satirlar.flatMap((s) => (s.nedenIsOgesiSira === null ? [] : [s.nedenIsOgesiSira])));
  return (
    <FormPenceresi acik kapat={kapat} baslik={`Yapı ve işlev · OP ${String(op.opNo)} ${op.ad}`} form={form}>
      <p className="tc-proses-not">Adım 2: operasyonu yapan 4M öğeleri. Adım 3: operasyonun ve öğelerin işlevi, gerekiyorsa karakteristik (balon). Kayıt yeni PFMEA sürümü açar.</p>
      <fieldset className="tc-proses-form-liste">
        <legend>İş öğeleri (4M)</legend>
        {ogeler.map((o, i) => (
          <div key={o.sira} className="tc-proses-form-satir">
            <Secim etiket="Tür" value={o.tur} secenekler={turSecenekleri} onChange={(e) => { ogeYaz(i, { tur: e.target.value as PfmeaIsOgesiTuru }); }} />
            <Girdi etiket="Öğe" maxLength={120} value={o.ad} hata={form.hata(`ogeler.${String(i)}.ad`)} onChange={(e) => { ogeYaz(i, { ad: e.target.value }); }} />
            <Dugme simge="trash" aria-label={`${o.ad.trim() === '' ? `Öğe ${String(i + 1)}` : o.ad} sil`} disabled={zincirde.has(o.sira)}
              title={zincirde.has(o.sira) ? 'Bir hata zincirinin nedeni; önce zinciri değiştirin.' : undefined} onClick={() => { ogeSil(o.sira); }} />
          </div>
        ))}
        <Dugme simge="plus" onClick={() => {
          form.degistir({ ogeler: [...ogeler, { sira: yeniSira([...pfmea.isOgeleri, ...ogeler]), tur: 'makine', ad: '' }] });
        }}>Öğe ekle</Dugme>
      </fieldset>
      <fieldset className="tc-proses-form-liste">
        <legend>İşlevler</legend>
        {islevler.map((x, i) => (
          <div key={x.sira} className="tc-proses-form-satir">
            <Girdi etiket="İşlev" maxLength={200} value={x.metin} hata={form.hata(`islevler.${String(i)}.metin`)} onChange={(e) => { islevYaz(i, { metin: e.target.value }); }} />
            <Secim etiket="İş öğesi" value={x.isOgesiSira} bosSecenek="Operasyonun kendisi" secenekler={ogeSecenekleri} onChange={(e) => { islevYaz(i, { isOgesiSira: e.target.value }); }} />
            <Secim etiket="Karakteristik" value={x.balonNo} bosSecenek="Yok" secenekler={balonSecenekleri} onChange={(e) => { islevYaz(i, { balonNo: e.target.value }); }} />
            <Dugme simge="trash" aria-label={`İşlev ${String(i + 1)} sil`} onClick={() => { form.degistir({ islevler: islevler.filter((_, j) => j !== i) }); }} />
          </div>
        ))}
        <Dugme simge="plus" onClick={() => {
          form.degistir({ islevler: [...islevler, { sira: yeniSira([...pfmea.islevler, ...islevler]), isOgesiSira: '', metin: '', balonNo: '' }] });
        }}>İşlev ekle</Dugme>
      </fieldset>
    </FormPenceresi>
  );
}

function Yapi({ veri, pfmea, operasyonlar, yazabilir, duzenle }: {
  veri: PfmeaCevabi; pfmea: Pfmea; operasyonlar: readonly ProsesOperasyonu[]; yazabilir: boolean; duzenle: (op: { opNo: number; ad: string }) => void;
}) {
  // Rotadan kalkmış operasyonun yapısı da görünür, silinebilsin diye.
  const ops = operasyonlar.filter((o) => !o.fason).map((o) => ({ opNo: o.opNo, ad: o.ad }));
  for (const n of new Set([...pfmea.isOgeleri, ...pfmea.islevler].map((x) => x.opNo))) if (!ops.some((o) => o.opNo === n)) ops.push({ opNo: n, ad: 'rotada yok' });
  ops.sort((a, b) => a.opNo - b.opNo);
  if (ops.length === 0) return <DurumKutusu durum="bos" mesaj="Yürürlükte rota yok: yapı operasyonlardan kurulur." />;
  const balon = (no: number | null) => (no === null ? null : veri.balonlar.find((b) => b.no === no) ?? null);
  const islevMetni = (i: Pfmea['islevler'][number]) => {
    const b = balon(i.balonNo);
    return <>{i.metin}{i.balonNo !== null && <small> · karakteristik {i.balonNo}{b === null ? '' : ` ${b.nominal}`}</small>}</>;
  };
  return (
    <ol className="tc-proses-pf-agac" aria-label="Yapı ağacı">
      {ops.map((op) => {
        const ogeler = pfmea.isOgeleri.filter((o) => o.opNo === op.opNo);
        const opIslevleri = pfmea.islevler.filter((i) => i.opNo === op.opNo && i.isOgesiSira === null);
        return (
          <li key={op.opNo} className="tc-proses-pf-agac-op">
            <div className="tc-proses-pf-agac-baslik">
              <h4>OP {op.opNo} · {op.ad}</h4>
              {yazabilir && <Dugme simge="edit" aria-label={`OP ${String(op.opNo)} yapısını düzenle`} onClick={() => { duzenle(op); }} />}
            </div>
            {ogeler.length === 0 && opIslevleri.length === 0 ? <p className="tc-proses-not">Öğe ve işlev yok.</p> : (
              <ul>
                {opIslevleri.map((i) => <li key={`i${String(i.sira)}`} className="tc-proses-pf-agac-islev">{islevMetni(i)}</li>)}
                {ogeler.map((o) => (
                  <li key={`o${String(o.sira)}`}>
                    <span className="tc-proses-pf-agac-oge"><Rozet ton="bilgi" gorunum="cizgi">{IS_OGESI_TURU[o.tur]}</Rozet>{o.ad}</span>
                    <ul>
                      {pfmea.islevler.filter((i) => i.isOgesiSira === o.sira).map((i) => <li key={i.sira} className="tc-proses-pf-agac-islev">{islevMetni(i)}</li>)}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------- Sayfa ---------------- */

type Pencere = { tur: 'planlama' } | { tur: 'yapi'; op: { opNo: number; ad: string } } | null;

function Adimlar({ parca, veri }: { parca: ProsesParcaCevabi; veri: PfmeaCevabi }) {
  const yazabilir = useYetki().var('proses.pfmea-yaz');
  const [adim, adimYazdir] = useState<Adim>(veri.pfmea === null ? 'planlama' : 'risk');
  const [pencere, pencereYaz] = useState<Pencere>(null);
  const pfmea = veri.pfmea;
  const durum = adimDurumu(pfmea);
  const no = parca.malzeme.no;
  return (
    <>
      {/* Dar ekranda yedi satırlık şerit içeriği ilk ekrandan iter: yerine tek satır sıradaki adım. */}
      <div className="tc-proses-pf-serit"><AsamaSeridi etiket="PFMEA adımları" asamalar={ADIMLAR} sira={durum.sira} bilgi={durum.bilgi} /></div>
      <p className="tc-proses-pf-adim-ozet">
        <b>{Math.min(durum.sira, ADIMLAR.length)}/{ADIMLAR.length} adım</b>
        {durum.sira < ADIMLAR.length && (() => {
          const sirada = `Sırada: ${ADIMLAR[durum.sira] ?? ''}${durum.bilgi[durum.sira] === null ? '' : ` · ${String(durum.bilgi[durum.sira])}`}`;
          return <span title={sirada}>{sirada}</span>;
        })()}
      </p>
      <Sekmeler etiket="PFMEA adımı" secili={adim} sec={adimYazdir} sekmeler={[
        { anahtar: 'planlama', baslik: '1 Planlama', simge: 'flag' },
        { anahtar: 'yapi', baslik: '2-3 Yapı ve işlev', simge: 'layers' },
        { anahtar: 'risk', baslik: '4-6 Hata, risk, aksiyon', simge: 'alert' },
        { anahtar: 'sonuc', baslik: '7 Sonuç', simge: 'lock' },
      ]} />
      {adim === 'planlama' && <Planlama pfmea={pfmea} yazabilir={yazabilir} ac={() => { pencereYaz({ tur: 'planlama' }); }} />}
      {adim === 'yapi' && (pfmea === null ? <DurumKutusu durum="bos" mesaj="Yapı için önce PFMEA'yı planlamayla başlatın." />
        : <Yapi veri={veri} pfmea={pfmea} operasyonlar={parca.operasyonlar} yazabilir={yazabilir} duzenle={(op) => { pencereYaz({ tur: 'yapi', op }); }} />)}
      {adim === 'risk' && <PfmeaSekmesi parca={parca} />}
      {adim === 'sonuc' && (pfmea === null ? <DurumKutusu durum="bos" mesaj="Sonuç için önce PFMEA'yı planlamayla başlatın." />
        : <PfmeaSonuc no={no} veri={veri} pfmea={pfmea} yazabilir={yazabilir} />)}
      {pencere?.tur === 'planlama' && <PlanlamaFormu no={no} pfmea={pfmea} kapat={() => { pencereYaz(null); }} />}
      {pencere?.tur === 'yapi' && pfmea !== null && <YapiFormu no={no} veri={veri} pfmea={pfmea} op={pencere.op} kapat={() => { pencereYaz(null); }} />}
    </>
  );
}

// PFMEA sayfası (3923-2, 3923-4): AIAG-VDA yedi adım; parça adreste (?malzemeNo=).
export function PfmeaSayfasi() {
  const [arama, aramaYaz] = useSearchParams();
  const no = adrestekiParca(arama.get('malzemeNo'));
  const [secilen, secilenYaz] = useState<SeciliKayit | null>(null);
  const parcaSorgusu = useQuery({
    queryKey: anahtarlar.parca(no ?? 0, null),
    queryFn: () => api.get<ProsesParcaCevabi>(`/proses/parca?malzemeNo=${String(no ?? 0)}`),
    enabled: no !== null,
  });
  const pfmeaSorgusu = useQuery({
    queryKey: anahtarlar.pfmea(no ?? 0),
    queryFn: () => api.get<PfmeaCevabi>(`/proses/pfmea?malzemeNo=${String(no ?? 0)}`),
    enabled: no !== null,
  });
  const m = parcaSorgusu.data?.malzeme;
  const parca: SeciliKayit | null = no === null ? null : secilen?.id === no ? secilen : m !== undefined ? { id: m.no, kod: m.kod, ad: m.ad ?? '' } : null;
  const sec = (k: SeciliKayit | null) => { secilenYaz(k); aramaYaz(k === null ? {} : { malzemeNo: String(k.id) }); };
  const hata = parcaSorgusu.error ?? pfmeaSorgusu.error;
  return (
    <Kart baslik={m === undefined || m.no !== no ? 'PFMEA' : `PFMEA · ${m.kod}`} simge="alert">
      <div className="tc-proses">
        <div className="tc-proses-secim">
          <MalzemeSecici etiket="Parça" deger={parca} sec={(k) => sec(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad })} yerTutucu="Parça seçin" />
        </div>
        {no === null ? <DurumKutusu durum="bos" mesaj="PFMEA'sını görmek için parça seçin." />
          : hata !== null ? <DurumKutusu durum="hata" hata={hata} yenile={() => { void parcaSorgusu.refetch(); void pfmeaSorgusu.refetch(); }} />
          : parcaSorgusu.data === undefined || pfmeaSorgusu.data === undefined ? <DurumKutusu durum="yukleniyor" />
          : <Adimlar key={no} parca={parcaSorgusu.data} veri={pfmeaSorgusu.data} />}
      </div>
    </Kart>
  );
}
