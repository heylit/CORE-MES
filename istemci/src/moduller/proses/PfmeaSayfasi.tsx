import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type {
  PfmeaCevabi, PfmeaIsOgesiTuru, PfmeaPlanlamaGovdesi, PfmeaSatiri, PfmeaYapiGovdesi, ProsesParcaCevabi,
} from '#paylasilan/sozlesme/proses.ts';
import {
  CokSatir, Dugme, DurumKutusu, FormPenceresi, Girdi, Kart, MalzemeSecici, OnayPenceresi, Pencere, Secim, Simge, useBildirim, type SeciliKayit,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ApTablosuFormu, PfmeaFormu, pfmeaYaz } from './PfmeaFormu.tsx';
import { PfmeaMatrisi, pfmeaCsv } from './PfmeaSekmesi.tsx';
import { PfmeaListesi } from './PfmeaListesi.tsx';
import { PfmeaSonuc } from './PfmeaSonuc.tsx';
import { IS_OGESI_TURU, adimDurumlari, listeKur, rotaAdimlari, sonYayin, yeniSira, type AdimDurumu, type RotaAdimi } from './pfmea.ts';
import { adrestekiParca } from './yollar.ts';
import './proses.css';

type Pfmea = NonNullable<PfmeaCevabi['pfmea']>;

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

// Planlama (adım 1) eşit kutularda: etiket üstte, değer altta (4053).
function Planlama({ pfmea, yazabilir, ac }: { pfmea: Pfmea; yazabilir: boolean; ac: () => void }) {
  const son = sonYayin(pfmea);
  const ekip = pfmea.ekip.length === 0 ? '—' : pfmea.ekip.map((e) => (e.gorev === null ? e.ad : `${e.ad} (${e.gorev})`)).join(', ');
  const kutular: { etiket: string; deger: string }[] = [
    { etiket: 'Kapsam', deger: pfmea.kapsam ?? '—' },
    { etiket: 'Ekip', deger: ekip },
    { etiket: 'Başlangıç · hedef', deger: `${gun(pfmea.baslangic)} · ${gun(pfmea.hedefTarih)}` },
    { etiket: 'Sürüm', deger: `${String(pfmea.surum)} · ${new Date(pfmea.guncelleme).toLocaleDateString('tr-TR')}` },
    { etiket: 'Son yayın', deger: son === undefined ? 'Yayın yok' : son.pfmeaSurum === pfmea.surum ? `Rev ${String(son.revizyon)}` : `Rev ${String(son.revizyon)} · sonra değişti` },
  ];
  return (
    <dl className="tc-proses-pf-bilgi">
      {kutular.map((k) => <div key={k.etiket}><dt>{k.etiket}</dt><dd title={k.deger}>{k.deger}</dd></div>)}
      {yazabilir && <div className="tc-proses-pf-bilgi-eylem"><Dugme simge="edit" onClick={ac}>Düzenle</Dugme></div>}
    </dl>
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

// Rota (4053): bütün adımlar aynı boyda kutu, fason dahil; zincirsiz adım uyarır. Yapı (adım 2-3) adımın kutusundan düzenlenir.
function Rota({ adimlar, pfmea, yazabilir, yapi }: {
  adimlar: readonly RotaAdimi[]; pfmea: Pfmea; yazabilir: boolean; yapi: (a: RotaAdimi) => void;
}) {
  if (adimlar.length === 0) return <DurumKutusu durum="bos" mesaj="Yürürlükte rota yok: PFMEA rota adımlarından kurulur." />;
  return (
    <ol className="tc-proses-pf-rota" aria-label="Rota adımları">
      {adimlar.map((a) => {
        const zs = pfmea.satirlar.filter((s) => s.opNo === a.opNo);
        const yuksek = zs.filter((s) => s.oncelik === 'yuksek').length;
        const oge = pfmea.isOgeleri.filter((o) => o.opNo === a.opNo).length;
        const islev = pfmea.islevler.filter((i) => i.opNo === a.opNo).length;
        return (
          <li key={a.opNo} className="tc-proses-pf-adim" data-fason={a.fason ? '' : undefined} data-yok={zs.length === 0 ? '' : undefined}>
            <span className="tc-proses-pf-adim-ust">
              <span className="tc-proses-pf-adim-no">OP {a.opNo}</span>
              {yazabilir && <Dugme simge="layers" aria-label={`OP ${String(a.opNo)} yapı ve işlev`} title="Yapı ve işlev" onClick={() => { yapi(a); }} />}
            </span>
            <b className="tc-proses-pf-adim-ad" title={a.ad}>{a.ad}</b>
            <span className="tc-proses-pf-adim-alt" title={a.tezgah ?? undefined}>{a.fason ? 'Dış işlem' : a.rotadaYok ? 'Rotadan kalktı' : (a.tezgah ?? 'Kaynak yok')}</span>
            <span className="tc-proses-pf-adim-alt">{oge} öğe · {islev} işlev</span>
            <span className="tc-proses-pf-adim-say">
              {a.fason && <span className="tc-proses-pf-adim-fason"><Simge ad="truck" />Fason</span>}
              {zs.length === 0 ? <span className="tc-proses-pf-yok"><Simge ad="alert" />Zincir yok</span> : <span className="tc-proses-pf-adim-sayi">{zs.length} zincir</span>}
              {yuksek > 0 && <span className="tc-proses-pf-adim-sayi" data-yuksek="">{yuksek} Yüksek</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------- Adım şeridi (4182) ---------------- */

// Hangi adımda ne eksik ilk bakışta görünsün: kutu eksiği söyler, tıklayınca o adımın bölümüne gider (7 yayın penceresini açar).
const BOLUM: Record<number, string> = { 1: 'pf-b1', 2: 'pf-b2', 3: 'pf-b2', 4: 'pf-b3', 5: 'pf-b3', 6: 'pf-b3' };
function AdimSeridi({ durumlar, sonuc }: { durumlar: readonly AdimDurumu[]; sonuc: () => void }) {
  const git = (no: number) => {
    const id = BOLUM[no];
    if (id === undefined) { sonuc(); return; }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return (
    <ol className="tc-proses-pf-serit" aria-label="AIAG-VDA adımları">
      {durumlar.map((d) => (
        <li key={d.no}>
          <button type="button" className="tc-proses-pf-serit-adim" data-eksik={d.eksik === null ? undefined : ''} onClick={() => { git(d.no); }}
            aria-label={`Adım ${String(d.no)} ${d.ad}: ${d.eksik ?? 'tamam'}`}>
            <span className="tc-proses-pf-serit-no">{d.no}<Simge ad={d.eksik === null ? 'check' : 'alert'} /></span>
            <b className="tc-proses-pf-serit-ad">{d.ad}</b>
            <span className="tc-proses-pf-serit-durum" title={d.eksik ?? undefined}>{d.eksik ?? 'Tamam'}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/* ---------------- Sayfa ---------------- */

type Pencere = { tur: 'planlama' } | { tur: 'yapi'; op: { opNo: number; ad: string } } | { tur: 'satir'; satir: PfmeaSatiri | null; opNo: number | null }
  | { tur: 'sil'; satir: PfmeaSatiri } | { tur: 'ap' } | { tur: 'yayin' } | null;

// Tek ekran (4053 a): 1 planlama, 2 rota, 3 hata zincirleri tek tabloda; yayın ve revizyonlar yan pencerede.
function PfmeaEkrani({ parca, veri }: { parca: ProsesParcaCevabi; veri: PfmeaCevabi }) {
  const yetki = useYetki();
  const yazabilir = yetki.var('proses.pfmea-yaz');
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [pencere, pencereYaz] = useState<Pencere>(null);
  const [siliniyor, siliniyorYaz] = useState(false);
  const [gerekceler, gerekcelerYaz] = useState<ReadonlyMap<number, string>>(new Map());
  const pfmea = veri.pfmea;
  const no = parca.malzeme.no;
  const apDugmesi = yetki.var('proses.pfmea-ap-ayar') && (
    <Dugme simge="gear" onClick={() => { pencereYaz({ tur: 'ap' }); }}>Öncelik tablosu</Dugme>
  );
  const pencereler = (
    <>
      {pencere?.tur === 'planlama' && <PlanlamaFormu no={no} pfmea={pfmea} kapat={() => { pencereYaz(null); }} />}
      {pencere?.tur === 'ap' && <ApTablosuFormu kurallar={veri.apKurallari} kapat={() => { pencereYaz(null); }} />}
      {pfmea !== null && pencere?.tur === 'yapi' && <YapiFormu no={no} veri={veri} pfmea={pfmea} op={pencere.op} kapat={() => { pencereYaz(null); }} />}
      {pencere?.tur === 'satir' && (
        <PfmeaFormu malzemeNo={no} veri={veri} operasyonlar={parca.operasyonlar} satir={pencere.satir} {...(pencere.opNo === null ? {} : { opNo: pencere.opNo })}
          kapat={() => { pencereYaz(null); }} />
      )}
      {pfmea !== null && pencere?.tur === 'sil' && (
        <OnayPenceresi acik baslik="Hata zinciri silinsin mi?" onayMetni="Sil" tehlikeli yukleniyor={siliniyor} vazgec={() => { pencereYaz(null); }}
          onayla={() => {
            siliniyorYaz(true);
            void pfmeaYaz(no, { surum: pfmea.surum, satirlar: listeKur(pfmea.satirlar, pencere.satir.sira, null) })
              .then(async () => { await istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) }); bildirim.bildir('tamam', 'Hata zinciri silindi.'); pencereYaz(null); })
              .catch((e: unknown) => { bildirim.bildir('hata', hataIletisi(e, 'PFMEA kaydedilemedi.')); })
              .finally(() => { siliniyorYaz(false); });
          }}>
          <p>"{pencere.satir.hataTuru}" zinciri PFMEA'dan çıkar; kayıt yeni sürüm açar.</p>
        </OnayPenceresi>
      )}
      {pfmea !== null && (
        <Pencere acik={pencere?.tur === 'yayin'} kapat={() => { pencereYaz(null); }} baslik="Yayın ve revizyonlar" tur="yan">
          <PfmeaSonuc no={no} veri={veri} pfmea={pfmea} operasyonlar={parca.operasyonlar} yazabilir={yazabilir} gerekceler={gerekceler} gerekcelerYaz={gerekcelerYaz} />
        </Pencere>
      )}
    </>
  );

  if (pfmea === null) {
    return (
      <div className="tc-proses-pf">
        <DurumKutusu durum="bos" mesaj="Bu parçada PFMEA başlatılmadı. PFMEA zorunlu değildir; müşteri ya da APQP projesi isterse başlatılır." />
        <div className="tc-proses-pf-arac">
          {yazabilir && <Dugme tur="birincil" simge="plus" onClick={() => { pencereYaz({ tur: 'planlama' }); }}>PFMEA başlat</Dugme>}
          {apDugmesi}
        </div>
        {pencereler}
      </div>
    );
  }

  const adimlar = rotaAdimlari(parca.operasyonlar, pfmea);
  const son = sonYayin(pfmea);
  return (
    <div className="tc-proses-pf">
      <div className="tc-proses-pf-arac tc-proses-pf-ust">
        <Dugme simge="download" disabled={pfmea.satirlar.length === 0} onClick={() => { pfmeaCsv(veri, parca, pfmea.satirlar); }}>CSV</Dugme>
        {apDugmesi}
        <Dugme simge="lock" onClick={() => { pencereYaz({ tur: 'yayin' }); }}>{yazabilir ? 'Yayınla' : 'Revizyonlar'}</Dugme>
        {yazabilir && <Dugme tur="birincil" simge="plus" onClick={() => { pencereYaz({ tur: 'satir', satir: null, opNo: null }); }}>Zincir ekle</Dugme>}
      </div>
      {veri.apKurallari.length === 0 && (
        <p className="tc-proses-uyari" data-ton="bilgi">
          <Simge ad="help" />Eylem önceliği tablosu boş: öncelik hesaplanmaz. Tabloyu yönetici "Öncelik tablosu" düğmesiyle girer.
        </p>
      )}
      <AdimSeridi durumlar={adimDurumlari(pfmea, adimlar, veri.apKurallari.length > 0, tesisGunu(Date.now()))} sonuc={() => { pencereYaz({ tur: 'yayin' }); }} />
      <section className="tc-proses-pf-bolum" aria-labelledby="pf-b1">
        <h3 id="pf-b1" className="tc-proses-pf-bolum-bas">1 · Planlama</h3>
        <Planlama pfmea={pfmea} yazabilir={yazabilir} ac={() => { pencereYaz({ tur: 'planlama' }); }} />
      </section>
      <section className="tc-proses-pf-bolum" aria-labelledby="pf-b2">
        <h3 id="pf-b2" className="tc-proses-pf-bolum-bas">
          2 · Rota <small>{adimlar.length} adım · fason {adimlar.filter((a) => a.fason).length} · zincirsiz {adimlar.filter((a) => !pfmea.satirlar.some((s) => s.opNo === a.opNo)).length}</small>
        </h3>
        <Rota adimlar={adimlar} pfmea={pfmea} yazabilir={yazabilir} yapi={(a) => { pencereYaz({ tur: 'yapi', op: { opNo: a.opNo, ad: a.ad } }); }} />
      </section>
      <section className="tc-proses-pf-bolum" aria-labelledby="pf-b3">
        <h3 id="pf-b3" className="tc-proses-pf-bolum-bas">3 · Hata zincirleri <small>adım 4-6 tek tabloda{son === undefined ? '' : ` · son yayın Rev ${String(son.revizyon)}`}</small></h3>
        {pfmea.satirlar.length === 0 && adimlar.length === 0 ? <DurumKutusu durum="bos" mesaj="PFMEA'da henüz hata zinciri yok." /> : (
          <PfmeaMatrisi parca={parca} veri={veri} pfmea={pfmea} yazabilir={yazabilir}
            duzenle={(s) => { pencereYaz({ tur: 'satir', satir: s, opNo: null }); }}
            ekle={(opNo) => { pencereYaz({ tur: 'satir', satir: null, opNo }); }}
            sil={(s) => { pencereYaz({ tur: 'sil', satir: s }); }} />
        )}
      </section>
      {pencereler}
    </div>
  );
}

// PFMEA sayfası (3923-2, 3923-4, 4053): AIAG-VDA yedi adım tek ekranda; parça adreste (?malzemeNo=).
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
          <MalzemeSecici etiket="Parça" deger={parca} sec={(k) => sec(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad })} yerTutucu="Listede yoksa parça arayın" />
        </div>
        {no !== null && <div><Dugme simge="chev-left" onClick={() => { sec(null); }}>PFMEA listesi</Dugme></div>}
        {no === null ? <PfmeaListesi ac={(r) => { sec({ id: r.malzeme.no, kod: r.malzeme.kod, ad: r.malzeme.ad ?? '' }); }} />
          : hata !== null ? <DurumKutusu durum="hata" hata={hata} yenile={() => { void parcaSorgusu.refetch(); void pfmeaSorgusu.refetch(); }} />
          : parcaSorgusu.data === undefined || pfmeaSorgusu.data === undefined ? <DurumKutusu durum="yukleniyor" />
          : <PfmeaEkrani key={no} parca={parcaSorgusu.data} veri={pfmeaSorgusu.data} />}
      </div>
    </Kart>
  );
}
