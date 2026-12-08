import { useMemo, useState } from 'react';
import { alternatifOzeti, olcuEtiketi } from '#paylasilan/malzeme-alternatif-ozeti.ts';
import type { KullanimYeri, MuadilTuru, OrtakAlternatifKarti, SetNiteligi, SetNiteligiYazimi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { FORM_OLCULERI, OLCULU_FORMLAR, type OlculuForm } from '#paylasilan/sozlesme/stok-kontrol-sabitleri.ts';
import { CokSatir, Dugme, Girdi, IsaretKutusu, OnayPenceresi, Pencere, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import type { KatalogKarti } from '../tipler.ts';
import {
  BOS_OLCU, CipAlani, KipSecici, LISTE_ALANLARI, LISTE_KIPLERI, OLCU_KIPLERI, OLCU_SET, ilkListe, ilkOlcu, katalogDegerleri, sayiOku,
  type ListeAlani, type ListeDurumu, type ListeKipi, type OlcuDurumu,
} from './set-parcalari.tsx';
import { TUR_ADI, YERLER, YER_ADI, formAdi } from './tablo.ts';
import { useOrtakKartKaldir, useOrtakKartKaydet } from './veri.ts';

// 4089 a: ortak alternatif kartı penceresi. Alanlar malzemenin alternatif kartıyla aynıdır; ana kart yoktur: Birebir ve Pay bağlı her
// malzemenin kendi değerini izler. Uyan kart sayısı, tür (şartlıya dönme) ve geniş eşik malzeme başına sunucuda hesaplanır.
const TUM_OLCULER: readonly SetNiteligi[] = ['d', 's', 'a', 'b', 't', 'D', 'h', 'l'];

// Form "Bunlardan biri" ise o formların ölçüleri; değilse bütün ölçüler (form Birebir olduğunda her malzeme kendi formunu taşır).
function olcuAlanlari(formlar: readonly string[]): SetNiteligi[] {
  const l = formlar.filter((f): f is OlculuForm => (OLCULU_FORMLAR as readonly string[]).includes(f));
  if (l.length === 0) return [...TUM_OLCULER];
  const anahtarlar: string[] = l.flatMap((f) => [...FORM_OLCULERI[f].kesit, ...(FORM_OLCULERI[f].boy ? [FORM_OLCULERI[f].boy] : [])]);
  return [...new Set(anahtarlar)].filter((a): a is SetNiteligi => OLCU_SET.has(a));
}

export function OrtakKartPenceresi({ kartlar, kayit, kapat }: { kartlar: readonly KatalogKarti[]; kayit: OrtakAlternatifKarti | null; kapat: () => void }) {
  const kaydet = useOrtakKartKaydet();
  const kaldir = useOrtakKartKaldir();
  const { bildir } = useBildirim();
  const secenekler = useMemo(() => katalogDegerleri(kartlar), [kartlar]);
  const [ad, adYaz] = useState(kayit?.ad ?? '');
  const [notu, notuYaz] = useState(kayit?.notu ?? '');
  const [tur, turYaz] = useState<MuadilTuru>(kayit?.tur ?? 'tam');
  const [yerler, yerlerYaz] = useState<KullanimYeri[]>(kayit?.kullanimYerleri ?? [...YERLER]);
  const [liste, listeYaz] = useState<Record<ListeAlani, ListeDurumu>>(() => ilkListe(kayit, false));
  const [olcu, olcuYaz] = useState<Record<string, OlcuDurumu>>(() => ilkOlcu(kayit, false, []));
  const [genis, genisYaz] = useState(false);
  const [sor, sorYaz] = useState(false);
  const [hata, hataYaz] = useState<Record<string, string>>({});
  const olculer = olcuAlanlari(liste.form.kip === 'biri' ? liste.form.degerler : []);
  const bagli = kayit?.bagli.length ?? 0;

  const nitelikler: SetNiteligiYazimi[] = [
    ...LISTE_ALANLARI.flatMap(({ alan }): SetNiteligiYazimi[] => {
      const x = liste[alan];
      if (x.kip === 'birebir') return [{ nitelik: alan, kip: 'birebir', degerler: null, alt: null, ust: null, payAlt: null, payUst: null }];
      return x.kip === 'biri' && x.degerler.length > 0 ? [{ nitelik: alan, kip: null, degerler: x.degerler, alt: null, ust: null, payAlt: null, payUst: null }] : [];
    }),
    ...olculer.flatMap((a): SetNiteligiYazimi[] => {
      const x = olcu[a] ?? BOS_OLCU;
      if (x.kip === 'birebir') return [{ nitelik: a, kip: 'birebir', degerler: null, alt: null, ust: null, payAlt: null, payUst: null }];
      if (x.kip === 'pay') return [{ nitelik: a, kip: 'pay', degerler: null, alt: null, ust: null, payAlt: sayiOku(x.payAlt) ?? 0, payUst: sayiOku(x.payUst) ?? 0 }];
      const alt = sayiOku(x.alt), ust = sayiOku(x.ust);
      return x.kip === 'serbest' || (alt === null && ust === null) ? [] : [{ nitelik: a, kip: 'aralik', degerler: null, alt, ust, payAlt: null, payUst: null }];
    }),
  ];
  const yerelHata = (a: string): string | undefined => {
    const x = olcu[a];
    if (!x) return undefined;
    const sayilar = x.kip === 'pay' ? [sayiOku(x.payAlt), sayiOku(x.payUst)] : x.kip === 'aralik' ? [sayiOku(x.alt), sayiOku(x.ust)] : [];
    if (sayilar.some((v) => v !== null && !Number.isFinite(v))) return 'Sayı girin.';
    if (sayilar.some((v) => v !== null && v < 0)) return x.kip === 'pay' ? 'Pay eksi olamaz; aşağı payı "−" kutusuna pozitif yazın.' : 'Ölçü eksi olamaz.';
    if (x.kip === 'aralik' && sayilar[0] != null && sayilar[1] != null && sayilar[0] > sayilar[1]) return 'En az en çoktan büyük olamaz.';
    return undefined;
  };
  const olcuHatasi = (a: string) => yerelHata(a) ?? hata[`nitelikler.${a}`];
  const gecerli = olculer.every((a) => yerelHata(a) === undefined);
  const ozet = alternatifOzeti(nitelikler, null, formAdi).join(' · ');

  const listeKipi = (alan: ListeAlani, kip: ListeKipi) => listeYaz((l) => ({ ...l, [alan]: { ...l[alan], kip } }));
  const degistir = (alan: ListeAlani, deger: string) => listeYaz((l) => {
    const d = l[alan].degerler.includes(deger) ? l[alan].degerler.filter((x) => x !== deger) : [...l[alan].degerler, deger];
    return { ...l, [alan]: { kip: d.length > 0 ? 'biri' : l[alan].kip === 'birebir' ? 'birebir' : 'serbest', degerler: d } };
  });
  const olcuDegistir = (a: string, ek: Partial<OlcuDurumu>) => olcuYaz((o) => ({ ...o, [a]: { ...(o[a] ?? BOS_OLCU), ...ek } }));
  const gonder = () => {
    const h: Record<string, string> = {};
    if (ad.trim() === '') h.ad = 'Ortak kartın adını yazın.';
    if (nitelikler.length === 0) h.nitelikler = 'En az bir alanı Birebir ya da sınırlı yapın.';
    if (yerler.length === 0) h.kullanimYerleri = 'En az bir yer seçin.';
    hataYaz(h);
    if (Object.keys(h).length > 0 || !gecerli) return;
    kaydet.mutate({
      ...(kayit ? { id: kayit.id, surum: kayit.surum } : {}), ad: ad.trim(), tur, kullanimYerleri: yerler,
      notu: notu.trim() === '' ? null : notu.trim(), nitelikler, genisOnay: genis,
    }, {
      onSuccess: (c) => { bildir('tamam', c.bagli.length > 0 ? `Ortak kart kaydedildi · ${String(c.bagli.length)} malzemede güncellendi` : 'Ortak kart kaydedildi'); kapat(); },
      onError: (e) => {
        const alan = e instanceof ApiHatasi ? e.govde.alan : undefined;
        const ileti = hataIletisi(e, 'Ortak kart kaydedilemedi');
        hataYaz(alan ? { [alan]: ileti } : { genel: ileti });
      },
    });
  };
  const sil = () => {
    if (!kayit) return;
    kaldir.mutate({ id: kayit.id, surum: kayit.surum }, {
      onSuccess: () => { bildir('tamam', 'Ortak kart kaldırıldı'); kapat(); },
      onError: (e) => bildir('hata', hataIletisi(e, 'Ortak kart kaldırılamadı')),
      onSettled: () => sorYaz(false),
    });
  };
  const listeAlani = ({ alan, ad: baslik }: { alan: ListeAlani; ad: string }) => {
    const x = liste[alan];
    return (
      <div key={alan} className="tc-kalt-nit">
        <div className="tc-kalt-nit-bas"><b>{baslik}</b></div>
        <KipSecici ad={baslik} kipler={LISTE_KIPLERI} deger={x.kip} degistir={(k) => listeKipi(alan, k)} />
        {x.kip === 'birebir' && <span className="tc-alt-soluk">Her malzemenin kendi değeri</span>}
        {x.kip === 'biri' && (
          <CipAlani baslik={`${baslik} değerleri`} degerler={[...new Set([...secenekler[alan], ...x.degerler])]} secili={x.degerler}
            {...(alan === 'form' ? { ad: formAdi } : {})} degistir={(d) => degistir(alan, d)} />
        )}
        {alan === 'islem' && x.kip === 'biri' && <span className="tc-alt-soluk">İşaretli işlemlerin hepsi kartta olmalı.</span>}
        {hata[`nitelikler.${alan}`] && <p className="tc-kalt-hata" role="alert">{hata[`nitelikler.${alan}`]}</p>}
      </div>
    );
  };
  return (
    <Pencere
      acik
      genis
      kapat={kapat}
      baslik={kayit ? 'Ortak kartı düzenle' : 'Ortak kart ekle'}
      alt={(
        <div className="tc-mk-pencere-alt">
          {kayit && <Dugme simge="trash" onClick={() => sorYaz(true)}>Ortak kartı kaldır</Dugme>}
          <span className="tc-kalt-sag">
            <Dugme onClick={kapat}>Vazgeç</Dugme>
            <Dugme tur="birincil" yukleniyor={kaydet.isPending} onClick={gonder}>Kaydet</Dugme>
          </span>
        </div>
      )}
    >
      <div className="tc-alt-form">
        <Girdi etiket="Ad" maxLength={80} value={ad} hata={hata.ad} onChange={(e) => adYaz(e.target.value)} placeholder="ör. Paslanmaz mil, üst kalite" />
        <p className="tc-kalt-ozet" aria-live="polite"><b>Özet</b> {ozet || 'Bütün alanlar serbest'}</p>
        <p className="tc-alt-not">
          {bagli > 0
            ? `Bu ortak kart ${String(bagli)} malzemeye bağlı; kaydedince hepsinde aynı anda değişir.`
            : 'Kaydettikten sonra listeden Bağla ile malzemelere bağlayın.'}
          {' '}Birebir ve Pay her malzemenin kendi değerini izler.
        </p>
        {hata.nitelikler && <p className="tc-kalt-hata" role="alert">{hata.nitelikler}</p>}
        {LISTE_ALANLARI.slice(0, 1).map(listeAlani)}
        {olculer.map((a) => {
          const x = olcu[a] ?? BOS_OLCU;
          const e = olcuEtiketi(a);
          return (
            <div key={a} className="tc-kalt-nit">
              <div className="tc-kalt-nit-bas"><b>{e === a ? a : `${e} (${a})`}</b></div>
              <KipSecici ad={e} kipler={OLCU_KIPLERI} deger={x.kip} degistir={(k) => olcuDegistir(a, { kip: k })} />
              {x.kip === 'birebir' && <span className="tc-alt-soluk">Her malzemenin kendi ölçüsü</span>}
              {x.kip === 'pay' && (
                <div className="tc-kalt-bagla tc-kalt-aralik">
                  <Girdi etiket={`${e} aşağı pay (mm)`} inputMode="decimal" placeholder="0" value={x.payAlt} hata={olcuHatasi(a)}
                    onChange={(ev) => olcuDegistir(a, { payAlt: ev.target.value })} />
                  <Girdi etiket={`${e} yukarı pay (mm)`} inputMode="decimal" placeholder="0" value={x.payUst}
                    onChange={(ev) => olcuDegistir(a, { payUst: ev.target.value })} />
                </div>
              )}
              {x.kip === 'aralik' && (
                <>
                  <div className="tc-kalt-bagla tc-kalt-aralik">
                    <Girdi etiket={`${e} en az (mm)`} inputMode="decimal" placeholder="sınırsız" value={x.alt} hata={olcuHatasi(a)}
                      onChange={(ev) => olcuDegistir(a, { alt: ev.target.value })} />
                    <Girdi etiket={`${e} en çok (mm)`} inputMode="decimal" placeholder="sınırsız" value={x.ust}
                      onChange={(ev) => olcuDegistir(a, { ust: ev.target.value })} />
                  </div>
                  <span className="tc-alt-soluk">Aralık her bağlı malzemenin kendi ölçüsünü içermeli.</span>
                </>
              )}
            </div>
          );
        })}
        {LISTE_ALANLARI.slice(1).map(listeAlani)}
        <fieldset className="tc-kalt-cipler">
          <legend>Tür</legend>
          {(['tam', 'ust', 'sartli'] as const).map((t) => (
            <button key={t} type="button" className="tc-kalt-cip" aria-pressed={tur === t} onClick={() => turYaz(t)}>{TUR_ADI[t]}</button>
          ))}
        </fieldset>
        <p className="tc-alt-soluk">Şartlı muadil bir değer işaretliyse o malzemede kart Şartlı kaydedilir.</p>
        <fieldset className="tc-kalt-cipler">
          <legend>Nerede geçerli</legend>
          {YERLER.map((y) => (
            <button key={y} type="button" className="tc-kalt-cip" aria-pressed={yerler.includes(y)}
              onClick={() => yerlerYaz((l) => (l.includes(y) ? l.filter((x) => x !== y) : [...l, y]))}>{YER_ADI[y]}</button>
          ))}
          {hata.kullanimYerleri && <span className="tc-kalt-hata" role="alert">{hata.kullanimYerleri}</span>}
        </fieldset>
        <CokSatir etiket="Not" maxLength={300} rows={2} value={notu} onChange={(e) => notuYaz(e.target.value)} />
        {(hata.hedefler ?? hata.genel) && <p className="tc-kalt-hata" role="alert">{hata.hedefler ?? hata.genel}</p>}
        {hata.genisOnay && (
          <div className="tc-alt-kapali" role="note">
            <span>{hata.genisOnay}</span>
            <IsaretKutusu etiket="Bu kadar geniş olduğunu biliyorum" checked={genis} onChange={(e) => genisYaz(e.target.checked)} />
          </div>
        )}
      </div>
      <OnayPenceresi acik={sor} baslik="Ortak kart kaldırılsın mı?" onayMetni="Kaldır" tehlikeli yukleniyor={kaldir.isPending} onayla={sil} vazgec={() => sorYaz(false)}>
        <p>{bagli > 0 ? `Bağlı ${String(bagli)} malzemenin alternatif kartı silinmez; her biri bugünkü haliyle malzemenin kendi kartı olarak kalır.` : 'Ortak kart hiçbir malzemeye bağlı değil.'}</p>
      </OnayPenceresi>
    </Pencere>
  );
}

