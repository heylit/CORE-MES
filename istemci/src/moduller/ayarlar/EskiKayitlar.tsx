import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EskiKayitDegisenleri, EskiKayitDuzeltGovdesi, EskiKayitlarCevabi, EskiKayitSatiri } from '#paylasilan/sozlesme/stok-eski-kayit.ts';
import { Bant, Dugme, DurumKutusu, Kart, OnayPenceresi, Rozet, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import { duzelinceNe, miktarMetni, paraEtkisi, TUR_ACIKLAMASI, TUR_ADI } from './eski-kayit-metni.ts';
import './eski-kayitlar.css';

// 4839, 4726: hatası düzelmiş iki işin eski yanlış kayıtları. Yönetici görür, seçer, onaylar; hiçbiri kendiliğinden seçili gelmez.
const kimligi = (k: { tur: string; kimlik: number }): string => `${k.tur}:${String(k.kimlik)}`;
// Miktarı bu arada değişen satır yeni satırdır: tablo onun seçimini bırakır, ötekilerinki durur.
const satirAnahtari = (k: EskiKayitSatiri): string => `${kimligi(k)}:${k.simdi}:${k.dogru ?? ''}`;

const ORTAK: readonly Sutun<EskiKayitSatiri>[] = [
  { anahtar: 'siparis', baslik: 'Sipariş', mono: true, kirilmaz: true, hucre: (k) => k.siparisNo },
  { anahtar: 'firma', baslik: 'Firma', hucre: (k) => k.firma },
  { anahtar: 'malzeme', baslik: 'Parça', hucre: (k) => k.malzeme },
  {
    anahtar: 'simdi', baslik: 'Yazılan', hizala: 'sag', kirilmaz: true, csv: (k) => k.simdi,
    hucre: (k) => (k.elleNedeni === null ? <s>{miktarMetni(k.simdi, k.birim)}</s> : miktarMetni(k.simdi, k.birim)),
  },
];
const DOGRU: Sutun<EskiKayitSatiri> = { anahtar: 'dogru', baslik: 'Doğrusu', hizala: 'sag', kirilmaz: true, csv: (k) => k.dogru, hucre: (k) => <strong>{miktarMetni(k.dogru ?? '', k.birim)}</strong> };
const SONUC: Sutun<EskiKayitSatiri> = { anahtar: 'sonuc', baslik: 'Düzelince', hucre: (k) => duzelinceNe(k) };
const PARA: Sutun<EskiKayitSatiri> = { anahtar: 'para', baslik: 'Para etkisi', bossaGizle: true, csv: paraEtkisi, hucre: paraEtkisi };
const NEDEN: Sutun<EskiKayitSatiri> = { anahtar: 'neden', baslik: 'Neden elle', hucre: (k) => k.elleNedeni };

function Onay({ secim, kapat, degisti }: { secim: readonly EskiKayitSatiri[]; kapat: () => void; degisti: (kimlikler: readonly string[]) => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const duzelt = useKorumaliKomut<EskiKayitDuzeltGovdesi, { duzelen: number }>({
    gonder: (govde, deneme) => api.post<{ duzelen: number }>('/stok/eski-kayitlar/duzelt', govde, deneme),
    onSuccess: ({ duzelen }) => { bildir('tamam', `${String(duzelen)} kayıt düzeltildi.`); degisti([]); kapat(); },
    onError: (hata) => {
      const degisen = hata instanceof ApiHatasi && hata.durum === 409 ? (hata.govde.ayrinti as Partial<EskiKayitDegisenleri> | undefined)?.degisen : undefined;
      bildir('hata', hataIletisi(hata, 'Kayıtlar düzeltilemedi.'));
      if (degisen !== undefined) { degisti(degisen.map(kimligi)); kapat(); }
    },
    // Teslim, ödeme planı ve sevke kalan başka ekranlarda da görünür.
    onSettled: () => istemci.invalidateQueries(),
  });
  return (
    <OnayPenceresi acik={secim.length > 0} baslik={`${String(secim.length)} kayıt düzeltilsin mi?`} onayMetni="Düzelt" yukleniyor={duzelt.isPending} onayla={() => { duzelt.mutate({ satirlar: secim.map((k) => ({ tur: k.tur, kimlik: k.kimlik, simdi: k.simdi, dogru: k.dogru ?? '' })) }); }} vazgec={kapat}>
      <ul className="tc-eski-ozet">
        {secim.map((k) => {
          const para = paraEtkisi(k);
          return (
            <li key={satirAnahtari(k)}>
              <span className="tc-eski-no">{k.no}</span>
              <span><s>{miktarMetni(k.simdi, k.birim)}</s> <strong>{miktarMetni(k.dogru ?? '', k.birim)}</strong></span>
              <small>{[k.malzeme, k.siparisNo === null ? null : `Sipariş ${k.siparisNo}`].filter((x) => x !== null).join(' · ')}</small>
              <small>{duzelinceNe(k, secim)}</small>
              {para !== null && <small><strong>{para}</strong></small>}
            </li>
          );
        })}
      </ul>
      <p className="tc-ayar-aciklama tc-eski-not">Stok miktarı değişmez. Eski kayıt silinmez; düzeltme adınızla ayrıca yazılır.</p>
    </OnayPenceresi>
  );
}

export function EskiKayitlar() {
  const liste = useQuery({ queryKey: anahtarlar.eskiKayitlar, queryFn: () => api.get<EskiKayitlarCevabi>('/stok/eski-kayitlar') });
  const [secim, setSecim] = useState<readonly EskiKayitSatiri[]>([]);
  const [degisenler, setDegisenler] = useState<readonly string[]>([]);
  if (liste.isError) return <Kart baslik="Eski kayıtlar" simge="edit"><DurumKutusu durum="hata" hata={liste.error} yenile={() => { void liste.refetch(); }} /></Kart>;
  const hepsi = liste.data?.kayitlar ?? [];
  const kolay = hepsi.filter((k) => k.elleNedeni === null);
  const elle = hepsi.filter((k) => k.elleNedeni !== null);
  const kalan = (liste.data?.toplam ?? 0) - hepsi.length;
  if (!liste.isPending && hepsi.length === 0) return <Kart baslik="Eski kayıtlar" simge="edit"><Bant ton="tamam">Düzeltilecek kayıt yok.</Bant></Kart>;
  const KAYIT: Sutun<EskiKayitSatiri> = {
    anahtar: 'no', baslik: 'Kayıt', kirilmaz: true, csv: (k) => `${k.no} ${TUR_ADI[k.tur]}`,
    hucre: (k) => (
      <span className="tc-eski-kayit">
        <span className="tc-eski-no">{k.no}</span>
        <small>{TUR_ADI[k.tur]}</small>
        <small>{tarihSaatMetni(k.zaman)}</small>
        {degisenler.includes(kimligi(k)) && <Rozet ton="uyari">Değişti, yeniden bakın</Rozet>}
      </span>
    ),
  };
  const DUGME: Sutun<EskiKayitSatiri> = {
    anahtar: 'islem', baslik: '', eylem: true, csv: false,
    hucre: (k) => <Dugme aria-label={`${k.no} kaydını düzelt`} onClick={() => { setSecim([k]); }}>Düzelt</Dugme>,
  };
  return (
    <>
      <Kart baslik="Düzeltilebilir kayıtlar" simge="edit">
        <div className="tc-eski-aciklama">
          {(['fason', 'urun'] as const).map((tur) => <p key={tur} className="tc-ayar-aciklama"><strong>{TUR_ADI[tur]}:</strong> {TUR_ACIKLAMASI[tur]}</p>)}
        </div>
        <Tablo etiket="Düzeltilebilir kayıtlar" satirlar={kolay} satirAnahtari={satirAnahtari} yukleniyor={liste.isPending} bosMesaj="Düzeltilecek kayıt yok."
          sutunlar={[KAYIT, ...ORTAK, DOGRU, SONUC, PARA, DUGME]}
          toplu={{ buyukSecim: true, eylemler: [{ anahtar: 'duzelt', baslik: 'Seçilenleri düzelt', simge: 'check', ton: 'birincil', yap: setSecim }] }} />
        {kalan > 0 && <p className="tc-ayar-aciklama tc-eski-not">{`${String(kalan)} kayıt daha var; bunlar düzeldikçe listeye gelir.`}</p>}
      </Kart>
      {elle.length > 0 && (
        <Kart baslik="Elle bakılacaklar" simge="eye">
          <p className="tc-ayar-aciklama tc-eski-aciklama">Bunlar buradan düzeltilmez; nedeni satırında yazar.</p>
          <Tablo etiket="Elle bakılacaklar" satirlar={elle} satirAnahtari={satirAnahtari} sutunlar={[KAYIT, ...ORTAK, NEDEN]} />
        </Kart>
      )}
      <Onay secim={secim} kapat={() => { setSecim([]); }} degisti={setDegisenler} />
    </>
  );
}
