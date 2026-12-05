import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { KmKontrolAsamasi, KmNumunePlani, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { SinifRozeti } from './SinifRozeti.tsx';
import { CokSatir, Dugme, Girdi, OnayPenceresi, Rozet, Secim, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../../ortak/arayuz/index.ts';
import { IsCercevesi } from './IsCercevesi.tsx';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { operasyonMetni, type RotaOperasyonu } from './gruplar.ts';
import {
  ASAMALAR, ONCELIK_ADI, asamaAdi, kontrolGovdesi, kontrolPlaniKur, kontrolTaslagiDegisti, kontrolTaslagiKur, pfmeaPlaniKur, pfmeaSirasi, tepkiSirasi, planOpNo, prosesTaslagi,
  prosesZincirleri,
  type KontrolSatiri, type KontrolTaslagi, type PfmeaOnceligi, type PlanSatiri, type ProsesTaslagi,
} from './kontrol-plani.ts';
import { useKontrolPlaniniYayinla, useKontrolTablosunuYaz, useParcaPfmeasi } from './veri.ts';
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
export function KontrolPlani({ acik, kapat, gomulu = false, resim, rota, planlar, duzenler, sira = 'balon', makineler }: {
  acik: boolean; kapat: () => void; gomulu?: boolean; resim: KmResim; rota: readonly RotaOperasyonu[]; planlar: readonly KmNumunePlani[]; duzenler: boolean;
  sira?: 'balon' | 'pfmea'; makineler?: ReadonlyMap<number, string>;
}) {
  const { bildir } = useBildirim();
  const yaz = useKontrolTablosunuYaz();
  const yayinla = useKontrolPlaniniYayinla();
  const satirlar = useMemo(() => kontrolPlaniKur(resim, rota, planlar), [resim, rota, planlar]);
  const pfmeaSorgusu = useParcaPfmeasi(resim.malzemeNo);
  const pfmea = pfmeaSorgusu.data?.pfmea ?? null;
  const plan = useMemo(() => {
    const p = pfmeaPlaniKur(satirlar, resim.prosesKarakteristikleri ?? [], pfmea);
    return sira === 'pfmea' ? pfmeaSirasi(p, pfmea) : p;
  }, [satirlar, resim.prosesKarakteristikleri, pfmea, sira]);
  const tepkiSatirlari = useMemo(() => tepkiSirasi(satirlar, plan), [satirlar, plan]);
  const eksikSayisi = plan.filter((s) => s.eksik !== null).length;
  const [taslak, taslakYaz] = useState<KontrolTaslagi | null>(null);
  const duzenlenebilir = duzenler && resim.eski !== true;
  useEffect(() => {
    const bitti = () => { document.body.classList.remove(BASKI_SINIFI); };
    window.addEventListener('afterprint', bitti);
    return () => { window.removeEventListener('afterprint', bitti); bitti(); };
  }, []);
  const yazdir = () => { document.body.classList.add(BASKI_SINIFI); window.print(); };

  const kaydet = () => {
    if (taslak === null) return;
    yaz.mutate({ resim, govde: kontrolGovdesi(resim, taslak) }, {
      onSuccess: () => { taslakYaz(null); bildir('tamam', 'Kontrol planı kaydedildi.'); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Kontrol planı kaydedilemedi.')); },
    });
  };

  const pfmeaVar = pfmea !== null;
  const toleransi = (s: PlanSatiri): string => (s.urun ? s.urun.tolerans : s.proses?.spesifikasyon ?? '');
  const olusturani = (s: PlanSatiri): string | null => (s.urun ? s.urun.olusturan : opMetni(rota, s.proses?.opNo ?? s.zincir?.opNo ?? null));
  const sutunlar: Sutun<PlanSatiri>[] = [
    {
      anahtar: 'no', baslik: 'Karakteristik', sabit: 'sol', kartTamSatir: true, csv: karakteristikMetni,
      hucre: (s) => (s.urun ? karakteristikMetni(s) : <>{karakteristikMetni(s)} <Rozet ton={s.cesit === 'eksik' ? 'uyari' : 'bilgi'}>{s.cesit === 'eksik' ? 'PFMEA' : 'Proses'}</Rozet></>),
    },
    ...(sira === 'pfmea' ? [{
      anahtar: 'op', baslik: 'Operasyon', kartta: true, csv: (s: PlanSatiri) => opMetni(rota, planOpNo(s, pfmea)) ?? '',
      hucre: (s: PlanSatiri) => opMetni(rota, planOpNo(s, pfmea)) ?? <Rozet ton="pasif">PFMEA'da yok</Rozet>,
    }] : []),
    ...(makineler ? [{
      anahtar: 'makine', baslik: 'Makine', kartta: true, csv: (s: PlanSatiri) => { const o = planOpNo(s, pfmea); return o === null ? '' : makineler.get(o) ?? ''; },
      hucre: (s: PlanSatiri) => { const o = planOpNo(s, pfmea); return (o === null ? undefined : makineler.get(o)) ?? '—'; },
    }] : []),
    { anahtar: 'sinif', baslik: 'Sınıf', kartta: true, hucre: (s) => (s.urun ? sinifRozeti(s.urun) : '—'), csv: (s) => s.urun?.sinif ?? '' },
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
      csv: (s) => (s.urun ? satirMetni(s.urun.kontrolEden) : opMetni(rota, s.proses?.opNo ?? null) ?? ''),
      hucre: (s) => {
        if (!s.urun) return opMetni(rota, s.proses?.opNo ?? null) ?? '—';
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
  const taslakSutunlari: Sutun<KontrolSatiri>[] = [
    { anahtar: 'no', baslik: 'Karakteristik', hucre: (s) => `${String(s.no)} · ${s.olcu}` },
    {
      anahtar: 'tepki', baslik: 'Tepki planı', kartTamSatir: true, csv: false,
      hucre: (s) => (
        <textarea className="tc-alan-kutu tc-alan-cok km-st-kp-tepki" rows={4} maxLength={300} aria-label={`Balon ${String(s.no)} tepki planı`}
          disabled={yaz.isPending} value={taslak?.tepkiler[s.no] ?? ''}
          onChange={(e) => { const v = e.target.value; taslakYaz((t) => (t === null ? t : { ...t, tepkiler: { ...t.tepkiler, [s.no]: v } })); }} />
      ),
    },
  ];

  const zincirSecenekleri = prosesZincirleri(pfmea).map((z) => ({ deger: String(z.zincirNo), baslik: `Z${String(z.zincirNo)} · ${z.neden ?? z.hataTuru}` }));
  const opSecenekleri = rota.map((o) => ({ deger: String(o.opNo), baslik: operasyonMetni(o) }));
  const prosesDegistir = (anahtar: number, alan: keyof Omit<ProsesTaslagi, 'anahtar'>, v: string) => {
    taslakYaz((t) => {
      if (t === null) return t;
      return {
        ...t, proses: t.proses.map((p) => {
          if (p.anahtar !== anahtar) return p;
          const yeni = { ...p, [alan]: v };
          // Zincir seçilince boş ad ve operasyon zincirin nedeninden ve operasyonundan dolar; yazılmış değer ezilmez.
          const z = alan === 'zincirNo' ? prosesZincirleri(pfmea).find((x) => String(x.zincirNo) === v) : undefined;
          if (z && yeni.karakteristik.trim() === '' && z.neden) yeni.karakteristik = z.neden.slice(0, 120);
          if (z?.opNo != null && rota.some((o) => o.opNo === z.opNo)) yeni.opNo = String(z.opNo);
          return yeni;
        }),
      };
    });
  };
  const prosesEkle = () => {
    taslakYaz((t) => (t === null ? t : {
      ...t, proses: [...t.proses, prosesTaslagi({ opNo: rota[0]?.opNo }, Math.max(0, ...t.proses.map((p) => p.anahtar)) + 1)],
    }));
  };
  const prosesKaldir = (anahtar: number) => { taslakYaz((t) => (t === null ? t : { ...t, proses: t.proses.filter((p) => p.anahtar !== anahtar) })); };
  const degisen = taslak !== null && kontrolTaslagiDegisti(resim, taslak);
  // 3998-4: yayın donmuş revizyondur; değişmemiş plan yeniden yayınlanmaz.
  const yayin = resim.kontrolPlaniYayini ?? null;
  const yayinlanabilir = duzenlenebilir && resim.balonlar.length > 0 && yayin?.guncel !== true;
  const yayinDurumu = yayin === null ? 'Kontrol planı yayınlanmadı.'
    : `Yayında: Rev ${String(yayin.revizyon)} (${tarihSaatMetni(yayin.yayin)}).`;
  // Yayın geri alınmaz (defter yalnız eklenir); yanlış dokunuş yeni revizyon açmasın diye onay sorulur.
  const [yayinOnayi, yayinOnayiYaz] = useState(false);
  const yayinYap = () => {
    yayinla.mutate({ resim, govde: { kontrolTablosuSurum: resim.kontrolTablosuSurum ?? 1, planSurum: resim.surum } }, {
      onSettled: () => { yayinOnayiYaz(false); },
      onSuccess: ({ resim: r }) => { bildir('tamam', `Kontrol planı Rev ${String(r.kontrolPlaniYayini?.revizyon ?? '')} yayınlandı.`); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Kontrol planı yayınlanamadı.')); },
    });
  };
  const alt = taslak !== null
    ? <><Dugme tur="ikincil" simge="x" disabled={yaz.isPending} onClick={() => { taslakYaz(null); }}>Vazgeç</Dugme>
      <Dugme simge="check" disabled={!degisen || yaz.isPending} onClick={kaydet}>Kaydet</Dugme></>
    : <><Dugme tur="ikincil" simge="printer" onClick={yazdir}>Yazdır</Dugme>
      {duzenlenebilir ? <Dugme simge="edit" disabled={yayinla.isPending} onClick={() => { taslakYaz(kontrolTaslagiKur(resim)); }}>Aşama ve tepki planını düzenle</Dugme> : null}
      {yayinlanabilir ? <Dugme tur="birincil" simge="lock" disabled={yayinla.isPending} onClick={() => { yayinOnayiYaz(true); }}>Yayınla</Dugme> : null}</>;
  const pfmeaDurumu = pfmeaSorgusu.isPending ? 'PFMEA okunuyor.'
    : pfmeaSorgusu.isError ? 'PFMEA okunamadı; plan PFMEA bağı olmadan gösteriliyor.'
      : pfmeaSorgusu.data?.bagli !== true ? 'PFMEA bağlı değil.'
        : pfmea === null ? 'Bu parçanın PFMEA’sı yok.'
          : `PFMEA ${pfmea.yayinliRevizyon === null ? 'taslağı' : `Rev ${String(pfmea.yayinliRevizyon)}`} ile bağlı · ${eksikSayisi === 0 ? 'eksik yok' : `${String(eksikSayisi)} eksik`}. Kontrol yöntemi PFMEA’nın önleme ve tespitinden okunur.`;
  const baskiBasliklari = sutunlar.map((c) => c.baslik);
  const baslik = `${resim.ad}${resim.revizyon ? ` · Rev ${resim.revizyon}` : ''}`;

  return (
    <IsCercevesi gomulu={gomulu} acik={acik} kapat={kapat} baslik="Kontrol planı" alt={alt}>
      <div className="km-st-cmm km-st-kp">
        <p className="km-st-soluk">
          {baslik} · {String(satirlar.length)} karakteristik · Aşama: {asamaAdi(resim.kontrolAsamasi)}.
          {' '}Ölçü, alet ve sıklık balondan; kontrol eden op grup atamasından; numune op’un numune planından gelir.
        </p>
        <p className="km-st-soluk" role="status">{pfmeaDurumu}</p>
        <p className="km-st-soluk">{yayinDurumu}{yayin !== null && !yayin.guncel ? <> <Rozet ton="uyari">Yayınlanmamış değişiklik</Rozet></> : null}</p>
        {resim.eski ? <p className="km-st-soluk">Eski revizyon salt okunur; güncel revizyonda düzenlenir.</p> : null}
        {taslak !== null ? (
          <>
            <Secim etiket="Aşama" bosSecenek="Aşama seçilmedi" disabled={yaz.isPending} value={taslak.asama ?? ''}
              secenekler={ASAMALAR.map((a) => ({ deger: a.deger, baslik: a.ad }))}
              onChange={(e) => { const v = e.target.value; taslakYaz((t) => (t === null ? t : { ...t, asama: v === '' ? null : v as KmKontrolAsamasi })); }} />
            <Tablo etiket="Tepki planı" kip="kayit" sutunlar={taslakSutunlari} satirlar={tepkiSatirlari} satirAnahtari={(s) => s.no} bosMesaj="Resimde balon yok." />
            <h3 className="km-st-kp-alt-baslik">Proses karakteristikleri</h3>
            {taslak.proses.length === 0 ? <p className="km-st-soluk">Proses karakteristiği yok. Takım ömrü, fırın sıcaklığı gibi balonsuz parametreler burada yazılır.</p> : null}
            {taslak.proses.map((p, i) => {
              const ad = `Proses satırı ${String(i + 1)}`;
              const alan = (a: keyof Omit<ProsesTaslagi, 'anahtar'>) => ({
                value: p[a], disabled: yaz.isPending, onChange: (e: { target: { value: string } }) => { prosesDegistir(p.anahtar, a, e.target.value); },
              });
              return (
                <fieldset key={p.anahtar} className="km-st-kp-proses" aria-label={ad}>
                  <legend>{ad}</legend>
                  <div className="km-st-kp-tam"><Secim etiket="Operasyon" secenekler={opSecenekleri} {...alan('opNo')} /></div>
                  <div className="km-st-kp-tam"><Girdi etiket="Karakteristik" maxLength={120} {...alan('karakteristik')} /></div>
                  {zincirSecenekleri.length > 0 || p.zincirNo !== '' ? (
                    <div className="km-st-kp-tam"><Secim etiket="PFMEA zinciri" bosSecenek="Bağsız" {...alan('zincirNo')}
                      secenekler={zincirSecenekleri.some((z) => z.deger === p.zincirNo) || p.zincirNo === '' ? zincirSecenekleri : [...zincirSecenekleri, { deger: p.zincirNo, baslik: `Z${p.zincirNo} · PFMEA'da yok` }]} /></div>
                  ) : null}
                  <Girdi etiket="Spesifikasyon" maxLength={120} {...alan('spesifikasyon')} />
                  <Girdi etiket="Ölçüm" maxLength={120} {...alan('olcum')} />
                  <Girdi etiket="Numune" maxLength={60} {...alan('numune')} />
                  <Girdi etiket="Sıklık" maxLength={60} {...alan('siklik')} />
                  <CokSatir etiket="Tepki planı" maxLength={300} {...alan('tepki')} />
                  <Dugme tur="ikincil" simge="trash" disabled={yaz.isPending} aria-label={`${ad} kaldır`} onClick={() => { prosesKaldir(p.anahtar); }}>Kaldır</Dugme>
                </fieldset>
              );
            })}
            <div><Dugme tur="ikincil" simge="plus" disabled={yaz.isPending || rota.length === 0} onClick={prosesEkle}>Proses satırı ekle</Dugme></div>
          </>
        ) : (
          <Tablo etiket="Kontrol planı" kip="kayit" sutunlar={sutunlar} satirlar={plan} satirAnahtari={(s) => s.anahtar} bosMesaj="Resimde balon yok."
            serit={(s) => (s.eksik !== null ? 'uyari' : null)} arac={{ csv: { ad: `kontrol-plani-${String(resim.id)}`, satirlar: plan } }} />
        )}
      </div>
      <OnayPenceresi acik={yayinOnayi} baslik="Kontrol planı yayınlansın mı?" onayMetni="Yayınla" yukleniyor={yayinla.isPending}
        onayla={yayinYap} vazgec={() => { yayinOnayiYaz(false); }}>
        <p>Bugünkü plan yeni bir revizyon olarak yayınlanır. Yayınlanan revizyon değiştirilemez ve silinmez.</p>
      </OnayPenceresi>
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
