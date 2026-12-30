import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { KmGirisCevabi, KmGirisKaydi, KmIadeKarariGovdesi, KmIadeYenidenKontrolGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { CokSatir, Dugme, FormEylemleri, FormHucre, FormIzgara, Girdi, OnayPenceresi, Secim } from '../../../../ortak/arayuz/index.ts';
import { YOK, zamanKisa } from '../bicim.ts';
import { useTekYazim } from '../is-akisi.tsx';
import { GkkBolumu } from './GkkPenceresi.tsx';
import {
  IADE_KARARI_ADI, bosIadeSatiri, iadeKarariIhlali, iadeKalani, iadeSatiriMetni, miktarMetni, noktali, stoktanCikaran, yenidenKontrolIhlali, type IadeKararGirdisi,
} from './ortak.ts';

type Iade = NonNullable<KmGirisKaydi['iadeKarari']>;
type Ciddiyet = KmIadeKarariGovdesi['ciddiyet'];
const CIDDIYETLER: readonly Ciddiyet[] = ['Kritik', 'Majör', 'Minör'];
const KARARLAR = Object.entries(IADE_KARARI_ADI).map(([deger, baslik]) => ({ deger, baslik }));
interface Ozellikler {
  k: KmGirisKaydi;
  iade: Iade;
  gonder: <G>(yol: string, govde: G) => Promise<KmGirisCevabi>;
  yazildi: (c: KmGirisCevabi, ileti: string) => Promise<void> | void;
  hata: (h: unknown, varsayilan: string) => void;
  // Yazılmış ama kaydedilmemiş karar varken pencere sorulmadan kapanmaz.
  yazili: (v: boolean) => void;
}

// 4892: müşteri iadesinin hatalı adedi adet adet karara bağlanır; verilmeyen adet bekler. Yeniden işlenen adet ancak yeniden kontrolle
// stoğa döner.
export function IadeKarari({ no, ...o }: Ozellikler & { no: (baslik: string) => number }) {
  const birim = o.k.birim ?? 'adet';
  const bekler = Number(o.iade.bekleyen) > 0, islenen = Number(o.iade.yenidenIslenen) > 0;
  const surum = String(o.iade.satirlar.length);
  const [kararYazili, kararYaziliYaz] = useState(false);
  const [kontrolYazili, kontrolYaziliYaz] = useState(false);
  useEffect(() => { o.yazili(kararYazili || kontrolYazili); }, [kararYazili, kontrolYazili]);
  return (
    <>
      {bekler && (
        <GkkBolumu no={no('Hatalı için kalite kararı')} baslik="Hatalı için kalite kararı" aciklama={`${miktarMetni(o.iade.bekleyen)} ${birim} karar bekliyor. Birden çok karar yazılabilir; yazılmayan adet bekler.`}>
          <KararFormu key={surum} {...o} birim={birim} yazili={kararYaziliYaz} />
        </GkkBolumu>
      )}
      {islenen && (
        <GkkBolumu no={no('Yeniden kontrol')} baslik="Yeniden kontrol" aciklama={`${miktarMetni(o.iade.yenidenIslenen)} ${birim} yeniden işlemede. Sağlam çıkan serbest olur, hatalı çıkan yeniden karar bekler.`}>
          <YenidenKontrol key={surum} {...o} birim={birim} yazili={kontrolYaziliYaz} />
        </GkkBolumu>
      )}
    </>
  );
}

function KararFormu({ k, iade, gonder, yazildi, hata, yazili, birim }: Ozellikler & { birim: string }) {
  const [satirlar, satirlarYaz] = useState<IadeKararGirdisi[]>(() => [bosIadeSatiri(1, iade.bekleyen)]);
  const [ciddiyet, ciddiyetYaz] = useState<Ciddiyet>('Majör');
  const [onay, onayYaz] = useState(false);
  const [denendi, denendiYaz] = useState(false);
  const ihlal = iadeKarariIhlali(satirlar, iade.bekleyen);
  const kalan = iadeKalani(satirlar, iade.bekleyen);
  const cikar = satirlar.some((s) => stoktanCikaran(s.karar));
  const tek = useTekYazim();
  const dolu = satirlar.length > 1 || satirlar.some((s) => s.karar !== '' || s.not.trim() !== '');
  useEffect(() => { yazili(dolu); return () => { yazili(false); }; }, [dolu]);
  const yaz = useMutation({
    mutationFn: (g: KmIadeKarariGovdesi) => gonder(`/kalite-merkezi/giris/${String(k.malKabulSatirId)}/iade-karari`, g),
    onSuccess: (c, g) => {
      onayYaz(false);
      return yazildi(c, `${c.kayit.gkkNo ?? c.kayit.malKabulNo}: ${g.satirlar.map((s) => iadeSatiriMetni(s, birim, true)).join(', ')}${c.kayit.ncrNo === null ? '' : ` (${c.kayit.ncrNo})`}`);
    },
    onSettled: tek.birak,
    onError: (h) => { onayYaz(false); hata(h, 'Karar yazılamadı.'); },
  });
  const degistir = (no: number, d: Partial<IadeKararGirdisi>) => { satirlarYaz((l) => l.map((s) => (s.no === no ? { ...s, ...d } : s))); };
  const govde = (): KmIadeKarariGovdesi => ({
    ciddiyet, satirlar: satirlar.flatMap((s) => (s.karar === '' ? [] : [{ karar: s.karar, miktar: noktali(s.miktar), not: s.not.trim(), irsaliyeNo: s.karar === 'geri_gonder' ? s.irsaliyeNo.trim() : null }])),
  });
  const ac = () => { denendiYaz(true); if (ihlal === null) onayYaz(true); };
  return (
    <div className="tc-km-gkk-alanlar">
      <ul className="tc-km-gkk-kararlar">
        {satirlar.map((s, i) => (
          <li key={s.no} aria-label={`Karar ${String(i + 1)}`}>
            <FormIzgara>
              <FormHucre genislik="orta">
                <Secim etiket="Karar" value={s.karar} required bosSecenek="Seçiniz" onChange={(e) => { degistir(s.no, { karar: e.target.value as IadeKararGirdisi['karar'] }); }} secenekler={KARARLAR} />
              </FormHucre>
              <FormHucre genislik="kisa">
                <Girdi etiket={`Miktar (${birim})`} inputMode="decimal" value={s.miktar} required onChange={(e) => { degistir(s.no, { miktar: e.target.value }); }} />
              </FormHucre>
              {s.karar === 'geri_gonder' && (
                <FormHucre genislik="orta">
                  <Girdi etiket="İrsaliye no" value={s.irsaliyeNo} maxLength={60} required onChange={(e) => { degistir(s.no, { irsaliyeNo: e.target.value }); }} />
                </FormHucre>
              )}
              <FormHucre genislik="tam">
                <CokSatir etiket={s.karar === 'sartli_kabul' ? 'Şart' : 'Gerekçe'} value={s.not} maxLength={500} required onChange={(e) => { degistir(s.no, { not: e.target.value }); }} />
              </FormHucre>
            </FormIzgara>
            {satirlar.length > 1 && (
              <div className="tc-km-gkk-eylem"><Dugme tur="ikincil" simge="trash" onClick={() => { satirlarYaz((l) => l.filter((x) => x.no !== s.no)); }}>Kararı çıkar</Dugme></div>
            )}
          </li>
        ))}
      </ul>
      <FormIzgara>
        <FormHucre genislik="orta">
          <Secim etiket="Ciddiyet" value={ciddiyet} onChange={(e) => { ciddiyetYaz(e.target.value as Ciddiyet); }} secenekler={CIDDIYETLER.map((c) => ({ deger: c, baslik: c }))} />
        </FormHucre>
      </FormIzgara>
      {denendi && ihlal !== null
        ? <p className="tc-km-gkk-hata" role="alert">{ihlal}</p>
        : <p className="tc-km-gkk-soluk" role="status">{kalan === null ? 'Miktarları girin.' : Number(kalan) > 0 ? `${miktarMetni(kalan)} ${birim} karar beklemeye devam eder.` : 'Bekleyenin tamamına karar yazılır.'}</p>}
      <FormEylemleri>
        {satirlar.length < 5 && (
          <Dugme tur="ikincil" simge="plus" onClick={() => { satirlarYaz((l) => [...l, bosIadeSatiri(Math.max(...l.map((x) => x.no)) + 1, kalan ?? '0')]); }}>Karar ekle</Dugme>
        )}
        <Dugme tur={cikar ? 'tehlike' : 'birincil'} yukleniyor={yaz.isPending} onClick={ac}>Kararı yaz</Dugme>
      </FormEylemleri>
      <OnayPenceresi acik={onay} baslik="Kararı yaz" onayMetni="Kararı yaz" tehlikeli={cikar} yukleniyor={yaz.isPending} onayla={() => { if (tek.al()) yaz.mutate(govde()); }} vazgec={() => { onayYaz(false); }}>
        <ul>{satirlar.map((s) => <li key={s.no}>{s.karar === '' ? '' : iadeSatiriMetni({ karar: s.karar, miktar: noktali(s.miktar), irsaliyeNo: s.irsaliyeNo.trim() || null }, birim)}</li>)}</ul>
        <p>Karar geri alınamaz.{cikar ? ' Hurda ve geri gönderilen adet stoktan düşer.' : ''}</p>
      </OnayPenceresi>
    </div>
  );
}

function YenidenKontrol({ k, iade, gonder, yazildi, hata, yazili, birim }: Ozellikler & { birim: string }) {
  const [saglam, saglamYaz] = useState('');
  const [hatali, hataliYaz] = useState('');
  const [not, notYaz] = useState('');
  const [onay, onayYaz] = useState(false);
  const [denendi, denendiYaz] = useState(false);
  const ihlal = yenidenKontrolIhlali(saglam, hatali, iade.yenidenIslenen);
  const [s, h] = [noktali(saglam) || '0', noktali(hatali) || '0'];
  const tek = useTekYazim();
  const dolu = [saglam, hatali, not].some((x) => x.trim() !== '');
  useEffect(() => { yazili(dolu); return () => { yazili(false); }; }, [dolu]);
  const metin = `${miktarMetni(s)} ${birim} sağlam, ${miktarMetni(h)} ${birim} hatalı`;
  const yaz = useMutation({
    mutationFn: (g: KmIadeYenidenKontrolGovdesi) => gonder(`/kalite-merkezi/giris/${String(k.malKabulSatirId)}/yeniden-kontrol`, g),
    onSuccess: (c) => { onayYaz(false); return yazildi(c, `${c.kayit.gkkNo ?? c.kayit.malKabulNo}: yeniden kontrol yazıldı, ${metin}`); },
    onSettled: tek.birak,
    onError: (e) => { onayYaz(false); hata(e, 'Yeniden kontrol yazılamadı.'); },
  });
  return (
    <div className="tc-km-gkk-alanlar">
      <div className="tc-km-gkk-ikili">
        <Girdi etiket="Sağlam" inputMode="decimal" value={saglam} onChange={(e) => { saglamYaz(e.target.value); }} />
        <Girdi etiket="Yine hatalı" inputMode="decimal" value={hatali} onChange={(e) => { hataliYaz(e.target.value); }} />
      </div>
      <CokSatir etiket="Not" value={not} maxLength={500} onChange={(e) => { notYaz(e.target.value); }} />
      {denendi && ihlal !== null && <p className="tc-km-gkk-hata" role="alert">{ihlal}</p>}
      <FormEylemleri>
        <Dugme tur="birincil" yukleniyor={yaz.isPending} onClick={() => { denendiYaz(true); if (ihlal === null) onayYaz(true); }}>Yeniden kontrolü yaz</Dugme>
      </FormEylemleri>
      <OnayPenceresi
        acik={onay} baslik="Yeniden kontrolü yaz" onayMetni="Yaz" yukleniyor={yaz.isPending}
        onayla={() => { if (tek.al()) yaz.mutate({ saglam: s, hatali: h, not: not.trim() || null }); }} vazgec={() => { onayYaz(false); }}
      >
        <p>{metin}. Sağlam adet serbest stoğa girer; yazılan kontrol geri alınamaz.</p>
      </OnayPenceresi>
    </div>
  );
}

export function IadeKararlari({ iade, birim }: { iade: Iade; birim: string }) {
  return (
    <ul className="tc-km-gkk-kararlar" aria-label="Verilen kararlar">
      {iade.satirlar.map((s) => (
        <li key={s.id}>
          <b>{s.karar === null ? `Yeniden kontrol: ${miktarMetni(s.saglam)} ${birim} sağlam, ${miktarMetni(s.hatali)} ${birim} hatalı` : iadeSatiriMetni({ karar: s.karar, miktar: s.miktar ?? '0', irsaliyeNo: s.irsaliyeNo }, birim, true)}</b>
          {s.not !== null && <p>{s.not}</p>}
          <small className="tc-km-gkk-soluk">{s.kisiAd ?? YOK}, {zamanKisa(s.zaman)}</small>
        </li>
      ))}
    </ul>
  );
}
