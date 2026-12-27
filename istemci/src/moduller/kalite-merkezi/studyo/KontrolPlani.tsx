import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { KmKontrolAsamasi, KmNumunePlani, KmProsesKarakteristigi, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { SiddetUyarisi, SinifRozeti, SinifVeUyari } from './SinifRozeti.tsx';
import { Dugme, OnayPenceresi, Rozet, Secim, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../../ortak/arayuz/index.ts';
import { KontrolPlaniIzgarasi } from './KontrolPlaniIzgarasi.tsx';
import { excelTaslagi, kontrolPlaniAlimi, kontrolPlaniExcelVer } from './kontrol-plani-excel.ts';
import { ExcelPenceresi } from '../../../ortak/excel/ExcelPenceresi.tsx';
import { YazimReddi, type PlanSatiri as ExcelSatiri } from '../../../ortak/excel/kurallar.ts';
import { IsCercevesi } from './IsCercevesi.tsx';
import { ApiHatasi, hataIletisi } from '../../../ortak/veri/api.ts';
import { useYururlukOnayi } from '../../../ortak/yururluk/YururlukUyarisi.tsx';
import { operasyonMetni, type RotaOperasyonu } from './gruplar.ts';
import {
  ASAMALAR, ONCELIK_ADI, asamaAdi, balonGirdileri, balonlarDegisti, kontrolGovdesi, kontrolPlaniKur, hataOzeti, kontrolTaslagiDegisti, kontrolTaslagiHatali, kontrolTaslagiKur,
  pfmeaPlaniKur, pfmeaSirasi, prosesOperasyonMetni, tepkiSirasi, planOpNo, balonSiddetleri, siddetUyarisi,
  type KontrolSatiri, type KontrolTaslagi, type PfmeaOnceligi, type PlanSatiri,
} from './kontrol-plani.ts';
import { useBalonPlaniYaz, useKontrolPlaniniYayinla, useKontrolTablosunuYaz, useParcaPfmeasi } from './veri.ts';
import { tarihSaatMetni } from '../../../ortak/veri/zaman-metni.ts';
import './studyo.css';

// Kontrol planı (3848-3, APQP alt aracı): balon, grup ataması, matris ve numune planından AIAG biçimli tablo. Burada yazılan yalnız
// aşama (prototip, ön seri, seri) ve balon başına tepki planıdır; kalite onayı olan yazar. Yazdır yalnız tabloyu basar.
// Tepki metni kullanıcı metnidir: yalnız metin olarak basılır (React kaçırır), HTML olarak yorumlanmaz.
const BASKI_SINIFI = 'km-st-kp-baskida';
const OLCUM_YOK = 'Ölçüm tanımlı değil';

const satirMetni = (l: readonly string[]): string => l.join('; ');
const sinifRozeti = (s: KontrolSatiri) => (s.sinif === null ? '—' : <SinifRozeti sinif={s.sinif} />);
const ONCELIK_TONU: Record<PfmeaOnceligi, RozetTonu> = { yuksek: 'hata', orta: 'uyari', dusuk: 'tamam' };
const zincirMetni = (s: PlanSatiri): string => s.zincirler.map((z) => `Z${String(z)}`).join(', ');

// 3970 a: satır ürün (balon), proses (Kalite'de yazılan) ya da eksik (karşılıksız riskli PFMEA zinciri) olabilir; sütunlar üçünü de okur.
function karakteristikMetni(s: PlanSatiri): string {
  if (s.urun) return `${String(s.urun.no)} · ${s.urun.olcu}${s.urun.tur ? ` (${s.urun.tur})` : ''}`;
  if (s.proses) return s.proses.karakteristik;
  return s.zincir?.neden ?? s.zincir?.hataTuru ?? '';
}
const opMetni = (rota: readonly RotaOperasyonu[], opNo: number | null): string | null => {
  if (opNo === null) return null;
  const o = rota.find((x) => x.opNo === opNo);
  return o ? operasyonMetni(o) : `Op ${String(opNo)}`;
};
function numuneMetinleri(s: PlanSatiri): string[] {
  if (s.urun) return s.urun.numune;
  if (s.proses) {
    const parca = [s.proses.numune, s.proses.siklik].filter((x): x is string => x !== null);
    return parca.length > 0 ? [parca.join(' · ')] : [];
  }
  return [];
}
const tepkiMetni = (s: PlanSatiri): string | null => s.urun?.tepki ?? s.proses?.tepki ?? null;

// 4181 b: Proses sayfası aynı planı PFMEA sırasıyla (sira="pfmea") ve PFMEA yapısındaki makineyle (makineler: op no -> ad) gösterir;
// yazma ve yayın aynı uçlarla buradan yapılır, kayıt Kalite Merkezi'nde kalır.
// kilitNedeni: resimde kaydedilmemiş balon planı varken ızgara açılmaz (iki taslak aynı balonları yazmasın).
export function KontrolPlani({ acik, kapat, gomulu = false, resim, rota, planlar, duzenler, sira = 'balon', makineler, kilitNedeni = null }: {
  acik: boolean; kapat: () => void; gomulu?: boolean; resim: KmResim; rota: readonly RotaOperasyonu[]; planlar: readonly KmNumunePlani[]; duzenler: boolean;
  sira?: 'balon' | 'pfmea'; makineler?: ReadonlyMap<number, string>; kilitNedeni?: string | null;
}) {
  const { bildir } = useBildirim();
  const yaz = useKontrolTablosunuYaz();
  const balonYaz = useBalonPlaniYaz(resim.malzemeNo);
  const [kaydediliyor, kaydediliyorYaz] = useState(false);
  const yaziyor = kaydediliyor || yaz.isPending || balonYaz.isPending;
  const yayinla = useKontrolPlaniniYayinla();
  const satirlar = useMemo(() => kontrolPlaniKur(resim, rota, planlar), [resim, rota, planlar]);
  const pfmeaSorgusu = useParcaPfmeasi(resim.malzemeNo);
  const pfmea = pfmeaSorgusu.data?.pfmea ?? null;
  const plan = useMemo(() => {
    const p = pfmeaPlaniKur(satirlar, resim.prosesKarakteristikleri ?? [], pfmea);
    return sira === 'pfmea' ? pfmeaSirasi(p, pfmea) : p;
  }, [satirlar, resim.prosesKarakteristikleri, pfmea, sira]);
  const tepkiSatirlari = useMemo(() => tepkiSirasi(satirlar, plan), [satirlar, plan]);
  const bagsizProses = resim.eski === true ? [] : (resim.prosesKarakteristikleri ?? []).filter((p) => !prosesOperasyonMetni(p, rota).bagli);
  const eksikSayisi = plan.filter((s) => s.eksik !== null).length;
  const [taslak, taslakYaz] = useState<KontrolTaslagi | null>(null);
  const duzenlenebilir = duzenler && resim.eski !== true;
  useEffect(() => {
    const bitti = () => { document.body.classList.remove(BASKI_SINIFI); };
    window.addEventListener('afterprint', bitti);
    return () => { window.removeEventListener('afterprint', bitti); bitti(); };
  }, []);
  const yazdir = () => { document.body.classList.add(BASKI_SINIFI); window.print(); };

  // Balon alanları balon planıyla (resmin sürümü), aşama, tepki ve proses satırları kontrol tablosuyla yazılır; iki sürüm ayrıdır. Önce balonlar:
  // kontrol tablosu dönen resmin plan sürümüyle gider. İkincisi kalmazsa balonlar kaydedilmiş kalır (YazimReddi iletisi bunu söyler).
  const taslagiYaz = async (t: KontrolTaslagi): Promise<void> => {
    const balonVar = balonlarDegisti(resim, t);
    let r = resim;
    if (balonVar) r = (await balonYaz.mutateAsync({ resim, balonlar: balonGirdileri(resim, t.balonlar) })).resim;
    if (kontrolTaslagiDegisti(resim, t)) {
      try {
        await yaz.mutateAsync({ resim: r, govde: kontrolGovdesi(r, t) });
      } catch (h) {
        if (!balonVar) throw h;
        throw new YazimReddi(`Balon alanları kaydedildi; aşama, tepki ve proses satırları kaydedilemedi. ${hataIletisi(h, '')}`.trim());
      }
    }
  };
  const kaydet = async () => {
    if (taslak === null) return;
    kaydediliyorYaz(true);
    try {
      await taslagiYaz(taslak);
      taslakYaz(null);
      bildir('tamam', 'Kontrol planı kaydedildi.');
    } catch (h) {
      bildir('hata', h instanceof YazimReddi ? h.message : hataIletisi(h, 'Kontrol planı kaydedilemedi.'));
    } finally {
      kaydediliyorYaz(false);
    }
  };
  // 4207 dilim 5: Excel'den al ortak toplu Excel penceresiyle; onaylanan satırlar kayıtlı plandan kurulan taslağa işlenip aynı iki uçla yazılır.
  const [excelAcik, excelAcikYaz] = useState(false);
  // Kontrol tablosu yazılınca sayfa bu bileşeni yeni sürümle yeniden kurar (anahtar), pencere de kapanır; sonuç bildirimle söylenir.
  const excelYaz = async (gidecek: readonly ExcelSatiri[]) => {
    await taslagiYaz(excelTaslagi(resim, gidecek));
    bildir('tamam', `Kontrol planı Excel'den alındı: ${String(gidecek.length)} balon güncellendi.`);
    return { eklenen: 0, guncellenen: gidecek.length };
  };

  const pfmeaVar = pfmea !== null;
  const siddetler = balonSiddetleri(pfmea);
  const toleransi = (s: PlanSatiri): string => (s.urun ? s.urun.tolerans : s.proses?.spesifikasyon ?? '');
  const olusturani = (s: PlanSatiri): string | null => (s.urun ? s.urun.olusturan : s.proses ? prosesOperasyonMetni(s.proses, rota).metin : opMetni(rota, s.zincir?.opNo ?? null));
  const prosesOpu = (p: KmProsesKarakteristigi) => { const m = prosesOperasyonMetni(p, rota); return m.bagli ? m.metin : <Rozet ton="uyari">{m.metin}</Rozet>; };
  const sutunlar: Sutun<PlanSatiri>[] = [
    {
      anahtar: 'no', baslik: 'Karakteristik', sabit: 'sol', kartTamSatir: true, csv: karakteristikMetni,
      hucre: (s) => (s.urun ? karakteristikMetni(s) : <>{karakteristikMetni(s)} <Rozet ton={s.cesit === 'eksik' ? 'uyari' : 'bilgi'}>{s.cesit === 'eksik' ? 'PFMEA' : 'Proses'}</Rozet></>),
    },
    ...(sira === 'pfmea' ? [{
      anahtar: 'op', baslik: 'Operasyon', kartta: true, csv: (s: PlanSatiri) => (s.proses ? prosesOperasyonMetni(s.proses, rota).metin : opMetni(rota, planOpNo(s, pfmea)) ?? ''),
      hucre: (s: PlanSatiri) => (s.proses ? prosesOpu(s.proses) : opMetni(rota, planOpNo(s, pfmea)) ?? <Rozet ton="pasif">PFMEA'da yok</Rozet>),
    }] : []),
    ...(makineler ? [{
      anahtar: 'makine', baslik: 'Makine', kartta: true, csv: (s: PlanSatiri) => { const o = planOpNo(s, pfmea); return o === null ? '' : makineler.get(o) ?? ''; },
      hucre: (s: PlanSatiri) => { const o = planOpNo(s, pfmea); return (o === null ? undefined : makineler.get(o)) ?? '—'; },
    }] : []),
    {
      anahtar: 'sinif', baslik: 'Sınıf', kartta: true, csv: (s) => s.urun?.sinif ?? '',
      hucre: (s) => {
        if (!s.urun) return '—';
        const uyari = siddetUyarisi(s.urun.sinif, siddetler.get(s.urun.no));
        return uyari === null ? sinifRozeti(s.urun) : <SinifVeUyari>{sinifRozeti(s.urun)}<SiddetUyarisi uyari={uyari} /></SinifVeUyari>;
      },
    },
    ...(pfmeaVar ? [{
      anahtar: 'pfmea', baslik: 'Kontrol yöntemi (PFMEA)', kartta: true, kartTamSatir: true, csv: (s: PlanSatiri) => s.pfmeaYontemi ?? '',
      hucre: (s: PlanSatiri) => <span className="km-st-kp-uzun km-st-kp-genis">{s.pfmeaYontemi ?? '—'}</span>,
    }] : []),
    ...(pfmeaVar ? [{
      anahtar: 'zincir', baslik: 'Zincir', kartta: true, csv: (s: PlanSatiri) => [s.oncelik ? ONCELIK_ADI[s.oncelik] : '', zincirMetni(s), s.pfmeadaYok ? "PFMEA'da yok" : ''].filter(Boolean).join(' '),
      hucre: (s: PlanSatiri) => {
        if (s.pfmeadaYok) return <Rozet ton="pasif">{`${zincirMetni(s)} PFMEA'da yok`}</Rozet>;
        if (s.zincirler.length === 0) return '—';
        return <>{s.oncelik ? <Rozet ton={ONCELIK_TONU[s.oncelik]}>{`AP ${ONCELIK_ADI[s.oncelik]}`}</Rozet> : null} {zincirMetni(s)}</>;
      },
    }] : []),
    { anahtar: 'tolerans', baslik: 'Tolerans', kartta: true, hucre: (s) => toleransi(s) || '—', csv: toleransi },
    { anahtar: 'olusturan', baslik: 'Oluşturan op', kartta: true, hucre: (s) => olusturani(s) ?? '—', csv: (s) => olusturani(s) ?? '' },
    {
      anahtar: 'kontrol', baslik: 'Kontrol eden op', kartta: true, kartTamSatir: true,
      csv: (s) => (s.urun ? satirMetni(s.urun.kontrolEden) : (s.proses ? prosesOperasyonMetni(s.proses, rota).metin : '')),
      hucre: (s) => {
        if (!s.urun) return s.proses ? prosesOpu(s.proses) : '—';
        return s.urun.kontrolEden.length ? <span className="km-st-kp-uzun">{satirMetni(s.urun.kontrolEden)}</span> : <Rozet ton="uyari">Atanmamış</Rozet>;
      },
    },
    {
      anahtar: 'olcum', baslik: 'Ölçüm yöntemi', kartta: true, csv: (s) => (s.urun ? s.urun.olcum ?? OLCUM_YOK : s.proses?.olcum ?? ''),
      hucre: (s) => {
        const v = s.urun ? s.urun.olcum : s.proses?.olcum ?? null;
        return <span className={v ? 'km-st-kp-uzun' : 'km-st-kp-uzun km-st-soluk'}>{v ?? (s.urun ? OLCUM_YOK : '—')}</span>;
      },
    },
    { anahtar: 'numune', baslik: 'Numune (adet · sıklık)', kartta: true, kartTamSatir: true, hucre: (s) => <span className="km-st-kp-uzun km-st-kp-genis">{numuneMetinleri(s).length ? satirMetni(numuneMetinleri(s)) : '—'}</span>, csv: (s) => satirMetni(numuneMetinleri(s)) },
    {
      anahtar: 'tepki', baslik: 'Tepki planı', kartta: true, kartTamSatir: true, csv: (s) => [tepkiMetni(s), s.eksik].filter(Boolean).join(' · '),
      hucre: (s) => (
        <span className="km-st-kp-uzun km-st-kp-genis">{tepkiMetni(s) ?? '—'}{s.eksik !== null ? <span className="km-st-kp-eksik"><Rozet ton="uyari">Eksik</Rozet> {s.eksik}</span> : null}</span>
      ),
    },
  ];
  const degisen = taslak !== null && (kontrolTaslagiDegisti(resim, taslak) || balonlarDegisti(resim, taslak));
  const hatali = taslak !== null && kontrolTaslagiHatali(taslak);
  // 3998-4: yayın donmuş revizyondur; değişmemiş plan yeniden yayınlanmaz.
  const yayin = resim.kontrolPlaniYayini ?? null;
  const yayinlanabilir = duzenlenebilir && resim.balonlar.length > 0 && yayin?.guncel !== true;
  const yayinDurumu = yayin === null ? 'Kontrol planı yayınlanmadı.'
    : `Yayında: Rev ${String(yayin.revizyon)} (${tarihSaatMetni(yayin.yayin)}).`;
  // Yayın geri alınmaz (defter yalnız eklenir); yanlış dokunuş yeni revizyon açmasın diye onay sorulur.
  const [yayinOnayi, yayinOnayiYaz] = useState(false);
  const yururlukOnayi = useYururlukOnayi((h) => (h instanceof ApiHatasi ? h.govde : null));
  const yayinYap = async () => {
    const govde = { kontrolTablosuSurum: resim.kontrolTablosuSurum ?? 1, planSurum: resim.surum };
    try {
      const c = await yururlukOnayi.sor((emirsizOnay) => yayinla.mutateAsync({ resim, govde: { ...govde, ...(emirsizOnay && { emirsizOnay }) } }));
      if (c !== null) bildir('tamam', `Kontrol planı Rev ${String(c.resim.kontrolPlaniYayini?.revizyon ?? '')} yayınlandı.`);
    } catch (h) {
      bildir('hata', hataIletisi(h, 'Kontrol planı yayınlanamadı.'));
    } finally {
      yayinOnayiYaz(false);
    }
  };
  const alt = taslak !== null
    ? <><p className="km-st-kp-hata" role="status">{hatali ? hataOzeti(taslak) : null}</p>
      <Dugme tur="ikincil" simge="x" disabled={yaziyor} onClick={() => { taslakYaz(null); }}>Vazgeç</Dugme>
      <Dugme simge="check" disabled={!degisen || hatali || yaziyor} onClick={() => { void kaydet(); }}>Kaydet</Dugme></>
    : <><Dugme tur="ikincil" simge="printer" onClick={yazdir}>Yazdır</Dugme>
      <Dugme tur="ikincil" simge="download" disabled={resim.balonlar.length === 0} onClick={() => { void excelVer(); }}>Excel'e ver</Dugme>
      {duzenlenebilir ? <Dugme tur="ikincil" simge="upload" disabled={resim.balonlar.length === 0 || yayinla.isPending || kilitNedeni !== null} title={kilitNedeni ?? undefined}
        onClick={() => { excelAcikYaz(true); }}>Excel'den al</Dugme> : null}
      {duzenlenebilir ? <Dugme simge="edit" disabled={yayinla.isPending || kilitNedeni !== null} title={kilitNedeni ?? undefined}
        onClick={() => { taslakYaz(kontrolTaslagiKur(resim)); }}>Planı düzenle</Dugme> : null}
      {yayinlanabilir ? <Dugme tur="birincil" simge="lock" disabled={yayinla.isPending} onClick={() => { yayinOnayiYaz(true); }}>Yayınla</Dugme> : null}</>;
  const pfmeaDurumu = pfmeaSorgusu.isPending ? 'PFMEA okunuyor.'
    : pfmeaSorgusu.isError ? 'PFMEA okunamadı; plan PFMEA bağı olmadan gösteriliyor.'
      : pfmeaSorgusu.data?.bagli !== true ? 'PFMEA bağlı değil.'
        : pfmea === null ? 'Bu parçanın PFMEA’sı yok.'
          : `PFMEA ${pfmea.yayinliRevizyon === null ? 'taslağı' : `Rev ${String(pfmea.yayinliRevizyon)}`} ile bağlı · ${eksikSayisi === 0 ? 'eksik yok' : `${String(eksikSayisi)} eksik`}. Kontrol yöntemi PFMEA’nın önleme ve tespitinden okunur.`;
  const baskiBasliklari = sutunlar.map((c) => c.baslik);
  const excelVer = async () => {
    try { await kontrolPlaniExcelVer(resim, satirlar); } catch (h) { bildir('hata', hataIletisi(h, 'Excel dosyası hazırlanamadı.')); }
  };
  const baslik = `${resim.ad}${resim.revizyon ? ` · Rev ${resim.revizyon}` : ''}`;

  return (
    <IsCercevesi gomulu={gomulu} acik={acik} kapat={kapat} baslik="Kontrol planı" alt={alt} yapiskan={taslak !== null}>
      <div className="km-st-cmm km-st-kp">
        <p className="km-st-soluk">
          {baslik} · {String(satirlar.length)} karakteristik · Aşama: {asamaAdi(resim.kontrolAsamasi)}.
          {' '}Ölçü, alet ve sıklık balondan; kontrol eden op grup atamasından; numune op’un numune planından gelir.
        </p>
        <p className="km-st-soluk" role="status">{pfmeaDurumu}</p>
        <p className="km-st-soluk">{yayinDurumu}{yayin !== null && !yayin.guncel ? <> <Rozet ton="uyari">Yayınlanmamış değişiklik</Rozet></> : null}</p>
        {bagsizProses.length > 0 ? (
          <p className="km-st-soluk"><Rozet ton="uyari">Operasyonu belirsiz</Rozet> {`${bagsizProses.map((p) => p.karakteristik).join(', ')}: satırın hangi operasyona ait olduğu bilinmiyor. ${duzenlenebilir ? 'Planı düzenle ile operasyonunu seçin.' : 'Kalite onayı yetkisi olan operasyonunu seçer.'}`}</p>
        ) : null}
        {resim.eski ? <p className="km-st-soluk">Eski revizyon salt okunur; güncel revizyonda düzenlenir.</p> : null}
        {duzenlenebilir && taslak === null && kilitNedeni !== null ? <p className="km-st-soluk" role="status">{kilitNedeni}</p> : null}
        {taslak !== null ? (
          <>
            <Secim etiket="Aşama" bosSecenek="Aşama seçilmedi" disabled={yaziyor} value={taslak.asama ?? ''}
              secenekler={ASAMALAR.map((a) => ({ deger: a.deger, baslik: a.ad }))}
              onChange={(e) => { const v = e.target.value; taslakYaz((t) => (t === null ? t : { ...t, asama: v === '' ? null : v as KmKontrolAsamasi })); }} />
            <KontrolPlaniIzgarasi resim={resim} rota={rota} pfmea={pfmea} satirlar={tepkiSatirlari} taslak={taslak} taslakYaz={taslakYaz} yaziyor={yaziyor} />
          </>
        ) : (
          <Tablo etiket="Kontrol planı" kip="kayit" sutunlar={sutunlar} satirlar={plan} satirAnahtari={(s) => s.anahtar} bosMesaj="Resimde balon yok."
            serit={(s) => (s.eksik !== null ? 'uyari' : null)} arac={{ csv: { ad: `kontrol-plani-${String(resim.id)}`, satirlar: plan } }} />
        )}
      </div>
      {yururlukOnayi.pencere}
      <OnayPenceresi acik={yayinOnayi && yururlukOnayi.pencere === null} baslik="Kontrol planı yayınlansın mı?" onayMetni="Yayınla" yukleniyor={yayinla.isPending}
        onayla={() => { void yayinYap(); }} vazgec={() => { yayinOnayiYaz(false); }}>
        <p>Bugünkü plan yeni bir revizyon olarak yayınlanır. Yayınlanan revizyon değiştirilemez ve silinmez.</p>
      </OnayPenceresi>
      {excelAcik ? <ExcelPenceresi kapat={() => { excelAcikYaz(false); }} tanim={kontrolPlaniAlimi(resim, satirlar)} yaz={excelYaz} /> : null}
      {createPortal(
        <div className="km-st-kp-baski" aria-hidden="true">
          <h1>Kontrol planı · {baslik} · {asamaAdi(resim.kontrolAsamasi)}</h1>
          <table>
            <thead><tr>{baskiBasliklari.map((b) => <th key={b}>{b}</th>)}</tr></thead>
            <tbody>{plan.map((s) => (
              <tr key={s.anahtar}>
                {sutunlar.map((c) => <td key={c.anahtar}>{c.csv ? String(c.csv(s) ?? '') : ''}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>, document.body,
      )}
    </IsCercevesi>
  );
}
