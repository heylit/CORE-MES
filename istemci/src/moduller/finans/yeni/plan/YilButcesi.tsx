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
import {
  AY_ADLARI, AYLAR, aylaraBol, birimNosu, birimTutarlari, GENEL, hucreAnahtari, kalemAdi, KALEMLER, kalemToplami, okunmayanlar, ozetToplamlari, TOPLAM, tutarMetni, tutarOku, yilSecenekleri,
} from './yil-butcesi.ts';

export const yilButcesiAnahtari = (yil: number) => ['finans', 'yil-butcesi', yil] as const;
const OLAY_ADI: Record<YilButcesiOlayi, string> = { gonder: 'onaya gönderdi', geri_cek: 'geri çekti', geri_gonder: 'geri gönderdi', onayla: 'onayladı', onay_geri_al: 'onayı geri aldı' };
const DURUM: Record<YilButcesiDurumu, { ad: string; ton: RozetTonu }> = {
  taslak: { ad: 'Taslak', ton: 'pasif' }, onayda: { ad: 'Onayda', ton: 'bilgi' }, onayli: { ad: 'Onaylı', ton: 'tamam' }, geri_alindi: { ad: 'Onayı geri alındı', ton: 'uyari' },
};
// Gece yarısından sonraki işlem UTC'de bir önceki gündür; gün tesis saatinden okunur.
const olayGunu = (zaman: string): string => tarih(tesisGunu(Date.parse(zaman)));
type Yazma = { yol: string; govde: object; basari: string };
// Kaydedilmemiş hücre: yazılan metin ve yazmaya başlarken ekranda duran tutar.
interface Taslak { metin: string; onceki: number | null }

// 4947 madde 22, dilim 1: yıllık bütçe birim, kalem ve ay başına girilir ve onaya gönderilir. Taslak hiçbir hesaba girmez.
export function YilButcesi({ yetki, bugun, gorunumSeridi }: { yetki: FinansYetkisi; bugun: string; gorunumSeridi: (pasif: boolean) => ReactNode }) {
  const { yillar, ilk } = yilSecenekleri(bugun);
  const [yil, yilYaz] = useState(ilk);
  const [birim, birimYaz] = useState(yetki.butceYaz ? GENEL : TOPLAM);
  const [taslak, taslakYaz] = useState<ReadonlyMap<string, Taslak>>(new Map());
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const sorgu = useQuery({ queryKey: yilButcesiAnahtari(yil), queryFn: () => api.get<YilButcesiCevabi>(yolKur('/finans/yil-butcesi', {}, { yil })) });
  const yazma = useMutation({
    mutationFn: (y: Yazma) => tekrarKorumaliGonder((deneme) => api.post(`/finans/yil-butcesi${y.yol}`, y.govde, deneme)),
    onSuccess: (_, y) => bildir('tamam', y.basari),
    onError: (h) => bildir('hata', hataIletisi(h, 'Bütçe kaydedilemedi.')),
    onSettled: () => istemci.invalidateQueries({ queryKey: yilButcesiAnahtari(yil) }),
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
        {yillar.length > 1 && <SecimSeridi etiket="Bütçe yılı" secenekler={yillar.map((y) => [String(y), String(y)] as const)} secili={String(yil)} sec={(y) => { if (!kirli) yilYaz(Number(y)); }} pasif={kirli} />}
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
          veri={sorgu.data} b={sorgu.data.butce} yetki={yetki} birim={birim} birimYaz={birimYaz} taslak={taslak} taslakYaz={taslakYaz} bekliyor={yazma.isPending}
          gonder={(y, bitince) => yazma.mutate(y, { onSuccess: () => { taslakYaz(new Map()); bitince?.(); } })}
        />
      )}
    </>
  );
}

function ButceIci({ veri, b, yetki, birim, birimYaz, taslak, taslakYaz, bekliyor, gonder }: {
  veri: YilButcesiCevabi; b: Butce; yetki: FinansYetkisi; birim: string; birimYaz: (b: string) => void;
  taslak: ReadonlyMap<string, Taslak>; taslakYaz: (t: ReadonlyMap<string, Taslak>) => void; bekliyor: boolean; gonder: (y: Yazma, bitince?: () => void) => void;
}) {
  const [soru, soruYaz] = useState<'gonder' | 'geri-cek' | 'geri-gonder' | 'eski' | null>(null);
  const [bol, bolYaz] = useState<YilButcesiKalemi | null>(null);
  const telefon = useTelefon();
  const toplam = useMemo(() => birimTutarlari(b.hucreler, TOPLAM), [b]);
  const secili = veri.birimler.some((x) => String(x.no) === birim) || birim === TOPLAM ? birim : GENEL;
  const kayitli = useMemo(() => birimTutarlari(b.hucreler, secili), [b, secili]);
  const kapali = veri.birimler.find((x) => String(x.no) === secili)?.kapali ?? false;
  const yazilir = yetki.butceYaz && b.durum === 'taslak' && secili !== TOPLAM;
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
  const durumIste = (yol: string, basari: string, ek: object = {}) => gonder({ yol: `/${b.id}/${yol}`, govde: { surum: b.surum, ...ek }, basari }, () => soruYaz(null));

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
      {b.durum === 'onayda' && <Bant rol="note" baslik="Onay henüz verilemiyor">Onay, Satın Alma tek bütçeyi okumaya başlayınca açılır. O zamana kadar bugünkü bütçe tutarları geçerlidir.</Bant>}
      <Kart
        baslik={`${b.yil} bütçesi`}
        baslikEki={<Rozet ton={DURUM[b.durum].ton}>{DURUM[b.durum].ad}</Rozet>}
        sag={(
          <>
            {yetki.butceYaz && b.durum === 'taslak' && <Dugme tur="birincil" simge="check" disabled={kirli || b.hucreler.length === 0} onClick={() => soruYaz('gonder')}>Onaya gönder</Dugme>}
            {yetki.butceYaz && b.durum === 'onayda' && <Dugme simge="rotate" onClick={() => soruYaz('geri-cek')}>Geri çek</Dugme>}
            {yetki.butceOnayla && b.durum === 'onayda' && <Dugme simge="rotate" onClick={() => soruYaz('geri-gonder')}>Geri gönder</Dugme>}
          </>
        )}
      >
        <div className="tc-fc-yb-ust">
          <Secim
            etiket="Birim" value={secili} disabled={kirli} {...(kirli ? { ipucu: 'Birim, yıl ve görünüm, tutarlar kaydedilince değişir.' } : {})} onChange={(e) => birimYaz(e.target.value)}
            secenekler={[{ deger: TOPLAM, baslik: 'Bütün birimler (toplam)' }, birimEtiketi(GENEL, 'Şirket geneli'), ...veri.birimler.map((x) => birimEtiketi(String(x.no), x.ad))]}
          />
          {yazilir && secili === GENEL && veri.eskidenDolacak > 0 && <Dugme simge="rotate" disabled={kirli} onClick={() => soruYaz('eski')}>Eski tutarlardan doldur</Dugme>}
        </div>
        {yetki.butceYaz && b.durum === 'taslak' && secili === TOPLAM && <p className="tc-fy-not">Toplam yazılmaz; tutar girmek için birim seçin.</p>}
        {kapali && yazilir && <p className="tc-fy-not">Bu departman kapatılmış: tutarı silinebilir, yenisi yazılmaz.</p>}
        <div className="tc-fc-yb" role="group" aria-label="Kalemler">
          {KALEMLER.map(([k]) => (
            <KalemBolumu
              key={k} ad={kalemAdi(k)} toplam={varsaTl(kalemToplami(gorunen, k))} kapanir={telefon}
              dugme={yazilir && !kapali && <Dugme onClick={() => bolYaz(k)}>Yıllık tutarı aylara böl</Dugme>}
            >
              <div className="tc-fc-yb-aylar">
                {AYLAR.map((ay) => {
                  const a = hucreAnahtari(k, ay), t = taslak.get(a), eski = kayitli.get(a) ?? null;
                  const ad = `${kalemAdi(k)}, ${AY_ADLARI[ay - 1]}`;
                  if (!yazilir) return <div key={ay} className="tc-fc-yb-ay"><span>{AY_ADLARI[ay - 1]}</span><span className="tc-fc-tutar">{tutarMetni(eski) || '—'}</span></div>;
                  const okunmaz = t !== undefined && tutarOku(t.metin) === undefined;
                  return (
                    <label key={ay} className="tc-fc-yb-ay">
                      <span>{AY_ADLARI[ay - 1]}</span>
                      <input
                        className="tc-alan-kutu" inputMode="decimal" autoComplete="off" aria-label={ad} aria-invalid={okunmaz || undefined} value={t?.metin ?? tutarMetni(eski)}
                        onChange={(e) => yaz([[a, e.target.value]])}
                      />
                      {okunmaz && <span className="tc-fc-eksi">Örnek: 12.500,50</span>}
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
      <OnayPenceresi acik={soru === 'gonder'} baslik={`${b.yil} bütçesi onaya gönderilsin mi?`} onayMetni="Onaya gönder" yukleniyor={bekliyor} vazgec={() => soruYaz(null)} onayla={() => durumIste('gonder', 'Bütçe onaya gönderildi.')}>
        <p>Gider {varsaTl(ozet.gider)}, gelir {varsaTl(ozet.gelir)}, yatırım {varsaTl(ozet.yatirim)}. Onaydayken tutarlar değişmez; gerekirse geri çekebilirsiniz. Onay şimdilik verilemiyor; bugünkü bütçe tutarları geçerli kalır.</p>
      </OnayPenceresi>
      <OnayPenceresi acik={soru === 'geri-cek'} baslik="Bütçe geri çekilsin mi?" onayMetni="Geri çek" yukleniyor={bekliyor} vazgec={() => soruYaz(null)} onayla={() => durumIste('geri-cek', 'Bütçe geri çekildi.')}>
        <p>Bütçe taslağa döner ve tutarlar yeniden değiştirilebilir.</p>
      </OnayPenceresi>
      <OnayPenceresi acik={soru === 'eski'} baslik="Eski tutarlardan doldurulsun mu?" onayMetni="Doldur" yukleniyor={bekliyor} vazgec={() => soruYaz(null)} onayla={() => durumIste('eskiden-doldur', 'Boş aylar eski bütçeden dolduruldu.')}>
        <p>Aylık bütçedeki tutarlar Şirket geneli'nin {veri.eskidenDolacak} boş ayına yazılır. Girdiğiniz tutarlar değişmez.</p>
      </OnayPenceresi>
      {soru === 'geri-gonder' && <GeriGonder bekliyor={bekliyor} kapat={() => soruYaz(null)} gonder={(neden) => durumIste('geri-gonder', 'Bütçe geri gönderildi.', { neden })} />}
      {bol !== null && <Bol kalem={bol} dolu={kalemToplami(gorunen, bol) !== null} kapat={() => bolYaz(null)} uygula={(t) => { yaz(aylaraBol(t).map((v, i) => [hucreAnahtari(bol, i + 1), tutarMetni(v)] as const)); bolYaz(null); }} />}
    </>
  );
}

// Telefonda kalem kapalı gelir, yedi toplam birlikte okunur; geniş ekranda aylar hep açıktır.
function KalemBolumu({ ad, toplam, dugme, kapanir, children }: { ad: string; toplam: string; dugme: ReactNode; kapanir: boolean; children: ReactNode }) {
  if (!kapanir) return <section className="tc-fc-yb-kalem"><div className="tc-fc-yb-baslik"><span>{ad}</span>{dugme}<b className="tc-fc-tutar">{toplam}</b></div>{children}</section>;
  return <details className="tc-fc-yb-kalem"><summary><span>{ad}</span><b className="tc-fc-tutar">{toplam}</b></summary>{dugme}{children}</details>;
}

function GeriGonder({ bekliyor, kapat, gonder }: { bekliyor: boolean; kapat: () => void; gonder: (neden: string) => void }) {
  const [neden, nedenYaz] = useState('');
  return (
    <Pencere acik kapat={kapat} baslik="Bütçe geri gönderilsin mi?" alt={<><Dugme onClick={kapat} disabled={bekliyor}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={bekliyor} disabled={neden.trim().length < 3} onClick={() => gonder(neden.trim())}>Geri gönder</Dugme></>}>
      <CokSatir etiket="Neden" required maxLength={300} value={neden} ipucu="Bütçeyi giren kişi bunu ekranda görür." onChange={(e) => nedenYaz(e.target.value)} />
    </Pencere>
  );
}

function Bol({ kalem, dolu, kapat, uygula }: { kalem: YilButcesiKalemi; dolu: boolean; kapat: () => void; uygula: (t: number) => void }) {
  const [metin, metinYaz] = useState('');
  const t = tutarOku(metin);
  const onayla = () => { if (typeof t === 'number') uygula(t); };
  return (
    <Pencere acik kapat={kapat} baslik="Yıllık tutarı aylara böl" alt={<><Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" disabled={typeof t !== 'number'} onClick={onayla}>Aylara böl</Dugme></>}>
      <Girdi
        etiket={kalemAdi(kalem)} inputMode="decimal" autoComplete="off" value={metin} {...(t === undefined ? { hata: 'Örnek: 1.200.000' } : { ipucu: typeof t === 'number' ? `Her ay ${tutarMetni(aylaraBol(t)[0])}, aralık ${tutarMetni(aylaraBol(t)[11])}` : 'Yıllık TL tutar' })}
        onChange={(e) => metinYaz(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onayla(); } }}
      />
      {dolu && <p>Bu kalemin yazılı ayları yenisiyle değişir. Kaydedene kadar vazgeçebilirsiniz.</p>}
    </Pencere>
  );
}
