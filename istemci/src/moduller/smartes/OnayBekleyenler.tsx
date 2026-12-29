import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { AdetKarariCevabi, AdetOnaylariCevabi, SayimYenidenDeneCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { Dugme, DurumKutusu, Girdi, Kart, OnayPenceresi, Rozet, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useGenis } from './genis.ts';
import { YOK, zamanMetni } from './gosterim.ts';
import { SurenIsler } from './SurenIsler.tsx';
import './smartes.css';

type OnaySatiri = AdetOnaylariCevabi['satirlar'][number];

// Bekleyen liste tek sayfada; sınırı aşarsa en eskiler önce gelir, onaylandıkça sıradakiler görünür.
const BEKLEYEN_SAYFA_BOYU = 200;
const KARAR_SAYFA_BOYU = 10;
const YAZILAMAYAN_SAYFA_BOYU = 200;
const CAKISAN_SAYFA_BOYU = 50;

// 3760: tür onaylanınca yazılacak kayıttır: sağlam sayım, hurda, sağlamdan düşen sayım düzeltmesi ("Fazla M30") ya da kalite kararı bekleyen
// hatalı parça ("Rework"). Eski "red" satırı fire eşlemesinden önce kuyruğa girmiş adettir; onaylanmaz.
const TUR: Record<OnaySatiri['tur'], { ad: string; ton: RozetTonu; birim: string }> = {
  saglam: { ad: 'Sağlam', ton: 'bilgi', birim: 'sağlam' },
  hurda: { ad: 'Hurda', ton: 'hata', birim: 'hurda' },
  'sayim-duzeltme': { ad: 'Sayım düzeltmesi', ton: 'uyari', birim: 'sağlamdan düşer' },
  hatali: { ad: 'Hatalı parça', ton: 'uyari', birim: 'hatalı parça' },
  red: { ad: 'Fire', ton: 'hata', birim: 'red' },
};
const HURDA_TURLERI: readonly OnaySatiri['tur'][] = ['hurda', 'sayim-duzeltme', 'hatali', 'red'];
const isaretli = (n: number): string => (n > 0 ? `+${n.toLocaleString('tr-TR')}` : `−${Math.abs(n).toLocaleString('tr-TR')}`);
const ozet = (s: OnaySatiri): string => `${s.duzeltme ? isaretli(s.adet) : s.adet.toLocaleString('tr-TR')} ${TUR[s.tur].birim}`;
const fark = (s: OnaySatiri): string | null =>
  s.makineSaglam !== null && s.smartesSaglam !== null && s.makineSaglam !== s.smartesSaglam ? `Makine sayacı ${s.makineSaglam.toLocaleString('tr-TR')}` : null;
const emirMetni = (s: { emirNo: string | null; opNo: number | null; isEmriNo: string | null }): string =>
  s.emirNo === null ? (s.isEmriNo ?? YOK) : `${s.emirNo}${s.opNo !== null ? ` · Op ${s.opNo}` : ''}`;

const SUZGEC = [
  { deger: 'hepsi', baslik: 'Hepsi' }, { deger: 'adet', baslik: 'Adet' }, { deger: 'fire', baslik: 'Fire' },
  { deger: 'durus', baslik: 'Duruş' }, { deger: 'farkli', baslik: 'Farkı olanlar' },
] as const;

// 4277: doğrudan kipte satır neden beklediğini söyler; yazılamayan satırda CORE'un iletisi yönetim ekranında görünür.
const BEKLEME_NOTU: Record<NonNullable<OnaySatiri['bekleme']>, string> = {
  'fire-eslenmedi': 'Fire adı eşlenmedi; Eşlemeler > Fire’de eşlenince kendiliğinden yazılır.',
  'eksi-fark': 'SmartES sayacı düştü; onaylanırsa sağlamdan düşer.',
  'bag-oncesi': 'SmartES kaydı eşlenmeden önce sayılmış. İstenirse emirdeki SmartES rozetinden "Üretim sayılarını göster" ile alınır ya da burada karar verilir.',
  'terminal-isi': 'Bu sırada tezgâhta terminalden başlatılan iş çalışıyordu; aynı parça iki işe yazılmasın diye kararınızı bekliyor.',
  'kisi-eslenmedi': 'SmartES kullanıcısı CORE kişisine eşlenmedi; Eşlemeler > Kullanıcı’da eşleyin.',
};
// 4851: iki iş de satırda okunur; karar hangi işte sayıldığıdır.
// 4874: terminal işi satırın kendi adımıysa adet, aktarım kapalıyken o adıma terminalden de girilmiştir.
const kendiAdimi = (s: OnaySatiri): boolean => s.terminalIsi !== null && s.terminalIsi.emirNo === s.emirNo && s.terminalIsi.opNo === s.opNo;
const beklemeNotu = (s: OnaySatiri): string | null => (s.bekleme === null ? null : s.bekleme === 'terminal-isi' && s.terminalIsi !== null
  ? kendiAdimi(s) ? 'SmartES sayım aktarımı kapalıyken bu adıma CORE’da da adet girildi. Aynı parçalarsa yazmayın.' : `Bu sırada tezgâhta terminalden başlatılan ${emirMetni({ ...s.terminalIsi, isEmriNo: null })} çalışıyordu. Parçalar hangi işin?` : BEKLEME_NOTU[s.bekleme]);
// Bilgisayarda tablo kalır, telefonda kart bütün sütunları gösterir.
const kartta = (s: readonly Sutun<OnaySatiri>[]): readonly Sutun<OnaySatiri>[] => s.map((x) => ({ kartta: true, ...x }));
const TERMINALDE_SAYILDI = 'Terminalde sayıldı';
const yazilamamaNedeni = (s: OnaySatiri): string => s.hata ?? beklemeNotu(s) ?? YOK;

function sonucIletisi(c: AdetKarariCevabi, fiil: string): string {
  const ilk = c.hatalar[0];
  return ilk === undefined ? `${c.islenen} kayıt ${fiil}.` : `${c.islenen} kayıt ${fiil}; ${c.hatalar.length} kayıt işlenemedi: ${ilk.ileti}`;
}

export function OnayBekleyenler() {
  const oturum = useOturum();
  const onaylayabilir = oturum.data?.islemler.includes('smartes.adet-onayla') === true;
  // Tablette sabit karar sütunu satırla birlikte ekran dışına kayardı; orada da kart kullanılır.
  const kip = useGenis() ? 'kayit' : 'uyarlanir';
  const { bildir } = useBildirim();
  const qc = useQueryClient();
  const [suzgec, suzgecYaz] = useState<string>('hepsi');
  const [red, redYaz] = useState<readonly OnaySatiri[] | null>(null);
  const [neden, nedenYaz] = useState('');
  // Toplu onayda sağlamdan düşen ya da terminalde de sayılmış olabilecek satır gözden kaçmasın: seçimde varsa önce sorulur.
  const [topluOnay, topluOnayYaz] = useState<readonly OnaySatiri[] | null>(null);
  const liste = useQuery({
    queryKey: anahtarlar.onay('bekliyor'),
    queryFn: () => api.get<AdetOnaylariCevabi>(`/smartes/adet-onaylari?gorunum=bekliyor&sayfaBoyu=${BEKLEYEN_SAYFA_BOYU}`),
  });
  const kararlar = useQuery({
    queryKey: anahtarlar.onay('karar'),
    queryFn: () => api.get<AdetOnaylariCevabi>(`/smartes/adet-onaylari?gorunum=karar&sayfaBoyu=${KARAR_SAYFA_BOYU}`),
  });
  // 4761: üretim emri listesinden ve bildirimden gelen bağlantı yazılamayanları o emre süzer.
  const [adres, adresYaz] = useSearchParams();
  const adresEmri = adres.get('emir');
  const emir = adresEmri !== null && /^[1-9]\d{0,8}$/.test(adresEmri) ? adresEmri : null;
  const yazilamayan = useQuery({
    queryKey: anahtarlar.onay('yazilamayan', emir),
    queryFn: () => api.get<AdetOnaylariCevabi>(`/smartes/adet-onaylari?gorunum=yazilamayan&sayfaBoyu=${YAZILAMAYAN_SAYFA_BOYU}${emir === null ? '' : `&emir=${emir}`}`),
  });
  const cakisan = useQuery({
    queryKey: anahtarlar.onay('cakisan'),
    queryFn: () => api.get<AdetOnaylariCevabi>(`/smartes/adet-onaylari?gorunum=cakisan&sayfaBoyu=${CAKISAN_SAYFA_BOYU}`),
  });
  const dogrudan = liste.data?.kip === 'dogrudan';
  const bitti = (c: AdetKarariCevabi, fiil: string) => {
    bildir(c.hatalar.length === 0 ? 'tamam' : 'hata', sonucIletisi(c, fiil));
    redYaz(null); nedenYaz('');
    void qc.invalidateQueries({ queryKey: anahtarlar.kok });
  };
  const onayla = useMutation({
    // Görülen tür de gider: arada fire eşlemesi değiştiyse sunucu yazmaz.
    mutationFn: (s: readonly OnaySatiri[]) => api.post<AdetKarariCevabi>('/smartes/adet-onaylari/onayla', {
      idler: s.map((x) => x.id), turler: Object.fromEntries(s.map((x) => [String(x.id), x.tur])),
    }),
    onSuccess: (c) => { topluOnayYaz(null); bitti(c, 'onaylandı ve üretim emrine işlendi'); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Onaylanamadı')); },
  });
  const yenidenDene = useMutation({
    mutationFn: () => api.post<SayimYenidenDeneCevabi>('/smartes/adet-onaylari/yeniden-dene', {}),
    onSuccess: (c) => {
      bildir(c.hatali === 0 ? 'tamam' : 'hata', `${c.yazilan} kayıt yazıldı; ${c.bekleyen} kayıt eşleme bekliyor, ${c.hatali} kayıt yine yazılamadı.`);
      void qc.invalidateQueries({ queryKey: anahtarlar.kok });
    },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Yeniden denenemedi')); },
  });
  const reddet = useMutation({
    mutationFn: (g: { idler: number[]; neden: string }) => api.post<AdetKarariCevabi>('/smartes/adet-onaylari/reddet', g),
    onSuccess: (c) => { bitti(c, 'reddedildi; CORE’a işlenmedi'); },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Reddedilemedi')); },
  });
  const satirlar = (liste.data?.satirlar ?? []).filter((s) => suzgec === 'hepsi'
    || (suzgec === 'farkli' ? fark(s) !== null : suzgec === 'adet' ? s.tur === 'saglam' : suzgec === 'fire' ? HURDA_TURLERI.includes(s.tur) : false));
  const sutunlar: readonly Sutun<OnaySatiri>[] = [
    // İlk sütun düz metindir: seçim kutusunun erişilebilir adı ondan kurulur.
    { anahtar: 'emir', baslik: 'Üretim emri', hucre: (s) => emirMetni(s), mono: true, kirilmaz: true },
    { anahtar: 'tur', baslik: 'Tür', hucre: (s) => <Rozet ton={TUR[s.tur].ton}>{TUR[s.tur].ad}</Rozet>, csv: (s) => TUR[s.tur].ad, kirilmaz: true },
    {
      anahtar: 'ozet', baslik: 'İşlenecek',
      hucre: (s) => {
        const f = fark(s);
        return (
          <span className="tc-ob-ozet">
            <span className="tc-ob-eylem">{s.duzeltme && <Rozet ton="uyari">Düzeltme</Rozet>}<strong>{ozet(s)}</strong>{f !== null && <Rozet ton="uyari">{f}</Rozet>}</span>
            {s.fireAdi !== null && <span className="tc-sm-not">{`SmartES fire adı: ${s.fireAdi}`}</span>}
            {s.bekleme !== null && <span className="tc-sm-not">{beklemeNotu(s)}</span>}
            {s.emirId === null && <span className="tc-sm-not">CORE iş emriyle eşleşmedi; onaylanamaz.</span>}
            <span className="tc-sm-not">{s.istasyonKodu ?? YOK} · {s.makineKodu ?? YOK}</span>
            <span className="tc-sm-not">{`Geldi: ${zamanMetni(s.olusma)}`}</span>
          </span>
        );
      },
    },
    ...(onaylayabilir ? [{
      anahtar: 'eylem', baslik: 'Karar', csv: false as const, sabit: 'sag' as const,
      hucre: (s: OnaySatiri) => (s.bekleme === 'terminal-isi' ? (
        <span className="tc-ob-eylem" data-metinli>
          <Dugme simge="check" aria-label={`${emirMetni(s)} ${ozet(s)}: SmartES'teki işe yaz`} onClick={() => { onayla.mutate([s]); }} disabled={onayla.isPending || reddet.isPending || s.emirId === null || s.tur === 'red'}>SmartES’teki işe yaz</Dugme>
          <Dugme simge="x" aria-label={`${emirMetni(s)} ${ozet(s)}: yazma, terminalde sayıldı`} onClick={() => { reddet.mutate({ idler: [s.id], neden: TERMINALDE_SAYILDI }); }} disabled={onayla.isPending || reddet.isPending}>Yazma, terminalde sayıldı</Dugme>
        </span>
      ) : (
        <span className="tc-ob-eylem">
          <Dugme simge="check" onClick={() => { onayla.mutate([s]); }} disabled={onayla.isPending || s.emirId === null || s.tur === 'red'}>Onayla</Dugme>
          <Dugme simge="x" aria-label={`${emirMetni(s)} ${ozet(s)} kaydını reddet`} onClick={() => { redYaz([s]); }} />
        </span>
      )),
    }] : []),
  ];
  const yazilamayanSutunlar: readonly Sutun<OnaySatiri>[] = [
    { anahtar: 'emir', baslik: 'Üretim emri', hucre: (s) => emirMetni(s), mono: true, kirilmaz: true },
    { anahtar: 'tur', baslik: 'Tür', hucre: (s) => <Rozet ton={TUR[s.tur].ton}>{TUR[s.tur].ad}</Rozet>, csv: (s) => TUR[s.tur].ad, kirilmaz: true },
    {
      anahtar: 'ozet', baslik: 'Yazılacak', kirilmaz: true,
      hucre: (s) => (
        <span className="tc-ob-ozet">
          <strong>{ozet(s)}</strong>
          <span className="tc-sm-not">{s.istasyonKodu ?? YOK} · {s.makineKodu ?? YOK}</span>
          <span className="tc-sm-not">{`Geldi: ${zamanMetni(s.olusma)}`}</span>
        </span>
      ),
    },
    { anahtar: 'neden', baslik: 'Neden', hucre: (s) => yazilamamaNedeni(s), csv: (s) => yazilamamaNedeni(s) },
    { anahtar: 'kullanici', baslik: 'Kullanıcı', hucre: (s) => s.smartesKullanici ?? YOK },
    ...(onaylayabilir ? [{
      anahtar: 'eylem', baslik: 'Karar', csv: false as const, sabit: 'sag' as const,
      hucre: (s: OnaySatiri) => <Dugme simge="x" aria-label={`${emirMetni(s)} ${ozet(s)} kaydını reddet`} onClick={() => { redYaz([s]); }} />,
    }] : []),
  ];
  const cakisanSutunlar: readonly Sutun<OnaySatiri>[] = [
    { anahtar: 'emir', baslik: 'Üretim emri', hucre: (s) => emirMetni(s), mono: true, kirilmaz: true },
    { anahtar: 'tur', baslik: 'Tür', hucre: (s) => <Rozet ton={TUR[s.tur].ton}>{TUR[s.tur].ad}</Rozet>, csv: (s) => TUR[s.tur].ad, kirilmaz: true },
    { anahtar: 'ozet', baslik: 'SmartES’ten yazılan', hucre: (s) => <strong>{ozet(s)}</strong>, csv: (s) => ozet(s), kirilmaz: true },
    { anahtar: 'kullanici', baslik: 'SmartES kullanıcısı', hucre: (s) => s.smartesKullanici ?? YOK },
    { anahtar: 'yazildi', baslik: 'Yazıldı', hucre: (s) => zamanMetni(s.kararZamani), kirilmaz: true },
  ];
  const cakisanlar = cakisan.data?.satirlar ?? [];
  const yazilamayanlar = yazilamayan.data?.satirlar ?? [];
  const sonKararlar = kararlar.data?.satirlar ?? [];
  const yazilamayanKarti = (dogrudan || emir !== null || yazilamayanlar.length > 0) && (
    <Kart
      baslik="Yazılamayan sayımlar"
      sag={<Dugme simge="rotate" onClick={() => { yenidenDene.mutate(); }} disabled={!onaylayabilir || yenidenDene.isPending || yazilamayanlar.length === 0}>Yeniden dene</Dugme>}
    >
      <div className="tc-smartes tc-ob">
        <p className="tc-smartes-aciklama">
          CORE’un yazamadığı (adım çalışmıyor, emir kapalı) ya da kişisi eşlenmemiş sayım ve fireler. Her okuma turunda kendiliğinden yeniden denenir; “Yeniden dene” beklemeden dener. Tüm ayarlar’da eşlenmemiş kullanıcı için kişi seçilirse kişisi eşlenmemiş kayıtlar o kişiyle yazılır. Reddedilen kayıt CORE’a işlenmez.
          {!onaylayabilir && ' Yeniden denemek ve reddetmek için “SmartES adetlerini onaylama” yetkisi gerekir.'}
        </p>
        {emir !== null && (
          <p className="tc-ob-eylem">
            <Rozet ton="bilgi">{`Yalnız ${yazilamayanlar[0]?.emirNo ?? 'seçilen emir'}`}</Rozet>
            <Dugme simge="x" onClick={() => { adresYaz((a) => { const y = new URLSearchParams(a); y.delete('emir'); return y; }, { replace: true }); }}>Tümünü göster</Dugme>
          </p>
        )}
        {yazilamayan.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(yazilamayan.error, 'Liste alınamadı')} yenile={() => { void yazilamayan.refetch(); }} />}
        {yazilamayan.data && (
          <Tablo
            etiket="Yazılamayan SmartES sayımları" kip={kip}
            sutunlar={kartta(yazilamayanSutunlar)}
            satirlar={yazilamayanlar}
            satirAnahtari={(s) => s.id}
            bosMesaj={emir === null ? 'Yazılamayan sayım yok.' : 'Bu emirde yazılamayan sayım yok.'}
          />
        )}
      </div>
    </Kart>
  );
  return (
    <>
      {/* Bir emir için gelen kişi aradığı kartı ilk sırada bulur. */}
      {emir !== null && yazilamayanKarti}
      <Kart baslik="Onay bekliyor">
        <div className="tc-smartes tc-ob">
          <p className="tc-smartes-aciklama">
            {liste.data?.sayimIslenisi !== undefined && `${liste.data.sayimIslenisi} `}
            {dogrudan
              ? 'Burada yalnız onaylı kipte gelmiş eski kayıtlar, fire adı eşlenmemiş fireler, sayaç düşüşleri ve tezgâhta terminal işi çalışırken gelen adetler bekler; reddedilen kayıt CORE’a işlenmez, SmartES’te değişmez.'
              : 'Reddedilen kayıt CORE’a işlenmez, SmartES’te değişmez.'}
            {!onaylayabilir && ' Onaylamak için “SmartES adetlerini onaylama” yetkisi gerekir.'}
          </p>
          {liste.isPending && <DurumKutusu durum="yukleniyor" />}
          {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Liste alınamadı')} yenile={() => { void liste.refetch(); }} />}
          {liste.data && (
            <Tablo
              etiket="Onay bekleyen SmartES kayıtları" kip={kip}
              sutunlar={kartta(sutunlar)}
              satirlar={satirlar}
              satirAnahtari={(s) => s.id}
              bosMesaj={suzgec === 'hepsi' ? 'Onay bekleyen kayıt yok.' : 'Bu süzgeçte bekleyen kayıt yok.'}
              arac={{ suzgec: { etiket: 'Tür', secenekler: SUZGEC, secili: suzgec, sec: suzgecYaz } }}
              {...(onaylayabilir ? { toplu: { buyukSecim: true, eylemler: [
                { anahtar: 'onayla', baslik: 'Seçilenleri onayla', simge: 'check' as const, ton: 'birincil' as const, yap: (s: readonly OnaySatiri[]) => { if (s.some((x) => x.tur === 'sayim-duzeltme' || x.bekleme === 'terminal-isi')) topluOnayYaz(s); else onayla.mutate(s); } },
                { anahtar: 'reddet', baslik: 'Seçilenleri reddet', simge: 'x' as const, yap: (s: readonly OnaySatiri[]) => { redYaz(s); } },
              ] } } : {})}
            />
          )}
        </div>
      </Kart>
      {emir === null && yazilamayanKarti}
      {emir === null && <SurenIsler />}
      {(cakisanlar.length > 0 || cakisan.isError) && (
        <Kart baslik="Elle girişle çakışabilecek sayımlar">
          <div className="tc-smartes tc-ob">
            <p className="tc-smartes-aciklama">
              Bu SmartES sayımları beklerken aynı adıma elle ya da terminalden de adet girildi; ikisi de yazıldı. Aynı parçalar iki kez sayıldıysa Üretim emirlerinin Kayıtlar sayfasında elle girişi düzeltin. Son 30 gün gösterilir.
            </p>
            {cakisan.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(cakisan.error, 'Liste alınamadı')} yenile={() => { void cakisan.refetch(); }} />}
            {cakisan.data && (
              <Tablo etiket="Elle girişle çakışabilecek SmartES sayımları" kip={kip} sutunlar={kartta(cakisanSutunlar)} satirlar={cakisanlar} satirAnahtari={(s) => s.id} bosMesaj="Çakışan sayım yok." />
            )}
          </div>
        </Kart>
      )}
      {sonKararlar.length > 0 && (
        <Kart baslik="Son kararlar">
          <ul className="tc-ob-kararlar">
            {sonKararlar.map((k) => (
              <li key={k.id}>
                <Rozet ton={k.durum === 'onaylandi' ? 'tamam' : 'hata'}>{k.durum === 'onaylandi' ? 'Onaylandı' : 'Reddedildi'}</Rozet>
                <span className="tc-sm-kod">{emirMetni(k)}</span>
                <span>{TUR[k.tur].ad}: {ozet(k)}</span>
                <span className="tc-sm-not">{k.kararVeren ?? YOK} · {zamanMetni(k.kararZamani)}{k.redNedeni !== null && ` · ${k.redNedeni}`}</span>
              </li>
            ))}
          </ul>
        </Kart>
      )}
      {topluOnay !== null && (() => {
        const duzeltmeler = topluOnay.filter((x) => x.tur === 'sayim-duzeltme');
        const terminalli = topluOnay.filter((x) => x.bekleme === 'terminal-isi').length;
        const toplam = duzeltmeler.reduce((t, x) => t + x.adet, 0);
        return (
          <OnayPenceresi
            acik baslik={`${topluOnay.length} kayıt onaylansın mı?`} onayMetni="Onayla" yukleniyor={onayla.isPending}
            onayla={() => { onayla.mutate(topluOnay); }} vazgec={() => { topluOnayYaz(null); }}
          >
            {duzeltmeler.length > 0 && <p className="tc-smartes-aciklama">{`${duzeltmeler.length} satır sağlamdan düşer, toplam −${toplam} adet. Sağlam sayım ve stok bu kadar azalır.`}</p>}
            {terminalli > 0 && <p className="tc-smartes-aciklama">{`${terminalli} satırın adedi terminalde de sayılmış olabilir. Onaylarsanız adet SmartES’teki işe yazılır; terminalde de sayıldıysa iki kez sayılmış olur.`}</p>}
          </OnayPenceresi>
        );
      })()}
      <OnayPenceresi
        acik={red !== null} baslik={red !== null && red.length > 1 ? `${red.length} kayıt reddedilsin mi?` : 'Kayıt reddedilsin mi?'}
        onayMetni="Reddet" tehlikeli yukleniyor={reddet.isPending}
        onayla={() => { if (red !== null && neden.trim() !== '') reddet.mutate({ idler: red.map((x) => x.id), neden: neden.trim() }); }}
        vazgec={() => { redYaz(null); nedenYaz(''); }}
      >
        <div className="tc-smartes">
          <p className="tc-smartes-aciklama">Reddedilen kayıt üretim emrine ve stoğa işlenmez. SmartES’teki kayıt değişmez; adet SmartES’te yeniden değişirse farkı onaya gelir.</p>
          {red !== null && red.length === 1 && <p><span className="tc-sm-kod">{emirMetni(red[0]!)}</span> {ozet(red[0]!)}</p>}
          <Girdi etiket="Red nedeni" value={neden} onChange={(o) => { nedenYaz(o.target.value); }} maxLength={500} required />
        </div>
      </OnayPenceresi>
    </>
  );
}
