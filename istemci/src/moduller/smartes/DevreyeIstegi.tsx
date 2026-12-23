import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { DevreyeIstegi, DevreyeOnayGovdesi, DevreyeOnizlemesi, DevreyeRetGovdesi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { Bant, CokSatir, Dugme, OnayPenceresi, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ISTEKTE_EKSIK_COZUMU, istekCevaplari, yazmaEngeli, yazmaOzeti } from './devreye-alma.ts';
import { zamanMetni } from './gosterim.ts';

const GEREKCE_AZAMI = 200;
const KISI_YOK = 'kişi okunamadı';
type IstekliOnizleme = DevreyeOnizlemesi & { istek: DevreyeIstegi };

export function IstekBandi({ istek }: { istek: DevreyeIstegi }) {
  return (
    <>
      <Bant ton="bilgi" rol="note">
        <span className="tc-gd-islem">
          <strong>Onay bekliyor. Adetlere ve stoğa henüz hiçbir şey yazılmadı.</strong>
          <span>{`Hazırlayan: ${istek.hazirlayanAd ?? KISI_YOK} · ${zamanMetni(istek.zaman)}`}</span>
          <span>{`Gerekçe: ${istek.gerekce}`}</span>
          {istek.benim && <span>Başka bir yönetici onaylayınca yazılır. Değiştirmek için geri çekip yeniden hazırlayın.</span>}
        </span>
      </Bant>
      {istek.engel !== null && <Bant ton="uyari" rol="note">{`Şu an onaylanamaz: ${istek.engel}`}</Bant>}
    </>
  );
}

export function RetBandi({ ret }: { ret: NonNullable<DevreyeOnizlemesi['sonRet']> }) {
  return <Bant ton="uyari" rol="note">{`Son istek reddedildi: ${zamanMetni(ret.zaman)} · ${ret.kisiAd ?? KISI_YOK} · ${ret.neden}`}</Bant>;
}

// Bekleyen isteğin kararı: hazırlayan yalnız geri çeker, başka yönetici onaylar ya da nedenini yazıp reddeder.
export function IstekIslemleri({ d, hesaplaniyor, yazildi }: { d: IstekliOnizleme; hesaplaniyor: boolean; yazildi: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [acik, acikYaz] = useState<'onayla' | 'reddet' | 'geri-cek' | null>(null);
  const [neden, nedenYaz] = useState('');
  const [nedenHatasi, nedenHatasiYaz] = useState<string | undefined>(undefined);
  const kapat = () => { acikYaz(null); };
  const yol = `/smartes/devreye-alma/${String(d.uretimEmriId)}/istekler/${String(d.istek.id)}`;
  // Emrin SmartES hücresi de bu anahtarın altındadır.
  const yenile = () => { void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); };
  const hata = (x: unknown) => { kapat(); bildir('hata', hataIletisi(x, 'Yapılamadı')); yenile(); };
  const onayla = useKorumaliKomut<DevreyeOnayGovdesi, { id: number }>({ gonder: (g, x) => api.post<{ id: number }>(`${yol}/onayla`, g, x), onSuccess: () => { kapat(); yazildi(); }, onError: hata });
  const reddet = useKorumaliKomut<DevreyeRetGovdesi, { id: number }>({
    gonder: (g, x) => api.post<{ id: number }>(`${yol}/reddet`, g, x), onSuccess: () => { kapat(); bildir('tamam', 'İstek reddedildi.'); yenile(); }, onError: hata,
  });
  const geriCek = useKorumaliKomut<undefined, { id: number }>({
    gonder: (_, x) => api.post<{ id: number }>(`${yol}/geri-cek`, {}, x), onSuccess: () => { kapat(); bildir('tamam', 'İstek geri çekildi.'); yenile(); }, onError: hata,
  });
  if (d.istek.benim) {
    return (
      <div className="tc-da-yaz">
        <Dugme simge="rotate" onClick={() => { acikYaz('geri-cek'); }}>Geri çek</Dugme>
        <OnayPenceresi acik={acik === 'geri-cek'} baslik="İstek geri çekilsin mi?" onayMetni="Geri çek" yukleniyor={geriCek.isPending} onayla={() => { geriCek.mutate(undefined); }} vazgec={kapat}>
          <p>Hiçbir şey yazılmaz. Seçiminiz silinir; emri yeniden hazırlayabilirsiniz.</p>
        </OnayPenceresi>
      </div>
    );
  }
  const cevap = istekCevaplari(d.istek);
  const engel = d.istek.engel === null ? yazmaEngeli(d, cevap, ISTEKTE_EKSIK_COZUMU) : null;
  return (
    <div className="tc-da-yaz">
      <Dugme tur="birincil" simge="check" disabled={d.istek.engel !== null || engel !== null || hesaplaniyor} onClick={() => { acikYaz('onayla'); }}>Onayla ve yaz</Dugme>
      <Dugme simge="x" onClick={() => { nedenYaz(''); nedenHatasiYaz(undefined); acikYaz('reddet'); }}>Reddet</Dugme>
      {engel !== null && <span className="tc-sm-not">{engel}</span>}
      <OnayPenceresi acik={acik === 'onayla'} baslik={`${d.emirNo} devreye alınsın mı?`} onayMetni="Onayla ve yaz" yukleniyor={onayla.isPending} onayla={() => { onayla.mutate({ ozet: d.ozet }); }} vazgec={kapat}>
        <div className="tc-smartes">
          <ul className="tc-da-ozet">{yazmaOzeti(d, cevap).map((m) => <li key={m}>{m}</li>)}</ul>
          <p>{`Hazırlayan: ${d.istek.hazirlayanAd ?? KISI_YOK}. Hareketler sizin adınıza, bugünün tarihiyle yazılır. SmartES’e ve Logo’ya hiçbir şey gitmez.`}</p>
        </div>
      </OnayPenceresi>
      <OnayPenceresi acik={acik === 'reddet'} baslik="İstek reddedilsin mi?" onayMetni="Reddet" yukleniyor={reddet.isPending} vazgec={kapat}
        onayla={() => { if (neden.trim() === '') nedenHatasiYaz('Nedenini yazın.'); else reddet.mutate({ gerekce: neden.trim() }); }}>
        <div className="tc-smartes">
          <p>Hiçbir şey yazılmaz; hazırlayan nedeni bu sayfada görür.</p>
          <CokSatir etiket="Neden" required maxLength={GEREKCE_AZAMI} value={neden} hata={nedenHatasi} onChange={(o) => { nedenYaz(o.target.value); nedenHatasiYaz(undefined); }} />
        </div>
      </OnayPenceresi>
    </div>
  );
}
