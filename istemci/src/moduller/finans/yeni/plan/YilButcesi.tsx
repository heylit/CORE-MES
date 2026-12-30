import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { YilButcesi as Butce, YilButcesiCevabi, YilButcesiDurumu, YilButcesiKalemi, YilButcesiOlayi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Bant, CokSatir, Dugme, DurumKutusu, Girdi, Kart, OnayPenceresi, Pencere, Rozet, Secim, useBildirim, type RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { useTelefon } from '../../../../ortak/arayuz/telefon.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { yolKur } from '../../../../ortak/veri/uc-cagrisi.ts';
import { tarih, varsaTl } from '../bicim.ts';
import type { FinansYetkisi } from '../veri.ts';
import { OzetSeridi, SecimSeridi } from './parcalar.tsx';
import { AktarPenceresi } from './AktarPenceresi.tsx';
import { DegisiklikPenceresi, degisiklikKapsami, NeDegisiyor, TUR } from './ButceDegisikligi.tsx';
import {
  AY_ADLARI, AYLAR, aylaraBol, birimNosu, bitmisAyDegisir, birimTutarlari, butceFarklari, GENEL, hucreAnahtari, kalemAdi, KALEMLER, kalemToplami, okunmayanlar, ozetToplamlari, TOPLAM, tutarMetni, tutarOku, uzunAy, yilSecenekleri,
} from './yil-butcesi.ts';

export const yilButcesiAnahtari = (yil: number) => ['finans', 'yil-butcesi', yil] as const;
const OLAY_ADI: Record<YilButcesiOlayi, string> = { gonder: 'onaya gönderdi', geri_cek: 'geri çekti', geri_gonder: 'geri gönderdi', onayla: 'onayladı', onay_geri_al: 'onayı geri aldı', vazgec: 'değişiklikten vazgeçti' };
const DURUM: Record<YilButcesiDurumu, { ad: string; ton: RozetTonu }> = {
  taslak: { ad: 'Taslak', ton: 'pasif' }, onayda: { ad: 'Onayda', ton: 'bilgi' }, onayli: { ad: 'Onaylı', ton: 'tamam' }, geri_alindi: { ad: 'Onayı geri alındı', ton: 'uyari' }, vazgecildi: { ad: 'Vazgeçildi', ton: 'pasif' },
};
// Gece yarısından sonraki işlem UTC'de bir önceki gündür; gün tesis saatinden okunur.
const olayGunu = (zaman: string): string => tarih(tesisGunu(Date.parse(zaman)));
// `formda`: hatayı isteği gönderen form gösterir.
type Yazma = { yol: string; govde: object; basari: string; gecerliDegisir?: boolean; formda?: { istekKimligi: string } };
// Kaydedilmemiş hücre: yazılan metin ve yazmaya başlarken ekranda duran tutar.
interface Taslak { metin: string; onceki: number | null }

// 4947 madde 22: yıllık bütçe birim, kalem ve ay başına girilir, onaya gönderilir ve onaylanır. Hesaplar yalnız onaylı bütçeyi okur.
export function YilButcesi({ yetki, bugun, gorunumSeridi }: { yetki: FinansYetkisi; bugun: string; gorunumSeridi: (pasif: boolean) => ReactNode }) {
  const { yillar, ilk } = yilSecenekleri(bugun);
  const [yil, yilYaz] = useState(ilk);
  // Seçilmemişse sunucu açık sürümü, yoksa geçerli olanı verir.
  const [surumNo, surumNoYaz] = useState<number | null>(null);
  const [birim, birimYaz] = useState(yetki.butceYaz ? GENEL : TOPLAM);
  const [taslak, taslakYaz] = useState<ReadonlyMap<string, Taslak>>(new Map());
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const sorgu = useQuery({ queryKey: [...yilButcesiAnahtari(yil), surumNo], queryFn: () => api.get<YilButcesiCevabi>(yolKur('/finans/yil-butcesi', {}, { yil, ...(surumNo === null ? {} : { surumNo }) })) });
  const yazma = useMutation({
    mutationFn: (y: Yazma) => tekrarKorumaliGonder((deneme) => api.post(`/finans/yil-butcesi${y.yol}`, y.govde, deneme), y.formda),
    onSuccess: (_, y) => bildir('tamam', y.basari),
    onError: (h, y) => { if (y.formda === undefined) bildir('hata', hataIletisi(h, 'Bütçe kaydedilemedi.')); },
    // Onay ve geri alma bütün finans ekranlarının okuduğu bütçeyi değiştirir.
    onSettled: (_, __, y) => istemci.invalidateQueries({ queryKey: y.gecerliDegisir ? ['finans'] : yilButcesiAnahtari(yil) }),
  });
  const kirli = taslak.size > 0;
  useEffect(() => {
    if (!kirli) return;
    const sor = (olay: BeforeUnloadEvent) => { olay.preventDefault(); };
    window.addEventListener('beforeunload', sor);
    return () => { window.removeEventListener('beforeunload', sor); };
  }, [kirli]);

  return (
    <>
      <div className="tc-fc-arac">
        {gorunumSeridi(kirli)}
        {yillar.length > 1 && <SecimSeridi etiket="Bütçe yılı" secenekler={yillar.map((y) => [String(y), String(y)] as const)} secili={String(yil)} sec={(y) => { if (!kirli) { yilYaz(Number(y)); surumNoYaz(null); } }} pasif={kirli} />}
      </div>
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && <DurumKutusu durum="hata" mesaj="Bütçe alınamadı" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />}
      {sorgu.data && sorgu.data.butce === null && (
        <DurumKutusu durum="bos" mesaj={`${yil} bütçesi henüz açılmadı.`}>
          {yetki.butceYaz && <Dugme tur="birincil" simge="plus" yukleniyor={yazma.isPending} onClick={() => yazma.mutate({ yol: '/ac', govde: { yil }, basari: `${yil} bütçesi açıldı.` })}>{yil} bütçesini aç</Dugme>}
        </DurumKutusu>
      )}
      {sorgu.data?.butce && (
        <ButceIci
          key={sorgu.data.butce.id} veri={sorgu.data} b={sorgu.data.butce} yetki={yetki} surumSec={surumNoYaz} birim={birim} birimYaz={birimYaz} taslak={taslak} taslakYaz={taslakYaz} bekliyor={yazma.isPending}
          gonder={(y, bitince) => yazma.mutate(y, { onSuccess: () => { taslakYaz(new Map()); surumNoYaz(null); bitince?.(); } })}
          formdanGonder={async (y) => { await yazma.mutateAsync(y); surumNoYaz(null); }}
        />
      )}
    </>
  );
}

function ButceIci({ veri, b, yetki, surumSec, birim, birimYaz, taslak, taslakYaz, bekliyor, gonder, formdanGonder }: {
  veri: YilButcesiCevabi; b: Butce; yetki: FinansYetkisi; surumSec: (no: number) => void; birim: string; birimYaz: (b: string) => void;
  taslak: ReadonlyMap<string, Taslak>; taslakYaz: (t: ReadonlyMap<string, Taslak>) => void; bekliyor: boolean; gonder: (y: Yazma, bitince?: () => void) => void;
  formdanGonder: (y: Yazma) => Promise<void>;
}) {
  const [soru, soruYaz] = useState<'gonder' | 'geri-cek' | 'geri-gonder' | 'onayla' | 'onay-geri-al' | 'eski' | 'degistir' | 'vazgec' | 'aktar' | null>(null);
  const [bol, bolYaz] = useState<YilButcesiKalemi | null>(null);
  const telefon = useTelefon();
  const toplam = useMemo(() => birimTutarlari(b.hucreler, TOPLAM), [b]);
  const secili = veri.birimler.some((x) => String(x.no) === birim) || birim === TOPLAM ? birim : GENEL;
  const kayitli = useMemo(() => birimTutarlari(b.hucreler, secili), [b, secili]);
  const kapali = veri.birimler.find((x) => String(x.no) === secili)?.kapali ?? false;
  // Aktarımda tutar elle yazılmaz: iki taraf birlikte değişir, ayın toplamı bozulmaz.
  const yazilir = yetki.butceYaz && b.durum === 'taslak' && secili !== TOPLAM && b.tur !== 'aktarim';
  const aktarilir = yetki.butceYaz && b.durum === 'taslak' && (b.tur === 'aktarim' || b.tur === 'revizyon');
  const kapsam = b.tur === 'ilk' ? null : degisiklikKapsami(b.tur, b.baslangicAyi!);
  // Ek ödenek gelir hedefini değiştirmez.
  const ekOdenek = b.tur === 'ek_odenek';
  const degisiklik = b.tur !== 'ilk', gecerliMi = veri.gecerliSurumNo === b.surumNo;
  const acik = veri.surumler.find((s) => s.durum === 'taslak' || s.durum === 'onayda');
  // Bütçesi bir kez onaylanmış yılda başlangıçtan önceki aylar yazılmaz.
  const ilkAy = b.baslangicAyi ?? 1, enErken = veri.degisebilenIlkAy;
  const baslangicGecti = b.baslangicAyi !== null && (b.durum === 'taslak' || b.durum === 'onayda') && (enErken === null || enErken > ilkAy);
  const donulecek = veri.surumler.find((s) => s.durum === 'onayli' && s.surumNo < b.surumNo);
  // Bitmiş ayı değiştirecek sürüm onaylanmaz; geri alınınca bitmiş ayın bütçesi değişecekse onay da geri alınmaz.
  const bitmisDegisir = useMemo(() => bitmisAyDegisir(b, enErken), [b, enErken]), onayDurur = baslangicGecti && bitmisDegisir, geriAlinmaz = gecerliMi && (donulecek ? bitmisDegisir : enErken !== 1);
  const onceki = useMemo(() => birimTutarlari(b.onceki?.hucreler ?? [], secili), [b, secili]);
  const farklar = useMemo(() => butceFarklari(b, veri.kullanilan), [b, veri]);
  const birimAdi = (no: number | null) => (no === null ? 'Şirket geneli' : veri.birimler.find((x) => x.no === no)?.ad ?? `Departman ${no}`);
  const yeniAcilir = yetki.butceYaz && b.durum === 'geri_alindi' && veri.gecerliSurumNo === null && !acik && enErken !== null;
  const kirli = taslak.size > 0;
  const okunmayan = okunmayanlar(taslak);

  // Ekrandaki tutar: kaydedilmemiş yazı varsa o, yoksa kayıtlı.
  const gorunen = new Map(kayitli);
  for (const [a, t] of taslak) {
    const v = tutarOku(t.metin);
    if (typeof v === 'number') gorunen.set(a, v); else gorunen.delete(a);
  }
  const yaz = (yeni: readonly (readonly [string, string])[]) => {
    const t = new Map(taslak);
    for (const [a, metin] of yeni) {
      const onceki = t.get(a)?.onceki ?? kayitli.get(a) ?? null;
      if (tutarOku(metin) === (kayitli.get(a) ?? null)) t.delete(a); else t.set(a, { metin, onceki });
    }
    taslakYaz(t);
  };
  const kaydet = () => gonder({
    yol: `/${b.id}/tutarlar`, basari: 'Bütçe tutarları kaydedildi.',
    govde: { surum: b.surum, birimNo: birimNosu(secili), hucreler: [...taslak].map(([a, t]) => { const [kalem, ay] = a.split(':'); return { kalem, ay: Number(ay), tutar: tutarOku(t.metin) }; }) },
  });
  const durumIste = (yol: string, basari: string, ek: object = {}) => gonder({ yol: `/${b.id}/${yol}`, govde: { surum: b.surum, ...ek }, basari, gecerliDegisir: yol === 'onayla' || yol === 'onay-geri-al' }, () => soruYaz(null));

  const ozet = ozetToplamlari(toplam);
  const birimToplami = (x: string) => ozetToplamlari(birimTutarlari(b.hucreler, x));
  const birimEtiketi = (deger: string, ad: string) => { const t = birimToplami(deger); return { deger, baslik: t.gider === null && t.yatirim === null && t.gelir === null ? `${ad} (boş)` : ad }; };
  const son = b.olaylar[0];

  return (
    <>
      <OzetSeridi etiket={`${b.yil} bütçesi özeti`} hucreler={[
        { etiket: 'Durum', deger: DURUM[b.durum].ad, alt: son ? `${son.kisi.ad ?? 'Bilinmeyen kişi'} ${OLAY_ADI[son.islem]}, ${olayGunu(son.zaman)}` : 'Henüz gönderilmedi' },
        { etiket: 'Yıllık gelir', deger: varsaTl(ozet.gelir), alt: 'Bütün birimler' },
        { etiket: 'Yıllık gider', deger: varsaTl(ozet.gider), alt: 'Yatırım hariç' },
        { etiket: 'Yıllık yatırım', deger: varsaTl(ozet.yatirim) },
      ]} />
      {son?.islem === 'geri_gonder' && <Bant ton="uyari" baslik="Bütçe geri gönderildi" rol="note">{son.kisi.ad ?? 'Bilinmeyen kişi'}: {son.neden}</Bant>}
      {b.durum === 'onayda' && <Bant rol="note" baslik="Onay bekliyor">{kapsam !== null && <div><b>{kapsam}</b></div>}{degisiklik ? `Onaylanana kadar sürüm ${b.onceki!.surumNo} geçerlidir.` : 'Onaylanana kadar bugünkü bütçe tutarları geçerlidir.'} Bütçeyi açan, tutarını giren ya da gönderen kişi onaylayamaz.</Bant>}
      {b.durum === 'geri_alindi' && (
        <Bant ton="uyari" rol="note" baslik="Bütçenin onayı geri alındı">
          <div>{son?.kisi.ad ?? 'Bilinmeyen kişi'}: {son?.neden}</div>
          <div>{veri.gecerliSurumNo === null ? 'Şimdi eski bütçe tutarları geçerli.' : `Şimdi sürüm ${veri.gecerliSurumNo} geçerli.`}{yeniAcilir ? ` Düzeltmek için yeni sürüm açın; tutarlar yeni sürüme taşınır.${enErken! > 1 ? ' Bitmiş ayların tutarı değişmez.' : ''}` : enErken === null ? ' Bitmiş yıla yeni sürüm açılmaz.' : ''}</div>
        </Bant>
      )}
      {b.tur !== 'ilk' && b.durum === 'taslak' && !baslangicGecti && <Bant rol="note" baslik={kapsam!}>Onaylanana kadar sürüm {b.onceki?.surumNo} geçerlidir. Önceki ayların tutarı değişmez. {TUR[b.tur].ipucu}</Bant>}
      {!degisiklik && ilkAy > 1 && b.durum === 'taslak' && !baslangicGecti && <Bant rol="note" baslik={`${uzunAy(ilkAy)} ayından itibaren değişir`}>Onaylanmış bitmiş ayların tutarı değişmez.</Bant>}
      {baslangicGecti && (
        <Bant
          ton="uyari" rol="note" baslik={enErken === null ? `${b.yil} bitti` : 'Başlangıç ayı geçti'}
          {...(enErken !== null && b.durum === 'taslak' && yetki.butceYaz ? { eylem: <Dugme disabled={kirli} yukleniyor={bekliyor} onClick={() => gonder({ yol: `/${b.id}/baslangic`, govde: { surum: b.surum }, basari: `Başlangıç ayı ${uzunAy(enErken)} oldu.` })}>Başlangıcı {uzunAy(enErken)} ayına al</Dugme> } : {})}
        >
          {enErken === null ? degisiklik ? 'Bitmiş yılın bütçesi değişmez; bu değişiklikten vazgeçin.' : 'Bitmiş yılın bütçesi değişmez ve onaylanmaz.'
            : b.durum === 'onayda' ? (onayDurur ? 'Onay beklerken ay bitti ve bu bütçe o ayın tutarını değiştiriyor; onaylanmaz. Geri çekin ya da geri gönderin; başlangıç ayı ilerletilip yeniden gönderilir.' : 'Bitmiş ayların tutarı aynı olduğu için onaylanabilir.')
              : `Bitmiş ayların tutarı sürüm ${b.onceki?.surumNo} ile aynı olur, sonraki aylar korunur. Göndermek için başlangıç ayını ilerletin.`}
        </Bant>
      )}
      {gecerliMi && acik && <Bant rol="note" baslik={`Sürüm ${acik.surumNo}, ${DURUM[acik.durum].ad.toLocaleLowerCase('tr-TR')}`}>Onaylanana kadar bu sürüm geçerlidir. Bu sürümün onayı, sürüm {acik.surumNo} kapanınca geri alınabilir.</Bant>}
      <Kart
        baslik={veri.surumler.length > 1 ? `${b.yil} bütçesi, sürüm ${b.surumNo}` : `${b.yil} bütçesi`}
        baslikEki={<><Rozet ton={DURUM[b.durum].ton}>{DURUM[b.durum].ad}</Rozet>{gecerliMi && veri.surumler.length > 1 && <Rozet ton="tamam">Geçerli</Rozet>}</>}
        sag={(
          <>
            {yetki.butceYaz && b.durum === 'taslak' && <Dugme tur="birincil" simge="check" disabled={kirli || b.hucreler.length === 0 || (degisiklik && farklar.length === 0) || baslangicGecti} onClick={() => soruYaz('gonder')}>Onaya gönder</Dugme>}
            {yetki.butceYaz && b.durum === 'taslak' && degisiklik && <Dugme disabled={kirli} onClick={() => soruYaz('vazgec')}>Değişiklikten vazgeç</Dugme>}
            {yetki.butceYaz && gecerliMi && !acik && enErken !== null && <Dugme simge="edit" onClick={() => soruYaz('degistir')}>Bütçeyi değiştir</Dugme>}
            {yetki.butceYaz && b.durum === 'onayda' && <Dugme simge="rotate" onClick={() => soruYaz('geri-cek')}>Geri çek</Dugme>}
            {yetki.butceOnayla && b.durum === 'onayda' && <Dugme simge="rotate" onClick={() => soruYaz('geri-gonder')}>Geri gönder</Dugme>}
            {yetki.butceOnayla && b.durum === 'onayda' && <Dugme tur="birincil" simge="check" disabled={onayDurur || enErken === null} onClick={() => soruYaz('onayla')}>Onayla</Dugme>}
            {yetki.butceOnayla && gecerliMi && !acik && !geriAlinmaz && <Dugme simge="rotate" onClick={() => soruYaz('onay-geri-al')}>Onayı geri al</Dugme>}
            {yeniAcilir && <Dugme tur="birincil" simge="plus" yukleniyor={bekliyor} onClick={() => gonder({ yol: '/ac', govde: { yil: b.yil }, basari: `${b.yil} bütçesinin yeni sürümü açıldı.` })}>Yeni sürüm aç</Dugme>}
          </>
        )}
      >
        <div className="tc-fc-yb-ust">
          <Secim
            etiket="Birim" value={secili} disabled={kirli} {...(kirli ? { ipucu: 'Birim, yıl ve görünüm, tutarlar kaydedilince değişir.' } : {})} onChange={(e) => birimYaz(e.target.value)}
            secenekler={[{ deger: TOPLAM, baslik: 'Bütün birimler (toplam)' }, birimEtiketi(GENEL, 'Şirket geneli'), ...veri.birimler.map((x) => birimEtiketi(String(x.no), x.ad))]}
          />
          {veri.surumler.length > 1 && (
            <Secim
              etiket="Sürüm" value={String(b.surumNo)} disabled={kirli} onChange={(e) => surumSec(Number(e.target.value))}
              secenekler={veri.surumler.map((s) => ({ deger: String(s.surumNo), baslik: `${s.surumNo}: ${s.surumNo === veri.gecerliSurumNo ? 'geçerli' : DURUM[s.durum].ad.toLocaleLowerCase('tr-TR')}${s.tur === 'ilk' ? '' : `, ${TUR[s.tur].ad.toLocaleLowerCase('tr-TR')}`}` }))}
            />
          )}
          {aktarilir && !baslangicGecti && <Dugme simge="sort" disabled={kirli} onClick={() => soruYaz('aktar')}>Aktar</Dugme>}
          {yazilir && secili === GENEL && veri.eskidenDolacak > 0 && <Dugme simge="rotate" disabled={kirli} onClick={() => soruYaz('eski')}>Eski tutarlardan doldur</Dugme>}
        </div>
        {yetki.butceYaz && b.durum === 'taslak' && secili === TOPLAM && b.tur !== 'aktarim' && <p className="tc-fy-not">Toplam yazılmaz; tutar girmek için birim seçin.</p>}
        {kapali && yazilir && <p className="tc-fy-not">Bu departman kapatılmış: tutarı silinebilir, yenisi yazılmaz.</p>}
        {kapsam !== null && b.durum !== 'taslak' && b.durum !== 'onayda' && <p className="tc-fy-not">{kapsam}</p>}
        {yetki.butceOnayla && geriAlinmaz && !acik && enErken !== null && <p className="tc-fy-not">Bitmiş ayın bütçesi değişmesin diye onay geri alınmaz. Kalan aylar Bütçeyi değiştir ile düzeltilir.</p>}
        {degisiklik && <NeDegisiyor farklar={farklar} birimAdi={birimAdi} oncekiNo={b.onceki!.surumNo} />}
        <div className="tc-fc-yb" role="group" aria-label="Kalemler">
          {KALEMLER.map(([k]) => (
            <KalemBolumu
              key={k} ad={kalemAdi(k)} toplam={varsaTl(kalemToplami(gorunen, k))} kapanir={telefon}
              dugme={yazilir && !kapali && !(ekOdenek && k === 'gelir') && <Dugme onClick={() => bolYaz(k)}>{ilkAy === 1 ? 'Yıllık tutarı aylara böl' : 'Tutarı kalan aylara böl'}</Dugme>}
            >
              <div className="tc-fc-yb-aylar">
                {AYLAR.map((ay) => {
                  const a = hucreAnahtari(k, ay), t = taslak.get(a), eski = kayitli.get(a) ?? null;
                  const ad = `${kalemAdi(k)}, ${AY_ADLARI[ay - 1]}`;
                  const oncekiTutar = onceki.get(a), degisti = degisiklik && gorunen.get(a) !== oncekiTutar;
                  const oncekiNotu = degisti && <span className="tc-fc-yb-onceki">Önce <span className="tc-fc-tutar">{tutarMetni(oncekiTutar) || 'boş'}</span></span>;
                  if (!yazilir || ay < ilkAy || (ekOdenek && k === 'gelir')) return <div key={ay} className="tc-fc-yb-ay"><span>{AY_ADLARI[ay - 1]}</span><span className="tc-fc-tutar">{tutarMetni(eski) || '—'}</span>{oncekiNotu}</div>;
                  const okunmaz = t !== undefined && tutarOku(t.metin) === undefined;
                  return (
                    <label key={ay} className="tc-fc-yb-ay">
                      <span>{AY_ADLARI[ay - 1]}</span>
                      <input
                        className="tc-alan-kutu" inputMode="decimal" autoComplete="off" aria-label={ad} aria-invalid={okunmaz || undefined} value={t?.metin ?? tutarMetni(eski)}
                        onChange={(e) => yaz([[a, e.target.value]])}
                      />
                      {okunmaz && <span className="tc-fc-eksi">Örnek: 12.500,50</span>}
                      {!okunmaz && oncekiNotu}
                      {ekOdenek && !okunmaz && (gorunen.get(a) ?? -1) < (oncekiTutar ?? -1) && <span className="tc-fc-uyari">Ek ödenekte azaltılmaz</span>}
                      {/* Kaydederken başkasının yazdığı tutar görülmeden ezilmez. */}
                      {t !== undefined && t.onceki !== eski && <span className="tc-fc-uyari">Değişmiş: {tutarMetni(eski) || 'boş'}</span>}
                    </label>
                  );
                })}
              </div>
            </KalemBolumu>
          ))}
        </div>
        {kirli && (
          <div className="tc-fc-yb-kaydet">
            <span role="status">{taslak.size} tutar kaydedilmedi{okunmayan !== null && <span className="tc-fc-yb-okunmayan">Okunamayan tutar: {okunmayan}</span>}</span>
            <Dugme onClick={() => taslakYaz(new Map())} disabled={bekliyor}>Vazgeç</Dugme>
            <Dugme tur="birincil" onClick={kaydet} yukleniyor={bekliyor} disabled={okunmayan !== null}>Kaydet</Dugme>
          </div>
        )}
      </Kart>
      {b.olaylar.length > 0 && (
        <details className="tc-fc-kapanan">
          <summary>Geçmiş ({b.olaylar.length})</summary>
          <ul className="tc-fc-satirlar">
            {b.olaylar.map((o, i) => (
              <li key={i} className="tc-fc-satir"><span>{o.kisi.ad ?? 'Bilinmeyen kişi'} {OLAY_ADI[o.islem]}{o.neden === null ? '' : `: ${o.neden}`}</span><span className="tc-fc-tutar">{olayGunu(o.zaman)}</span></li>
            ))}
          </ul>
        </details>
      )}
      {soru === 'gonder' && degisiklik && (
        <NedenPenceresi
          baslik={`Sürüm ${b.surumNo} onaya gönderilsin mi?`} onayMetni="Onaya gönder" etiket="Gerekçe" enFazla={1000} ipucu="Onaylayan kişi okur, geçmişte kalır." bekliyor={bekliyor} kapat={() => soruYaz(null)}
          gonder={(gerekce) => durumIste('gonder', 'Bütçe değişikliği onaya gönderildi.', { gerekce })}
        >
          <NeDegisiyor farklar={farklar} birimAdi={birimAdi} oncekiNo={b.onceki!.surumNo} />
        </NedenPenceresi>
      )}
      <OnayPenceresi acik={soru === 'vazgec'} baslik="Değişiklikten vazgeçilsin mi?" onayMetni="Değişiklikten vazgeç" vazgecMetni="Taslağa dön" yukleniyor={bekliyor} vazgec={() => soruYaz(null)} onayla={() => durumIste('vazgec', 'Değişiklikten vazgeçildi.')}>
        <p>Sürüm {b.surumNo} kapanır ve bir daha açılmaz; tutarları geçmişte okunur. Sürüm {b.onceki?.surumNo} geçerli kalır.</p>
      </OnayPenceresi>
      {soru === 'degistir' && enErken !== null && (
        <DegisiklikPenceresi
          yil={b.yil} enErken={enErken} bekliyor={bekliyor} kapat={() => soruYaz(null)}
          ac={(tur, baslangicAyi) => gonder({ yol: '/degisiklik', govde: { yil: b.yil, tur, baslangicAyi }, basari: tur === 'aktarim' ? 'Yeni sürüm açıldı; tutarları Aktar ile taşıyın.' : 'Yeni sürüm açıldı; tutarları değiştirebilirsiniz.' }, () => soruYaz(null))}
        />
      )}
      {soru === 'aktar' && (
        <AktarPenceresi
          hucreler={b.hucreler} birimler={veri.birimler} ilkAy={ilkAy} surum={b.surum} kapat={() => soruYaz(null)}
          aktar={(govde, istekKimligi) => formdanGonder({ yol: `/${b.id}/aktar`, govde, basari: 'Bütçe aktarıldı.', formda: { istekKimligi } })}
        />
      )}
      <OnayPenceresi acik={soru === 'gonder' && !degisiklik} baslik={`${b.yil} bütçesi onaya gönderilsin mi?`} onayMetni="Onaya gönder" yukleniyor={bekliyor} vazgec={() => soruYaz(null)} onayla={() => durumIste('gonder', 'Bütçe onaya gönderildi.')}>
        <p>Gider {varsaTl(ozet.gider)}, gelir {varsaTl(ozet.gelir)}, yatırım {varsaTl(ozet.yatirim)}. Onaydayken tutarlar değişmez; gerekirse geri çekebilirsiniz. Onaylanana kadar bugünkü bütçe tutarları geçerli kalır.</p>
      </OnayPenceresi>
      <OnayPenceresi acik={soru === 'geri-cek'} baslik="Bütçe geri çekilsin mi?" onayMetni="Geri çek" yukleniyor={bekliyor} vazgec={() => soruYaz(null)} onayla={() => durumIste('geri-cek', 'Bütçe geri çekildi.')}>
        <p>Bütçe taslağa döner ve tutarlar yeniden değiştirilebilir.</p>
      </OnayPenceresi>
      <OnayPenceresi acik={soru === 'eski'} baslik="Eski tutarlardan doldurulsun mu?" onayMetni="Doldur" yukleniyor={bekliyor} vazgec={() => soruYaz(null)} onayla={() => durumIste('eskiden-doldur', 'Boş aylar eski bütçeden dolduruldu.')}>
        <p>Aylık bütçedeki tutarlar Şirket geneli'nin {veri.eskidenDolacak} boş ayına yazılır. Girdiğiniz tutarlar değişmez.</p>
      </OnayPenceresi>
      {soru === 'geri-gonder' && (
        <NedenPenceresi
          baslik="Bütçe geri gönderilsin mi?" onayMetni="Geri gönder" etiket="Neden" ipucu="Bütçeyi giren kişi bunu ekranda görür." bekliyor={bekliyor} kapat={() => soruYaz(null)}
          gonder={(neden) => durumIste('geri-gonder', 'Bütçe geri gönderildi.', { neden })}
        />
      )}
      {soru === 'onayla' && (
        <NedenPenceresi
          baslik={degisiklik ? `${b.yil} bütçesinin değişikliği onaylansın mı?` : `${b.yil} bütçesi onaylansın mı?`} onayMetni="Onayla" etiket="Not" istege ipucu="Örneğin kurul kararının tarihi." bekliyor={bekliyor} kapat={() => soruYaz(null)}
          gonder={(not) => durumIste('onayla', `${b.yil} bütçesi onaylandı.`, { not: not || null })}
        >
          <p>Gider {varsaTl(ozet.gider)}, gelir {varsaTl(ozet.gelir)}, yatırım {varsaTl(ozet.yatirim)}.</p>
          {degisiklik ? (
            <>
              <p><b>{kapsam}</b></p>
              <NeDegisiyor farklar={farklar} birimAdi={birimAdi} oncekiNo={b.onceki!.surumNo} />
              {son?.neden && <p>Gerekçe: {son.neden}</p>}
              <p>Onaylayınca Finans, Satın Alma birimleri ve İK departmanları yeni tutarı okur. Tutarı değişen ay bitmeden onayı geri alırsanız sürüm {b.onceki!.surumNo} yeniden geçerli olur.</p>
            </>
          ) : <p>{b.yil} yılında Finans, Satın Alma birimleri ve İK departmanları bütçeyi buradan okur. Eski bütçe tutarları kilitlenir; {enErken === 1 ? 'ocak bitmeden onayı geri alırsanız yeniden açılır.' : 'bitmiş ay olduğu için bu onay geri alınmaz.'}</p>}
        </NedenPenceresi>
      )}
      {soru === 'onay-geri-al' && (
        <NedenPenceresi
          baslik={`${b.yil} bütçesinin onayı geri alınsın mı?`} onayMetni="Onayı geri al" etiket="Neden" ipucu="Bütçe ekranında ve geçmişte görünür." bekliyor={bekliyor} kapat={() => soruYaz(null)}
          gonder={(neden) => durumIste('onay-geri-al', `${b.yil} bütçesinin onayı geri alındı.`, { neden })}
        >
          <p>{donulecek ? `Ekranlar sürüm ${donulecek.surumNo} tutarlarına döner.` : 'Ekranlar eski bütçe tutarlarına döner.'} Girilmiş belge, birim ve kalemler değişmez.</p>
        </NedenPenceresi>
      )}
      {bol !== null && <Bol kalem={bol} ilkAy={ilkAy} dolu={AYLAR.some((ay) => ay >= ilkAy && gorunen.has(hucreAnahtari(bol, ay)))} kapat={() => bolYaz(null)} uygula={(t) => { yaz(aylaraBol(t, ilkAy).map((x) => [hucreAnahtari(bol, x.ay), tutarMetni(x.tutar)] as const)); bolYaz(null); }} />}
    </>
  );
}

// Telefonda kalem kapalı gelir, yedi toplam birlikte okunur; geniş ekranda aylar hep açıktır.
function KalemBolumu({ ad, toplam, dugme, kapanir, children }: { ad: string; toplam: string; dugme: ReactNode; kapanir: boolean; children: ReactNode }) {
  if (!kapanir) return <section className="tc-fc-yb-kalem"><div className="tc-fc-yb-baslik"><span>{ad}</span>{dugme}<b className="tc-fc-tutar">{toplam}</b></div>{children}</section>;
  return <details className="tc-fc-yb-kalem"><summary><span>{ad}</span><b className="tc-fc-tutar">{toplam}</b></summary>{dugme}{children}</details>;
}

function NedenPenceresi({ baslik, onayMetni, etiket, ipucu, istege = false, enFazla = 300, bekliyor, kapat, gonder, children }: {
  baslik: string; onayMetni: string; etiket: string; ipucu: string; istege?: boolean; enFazla?: number; bekliyor: boolean; kapat: () => void; gonder: (metin: string) => void; children?: ReactNode;
}) {
  const [metin, metinYaz] = useState('');
  const uzunluk = metin.trim().length;
  return (
    <Pencere
      acik kapat={kapat} baslik={baslik}
      alt={<><Dugme onClick={kapat} disabled={bekliyor}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={bekliyor} disabled={uzunluk < 3 && !(istege && uzunluk === 0)} onClick={() => gonder(metin.trim())}>{onayMetni}</Dugme></>}
    >
      <div className="tc-fc">
        {children}
        <CokSatir etiket={istege ? `${etiket} (isteğe bağlı)` : etiket} required={!istege} maxLength={enFazla} value={metin} ipucu={ipucu} onChange={(e) => metinYaz(e.target.value)} />
      </div>
    </Pencere>
  );
}

function Bol({ kalem, ilkAy, dolu, kapat, uygula }: { kalem: YilButcesiKalemi; ilkAy: number; dolu: boolean; kapat: () => void; uygula: (t: number) => void }) {
  const [metin, metinYaz] = useState('');
  const t = tutarOku(metin);
  const onayla = () => { if (typeof t === 'number') uygula(t); };
  return (
    <Pencere acik kapat={kapat} baslik={ilkAy === 1 ? 'Yıllık tutarı aylara böl' : 'Tutarı kalan aylara böl'} alt={<><Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" disabled={typeof t !== 'number'} onClick={onayla}>Aylara böl</Dugme></>}>
      <Girdi
        etiket={kalemAdi(kalem)} inputMode="decimal" autoComplete="off" value={metin} {...(t === undefined ? { hata: 'Örnek: 1.200.000' } : { ipucu: typeof t === 'number' ? (ilkAy === 12 ? `Aralık ${tutarMetni(t)}` : `Her ay ${tutarMetni(aylaraBol(t, ilkAy)[0]?.tutar)}, aralık ${tutarMetni(aylaraBol(t, ilkAy).at(-1)?.tutar)}`) : ilkAy === 1 ? 'Yıllık TL tutar' : `${uzunAy(ilkAy)} ayından yıl sonuna toplam TL tutar` })}
        onChange={(e) => metinYaz(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onayla(); } }}
      />
      {dolu && <p>Bu kalemin yazılı ayları yenisiyle değişir. Kaydedene kadar vazgeçebilirsiniz.</p>}
    </Pencere>
  );
}
