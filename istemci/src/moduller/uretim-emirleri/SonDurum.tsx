import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SON_DURUM_EN_COK } from '#paylasilan/sozlesme/adim-matrisi-kurali.ts';
import type { AdimSonDurumGovdesi, ElleYazilanStatu, SonDurum, SonDurumGecmisiCevabi, SonDurumGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { CokSatir, Dugme, DurumKutusu, Pencere, Secim, Simge } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { ELLE_YAZILIR, STATU } from './adim-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import './son-durum.css';

// 4293: emir başına son durum notu. Yazmak hiçbir adımın statüsünü değiştirmez; geçmiş silinmez, Temizle metinsiz kayıttır.
// 5656: adımın notu aynı pencere ve aynı zincirdir; nedeni yoktur (adımın kendi durumu vardır).
export const sonDurumUcu = (emirId: number, isEmriId: number | null = null) => (isEmriId === null
  ? `/uretim-emirleri/${String(emirId)}/son-durum` : `/adimli-emirler/${String(emirId)}/is-emirleri/${String(isEmriId)}/son-durum`);

const sonDurumAnahtari = (emirId: number, isEmriId: number | null = null) => ['uretim-emirleri', 'son-durum', emirId, isEmriId] as const;
const useSonDurumGecmisi = (emirId: number, isEmriId: number | null = null) =>
  useQuery({ queryKey: sonDurumAnahtari(emirId, isEmriId), queryFn: () => api.get<SonDurumGecmisiCevabi>(sonDurumUcu(emirId, isEmriId)) });

// Emir sayfasının özet kutusu: güncel not geçmişin ilk kaydıdır (metinsizse temizlenmiştir).
export function SonDurumOzeti({ emirId, emirNo, yazabilir }: { emirId: number; emirNo: string; yazabilir: boolean }) {
  const [acik, acikYaz] = useState(false);
  const gecmis = useSonDurumGecmisi(emirId);
  const son = gecmis.data?.kayitlar[0] ?? null;
  const notVar = son !== null && son.metin !== null;
  return (
    <div className="tc-emir-ozet tc-am-sd-kutu">
      <span className="tc-emir-ozet-baslik"><Simge ad="edit" boyut="k" /> Son durum</span>
      <b className="tc-emir-ozet-deger">
        {gecmis.isPending ? '…' : gecmis.isError ? 'Okunamadı' : notVar ? son.metin : 'Not yok'}
      </b>
      {notVar && <small className="tc-emir-ozet-alt">{son.etiket !== null && `${STATU[son.etiket].ad} · `}{son.kisiAdi ?? 'kişi'} · {zamanMetni(son.zaman)}</small>}
      {gecmis.data && (yazabilir || gecmis.data.kayitlar.length > 0) && (
        <Dugme simge={yazabilir ? 'edit' : 'next'} onClick={() => { acikYaz(true); }}>{yazabilir ? (notVar ? 'Değiştir' : 'Not yaz') : 'Geçmiş'}</Dugme>
      )}
      {acik && <SonDurumPenceresi emirId={emirId} emirNo={emirNo} sonDurum={son} yazabilir={yazabilir} kapat={() => { acikYaz(false); }} />}
    </div>
  );
}

// kisa: tablo hücresi; sütun başlığı ne yazılacağını zaten söyler.
export function SonDurumSatiri({ sonDurum, yazabilir, kisa = false }: { sonDurum: SonDurum | null | undefined; yazabilir: boolean; kisa?: boolean }) {
  if (sonDurum === null || sonDurum === undefined || sonDurum.metin === null) {
    return yazabilir ? <span className="tc-am-sd-yaz"><Simge ad="plus" boyut="k" />{kisa ? 'Yaz' : 'Son durum yaz'}</span> : <span className="tc-am-sd-bos">-</span>;
  }
  return (
    <span className="tc-am-sd" title={`${sonDurum.metin} · ${sonDurum.kisiAdi ?? 'kişi'} ${zamanMetni(sonDurum.zaman)}`}>
      {sonDurum.etiket !== null && <span className="tc-am-sd-etiket"><Simge ad={STATU[sonDurum.etiket].simge} boyut="k" />{STATU[sonDurum.etiket].ad}</span>}
      <span className="tc-am-sd-metin">{sonDurum.metin}</span>
      <small className="tc-am-sd-kim"><span className="tc-am-sd-kisi">{sonDurum.kisiAdi ?? 'kişi'} · </span>{zamanMetni(sonDurum.zaman)}</small>
    </span>
  );
}

interface Ozellikler {
  emirId: number;
  emirNo: string;
  sonDurum: SonDurum | null | undefined;
  yazabilir: boolean;
  // Verilirse not o adımındır; emirNo yerine adımın adı yazılır.
  isEmriId?: number | null;
  kapat: () => void;
}

export function SonDurumPenceresi({ emirId, emirNo, sonDurum: verilen, yazabilir, isEmriId = null, kapat }: Ozellikler) {
  const istemci = useQueryClient();
  const [metin, metinYaz] = useState(verilen?.metin ?? '');
  const [etiket, etiketYaz] = useState<ElleYazilanStatu | ''>(verilen?.etiket ?? '');
  const [mesgul, mesgulYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const gecmis = useSonDurumGecmisi(emirId, isEmriId);
  // Kişinin gördüğü son kayıt. Araya başka yazım girdiyse (409) yenisi okunur ve geçmişte görünür; yazılan metin durur, ikinci basış yeninin üstüne yazar.
  const [sonDurum, sonDurumYaz] = useState(verilen ?? null);
  const yaz = async (temizle: boolean) => {
    mesgulYaz(true); hataYaz(null);
    try {
      const ortak: AdimSonDurumGovdesi = { metin: temizle ? null : metin.trim(), oncekiId: sonDurum?.id ?? null };
      const govde: AdimSonDurumGovdesi | SonDurumGovdesi = isEmriId === null ? { ...ortak, etiket: temizle || etiket === '' ? null : etiket } : ortak;
      // Uç tekrar korumalıdır; yinelenen tıklama yine de bayat önceki kayıtla 409 alır, iki not yazılmaz.
      await api.post(sonDurumUcu(emirId, isEmriId), govde, { istekKimligi: yeniIstekKimligi() });
      await Promise.all([
        istemci.invalidateQueries({ queryKey: ['uretim-emirleri', 'adim-matrisi'] }),
        istemci.invalidateQueries({ queryKey: anahtarlar.adimDurumu(emirId) }),
        istemci.invalidateQueries({ queryKey: sonDurumAnahtari(emirId, isEmriId) }),
        ...(isEmriId === null ? [istemci.invalidateQueries({ queryKey: ['uretim-emirleri', 'liste'] }), istemci.invalidateQueries({ queryKey: ['uretim-emirleri', 'bitenler'] })] : []),
      ]);
      kapat();
    } catch (h) {
      hataYaz(hataIletisi(h, 'Son durum yazılamadı.'));
      const yeni = (await gecmis.refetch()).data;
      if (yeni) sonDurumYaz(yeni.kayitlar[0] ?? null);
    } finally {
      mesgulYaz(false);
    }
  };
  const bosMu = metin.trim() === '';
  return (
    <Pencere acik kapat={kapat} baslik={`${emirNo} · Son durum`}
      alt={yazabilir ? (
        <>
          <Dugme disabled={mesgul} onClick={kapat}>Vazgeç</Dugme>
          <Dugme disabled={mesgul || sonDurum?.metin == null} title="Son durumu boşaltır; geçmiş silinmez." onClick={() => { void yaz(true); }}>Temizle</Dugme>
          <Dugme tur="birincil" yukleniyor={mesgul} disabled={mesgul || bosMu} onClick={() => { void yaz(false); }}>{mesgul ? 'Kaydediliyor' : 'Kaydet'}</Dugme>
        </>
      ) : undefined}>
      <div className="tc-am-sd-form">
        <p className="tc-emir-not tc-am-sd-not"><Simge ad="help" boyut="k" /> {isEmriId === null ? 'Emrin geneli için not. Adımların statüsü değişmez.' : 'Yalnız bu iş emri için not. Durumu değişmez.'}</p>
        {yazabilir && (
          <>
            <CokSatir etiket="Not" rows={3} maxLength={SON_DURUM_EN_COK} value={metin} onChange={(o) => { metinYaz(o.target.value); }}
              ipucu={`${String(metin.length)}/${String(SON_DURUM_EN_COK)}`} />
            {isEmriId === null && <Secim etiket="Neden bekliyor (isteğe bağlı)" bosSecenek="Neden yok" value={etiket} onChange={(o) => { etiketYaz(o.target.value as ElleYazilanStatu | ''); }}
              secenekler={ELLE_YAZILIR.map((s) => ({ deger: s, baslik: STATU[s].ad }))} />}
          </>
        )}
        {yazabilir && sonDurum?.metin != null && <p className="tc-am-sd-ipucu">Temizle son durumu boşaltır; geçmiş silinmez.</p>}
        {!yazabilir && <p className="tc-am-sd-ipucu">Son durumu yalnız durum yazma yetkisi olanlar değiştirir.</p>}
        {hata !== null && <p className="tc-am-sd-hata" role="alert"><Simge ad="alert" boyut="k" />{hata}</p>}
        <h3 className="tc-am-sd-baslik">Geçmiş</h3>
        {gecmis.isPending && <DurumKutusu durum="yukleniyor" />}
        {gecmis.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(gecmis.error, 'Geçmiş alınamadı.')} />}
        {gecmis.data && (gecmis.data.kayitlar.length === 0 ? <p className="tc-am-sd-penbos">Henüz not yazılmadı.</p> : (
          <ol className="tc-am-sd-gecmis">
            {gecmis.data.kayitlar.map((k) => (
              <li key={k.id}>
                <small>{zamanMetni(k.zaman)} · {k.kisiAdi ?? 'kişi'}</small>
                {k.metin === null ? <span className="tc-am-sd-penbos">Temizlendi</span> : <span>{k.etiket !== null && <b>{STATU[k.etiket].ad}: </b>}{k.metin}</span>}
              </li>
            ))}
          </ol>
        ))}
      </div>
    </Pencere>
  );
}
