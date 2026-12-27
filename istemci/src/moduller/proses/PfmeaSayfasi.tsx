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
import { useAcilisParcasi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ApTablosuFormu, PfmeaFormu, pfmeaYaz } from './PfmeaFormu.tsx';
import { PfmeaMatrisi, pfmeaCsv } from './PfmeaSekmesi.tsx';
import { OperasyonBagla } from './OperasyonBagla.tsx';
import { PfmeaListesi } from './PfmeaListesi.tsx';
import { PfmeaSonuc } from './PfmeaSonuc.tsx';
import { IS_OGESI_TURU, adimDurumlari, adimEtiketi, adimNo, listeKur, opAnahtari, rotaAdimlari, sonYayin, yeniSira, type AdimDurumu, type RotaAdimi } from './pfmea.ts';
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

const planDegerleri = (p: Pfmea | null): PlanDegerleri => ({
  kapsam: p?.kapsam ?? '', baslangic: p?.baslangic ?? '', hedefTarih: p?.hedefTarih ?? '', ekip: (p?.ekip ?? []).map((e) => ({ ad: e.ad, gorev: e.gorev ?? '' })),
});

function PlanlamaFormu({ no, pfmea: canli, kapat }: { no: number; pfmea: Pfmea | null; kapat: () => void }) {
  // Sürüm bütün PFMEA'nındır; zincirin ya da yapının değişmesi planlamayı yazmaya engel değildir. Bu sırada başlatılan PFMEA çakışmadır.
  const { kayit: pfmea, yeni, al } = useAcilisParcasi(canli, (p) => (p === null ? null : planDegerleri(p)));
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const form = useForm<PlanDegerleri, { surum: number }>({
    ilk: planDegerleri(pfmea),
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
    hatada: (h) => { if (eskiSurumHatasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) }); },
  });
  const ekip = form.degerler.ekip;
  const ekipYaz = (i: number, yama: Partial<PlanDegerleri['ekip'][number]>) => { form.degistir({ ekip: ekip.map((e, j) => (j === i ? { ...e, ...yama } : e)) }); };
  return (
    <FormPenceresi acik kapat={kapat} baslik={pfmea === null ? 'PFMEA başlat · Planlama' : 'Planlama'} form={form} yazilanDurur={yeni === null}
      {...(yeni ? { yenile: () => { al(yeni); form.sifirla(planDegerleri(yeni)); } } : {})}>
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
function YapiFormu({ no, veri, pfmea: canli, op, kapat }: { no: number; veri: PfmeaCevabi; pfmea: Pfmea; op: RotaAdimi; kapat: () => void }) {
  // Yapı bütün yazılır ve yeni öğenin sırası listenin sonundan verilir: başka operasyonun öğesi değişse de önce yenilenir.
  const { kayit: pfmea, yeni, al } = useAcilisParcasi(canli, (p) => [p.isOgeleri, p.islevler]);
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const bunun = (x: { operasyonId: number | null; opNo: number }) => opAnahtari(x) === op.anahtar;
  const degerleri = (p: Pfmea): YapiDegerleri => ({
    ogeler: p.isOgeleri.filter(bunun).map(({ sira, tur, ad }) => ({ sira, tur, ad })),
    islevler: p.islevler.filter(bunun)
      .map((i) => ({ sira: i.sira, isOgesiSira: i.isOgesiSira === null ? '' : String(i.isOgesiSira), metin: i.metin, balonNo: i.balonNo === null ? '' : String(i.balonNo) })),
  });
  const form = useForm<YapiDegerleri, { surum: number }>({
    ilk: degerleri(pfmea),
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
        isOgeleri: [...pfmea.isOgeleri.filter((o) => !bunun(o)), ...d.ogeler.map((o) => ({ ...o, operasyonId: op.operasyonId, opNo: op.opNo, ad: o.ad.trim() }))],
        islevler: [...pfmea.islevler.filter((i) => !bunun(i)), ...d.islevler.map((i) => ({
          sira: i.sira, operasyonId: op.operasyonId, opNo: op.opNo, isOgesiSira: i.isOgesiSira === '' ? null : Number(i.isOgesiSira), metin: i.metin.trim(),
          balonNo: i.balonNo === '' ? null : Number(i.balonNo),
        }))],
      }, istekKimligi);
      await istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) });
      return c;
    },
    basarili: () => { bildirim.bildir('tamam', `${adimEtiketi(op)} yapısı kaydedildi.`); kapat(); },
    hatada: (h) => { if (eskiSurumHatasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) }); },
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
    <FormPenceresi acik kapat={kapat} baslik={`Yapı ve işlev · ${adimEtiketi(op)}`} form={form} yazilanDurur={yeni === null}
      {...(yeni ? { yenile: () => { al(yeni); form.sifirla(degerleri(yeni)); } } : {})}>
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
function Rota({ adimlar, pfmea, yazabilir, yapi, bagla }: {
  adimlar: readonly RotaAdimi[]; pfmea: Pfmea; yazabilir: boolean; yapi: (a: RotaAdimi) => void; bagla: (a: RotaAdimi) => void;
}) {
  if (adimlar.length === 0) return <DurumKutusu durum="bos" mesaj="Yürürlükte rota yok: PFMEA rota adımlarından kurulur." />;
  return (
    <ol className="tc-proses-pf-rota" aria-label="Rota adımları">
      {adimlar.map((a) => {
        const zs = pfmea.satirlar.filter((s) => opAnahtari(s) === a.anahtar);
        const yuksek = zs.filter((s) => s.oncelik === 'yuksek').length;
        const oge = pfmea.isOgeleri.filter((o) => opAnahtari(o) === a.anahtar).length;
        const islev = pfmea.islevler.filter((i) => opAnahtari(i) === a.anahtar).length;
        return (
          <li key={a.anahtar} className="tc-proses-pf-adim" data-fason={a.fason ? '' : undefined} data-yok={zs.length === 0 || a.durum !== 'rotada' ? '' : undefined}>
            <span className="tc-proses-pf-adim-ust">
              <span className="tc-proses-pf-adim-no">{a.durum === 'kalkan' ? 'OP —' : adimNo(a)}</span>
              {yazabilir && a.durum !== 'belirsiz' && <Dugme simge="layers" aria-label={`${a.durum === 'rotada' ? adimNo(a) : a.ad} yapı ve işlev`} title="Yapı ve işlev" onClick={() => { yapi(a); }} />}
            </span>
            <b className="tc-proses-pf-adim-ad" title={a.ad}>{a.durum === 'belirsiz' ? 'Operasyonu belirsiz' : a.ad}</b>
            <span className="tc-proses-pf-adim-alt" title={a.tezgah ?? undefined}>{a.fason ? 'Dış işlem' : a.durum === 'kalkan' ? 'Rotadan kalktı' : a.durum === 'belirsiz' ? 'Yeri bilinmiyor' : (a.tezgah ?? 'Kaynak yok')}</span>
            <span className="tc-proses-pf-adim-alt">{oge} öğe · {islev} işlev</span>
            <span className="tc-proses-pf-adim-say">
              {a.fason && <span className="tc-proses-pf-adim-fason"><Simge ad="truck" />Fason</span>}
              {zs.length === 0 && a.durum === 'rotada' ? <span className="tc-proses-pf-yok"><Simge ad="alert" />Zincir yok</span> : <span className="tc-proses-pf-adim-sayi">{zs.length} zincir</span>}
              {yuksek > 0 && <span className="tc-proses-pf-adim-sayi" data-yuksek="">{yuksek} Yüksek</span>}
            </span>
            {yazabilir && a.durum !== 'rotada' && <Dugme simge="route" aria-label={`${adimEtiketi(a)} kayıtlarını operasyona bağla`} title="Operasyona bağla" onClick={() => { bagla(a); }}>Bağla</Dugme>}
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

type Pencere = { tur: 'planlama' } | { tur: 'yapi' | 'bagla'; op: RotaAdimi } | { tur: 'satir'; satir: PfmeaSatiri | null; op: string | null }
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
  const adimlar = rotaAdimlari(parca.operasyonlar, pfmea);
  const apDugmesi = yetki.var('proses.pfmea-ap-ayar') && (
    <Dugme simge="gear" onClick={() => { pencereYaz({ tur: 'ap' }); }}>Öncelik tablosu</Dugme>
  );
  const pencereler = (
    <>
      {pencere?.tur === 'planlama' && <PlanlamaFormu no={no} pfmea={pfmea} kapat={() => { pencereYaz(null); }} />}
      {pencere?.tur === 'ap' && <ApTablosuFormu kurallar={veri.apKurallari} kapat={() => { pencereYaz(null); }} />}
      {pfmea !== null && pencere?.tur === 'yapi' && <YapiFormu no={no} veri={veri} pfmea={pfmea} op={pencere.op} kapat={() => { pencereYaz(null); }} />}
      {pfmea !== null && pencere?.tur === 'bagla' && <OperasyonBagla no={no} pfmea={pfmea} adim={pencere.op} adimlar={adimlar} kapat={() => { pencereYaz(null); }} />}
      {pencere?.tur === 'satir' && (
        <PfmeaFormu malzemeNo={no} veri={veri} operasyonlar={parca.operasyonlar} satir={pencere.satir} {...(pencere.op === null ? {} : { op: pencere.op })}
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

  const rotada = adimlar.filter((a) => a.durum === 'rotada');
  const son = sonYayin(pfmea);
  return (
    <div className="tc-proses-pf">
      <div className="tc-proses-pf-arac tc-proses-pf-ust">
        <Dugme simge="download" disabled={pfmea.satirlar.length === 0} onClick={() => { pfmeaCsv(veri, parca, pfmea.satirlar); }}>CSV</Dugme>
        {apDugmesi}
        <Dugme simge="lock" onClick={() => { pencereYaz({ tur: 'yayin' }); }}>{yazabilir ? 'Yayınla' : 'Revizyonlar'}</Dugme>
        {yazabilir && <Dugme tur="birincil" simge="plus" onClick={() => { pencereYaz({ tur: 'satir', satir: null, op: null }); }}>Zincir ekle</Dugme>}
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
          2 · Rota <small>{rotada.length} adım · fason {rotada.filter((a) => a.fason).length} · zincirsiz {rotada.filter((a) => !pfmea.satirlar.some((s) => opAnahtari(s) === a.anahtar)).length}{adimlar.length > rotada.length && ` · bağlanacak ${String(adimlar.length - rotada.length)}`}</small>
        </h3>
        <Rota adimlar={adimlar} pfmea={pfmea} yazabilir={yazabilir} yapi={(a) => { pencereYaz({ tur: 'yapi', op: a }); }} bagla={(a) => { pencereYaz({ tur: 'bagla', op: a }); }} />
      </section>
      <section className="tc-proses-pf-bolum" aria-labelledby="pf-b3">
        <h3 id="pf-b3" className="tc-proses-pf-bolum-bas">3 · Hata zincirleri <small>adım 4-6 tek tabloda{son === undefined ? '' : ` · son yayın Rev ${String(son.revizyon)}`}</small></h3>
        {pfmea.satirlar.length === 0 && adimlar.length === 0 ? <DurumKutusu durum="bos" mesaj="PFMEA'da henüz hata zinciri yok." /> : (
          <PfmeaMatrisi parca={parca} veri={veri} pfmea={pfmea} yazabilir={yazabilir}
            duzenle={(s) => { pencereYaz({ tur: 'satir', satir: s, op: null }); }}
            ekle={(a) => { pencereYaz({ tur: 'satir', satir: null, op: a.anahtar }); }}
            bagla={(a) => { pencereYaz({ tur: 'bagla', op: a }); }}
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
