import { useEffect, useMemo, useState } from 'react';
import type { AlternatifOnayi, AlternatifSeti, SetKosulu, SetKosuluOkuma } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { Dugme, Girdi, IsaretKutusu, Rozet, Secim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import type { KatalogKarti } from '../tipler.ts';
import { CipAlani, KipSecici } from '../alternatifler/set-parcalari.tsx';
import { useKosulSecenekleri, useOnayEkle, useOnayIptal } from '../alternatifler/veri.ts';
import { kullanimMetni, onayKullanimlari, useAlternatifKullanimlari } from '../alternatifler/KullanimIzi.tsx';

// 4280 (M1 a): alternatifin sabit koşul türleri. Boş bırakılan tür her yerde geçerlidir; türler arasında hepsi, tür içinde biri yeter.
// Koşullar sunucuda talepte, siparişte, emir değişiminde ve stok çıkışında denetlenir.
type Kip = 'hepsi' | 'bunlar';
export interface KosulDurumu {
  mamulKip: Kip; mamuller: { no: number; ad: string }[];
  musteriKip: Kip; musteriler: { id: number; ad: string }[];
  adimKip: Kip; adimlar: string[]; ekIslem: string;
  onayGerekir: boolean;
  sureKip: 'suresiz' | 'sinirli'; bitis: string; miktar: string;
}
export const BOS_KOSUL: KosulDurumu = {
  mamulKip: 'hepsi', mamuller: [], musteriKip: 'hepsi', musteriler: [], adimKip: 'hepsi', adimlar: [], ekIslem: '', onayGerekir: false, sureKip: 'suresiz', bitis: '', miktar: '',
};

export function kosulDurumu(k: SetKosuluOkuma): KosulDurumu {
  const tur = (t: string) => k.kosullar.filter((x) => x.tur === t);
  const mamuller = tur('mamul').map((x) => ({ no: x.mamulNo ?? 0, ad: x.ad }));
  const musteriler = tur('musteri').map((x) => ({ id: x.firmaId ?? 0, ad: x.ad }));
  const adimlar = tur('operasyon').map((x) => x.operasyon ?? x.ad);
  return {
    mamulKip: mamuller.length ? 'bunlar' : 'hepsi', mamuller, musteriKip: musteriler.length ? 'bunlar' : 'hepsi', musteriler,
    adimKip: adimlar.length ? 'bunlar' : 'hepsi', adimlar, ekIslem: k.ekIslem ?? '', onayGerekir: k.onayGerekir,
    sureKip: k.bitis !== null || k.miktarSiniri !== null ? 'sinirli' : 'suresiz', bitis: k.bitis ?? '', miktar: k.miktarSiniri === null ? '' : String(k.miktarSiniri),
  };
}

const sayi = (v: string): number | null => (v.trim() === '' ? null : Number(v.replace(',', '.')));

export function kosulYazimi(d: KosulDurumu): SetKosulu {
  const sinirli = d.sureKip === 'sinirli';
  return {
    kosullar: [
      ...(d.mamulKip === 'bunlar' ? d.mamuller.map((m) => ({ tur: 'mamul' as const, mamulNo: m.no, firmaId: null, operasyon: null })) : []),
      ...(d.musteriKip === 'bunlar' ? d.musteriler.map((m) => ({ tur: 'musteri' as const, mamulNo: null, firmaId: m.id, operasyon: null })) : []),
      ...(d.adimKip === 'bunlar' ? d.adimlar.map((a) => ({ tur: 'operasyon' as const, mamulNo: null, firmaId: null, operasyon: a })) : []),
    ],
    ekIslem: d.ekIslem.trim() === '' ? null : d.ekIslem.trim(), onayGerekir: d.onayGerekir,
    bitis: sinirli && d.bitis !== '' ? d.bitis : null, miktarSiniri: sinirli ? sayi(d.miktar) : null,
  };
}

// İleri ve kayıt için eksik; tamamsa null.
export function kosulEksigi(d: KosulDurumu): string | null {
  if (d.mamulKip === 'bunlar' && d.mamuller.length === 0) return 'Yalnız bunlarda seçilen mamul listesi boş.';
  if (d.musteriKip === 'bunlar' && d.musteriler.length === 0) return 'Yalnız bunlarda seçilen müşteri listesi boş.';
  if (d.adimKip === 'bunlar' && d.adimlar.length === 0) return 'Yalnız bu adımlarda seçilen üretim adımı listesi boş.';
  if (d.sureKip === 'sinirli') {
    const m = sayi(d.miktar);
    if (m !== null && !(m > 0)) return 'Toplam miktar sıfırdan büyük bir sayı olmalı.';
    if (d.bitis === '' && m === null) return 'Sınırlı geçerlilikte bitiş tarihi ya da toplam miktar girin.';
  }
  return null;
}

export function kosulOzeti(d: KosulDurumu): string[] {
  const k = kosulYazimi(d);
  const l: string[] = [];
  if (d.mamulKip === 'bunlar' && d.mamuller.length) l.push(`yalnız ${d.mamuller.map((m) => m.ad).join(', ')}`);
  if (d.musteriKip === 'bunlar' && d.musteriler.length) l.push(`müşteri ${d.musteriler.map((m) => m.ad).join(', ')}`);
  if (d.adimKip === 'bunlar' && d.adimlar.length) l.push(`adım ${d.adimlar.join(', ')}`);
  if (k.ekIslem !== null) l.push(`ek işlem: ${k.ekIslem}`);
  if (k.onayGerekir) l.push('müşteri onayıyla');
  if (k.bitis !== null) l.push(`${tarihMetni(k.bitis)} tarihine kadar`);
  if (k.miktarSiniri !== null) l.push(`en çok ${String(k.miktarSiniri)} kg`);
  return l;
}

const HEPSI_BUNLAR = (hepsi: string, bunlar: string) => [{ kip: 'hepsi' as const, ad: hepsi }, { kip: 'bunlar' as const, ad: bunlar }];
const bugun = () => tesisSaati(Date.now()).slice(0, 10);

function useGecikmeli(deger: string): string {
  const [g, gYaz] = useState(deger);
  useEffect(() => { const s = setTimeout(() => { gYaz(deger.trim()); }, 300); return () => { clearTimeout(s); }; }, [deger]);
  return g;
}

export function KosullarBolumu({ kartlar, deger, degistir, set, bildir, onaysiz = false, basliksiz = false }: {
  kartlar: readonly KatalogKarti[]; deger: KosulDurumu; degistir: (d: KosulDurumu) => void;
  // Var olan alternatif: müşteri onayları yalnız kayıtlı alternatife girilir.
  set: AlternatifSeti | null; bildir: (m: string, ton?: 'tamam' | 'bilgi' | 'hata') => void;
  // 4280 D6b: ortak kartta müşteri onayı şartı yoktur (n1).
  onaysiz?: boolean;
  // 4629: formda başlığı açılır bölüm taşır; burada yalnız açıklama kalır.
  basliksiz?: boolean;
}) {
  const mamulKartlari = useMemo(() => kartlar.filter((k) => k.kayit.tur === 'mamul').map((k) => ({ no: k.no, ad: k.kayit.com.kod || k.kimlik }))
    .sort((a, b) => a.ad.localeCompare(b.ad, 'tr')), [kartlar]);
  const [ara, araYaz] = useState('');
  const secenek = useKosulSecenekleri(useGecikmeli(ara), deger.musteriKip === 'bunlar' || deger.adimKip === 'bunlar' || deger.onayGerekir);
  const yaz = (ek: Partial<KosulDurumu>) => { degistir({ ...deger, ...ek }); };
  const [yeniAdim, yeniAdimYaz] = useState('');
  const adimlar = secenek.data?.operasyonlar ?? [];
  const adimCevir = (x: string) => { yaz({ adimlar: deger.adimlar.includes(x) ? deger.adimlar.filter((y) => y !== x) : [...deger.adimlar, x] }); };
  const musteriSecenekleri = (secenek.data?.musteriler ?? []).filter((m) => !deger.musteriler.some((x) => x.id === m.id));
  return (
    <section className="tc-alt-bolum" aria-label="Koşullar">
      {basliksiz
        ? <p className="tc-alt-soluk">Boş bırakılırsa her yerde geçerli.</p>
        : <h4 className="tc-alt-alt-baslik">Koşullar <span className="tc-alt-soluk">(boş bırakılırsa her yerde geçerli)</span></h4>}
      <div className="tc-kalt-nit" data-alan="kosul-mamul">
        <div className="tc-kalt-nit-bas"><b>Hangi mamulde</b></div>
        <KipSecici ad="Mamul" kipler={HEPSI_BUNLAR('Hepsinde', 'Yalnız bunlarda')} deger={deger.mamulKip} degistir={(k) => { yaz({ mamulKip: k }); }} />
        {deger.mamulKip === 'bunlar' && (
          <>
            {deger.mamuller.length > 0 && <CipAlani baslik="Seçili mamuller" degerler={deger.mamuller.map((m) => String(m.no))} secili={deger.mamuller.map((m) => String(m.no))}
              ad={(x) => deger.mamuller.find((m) => String(m.no) === x)?.ad ?? x} degistir={(x) => { yaz({ mamuller: deger.mamuller.filter((m) => String(m.no) !== x) }); }} />}
            <Secim etiket="Mamul ekle" value="" bosSecenek={mamulKartlari.length ? 'Mamul seçin' : 'Katalogda mamul kartı yok'}
              secenekler={mamulKartlari.filter((m) => !deger.mamuller.some((x) => x.no === m.no)).map((m) => ({ deger: String(m.no), baslik: m.ad }))}
              onChange={(e) => { const m = mamulKartlari.find((x) => String(x.no) === e.target.value); if (m) yaz({ mamuller: [...deger.mamuller, m] }); }} />
          </>
        )}
      </div>
      <div className="tc-kalt-nit" data-alan="kosul-musteri">
        <div className="tc-kalt-nit-bas"><b>Hangi müşteride</b></div>
        <KipSecici ad="Müşteri" kipler={HEPSI_BUNLAR('Hepsinde', 'Yalnız bunlarda')} deger={deger.musteriKip} degistir={(k) => { yaz({ musteriKip: k }); }} />
        {deger.musteriKip === 'bunlar' && (
          <>
            {deger.musteriler.length > 0 && <CipAlani baslik="Seçili müşteriler" degerler={deger.musteriler.map((m) => String(m.id))} secili={deger.musteriler.map((m) => String(m.id))}
              ad={(x) => deger.musteriler.find((m) => String(m.id) === x)?.ad ?? x} degistir={(x) => { yaz({ musteriler: deger.musteriler.filter((m) => String(m.id) !== x) }); }} />}
            <div className="tc-kalt-bagla tc-kalt-aralik">
              <Girdi etiket="Müşteri ara" type="search" value={ara} maxLength={80} placeholder="ad ya da kod" onChange={(e) => { araYaz(e.target.value); }} />
              <Secim etiket="Müşteri ekle" value="" bosSecenek={musteriSecenekleri.length ? 'Müşteri seçin' : 'Uyan müşteri yok'}
                secenekler={musteriSecenekleri.map((m) => ({ deger: String(m.id), baslik: m.kod ? `${m.kod} · ${m.ad}` : m.ad }))}
                onChange={(e) => { const m = musteriSecenekleri.find((x) => String(x.id) === e.target.value); if (m) yaz({ musteriler: [...deger.musteriler, { id: m.id, ad: m.ad }] }); }} />
            </div>
          </>
        )}
      </div>
      <div className="tc-kalt-nit" data-alan="kosul-adim">
        <div className="tc-kalt-nit-bas"><b>Hangi üretim adımında</b><span className="tc-alt-soluk">bileşenin harcandığı rota adımı</span></div>
        <KipSecici ad="Üretim adımı" kipler={HEPSI_BUNLAR('Her adımda', 'Yalnız bu adımlarda')} deger={deger.adimKip} degistir={(k) => { yaz({ adimKip: k }); }} />
        {deger.adimKip === 'bunlar' && (
          <>
            {deger.adimlar.length > 0 && <CipAlani baslik="Seçili üretim adımları" degerler={deger.adimlar} secili={deger.adimlar} degistir={adimCevir} />}
            <div className="tc-kalt-bagla tc-kalt-aralik">
              <Secim etiket="Adım seç" value="" bosSecenek={adimlar.length ? 'Operasyon seçin' : 'Operasyon listesi boş'}
                secenekler={adimlar.filter((a) => !deger.adimlar.includes(a)).map((a) => ({ deger: a, baslik: a }))}
                onChange={(e) => { if (e.target.value) adimCevir(e.target.value); }} />
              <Girdi etiket="Listede olmayan adım" value={yeniAdim} maxLength={80} onChange={(e) => { yeniAdimYaz(e.target.value); }} />
              <Dugme simge="plus" disabled={yeniAdim.trim() === ''} onClick={() => { const a = yeniAdim.trim(); if (!deger.adimlar.includes(a)) adimCevir(a); yeniAdimYaz(''); }}>Adım ekle</Dugme>
            </div>
          </>
        )}
        <Girdi etiket="Ek işlem gerekirse (emirde uyarı olarak görünür)" maxLength={120} value={deger.ekIslem} placeholder="ör. Ø52'den Ø50'ye kaba tornalama"
          onChange={(e) => { yaz({ ekIslem: e.target.value }); }} />
      </div>
      {!onaysiz && <div className="tc-kalt-nit" data-alan="kosul-onay">
        <div className="tc-kalt-nit-bas"><b>Müşteri onayı</b></div>
        <IsaretKutusu etiket="Müşteri onayı gerekir" checked={deger.onayGerekir} onChange={(e) => { yaz({ onayGerekir: e.target.checked }); }} />
        {deger.onayGerekir && (
          <>
            <span className="tc-alt-soluk">Geçerli onayı olmayan yerde alternatif seçilemez; kullanılan miktar onaydan düşer ve malzeme izine onay no yazılır.</span>
            {set === null
              ? <span className="tc-alt-soluk">Onaylar alternatif kaydedildikten sonra, Düzenle ile girilir.</span>
              : <OnayListesi set={set} mamuller={deger.mamulKip === 'bunlar' && deger.mamuller.length ? deger.mamuller : mamulKartlari}
                musteriler={deger.musteriKip === 'bunlar' && deger.musteriler.length ? deger.musteriler : (secenek.data?.musteriler ?? [])} bildir={bildir} />}
          </>
        )}
      </div>}
      <div className="tc-kalt-nit" data-alan="kosul-sure">
        <div className="tc-kalt-nit-bas"><b>Geçerlilik</b></div>
        <KipSecici ad="Geçerlilik" kipler={[{ kip: 'suresiz' as const, ad: 'Süresiz' }, { kip: 'sinirli' as const, ad: 'Tarih ya da miktarla sınırlı' }]} deger={deger.sureKip}
          degistir={(k) => { yaz({ sureKip: k }); }} />
        {deger.sureKip === 'sinirli' && (
          <div className="tc-kalt-bagla tc-kalt-aralik">
            <Girdi etiket="Bitiş tarihi (o gün dahil)" type="date" value={deger.bitis} onChange={(e) => { yaz({ bitis: e.target.value }); }} />
            <Girdi etiket="Toplam miktar (kg)" inputMode="decimal" placeholder="sınırsız" value={deger.miktar} onChange={(e) => { yaz({ miktar: e.target.value }); }} />
          </div>
        )}
      </div>
    </section>
  );
}

const onayGecerli = (o: AlternatifOnayi, gun: string) => o.iptalZamani === null && (o.bitis === null || o.bitis >= gun);

function OnayListesi({ set, mamuller, musteriler, bildir }: {
  set: AlternatifSeti; mamuller: readonly { no: number; ad: string }[]; musteriler: readonly { id: number; ad: string }[];
  bildir: (m: string, ton?: 'tamam' | 'bilgi' | 'hata') => void;
}) {
  const ekle = useOnayEkle();
  const iptal = useOnayIptal();
  // 4280 D6a iz: onaydan düşülen kullanım, emirlerdeki ikamelerden (kalan hesabıyla aynı).
  const kullanilan = onayKullanimlari(useAlternatifKullanimlari(set.id).data);
  const gun = bugun();
  const [form, formYaz] = useState<null | { onayNo: string; firmaId: string; mamulNo: string; miktar: string; baslangic: string; bitis: string }>(null);
  const eksik = form === null ? null
    : form.onayNo.trim() === '' ? 'Onay no girin.'
      : form.firmaId === '' ? 'Müşteri seçin.'
        : form.baslangic === '' ? 'Başlangıç tarihi girin.'
          : form.bitis !== '' && form.bitis < form.baslangic ? 'Bitiş başlangıçtan önce olamaz.'
            : sayi(form.miktar) !== null && !((sayi(form.miktar) ?? 0) > 0) ? 'Miktar sıfırdan büyük olmalı.' : null;
  const kaydet = () => {
    if (form === null || eksik !== null) return;
    ekle.mutate({
      setId: set.id, onayNo: form.onayNo.trim(), firmaId: Number(form.firmaId), mamulNo: form.mamulNo === '' ? null : Number(form.mamulNo),
      baslangic: form.baslangic, bitis: form.bitis === '' ? null : form.bitis, miktarSiniri: sayi(form.miktar),
    }, {
      onSuccess: () => { bildir(`${form.onayNo.trim()} onayı kaydedildi`, 'tamam'); formYaz(null); },
      onError: (e) => { bildir(hataIletisi(e, 'Onay kaydedilemedi'), 'hata'); },
    });
  };
  return (
    <>
      <ul className="tc-kalt-liste" aria-label="Müşteri onayları">
        {set.onaylar.length === 0 && <li className="tc-alt-soluk">Henüz onay yok.</li>}
        {set.onaylar.map((o) => {
          const gecerli = onayGecerli(o, gun);
          return (
            <li key={o.id} className="tc-kalt-satir">
              <span className={gecerli ? 'mono' : 'mono tc-kalt-cizili'}>{o.onayNo}</span>
              <span className="tc-kalt-ad-metin">{[o.firmaAd, o.mamulKod ?? 'bütün mamuller', `${tarihMetni(o.baslangic)} – ${o.bitis === null ? 'süresiz' : tarihMetni(o.bitis)}`,
                o.miktarSiniri === null ? 'miktar sınırsız' : `en çok ${String(o.miktarSiniri)} kg`, `kullanılan ${kullanimMetni(kullanilan.get(o.id) ?? 0)}`].join(' · ')}</span>
              <Rozet ton={gecerli ? 'tamam' : 'pasif'}>{o.iptalZamani !== null ? 'İptal' : gecerli ? 'Geçerli' : 'Süresi bitti'}</Rozet>
              {gecerli && o.ozetDegisti && <span className="tc-kalt-hata" role="note">{`Kapsam değişti: onay eski özete göre (${o.ozet})`}</span>}
              {o.iptalZamani === null && (
                <Dugme simge="x" yukleniyor={iptal.isPending && iptal.variables.id === o.id} aria-label={`${o.onayNo} iptal et`}
                  onClick={() => { iptal.mutate({ id: o.id, surum: o.surum }, { onSuccess: () => { bildir(`${o.onayNo} iptal edildi`, 'tamam'); }, onError: (e) => { bildir(hataIletisi(e, 'Onay iptal edilemedi'), 'hata'); } }); }}>
                  İptal et
                </Dugme>
              )}
            </li>
          );
        })}
      </ul>
      {form === null
        ? <Dugme simge="plus" onClick={() => { formYaz({ onayNo: '', firmaId: musteriler.length === 1 ? String(musteriler[0]!.id) : '', mamulNo: '', miktar: '', baslangic: gun, bitis: '' }); }}>Onay ekle</Dugme>
        : (
          <fieldset className="tc-alt-bolum" aria-label="Yeni müşteri onayı">
            <legend className="tc-alt-alt-baslik">Yeni müşteri onayı</legend>
            <div className="tc-kalt-bagla tc-kalt-aralik">
              <Girdi etiket="Onay no" maxLength={40} placeholder="ör. ORN-ONAY-0013" value={form.onayNo} onChange={(e) => { formYaz({ ...form, onayNo: e.target.value }); }} />
              <Secim etiket="Müşteri" bosSecenek="Müşteri seçin" value={form.firmaId} secenekler={musteriler.map((m) => ({ deger: String(m.id), baslik: m.ad }))}
                onChange={(e) => { formYaz({ ...form, firmaId: e.target.value }); }} />
            </div>
            <div className="tc-kalt-bagla tc-kalt-aralik">
              <Secim etiket="Mamul (boş: bütün mamuller)" bosSecenek="Hepsi" value={form.mamulNo} secenekler={mamuller.map((m) => ({ deger: String(m.no), baslik: m.ad }))}
                onChange={(e) => { formYaz({ ...form, mamulNo: e.target.value }); }} />
              <Girdi etiket="İzin verilen miktar (kg)" inputMode="decimal" placeholder="sınırsız" value={form.miktar} onChange={(e) => { formYaz({ ...form, miktar: e.target.value }); }} />
            </div>
            <div className="tc-kalt-bagla tc-kalt-aralik">
              <Girdi etiket="Başlangıç" type="date" value={form.baslangic} onChange={(e) => { formYaz({ ...form, baslangic: e.target.value }); }} />
              <Girdi etiket="Bitiş (o gün dahil)" type="date" value={form.bitis} onChange={(e) => { formYaz({ ...form, bitis: e.target.value }); }} />
            </div>
            {eksik !== null && <span className="tc-alt-soluk" role="status">{eksik}</span>}
            <span className="tc-kalt-sag">
              <Dugme onClick={() => { formYaz(null); }}>Vazgeç</Dugme>
              <Dugme tur="birincil" simge="check" disabled={eksik !== null} yukleniyor={ekle.isPending} onClick={kaydet}>Onayı kaydet</Dugme>
            </span>
          </fieldset>
        )}
    </>
  );
}
