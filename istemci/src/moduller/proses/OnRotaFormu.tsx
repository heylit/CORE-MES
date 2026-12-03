import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ON_ROTA_APARATLARI, ON_ROTA_DIS_TURLERI, ON_ROTA_OLCUM_ALETLERI, ON_ROTA_SERTIFIKALARI, ON_ROTA_TAKIMLARI, ON_ROTA_TEMIN_TIPLERI,
  type OnRotaAparati, type OnRotaDisTuru, type OnRotaOlcumAleti, type OnRotaSertifikasi, type OnRotaSinifi, type OnRotaTakimi, type OnRotaTeminTipi,
} from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import type {
  OnRotaCevabi, OnRotaEkleGovdesi, OnRotaKaydetGovdesi, OnRotaListeCevabi, OnRotaSecenekleriCevabi, OnRotaYazmaCevabi,
} from '#paylasilan/sozlesme/proses-on-rota.ts';
import { CokSatir, DurumKutusu, Dugme, FormPenceresi, Girdi, IsaretKutusu, MalzemeSecici, Secim, useBildirim, type SeciliKayit } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  APARAT_ADI, DIS_TUR_ADI, disariVarsayilan, karttanTanim, OLCUM_ADI, OPERASYON_GRUP_ADI, OPERASYON_GRUPLARI, SERTIFIKA_ADI, SINIF_ADI, TAKIM_ADI, TALASLI_SINIFLAR, talasliMi, TEMIN_ADI,
  tiptenDisTur, tiptenSinif, type TipOzeti,
} from './on-rota.ts';

type OnRota = OnRotaCevabi['onRota'];

interface OpSatiri {
  opNo: string; sinif: OnRotaSinifi; operasyonTipiId: string; tanim: string; disTur: string; standart: string; istasyonId: string;
  makineIdleri: number[]; aparat: string; takim: string; takimNotu: string; olcumAleti: string; ayarDk: string; birimDk: string;
  // Katalogdan kalkmış (pasif) tipin künyesi: listede yoksa adı yine görünür.
  eskiTip: { id: number; kod: string; ad: string | null } | null;
}
interface Degerler {
  tanim: string; parca: SeciliKayit | null; hamMalzeme: string; hamOlcu: string; sartnameNotu: string;
  ustId: string; balonNo: string; miktar: string; teminTipi: OnRotaTeminTipi; sertifikalar: OnRotaSertifikasi[]; notlar: string; operasyonlar: OpSatiri[];
}

const ondalik = (x: string | null): string => (x === null ? '' : String(Number(x)).replace('.', ','));
const sayiYaz = (x: string): number | null => (x.trim() === '' ? null : Number(x.replace(',', '.')));
const kimlikYaz = (x: string): number | null => (x === '' ? null : Number(x));

function bosOp(opNo: number): OpSatiri {
  return {
    opNo: String(opNo), sinif: 'diger', operasyonTipiId: '', tanim: '', disTur: '', standart: '', istasyonId: '', makineIdleri: [], aparat: '', takim: '',
    takimNotu: '', olcumAleti: '', ayarDk: '', birimDk: '', eskiTip: null,
  };
}

function ilkDegerler(r: OnRota | null, ustId: number | null): Degerler {
  if (r === null) {
    return {
      tanim: '', parca: null, hamMalzeme: '', hamOlcu: '', sartnameNotu: '', ustId: ustId === null ? '' : String(ustId), balonNo: '', miktar: ustId === null ? '' : '1',
      teminTipi: 'uretim', sertifikalar: [], notlar: '', operasyonlar: [bosOp(10)],
    };
  }
  return {
    tanim: r.tanim, parca: r.malzeme === null ? null : { id: r.malzeme.id, kod: r.malzeme.kod, ad: r.malzeme.ad ?? '' },
    hamMalzeme: r.hamMalzeme ?? '', hamOlcu: r.hamOlcu ?? '', sartnameNotu: r.sartnameNotu ?? '',
    ustId: r.ustId === null ? '' : String(r.ustId), balonNo: r.balonNo === null ? '' : String(r.balonNo), miktar: ondalik(r.miktar),
    teminTipi: r.teminTipi, sertifikalar: [...r.sertifikalar], notlar: r.notlar ?? '',
    operasyonlar: r.operasyonlar.map((o) => ({
      // Dış işlemin adı tanımda durur (ayrı alan sorulmaz); eski satırda tanım boşsa dış işlem adı gelir.
      opNo: String(o.opNo), sinif: o.sinif, operasyonTipiId: o.operasyonTipi === null ? '' : String(o.operasyonTipi.id), tanim: o.tanim ?? o.disIslem ?? '',
      eskiTip: o.operasyonTipi, disTur: o.disTur ?? '', standart: o.standart ?? '', istasyonId: o.istasyon === null ? '' : String(o.istasyon.id),
      makineIdleri: o.makineler.map((m) => m.id), aparat: o.aparat ?? '', takim: o.takim ?? '', takimNotu: o.takimNotu ?? '', olcumAleti: o.olcumAleti ?? '',
      ayarDk: ondalik(o.ayarDk), birimDk: ondalik(o.birimDk),
    })),
  };
}

function dogrula(d: Degerler): Record<string, string> {
  const h: Record<string, string> = {};
  if (d.parca === null && d.tanim.trim() === '') h['tanim'] = 'Parça kartı seçin ya da kartı yoksa parçanın adını yazın.';
  if (d.ustId !== '' && !(Number(d.miktar.replace(',', '.')) > 0)) h['miktar'] = 'Üst başına miktar sıfırdan büyük olmalı.';
  if (d.balonNo.trim() !== '' && !/^[0-9]{1,4}$/.test(d.balonNo.trim())) h['balonNo'] = '1-9999 arası tam sayı.';
  if (d.teminTipi === 'alim' && d.operasyonlar.length > 0) h['operasyonlar'] = 'Alım parçasının operasyonu olmaz.';
  const nolar = new Set<string>();
  d.operasyonlar.forEach((o, i) => {
    const n = Number(o.opNo);
    if (!Number.isInteger(n) || n < 1 || n > 9999) h[`operasyonlar.${String(i)}.opNo`] = '1-9999 arası tam sayı.';
    if (o.operasyonTipiId === '') h[`operasyonlar.${String(i)}.operasyonTipiId`] = 'Operasyon tipini seçin.';
    else if (nolar.has(o.opNo)) h[`operasyonlar.${String(i)}.opNo`] = 'Bu OP numarası iki kez yazılmış.';
    nolar.add(o.opNo);
    if (o.ayarDk.trim() !== '' && !(Number(o.ayarDk.replace(',', '.')) >= 0)) h[`operasyonlar.${String(i)}.ayarDk`] = 'Eksi olmayan sayı.';
    if (o.birimDk.trim() !== '' && !(Number(o.birimDk.replace(',', '.')) > 0)) h[`operasyonlar.${String(i)}.birimDk`] = 'Sıfırdan büyük sayı.';
    if (o.takimNotu.trim() !== '' && o.takim === '') h[`operasyonlar.${String(i)}.takim`] = 'Takım notu için takım durumu seçin.';
  });
  return h;
}

function govdeKur(d: Degerler, tipAdi: (id: string) => string | undefined): OnRotaEkleGovdesi {
  return {
    tanim: d.parca === null ? d.tanim : karttanTanim(d.parca), malzemeNo: d.parca?.id ?? null, hamMalzeme: d.hamMalzeme, hamOlcu: d.hamOlcu, sartnameNotu: d.sartnameNotu,
    ustId: kimlikYaz(d.ustId), balonNo: d.ustId === '' || d.balonNo.trim() === '' ? null : Number(d.balonNo),
    miktar: d.ustId === '' ? null : sayiYaz(d.miktar), teminTipi: d.teminTipi, sertifikalar: d.sertifikalar, notlar: d.notlar,
    operasyonlar: d.operasyonlar.map((o) => {
      const dis = o.sinif === 'dis';
      return {
        opNo: Number(o.opNo), sinif: o.sinif, operasyonTipiId: kimlikYaz(o.operasyonTipiId), tanim: o.tanim,
        disIslem: dis ? (o.tanim.trim() || tipAdi(o.operasyonTipiId) || null) : null,
        disTur: dis && o.disTur !== '' ? (o.disTur as OnRotaDisTuru) : null,
        standart: o.standart, istasyonId: dis ? null : kimlikYaz(o.istasyonId), makineIdleri: dis ? [] : o.makineIdleri,
        aparat: dis || o.aparat === '' ? null : (o.aparat as OnRotaAparati), takim: dis || o.takim === '' ? null : (o.takim as OnRotaTakimi), takimNotu: dis ? '' : o.takimNotu,
        olcumAleti: o.olcumAleti === '' ? null : (o.olcumAleti as OnRotaOlcumAleti), ayarDk: sayiYaz(o.ayarDk), birimDk: sayiYaz(o.birimDk),
      };
    }),
  };
}

type Tip = OnRotaSecenekleriCevabi['operasyonTipleri'][number];

// Operasyon tipi gruplu listedir (kesim, talaşlı, kaynak, kaplama, montaj, kalite...); ortak Secim grup çizmediği için alan burada kurulur.
function TipSecimi({ deger, tipler, eskiTip, hata, sec }: {
  deger: string; tipler: readonly Tip[]; eskiTip: OpSatiri['eskiTip']; hata: string | undefined; sec: (id: string) => void;
}) {
  const id = useId();
  const eskiGoster = eskiTip !== null && String(eskiTip.id) === deger && !tipler.some((t) => String(t.id) === deger);
  return (
    <div className={`tc-alan tc-proses-or-tip${hata ? ' tc-alan-hatali' : ''}`}>
      <label className="tc-alan-etiket" htmlFor={id}>Operasyon tipi<span className="tc-alan-zorunlu" aria-hidden="true"> *</span></label>
      <select id={id} className="tc-alan-kutu" value={deger} required aria-invalid={hata ? true : undefined} aria-describedby={hata ? `${id}-alt` : undefined}
        onChange={(e) => { sec(e.target.value); }}>
        <option value="">Seçiniz</option>
        {eskiGoster && <option value={deger}>{`${eskiTip.kod} · ${eskiTip.ad ?? ''} (kullanımdan kalktı)`}</option>}
        {OPERASYON_GRUPLARI.map((g) => {
          const grup = tipler.filter((t) => t.grup === g);
          return grup.length === 0 ? null : (
            <optgroup key={g} label={OPERASYON_GRUP_ADI[g]}>
              {grup.map((t) => <option key={t.id} value={String(t.id)}>{`${t.kod} · ${t.ad}`}</option>)}
            </optgroup>
          );
        })}
      </select>
      {hata && <p id={`${id}-alt`} className="tc-alan-alt" role="alert">{hata}</p>}
    </div>
  );
}

function OpSatirAlani({ o, i, s, yaz, sil, hata }: {
  o: OpSatiri; i: number; s: OnRotaSecenekleriCevabi; yaz: (yama: Partial<OpSatiri>) => void; sil: () => void; hata: (alan: string) => string | undefined;
}) {
  const dis = o.sinif === 'dis';
  const tip: TipOzeti | undefined = s.operasyonTipleri.find((t) => String(t.id) === o.operasyonTipiId);
  const talasli = !dis && talasliMi(tip, o.sinif);
  // Seçili istasyonun makineleri; istasyon boşken hepsi (istasyon makineden dolar).
  const makineler = s.makineler.filter((m) => o.istasyonId === '' || m.istasyonId === Number(o.istasyonId));
  const alan = (a: string) => `operasyonlar.${String(i)}.${a}`;
  const ad = `OP ${o.opNo || String(i + 1)}`;
  const tipSec = (id: string) => {
    const t = s.operasyonTipleri.find((x) => String(x.id) === id);
    const disarida = t === undefined ? dis : disariVarsayilan(t);
    yaz({ operasyonTipiId: id, sinif: tiptenSinif(t, disarida), disTur: disarida ? tiptenDisTur(t) : '' });
  };
  const yerSec = (deger: string) => {
    const disarida = deger === 'dis';
    yaz(disarida ? { sinif: 'dis', disTur: tiptenDisTur(tip), istasyonId: '', makineIdleri: [] } : { sinif: tiptenSinif(tip, false), disTur: '' });
  };
  return (
    <div className="tc-proses-or-op" role="group" aria-label={ad}>
      <div className="tc-proses-or-op-ust">
        <div className="tc-proses-or-no">
          <Girdi etiket="OP" inputMode="numeric" value={o.opNo} onChange={(e) => { yaz({ opNo: e.target.value }); }} hata={hata(alan('opNo'))} />
        </div>
        <TipSecimi deger={o.operasyonTipiId} tipler={s.operasyonTipleri} eskiTip={o.eskiTip} hata={hata(alan('operasyonTipiId'))} sec={tipSec} />
        <div className="tc-proses-or-tanim">
          <Girdi etiket="Tanım" placeholder={tip === undefined ? undefined : s.operasyonTipleri.find((t) => String(t.id) === o.operasyonTipiId)?.ad}
            value={o.tanim} onChange={(e) => { yaz({ tanim: e.target.value }); }} />
        </div>
        <div className="tc-proses-or-yer">
          <Secim etiket="Yer" value={dis ? 'dis' : 'ic'} onChange={(e) => { yerSec(e.target.value); }}
            secenekler={[{ deger: 'ic', baslik: 'İçeride' }, { deger: 'dis', baslik: 'Dışarıda (fason)' }]} />
        </div>
        <div className="tc-proses-or-sil">
          <Dugme simge="trash" aria-label={`${ad} satırını sil`} onClick={sil} />
        </div>
      </div>
      <div className="tc-proses-or-op-alanlar">
        {dis ? (
          <Secim etiket="Dış işlem türü" value={o.disTur} bosSecenek="Seçilmedi" onChange={(e) => { yaz({ disTur: e.target.value }); }}
            secenekler={ON_ROTA_DIS_TURLERI.map((k) => ({ deger: k, baslik: DIS_TUR_ADI[k] }))} />
        ) : (
          <Secim etiket="İstasyon" value={o.istasyonId} bosSecenek="Makineden" onChange={(e) => { yaz({ istasyonId: e.target.value, makineIdleri: [] }); }}
            secenekler={s.istasyonlar.map((x) => ({ deger: String(x.id), baslik: `${x.kod} · ${x.ad}` }))} hata={hata(alan('istasyonId'))} />
        )}
        {talasli && (
          <Secim etiket="Tezgâh sınıfı" value={o.sinif} onChange={(e) => { yaz({ sinif: e.target.value as OnRotaSinifi }); }}
            secenekler={TALASLI_SINIFLAR.map((k) => ({ deger: k, baslik: SINIF_ADI[k] }))} />
        )}
        {!dis && (
          <Secim etiket="Aparat" value={o.aparat} bosSecenek="Girilmedi" onChange={(e) => { yaz({ aparat: e.target.value }); }}
            secenekler={ON_ROTA_APARATLARI.map((k) => ({ deger: k, baslik: APARAT_ADI[k] }))} />
        )}
        {talasli && (
          <Secim etiket="Takım" value={o.takim} bosSecenek="Girilmedi" onChange={(e) => { yaz({ takim: e.target.value }); }} hata={hata(alan('takim'))}
            secenekler={ON_ROTA_TAKIMLARI.map((k) => ({ deger: k, baslik: TAKIM_ADI[k] }))} />
        )}
        {talasli && <Girdi etiket="Takım notu" value={o.takimNotu} onChange={(e) => { yaz({ takimNotu: e.target.value }); }} />}
        <Secim etiket="Ölçüm aleti" value={o.olcumAleti} bosSecenek="Girilmedi" onChange={(e) => { yaz({ olcumAleti: e.target.value }); }}
          secenekler={ON_ROTA_OLCUM_ALETLERI.map((k) => ({ deger: k, baslik: OLCUM_ADI[k] }))} />
        <Girdi etiket="Standart" value={o.standart} onChange={(e) => { yaz({ standart: e.target.value }); }} />
        <Girdi etiket="Ayar (dk)" inputMode="decimal" value={o.ayarDk} onChange={(e) => { yaz({ ayarDk: e.target.value }); }} hata={hata(alan('ayarDk'))} />
        <Girdi etiket="Birim (dk/adet)" inputMode="decimal" value={o.birimDk} onChange={(e) => { yaz({ birimDk: e.target.value }); }} hata={hata(alan('birimDk'))} />
      </div>
      {!dis && (
        <fieldset className="tc-proses-or-makineler">
          <legend>Makineler (yapılabilecek tezgâhlar)</legend>
          {makineler.length === 0 ? <small>Bu istasyonda makine yok.</small> : makineler.map((m) => (
            <IsaretKutusu key={m.id} etiket={`${m.kod} · ${m.ad}`} checked={o.makineIdleri.includes(m.id)}
              onChange={(e) => { yaz({ makineIdleri: e.target.checked ? [...o.makineIdleri, m.id] : o.makineIdleri.filter((x) => x !== m.id) }); }} />
          ))}
          {hata(alan('makineIdleri')) !== undefined && <p className="tc-proses-form-hata" role="alert">{hata(alan('makineIdleri'))}</p>}
        </fieldset>
      )}
    </div>
  );
}

// Ön rota formu (3958): parça bilgisi ve operasyon sırası tek kayıtta. Detay operasyonda girilir; matris sunucuda hesaplanır.
export function OnRotaFormu({ onRota, ustId = null, liste, kapat, kaydedildi }: {
  onRota: OnRota | null; ustId?: number | null; liste: OnRotaListeCevabi['onRotalar']; kapat: () => void; kaydedildi: (id: number) => void;
}) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const secenekler = useQuery({ queryKey: anahtarlar.onRotaSecenekleri(), queryFn: () => api.get<OnRotaSecenekleriCevabi>('/proses/on-rota-secenekleri') });
  const form = useForm<Degerler, OnRotaYazmaCevabi>({
    ilk: ilkDegerler(onRota, ustId),
    hataIletisi: 'Ön rota kaydedilemedi.',
    dogrula,
    kaydet: async (d) => {
      const govde = govdeKur(d, (id) => secenekler.data?.operasyonTipleri.find((t) => String(t.id) === id)?.ad);
      const cevap = await tekrarKorumaliGonder((deneme) => {
        const secenek = { istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}) };
        return onRota === null
          ? api.post<OnRotaYazmaCevabi>('/proses/on-rotalar/ekle', govde, secenek)
          : api.post<OnRotaYazmaCevabi>(`/proses/on-rotalar/${String(onRota.id)}/kaydet`, { surum: onRota.surum, ...govde } satisfies OnRotaKaydetGovdesi, secenek);
      }, { istekKimligi });
      await istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() });
      return cevap;
    },
    basarili: (c) => { bildirim.bildir('tamam', 'Ön rota kaydedildi.'); kaydedildi(c.id); },
  });
  const d = form.degerler;
  const opYaz = (i: number, yama: Partial<OpSatiri>) => { form.degistir({ operasyonlar: d.operasyonlar.map((o, j) => (j === i ? { ...o, ...yama } : o)) }); };
  const sonrakiOp = () => (Math.floor(Math.max(0, ...d.operasyonlar.map((o) => Number(o.opNo) || 0)) / 10) + 1) * 10;
  return (
    <FormPenceresi acik kapat={kapat} baslik={onRota === null ? 'Yeni ön rota' : `${onRota.tanim} · ön rota`} form={form}>
      {onRota?.durum === 'onayli' && <p className="tc-proses-not">Onaylı ön rota kaydedilince taslağa döner ve yeniden onay ister.</p>}
      <div className="tc-proses-form-iki">
        <div className="tc-proses-form-secici">
          <span className="tc-proses-form-etiket" aria-hidden="true">Parça kartı</span>
          <MalzemeSecici etiket="Parça kartı" deger={d.parca} bosaltilabilir yerTutucu="Kart seçin"
            sec={(k) => { form.degistir({ parca: k === null ? null : { id: k.id, kod: k.kod, ad: k.ad } }); }} />
          {d.parca !== null && <small>Parça adı karttan gelir.</small>}
        </div>
        {d.parca === null && <Girdi etiket="Parça adı (kartı yoksa)" {...form.alan('tanim')} />}
        <Girdi etiket="Ham malzeme" ipucu="Malzeme cinsi" {...form.alan('hamMalzeme')} />
        <Girdi etiket="Ham ölçü" {...form.alan('hamOlcu')} />
        <Secim etiket="Temin tipi" value={d.teminTipi} onChange={(e) => { form.degistir({ teminTipi: e.target.value as OnRotaTeminTipi }); }}
          secenekler={ON_ROTA_TEMIN_TIPLERI.map((k) => ({ deger: k, baslik: TEMIN_ADI[k] }))} />
        {/* Kendisi ve onu üst bilen kayıtlar üst seçilemez gibi görünse de döngüyü sunucu reddeder; burada yalnız kendisi çıkarılır. */}
        <Secim etiket="Üst parça" value={d.ustId} bosSecenek="Yok (kök parça)" onChange={(e) => { form.degistir({ ustId: e.target.value }); }} hata={form.hata('ustId')}
          secenekler={liste.filter((x) => x.id !== onRota?.id && x.durum !== 'aktarildi').map((x) => ({ deger: String(x.id), baslik: `${'· '.repeat(x.seviye)}${x.tanim}` }))} />
        {d.ustId !== '' && <Girdi etiket="Üst başına miktar" inputMode="decimal" {...form.alan('miktar')} />}
        {d.ustId !== '' && <Girdi etiket="Balon / sıra no" inputMode="numeric" {...form.alan('balonNo')} />}
      </div>
      <fieldset className="tc-proses-or-makineler">
        <legend>Sertifika gereksinimi</legend>
        {ON_ROTA_SERTIFIKALARI.map((k) => (
          <IsaretKutusu key={k} etiket={SERTIFIKA_ADI[k]} checked={d.sertifikalar.includes(k)}
            onChange={(e) => { form.degistir({ sertifikalar: e.target.checked ? [...d.sertifikalar, k] : d.sertifikalar.filter((x) => x !== k) }); }} />
        ))}
      </fieldset>
      <CokSatir etiket="Şartname ve standart notu" {...form.alan('sartnameNotu')} />
      <CokSatir etiket="Notlar" {...form.alan('notlar')} />
      <fieldset className="tc-proses-form-liste">
        <legend>Operasyon sırası</legend>
        {secenekler.isPending ? <DurumKutusu durum="yukleniyor" />
          : secenekler.isError ? <DurumKutusu durum="hata" hata={secenekler.error} yenile={() => { void secenekler.refetch(); }} />
          : d.operasyonlar.map((o, i) => (
            <OpSatirAlani key={i} o={o} i={i} s={secenekler.data} yaz={(y) => { opYaz(i, y); }} hata={form.hata}
              sil={() => { form.degistir({ operasyonlar: d.operasyonlar.filter((_, j) => j !== i) }); }} />
          ))}
        {form.hata('operasyonlar') !== undefined && <p className="tc-proses-form-hata" role="alert">{form.hata('operasyonlar')}</p>}
        <Dugme simge="plus" onClick={() => { form.degistir({ operasyonlar: [...d.operasyonlar, bosOp(sonrakiOp())] }); }}>Operasyon ekle</Dugme>
      </fieldset>
    </FormPenceresi>
  );
}
