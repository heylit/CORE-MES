import { Fragment, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ON_ROTA_APARATLARI, ON_ROTA_DIS_TURLERI, ON_ROTA_OLCUM_ALETLERI, ON_ROTA_SERTIFIKALARI, ON_ROTA_TAKIMLARI, ON_ROTA_TEMIN_TIPLERI,
  type OnRotaSinifi, type OnRotaTeminTipi,
} from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import type {
  OnRotaKaydetGovdesi, OnRotaListeCevabi, OnRotaSecenekleriCevabi, OnRotaYazmaCevabi,
} from '#paylasilan/sozlesme/proses-on-rota.ts';
import { CokSatir, DurumKutusu, Dugme, FormPenceresi, Girdi, IsaretKutusu, MalzemeSecici, Secim, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BenzerParcalarPenceresi } from './BenzerParcalarPenceresi.tsx';
import { KuralOnerileriPenceresi, oneriBildirimi } from './KuralOnerileriPenceresi.tsx';
import { SureOnerisiPenceresi } from './SureOnerisiPenceresi.tsx';
import { TakimOnerisiPenceresi } from './TakimOnerisiPenceresi.tsx';
import { takimBildirimi, takimlariUygula } from './takim-onerisi.ts';
import {
  benzerdenOperasyonlar, bosOp, dogrula, govdeKur, ilkDegerler, onerilerdenOperasyonlar, sureBildirimi, sureleriUygula, tipIstasyonu, type Degerler, type OnRota,
  type OpSatiri,
} from './on-rota-taslak.ts';
import {
  APARAT_ADI, DIS_TUR_ADI, disariVarsayilan, OLCUM_ADI, ON_ROTA_DURUM, OPERASYON_GRUP_ADI, OPERASYON_GRUPLARI, SERTIFIKA_ADI, SINIF_ADI, TAKIM_ADI, TALASLI_SINIFLAR, talasliMi, TEMIN_ADI,
  tiptenDisTur, tiptenSinif, type TipOzeti,
} from './on-rota.ts';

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
    yaz({ operasyonTipiId: id, sinif: tiptenSinif(t, disarida), disTur: disarida ? tiptenDisTur(t) : '', ...tipIstasyonu(o, t?.varsayilanIstasyonId ?? null, s.istasyonlar, disarida) });
  };
  const yerSec = (deger: string) => {
    const disarida = deger === 'dis';
    yaz(disarida ? { sinif: 'dis', disTur: tiptenDisTur(tip), istasyonId: '', makineIdleri: [], otoIstasyon: false } : { sinif: tiptenSinif(tip, false), disTur: '' });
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
          <Secim etiket="İstasyon" value={o.istasyonId} bosSecenek="Makineden" onChange={(e) => { yaz({ istasyonId: e.target.value, makineIdleri: [], otoIstasyon: false }); }}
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
              onChange={(e) => { yaz({ makineIdleri: e.target.checked ? [...o.makineIdleri, m.id] : o.makineIdleri.filter((x) => x !== m.id), otoIstasyon: false }); }} />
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
  const [benzerAcik, benzerAcikYaz] = useState(false);
  const [oneriAcik, oneriAcikYaz] = useState(false);
  const [sureAcik, sureAcikYaz] = useState(false);
  const [takimAcik, takimAcikYaz] = useState(false);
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
  const digerleri = d.parca === null ? [] : liste.filter((x) => x.malzeme?.id === d.parca?.id && x.id !== onRota?.id && x.durum !== 'aktarildi');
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
        {digerleri.length > 0 && (
          <p className="tc-proses-uyari tc-proses-or-ayni" data-ton="uyari" role="status">
            <Simge ad="alert" />
            <span>
              {onRota === null ? 'Bu parçanın rotaya aktarılmamış ön rotası var; yenisi yerine onu düzenleyebilirsiniz:' : 'Bu parçanın rotaya aktarılmamış başka ön rotası da var:'}{' '}
              {/* Yeni sekme: bu formda yazılanlar kaybolmaz. */}
              {digerleri.map((x, i) => (
                <Fragment key={x.id}>{i > 0 && ', '}<Link to={`/proses/on-rota?id=${String(x.id)}`} target="_blank" rel="noopener noreferrer">{x.tanim} ({ON_ROTA_DURUM[x.durum].metin.toLocaleLowerCase('tr')})</Link></Fragment>
              ))}
            </span>
          </p>
        )}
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
        <div className="tc-proses-benzer-cubuk">
          <Dugme simge="layers" disabled={d.parca === null} onClick={() => { benzerAcikYaz(true); }}>Benzer parçadan başla</Dugme>
          <small>{d.parca === null ? 'Önce parça kartı seçin; benzerlik kartın 3B modelinden bulunur.' : 'Şekli en çok benzeyen parçanın yürürlükteki rotasından operasyonları alır.'}</small>
          <Dugme simge="bolt" onClick={() => { oneriAcikYaz(true); }}>Kurallardan öner</Dugme>
          <Dugme simge="clock" disabled={d.parca === null} onClick={() => { sureAcikYaz(true); }}>Süre öner</Dugme>
          <Dugme simge="takim" disabled={d.parca === null} onClick={() => { takimAcikYaz(true); }}>Takım öner</Dugme>
        </div>
        {secenekler.isPending ? <DurumKutusu durum="yukleniyor" />
          : secenekler.isError ? <DurumKutusu durum="hata" hata={secenekler.error} yenile={() => { void secenekler.refetch(); }} />
          : d.operasyonlar.map((o, i) => (
            <OpSatirAlani key={i} o={o} i={i} s={secenekler.data} yaz={(y) => { opYaz(i, y); }} hata={form.hata}
              sil={() => { form.degistir({ operasyonlar: d.operasyonlar.filter((_, j) => j !== i) }); }} />
          ))}
        {form.hata('operasyonlar') !== undefined && <p className="tc-proses-form-hata" role="alert">{form.hata('operasyonlar')}</p>}
        <Dugme simge="plus" onClick={() => { form.degistir({ operasyonlar: [...d.operasyonlar, bosOp(sonrakiOp())] }); }}>Operasyon ekle</Dugme>
      </fieldset>
      {benzerAcik && d.parca !== null && (
        <BenzerParcalarPenceresi malzeme={{ id: d.parca.id, kod: d.parca.kod }} mevcutOperasyon={d.operasyonlar.filter((o) => o.operasyonTipiId !== '').length}
          al={(p) => { form.degistir({ operasyonlar: benzerdenOperasyonlar(p) }); bildirim.bildir('tamam', `${p.malzeme.kod} rotasından ${String(p.operasyonlar.length)} operasyon alındı; süreleri girip kaydedin.`); }}
          kapat={() => { benzerAcikYaz(false); }} />
      )}
      {sureAcik && d.parca !== null && (
        <SureOnerisiPenceresi baslik={d.parca.kod} malzemeNo={d.parca.id} operasyonlar={d.operasyonlar} tipler={secenekler.data?.operasyonTipleri ?? []}
          salt={onRota?.durum === 'aktarildi'} kapat={() => { sureAcikYaz(false); }}
          uygula={(u) => { form.degistir({ operasyonlar: sureleriUygula(d.operasyonlar, u) }); bildirim.bildir('tamam', sureBildirimi(u)); }} />
      )}
      {takimAcik && d.parca !== null && (
        <TakimOnerisiPenceresi baslik={d.parca.kod} malzemeNo={d.parca.id} operasyonlar={d.operasyonlar} tipler={secenekler.data?.operasyonTipleri ?? []}
          salt={onRota?.durum === 'aktarildi'} kapat={() => { takimAcikYaz(false); }}
          uygula={(u) => { form.degistir({ operasyonlar: takimlariUygula(d.operasyonlar, u) }); bildirim.bildir('tamam', takimBildirimi(u)); }} />
      )}
      {oneriAcik && (() => {
        // Boş satır (yeni ön rotanın ilk OP'si) önerilerle yer değiştirir; "zaten var" ve sınır dolu satırlardan.
        const dolu = d.operasyonlar.filter((o) => o.operasyonTipiId !== '' || o.tanim.trim() !== '');
        return (
          <KuralOnerileriPenceresi baslik={d.parca?.kod ?? (d.tanim.trim() === '' ? 'yeni parça' : d.tanim)} mevcut={dolu} kapat={() => { oneriAcikYaz(false); }}
            girdi={{ malzemeNo: d.parca?.id ?? null, hamMalzeme: d.hamMalzeme, sartnameNotu: d.sartnameNotu, notlar: d.notlar, sertifikalar: d.sertifikalar }}
            ekle={(secilen) => {
              const { operasyonlar, sigmayan } = onerilerdenOperasyonlar(dolu, secilen, secenekler.data?.istasyonlar ?? []);
              form.degistir({ operasyonlar });
              bildirim.bildir(sigmayan > 0 ? 'uyari' : 'tamam', oneriBildirimi(secilen.length, sigmayan));
            }} />
        );
      })()}
    </FormPenceresi>
  );
}
