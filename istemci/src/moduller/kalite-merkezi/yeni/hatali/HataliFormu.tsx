import { AkisSaglayici, useBitisiBildir } from '../is-akisi.tsx';
import { KURULLAR_ANAHTARI, KurulGeriCek, KurulKutusu, KurulPaneli, useHatalininKurullari } from '../kurul/KurulPaneli.tsx';
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { hataliKaydinEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { sayilmayanMetni } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import type { HataliKokNedeni, KmHataliIncelemeCevabi, KmHataliIncelemeGovdesi, KmHataliKararCevabi, KmHataliKararGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import {
  CokSatir, DurumKutusu, Dugme, FormBolumu, FormEylemleri, FormHucre, FormIzgara, GrupluSecim, OnayPenceresi, Rozet, Secim, Simge, useBildirim,
} from '../../../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../../../ortak/rota/ayrilma-uyarisi.tsx';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { TELAFI_YETKISI, telafiAdresi } from '../../../uretim-emirleri/disari.ts';
import { YOK, zamanKisa } from '../bicim.ts';
import { Ekler, belgeleri } from '../Ekler.tsx';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { yeniKimlik } from '../veri.ts';
import { yerCumlesi } from './yer.ts';
import { Bilgi, OlcumTablosu, olcumSonucu, type OlcumSatiri } from '../giris/KontrolBolumleri.tsx';
import { olcumSinirHatasi } from '../giris/ortak.ts';
import { useKararEtiketi } from '../karar-etiketi.tsx';
import { EtiketDugmesi } from './EtiketDugmesi.tsx';
import { BOS_IS, GeriVermeNotu, OnerilenIsAlanlari, OneriEylemleri, onerilenIsMetni } from './ReworkOnerisi.tsx';
import {
  CIDDIYETLER, HATALI_KOKU, KARAR_ADI, KARAR_TONU, KOK_NEDEN_ADI, adsizOlcumVar, eksikBirakir, gecmis, hataliKayitAnahtari, hataliPdfAdresi, imzaBekler, incelemeBos, incelemeGovdesi, kararEtkisi,
  kararIletisi, kararSecenekleri, kararinEtiketleri, kararZamani, kurulAciklamasi, kurulBilgisi, sokmeUyarisi, makineMetni, olcumSatirlari, onerildiMi, sayilmayanNedeni, type Ciddiyet, type HataliKarari,
} from './ortak.ts';

// Sözleşmedeki KM_GKK_OLCUM_SINIRI (istemci paylaşılan sözleşmeyi yalnız tip olarak ithal eder).
const OLCUM_SINIRI = 40;

function Acilir({ no, baslik, aciklama, ilkAcik, children }: { no: number; baslik: string; aciklama: string; ilkAcik: boolean; children: ReactNode }) {
  return (
    <details className="tc-fbolum tc-km-gkk-acilir" open={ilkAcik} aria-label={baslik}>
      <summary className="tc-fbolum-ust">
        <span className="tc-fbolum-ad">
          <span className="tc-fbolum-baslik"><span className="tc-fbolum-no" aria-hidden="true">{no}</span>{baslik}<span className="tc-km-gkk-acilir-ok"><Simge ad="chev-right" boyut="k" /></span></span>
          <span className="tc-fbolum-aciklama">{aciklama}</span>
        </span>
      </summary>
      {children}
    </details>
  );
}

interface Ortak extends Pick<EkranOzellikleri, 'veri' | 'yetki' | 'git'> { sira: { no: number; toplam: number; sonraki: (() => void) | null } | null; kapat: () => void }

// Hatalı parçanın inceleme formu (GKK formunun düzeni): karar verilince aynı form salt okunur açılır. Kaydı sunucudan kendisi okur;
// liste yenilense de yazılan silinmez. Başkası araya kaydettiyse kullanıcı görür ve isterse son hâli yükler.
export function HataliFormu({ id, ...o }: Ortak & { id: number }) {
  const [tur, turYaz] = useState(0);
  const kayit = useQuery({ queryKey: hataliKayitAnahtari(id), queryFn: () => api.get<KmHataliIncelemeCevabi>(`/kalite-merkezi/hatali/${String(id)}`) });
  if (kayit.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (kayit.isError) {
    return (
      <>
        <Dugme tur="ikincil" simge="chev-left" onClick={o.kapat}>Listeye dön</Dugme>
        <DurumKutusu durum="hata" hata={kayit.error} yenile={() => { void kayit.refetch(); }} />
      </>
    );
  }
  return <Form key={`${String(tur)}:${String(kayit.data.kayit.karar)}:${String(onerildiMi(kayit.data.kayit))}`} c={kayit.data} {...o} yenidenYukle={() => { turYaz((x) => x + 1); }} />;
}

function Form({ c, sira, veri, yetki, git, kapat, yenidenYukle }: Ortak & { c: KmHataliIncelemeCevabi; yenidenYukle: () => void }) {
  const { kayit: k } = c;
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const bitisiBildir = useBitisiBildir();
  const gezin = useNavigate();
  const etiket = useKararEtiketi();
  // 4322 a: hurda ve red eksik adet bırakır; emir açabilen kişiye telafi açılışı bildirimde önerilir (pencere emir sayfasınındır).
  const telafiAcar = ((useOturum().data?.islemler ?? []) as readonly string[]).includes(TELAFI_YETKISI);
  // Son kurul kayıtta kalır: geri çekilen ya da reddedilen karardan sonra kayıt yeniden karar bekler.
  const kurullar = useHatalininKurullari(k.id);
  const kurul = kurullar.data?.kurullar.at(-1);
  const [imza, imzaYaz] = useState(false);
  const kurulda = k.karar === null && k.kurul != null;
  const oneri = onerildiMi(k) ? k.oneri! : null;
  const acik = k.karar === null && !kurulda && oneri === null;
  const son = c.incelemeler.at(-1);
  // Formun dayandığı kaydediş: sunucudaki son kaydediş bundan ileriyse başkası yazmıştır.
  const [temel, temelYaz] = useState(son?.sira ?? 0);
  const [olcumler, olcumlerYaz] = useState<OlcumSatiri[]>(() => olcumSatirlari(c.hazirOlculer, son?.olcumler ?? [], acik));
  const [bulgu, bulguYaz] = useState(son?.bulgu ?? '');
  const [kokNeden, kokNedenYaz] = useState<HataliKokNedeni | null>(son?.kokNeden ?? null);
  const govde = incelemeGovdesi({ olcumler, kokNeden, bulgu });
  const [kayitliGovde, kayitliGovdeYaz] = useState(() => JSON.stringify(govde));
  // 2754 a/a: karar ve ciddiyet seçimsiz açılır; ikisi de seçilmeden yazılmaz (yanlış varsayılan dalgınlıkla onaylanmasın).
  const [karar, kararYaz] = useState<HataliKarari | null>(null);
  const [ciddiyet, ciddiyetYaz] = useState<Ciddiyet | ''>('');
  const [gerekce, gerekceYaz] = useState('');
  const [onerilen, onerilenYaz] = useState(BOS_IS);
  const [eksikGoster, eksikGosterYaz] = useState(false);
  const [onay, onayYaz] = useState(false);
  const [cikis, cikisYaz] = useState<(() => void) | null>(null);

  const degisti = acik && JSON.stringify(govde) !== kayitliGovde;
  useAyrilmaUyarisi('Hatalı ürün incelemesi', degisti);
  const baskasiYazdi = acik && (son?.sira ?? 0) > temel;
  const yenile = () => { for (const queryKey of [HATALI_KOKU, KURULLAR_ANAHTARI]) void istemci.invalidateQueries({ queryKey }); };
  const hata = (varsayilan: string) => (h: unknown) => { onayYaz(false); bildir('hata', hataIletisi(h, varsayilan)); yenile(); };
  const gonder = <C, G>(yol: string, g: G) => tekrarKorumaliGonder((d) => api.post<C>(
    `/kalite-merkezi/hatali/${String(k.id)}/${yol}`, g, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
  ));
  const kaydet = useMutation({
    mutationFn: (g: KmHataliIncelemeGovdesi) => gonder<KmHataliIncelemeCevabi, KmHataliIncelemeGovdesi>('inceleme', g),
    onSuccess: (cevap, { beklenenSira: _sira, ...yazilan }) => {
      temelYaz(cevap.incelemeler.at(-1)?.sira ?? 0);
      kayitliGovdeYaz(JSON.stringify(yazilan));
      istemci.setQueryData(hataliKayitAnahtari(k.id), cevap);
      bildir('tamam', `${k.lot?.karantina ?? k.uretimEmri.emirNo}: inceleme kaydedildi, karar bekliyor`);
      yenile();
    },
    onError: hata('İnceleme kaydedilemedi.'),
  });
  const kararVer = useMutation({
    // Karar bir kezdir ve tekrar korumalıdır: cevabı kaybolan gönderim aynı kimlik ve aynı NCR kimliğiyle yinelenir.
    mutationFn: (g: KmHataliKararGovdesi) => gonder<KmHataliKararCevabi, KmHataliKararGovdesi>('karar', g),
    onSuccess: (cevap, g) => {
      onayYaz(false);
      etiket.bildirimle(kararinEtiketleri(k, cevap));
      const bekler = imzaBekler(cevap);
      bildir('tamam', [kararIletisi(g.karar, cevap), bekler ? null : sokmeUyarisi(g.karar), cevap.uyari].filter(Boolean).join('. '),
        eksikBirakir(g.karar) && !bekler && telafiAcar ? { eylem: { etiket: 'Telafi emri aç', yap: () => { void gezin(telafiAdresi(k.uretimEmri.id)); } } } : undefined);
      yenile();
    },
    onError: hata('Karar verilemedi.'),
  });
  const bekliyor = kaydet.isPending || kararVer.isPending;

  const incelemeEngeli = (): string | null => {
    if (adsizOlcumVar(olcumler)) return 'Ölçümlerde karakteristik adı boş satır var.';
    if (olcumler.some((x) => olcumSinirHatasi(x) !== null)) return 'Ölçümlerde sınırı hatalı satır var.';
    return null;
  };
  const incelemeyiKaydet = () => {
    const engel = incelemeEngeli() ?? (temel === 0 && incelemeBos(govde) ? 'Önce kök neden, bulgu ya da ölçüm girin.' : null);
    if (engel !== null) { bildir('hata', engel); return; }
    kaydet.mutate({ ...govde, beklenenSira: temel });
  };
  const kurullu = ciddiyet !== '' && kurulBilgisi(ciddiyet) !== null;
  const kip = karar === null ? null : c.kurulKipleri[karar];
  const sartEksik = karar === 'sartli_kabul' && gerekce.trim() === '';
  const kararaGec = () => {
    if (karar === null || ciddiyet === '' || sartEksik) { eksikGosterYaz(true); return; }
    const engel = incelemeEngeli();
    if (engel !== null) { bildir('hata', engel); return; }
    onayYaz(true);
  };
  const kararYazdir = () => {
    if (karar === null || ciddiyet === '') return;
    kararVer.mutate({
      karar, ciddiyet, not: gerekce.trim() || null, ncrKimlik: yeniKimlik('ncr'), beklenenAdet: k.adet, ...(karar === 'rework' ? { onerilenIs: onerilen } : {}),
      ...(degisti ? { inceleme: { ...govde, beklenenSira: temel } } : {}),
    });
  };
  // Kaydedilmemiş inceleme sessizce kaybolmaz.
  const ayril = (git: () => void) => { if (degisti) cikisYaz(() => git); else git(); };

  const lotNo = k.lot?.karantina ?? null;
  const etiketi = hataliKaydinEtiketi(k);
  const sayilmayan = k.sayilmayan ?? null;
  const disi = olcumler.filter((x) => olcumSonucu(x) === 'uygun_degil').length;
  const olculen = olcumler.filter((x) => x.olculen.trim() !== '').length;
  const kimlik = String(k.id);
  const belgeli = belgeleri(veri, 'hatali', kimlik).length > 0;
  const kez = (b: { kayit: number; adet: number; sonZaman: string | null }) => `${String(b.kayit)} kayıt, ${String(b.adet)} adet${b.sonZaman === null ? '' : `; son ${zamanKisa(b.sonZaman)}`}`;
  const benzer = [
    { ad: `Bu parça, OP ${String(k.isEmri.opNo)}`, b: c.benzer.parcaOperasyon },
    ...(c.benzer.makineNeden === null || k.makine === null ? [] : [{ ad: `${k.makine.kod}, ${k.hurdaNedeni.ad}`, b: c.benzer.makineNeden }]),
  ].filter((x) => x.b.kayit > 0);
  const izler = gecmis(k, c.incelemeler, c.ncrNo, c.oneriler);
  let sayac = 0;
  const no = () => { sayac += 1; return sayac; };

  return (
    <div className="tc-km-gkk-form">
      <div className="tc-km-gkk-form-ust">
        <Dugme tur="ikincil" simge="chev-left" onClick={() => { ayril(kapat); }}>Listeye dön</Dugme>
        <div className="tc-km-gkk-no" aria-label="Hatalı lot">
          <small>Hatalı lot</small>
          <b className={lotNo === null ? undefined : 'tc-km-gkk-mono'}>{lotNo ?? 'Lot numarası yok'}</b>
        </div>
        <div className="tc-km-gkk-kimlik">
          <a
            className="tc-dugme tc-dugme-ikincil tc-dugme-normal tc-km-gkk-etiket-dugme" href={hataliPdfAdresi(k.id)} target="_blank" rel="noopener"
            title={acik ? 'Kaydedilmiş inceleme basılır; karar kutusu elle doldurulur' : undefined}
          >
            <Simge ad="file" />{acik ? 'Formu yazdır' : 'İnceleme formu (PDF)'}
          </a>
          {etiketi !== null && <EtiketDugmesi etiket={etiketi} />}
          {sira !== null && sira.toplam > 1 && (
            <Dugme tur="ikincil" simge="chev-right" disabled={sira.sonraki === null} onClick={() => { if (sira.sonraki) ayril(sira.sonraki); }}>Sıradaki ({sira.no}/{sira.toplam})</Dugme>
          )}
          {kurulda ? <Rozet ton="bilgi">Kurul imzasında</Rozet> : oneri !== null ? <Rozet ton="bilgi">Planlama onayında</Rozet> : k.karar === null ? <Rozet ton="uyari">Karar bekliyor</Rozet> : <Rozet ton={KARAR_TONU[k.karar]}>{KARAR_ADI[k.karar]}</Rozet>}
        </div>
      </div>
      <div className="tc-km-gkk-kagit">
        <header className="tc-km-gkk-kagit-ust">
          <h2 className="tc-km-gkk-kagit-baslik">Hatalı Parça İnceleme Formu</h2>
          <p className="tc-km-gkk-soluk">{k.uretimEmri.emirNo} · OP {k.isEmri.opNo} {k.isEmri.ad} · {zamanKisa(k.zaman)}</p>
        </header>
        {baskasiYazdi && (
          <div className="tc-km-gkk-satir" role="alert">
            <Rozet ton="uyari">Form eskidi</Rozet> {son?.kisiAd ?? 'Başka biri'} bu incelemeyi {zamanKisa(son?.zaman)} kaydetti. Yüklerseniz kaydetmediğiniz girişleriniz silinir.
            <Dugme tur="ikincil" onClick={yenidenYukle}>Son hâlini yükle</Dugme>
          </div>
        )}

        <FormBolumu no={no()} baslik="Parça ve hata">
          <dl className="tc-km-gkk-bilgi">
            <div className="tc-km-gkk-bilgi-genis"><dt>Parça</dt><dd><b className="tc-km-gkk-mono tc-km-gkk-kod">{k.uretimEmri.parcaNo}</b> {k.uretimEmri.parcaAd}</dd></div>
            <div><dt>Hatalı</dt><dd><b>{k.adet} adet</b></dd></div>
            <div><dt>Neden</dt><dd>{k.hurdaNedeni.ad}</dd></div>
            <div><dt>Operasyon</dt><dd>OP {k.isEmri.opNo} {k.isEmri.ad}</dd></div>
            <div><dt>Çıktığı makine</dt><dd>{k.makine ? makineMetni(k) : 'Bilinmiyor'}</dd></div>
            <div><dt>Operatör</dt><dd>{k.kisi.ad ?? YOK}</dd></div>
            <Bilgi ad="Geldiği lot" deger={k.lot?.kaynak ?? null} mono />
            <Bilgi ad="Kontrol lotu" deger={k.kontrolLotu ? `${String(k.kontrolLotu.sira)} / ${String(k.kontrolLotu.toplam)}` : null} />
            <Bilgi ad="Parçanın yeri" deger={yerCumlesi(k)} />
            <Bilgi ad="Hatalının lotu" deger={lotNo} mono />
            <Bilgi ad="Sağlamların lotu" deger={c.saglam?.lotNo ?? null} mono />
            <Bilgi ad="Lottaki sağlam" deger={c.saglam?.adet == null ? null : `${String(c.saglam.adet)} adet`} />
            <Bilgi ad="Reworkün lotu" deger={k.lot?.dogan ?? null} mono />
            {sayilmayan !== null && (
              <div className="tc-km-gkk-bilgi-genis"><dt>Önceki operasyon</dt><dd><b className="tc-km-gkk-uyari">{sayilmayanMetni(sayilmayan)}.</b> {sayilmayanNedeni(sayilmayan)}</dd></div>
            )}
            {k.aciklama && <div className="tc-km-gkk-bilgi-genis"><dt>Operatörün notu</dt><dd>{k.aciklama}</dd></div>}
          </dl>
        </FormBolumu>

        {benzer.length > 0 && (
          <FormBolumu no={no()} baslik="Aynı hata daha önce" aciklama="Bu kayıttan önceki 90 gün.">
            <dl className="tc-km-gkk-bilgi">{benzer.map((x) => <div key={x.ad} className="tc-km-gkk-bilgi-genis"><dt>{x.ad}</dt><dd>{kez(x.b)}</dd></div>)}</dl>
          </FormBolumu>
        )}

        <Acilir
          no={no()} baslik="Ölçümler" ilkAcik={acik || olcumler.length > 0}
          aciklama={!acik && olcumler.length === 0 ? 'Ölçüm girilmedi.' : `${String(olculen)} / ${String(olcumler.length)} ölçüldü${disi > 0 ? `, ${String(disi)} uygun değil` : ''}.${acik ? ' Teknik resmin ölçüleri ve eklenen karakteristikler; isteğe bağlı.' : ''}`}
        >
          <OlcumTablosu
            satirlar={olcumler} yaz={olcumlerYaz} kilitli={!acik} sinir={OLCUM_SINIRI} yazi={{ hazir: 'Teknik resim ölçüsü', bos: 'Teknik resimde ölçü girilmemiş.' }}
            ekle={() => { olcumlerYaz((l) => [...l, { anahtar: `e:${String(Date.now())}:${String(l.length)}`, ad: '', istenen: '', alt: '', ust: '', olculen: '', sonuc: 'bakilmadi', kart: false }]); }}
          />
        </Acilir>

        <FormBolumu no={no()} baslik="Kanıt" aciklama={acik ? 'Eklenen fotoğraf ve belge hemen kaydedilir; isteğe bağlı.' : undefined}>
          {!acik && !belgeli
            ? <p className="tc-km-gkk-soluk">Eklenmedi.</p>
            : <Ekler veri={veri} yetki={{ ...yetki, yaz: yetki.yaz && acik }} kol="hatali" kimlik={kimlik} no={lotNo ?? k.uretimEmri.emirNo} parcaNo={k.uretimEmri.parcaNo} />}
        </FormBolumu>

        <FormBolumu no={no()} baslik="Kök neden ve bulgu">
          {acik
            ? (
              <FormIzgara>
                <FormHucre genislik="orta">
                  <Secim
                    etiket="Kök neden" value={kokNeden ?? ''} bosSecenek="Seçiniz" onChange={(e) => { kokNedenYaz((e.target.value || null) as HataliKokNedeni | null); }}
                    secenekler={(Object.keys(KOK_NEDEN_ADI) as HataliKokNedeni[]).map((x) => ({ deger: x, baslik: KOK_NEDEN_ADI[x] }))}
                  />
                </FormHucre>
                <FormHucre genislik="tam"><CokSatir etiket="Bulgu" value={bulgu} maxLength={2000} onChange={(e) => { bulguYaz(e.target.value); }} /></FormHucre>
              </FormIzgara>
            )
            : (
              <dl className="tc-km-gkk-bilgi">
                <div><dt>Kök neden</dt><dd>{kokNeden === null ? YOK : KOK_NEDEN_ADI[kokNeden]}</dd></div>
                <div className="tc-km-gkk-bilgi-genis"><dt>Bulgu</dt><dd>{bulgu || YOK}</dd></div>
              </dl>
            )}
        </FormBolumu>

        <FormBolumu no={no()} baslik="Kalite kararı" aciklama={acik ? 'Majör ve kritikte kurul imzası toplanır; minörde karar hemen uygulanır. Rework planlamaya önerilir.' : undefined}>
          {acik
            ? (
              <div className="tc-km-gkk-alanlar">
                <GeriVermeNotu oneri={k.oneri} />
                {k.arsivde && <p className="tc-km-gkk-soluk">Emir arşivde; rework verilemez, hurda, red ya da kabul verin.</p>}
                <GrupluSecim
                  etiket="Karar" secili={karar} sec={(d) => { kararYaz(d); eksikGosterYaz(false); }} gruplar={[{ anahtar: 'karar', baslik: 'Karar', secenekler: kararSecenekleri(k.arsivde) }]}
                />
                {eksikGoster && karar === null && <p className="tc-km-gkk-hata" role="alert">Karar seçin.</p>}
                {karar !== null && <p className="tc-km-gkk-satir"><Rozet ton={KARAR_TONU[karar]}>{KARAR_ADI[karar]}</Rozet> {kararEtkisi(karar, k.adet)}</p>}
                <FormIzgara>
                  <FormHucre genislik="orta">
                    <Secim
                      etiket="Ciddiyet" value={ciddiyet} required bosSecenek="Seçiniz" hata={eksikGoster && ciddiyet === '' ? 'Ciddiyet seçin.' : undefined}
                      onChange={(e) => { ciddiyetYaz(e.target.value as Ciddiyet | ''); }} secenekler={CIDDIYETLER.map((x) => ({ deger: x, baslik: x }))}
                    />
                  </FormHucre>
                  {ciddiyet !== '' && <FormHucre genislik="tam"><p className="tc-km-gkk-soluk">{kurulAciklamasi(ciddiyet, kip, karar)}</p></FormHucre>}
                  {karar === 'rework' && <FormHucre genislik="orta"><OnerilenIsAlanlari secenekler={c.reworkSecenekleri} deger={onerilen} yaz={onerilenYaz} /></FormHucre>}
                  <FormHucre genislik="tam">
                    <CokSatir
                      etiket={karar === 'sartli_kabul' ? 'Şart' : karar === 'rework' ? 'Planlamaya not' : 'Gerekçe'} value={gerekce} maxLength={500} required={karar === 'sartli_kabul'}
                      hata={eksikGoster && sartEksik ? 'Şartlı kabulde şart yazılır.' : undefined} onChange={(e) => { gerekceYaz(e.target.value); }}
                    />
                  </FormHucre>
                </FormIzgara>
              </div>
            )
            : oneri !== null ? (
              <dl className="tc-km-gkk-bilgi">
                <div><dt>Karar</dt><dd>Rework önerisi: {k.adet} adet, {oneri.ciddiyet}</dd></div>
                <div><dt>Öneren</dt><dd>{oneri.oneren.ad ?? YOK}, {zamanKisa(oneri.onerildi)}</dd></div>
                <div className="tc-km-gkk-bilgi-genis"><dt>Önerilen iş</dt><dd>{onerilenIsMetni(oneri, c.reworkSecenekleri)}</dd></div>
                {(oneri.aciklama ?? oneri.not) !== null && <div className="tc-km-gkk-bilgi-genis"><dt>Planlamaya not</dt><dd>{oneri.aciklama ?? oneri.not}</dd></div>}
                <div className="tc-km-gkk-bilgi-genis"><dd>Planlama onaylayınca rework açılır; o zamana dek parçalar hatalı kalır.</dd></div>
              </dl>
            ) : (
              <dl className="tc-km-gkk-bilgi">
                <div><dt>Karar</dt><dd>{k.karar !== null ? KARAR_ADI[k.karar] : k.kurul ? `${KARAR_ADI[k.kurul.karar]}: ${String(k.adet)} adet, ${k.kurul.ciddiyet}` : YOK}</dd></div>
                <div><dt>{kurulda ? 'Yazan' : 'Veren'}</dt><dd>{(kurulda ? kurul?.yazan : k.kararKisi?.ad) ?? YOK}, {zamanKisa(kurulda ? kurul?.zaman : k.kararZamani)}</dd></div>
                {kurulda && <div className="tc-km-gkk-bilgi-genis"><dd>Karar, imzalar tamamlanınca uygulanır; o zamana dek parçalar ayrılmış kalır.</dd></div>}
                {k.kararNotu && <div className="tc-km-gkk-bilgi-genis"><dt>Gerekçe</dt><dd>{k.kararNotu}</dd></div>}
                {k.ncrKimlik !== null && (
                  <div className="tc-km-gkk-bilgi-genis"><dt>NCR</dt><dd><Dugme tur="ikincil" simge="alert" onClick={() => { git('uygunsuzluklar', { ac: k.ncrKimlik ?? '' }); }}>{c.ncrNo ?? 'NCR kaydını aç'}</Dugme></dd></div>
                )}
              </dl>
            )}
          {oneri !== null && yetki.onayla && <p className="tc-km-kurul-karar"><OneriEylemleri oneri={oneri} adet={k.adet} secenekler={c.reworkSecenekleri} /></p>}
          {kurullar.isError && kurul === undefined && <DurumKutusu durum="hata" mesaj="Kurul bilgisi alınamadı." yenile={() => { void kurullar.refetch(); }} />}
          {kurul && <KurulKutusu kurul={kurul} />}
          {/* Kararı son imza uyguladı: telafi önerisi karar anında değil, bildirimden açılan bu kayıtta durur. */}
          {kurul?.hal === 'onaylandi' && kurul.kip !== 'gec' && eksikBirakir(kurul.karar) && telafiAcar && (
            <p className="tc-km-kurul-karar"><Dugme simge="plus" onClick={() => { void gezin(telafiAdresi(k.uretimEmri.id)); }}>Telafi emri aç</Dugme></p>
          )}
          {kurul && (kurul.hal === 'bekliyor' || kurul.redKabulEdebilir) && (
            <p className="tc-km-kurul-karar">
              {kurul.hakkim !== null && <Dugme tur="birincil" simge="check" onClick={() => { imzaYaz(true); }}>İmzala</Dugme>}
              {kurul.redKabulEdebilir && <Dugme tur="birincil" onClick={() => { imzaYaz(true); }}>Değerlendir</Dugme>}
              {kurul.geriCekebilir && <KurulGeriCek kurul={kurul} />}
              {kurul.hakkim === null && !kurul.geriCekebilir && !kurul.redKabulEdebilir && 'Bu kurulda sizden imza beklenmiyor.'}
            </p>
          )}
          {kurul && imza && (
            <AkisSaglayici son={null}>
              <KurulPaneli kurul={kurul} kapat={() => { imzaYaz(false); }} bitti={(b) => { imzaYaz(false); bitisiBildir(b); return Promise.resolve(); }} />
            </AkisSaglayici>
          )}
        </FormBolumu>

        <Acilir no={no()} baslik="Geçmiş" aciklama={`${String(izler.length)} kayıt`} ilkAcik={!acik}>
          <dl className="tc-km-gkk-bilgi">
            {izler.map((g, i) => <div key={`${g.zaman}:${String(i)}`} className="tc-km-gkk-bilgi-genis"><dt>{zamanKisa(g.zaman)}</dt><dd>{g.kisi ?? YOK}: {g.ne}</dd></div>)}
          </dl>
        </Acilir>

        {acik && (
          <FormEylemleri>
            <Dugme tur="ikincil" disabled={bekliyor || baskasiYazdi || !degisti} yukleniyor={kaydet.isPending} onClick={incelemeyiKaydet}>İncelemeyi kaydet</Dugme>
            <Dugme tur={karar !== null && eksikBirakir(karar) ? 'tehlike' : 'birincil'} simge="check" disabled={bekliyor || baskasiYazdi} onClick={kararaGec}>{karar === 'rework' ? 'Planlamaya öner' : 'Kararı yaz'}</Dugme>
          </FormEylemleri>
        )}
      </div>
      <OnayPenceresi
        acik={onay} baslik={karar === 'rework' ? 'Planlamaya öner' : 'Kararı yaz'} onayMetni={karar === 'rework' ? 'Öner' : 'Kararı yaz'} tehlikeli={karar !== null && eksikBirakir(karar)} yukleniyor={kararVer.isPending}
        onayla={kararYazdir} vazgec={() => { onayYaz(false); }}
      >
        {karar !== null && <p><b>{KARAR_ADI[karar]}</b>: {kararEtkisi(karar, k.adet)} {kararZamani(kurullu, kip, karar)}{degisti ? ' İnceleme de kaydedilir.' : ''}</p>}
        {ciddiyet !== '' && kurullu && <p>{kurulAciklamasi(ciddiyet, kip, karar)}</p>}
        {sayilmayan !== null && <p>{sayilmayanMetni(sayilmayan)}. {sayilmayanNedeni(sayilmayan)}.</p>}
      </OnayPenceresi>
      <OnayPenceresi
        acik={cikis !== null} baslik="Kaydedilmemiş inceleme" onayMetni="Kaydetmeden çık" tehlikeli
        onayla={() => { const f = cikis; cikisYaz(null); f?.(); }} vazgec={() => { cikisYaz(null); }}
      >
        <p>Girdiğiniz ölçüm, kök neden ya da bulgu kaydedilmedi; çıkarsanız silinir.</p>
      </OnayPenceresi>
    </div>
  );
}
