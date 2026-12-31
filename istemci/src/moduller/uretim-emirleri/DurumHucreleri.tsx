import { useId, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ADIM_NOTU_EN_COK, ATLAMA_METNI, calisanMi, kalemKarari } from '#paylasilan/sozlesme/adim-matrisi-kurali.ts';
import { EMIR_DURUMU, type DurumGosterimi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type {
  AdimMatrisiCevabi, ElleYazilanStatu, EmirDurumu, EmirElle, EmirStatuCevabi, EmirStatuGovdesi, EmirStatuKaldirGovdesi, SonDurum,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { CokSatir, Dugme, DurumKutusu, Pencere, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { ELLE_YAZILIR, STATU, isEmriKomutu } from './adim-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { isAdi } from './dal-gruplari.ts';
import { SonDurumPenceresi, SonDurumSatiri } from './SonDurum.tsx';
import './durum-hucreleri.css';

// 5656: emrin ve iş emrinin Durum ile Son durum hücresi. Otomatik durum hep okunur; elle yazılan onun yerine değil, onunla birlikte görünür.
type MatrisAdimi = AdimMatrisiCevabi['emirler'][number]['adimlar'][number];
export type StatuAdimi = Pick<MatrisAdimi, 'isEmriId' | 'opNo' | 'ad' | 'dal' | 'sistemStatusu' | 'elle'>;
type Elle = Omit<EmirElle, 'id'>;

export interface StatuHucresiOzellikleri {
  emirId: number;
  emirNo: string;
  emirDurumu: EmirDurumu;
  // null: emrin kendi durumu.
  adim: StatuAdimi | null;
  // Yalnız emrin kendi durumunda: açık elle durum, otomatik durumun görünümü ve yazmayı kapatan neden (beklemede, partilere bölünmüş).
  elle?: EmirElle | null;
  otomatik?: DurumGosterimi;
  engel?: string | null;
  // Uyarı rozetleri de olan emirde (beklemede, rota bekliyor, parça kalmadı) elle durum yokken çizilen rozetlerin tamamı; verilmezse otomatik durum.
  rozetler?: ReactNode;
  // Elle durumun yanında kalan uyarı rozetleri; elle durum onları örtmez.
  uyarilar?: ReactNode;
  yazilir: boolean;
  // Pencerenin başındaki bilgi (neden, süre, geçmiş). Verilirse hücreye yazma yetkisi olmayan da basar; pencere ona yalnız gösterir.
  ayrinti?: ReactNode;
  // Sütun darlığı olmayan yerde (iş emri penceresi) durumun tam adı yazar.
  uzunAd?: boolean;
}

const adimAdi = (emirNo: string, adim: StatuAdimi | null): string => (adim === null ? emirNo : `${emirNo} · ${isAdi(adim, adim.ad)}`);
const kimZaman = (e: Elle): string => `${e.kisiAdi ?? 'Kişi'} · ${zamanMetni(e.zaman)}`;

function yazmaDurumu({ emirDurumu, adim, elle, engel }: Pick<StatuHucresiOzellikleri, 'emirDurumu' | 'adim' | 'elle' | 'engel'>): { yaz: string | null; kaldirilir: boolean } {
  if (adim === null) {
    const kapali = emirDurumu === 'bitti' || emirDurumu === 'iptal' ? 'Biten ya da iptal edilen emre elle durum yazılmaz.' : engel ?? null;
    return { yaz: kapali, kaldirilir: kapali === null && elle != null };
  }
  const girdi = { emirDurumu, sistemStatusu: adim.sistemStatusu, elleVar: adim.elle !== null, calisanOnay: true };
  const k = kalemKarari({ ...girdi, statu: 'diger' });
  return { yaz: k.yazilir ? null : `Elle durum yazılmaz: ${ATLAMA_METNI[k.neden]}.`, kaldirilir: kalemKarari({ ...girdi, statu: null }).yazilir };
}

export function StatuHucresi(o: StatuHucresiOzellikleri) {
  const [acik, acikYaz] = useState(false);
  const { adim, emirNo, emirDurumu, yazilir } = o;
  const elle: Elle | null = (adim === null ? o.elle : adim.elle) ?? null;
  const otomatik: DurumGosterimi = adim === null ? o.otomatik ?? EMIR_DURUMU[emirDurumu] : { etiket: STATU[adim.sistemStatusu].ad, ton: STATU[adim.sistemStatusu].ton };
  const { yaz, kaldirilir } = yazmaDurumu(o);
  // Hücrede matristeki kısa ad yazar (sütun dar kalsın); tam ad düğmenin adında ve ipucundadır.
  const adBicimi = o.uzunAd === true ? 'ad' : 'kisa';
  const otomatikAdi = adim === null ? otomatik.etiket : STATU[adim.sistemStatusu][adBicimi];
  const gorunum = (
    <span className={elle === null ? 'tc-dh-otomatik' : 'tc-dh'}>
      {elle === null ? o.rozetler ?? <Rozet ton={otomatik.ton}>{otomatikAdi}</Rozet> : (
        <>
          <Rozet ton={STATU[elle.statu].ton}>{STATU[elle.statu][adBicimi]}</Rozet>
          <small className="tc-dh-alt tc-dh-elle">elle · {elle.kisiAdi ?? 'kişi'}</small>
          <small className="tc-dh-alt">Otomatik: {otomatikAdi}</small>
          {elle.not !== null && <small className="tc-dh-alt tc-dh-notu">{elle.not}</small>}
          {o.uyarilar}
        </>
      )}
    </span>
  );
  const ipucu = elle === null ? `Otomatik durum: ${otomatik.etiket}` : `Elle: ${STATU[elle.statu].ad} · ${kimZaman(elle)}${elle.not === null ? '' : ` · ${elle.not}`}`;
  const yazar = yazilir && (yaz === null || kaldirilir);
  const tiklanir = yazar || o.ayrinti !== undefined;
  if (!tiklanir) return <span title={yazilir && yaz !== null ? `${ipucu}. ${yaz}` : ipucu}>{gorunum}</span>;
  return (
    <Yalitik>
      <button type="button" className="tc-dh-dugme" title={ipucu} aria-haspopup="dialog" aria-label={`${adimAdi(emirNo, adim)}: durum ${elle === null ? otomatik.etiket : `${STATU[elle.statu].ad}, elle`}, ${yazar ? 'değiştir' : 'ayrıntı'}`} onClick={() => { acikYaz(true); }}>
        {gorunum}<Simge ad="chev-down" boyut="k" />
      </button>
      {acik && <StatuPenceresi o={o} elle={elle} otomatik={otomatik} yazilmaz={yaz} yazar={yazar} kapat={() => { acikYaz(false); }} />}
    </Yalitik>
  );
}

// Tablo satırına basmak emri açar; hücrenin düğmesi ve penceresi (React olayı pencereden satıra çıkar) onu tetiklemez.
function Yalitik({ children }: { children: ReactNode }) {
  return <span className="tc-dh-yalitik" role="presentation" onClick={(e) => { e.stopPropagation(); }} onKeyDown={(e) => { e.stopPropagation(); }}>{children}</span>;
}

const emirStatuUcu = (emirId: number) => `/uretim-emirleri/${String(emirId)}/elle-statu`;
const OLAY_ADI = { yaz: '', kaldir: 'Otomatiğe döndü', dustu: 'Emrin durumu değişti, elle durum kalktı' } as const;

function StatuPenceresi({ o, elle, otomatik, yazilmaz, yazar, kapat }: {
  o: StatuHucresiOzellikleri; elle: Elle | null; otomatik: DurumGosterimi; yazilmaz: string | null; yazar: boolean; kapat: () => void;
}) {
  const { emirId, emirNo, adim } = o;
  const istemci = useQueryClient();
  const ad = useId();
  const emrin = useQuery({ queryKey: ['uretim-emirleri', 'elle-statu', emirId], queryFn: () => api.get<EmirStatuCevabi>(emirStatuUcu(emirId)), enabled: adim === null });
  const [secim, secimYaz] = useState<ElleYazilanStatu | ''>(ELLE_YAZILIR.find((x) => x === elle?.statu) ?? '');
  const [not, notYaz] = useState(elle?.not ?? '');
  const [mesgul, mesgulYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  // Kişinin gördüğü hâl. Başkası araya girdiyse (409) emrin yeni hâli okunur ve gösterilir; seçim ve not durur, ikinci basış onun üstüne yazar.
  const [gorulen, gorulenYaz] = useState({ emirDurumu: o.emirDurumu, elle: o.elle ?? null });
  const { emirDurumu } = gorulen;
  const gecerli: Elle | null = adim === null ? gorulen.elle : elle;
  const oncekiId = gorulen.elle?.id ?? null;
  const degisti = secim === '' ? gecerli !== null : secim !== gecerli?.statu || not.trim() !== (gecerli.not ?? '');
  const gonder = (): Promise<unknown> => {
    const istekKimligi = yeniIstekKimligi();
    const notu = not.trim() === '' ? null : not.trim();
    if (adim !== null) {
      return secim === '' ? api.post(isEmriKomutu(emirId, adim.isEmriId, 'statu-kaldir'), {}, { istekKimligi })
        : api.post(isEmriKomutu(emirId, adim.isEmriId, 'statu-yaz'), { statu: secim, not: notu, sistemStatusu: adim.sistemStatusu }, { istekKimligi });
    }
    if (secim === '') return api.post(`${emirStatuUcu(emirId)}-kaldir`, { oncekiId: oncekiId ?? 0 } satisfies EmirStatuKaldirGovdesi, { istekKimligi });
    return api.post(emirStatuUcu(emirId), { statu: secim, not: notu, emirDurumu, oncekiId } satisfies EmirStatuGovdesi, { istekKimligi });
  };
  const tazele = () => Promise.all([
    ['uretim-emirleri', 'adim-matrisi'], ['uretim-emirleri', 'elle-statu', emirId], ['uretim-emirleri', 'liste'], ['uretim-emirleri', 'bitenler'], anahtarlar.adimDurumu(emirId),
  ].map((queryKey) => istemci.invalidateQueries({ queryKey })));
  const kaydet = async () => {
    if (mesgul) return;
    mesgulYaz(true); hataYaz(null);
    try { await gonder(); await tazele(); kapat(); } catch (h) {
      hataYaz(hataIletisi(h, 'Durum yazılamadı.'));
      if (adim === null) {
        const yeni = (await emrin.refetch()).data;
        if (yeni) gorulenYaz({ emirDurumu: yeni.emirDurumu, elle: yeni.elle });
      }
      void tazele();
    } finally { mesgulYaz(false); }
  };
  const secenek = (deger: ElleYazilanStatu | '', etiket: ReactNode, kapali: boolean) => (
    <label key={deger} className="tc-dh-secenek" data-secili={secim === deger || undefined}>
      <input type="radio" name={ad} checked={secim === deger} disabled={mesgul || kapali} onChange={() => { secimYaz(deger); }} />{etiket}
    </label>
  );
  const calisiyor = adim !== null && secim !== '' && calisanMi(adim.sistemStatusu);
  return (
    <Pencere acik kapat={kapat} baslik={`${adimAdi(emirNo, adim)} · Durum`}
      alt={!yazar ? undefined : (
        <>
          <Dugme disabled={mesgul} onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={mesgul} disabled={mesgul || !degisti} onClick={() => { void kaydet(); }}>{secim === '' && gecerli !== null ? 'Otomatiğe dön' : calisiyor ? 'Yine de yaz' : 'Kaydet'}</Dugme>
        </>
      )}>
      <div className="tc-dh-form">
        {o.ayrinti}
        {yazar && (
          <fieldset className="tc-dh-secenekler">
            <legend className="tc-gizli-etiket">Durum</legend>
            {secenek('', <span><b>Otomatik</b> ({otomatik.etiket})</span>, false)}
            {ELLE_YAZILIR.map((x) => secenek(x, <><Simge ad={STATU[x].simge} boyut="k" /><span>{STATU[x].ad}</span></>, yazilmaz !== null))}
          </fieldset>
        )}
        {yazar && secim !== '' && <CokSatir etiket="Not (isteğe bağlı)" rows={2} maxLength={ADIM_NOTU_EN_COK} value={not} onChange={(e) => { notYaz(e.target.value); }} />}
        {gecerli !== null && <p className="tc-dh-bilgi">Şu an elle: {STATU[gecerli.statu].ad} · {kimZaman(gecerli)}</p>}
        {yazar && calisiyor && <p className="tc-dh-uyari" role="status"><Simge ad="alert" boyut="k" />Bu iş şu an terminalde çalışıyor. Elle yazılan durum operatörün ekranında canlı durumun yerine görünür.</p>}
        {o.yazilir && yazilmaz !== null && <p className="tc-dh-bilgi">{yazilmaz}</p>}
        {yazar && <p className="tc-dh-bilgi">{adim === null ? 'Emrin durumu değişince elle durum kendiliğinden kalkar. Sayımı ve stoğu değiştirmez.' : 'Otomatik durum değişince elle durum kendiliğinden kalkar. Sayımı ve stoğu değiştirmez.'}</p>}
        {hata !== null && <p className="tc-dh-uyari" role="alert"><Simge ad="alert" boyut="k" />{hata}</p>}
        {emrin.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(emrin.error, 'Geçmiş alınamadı.')} />}
        {(emrin.data?.gecmis.length ?? 0) > 0 && (
          <details>
            <summary>Geçmiş</summary>
            <ol className="tc-am-sd-gecmis">
              {emrin.data?.gecmis.map((g) => (
                <li key={g.id}>
                  <small>{zamanMetni(g.zaman)}{g.olay === 'dustu' ? '' : ` · ${g.kisiAdi ?? 'Kişi'}`}</small>
                  <span>{g.olay === 'yaz' && g.statu !== null ? STATU[g.statu].ad : OLAY_ADI[g.olay]}{g.not === null ? '' : `: ${g.not}`}</span>
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </Pencere>
  );
}

export function SonDurumHucresi({ emirId, emirNo, isEmriId, sonDurum, yazilir, baslik }: {
  emirId: number; emirNo: string;
  // null: emrin notu.
  isEmriId: number | null;
  sonDurum: SonDurum | null | undefined; yazilir: boolean;
  // Pencerenin başlığı; verilmezse emir no.
  baslik?: string;
}) {
  const [acik, acikYaz] = useState(false);
  const ad = baslik ?? emirNo;
  if (!yazilir && (sonDurum == null || sonDurum.metin === null)) return <span className="tc-dh-alt">—</span>;
  return (
    <Yalitik>
      <button type="button" className="tc-dh-dugme tc-dh-not" aria-haspopup="dialog" aria-label={`${ad}: son durum ${sonDurum?.metin ?? 'yok'}, ${yazilir ? 'yaz' : 'geçmişi gör'}`} onClick={() => { acikYaz(true); }}>
        <SonDurumSatiri sonDurum={sonDurum} yazabilir={yazilir} kisa />{yazilir && <Simge ad="chev-down" boyut="k" />}
      </button>
      {acik && <SonDurumPenceresi emirId={emirId} emirNo={ad} isEmriId={isEmriId} sonDurum={sonDurum} yazabilir={yazilir} kapat={() => { acikYaz(false); }} />}
    </Yalitik>
  );
}
